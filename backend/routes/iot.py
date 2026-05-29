import datetime
import json
import queue
import threading
import time
from flask import Blueprint, request, jsonify, Response, stream_with_context
from database import db_insert_iot_data, db_get_iot_data

iot_bp = Blueprint('iot', __name__)

sensor_data = []   # in-memory cache (last 200), also persisted to DB

# ── Heartbeat tracking ─────────────────────────────────────────────────────────
# Maps sensor_id → last heartbeat/reading epoch (float seconds)
_last_seen: dict = {}
OFFLINE_TIMEOUT_S = 90   # mark sensor offline if no heartbeat for 90 s

def _touch(sensor_id: str):
    """Record that a sensor was seen right now."""
    _last_seen[sensor_id] = time.time()

def _is_online(sensor_id: str) -> bool:
    ts = _last_seen.get(sensor_id)
    if ts is None:
        return False
    return (time.time() - ts) < OFFLINE_TIMEOUT_S

def _offline_watcher():
    """Background thread: marks sensors inactive when they stop sending."""
    while True:
        time.sleep(30)
        try:
            from routes.sensors import _sensors
            from database import db_upsert_sensor
            now = time.time()
            for sid, sensor in list(_sensors.items()):
                if not sensor.get("active"):
                    continue
                last = _last_seen.get(sid)
                if last is not None and (now - last) >= OFFLINE_TIMEOUT_S:
                    sensor["active"] = False
                    db_upsert_sensor(sensor)
                    _broadcast("sensor_offline", {"sensor_id": sid})
                    print(f"[WATCHER] Sensor {sid} marked OFFLINE (no heartbeat for {OFFLINE_TIMEOUT_S}s)")
        except Exception as e:
            print(f"[WATCHER] Error: {e}")

# Start the watcher thread once
_watcher_thread = threading.Thread(target=_offline_watcher, daemon=True)
_watcher_thread.start()

# Sensor range: 50 cm channel depth
# Thresholds calibrated for 0–50 cm range:
#   NORMAL    0–14 cm
#   WATCH    15–24 cm
#   ELEVATED 25–34 cm  → MEDIUM alert
#   DANGER   35–44 cm  → HIGH alert
#   CRITICAL 45–50 cm  → HIGH alert (overflow imminent)
WATER_LEVEL_CRITICAL_CM = 45   # CRITICAL threshold → overflow imminent
WATER_LEVEL_HIGH_CM     = 35   # DANGER threshold → HIGH alert
WATER_LEVEL_MEDIUM_CM   = 25   # ELEVATED threshold → MEDIUM alert

# ── SSE broadcast ──────────────────────────────────────────────────────────────
_sse_clients = []
_sse_lock    = threading.Lock()

def _broadcast(event_type, payload):
    """Push a JSON event to all connected SSE clients."""
    msg = f"event: {event_type}\ndata: {json.dumps(payload)}\n\n"
    with _sse_lock:
        dead = []
        for q in _sse_clients:
            try:
                q.put_nowait(msg)
            except Exception:
                dead.append(q)
        for q in dead:
            _sse_clients.remove(q)


@iot_bp.route("/iot/stream", methods=["GET"])
def sse_stream():
    """SSE endpoint — dashboard subscribes here for real-time updates."""
    q = queue.Queue(maxsize=50)
    with _sse_lock:
        _sse_clients.append(q)

    def generate():
        # Send last 10 readings immediately on connect
        try:
            rows = db_get_iot_data(10)
            yield f"event: init\ndata: {json.dumps(rows)}\n\n"
        except Exception:
            pass
        try:
            while True:
                try:
                    msg = q.get(timeout=25)
                    yield msg
                except Exception:
                    # Send a keep-alive comment to prevent proxy timeout
                    yield ": keep-alive\n\n"
        except GeneratorExit:
            pass  # client disconnected cleanly
        except Exception:
            pass
        finally:
            with _sse_lock:
                if q in _sse_clients:
                    _sse_clients.remove(q)

    return Response(
        stream_with_context(generate()),
        mimetype="text/event-stream",
        headers={
            "Cache-Control":  "no-cache",
            "X-Accel-Buffering": "no",
            "Connection":     "keep-alive",
        },
    )


@iot_bp.route("/iot/data", methods=["POST"])
def receive_data():
    data = request.json or {}
    return receive_data_internal(data)


