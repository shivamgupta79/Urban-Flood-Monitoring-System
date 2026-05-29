"""
SQLite persistence layer for the Flood Monitor backend.
All tables are created on first run; data survives restarts.
"""
import os
import json
import sqlite3

DB_PATH = os.path.join(os.path.dirname(__file__), "data", "flood_monitor.db")


def get_conn():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA foreign_keys=ON")
    return conn


def init_db():
    """Create all tables if they don't exist."""
    with get_conn() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            username      TEXT PRIMARY KEY,
            password_hash BLOB NOT NULL,
            role          TEXT NOT NULL DEFAULT 'engineer',
            permissions   TEXT NOT NULL DEFAULT '[]',
            created_by    TEXT NOT NULL DEFAULT 'system'
        );

        CREATE TABLE IF NOT EXISTS sensors (
            id             TEXT PRIMARY KEY,
            name           TEXT NOT NULL,
            lat            REAL NOT NULL,
            lng            REAL NOT NULL,
            division       TEXT DEFAULT '',
            description    TEXT DEFAULT '',
            active         INTEGER DEFAULT 1,
            created_by     TEXT DEFAULT '',
            latest_reading TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS wards (
            id          TEXT PRIMARY KEY,
            name        TEXT NOT NULL,
            score       INTEGER DEFAULT 50,
            created_by  TEXT DEFAULT '',
            coordinates TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alert_preferences (
            user_id          TEXT PRIMARY KEY,
            web              INTEGER DEFAULT 1,
            sms              INTEGER DEFAULT 0,
            whatsapp         INTEGER DEFAULT 0,
            telegram         INTEGER DEFAULT 0,
            phone            TEXT DEFAULT '',
            telegram_chat_id TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS alert_history (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            message    TEXT NOT NULL,
            risk_level TEXT NOT NULL,
            timestamp  TEXT NOT NULL,
            user_id    TEXT DEFAULT 'default',
            channels   TEXT DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS iot_data (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            sensor_id   TEXT,
            water_level REAL,
            rain        INTEGER,
            timestamp   TEXT NOT NULL,
            raw         TEXT DEFAULT '{}'
        );

        CREATE TABLE IF NOT EXISTS model_versions (
            version_id        TEXT PRIMARY KEY,
            timestamp         TEXT NOT NULL,
            sample_count      INTEGER NOT NULL,
            training_accuracy REAL NOT NULL,
            file_path         TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS division_geo (
            division_name TEXT PRIMARY KEY,
            elev          REAL NOT NULL DEFAULT 0.4,
            drain         REAL NOT NULL DEFAULT 0.4,
            updated_by    TEXT NOT NULL DEFAULT 'system',
            updated_at    TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS anomaly_events (
            id                       INTEGER PRIMARY KEY AUTOINCREMENT,
            sensor_id                TEXT NOT NULL,
            detected_at              TEXT NOT NULL,
            rise_rate_cm_per_5min    REAL NOT NULL,
            method                   TEXT NOT NULL DEFAULT 'zscore',
            water_level_at_detection REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alert_dedup_state (
            sensor_id    TEXT PRIMARY KEY,
            risk_level   TEXT NOT NULL,
            last_sent_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS alert_dedup_config (
            key   TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ward_adjacency (
            ward_id                TEXT NOT NULL,
            adjacent_ward_id       TEXT NOT NULL,
            shared_boundary_length REAL NOT NULL DEFAULT 1.0,
            PRIMARY KEY (ward_id, adjacent_ward_id)
        );
        """)
    # Migrate: rename 'ward' column to 'division' if old schema exists
    _migrate_sensors_ward_to_division()


def _migrate_sensors_ward_to_division():
    """Rename 'ward' column to 'division' in sensors table if needed."""
    with get_conn() as conn:
        cols = [row[1] for row in conn.execute("PRAGMA table_info(sensors)").fetchall()]
        if "ward" in cols and "division" not in cols:
            conn.executescript("""
                ALTER TABLE sensors RENAME COLUMN ward TO division;
            """)
        elif "ward" in cols and "division" in cols:
            # Both exist — copy ward into division where division is empty, then ignore ward
            # SQLite doesn't support DROP COLUMN in older versions; leave ward in place but unused
            conn.execute("UPDATE sensors SET division = ward WHERE division = '' OR division IS NULL")


# ── Users ──────────────────────────────────────────────────────────────────────

def db_get_all_users():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM users").fetchall()
    return {r["username"]: {
        "password_hash": r["password_hash"],
        "role":          r["role"],
        "permissions":   json.loads(r["permissions"]),
        "created_by":    r["created_by"],
    } for r in rows}


def db_upsert_user(username, password_hash, role, permissions, created_by):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO users (username, password_hash, role, permissions, created_by)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(username) DO UPDATE SET
                password_hash = excluded.password_hash,
                role          = excluded.role,
                permissions   = excluded.permissions,
                created_by    = excluded.created_by
        """, (username, password_hash, role, json.dumps(permissions), created_by))


def db_update_user_fields(username, role=None, permissions=None):
    with get_conn() as conn:
        if role is not None:
            conn.execute("UPDATE users SET role=? WHERE username=?", (role, username))
        if permissions is not None:
            conn.execute("UPDATE users SET permissions=? WHERE username=?",
                         (json.dumps(permissions), username))


def db_delete_user(username):
    with get_conn() as conn:
        conn.execute("DELETE FROM users WHERE username=?", (username,))


# ── Sensors ────────────────────────────────────────────────────────────────────

def db_get_all_sensors():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM sensors").fetchall()
    result = {}
    for r in rows:
        reading = json.loads(r["latest_reading"]) if r["latest_reading"] else None
        result[r["id"]] = {
            "id":             r["id"],
            "name":           r["name"],
            "lat":            r["lat"],
            "lng":            r["lng"],
            "division":       r["division"],
            "description":    r["description"],
            "active":         bool(r["active"]),
            "created_by":     r["created_by"],
            "latest_reading": reading,
        }
    return result


def db_upsert_sensor(sensor):
    reading = json.dumps(sensor.get("latest_reading")) if sensor.get("latest_reading") else None
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO sensors (id, name, lat, lng, division, description, active, created_by, latest_reading)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name           = excluded.name,
                lat            = excluded.lat,
                lng            = excluded.lng,
                division       = excluded.division,
                description    = excluded.description,
                active         = excluded.active,
                created_by     = excluded.created_by,
                latest_reading = excluded.latest_reading
        """, (
            sensor["id"], sensor["name"], sensor["lat"], sensor["lng"],
            sensor.get("division") or sensor.get("ward", ""), sensor.get("description", ""),
            int(sensor.get("active", True)), sensor.get("created_by", ""),
            reading,
        ))


def db_delete_sensor(sid):
    with get_conn() as conn:
        conn.execute("DELETE FROM sensors WHERE id=?", (sid,))


def db_update_sensor_reading(sid, reading):
    # Normalize rain to proper bool before storing as JSON
    if "rain" in reading and reading["rain"] is not None:
        reading = {**reading, "rain": bool(reading["rain"])}
    with get_conn() as conn:
        conn.execute(
            "UPDATE sensors SET latest_reading=?, active=1 WHERE id=?",
            (json.dumps(reading), sid)
        )


# ── Wards ──────────────────────────────────────────────────────────────────────

def db_get_all_wards():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM wards").fetchall()
    result = {}
    for r in rows:
        coords = json.loads(r["coordinates"])
        result[r["id"]] = {
            "type": "Feature",
            "properties": {
                "_id":        r["id"],
                "division":   r["name"],
                "score":      r["score"],
                "_source":    "custom",
                "created_by": r["created_by"],
            },
            "geometry": {
                "type": "Polygon",
                "coordinates": [coords],
            },
        }
    return result


def db_upsert_ward(wid, name, score, created_by, coordinates):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO wards (id, name, score, created_by, coordinates)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
                name        = excluded.name,
                score       = excluded.score,
                created_by  = excluded.created_by,
                coordinates = excluded.coordinates
        """, (wid, name, score, created_by, json.dumps(coordinates)))


def db_delete_ward(wid):
    with get_conn() as conn:
        conn.execute("DELETE FROM wards WHERE id=?", (wid,))


# ── Alert preferences ──────────────────────────────────────────────────────────

def db_get_all_alert_prefs():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM alert_preferences").fetchall()
    return {r["user_id"]: {
        "web":              bool(r["web"]),
        "sms":              bool(r["sms"]),
        "whatsapp":         bool(r["whatsapp"]),
        "telegram":         bool(r["telegram"]),
        "phone":            r["phone"],
        "telegram_chat_id": r["telegram_chat_id"],
    } for r in rows}


def db_upsert_alert_pref(user_id, prefs):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO alert_preferences
                (user_id, web, sms, whatsapp, telegram, phone, telegram_chat_id)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                web              = excluded.web,
                sms              = excluded.sms,
                whatsapp         = excluded.whatsapp,
                telegram         = excluded.telegram,
                phone            = excluded.phone,
                telegram_chat_id = excluded.telegram_chat_id
        """, (
            user_id,
            int(prefs.get("web", False)),
            int(prefs.get("sms", False)),
            int(prefs.get("whatsapp", False)),
            int(prefs.get("telegram", False)),
            prefs.get("phone", ""),
            prefs.get("telegram_chat_id", ""),
        ))


# ── Alert history ──────────────────────────────────────────────────────────────

def db_get_alert_history(limit=50):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM alert_history ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    return [{
        "message":    r["message"],
        "risk_level": r["risk_level"],
        "timestamp":  r["timestamp"],
        "user_id":    r["user_id"],
        "channels":   json.loads(r["channels"]),
    } for r in rows]


def db_insert_alert(message, risk_level, timestamp, user_id, channels):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO alert_history (message, risk_level, timestamp, user_id, channels)
            VALUES (?, ?, ?, ?, ?)
        """, (message, risk_level, timestamp, user_id, json.dumps(channels)))
        # Keep only last 200 rows
        conn.execute("""
            DELETE FROM alert_history WHERE id NOT IN (
                SELECT id FROM alert_history ORDER BY id DESC LIMIT 200
            )
        """)


# ── IoT Data ───────────────────────────────────────────────────────────────────

def db_insert_iot_data(sensor_id, water_level, rain, timestamp, raw):
    # Normalize rain to integer: True/1 → 1, False/0 → 0, None → None
    if rain is None:
        rain_int = None
    elif isinstance(rain, bool):
        rain_int = 1 if rain else 0
    else:
        rain_int = 1 if int(rain) else 0

    with get_conn() as conn:
        conn.execute("""
            INSERT INTO iot_data (sensor_id, water_level, rain, timestamp, raw)
            VALUES (?, ?, ?, ?, ?)
        """, (sensor_id, water_level, rain_int, timestamp, json.dumps(raw)))
        # Keep last 10,000 rows so ML retraining has sufficient history
        conn.execute("""
            DELETE FROM iot_data WHERE id NOT IN (
                SELECT id FROM iot_data ORDER BY id DESC LIMIT 10000
            )
        """)


def db_get_iot_data(limit=50):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM iot_data ORDER BY id DESC LIMIT ?", (limit,)
        ).fetchall()
    result = []
    for r in rows:
        # Use DB columns as source of truth — do NOT trust raw JSON for rain/water_level
        # raw may contain stale values if the record was updated
        rain_val = None
        if r["rain"] is not None:
            rain_val = bool(r["rain"])  # 0 → False, 1 → True
        result.append({
            "sensor_id":   r["sensor_id"],
            "water_level": r["water_level"],
            "rain":        rain_val,
            "timestamp":   r["timestamp"],
        })
    return result


# ── Model Versions ─────────────────────────────────────────────────────────────

def db_insert_model_version(version_id, timestamp, sample_count, training_accuracy, file_path):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO model_versions (version_id, timestamp, sample_count, training_accuracy, file_path)
            VALUES (?, ?, ?, ?, ?)
        """, (version_id, timestamp, sample_count, training_accuracy, file_path))

def db_get_model_versions():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM model_versions ORDER BY timestamp DESC").fetchall()
    return [dict(r) for r in rows]

def db_get_model_version(version_id):
    with get_conn() as conn:
        row = conn.execute("SELECT * FROM model_versions WHERE version_id=?", (version_id,)).fetchone()
    return dict(row) if row else None


# ── Division Geo ───────────────────────────────────────────────────────────────

def db_get_all_division_geo():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM division_geo").fetchall()
    return {r["division_name"]: {"elev": r["elev"], "drain": r["drain"], "updated_by": r["updated_by"], "updated_at": r["updated_at"]} for r in rows}

def db_upsert_division_geo(division_name, elev, drain, updated_by, updated_at):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO division_geo (division_name, elev, drain, updated_by, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(division_name) DO UPDATE SET
                elev       = excluded.elev,
                drain      = excluded.drain,
                updated_by = excluded.updated_by,
                updated_at = excluded.updated_at
        """, (division_name, elev, drain, updated_by, updated_at))

def db_delete_division_geo(division_name):
    with get_conn() as conn:
        conn.execute("DELETE FROM division_geo WHERE division_name=?", (division_name,))


# ── Anomaly Events ─────────────────────────────────────────────────────────────

def db_insert_anomaly_event(sensor_id, detected_at, rise_rate, method, water_level):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO anomaly_events (sensor_id, detected_at, rise_rate_cm_per_5min, method, water_level_at_detection)
            VALUES (?, ?, ?, ?, ?)
        """, (sensor_id, detected_at, rise_rate, method, water_level))

def db_get_anomaly_events(limit=50):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM anomaly_events ORDER BY detected_at DESC LIMIT ?", (limit,)
        ).fetchall()
    return [dict(r) for r in rows]

def db_get_anomaly_events_for_sensor(sensor_id):
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM anomaly_events WHERE sensor_id=? ORDER BY detected_at DESC", (sensor_id,)
        ).fetchall()
    return [dict(r) for r in rows]

def db_get_recent_anomaly_events(minutes=15):
    """Return anomaly events detected within the last N minutes."""
    import datetime
    cutoff = (datetime.datetime.utcnow() - datetime.timedelta(minutes=minutes)).isoformat() + "Z"
    with get_conn() as conn:
        rows = conn.execute(
            "SELECT * FROM anomaly_events WHERE detected_at >= ? ORDER BY detected_at DESC", (cutoff,)
        ).fetchall()
    return [dict(r) for r in rows]


# ── Alert Dedup State ──────────────────────────────────────────────────────────

def db_get_all_dedup_state():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM alert_dedup_state").fetchall()
    return {r["sensor_id"]: {"risk_level": r["risk_level"], "last_sent_at": r["last_sent_at"]} for r in rows}

def db_upsert_dedup_state(sensor_id, risk_level, last_sent_at):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO alert_dedup_state (sensor_id, risk_level, last_sent_at)
            VALUES (?, ?, ?)
            ON CONFLICT(sensor_id) DO UPDATE SET
                risk_level   = excluded.risk_level,
                last_sent_at = excluded.last_sent_at
        """, (sensor_id, risk_level, last_sent_at))

def db_get_dedup_config(key, default=None):
    with get_conn() as conn:
        row = conn.execute("SELECT value FROM alert_dedup_config WHERE key=?", (key,)).fetchone()
    return row["value"] if row else default

def db_set_dedup_config(key, value):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO alert_dedup_config (key, value) VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
        """, (key, str(value)))


# ── Ward Adjacency ─────────────────────────────────────────────────────────────

def db_get_ward_adjacency():
    with get_conn() as conn:
        rows = conn.execute("SELECT * FROM ward_adjacency").fetchall()
    adjacency = {}
    for r in rows:
        adjacency.setdefault(r["ward_id"], []).append({
            "adjacent_ward_id": r["adjacent_ward_id"],
            "shared_boundary_length": r["shared_boundary_length"],
        })
    return adjacency

def db_upsert_ward_adjacency(ward_id, adjacent_ward_id, shared_boundary_length=1.0):
    with get_conn() as conn:
        conn.execute("""
            INSERT INTO ward_adjacency (ward_id, adjacent_ward_id, shared_boundary_length)
            VALUES (?, ?, ?)
            ON CONFLICT(ward_id, adjacent_ward_id) DO UPDATE SET
                shared_boundary_length = excluded.shared_boundary_length
        """, (ward_id, adjacent_ward_id, shared_boundary_length))

def db_clear_ward_adjacency():
    with get_conn() as conn:
        conn.execute("DELETE FROM ward_adjacency")
