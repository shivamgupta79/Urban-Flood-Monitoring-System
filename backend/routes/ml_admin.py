"""
ML Admin routes — model management, division geo, alert dedup config,
LSTM training, multi-step training.
"""
import os
import datetime
from flask import Blueprint, request, jsonify
from routes.auth import admin_required, permission_required
from database import (
    db_get_all_division_geo, db_upsert_division_geo, db_delete_division_geo,
    db_get_dedup_config, db_set_dedup_config, db_get_all_dedup_state,
)

ml_admin_bp = Blueprint('ml_admin', __name__)

# ── Division Geo in-memory cache ───────────────────────────────────────────────
_division_geo: dict = {}
_DEFAULT_GEO = {"elev": 0.4, "drain": 0.4}


def load_division_geo_cache():
    """Load division geo data from DB into memory. Called on app startup."""
    global _division_geo
    _division_geo = db_get_all_division_geo()
    print(f"[DivisionGeo] Loaded {len(_division_geo)} records from DB")


def get_division_geo(division_name: str) -> dict:
    """
    Return elev/drain for a division. Falls back to defaults if not found.
    Lookup is case-insensitive.
    """
    key = (division_name or "").strip().lower()
    # Try exact match first, then case-insensitive
    for stored_key, geo in _division_geo.items():
        if stored_key.lower() == key:
            return {"elev": geo["elev"], "drain": geo["drain"]}
    return dict(_DEFAULT_GEO)


# ── Division Geo endpoints ─────────────────────────────────────────────────────

@ml_admin_bp.route("/admin/division-geo", methods=["GET"])
@admin_required
def list_division_geo():
    """Return all division geo records."""
    records = []
    for name, geo in _division_geo.items():
        records.append({
            "division_name": name,
            "elev":          geo["elev"],
            "drain":         geo["drain"],
            "updated_by":    geo.get("updated_by", "system"),
            "updated_at":    geo.get("updated_at", ""),
        })
    return jsonify(records)


@ml_admin_bp.route("/admin/division-geo", methods=["POST", "PUT"])
@admin_required
def upsert_division_geo():
    """Create or update a division geo record."""
    caller = request.current_user
    data = request.json or {}

    division_name = (data.get("division_name") or "").strip()
    if not division_name or len(division_name) > 100:
        return jsonify({"error": "division_name is required and must be 1–100 characters"}), 400

    try:
        elev  = float(data["elev"])
        drain = float(data["drain"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "elev and drain are required numeric fields"}), 400

    if not (0.0 <= elev <= 1.0):
        return jsonify({"error": "elev must be between 0.0 and 1.0 (inclusive)"}), 400
    if not (0.0 <= drain <= 1.0):
        return jsonify({"error": "drain must be between 0.0 and 1.0 (inclusive)"}), 400

    updated_at = datetime.datetime.utcnow().isoformat() + "Z"
    db_upsert_division_geo(division_name, elev, drain, caller["username"], updated_at)

    # Invalidate cache — reload from DB
    load_division_geo_cache()

    record = {
        "division_name": division_name,
        "elev":          elev,
        "drain":         drain,
        "updated_by":    caller["username"],
        "updated_at":    updated_at,
    }
    return jsonify(record)


@ml_admin_bp.route("/admin/division-geo/<path:division_name>", methods=["DELETE"])
@admin_required
def delete_division_geo(division_name):
    """Delete a division geo record."""
    # Check if it exists (case-insensitive)
    key = division_name.strip().lower()
    found_key = None
    for stored_key in _division_geo:
        if stored_key.lower() == key:
            found_key = stored_key
            break

    if found_key is None:
        return jsonify({"error": f"Division '{division_name}' not found"}), 404

    db_delete_division_geo(found_key)
    load_division_geo_cache()
    return jsonify({"message": f"Division geo for '{found_key}' deleted"})


# ── Alert Dedup config endpoints ───────────────────────────────────────────────

@ml_admin_bp.route("/admin/alert-dedup/config", methods=["POST"])
@admin_required
def set_alert_dedup_config():
    """Update the alert deduplication cooldown window."""
    data = request.json or {}
    try:
        cooldown_minutes = int(data["cooldown_minutes"])
    except (KeyError, TypeError, ValueError):
        return jsonify({"error": "cooldown_minutes is required and must be an integer"}), 400

    if not (1 <= cooldown_minutes <= 60):
        return jsonify({"error": "cooldown_minutes must be between 1 and 60"}), 400

    db_set_dedup_config("cooldown_minutes", cooldown_minutes)

    # Update the in-memory value in alert_deduplicator
    try:
        import services.alert_deduplicator as dedup
        dedup.COOLDOWN_MINUTES = cooldown_minutes
    except Exception:
        pass

    return jsonify({"status": "updated", "cooldown_minutes": cooldown_minutes})


@ml_admin_bp.route("/admin/alert-dedup/stats", methods=["GET"])
@admin_required
def get_alert_dedup_stats():
    """Return alert deduplication statistics."""
    try:
        from services.alert_deduplicator import get_stats
        return jsonify(get_stats())
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── Ward adjacency rebuild ─────────────────────────────────────────────────────