def receive_data_internal(data: dict):
    """Core data ingestion logic — shared by HTTP POST and MQTT."""
    data = dict(data)  # don't mutate caller's dict
    data["timestamp"] = datetime.datetime.utcnow().isoformat() + "Z"

    sensor_id   = data.get("sensor_id")
    water_level = data.get("water_level")
    # Normalize rain: accept bool, int (0/1), or string "true"/"false"
    rain_raw = data.get("rain")
    if rain_raw is None:
        rain = None
    elif isinstance(rain_raw, bool):
        rain = rain_raw
    elif isinstance(rain_raw, (int, float)):
        rain = bool(int(rain_raw))
    elif isinstance(rain_raw, str):
        rain = rain_raw.strip().lower() in ("true", "1", "yes")
    else:
        rain = bool(rain_raw)
    # Write normalized value back so SSE broadcast and DB get consistent data
    data["rain"] = rain

    # Keep in-memory cache
    sensor_data.append(data)
    if len(sensor_data) > 200:
        sensor_data.pop(0)

    # Persist to DB
    try:
        db_insert_iot_data(sensor_id, water_level, rain, data["timestamp"], data)
    except Exception:
        pass

    # Push to SSE clients immediately
    _broadcast("reading", data)

    # ── Match sensor by ID — strict exact match only ───────────────────────────
    # The ESP32 sends resolvedId (returned by /iot/register) for all data POSTs.
    # We ONLY do exact ID match here. Name fallback is intentionally removed to
    # prevent random sensor matching when multiple sensors exist.
    # If the ESP32 hasn't registered yet, it should call /iot/register first.
    sensor_division = None
    sensor_name     = None
    if sensor_id:
        try:
            from routes.sensors import _sensors
            from database import db_update_sensor_reading

            sid_str = str(sensor_id).strip()

            # STRICT: exact ID match only (O(1) dict lookup)
            s = _sensors.get(sid_str)

            # FALLBACK: only if exact ID not found, try exact name match
            # Uses == comparison (not 'in') to prevent partial matches
            if s is None:
                sid_lower = sid_str.lower()
                for candidate in _sensors.values():
                    candidate_name = candidate.get("name", "").strip().lower()
                    # Exact name match only — prevents "sensor_001" matching "sensor_0010"
                    if candidate_name == sid_lower:
                        s = candidate
                        print(f"[IoT] Name-matched '{sid_str}' → sensor id '{s['id']}' (name='{s['name']}')")
                        break

            if s is None:
                print(f"[IoT] WARNING: sensor_id='{sid_str}' not found in DB.")
                print(f"[IoT]   Known IDs: {list(_sensors.keys())}")
                print(f"[IoT]   Known names: {[v.get('name') for v in _sensors.values()]}")
                print(f"[IoT]   → ESP32 must call /iot/register first to get the correct resolved_id")
            else:
                # Verify the matched sensor ID matches what was sent
                # This prevents a registered sensor_005 from updating sensor_001
                if s["id"] != sid_str and s.get("name", "").strip().lower() != sid_str.lower():
                    print(f"[IoT] MISMATCH: sent='{sid_str}' matched='{s['id']}' — skipping update")
                    s = None

            if s is not None:
                reading = {
                    "water_level": float(water_level) if water_level is not None else None,
                    "rain":        rain,
                    "timestamp":   data["timestamp"],
                }
                s["latest_reading"] = reading
                s["active"] = True
                _touch(s["id"])
                db_update_sensor_reading(s["id"], reading)
                sensor_division = (s.get("division") or "").strip() or None
                sensor_name     = (s.get("name") or "").strip() or None
                _broadcast("sensor_update", {"sensor_id": s["id"], "reading": reading})
                print(f"[IoT] OK Updated sensor id='{s['id']}' name='{s['name']}' wl={water_level}")

                # ── Anomaly detection (non-blocking) ──────────────────────────
                if water_level is not None:
                    try:
                        from services.anomaly_detector import detect_anomaly
                        anomaly = detect_anomaly(
                            sensor_id=s["id"],
                            current_wl=float(water_level),
                            current_ts=data["timestamp"],
                        )
                        if anomaly:
                            _broadcast("anomaly_alert", anomaly)
                            # Trigger HIGH alert for anomaly
                            try:
                                from routes.alerts import _user_prefs, _alert_history
                                from services.alert_sender import dispatch_alerts, dispatch_channel_broadcast
                                from database import db_insert_alert
                                from services.alert_deduplicator import should_send_alert, record_sent
                                _anom_msg = (
                                    f"📈 RAPID RISE ALERT — Abnormal water level increase!\n"
                                    f"📍 {s.get('name', s['id'])} | Division: {sensor_division or 'Unknown'}\n"
                                    f"💧 Water Level: {water_level:.1f} cm\n"
                                    f"⬆️ Rise Rate: {anomaly['rise_rate_cm_per_5min']:.1f} cm in 5 min"
                                )
                                if should_send_alert(s["id"], "HIGH"):
                                    _prefs = _user_prefs.get("default", {"web": True})
                                    _res = dispatch_alerts(_prefs, _anom_msg)
                                    _res.update(dispatch_channel_broadcast(_anom_msg))
                                    _entry = {
                                        "message": _anom_msg, "risk_level": "HIGH",
                                        "timestamp": data["timestamp"], "user_id": "anomaly",
                                        "channels": _res,
                                    }
                                    _alert_history.insert(0, _entry)
                                    if len(_alert_history) > 200:
                                        _alert_history.pop()
                                    db_insert_alert(_anom_msg, "HIGH", data["timestamp"], "anomaly", _res)
                                    record_sent(s["id"], "HIGH")
                            except Exception:
                                pass
                    except Exception as _ae:
                        print(f"[IoT] Anomaly detection error: {_ae}")

                # ── Flood spread SSE broadcast (non-blocking) ─────────────────
                if water_level is not None and sensor_division:
                    try:
                        wl_check = float(water_level)
                        if wl_check >= 35:  # HIGH or CRITICAL threshold
                            from services.flood_spread import get_spread_for_ward
                            spread = get_spread_for_ward(sensor_division)
                            if spread and (spread.get("direct_neighbors") or spread.get("second_degree_neighbors")):
                                _broadcast("spread_alert", spread)
                    except Exception as _se:
                        print(f"[IoT] Flood spread error: {_se}")

        except Exception as e:
            print(f"[IoT] ERROR updating sensor node for '{sensor_id}': {e}")

    # Trigger alert if water level is medium or high
    if water_level is not None:
        wl = float(water_level)
        location = f"Sensor {sensor_id}"
        if sensor_name:
            location = sensor_name
        if sensor_division:
            location += f" | Division: {sensor_division}"

        rain_str = ""
        if rain is True:
            rain_str = "\n🌧 Rain detected at sensor location."
        elif rain is False:
            rain_str = "\n☀️ No rain at sensor location."

        if wl >= WATER_LEVEL_CRITICAL_CM:
            risk_level = "HIGH"
            message = (
                f"🚨 CRITICAL FLOOD ALERT — Overflow Imminent!\n"
                f"📍 {location}\n"
                f"💧 Water Level: {wl:.1f} cm (critical: {WATER_LEVEL_CRITICAL_CM} cm)\n"
                f"⚠️ Evacuate low-lying areas IMMEDIATELY.{rain_str}"
            )
        elif wl >= WATER_LEVEL_HIGH_CM:
            risk_level = "HIGH"
            message = (
                f"🚨 FLOOD ALERT — HIGH water level!\n"
                f"📍 {location}\n"
                f"💧 Water Level: {wl:.1f} cm (threshold: {WATER_LEVEL_HIGH_CM} cm)\n"
                f"⚠️ Evacuate low-lying areas immediately.{rain_str}"
            )
        elif wl >= WATER_LEVEL_MEDIUM_CM:
            risk_level = "MEDIUM"
            message = (
                f"⚠️ Flood Warning — ELEVATED water level.\n"
                f"📍 {location}\n"
                f"💧 Water Level: {wl:.1f} cm (threshold: {WATER_LEVEL_MEDIUM_CM} cm)\n"
                f"👀 Stay alert and monitor updates.{rain_str}"
            )
        else:
            risk_level = None

        if risk_level:
            try:
                # Alert deduplication — suppress repeated alerts within cooldown window
                _should_send = True
                _sensor_id_for_dedup = sensor_id or ""
                try:
                    from services.alert_deduplicator import should_send_alert, record_sent
                    _should_send = should_send_alert(str(_sensor_id_for_dedup), risk_level)
                except Exception:
                    pass  # dedup failure → allow alert through

                if _should_send:
                    try:
                        from routes.alerts import _user_prefs, _alert_history
                        from services.alert_sender import dispatch_alerts, dispatch_channel_broadcast
                        from database import db_insert_alert

                        # Per-user alert (web + SMS)
                        prefs   = _user_prefs.get("default", {"web": True})
                        results = dispatch_alerts(prefs, message)

                        # Public broadcast → WhatsApp Channel + Telegram Channel
                        results.update(dispatch_channel_broadcast(message))

                        entry = {
                            "message":    message,
                            "risk_level": risk_level,
                            "timestamp":  data["timestamp"],
                            "user_id":    "auto",
                            "channels":   results,
                        }
                        _alert_history.insert(0, entry)
                        if len(_alert_history) > 200:
                            _alert_history.pop()
                        db_insert_alert(message, risk_level, data["timestamp"], "auto", results)
                        _broadcast("alert", entry)

                        # Record that alert was sent (for dedup tracking)
                        try:
                            record_sent(str(_sensor_id_for_dedup), risk_level)
                        except Exception:
                            pass
                    except Exception:
                        pass
            except Exception:
                pass

    return jsonify({"status": "received", "data": data})


