"""
Evacuation routes API
GET  /evacuation/routes          — all routes with active status based on current ward risk
GET  /evacuation/routes/active   — only routes triggered by DANGER/FLOOD wards
"""
import json
import os
from flask import Blueprint, jsonify

evacuation_bp = Blueprint("evacuation", __name__)

_ROUTES_FILE = os.path.join(os.path.dirname(__file__), "..", "data", "evacuation_routes.json")

def _load_routes():
    with open(_ROUTES_FILE, "r", encoding="utf-8") as f:
        return json.load(f)

def _get_danger_wards():
    """Return set of ward/division names currently at DANGER or FLOOD level."""
    danger = set()
    try:
        from routes.sensors import _sensors
        from services.aggregation import water_level_to_risk, classify_zone_type
        from services.scoring import calculate_score

        for sensor in _sensors.values():
            r = sensor.get("latest_reading")
            if not r or not sensor.get("active"):
                continue
            wl = r.get("water_level")
            if wl is None:
                continue
            risk = water_level_to_risk(wl)
            score = calculate_score(risk, 0.5, 0.5)
            zone = classify_zone_type(score)
            if zone in ("Danger", "High Risk"):
                div = (sensor.get("division") or "").strip()
                if div:
                    danger.add(div.lower())
    except Exception as e:
        print(f"[EVAC] Error computing danger wards: {e}")
    return danger


def _annotate_routes(routes_fc, danger_wards):
    """Add 'active' and 'triggered_by' fields to each route feature."""
    annotated = []
    for feature in routes_fc.get("features", []):
        props = dict(feature["properties"])
        triggers = [t.lower() for t in props.get("triggers", [])]
        triggered_by = [t for t in triggers if t in danger_wards]
        props["active"] = len(triggered_by) > 0
        props["triggered_by"] = triggered_by
        annotated.append({**feature, "properties": props})
    return {**routes_fc, "features": annotated}


@evacuation_bp.route("/evacuation/routes", methods=["GET"])
def get_all_routes():
    """All evacuation routes with active flag based on current sensor data."""
    try:
        routes_fc = _load_routes()
        danger_wards = _get_danger_wards()
        return jsonify(_annotate_routes(routes_fc, danger_wards))
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@evacuation_bp.route("/evacuation/routes/active", methods=["GET"])
def get_active_routes():
    """Only routes triggered by currently dangerous wards."""
    try:
        routes_fc = _load_routes()
        danger_wards = _get_danger_wards()
        annotated = _annotate_routes(routes_fc, danger_wards)
        active_features = [f for f in annotated["features"] if f["properties"]["active"]]
        return jsonify({**annotated, "features": active_features})
    except Exception as e:
        return jsonify({"error": str(e)}), 500
