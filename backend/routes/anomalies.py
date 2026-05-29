"""
Anomaly Events API

GET /anomalies                    — last 50 anomaly events
GET /anomalies/sensor/<sensor_id> — all anomalies for a specific sensor
"""
from flask import Blueprint, jsonify
from database import db_get_anomaly_events, db_get_anomaly_events_for_sensor

anomalies_bp = Blueprint('anomalies', __name__)


def _enrich_events(events: list) -> list:
    """Add sensor_name and division fields to anomaly events from the sensors cache."""
    try:
        from routes.sensors import _sensors
        for ev in events:
            sid = ev.get("sensor_id", "")
            sensor = _sensors.get(sid)
            if sensor:
                ev["sensor_name"] = sensor.get("name", sid)
                ev["division"]    = sensor.get("division", "")
            else:
                ev.setdefault("sensor_name", sid)
                ev.setdefault("division", "")
    except Exception:
        pass
    return events


@anomalies_bp.route("/anomalies", methods=["GET"])
def get_anomalies():
    """Return the 50 most recent anomaly events ordered by detected_at descending."""
    try:
        events = db_get_anomaly_events(limit=50)
        return jsonify(_enrich_events(events))
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@anomalies_bp.route("/anomalies/sensor/<sensor_id>", methods=["GET"])
def get_sensor_anomalies(sensor_id):
    """Return all anomaly events for a specific sensor ordered by detected_at descending."""
    try:
        events = db_get_anomaly_events_for_sensor(sensor_id)
        return jsonify(_enrich_events(events))
    except Exception as e:
        return jsonify({"error": str(e)}), 500