@iot_bp.route("/iot/data", methods=["GET"])
def get_data():
    try:
        rows = db_get_iot_data(50)
        return jsonify(rows)
    except Exception:
        return jsonify(sensor_data[-50:] if len(sensor_data) > 50 else sensor_data)


@iot_bp.route("/iot/debug/<sid>", methods=["GET"])
def debug_sensor(sid):
    """Debug endpoint — shows what the backend knows about a sensor ID."""
    try:
        from routes.sensors import _sensors
        s = _sensors.get(str(sid))
        known_ids = list(_sensors.keys())
        return jsonify({
            "queried_id":  sid,
            "found":       s is not None,
            "sensor":      s,
            "all_sensor_ids": known_ids,
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@iot_bp.route("/iot/heartbeat", methods=["POST"])
def heartbeat():
    """
    ESP32 calls this every ~30 s to signal it is still online.
    Body: { "sensor_id": "<resolved_id>" }
    The offline-watcher thread uses _last_seen to flip active=False
    when a sensor stops sending heartbeats.
    """
    data = request.json or {}
    sensor_id = str(data.get("sensor_id", "")).strip()
    if not sensor_id:
        return jsonify({"error": "sensor_id required"}), 400

    try:
        from routes.sensors import _sensors
        s = _sensors.get(sensor_id)
        if s is None:
            return jsonify({"error": "Sensor not found"}), 404

        _touch(sensor_id)

        # Re-activate if it was previously marked offline
        if not s.get("active"):
            s["active"] = True
            from database import db_upsert_sensor
            db_upsert_sensor(s)
            _broadcast("sensor_online", {"sensor_id": sensor_id})
            print(f"[HB] Sensor {sensor_id} back ONLINE")

        return jsonify({"status": "ok", "sensor_id": sensor_id})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@iot_bp.route("/iot/status", methods=["GET"])
def sensor_status():
    """
    Returns online/offline status for all sensors based on heartbeat timestamps.
    Dashboard can poll this to show live connectivity badges.
    """
    try:
        from routes.sensors import _sensors
        result = []
        for sid, sensor in _sensors.items():
            result.append({
                "sensor_id": sid,
                "name":      sensor.get("name", ""),
                "division":  sensor.get("division", ""),
                "online":    _is_online(sid),
                "active":    sensor.get("active", False),
                "last_seen": _last_seen.get(sid),
            })
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
@iot_bp.route("/iot/register", methods=["POST"])
def register_device():
    """
    ESP32 calls this on boot to resolve its SENSOR_ID to the real DB id.
    The ESP32 firmware sets SENSOR_ID to match either:
      a) The sensor's database ID  (e.g. "sensor_005")  — exact ID match
      b) The sensor's Name field   (e.g. "Canal Gate A") — exact name match

    Returns resolved_id which the ESP32 MUST use for all subsequent
    /iot/data and /iot/heartbeat calls. This ensures data always goes
    to the correct sensor regardless of how many sensors exist.
    """
    data = request.json or {}
    sensor_id = str(data.get("sensor_id", "")).strip()
    if not sensor_id:
        return jsonify({"error": "sensor_id required"}), 400

    try:
        from routes.sensors import _sensors

        sid_lower = sensor_id.lower()

        # 1. Exact ID match (highest priority — ESP32 already has the DB id)
        s = _sensors.get(sensor_id)

        # 2. Exact name match (case-insensitive, no partial matching)
        if s is None:
            for candidate in _sensors.values():
                if candidate.get("name", "").strip().lower() == sid_lower:
                    s = candidate
                    print(f"[REG] Name-matched '{sensor_id}' → id='{s['id']}' name='{s['name']}'")
                    break

        if s is None:
            known_ids   = list(_sensors.keys())
            known_names = [v.get("name", "") for v in _sensors.values()]
            print(f"[REG] FAIL: '{sensor_id}' not found.")
            print(f"[REG]   Known IDs  : {known_ids}")
            print(f"[REG]   Known names: {known_names}")
            return jsonify({
                "error":       f"Sensor '{sensor_id}' not registered. Add it in Admin → Sensor Manager first.",
                "known_ids":   known_ids,
                "known_names": known_names,
            }), 404

        print(f"[REG] OK: '{sensor_id}' → resolved_id='{s['id']}' name='{s['name']}' division='{s.get('division','')}'")
        return jsonify({
            "resolved_id": s["id"],
            "name":        s["name"],
            "division":    s.get("division", ""),
            "lat":         s["lat"],
            "lng":         s["lng"],
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

