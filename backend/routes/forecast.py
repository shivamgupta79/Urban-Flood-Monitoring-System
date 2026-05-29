"""
Forecast API

GET /forecast/lstm/<sensor_id>           — LSTM water level forecast
GET /forecast/multistep/<sensor_id>      — multi-step flood forecast
GET /forecast/multistep/all-sensors      — multi-step for all sensors
"""
import os
import numpy as np
from flask import Blueprint, jsonify

forecast_bp = Blueprint('forecast', __name__)

_MODEL_DIR = os.path.join(os.path.dirname(__file__), "..", "model")
_LSTM_MODEL_PATH = os.path.join(_MODEL_DIR, "lstm_model.h5")
_MULTISTEP_DIR = os.path.join(_MODEL_DIR, "multistep")

SEQ_LEN = 20
N_STEPS = 6
STEP_MINUTES = 5
WL_MAX = 50.0
ELEVATED_THRESHOLD = 25.0  # cm — flood ETA trigger

_lstm_model = None  # lazy-loaded


def _water_level_label(wl: float) -> str:
    """Human-readable label based on 50cm sensor channel range."""
    if wl >= 45: return "CRITICAL — Overflow Imminent"
    if wl >= 35: return "DANGER — Evacuate"
    if wl >= 25: return "ELEVATED — Rising Fast"
    if wl >= 15: return "WATCH — Monitor Closely"
    return "NORMAL"


def _get_sensor_readings(sensor_id: str, limit: int = 50) -> list:
    """Fetch last N readings for a sensor from iot_data, ordered ASC."""
    try:
        from database import get_conn
        with get_conn() as conn:
            rows = conn.execute(
                """SELECT water_level, rain, timestamp FROM iot_data
                   WHERE sensor_id = ? AND water_level IS NOT NULL
                   ORDER BY id DESC LIMIT ?""",
                (str(sensor_id), limit)
            ).fetchall()
        # Reverse to get ASC order
        return list(reversed([{
            "water_level": float(r["water_level"]),
            "rain":        1 if r["rain"] else 0,
            "timestamp":   r["timestamp"],
        } for r in rows]))
    except Exception:
        return []


def _get_lstm_model():
    """Lazy-load the LSTM model."""
    global _lstm_model
    if _lstm_model is None:
        import tensorflow as tf
        _lstm_model = tf.keras.models.load_model(_LSTM_MODEL_PATH)
    return _lstm_model


# ── LSTM Forecast ──────────────────────────────────────────────────────────────

@forecast_bp.route("/forecast/lstm/<sensor_id>", methods=["GET"])
def lstm_forecast(sensor_id):
    """LSTM water level forecast for a specific sensor."""
    # Check model exists
    if not os.path.exists(_LSTM_MODEL_PATH):
        return jsonify({
            "error": "LSTM model not trained yet. Admin: POST /admin/lstm/train"
        }), 503

    # Get readings
    readings = _get_sensor_readings(sensor_id, limit=SEQ_LEN + 5)
    if len(readings) < SEQ_LEN:
        return jsonify({
            "error": f"Insufficient history: {len(readings)} readings (need {SEQ_LEN})"
        }), 422

    # Use last SEQ_LEN readings
    seq = readings[-SEQ_LEN:]

    # Normalize
    x_seq = [[r["water_level"] / WL_MAX, float(r["rain"])] for r in seq]
    X = np.array([x_seq], dtype=np.float32)  # (1, SEQ_LEN, 2)

    # Inference
    try:
        model = _get_lstm_model()
        pred_norm = float(model.predict(X, verbose=0)[0][0])
    except Exception as e:
        return jsonify({"error": f"Inference failed: {str(e)}"}), 500

    # Denormalize and clamp
    predicted_wl = round(max(0.0, min(WL_MAX, pred_norm * WL_MAX)), 2)

    horizon = int(os.getenv("LSTM_FORECAST_HORIZON_MINUTES", "30"))

    return jsonify({
        "sensor_id":               sensor_id,
        "predicted_water_level":   predicted_wl,
        "forecast_horizon_minutes": horizon,
        "risk_label":              _water_level_label(predicted_wl),
        "timestamp":               seq[-1]["timestamp"],
    })


