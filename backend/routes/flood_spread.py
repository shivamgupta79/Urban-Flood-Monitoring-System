"""
Flood Spread Prediction API

GET  /flood-spread/<ward_id>  — spread prediction for one ward
GET  /flood-spread/all        — all HIGH/CRITICAL wards + neighbors
"""
from flask import Blueprint, jsonify
from services.flood_spread import get_spread_for_ward, _adjacency

flood_spread_bp = Blueprint('flood_spread', __name__)


@flood_spread_bp.route("/flood-spread/<path:ward_id>", methods=["GET"])
def get_ward_spread(ward_id):
    """Return flood spread prediction for a specific ward."""
    try:
        result = get_spread_for_ward(ward_id)
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@flood_spread_bp.route("/flood-spread/all", methods=["GET"])
def get_all_spread():
    """
    Return spread predictions for all wards currently at HIGH or CRITICAL risk,
    sorted by highest spread_probability descending.
    """
    try:
        from routes.sensors import _sensors

        # Find all divisions with HIGH or CRITICAL sensors
        high_critical_divisions = set()
        for sensor in _sensors.values():
            if not sensor.get("active"):
                continue
            reading = sensor.get("latest_reading")
            if not reading or reading.get("water_level") is None:
                continue
            wl = float(reading["water_level"])
            if wl >= 35:  # HIGH or CRITICAL threshold
                div = (sensor.get("division") or "").strip()
                if div:
                    high_critical_divisions.add(div)

        results = []
        for ward_id in high_critical_divisions:
            spread = get_spread_for_ward(ward_id)
            # Collect all neighbor spread probabilities for sorting
            max_prob = 0.0
            for n in spread.get("direct_neighbors", []):
                max_prob = max(max_prob, n.get("spread_probability", 0))
            spread["_max_neighbor_prob"] = max_prob
            results.append(spread)

        # Sort by highest neighbor spread probability descending
        results.sort(key=lambda x: x["_max_neighbor_prob"], reverse=True)
        for r in results:
            r.pop("_max_neighbor_prob", None)

        return jsonify(results)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
