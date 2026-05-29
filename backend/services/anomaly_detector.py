"""
Time-Series Anomaly Detection Service

Detects abnormal water-level rise rates using:
1. Z-score method (default): z-score on rolling window of last 20 readings
2. Isolation Forest: sklearn IsolationForest on last 50 readings

An anomaly is flagged when:
- Rise rate (current_wl - min(recent_wls in 5min window)) > RISE_THRESHOLD_CM
- OR z-score of current reading > 3.0 (zscore method)
- OR IsolationForest predicts -1 (isolation_forest method)

Requires at least 3 readings in the 5-minute window to run detection.
"""
import os
import datetime
from database import db_insert_anomaly_event

RISE_THRESHOLD_CM = float(os.getenv("ANOMALY_RISE_THRESHOLD_CM", "10"))
DEFAULT_METHOD = "zscore"


def _get_recent_readings(sensor_id: str, minutes: int = 5) -> list:
    """Fetch readings for a sensor from the last N minutes."""
    try:
        from database import get_conn
        cutoff = (datetime.datetime.utcnow() - datetime.timedelta(minutes=minutes)).isoformat()
        with get_conn() as conn:
            rows = conn.execute(
                """SELECT water_level, timestamp FROM iot_data
                   WHERE sensor_id = ? AND water_level IS NOT NULL
                   AND timestamp >= ?
                   ORDER BY timestamp ASC""",
                (str(sensor_id), cutoff)
            ).fetchall()
        return [{"water_level": r["water_level"], "timestamp": r["timestamp"]} for r in rows]
    except Exception:
        return []


def _get_rolling_readings(sensor_id: str, limit: int = 20) -> list:
    """Fetch last N water_level readings for a sensor (for z-score rolling window)."""
    try:
        from database import get_conn
        with get_conn() as conn:
            rows = conn.execute(
                """SELECT water_level FROM iot_data
                   WHERE sensor_id = ? AND water_level IS NOT NULL
                   ORDER BY id DESC LIMIT ?""",
                (str(sensor_id), limit)
            ).fetchall()
        return [r["water_level"] for r in rows]
    except Exception:
        return []


def detect_anomaly(sensor_id: str, current_wl: float, current_ts: str,
                   method: str = DEFAULT_METHOD):
    """
    Run anomaly detection for a sensor reading.

    Args:
        sensor_id: sensor identifier
        current_wl: current water level in cm
        current_ts: ISO timestamp of current reading
        method: 'zscore' (default) or 'isolation_forest'

    Returns:
        Anomaly dict if detected, None otherwise.
    """
    if current_wl is None:
        return None

    recent = _get_recent_readings(str(sensor_id), minutes=5)

    # Need at least 3 readings in the 5-minute window
    if len(recent) < 3:
        return None

    recent_wls = [r["water_level"] for r in recent]
    rise_rate = current_wl - min(recent_wls)

    anomaly_detected = False
    detected_method = method

    if method == "isolation_forest":
        anomaly_detected = _isolation_forest_detect(sensor_id, current_wl)
        detected_method = "isolation_forest"
    else:
        # Z-score method
        rolling = _get_rolling_readings(str(sensor_id), limit=20)
        if len(rolling) >= 3:
            import statistics
            try:
                mean = statistics.mean(rolling)
                stdev = statistics.stdev(rolling)
                if stdev > 0:
                    z_score = abs((current_wl - mean) / stdev)
                    if z_score > 3.0:
                        anomaly_detected = True
            except Exception:
                pass

        # Also check rise rate threshold
        if rise_rate > RISE_THRESHOLD_CM:
            anomaly_detected = True

        detected_method = "zscore"

    if not anomaly_detected:
        return None

    # Record anomaly in DB
    try:
        db_insert_anomaly_event(
            sensor_id=str(sensor_id),
            detected_at=current_ts,
            rise_rate=round(rise_rate, 2),
            method=detected_method,
            water_level=current_wl,
        )
    except Exception as e:
        print(f"[AnomalyDetector] Failed to insert anomaly event: {e}")

    anomaly = {
        "sensor_id":               str(sensor_id),
        "detected_at":             current_ts,
        "rise_rate_cm_per_5min":   round(rise_rate, 2),
        "method":                  detected_method,
        "water_level_at_detection": current_wl,
    }
    print(f"[AnomalyDetector] ANOMALY: sensor={sensor_id} rise={rise_rate:.1f}cm method={detected_method}")
    return anomaly


def _isolation_forest_detect(sensor_id: str, current_wl: float) -> bool:
    """Use IsolationForest on last 50 readings to detect anomaly."""
    try:
        from database import get_conn
        with get_conn() as conn:
            rows = conn.execute(
                """SELECT water_level FROM iot_data
                   WHERE sensor_id = ? AND water_level IS NOT NULL
                   ORDER BY id DESC LIMIT 50""",
                (str(sensor_id),)
            ).fetchall()

        wls = [r["water_level"] for r in rows]
        if len(wls) < 10:
            return False

        from sklearn.ensemble import IsolationForest
        import numpy as np

        X = np.array(wls).reshape(-1, 1)
        clf = IsolationForest(contamination=0.1, random_state=42)
        clf.fit(X)
        pred = clf.predict([[current_wl]])
        return pred[0] == -1  # -1 means anomaly

    except Exception as e:
        print(f"[AnomalyDetector] IsolationForest error: {e}")
        return False
