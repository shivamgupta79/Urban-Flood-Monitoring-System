import uuid
from flask import Blueprint, request, jsonify
from routes.auth import permission_required
from database import db_get_all_wards, db_upsert_ward, db_delete_ward
from services.aggregation import aggregate_wards

wards_bp = Blueprint('wards', __name__)

# In-memory cache loaded from DB on startup
_custom_divisions = {}


def _load_wards():
    global _custom_divisions
    _custom_divisions = db_get_all_wards()


def _all_features():
    return {"type": "FeatureCollection", "features": list(_custom_divisions.values())}


# ── Public ─────────────────────────────────────────────────────────────────────

@wards_bp.route("/wards", methods=["GET"])
def get_wards():
    return jsonify(_all_features())


@wards_bp.route("/wards/<path:division_name>/nodes", methods=["GET"])
def get_division_nodes(division_name):
    from routes.sensors import _sensors

    target = division_name.strip().lower()
    nodes = []
    active_count = 0
    inactive_count = 0

    for sensor in _sensors.values():
        if sensor.get("division", "").strip().lower() != target:
            continue

        reading = sensor.get("latest_reading")
        has_reading = reading is not None and reading.get("water_level") is not None
        is_active = sensor.get("active") == True

        if is_active:
            active_count += 1
        else:
            inactive_count += 1

        nodes.append({
            "id":             sensor["id"],
            "name":           sensor["name"],
            "active":         is_active,
            "lat":            sensor.get("lat"),
            "lng":            sensor.get("lng"),
            "latest_reading": reading if has_reading else None,
        })

    return jsonify({
        "division":      division_name,
        "active_count":  active_count,
        "inactive_count": inactive_count,
        "total_count":   len(nodes),
        "nodes":         nodes,
    })


@wards_bp.route("/wards/live", methods=["GET"])
def get_wards_live():
    from routes.sensors import _sensors

    division_sensor_map = {}
    for s in _sensors.values():
        division_name = (s.get("division") or "").strip().lower()
        if not division_name:
            continue
        reading = s.get("latest_reading")
        if not reading or reading.get("water_level") is None:
            continue
        wl = float(reading["water_level"])
        existing = division_sensor_map.get(division_name)
        if existing is None or wl > existing["water_level"]:
            division_sensor_map[division_name] = {
                "water_level": wl,
                "sensor_name": s["name"],
                "rain":        reading.get("rain"),
                "timestamp":   reading.get("timestamp"),
            }

    fc = _all_features()
    for feat in fc["features"]:
        division_name = feat["properties"].get("division", "").strip().lower()
        live = division_sensor_map.get(division_name)
        if live:
            wl = live["water_level"]
            feat["properties"]["live_water_level"] = wl
            feat["properties"]["live_sensor_name"] = live["sensor_name"]
            feat["properties"]["live_rain"]        = bool(live["rain"]) if live["rain"] is not None else None
            feat["properties"]["live_timestamp"]   = live["timestamp"]
            feat["properties"]["live_risk"] = (
                "CRITICAL" if wl >= 45 else "DANGER" if wl >= 35 else "ELEVATED" if wl >= 25 else "WATCH" if wl >= 15 else "SAFE"
            )
        else:
            feat["properties"]["live_water_level"] = None
            feat["properties"]["live_sensor_name"] = None
            feat["properties"]["live_rain"]        = None
            feat["properties"]["live_timestamp"]   = None
            feat["properties"]["live_risk"]        = None

    aggregate_wards(fc["features"], _sensors)
    return jsonify(fc)


# ── Admin CRUD ─────────────────────────────────────────────────────────────────

@wards_bp.route("/wards", methods=["POST"])
@permission_required("manage_wards")
def create_ward():
    caller = request.current_user
    data = request.json or {}

    name        = data.get("division", "").strip()
    coordinates = data.get("coordinates")

    if not name:
        return jsonify({"error": "Division name is required"}), 400
    if not coordinates or len(coordinates) < 3:
        return jsonify({"error": "At least 3 coordinate points required"}), 400

    if coordinates[0] != coordinates[-1]:
        coordinates = coordinates + [coordinates[0]]

    wid = str(uuid.uuid4())[:8]
    feature = {
        "type": "Feature",
        "properties": {
            "_id":        wid,
            "division":   name,
            "score":      50,
            "_source":    "custom",
            "created_by": caller["username"],
        },
        "geometry": {
            "type": "Polygon",
            "coordinates": [coordinates],
        },
    }
    _custom_divisions[wid] = feature
    db_upsert_ward(wid, name, 50, caller["username"], coordinates)
    return jsonify(feature), 201


@wards_bp.route("/wards/<wid>", methods=["PUT"])
@permission_required("manage_wards")
def update_ward(wid):
    if wid not in _custom_divisions:
        return jsonify({"error": "Division not found"}), 404

    data = request.json or {}
    feat = _custom_divisions[wid]

    if "division" in data and data["division"].strip():
        feat["properties"]["division"] = data["division"].strip()
    if "coordinates" in data and len(data["coordinates"]) >= 3:
        coords = data["coordinates"]
        if coords[0] != coords[-1]:
            coords = coords + [coords[0]]
        feat["geometry"]["coordinates"] = [coords]

    db_upsert_ward(
        wid,
        feat["properties"]["division"],
        feat["properties"]["score"],
        feat["properties"]["created_by"],
        feat["geometry"]["coordinates"][0],
    )
    return jsonify(feat)


@wards_bp.route("/wards/<wid>", methods=["DELETE"])
@permission_required("manage_wards")
def delete_ward(wid):
    if wid not in _custom_divisions:
        return jsonify({"error": "Division not found"}), 404
    db_delete_ward(wid)
    del _custom_divisions[wid]
    return jsonify({"message": f"Division '{wid}' deleted"})
