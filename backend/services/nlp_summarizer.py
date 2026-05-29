"""
NLP-Based Alert Summarization Service

Generates human-readable situation reports from current sensor state
using a template-based approach (no external LLM APIs required).

Report formats:
- full text (default): multi-line plain text
- short: condensed single paragraph <= 320 characters
- json: structured dict with all fields
"""
import datetime

RISK_ORDER = {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}

RECOMMENDED_ACTIONS = {
    "CRITICAL":  "EVACUATE immediately. Follow marked evacuation routes to assembly points.",
    "HIGH":      "Prepare to evacuate. Monitor official channels closely and stay alert.",
    "MEDIUM":    "Stay alert. Avoid low-lying areas, waterways, and flood-prone zones.",
    "LOW":       "No immediate action required. Continue monitoring sensor readings.",
    "ALL_CLEAR": "All systems normal. No flood risk detected at this time.",
}

STATUS_EMOJI = {
    "CRITICAL":  "🚨",
    "HIGH":      "⚠️",
    "MEDIUM":    "🔶",
    "LOW":       "✅",
    "ALL_CLEAR": "✅",
}


def _get_sensor_risk_level(sensor: dict) -> str:
    """Derive risk level from sensor's latest water level reading."""
    reading = sensor.get("latest_reading")
    if not reading or reading.get("water_level") is None:
        return "LOW"
    wl = float(reading["water_level"])
    if wl >= 45:
        return "CRITICAL"
    if wl >= 35:
        return "HIGH"
    if wl >= 25:
        return "MEDIUM"
    return "LOW"


def generate_situation_report(sensors: list, anomalies: list = None) -> dict:
    """
    Generate a structured situation report from current sensor state.

    Args:
        sensors: list of sensor dicts (from _sensors cache)
        anomalies: list of recent anomaly event dicts (optional)

    Returns:
        Structured report dict with all fields.
    """
    if anomalies is None:
        anomalies = []

    timestamp = datetime.datetime.utcnow().strftime("%Y-%m-%d %H:%M UTC")

    critical_sensors = []
    high_sensors = []
    medium_sensors = []
    safe_divisions = set()
    unsafe_divisions = set()

    active_sensors = [s for s in sensors if s.get("active") and s.get("latest_reading")]

    for sensor in active_sensors:
        risk = _get_sensor_risk_level(sensor)
        reading = sensor.get("latest_reading", {})
        wl = reading.get("water_level")
        name = sensor.get("name", "Unknown Sensor")
        division = sensor.get("division", "Unknown Division")

        entry = {
            "sensor_name": name,
            "division":    division,
            "water_level": wl,
            "risk_level":  risk,
        }

        if risk == "CRITICAL":
            critical_sensors.append(entry)
            unsafe_divisions.add(division)
        elif risk == "HIGH":
            high_sensors.append(entry)
            unsafe_divisions.add(division)
        elif risk == "MEDIUM":
            unsafe_divisions.add(division)
        else:
            safe_divisions.add(division)

    safe_divisions -= unsafe_divisions

    # Determine overall status
    if critical_sensors:
        overall_status = "CRITICAL"
    elif high_sensors:
        overall_status = "HIGH"
    elif any(_get_sensor_risk_level(s) == "MEDIUM" for s in active_sensors):
        overall_status = "MEDIUM"
    elif active_sensors:
        overall_status = "ALL_CLEAR"
    else:
        overall_status = "ALL_CLEAR"

    recommended_action = RECOMMENDED_ACTIONS.get(overall_status, RECOMMENDED_ACTIONS["ALL_CLEAR"])

    # Format anomaly summaries (use sensor name, not ID)
    anomaly_summaries = []
    sensor_name_map = {s.get("id", ""): s.get("name", s.get("id", "")) for s in sensors}
    for a in anomalies:
        sid = a.get("sensor_id", "")
        sensor_name = sensor_name_map.get(sid, sid)
        anomaly_summaries.append({
            "sensor_name": sensor_name,
            "rise_rate":   a.get("rise_rate_cm_per_5min", 0),
            "detected_at": a.get("detected_at", ""),
        })

    report = {
        "timestamp":          timestamp,
        "overall_status":     overall_status,
        "critical_sensors":   critical_sensors,
        "high_sensors":       high_sensors,
        "safe_divisions":     sorted(safe_divisions),
        "anomalies":          anomaly_summaries,
        "recommended_action": recommended_action,
        "full_text":          "",
    }

    report["full_text"] = format_full_text(report)
    return report


def format_full_text(report: dict) -> str:
    """Render the structured report as a multi-line plain-text string."""
    lines = []
    emoji = STATUS_EMOJI.get(report["overall_status"], "ℹ️")

    lines.append(f"🌊 FLOOD SITUATION REPORT — {report['timestamp']}")
    lines.append(f"Status: {emoji} {report['overall_status']}")
    lines.append("━" * 42)

    if report["critical_sensors"]:
        lines.append("🚨 CRITICAL SENSORS:")
        for s in report["critical_sensors"]:
            lines.append(f"  • {s['sensor_name']} ({s['division']}) — {s['water_level']} cm — CRITICAL")

    if report["high_sensors"]:
        lines.append("⚠️  HIGH RISK SENSORS:")
        for s in report["high_sensors"]:
            lines.append(f"  • {s['sensor_name']} ({s['division']}) — {s['water_level']} cm — HIGH")

    if report["safe_divisions"]:
        safe_list = ", ".join(report["safe_divisions"])
        lines.append(f"✅ SAFE DIVISIONS: {safe_list}")

    if report["anomalies"]:
        lines.append("📈 RAPID RISE ALERTS (last 15 min):")
        for a in report["anomalies"]:
            lines.append(f"  • {a['sensor_name']} rising {a['rise_rate']:.1f} cm/5min")

    lines.append("━" * 42)
    lines.append(f"ACTION: {report['recommended_action']}")

    return "\n".join(lines)


def format_short(report: dict) -> str:
    """Return a condensed single-paragraph version <= 320 characters for SMS."""
    status = report["overall_status"]
    ts = report["timestamp"]

    if status == "ALL_CLEAR":
        text = f"[{ts}] FLOOD STATUS: ALL CLEAR. No flood risk detected."
    else:
        critical_count = len(report["critical_sensors"])
        high_count = len(report["high_sensors"])
        parts = []
        if critical_count:
            parts.append(f"{critical_count} CRITICAL")
        if high_count:
            parts.append(f"{high_count} HIGH")
        risk_summary = ", ".join(parts) if parts else status
        action = report["recommended_action"][:80]
        text = f"[{ts}] FLOOD ALERT: {risk_summary} sensor(s). {action}"

    if len(text) > 320:
        text = text[:317] + "..."
    return text
