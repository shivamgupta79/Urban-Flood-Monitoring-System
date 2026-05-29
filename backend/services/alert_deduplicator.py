"""
Alert Deduplication Service

Suppresses repeated alerts for the same sensor within a configurable
cooldown window. Always allows escalation (higher risk level).

Risk order: LOW < MEDIUM < HIGH < CRITICAL
"""
import os
import datetime
import threading
from database import (
    db_get_all_dedup_state, db_upsert_dedup_state,
    db_get_dedup_config, db_set_dedup_config,
)

RISK_ORDER = {"LOW": 0, "MEDIUM": 1, "HIGH": 2, "CRITICAL": 3}

# Cooldown window in minutes — configurable via env var or admin API
COOLDOWN_MINUTES = int(os.getenv("ALERT_COOLDOWN_MINUTES", "10"))

# In-memory state: sensor_id → {"risk_level": str, "last_sent_at": ISO str}
_last_alert: dict = {}
_lock = threading.Lock()

# Suppression log: list of dicts for stats reporting
_suppression_log: list = []
_suppression_counts: dict = {}  # sensor_id → count


def load_dedup_state():
    """Load persisted dedup state from DB into memory. Called on app startup."""
    global _last_alert, COOLDOWN_MINUTES
    _last_alert = db_get_all_dedup_state()

    # Load cooldown from DB (overrides env var if set by admin)
    stored = db_get_dedup_config("cooldown_minutes")
    if stored is not None:
        try:
            COOLDOWN_MINUTES = int(stored)
        except ValueError:
            pass

    print(f"[AlertDedup] Loaded {len(_last_alert)} sensor states, cooldown={COOLDOWN_MINUTES}min")


def should_send_alert(sensor_id: str, risk_level: str) -> bool:
    """
    Returns True if the alert should be dispatched.

    Suppresses if:
    - Same sensor_id
    - Same or lower risk_level
    - Within COOLDOWN_MINUTES of last sent alert

    Always allows escalation (higher risk level than last sent).
    """
    if not sensor_id or risk_level not in RISK_ORDER:
        return True  # unknown sensor or risk — allow through

    with _lock:
        last = _last_alert.get(str(sensor_id))

        if last is None:
            # No previous alert for this sensor — always send
            return True

        last_risk = last.get("risk_level", "LOW")
        last_sent_str = last.get("last_sent_at", "")

        # Check escalation: if new risk is higher, always send
        if RISK_ORDER.get(risk_level, 0) > RISK_ORDER.get(last_risk, 0):
            return True

        # Check cooldown window
        try:
            last_sent = datetime.datetime.fromisoformat(last_sent_str.replace("Z", "+00:00"))
            now = datetime.datetime.now(datetime.timezone.utc)
            elapsed_minutes = (now - last_sent).total_seconds() / 60.0
            if elapsed_minutes >= COOLDOWN_MINUTES:
                return True  # cooldown expired — allow
        except (ValueError, TypeError):
            return True  # can't parse timestamp — allow through

        # Within cooldown at same/lower risk — suppress
        _log_suppression(sensor_id, risk_level, last_risk, elapsed_minutes)
        return False


def record_sent(sensor_id: str, risk_level: str):
    """
    Record that an alert was successfully dispatched for this sensor.
    Updates in-memory state and persists to DB.
    """
    now = datetime.datetime.utcnow().isoformat() + "Z"
    with _lock:
        _last_alert[str(sensor_id)] = {
            "risk_level":   risk_level,
            "last_sent_at": now,
        }
    db_upsert_dedup_state(str(sensor_id), risk_level, now)


def _log_suppression(sensor_id: str, new_risk: str, last_risk: str, elapsed_minutes: float):
    """Log a suppression event for stats reporting."""
    entry = {
        "sensor_id":       sensor_id,
        "suppressed_at":   datetime.datetime.utcnow().isoformat() + "Z",
        "new_risk_level":  new_risk,
        "last_risk_level": last_risk,
        "elapsed_minutes": round(elapsed_minutes, 2),
        "reason":          f"Same/lower risk ({new_risk} <= {last_risk}) within {COOLDOWN_MINUTES}min cooldown",
    }
    _suppression_log.insert(0, entry)
    if len(_suppression_log) > 500:
        _suppression_log.pop()

    _suppression_counts[sensor_id] = _suppression_counts.get(sensor_id, 0) + 1


def get_stats() -> dict:
    """Return deduplication statistics for the admin dashboard."""
    total_suppressed = sum(_suppression_counts.values())
    return {
        "cooldown_minutes":    COOLDOWN_MINUTES,
        "total_suppressed":    total_suppressed,
        "per_sensor_counts":   dict(_suppression_counts),
        "recent_suppressions": _suppression_log[:20],
        "active_sensors":      len(_last_alert),
    }