@ml_admin_bp.route("/admin/ward-adjacency/rebuild", methods=["POST"])
@admin_required
def rebuild_ward_adjacency():
    """Recompute the ward adjacency graph from current ward GeoJSON data."""
    try:
        from services.flood_spread import build_adjacency_graph
        from routes.wards import _custom_divisions
        wards_list = list(_custom_divisions.values())
        adjacency = build_adjacency_graph(wards_list)
        return jsonify({
            "status": "rebuilt",
            "ward_count": len(wards_list),
            "adjacency_pairs": sum(len(v) for v in adjacency.values()),
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── Model Retraining endpoints ─────────────────────────────────────────────────

@ml_admin_bp.route("/admin/retrain", methods=["POST"])
@admin_required
def retrain_model():
    """
    Retrain the XGBoost flood classifier on accumulated IoT data + training_data.csv.
    Requires at least 10 rows in iot_data table.
    """
    import os
    import pandas as pd
    from xgboost import XGBClassifier
    from database import get_conn
    from model.model_registry import save_version, invalidate_cache

    try:
        # Collect IoT data from DB
        with get_conn() as conn:
            rows = conn.execute(
                "SELECT sensor_id, water_level, rain FROM iot_data WHERE water_level IS NOT NULL"
            ).fetchall()

        if len(rows) < 10:
            return jsonify({
                "error": f"Insufficient data: {len(rows)} rows in iot_data (minimum 10 required)"
            }), 400

        # Build DataFrame from IoT data
        # Build a sensor_id → division map for geo lookup
        from database import get_conn as _get_conn
        with _get_conn() as _conn:
            _sensor_rows = _conn.execute("SELECT id, division FROM sensors").fetchall()
        _sensor_division_map = {row["id"]: (row["division"] or "") for row in _sensor_rows}

        iot_records = []
        for r in rows:
            sid = r["sensor_id"] or ""
            # Look up the sensor's division, then get elev/drain from division geo
            division = _sensor_division_map.get(sid, "")
            geo = get_division_geo(division)  # fallback to defaults if division not found
            wl = float(r["water_level"])
            rain_val = 1 if r["rain"] else 0
            flooded = 1 if wl >= 25 else 0
            iot_records.append({
                "rain":        rain_val,
                "water_level": wl,
                "elev":        geo["elev"],
                "drain":       geo["drain"],
                "flooded":     flooded,
            })

        iot_df = pd.DataFrame(iot_records)

        # Load existing training_data.csv
        base = os.path.dirname(os.path.dirname(__file__))
        csv_path = os.path.join(base, "data", "training_data.csv")
        try:
            csv_df = pd.read_csv(csv_path)
            if "water_level" not in csv_df.columns:
                csv_df["water_level"] = 0.0
        except Exception:
            csv_df = pd.DataFrame(columns=["rain", "water_level", "elev", "drain", "flooded"])

        # Combine datasets
        combined = pd.concat([csv_df[["rain", "water_level", "elev", "drain", "flooded"]], iot_df],
                             ignore_index=True)

        FEATURES = ["rain", "water_level", "elev", "drain"]
        X = combined[FEATURES]
        y = combined["flooded"]

        # Train model
        model = XGBClassifier(
            n_estimators=100,
            max_depth=4,
            learning_rate=0.1,
            eval_metric="logloss",
            random_state=42,
        )
        model.fit(X, y)

        preds = model.predict(X)
        accuracy = float((preds == y).mean())

        # Save versioned model and invalidate cache
        version_id = save_version(model, len(combined), accuracy)
        invalidate_cache()

        return jsonify({
            "status":        "success",
            "version_id":    version_id,
            "sample_count":  len(combined),
            "iot_rows":      len(iot_df),
            "csv_rows":      len(csv_df),
            "accuracy":      round(accuracy, 4),
        })

    except Exception as e:
        import traceback
        print(f"[Retrain] ERROR: {e}\n{traceback.format_exc()}")
        return jsonify({"error": f"Training failed: {str(e)}"}), 500


@ml_admin_bp.route("/admin/models", methods=["GET"])
@admin_required
def list_models():
    """Return all saved model versions ordered by timestamp descending."""
    from model.model_registry import list_versions
    return jsonify(list_versions())


@ml_admin_bp.route("/admin/rollback", methods=["POST"])
@admin_required
def rollback_model():
    """Restore a specific model version as the active model."""
    data = request.json or {}
    version_id = data.get("version_id", "").strip()
    if not version_id:
        return jsonify({"error": "version_id is required"}), 400

    try:
        from model.model_registry import rollback
        rollback(version_id)
        return jsonify({"status": "rolled_back", "version_id": version_id})
    except ValueError as e:
        return jsonify({"error": str(e)}), 404
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ── LSTM Training endpoint ─────────────────────────────────────────────────────

@ml_admin_bp.route("/admin/lstm/train", methods=["POST"])
@admin_required
def train_lstm():
    """Train the LSTM water level forecasting model."""
    try:
        import sys
        import os
        sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
        from model.lstm_train import train_lstm_model
        metrics = train_lstm_model()
        return jsonify({"status": "success", **metrics})
    except Exception as e:
        import traceback
        print(f"[LSTM Train] ERROR: {e}\n{traceback.format_exc()}")
        return jsonify({"error": str(e)}), 500


# ── Multi-Step Training endpoint ───────────────────────────────────────────────

@ml_admin_bp.route("/admin/multistep/train", methods=["POST"])
@admin_required
def train_multistep():
    """Train the multi-step flood forecasting models."""
    try:
        import sys
        import os
        sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
        from model.multistep_train import train_multistep_models
        metrics = train_multistep_models()
        return jsonify({"status": "success", **metrics})
    except Exception as e:
        import traceback
        print(f"[Multistep Train] ERROR: {e}\n{traceback.format_exc()}")
        return jsonify({"error": str(e)}), 500
