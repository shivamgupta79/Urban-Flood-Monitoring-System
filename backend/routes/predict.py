import os
import joblib
import numpy as np
from flask import Blueprint, request, jsonify

predict_bp = Blueprint('predict', __name__)

model_path = os.path.join(os.path.dirname(__file__), "../model/model.pkl")
_model = None

FEATURES = ['rain', 'water_level', 'elev', 'drain']


def get_model():
    global _model
    if _model is None:
        if not os.path.exists(model_path):
            raise FileNotFoundError(
                f"Model not found at {model_path}. Run: python model/train.py"
            )
        _model = joblib.load(model_path)
    return _model


def _risk_label(prob):
    if prob >= 0.75: return "CRITICAL", "Imminent Flood"
    if prob >= 0.55: return "HIGH",     "High Risk"
    if prob >= 0.35: return "MEDIUM",   "Moderate Risk"
    return "LOW", "Low Risk"


def _water_level_label(wl):
    """Human-readable label based on 50cm sensor channel range."""
    if wl >= 45: return "CRITICAL — Overflow Imminent"
    if wl >= 35: return "DANGER — Evacuate"
    if wl >= 25: return "ELEVATED — Rising Fast"
    if wl >= 15: return "WATCH — Monitor Closely"
    return "NORMAL"


def _clamp_features(rain, water_level, elev, drain):
    """Clamp inputs to training data ranges to prevent model extrapolation."""
    rain        = max(0, min(1, int(bool(rain))))
    water_level = max(0.0, min(50.0, float(water_level)))  # 50 cm channel
    elev        = max(0.0, min(1.0, float(elev)))
    drain       = max(0.0, min(1.0, float(drain)))
    return rain, water_level, elev, drain


# ── Manual prediction (existing endpoint, now supports water_level) ────────────

@predict_bp.route("/predict", methods=["POST"])
def predict():
    try:
        model = get_model()
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 503

    data = request.json or {}

    # Legacy support: old callers only send rain/elev/drain
    if not all(k in data for k in ['rain', 'elev', 'drain']):
        return jsonify({"error": "Missing fields: rain, elev, drain (water_level optional)"}), 400

    try:
        rain, water_level, elev, drain = _clamp_features(
            data.get("rain", 0),
            data.get("water_level", 0),
            data.get("elev", 0.4),
            data.get("drain", 0.4),
        )
    except (TypeError, ValueError) as e:
        return jsonify({"error": f"Invalid input: {e}"}), 400

    features = np.array([[rain, water_level, elev, drain]])
    prob = float(model.predict_proba(features)[0][1])
    status, label = _risk_label(prob)

    return jsonify({
        "flood_risk": round(prob, 4),
        "status":     status,
        "label":      label,
    })


# ── Auto-predict from live sensor data ────────────────────────────────────────

@predict_bp.route("/predict/sensor/<sid>", methods=["GET"])
def predict_from_sensor(sid):
    """
    Auto-predict flood risk for a specific sensor using its latest reading.
    Uses water_level + rain from the sensor, and elevation/drainage from
    division geo defaults.
    """
    try:
        model = get_model()
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 503

    from routes.sensors import _sensors
    sensor = _sensors.get(sid)
    if not sensor:
        return jsonify({"error": "Sensor not found"}), 404

    reading = sensor.get("latest_reading")
    if not reading or reading.get("water_level") is None:
        return jsonify({"error": "No reading available for this sensor"}), 404

    water_level = float(reading["water_level"])
    rain_raw    = reading.get("rain")
    rain_int    = 0 if rain_raw is None else (1 if bool(rain_raw) else 0)

    division = (sensor.get("division") or "").strip()
    from routes.ml_admin import get_division_geo
    geo = get_division_geo(division)
    elev  = geo["elev"]
    drain = geo["drain"]

    rain_int, water_level, elev, drain = _clamp_features(rain_int, water_level, elev, drain)
    features = np.array([[rain_int, water_level, elev, drain]])
    prob = float(model.predict_proba(features)[0][1])
    status, label = _risk_label(prob)

    rain_display = None if rain_raw is None else bool(rain_raw)

    return jsonify({
        "sensor_id":         sid,
        "sensor_name":       sensor["name"],
        "division":          sensor.get("division", ""),
        "flood_risk":        round(prob, 4),
        "status":            status,
        "label":             label,
        "water_level":       water_level,
        "water_level_label": _water_level_label(water_level),
        "rain":              rain_display,
        "rain_int":          rain_int,
        "timestamp":         reading.get("timestamp"),
    })


# ── Predict all active sensors at once ────────────────────────────────────────

@predict_bp.route("/predict/all-sensors", methods=["GET"])
def predict_all_sensors():
    """
    Returns flood predictions for every sensor that has a reading.
    Useful for dashboard overview.
    """
    try:
        model = get_model()
    except FileNotFoundError as e:
        return jsonify({"error": str(e)}), 503

    from routes.sensors import _sensors
    results = []

    for sid, sensor in _sensors.items():
        reading = sensor.get("latest_reading")
        if not reading or reading.get("water_level") is None:
            continue

        water_level = float(reading["water_level"])
        rain_raw    = reading.get("rain")

        # Explicit None check — False means "not raining", not "unknown"
        if rain_raw is None:
            rain_int = 0
        else:
            rain_int = 1 if bool(rain_raw) else 0

        division = (sensor.get("division") or "").strip()
        from routes.ml_admin import get_division_geo
        geo = get_division_geo(division)

        rain_int_c, wl_c, elev_c, drain_c = _clamp_features(rain_int, water_level, geo["elev"], geo["drain"])
        features = np.array([[rain_int_c, wl_c, elev_c, drain_c]])
        prob = float(model.predict_proba(features)[0][1])
        status, label = _risk_label(prob)

        # Preserve exact rain state: True, False, or None (never coerce False→None)
        rain_display = None if rain_raw is None else bool(rain_raw)

        results.append({
            "sensor_id":         sid,
            "sensor_name":       sensor["name"],
            "division":          sensor.get("division", ""),
            "flood_risk":        round(prob, 4),
            "status":            status,
            "label":             label,
            "water_level":       water_level,
            "water_level_label": _water_level_label(water_level),
            "rain":              rain_display,
            "rain_int":          rain_int,
            "timestamp":         reading.get("timestamp"),
        })

    # Sort by highest risk first
    results.sort(key=lambda x: x["flood_risk"], reverse=True)
    return jsonify(results)