# ── Multi-Step Forecast ────────────────────────────────────────────────────────

def _run_multistep(sensor_id: str) -> dict:
    """
    Run multi-step forecast for a sensor.
    Returns result dict or raises ValueError/FileNotFoundError.
    """
    import joblib

    # Check models exist
    step1_path = os.path.join(_MULTISTEP_DIR, "step_1.pkl")
    if not os.path.exists(step1_path):
        raise FileNotFoundError("Multi-step models not trained yet. Admin: POST /admin/multistep/train")

    # Get readings
    readings = _get_sensor_readings(sensor_id, limit=15)
    if len(readings) < 10:
        raise ValueError(f"Insufficient history: {len(readings)} readings (need 10)")

    # Build features
    wls = [r["water_level"] for r in readings]
    current = readings[-1]
    wl = current["water_level"]
    rain = current["rain"]

    window = wls[-5:]
    wl_mean = float(np.mean(window))
    wl_std = float(np.std(window)) if len(window) > 1 else 0.0

    # Get elev/drain
    try:
        from database import get_conn
        from routes.ml_admin import get_division_geo
        with get_conn() as conn:
            row = conn.execute("SELECT division FROM sensors WHERE id=?", (sensor_id,)).fetchone()
        division = row["division"] if row else ""
        geo = get_division_geo(division)
    except Exception:
        geo = {"elev": 0.4, "drain": 0.4}

    features = np.array([[wl, rain, geo["elev"], geo["drain"], wl_mean, wl_std]])

    # Run each step
    steps = []
    flood_eta = None

    for step_num in range(1, N_STEPS + 1):
        model_path = os.path.join(_MULTISTEP_DIR, f"step_{step_num}.pkl")
        model = joblib.load(model_path)
        pred = float(model.predict(features)[0])
        pred = round(max(0.0, min(WL_MAX, pred)), 2)
        minutes_ahead = step_num * STEP_MINUTES

        if flood_eta is None and pred >= ELEVATED_THRESHOLD:
            flood_eta = minutes_ahead

        steps.append({
            "step":                  step_num,
            "minutes_ahead":         minutes_ahead,
            "predicted_water_level": pred,
            "risk_label":            _water_level_label(pred),
        })

    result = {
        "sensor_id": sensor_id,
        "steps":     steps,
        "timestamp": current["timestamp"],
    }
    if flood_eta is not None:
        result["flood_eta_minutes"] = flood_eta

    return result


@forecast_bp.route("/forecast/multistep/all-sensors", methods=["GET"])
def multistep_all_sensors():
    # NOTE: This route MUST be registered before /forecast/multistep/<sensor_id>
    # so Flask matches "all-sensors" as a literal path, not a variable.
    """Multi-step forecast for all sensors with sufficient history."""
    from routes.sensors import _sensors

    results = []
    for sid, sensor in _sensors.items():
        reading = sensor.get("latest_reading")
        if not reading or reading.get("water_level") is None:
            continue
        try:
            result = _run_multistep(sid)
            result["sensor_name"] = sensor.get("name", sid)
            result["division"] = sensor.get("division", "")
            results.append(result)
        except (ValueError, FileNotFoundError):
            continue
        except Exception:
            continue

    # Sort: sensors with flood_eta first (ascending), then those without
    with_eta = [r for r in results if "flood_eta_minutes" in r]
    without_eta = [r for r in results if "flood_eta_minutes" not in r]
    with_eta.sort(key=lambda x: x["flood_eta_minutes"])

    return jsonify(with_eta + without_eta)


@forecast_bp.route("/forecast/multistep/<sensor_id>", methods=["GET"])
def multistep_forecast(sensor_id):
    """Multi-step flood forecast for a specific sensor."""
    try:
        result = _run_multistep(sensor_id)
        return jsonify(result)
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 503
    except ValueError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        return jsonify({"error": str(e)}), 500
