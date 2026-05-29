import datetime
from flask import Blueprint, request, jsonify
from services.alert_sender import dispatch_alerts, dispatch_channel_broadcast
from routes.auth import admin_required, login_required
from database import (
    db_get_all_alert_prefs, db_upsert_alert_pref,
    db_get_alert_history, db_insert_alert
)

alerts_bp = Blueprint('alerts', __name__)

_user_prefs    = {}
_alert_history = []


def _load_alerts():
    global _user_prefs, _alert_history
    _user_prefs    = db_get_all_alert_prefs()
    _alert_history = db_get_alert_history(200)


@alerts_bp.route("/alerts/preferences", methods=["POST"])
@login_required
def save_preferences():
    data    = request.json
    user_id = data.get("user_id", "default")
    prefs = {
        "web":              bool(data.get("web", False)),
        "sms":              bool(data.get("sms", False)),
        "whatsapp":         bool(data.get("whatsapp", False)),
        "telegram":         bool(data.get("telegram", False)),
        "phone":            data.get("phone", ""),
        "telegram_chat_id": data.get("telegram_chat_id", ""),
    }
    _user_prefs[user_id] = prefs
    db_upsert_alert_pref(user_id, prefs)
    return jsonify({"status": "saved", "preferences": prefs})


@alerts_bp.route("/alerts/preferences/<user_id>", methods=["GET"])
@login_required
def get_preferences(user_id):
    prefs = _user_prefs.get(user_id, {
        "web": True, "sms": False, "phone": "",
    })
    return jsonify(prefs)


@alerts_bp.route("/alerts/send", methods=["POST"])
def send_alert():
    data       = request.json
    user_id    = data.get("user_id", "default")
    message    = data.get("message", "⚠️ Flood Risk Alert!")
    risk_level = data.get("risk_level", "HIGH")
    prefs      = _user_prefs.get(user_id, {"web": True})

    if risk_level not in ("HIGH", "MEDIUM"):
        return jsonify({"status": "skipped"})

    # Per-user channels (web + SMS)
    results = dispatch_alerts(prefs, message)

    # Public channel broadcast → WhatsApp Channel + Telegram Channel
    results.update(dispatch_channel_broadcast(message))

    timestamp = datetime.datetime.utcnow().isoformat() + "Z"
    entry = {
        "message":    message,
        "risk_level": risk_level,
        "timestamp":  timestamp,
        "user_id":    user_id,
        "channels":   results,
    }
    _alert_history.insert(0, entry)
    if len(_alert_history) > 200:
        _alert_history.pop()
    db_insert_alert(message, risk_level, timestamp, user_id, results)
    return jsonify({"status": "dispatched", "channels": results})


@alerts_bp.route("/alerts/history", methods=["GET"])
def get_alert_history():
    return jsonify(_alert_history[:50])


@alerts_bp.route("/alerts/test", methods=["POST"])
@admin_required
def test_alert():
    """Test all channels — per-user + public broadcast."""
    data    = request.json or {}
    user_id = data.get("user_id", "default")
    prefs   = _user_prefs.get(user_id, {"web": True})
    msg     = "🧪 Test Alert from Urban Flood Monitoring System"
    results = dispatch_alerts(prefs, msg)
    results.update(dispatch_channel_broadcast(msg))
    return jsonify({"status": "test_sent", "channels": results})


@alerts_bp.route("/alerts/broadcast", methods=["POST"])
@admin_required
def broadcast_to_channels():
    """Manually push a message to WhatsApp Channel + Telegram Channel."""
    data    = request.json or {}
    message = data.get("message", "⚠️ Flood Risk Alert from Urban Flood Monitoring System")
    results = dispatch_channel_broadcast(message)

    timestamp = datetime.datetime.utcnow().isoformat() + "Z"
    entry = {
        "message":    message,
        "risk_level": data.get("risk_level", "HIGH"),
        "timestamp":  timestamp,
        "user_id":    "broadcast",
        "channels":   results,
    }
    _alert_history.insert(0, entry)
    if len(_alert_history) > 200:
        _alert_history.pop()
    db_insert_alert(message, entry["risk_level"], timestamp, "broadcast", results)
    return jsonify({"status": "broadcast_sent", "channels": results})


@alerts_bp.route("/alerts/channel-status", methods=["GET"])
def channel_status():
    """Returns which public channels are configured (without exposing secrets)."""
    import os
    return jsonify({
        "whatsapp_channel": bool(
            os.getenv("META_WHATSAPP_TOKEN") and
            os.getenv("META_PHONE_NUMBER_ID") and
            os.getenv("META_CHANNEL_ID")
        ),
        "telegram_channel": bool(
            os.getenv("TELEGRAM_BOT_TOKEN") and
            os.getenv("TELEGRAM_CHANNEL_ID")
        ),
    })


# ── NLP Situation Report endpoints ────────────────────────────────────────────

@alerts_bp.route("/alerts/situation-report", methods=["GET"])
def get_situation_report():
    """
    Generate a situation report from current sensor state.
    Query params:
      ?format=json   → structured JSON object
      ?format=short  → condensed plain text <= 320 chars
      (default)      → full plain text
    """
    from flask import request as req
    from routes.sensors import _sensors
    from services.nlp_summarizer import generate_situation_report, format_short
    from database import db_get_recent_anomaly_events

    fmt = req.args.get("format", "text").lower()

    sensors_list = list(_sensors.values())
    anomalies = []
    try:
        anomalies = db_get_recent_anomaly_events(minutes=15)
    except Exception:
        pass

    report = generate_situation_report(sensors_list, anomalies)

    if fmt == "json":
        return jsonify(report)
    elif fmt == "short":
        return jsonify({"report": format_short(report), "format": "short"})
    else:
        return jsonify({"report": report["full_text"], "format": "text"})


@alerts_bp.route("/alerts/broadcast-report", methods=["POST"])
@admin_required
def broadcast_situation_report():
    """Generate a situation report and broadcast it to WhatsApp + Telegram channels."""
    from routes.sensors import _sensors
    from services.nlp_summarizer import generate_situation_report
    from database import db_get_recent_anomaly_events

    sensors_list = list(_sensors.values())
    anomalies = []
    try:
        anomalies = db_get_recent_anomaly_events(minutes=15)
    except Exception:
        pass

    report = generate_situation_report(sensors_list, anomalies)
    message = report["full_text"]

    results = dispatch_channel_broadcast(message)

    timestamp = datetime.datetime.utcnow().isoformat() + "Z"
    entry = {
        "message":    message,
        "risk_level": report["overall_status"],
        "timestamp":  timestamp,
        "user_id":    "situation_report",
        "channels":   results,
    }
    _alert_history.insert(0, entry)
    if len(_alert_history) > 200:
        _alert_history.pop()
    db_insert_alert(message, report["overall_status"], timestamp, "situation_report", results)

    return jsonify({
        "status":         "broadcast_sent",
        "overall_status": report["overall_status"],
        "channels":       results,
    })
