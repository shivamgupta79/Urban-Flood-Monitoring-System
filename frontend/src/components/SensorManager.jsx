import { useState, useEffect, useRef, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAuth } from "../context/AuthContext";
import { getSensors, createSensor, updateSensor, deleteSensor, getWardsLive } from "../services/api";

// ─── Live status hook — subscribes to SSE for real-time sensor updates ────────
function useLiveSensorStatus() {
  const [statusMap, setStatusMap] = useState({}); // sensor_id → { online, last_seen }

  useEffect(() => {
    // Initial fetch
    fetch("/iot/status")
      .then(r => r.ok ? r.json() : [])
      .then(data => {
        if (!Array.isArray(data)) return;
        const map = {};
        data.forEach(s => { map[s.sensor_id] = s; });
        setStatusMap(map);
      })
      .catch(() => {});

    // SSE updates
    const es = new EventSource("/iot/stream");

    es.addEventListener("sensor_online", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setStatusMap(prev => ({
          ...prev,
          [sensor_id]: { ...(prev[sensor_id] || {}), online: true, last_seen: Date.now() / 1000 },
        }));
      } catch {}
    });

    es.addEventListener("sensor_offline", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setStatusMap(prev => ({
          ...prev,
          [sensor_id]: { ...(prev[sensor_id] || {}), online: false },
        }));
      } catch {}
    });

    es.addEventListener("sensor_update", e => {
      try {
        const { sensor_id, reading } = JSON.parse(e.data);
        setStatusMap(prev => ({
          ...prev,
          [sensor_id]: { ...(prev[sensor_id] || {}), online: true, last_seen: Date.now() / 1000, reading },
        }));
      } catch {}
    });

    // Refresh status every 30 s
    const t = setInterval(() => {
      fetch("/iot/status")
        .then(r => r.ok ? r.json() : [])
        .then(data => {
          if (!Array.isArray(data)) return;
          const map = {};
          data.forEach(s => { map[s.sensor_id] = s; });
          setStatusMap(map);
        })
        .catch(() => {});
    }, 30000);

    return () => { es.close(); clearInterval(t); };
  }, []);

  return statusMap;
}

function fmtAgo(epochSec) {
  if (!epochSec) return "never";
  const diff = Math.floor(Date.now() / 1000 - epochSec);
  if (diff < 5)    return "just now";
  if (diff < 60)   return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}

// ─── Per-sensor live data card ────────────────────────────────────────────────
function SensorLiveCard({ sensor, statusInfo }) {
  const r   = sensor.latest_reading;
  const wl  = r?.water_level;
  const rain = r?.rain;
  const online = statusInfo?.online ?? false;
  const lastSeen = statusInfo?.last_seen;

  const color = wlColor(wl);
  const label = wlLabel(wl);

  return (
    <div style={{
      display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center",
      background: online ? "#f0fdf4" : "#fafafa",
      border: `1px solid ${online ? "#86efac" : "#e5e7eb"}`,
      borderRadius: 8, padding: "8px 12px", marginTop: 8,
    }}>
      {/* Online/offline badge */}
      <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
        <span style={{
          width: 9, height: 9, borderRadius: "50%", flexShrink: 0,
          background: online ? "#22c55e" : "#9ca3af",
          boxShadow: online ? "0 0 0 3px rgba(34,197,94,0.2)" : "none",
        }} />
        <span style={{ fontSize: "0.75rem", fontWeight: 700, color: online ? "#15803d" : "#6b7280" }}>
          {online ? "ONLINE" : "OFFLINE"}
        </span>
        {lastSeen && (
          <span style={{ fontSize: "0.68rem", color: "#9ca3af" }}>· {fmtAgo(lastSeen)}</span>
        )}
      </div>

      {/* Water level */}
      {wl != null ? (
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: "0.88rem", fontWeight: 800, color }}>💧 {wl} cm</span>
          <span style={{
            background: color, color: "#fff", borderRadius: 4,
            padding: "1px 7px", fontSize: "0.68rem", fontWeight: 700,
          }}>{label}</span>
        </div>
      ) : (
        <span style={{ fontSize: "0.75rem", color: "#9ca3af" }}>No reading yet</span>
      )}

      {/* Rain */}
      {rain === true  && <span style={{ fontSize: "0.75rem", background: "#dbeafe", color: "#1d4ed8", borderRadius: 4, padding: "1px 7px", fontWeight: 700 }}>🌧 Raining</span>}
      {rain === false && <span style={{ fontSize: "0.75rem", background: "#dcfce7", color: "#15803d", borderRadius: 4, padding: "1px 7px", fontWeight: 700 }}>☀️ Dry</span>}

      {/* Timestamp */}
      {r?.timestamp && (
        <span style={{ fontSize: "0.68rem", color: "#9ca3af", marginLeft: "auto", fontFamily: "monospace" }}>
          {new Date(r.timestamp).toLocaleTimeString()}
        </span>
      )}
    </div>
  );
}

