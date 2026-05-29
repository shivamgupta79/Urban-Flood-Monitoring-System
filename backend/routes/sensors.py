import datetime
import threading
from flask import Blueprint, request, jsonify
from routes.auth import login_required, permission_required
from database import (
    db_get_all_sensors, db_upsert_sensor, db_delete_sensor, db_update_sensor_reading
)
from services.rainfall import get_rainfall_mm

sensors_bp = Blueprint('sensors', __name__)

# In-memory cache loaded from DB on startup
_sensors = {}
_next_id = [1]
_id_lock = threading.Lock()


def _load_sensors():
    global _sensors, _next_id
    _sensors = db_get_all_sensors()
    if _sensors:
        nums = []
        for sid in _sensors:
            try:
                nums.append(int(sid.split("_")[-1]))
            except ValueError:
                pass
        if nums:
            _next_id[0] = max(nums) + 1


def _sync_next_id():
    """Call after any external sensor registration to keep _next_id correct."""
    nums = []
    for sid in _sensors:
        try:
            nums.append(int(sid.split("_")[-1]))
        except ValueError:
            pass
    if nums:
        _next_id[0] = max(nums) + 1


def _make_id():
    with _id_lock:
        sid = f"sensor_{_next_id[0]:03d}"
        _next_id[0] += 1
    return sid


# ── Public ─────────────────────────────────────────────────────────────────────

@sensors_bp.route("/sensors", methods=["GET"])
def list_sensors():
    return jsonify(list(_sensors.values()))


# ── Rainfall from OpenWeatherMap — must be before /sensors/<sid> ───────────────

@sensors_bp.route("/sensors/rainfall", methods=["GET"])
def get_all_rainfall():
    """
    Returns rainfall (mm/1h) for every sensor using their lat/lng.
    Response: [ { sensor_id, name, lat, lng, rain_1h, rain_3h, description, humidity }, ... ]
    """
    results = []
    for sid, sensor in _sensors.items():
        rain_data = get_rainfall_mm(sensor["lat"], sensor["lng"])
        results.append({
            "sensor_id":   sid,
            "name":        sensor["name"],
            "lat":         sensor["lat"],
            "lng":         sensor["lng"],
            "division":    sensor.get("division", ""),
            **rain_data,
        })
    return jsonify(results)


@sensors_bp.route("/sensors/<sid>", methods=["GET"])
def get_sensor(sid):
    if sid not in _sensors:
        return jsonify({"error": "Sensor not found"}), 404
    return jsonify(_sensors[sid])


# ── IoT device pushes a reading ────────────────────────────────────────────────

@sensors_bp.route("/sensors/<sid>/reading", methods=["POST"])
def push_reading(sid):
    if sid not in _sensors:
        return jsonify({"error": "Sensor not found"}), 404

    data = request.json or {}
    water_level = data.get("water_level")
    rain        = data.get("rain")

    if water_level is None:
        return jsonify({"error": "water_level is required"}), 400
    try:
        water_level = float(water_level)
    except (TypeError, ValueError):
        return jsonify({"error": "water_level must be a number"}), 400

    reading = {
        "water_level": round(water_level, 2),
        "rain": bool(rain) if rain is not None else None,
        "timestamp": data.get("timestamp") or datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M:%S UTC"),
    }
    _sensors[sid]["latest_reading"] = reading
    _sensors[sid]["active"] = True

    db_update_sensor_reading(sid, reading)

    # Broadcast to SSE clients so map updates in real-time
    try:
        from routes.iot import _broadcast
        _broadcast("sensor_update", {"sensor_id": sid, "reading": reading})
    except Exception:
        pass

    return jsonify({"status": "ok", "sensor_id": sid, "reading": reading})


# ── Rainfall from OpenWeatherMap ───────────────────────────────────────────────


@sensors_bp.route("/sensors/<sid>/rainfall", methods=["GET"])
def get_sensor_rainfall(sid):
    """Returns rainfall for a single sensor by its lat/lng."""
    if sid not in _sensors:
        return jsonify({"error": "Sensor not found"}), 404
    sensor = _sensors[sid]
    rain_data = get_rainfall_mm(sensor["lat"], sensor["lng"])
    return jsonify({"sensor_id": sid, "name": sensor["name"], **rain_data})


# ── Admin CRUD ─────────────────────────────────────────────────────────────────

@sensors_bp.route("/sensors", methods=["POST"])
@permission_required("manage_sensors")
def create_sensor():
    caller = request.current_user
    data = request.json or {}

    name = data.get("name", "").strip()
    lat  = data.get("lat")
    lng  = data.get("lng")

    if not name:
        return jsonify({"error": "Sensor name is required"}), 400
    if lat is None or lng is None:
        return jsonify({"error": "lat and lng are required"}), 400
    try:
        lat, lng = float(lat), float(lng)
    except (TypeError, ValueError):
        return jsonify({"error": "lat and lng must be numbers"}), 400
    if not (-90 <= lat <= 90):
        return jsonify({"error": "lat must be between -90 and 90"}), 400
    if not (-180 <= lng <= 180):
        return jsonify({"error": "lng must be between -180 and 180"}), 400

    sid = _make_id()
    sensor = {
        "id":             sid,
        "name":           name,
        "lat":            lat,
        "lng":            lng,
        "division":       data.get("division", ""),
        "description":    data.get("description", ""),
        "active":         True,
        "created_by":     caller["username"],
        "latest_reading": None,
    }
    _sensors[sid] = sensor
    db_upsert_sensor(sensor)
    return jsonify(sensor), 201


@sensors_bp.route("/sensors/<sid>", methods=["PUT"])
@permission_required("manage_sensors")
def update_sensor(sid):
    if sid not in _sensors:
        return jsonify({"error": "Sensor not found"}), 404

    data = request.json or {}
    s = _sensors[sid]

    if "name" in data and data["name"].strip():
        s["name"] = data["name"].strip()
    if "lat" in data:
        try:
            s["lat"] = float(data["lat"])
        except (TypeError, ValueError):
            return jsonify({"error": "lat must be a number"}), 400
    if "lng" in data:
        try:
            s["lng"] = float(data["lng"])
        except (TypeError, ValueError):
            return jsonify({"error": "lng must be a number"}), 400
    if "division" in data:
        s["division"] = data["division"]
    if "description" in data:
        s["description"] = data["description"]
    if "active" in data:
        s["active"] = bool(data["active"])

    db_upsert_sensor(s)
    return jsonify(s)


@sensors_bp.route("/sensors/<sid>", methods=["DELETE"])
@permission_required("manage_sensors")
def delete_sensor(sid):
    if sid not in _sensors:
        return jsonify({"error": "Sensor not found"}), 404
    db_delete_sensor(sid)
    del _sensors[sid]
    return jsonify({"message": f"Sensor '{sid}' deleted"})