// ─── ESP32 firmware snippet card ──────────────────────────────────────────────
function FirmwareSnippet({ sensor, serverUrl }) {
  const [copied, setCopied] = useState(false);

  const snippet = `// ── Paste into flood_sensor_esp32.ino ──
const char* WIFI_SSID     = "Tute";
const char* WIFI_PASSWORD = "877855524";
const char* SERVER_URL    = "${serverUrl}";
const char* SENSOR_ID     = "${sensor.name}";  // matches sensor name in dashboard`;

  const copy = () => {
    navigator.clipboard.writeText(snippet).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <div style={{
      background: "#0f172a", borderRadius: 8, padding: "10px 14px",
      marginTop: 8, position: "relative",
    }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
        <span style={{ fontSize: "0.72rem", color: "#94a3b8", fontWeight: 700 }}>
          📋 ESP32 Firmware Config
        </span>
        <button
          onClick={copy}
          style={{
            background: copied ? "#22c55e" : "#334155", color: "#fff",
            border: "none", borderRadius: 5, padding: "3px 10px",
            cursor: "pointer", fontSize: "0.72rem", fontWeight: 700,
          }}
        >
          {copied ? "✓ Copied!" : "Copy"}
        </button>
      </div>
      <pre style={{
        margin: 0, fontSize: "0.72rem", color: "#e2e8f0",
        fontFamily: "monospace", lineHeight: 1.7, whiteSpace: "pre-wrap",
        wordBreak: "break-all",
      }}>
        {snippet}
      </pre>
    </div>
  );
}

const EMPTY_FORM = { name: "", lat: "", lng: "", ward: "", description: "" };

// ─── Step wizard config ───────────────────────────────────────────────────────
const STEPS = [
  { id: 1, label: "Place on Map",  icon: "📍", desc: "Click the map to drop a pin at the sensor location" },
  { id: 2, label: "Name & Division", icon: "🏷️", desc: "Give the sensor a name and assign it to a division" },
  { id: 3, label: "Details",       icon: "📝", desc: "Add an optional description" },
  { id: 4, label: "Confirm",       icon: "✅", desc: "Review and save the new sensor node" },
];

// ─── Map legend items ─────────────────────────────────────────────────────────
const MAP_LEGEND = [
  { color: "#27ae60", label: "NORMAL",   desc: "Water level < 15 cm — no risk" },
  { color: "#2471a3", label: "WATCH",    desc: "15–24 cm — monitor closely" },
  { color: "#f1c40f", label: "ELEVATED", desc: "25–34 cm — elevated risk" },
  { color: "#e67e22", label: "DANGER",   desc: "35–44 cm — danger zone" },
  { color: "#c0392b", label: "CRITICAL", desc: "≥ 45 cm — overflow imminent" },
  { color: "#aaa",    label: "NO DATA",  desc: "Sensor inactive or no reading yet" },
];

function wlColor(level) {
  if (level === null || level === undefined) return "#aaa";
  if (level >= 45) return "#c0392b";  // CRITICAL
  if (level >= 35) return "#e67e22";  // DANGER
  if (level >= 25) return "#f1c40f";  // ELEVATED
  if (level >= 15) return "#2471a3";  // WATCH
  return "#27ae60";                   // NORMAL
}

function wlLabel(level) {
  if (level === null || level === undefined) return "—";
  if (level >= 45) return "CRITICAL";
  if (level >= 35) return "DANGER";
  if (level >= 25) return "ELEVATED";
  if (level >= 15) return "WATCH";
  return "NORMAL";
}

function scoreColor(score) {
  if (score < 35) return "#e74c3c";
  if (score < 50) return "#e67e22";
  if (score < 70) return "#f1c40f";
  return "#27ae60";
}

export default function SensorManager() {
  const { admin } = useAuth();
  const mapRef      = useRef(null);
  const mapInst     = useRef(null);
  const sensorLayer = useRef(null);
  const pinMarker   = useRef(null);

  const [sensors,      setSensors]      = useState([]);
  const [wardNames,    setWardNames]    = useState([]);
  const [form,         setForm]         = useState(EMPTY_FORM);
  const [editId,       setEditId]       = useState(null);
  const [error,        setError]        = useState("");
  const [success,      setSuccess]      = useState("");
  const [loading,      setLoading]      = useState(false);
  const [showForm,     setShowForm]     = useState(false);
  const [pinMode,      setPinMode]      = useState(false);
  const [step,         setStep]         = useState(1);
  const [showLegend,   setShowLegend]   = useState(false);
  const [expandedId,   setExpandedId]   = useState(null); // which sensor row is expanded
  const [serverUrl,    setServerUrl]    = useState("http://10.188.251.235:5000");

  // Live SSE-driven status for all sensors
  const statusMap = useLiveSensorStatus();

  // Use actual LAN IP — fall back to hostname if it's already a LAN IP
  useEffect(() => {
    const host = window.location.hostname;
    const lanIp = (host === "localhost" || host === "127.0.0.1")
      ? "10.188.251.235"
      : host;
    setServerUrl(`http://${lanIp}:5000`);
  }, []);

  const load = useCallback(() => getSensors().then(setSensors).catch(() => {}), []);

  const loadWards = useCallback(() =>
    getWardsLive()
      .then(data => {
        const names = (data.features || [])
          .map(f => f.properties.division).filter(Boolean).sort();
        setWardNames([...new Set(names)]);
        // Draw ward outlines as reference
        if (mapInst.current) {
          // Remove old ward layer if exists
          mapInst.current.eachLayer(l => {
            if (l._isWardRef) mapInst.current.removeLayer(l);
          });
          const wl = L.geoJSON(data, {
            style: f => ({
              color: scoreColor(f.properties.score), weight: 1.5,
              fillColor: scoreColor(f.properties.score), fillOpacity: 0.08,
            }),
            onEachFeature: (f, layer) => {
              layer.bindTooltip(f.properties.division, { permanent: false, direction: "center", className: "ward-tooltip" });
            },
          });
          wl._isWardRef = true;
          wl.addTo(mapInst.current);
        }
      })
      .catch(() => {}), []);

  // Render sensor markers on the mini-map
  const renderSensorMarkers = useCallback((list) => {
    if (!sensorLayer.current) return;
    sensorLayer.current.clearLayers();
    list.forEach(sensor => {
      const wl = sensor.latest_reading?.water_level;
      const border = wlColor(wl);
      const bg = sensor.active ? "#1a3c5e" : "#888";
      const icon = L.divIcon({
        className: "",
        html: `<div style="width:26px;height:26px;border-radius:50%;background:${bg};border:3px solid ${border};
          display:flex;align-items:center;justify-content:center;font-size:12px;
          box-shadow:0 2px 6px rgba(0,0,0,0.35);cursor:pointer;">S</div>`,
        iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -16],
      });
      const m = L.marker([sensor.lat, sensor.lng], { icon });
      m.bindPopup(`<div style="font-family:Segoe UI,sans-serif;min-width:140px">
        <div style="font-weight:800;color:#1a3c5e">${sensor.name}</div>
        ${sensor.division ? `<div style="font-size:0.75rem;color:#555">${sensor.division}</div>` : ""}
        <div style="font-size:0.7rem;color:#aaa;margin-top:3px">${Number(sensor.lat).toFixed(5)}, ${Number(sensor.lng).toFixed(5)}</div>
        <div style="margin-top:5px;font-size:0.75rem;font-weight:700;color:${border}">
          ${wl !== null && wl !== undefined ? `${wl} cm - ${wlLabel(wl)}` : "No reading"}
        </div>
      </div>`);
      sensorLayer.current.addLayer(m);
    });
  }, []);

  useEffect(() => {
    load(); loadWards();
    const t = setInterval(() => { load(); }, 5000);
    return () => clearInterval(t);
  }, [load, loadWards]);

  useEffect(() => { renderSensorMarkers(sensors); }, [sensors, renderSensorMarkers]);

  // Init mini-map
  useEffect(() => {
    if (mapInst.current || !mapRef.current) return;
    mapInst.current = L.map(mapRef.current, { zoomControl: true }).setView([25.46, 81.85], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors", maxZoom: 18,
    }).addTo(mapInst.current);
    sensorLayer.current = L.layerGroup().addTo(mapInst.current);
    loadWards();
    return () => { mapInst.current?.remove(); mapInst.current = null; };
  }, []); // eslint-disable-line

  // Map click handler for pin placement
  useEffect(() => {
    if (!mapInst.current) return;
    const onClick = (e) => {
      if (!pinMode) return;
      const { lat, lng } = e.latlng;
      setForm(f => ({ ...f, lat: lat.toFixed(6), lng: lng.toFixed(6) }));
      // Show/move pin marker
      if (pinMarker.current) {
        pinMarker.current.setLatLng([lat, lng]);
      } else {
        const icon = L.divIcon({
          className: "",
          html: `<div style="width:22px;height:22px;border-radius:50%;background:#e67e22;border:3px solid #fff;
            box-shadow:0 2px 8px rgba(0,0,0,0.4);"></div>`,
          iconSize: [22, 22], iconAnchor: [11, 11],
        });
        pinMarker.current = L.marker([lat, lng], { icon }).addTo(mapInst.current);
      }
    };
    mapInst.current.on("click", onClick);
    return () => mapInst.current?.off("click", onClick);
  }, [pinMode]);

  const startPinMode = () => {
    setPinMode(true);
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "crosshair";
  };

  const stopPinMode = () => {
    setPinMode(false);
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "";
  };

  const clearPin = () => {
    if (pinMarker.current) {
      mapInst.current?.removeLayer(pinMarker.current);
      pinMarker.current = null;
    }
    setForm(f => ({ ...f, lat: "", lng: "" }));
    stopPinMode();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(""); setSuccess("");
    if (!form.name.trim()) { setError("Name is required"); return; }
    if (!form.lat || !form.lng) { setError("Place a pin on the map or enter coordinates"); return; }
    setLoading(true);
    try {
      // Map internal 'ward' key to 'division' for the backend
      const payload = { ...form, division: form.ward };
      delete payload.ward;
      if (editId) {
        await updateSensor(editId, payload, admin.token);
        setSuccess("Sensor updated.");
      } else {
        await createSensor(payload, admin.token);
        setSuccess("Sensor added.");
      }
      setForm(EMPTY_FORM); setEditId(null); setShowForm(false);
      clearPin(); setStep(1); load();
    } catch (err) {
      setError(err.message || "Failed");
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (sensor) => {
    setForm({
      name: sensor.name, lat: sensor.lat, lng: sensor.lng,
      ward: sensor.division || "", description: sensor.description || "",
    });
    setEditId(sensor.id); setShowForm(true); setError(""); setSuccess("");
    setStep(2); // edit skips pin step
    stopPinMode();
    // Pan map to sensor
    if (mapInst.current) mapInst.current.setView([sensor.lat, sensor.lng], 14);
  };

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this sensor?")) return;
    try { await deleteSensor(id, admin.token); load(); }
    catch (err) { setError(err.message || "Delete failed"); }
  };

  const cancelForm = () => {
    setForm(EMPTY_FORM); setEditId(null);
    setShowForm(false); setError(""); setSuccess("");
    setStep(1);
    clearPin(); stopPinMode();
  };

  const activeSensors = sensors.filter(s => s.active);
  const withReadings  = sensors.filter(s => s.latest_reading);

  // ── Step validation helpers ──────────────────────────────────────────────
  const canProceedStep1 = form.lat && form.lng;
  const canProceedStep2 = form.name.trim() !== "";

  const handleNextStep = () => {
    setError("");
    if (step === 1 && !canProceedStep1) { setError("Place a pin on the map first."); return; }
    if (step === 2 && !canProceedStep2) { setError("Sensor name is required."); return; }
    setStep(s => Math.min(s + 1, 4));
  };

  return (
    <div style={s.wrap}>
      {/* ── Header ── */}
      <div style={s.topRow}>
        <div>
          <span style={s.count}>{sensors.length} sensor{sensors.length !== 1 ? "s" : ""}</span>
          <span style={s.hint}>
            {" "}&middot; {activeSensors.length} active &middot; {withReadings.length} with data
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={s.legendBtn} onClick={() => setShowLegend(v => !v)}>
            {showLegend ? "Hide Map Guide" : "How sensors show on map"}
          </button>
          {!showForm && (
            <button style={s.addBtn} onClick={() => {
              setShowForm(true); setStep(1); setError(""); setSuccess(""); startPinMode();
            }}>
              + Add Sensor
            </button>
          )}
        </div>
      </div>

      {/* ── Map legend / guide ── */}
      {showLegend && (
        <div style={s.legendBox}>
          <div style={s.legendTitle}>How Sensor Nodes Appear on the Map</div>
          <p style={s.legendIntro}>
            Each sensor is shown as a circular <strong>S</strong> marker. The ring colour and pulse
            animation reflect the latest water-level reading. Inactive sensors appear grey with no pulse.
          </p>
          <div style={s.legendGrid}>
            {MAP_LEGEND.map(item => (
              <div key={item.label} style={s.legendRow}>
                <div style={{ ...s.legendDot, background: item.color }} />
                <div>
                  <span style={{ fontWeight: 700, fontSize: "0.8rem", color: item.color }}>{item.label}</span>
                  <span style={{ fontSize: "0.75rem", color: "#666", marginLeft: 6 }}>{item.desc}</span>
                </div>
              </div>
            ))}
          </div>
          <div style={s.legendTips}>
            <div style={s.legendTipTitle}>Map interaction tips</div>
            <ul style={{ margin: "4px 0 0 16px", padding: 0, fontSize: "0.78rem", color: "#555", lineHeight: 1.8 }}>
              <li>Click a sensor marker to see its live reading, rain status, and rainfall data.</li>
              <li>Click a ward polygon to see its risk score, zone type, and aggregated sensor stats.</li>
              <li>Ward fill colour matches the highest-risk sensor reading inside it.</li>
              <li>Active sensors pulse — the pulse ring colour matches the water-level status.</li>
              <li>Use the <strong>Locate</strong> button in the sensor list to pan the map to any sensor.</li>
            </ul>
          </div>
        </div>
      )}

      {/* ── Map — always visible ── */}
      <div style={s.mapWrap}>
        {pinMode && (
          <div style={s.pinBanner}>
            📍 Click on the map to place the sensor pin
            <button style={s.pinCancelBtn} onClick={stopPinMode}>Cancel</button>
          </div>
        )}
        <div ref={mapRef} style={{ height: "100%", width: "100%" }} />
      </div>

      {/* ── Add / Edit form with step wizard ── */}
      {showForm && (
        <div style={s.formWrap}>
          {/* Step progress bar (only for new sensors) */}
          {!editId && (
            <div style={s.stepBar}>
              {STEPS.map((st, idx) => {
                const done    = step > st.id;
                const active  = step === st.id;
                return (
                  <div key={st.id} style={{ display: "flex", alignItems: "center", flex: idx < STEPS.length - 1 ? 1 : "none" }}>
                    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                      <div style={{
                        ...s.stepCircle,
                        background: done ? "#27ae60" : active ? "#1a3c5e" : "#dde3ea",
                        color: done || active ? "#fff" : "#aaa",
                        border: active ? "2px solid #1a3c5e" : "2px solid transparent",
                      }}>
                        {done ? "✓" : st.icon}
                      </div>
                      <span style={{ fontSize: "0.65rem", color: active ? "#1a3c5e" : done ? "#27ae60" : "#aaa", fontWeight: active ? 700 : 400, whiteSpace: "nowrap" }}>
                        {st.label}
                      </span>
                    </div>
                    {idx < STEPS.length - 1 && (
                      <div style={{ flex: 1, height: 2, background: done ? "#27ae60" : "#dde3ea", margin: "0 4px", marginBottom: 18 }} />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleSubmit} style={s.form}>
            <div style={s.formTitle}>
              {editId ? "Edit Sensor" : `Step ${step} — ${STEPS[step - 1].label}`}
            </div>
            {!editId && (
              <div style={s.stepDesc}>{STEPS[step - 1].desc}</div>
            )}

            {/* ── Step 1: Place pin ── */}
            {(!editId && step === 1) && (
              <div>
                <div style={s.pinRow}>
                  <div style={s.pinCoords}>
                    {form.lat && form.lng
                      ? <span style={{ color: "#27ae60", fontWeight: 700 }}>
                          ✅ Pin placed: {Number(form.lat).toFixed(5)}, {Number(form.lng).toFixed(5)}
                        </span>
                      : <span style={{ color: "#aaa" }}>No pin placed yet — click the map above</span>
                    }
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button type="button" style={pinMode ? s.pinActiveBtn : s.pinBtn} onClick={pinMode ? stopPinMode : startPinMode}>
                      {pinMode ? "Placing…" : "Place Pin"}
                    </button>
                    {(form.lat || form.lng) && (
                      <button type="button" style={s.clearPinBtn} onClick={clearPin}>Clear</button>
                    )}
                  </div>
                </div>
                <div style={s.stepHint}>
                  You can also type coordinates manually in Step 2 if you know the exact location.
                </div>
              </div>
            )}

            {/* ── Step 2 (new) or full edit form: Name & Division ── */}
            {(editId || (!editId && step === 2)) && (
              <div style={s.grid2}>
                <div style={s.field}>
                  <label style={s.label}>Sensor Name *</label>
                  <input style={s.input} value={form.name}
                    onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                    placeholder="e.g. Node A1 - Civil Lines" required />
                </div>
                <div style={s.field}>
                  <label style={s.label}>Division (links to division area)</label>
                  <select style={s.input} value={form.ward}
                    onChange={e => setForm(f => ({ ...f, ward: e.target.value }))}>
                    <option value="">— No division assigned —</option>
                    {wardNames.map(w => <option key={w} value={w}>{w}</option>)}
                  </select>
                </div>
                {editId && (
                  <>
                    <div style={s.field}>
                      <label style={s.label}>Latitude *</label>
                      <input style={s.input} type="number" step="any" value={form.lat}
                        onChange={e => setForm(f => ({ ...f, lat: e.target.value }))}
                        placeholder="e.g. 25.4600" required />
                    </div>
                    <div style={s.field}>
                      <label style={s.label}>Longitude *</label>
                      <input style={s.input} type="number" step="any" value={form.lng}
                        onChange={e => setForm(f => ({ ...f, lng: e.target.value }))}
                        placeholder="e.g. 81.8500" required />
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ── Step 2 manual coords (new sensor) ── */}
            {(!editId && step === 2) && (
              <div style={s.grid2}>
                <div style={s.field}>
                  <label style={s.label}>Latitude (or use pin above)</label>
                  <input style={s.input} type="number" step="any" value={form.lat}
                    onChange={e => setForm(f => ({ ...f, lat: e.target.value }))}
                    placeholder="e.g. 25.4600" />
                </div>
                <div style={s.field}>
                  <label style={s.label}>Longitude (or use pin above)</label>
                  <input style={s.input} type="number" step="any" value={form.lng}
                    onChange={e => setForm(f => ({ ...f, lng: e.target.value }))}
                    placeholder="e.g. 81.8500" />
                </div>
              </div>
            )}

            {/* ── Step 3: Description ── */}
            {(!editId && step === 3) && (
              <div style={s.field}>
                <label style={s.label}>Description (optional)</label>
                <input style={s.input} value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="e.g. Mounted under Civil Lines bridge, north pillar" />
                <div style={s.stepHint}>Describe the physical location or any notes about this sensor.</div>
              </div>
            )}

            {/* ── Step 4: Confirm summary ── */}
            {(!editId && step === 4) && (
              <div style={s.summaryBox}>
                <div style={s.summaryTitle}>Review before saving</div>
                <div style={s.summaryGrid}>
                  <span style={s.summaryKey}>Name</span>
                  <span style={s.summaryVal}>{form.name || <em style={{ color: "#aaa" }}>—</em>}</span>
                  <span style={s.summaryKey}>Division</span>
                  <span style={s.summaryVal}>{form.ward || <em style={{ color: "#aaa" }}>None</em>}</span>
                  <span style={s.summaryKey}>Coordinates</span>
                  <span style={{ ...s.summaryVal, fontFamily: "monospace" }}>
                    {form.lat && form.lng
                      ? `${Number(form.lat).toFixed(5)}, ${Number(form.lng).toFixed(5)}`
                      : <em style={{ color: "#e74c3c" }}>Missing — go back to Step 1</em>}
                  </span>
                  <span style={s.summaryKey}>Description</span>
                  <span style={s.summaryVal}>{form.description || <em style={{ color: "#aaa" }}>None</em>}</span>
                </div>
                <div style={s.summaryNote}>
                  After saving, the sensor will appear on the map as a grey marker until the ESP32 sends its first reading.
                </div>
              </div>
            )}

            {/* Edit form description field */}
            {editId && (
              <div style={s.field}>
                <label style={s.label}>Description</label>
                <input style={s.input} value={form.description}
                  onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  placeholder="Optional notes about this sensor" />
              </div>
            )}

            {error   && <p style={s.error}>{error}</p>}
            {success && <p style={s.ok}>{success}</p>}

            {/* Navigation buttons */}
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {/* Edit mode: single save/cancel */}
              {editId && (
                <>
                  <button style={s.saveBtn} type="submit" disabled={loading}>
                    {loading ? "Saving…" : "Update Sensor"}
                  </button>
                  <button style={s.cancelBtn} type="button" onClick={cancelForm}>Cancel</button>
                </>
              )}
              {/* New sensor wizard navigation */}
              {!editId && (
                <>
                  {step > 1 && (
                    <button style={s.backBtn} type="button" onClick={() => { setError(""); setStep(s => s - 1); }}>
                      ← Back
                    </button>
                  )}
                  {step < 4 && (
                    <button style={s.nextBtn} type="button" onClick={handleNextStep}>
                      Next →
                    </button>
                  )}
                  {step === 4 && (
                    <button style={s.saveBtn} type="submit" disabled={loading || !form.lat || !form.lng}>
                      {loading ? "Saving…" : "✅ Save Sensor"}
                    </button>
                  )}
                  <button style={s.cancelBtn} type="button" onClick={cancelForm}>Cancel</button>
                </>
              )}
            </div>
          </form>
        </div>
      )}

      {/* ── Sensor list ── */}
      {sensors.length === 0 ? (
        <div style={s.empty}>No sensor nodes yet. Click "Add Sensor" and follow the steps to place one on the map.</div>
      ) : (
        <div style={s.list}>
          {sensors.map(sensor => {
            const r    = sensor.latest_reading;
            const wl   = r?.water_level;
            const rain = r?.rain;
            const statusInfo = statusMap[sensor.id] || {};
            const isExpanded = expandedId === sensor.id;
            const online = statusInfo.online ?? false;

            return (
              <div key={sensor.id}
                style={{ ...s.row, borderLeft: `4px solid ${wlColor(wl)}`, opacity: sensor.active ? 1 : 0.6 }}>
                <div style={{ flex: 1 }}>
                  {/* ── Row header ── */}
                  <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ ...s.sensorDot, background: online ? "#22c55e" : sensor.active ? "#f1c40f" : "#aaa", marginTop: 5 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <span style={s.sensorName}>{sensor.name}</span>
                        <span style={{
                          fontSize: "0.68rem", fontWeight: 700, padding: "1px 7px", borderRadius: 4,
                          background: online ? "#dcfce7" : "#f3f4f6",
                          color: online ? "#15803d" : "#6b7280",
                        }}>
                          {online ? "● ONLINE" : "○ OFFLINE"}
                        </span>
                      </div>
                      <div style={s.sensorMeta}>
                        {sensor.division && <span style={s.tag}>{sensor.division}</span>}
                        <span style={s.coords}>
                          {Number(sensor.lat).toFixed(4)}, {Number(sensor.lng).toFixed(4)}
                        </span>
                        <span style={s.idTag}>{sensor.id}</span>
                      </div>
                      <div style={s.readings}>
                        <span style={{ ...s.readingBadge, background: wlColor(wl) }}>
                          {wl !== null && wl !== undefined ? `${wl} cm - ${wlLabel(wl)}` : "No reading"}
                        </span>
                        {r && (
                          <span style={{
                            ...s.readingBadge,
                            background: rain === null || rain === undefined ? "#aaa" : rain ? "#2471a3" : "#27ae60",
                          }}>
                            {rain === null || rain === undefined ? "Rain: —" : rain ? "Raining" : "No Rain"}
                          </span>
                        )}
                        {r?.timestamp && <span style={s.ts}>{r.timestamp}</span>}
                      </div>
                      {sensor.description && <div style={s.desc}>{sensor.description}</div>}
                    </div>
                    <div style={s.rowActions}>
                      <button
                        style={{ ...s.locateBtn, background: isExpanded ? "#1a3c5e" : "#f0f4f8", color: isExpanded ? "#fff" : "#1a3c5e" }}
                        onClick={() => setExpandedId(isExpanded ? null : sensor.id)}
                        title="Show live data & firmware config"
                      >
                        {isExpanded ? "▲ Hide" : "▼ Live"}
                      </button>
                      <button style={s.locateBtn} title="Locate on map"
                        onClick={() => mapInst.current?.setView([sensor.lat, sensor.lng], 15)}>
                        Locate
                      </button>
                      <button style={s.editBtn} onClick={() => startEdit(sensor)}>Edit</button>
                      <button style={s.delBtn} onClick={() => handleDelete(sensor.id)}>Delete</button>
                    </div>
                  </div>

                  {/* ── Expanded: live data + firmware snippet ── */}
                  {isExpanded && (
                    <div style={{ marginTop: 4 }}>
                      <SensorLiveCard sensor={sensor} statusInfo={statusInfo} />
                      <FirmwareSnippet sensor={sensor} serverUrl={serverUrl} />
                      <div style={{
                        marginTop: 8, padding: "8px 12px", background: "#fffbeb",
                        border: "1px solid #fde68a", borderRadius: 7, fontSize: "0.75rem", color: "#92400e",
                      }}>
                        <strong>How to connect this sensor:</strong>
                        <ol style={{ margin: "4px 0 0 16px", padding: 0, lineHeight: 1.9 }}>
                          <li>Copy the firmware config above and paste into <code>flood_sensor_esp32.ino</code></li>
                          <li>Set your WiFi SSID and password</li>
                          <li>Flash to your ESP32 — it auto-registers on boot using the sensor <strong>Name</strong></li>
                          <li>The dot turns green here and on the map as soon as the first reading arrives</li>
                        </ol>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Connection summary banner ── */}
    </div>
  );
}

const s = {
  wrap:         { background: "#fff", borderRadius: 10, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.07)" },
  topRow:       { display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12, flexWrap: "wrap", gap: 8 },
  count:        { fontSize: "0.82rem", color: "#555", fontWeight: 700 },
  hint:         { fontSize: "0.75rem", color: "#aaa" },
  addBtn:       { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "6px 14px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  legendBtn:    { background: "#f0f4f8", color: "#1a3c5e", border: "1px solid #dde3ea", borderRadius: 6, padding: "6px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.8rem" },

  // Map legend / guide
  legendBox:    { background: "#f7f9fc", border: "1px solid #dde3ea", borderRadius: 8, padding: "14px 16px", marginBottom: 14 },
  legendTitle:  { fontWeight: 800, color: "#1a3c5e", fontSize: "0.92rem", marginBottom: 6 },
  legendIntro:  { fontSize: "0.78rem", color: "#555", margin: "0 0 10px 0", lineHeight: 1.6 },
  legendGrid:   { display: "flex", flexDirection: "column", gap: 5, marginBottom: 12 },
  legendRow:    { display: "flex", alignItems: "center", gap: 10 },
  legendDot:    { width: 14, height: 14, borderRadius: "50%", flexShrink: 0, border: "2px solid rgba(0,0,0,0.1)" },
  legendTips:   { background: "#fff", border: "1px solid #dde3ea", borderRadius: 6, padding: "10px 12px" },
  legendTipTitle: { fontWeight: 700, fontSize: "0.8rem", color: "#1a3c5e", marginBottom: 2 },

  // Map
  mapWrap:      { position: "relative", height: 340, borderRadius: 10, overflow: "hidden", border: "1px solid #dde3ea", marginBottom: 14 },
  pinBanner:    { position: "absolute", top: 10, left: "50%", transform: "translateX(-50%)", zIndex: 1000, background: "#1a3c5e", color: "#fff", borderRadius: 7, padding: "7px 16px", fontSize: "0.82rem", fontWeight: 700, display: "flex", alignItems: "center", gap: 10, boxShadow: "0 2px 8px rgba(0,0,0,0.3)" },
  pinCancelBtn: { background: "rgba(255,255,255,0.2)", border: "none", color: "#fff", borderRadius: 5, padding: "3px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },

  // Wizard wrapper
  formWrap:     { background: "#f7f9fc", borderRadius: 8, padding: "14px 16px", marginBottom: 16, border: "1px solid #dde3ea" },

  // Step progress bar
  stepBar:      { display: "flex", alignItems: "flex-start", marginBottom: 16, padding: "10px 8px", background: "#fff", borderRadius: 7, border: "1px solid #eef0f4" },
  stepCircle:   { width: 32, height: 32, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "0.85rem", fontWeight: 700, flexShrink: 0 },

  // Form
  form:         { background: "transparent" },
  formTitle:    { fontWeight: 700, color: "#1a3c5e", marginBottom: 4, fontSize: "0.9rem" },
  stepDesc:     { fontSize: "0.78rem", color: "#888", marginBottom: 12 },
  stepHint:     { fontSize: "0.73rem", color: "#aaa", marginTop: 6, fontStyle: "italic" },

  // Pin row
  pinRow:       { display: "flex", justifyContent: "space-between", alignItems: "center", background: "#fff", border: "1px solid #dde3ea", borderRadius: 7, padding: "8px 12px", marginBottom: 12, flexWrap: "wrap", gap: 8 },
  pinCoords:    { fontSize: "0.82rem" },
  pinBtn:       { background: "#e67e22", color: "#fff", border: "none", borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.8rem" },
  pinActiveBtn: { background: "#27ae60", color: "#fff", border: "none", borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.8rem" },
  clearPinBtn:  { background: "none", color: "#e74c3c", border: "1px solid #e74c3c", borderRadius: 6, padding: "5px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },

  // Confirm summary
  summaryBox:   { background: "#fff", border: "1px solid #dde3ea", borderRadius: 7, padding: "12px 14px", marginBottom: 8 },
  summaryTitle: { fontWeight: 700, color: "#1a3c5e", fontSize: "0.85rem", marginBottom: 10 },
  summaryGrid:  { display: "grid", gridTemplateColumns: "100px 1fr", gap: "6px 12px", fontSize: "0.82rem" },
  summaryKey:   { color: "#888", fontWeight: 700 },
  summaryVal:   { color: "#222" },
  summaryNote:  { marginTop: 10, fontSize: "0.73rem", color: "#aaa", fontStyle: "italic" },

  // Fields
  grid2:        { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 14px" },
  field:        { marginBottom: 10 },
  label:        { display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#555", marginBottom: 3 },
  input:        { width: "100%", padding: "7px 10px", borderRadius: 6, border: "1px solid #ccc", fontSize: "0.88rem", boxSizing: "border-box", outline: "none" },
  error:        { color: "#c0392b", fontSize: "0.8rem", margin: "6px 0" },
  ok:           { color: "#27ae60", fontSize: "0.8rem", margin: "6px 0" },

  // Buttons
  saveBtn:      { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 18px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  cancelBtn:    { background: "none", color: "#666", border: "1px solid #ccc", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontSize: "0.85rem" },
  nextBtn:      { background: "#2471a3", color: "#fff", border: "none", borderRadius: 6, padding: "7px 18px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  backBtn:      { background: "#f0f4f8", color: "#1a3c5e", border: "1px solid #dde3ea", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontSize: "0.85rem", fontWeight: 700 },

  // Sensor list
  empty:        { color: "#aaa", fontSize: "0.88rem", padding: "12px 0", textAlign: "center" },
  list:         { display: "flex", flexDirection: "column", gap: 8 },
  row:          { display: "flex", justifyContent: "space-between", alignItems: "flex-start", padding: "10px 12px", borderRadius: 8, border: "1px solid #eef0f4", background: "#fafbfc", gap: 8 },
  rowLeft:      { display: "flex", alignItems: "flex-start", gap: 10, flex: 1 },
  sensorDot:    { width: 10, height: 10, borderRadius: "50%", marginTop: 5, flexShrink: 0 },
  sensorName:   { fontWeight: 700, fontSize: "0.9rem", color: "#1a3c5e" },
  sensorMeta:   { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", marginTop: 2 },
  tag:          { background: "#e8f0fe", color: "#1a3c5e", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  idTag:        { background: "#f0f0f0", color: "#888", borderRadius: 4, padding: "1px 7px", fontSize: "0.68rem", fontFamily: "monospace" },
  coords:       { fontSize: "0.72rem", color: "#aaa", fontFamily: "monospace" },
  readings:     { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6, alignItems: "center" },
  readingBadge: { color: "#fff", borderRadius: 5, padding: "2px 8px", fontSize: "0.72rem", fontWeight: 700 },
  ts:           { fontSize: "0.68rem", color: "#bbb" },
  desc:         { fontSize: "0.72rem", color: "#888", marginTop: 4, fontStyle: "italic" },
  rowActions:   { display: "flex", alignItems: "center", gap: 5, flexShrink: 0, paddingTop: 2 },
  locateBtn:    { background: "#f0f4f8", color: "#1a3c5e", border: "1px solid #dde3ea", borderRadius: 5, padding: "4px 9px", cursor: "pointer", fontSize: "0.75rem", fontWeight: 700 },
  editBtn:      { background: "#2471a3", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
  delBtn:       { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
  endpointBox:  { marginTop: 14, background: "#f0f4f8", borderRadius: 7, padding: "10px 14px", fontSize: "0.78rem", color: "#555", lineHeight: 1.8, border: "1px solid #dde3ea" },
};
