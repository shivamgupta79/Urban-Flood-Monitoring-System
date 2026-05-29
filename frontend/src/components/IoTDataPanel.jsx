import { useEffect, useState, useRef } from "react";

// Thresholds match backend iot.py and ESP32 firmware exactly:
//   NORMAL    0–14 cm
//   WATCH    15–24 cm
//   ELEVATED 25–34 cm
//   DANGER   35–44 cm
//   CRITICAL 45–50 cm
function wlColor(wl) {
  if (wl == null) return "#aaa";
  if (wl >= 45) return "#c0392b";  // CRITICAL
  if (wl >= 35) return "#e67e22";  // DANGER
  if (wl >= 25) return "#f1c40f";  // ELEVATED
  if (wl >= 15) return "#2471a3";  // WATCH
  return "#27ae60";                // NORMAL
}

function wlLabel(wl) {
  if (wl == null) return "No data";
  if (wl >= 45) return "CRITICAL";
  if (wl >= 35) return "DANGER";
  if (wl >= 25) return "ELEVATED";
  if (wl >= 15) return "WATCH";
  return "NORMAL";
}

function fmtTime(ts) {
  if (!ts) return "-";
  try { return new Date(ts).toLocaleString(); } catch { return ts; }
}

export default function IoTDataPanel() {
  const [readings, setReadings] = useState([]);
  // "connecting" | "live" | "reconnecting"
  const [sseState, setSseState] = useState("connecting");
  const [filter, setFilter] = useState("ALL");
  // sensor_id → { online: bool, last_seen: epochSec }
  const [sensorStatus, setSensorStatus] = useState({});
  const esRef = useRef(null);
  // Track whether we've received any data at all (REST or SSE)
  const hasDataRef = useRef(false);

  useEffect(() => {
    // Load last readings via REST — if this succeeds the backend is reachable
    fetch("/iot/data")
      .then(r => r.ok ? r.json() : [])
      .then(rows => {
        if (Array.isArray(rows) && rows.length > 0) {
          setReadings(rows.slice(0, 100));
          hasDataRef.current = true;
          // Backend is reachable — show Live even before SSE connects
          setSseState("live");
        }
      })
      .catch(() => {});

    // Load initial online/offline status for all sensors
    fetch("/iot/status")
      .then(r => r.ok ? r.json() : [])
      .then(data => {
        if (!Array.isArray(data)) return;
        const map = {};
        data.forEach(s => { map[s.sensor_id] = { online: s.online, last_seen: s.last_seen }; });
        setSensorStatus(map);
      })
      .catch(() => {});

    const es = new EventSource("/iot/stream");
    esRef.current = es;

    es.addEventListener("init", e => {
      try { const rows = JSON.parse(e.data); if (Array.isArray(rows)) setReadings(rows.slice(0, 100)); } catch {}
      setSseState("live");
    });

    es.addEventListener("reading", e => {
      try {
        const row = JSON.parse(e.data);
        setReadings(prev => [row, ...prev].slice(0, 100));
        setSseState("live"); // receiving data = definitely live
      } catch {}
    });

    // Sensor came back online — update badge
    es.addEventListener("sensor_online", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setSensorStatus(prev => ({ ...prev, [sensor_id]: { online: true, last_seen: Date.now() / 1000 } }));
      } catch {}
    });

    // Sensor went offline — update badge
    es.addEventListener("sensor_offline", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setSensorStatus(prev => ({ ...prev, [sensor_id]: { ...(prev[sensor_id] || {}), online: false } }));
      } catch {}
    });

    // New reading received — mark sensor online
    es.addEventListener("sensor_update", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setSseState("live");
        setSensorStatus(prev => ({ ...prev, [sensor_id]: { online: true, last_seen: Date.now() / 1000 } }));
      } catch {}
    });

    es.onopen = () => setSseState("live");

    // onerror fires on every reconnect attempt — only show "reconnecting"
    // if we haven't received any data yet. If we already have data, keep "live".
    es.onerror = () => {
      setSseState(prev => prev === "live" ? "live" : "reconnecting");
    };

    return () => { es.close(); esRef.current = null; };
  }, []);

  const filtered = filter === "ALL" ? readings : readings.filter(r => {
    const wl = r.water_level;
    if (filter === "CRITICAL") return wl >= 45;
    if (filter === "DANGER")   return wl >= 35 && wl < 45;
    if (filter === "ELEVATED") return wl >= 25 && wl < 35;
    if (filter === "WATCH")    return wl >= 15 && wl < 25;
    if (filter === "NORMAL")   return wl <  15;
    return true;
  });

  const counts = {
    CRITICAL: readings.filter(r => r.water_level >= 45).length,
    DANGER:   readings.filter(r => r.water_level >= 35 && r.water_level < 45).length,
    ELEVATED: readings.filter(r => r.water_level >= 25 && r.water_level < 35).length,
    WATCH:    readings.filter(r => r.water_level >= 15 && r.water_level < 25).length,
    NORMAL:   readings.filter(r => r.water_level <  15).length,
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>IoT Sensor Readings</span>
          <span style={{
            width: 9, height: 9, borderRadius: "50%", display: "inline-block",
            background: sseState === "live" ? "#27ae60" : sseState === "reconnecting" ? "#e67e22" : "#aaa",
          }} />
          <span style={{ fontSize: "0.78rem", color: "#666" }}>
            {sseState === "live" ? "Live" : sseState === "reconnecting" ? "Reconnecting…" : "Connecting…"}
          </span>
        </div>
        <span style={{ fontSize: "0.78rem", color: "#aaa" }}>{readings.length} readings</span>
      </div>

      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {[["CRITICAL","#c0392b"],["DANGER","#e67e22"],["ELEVATED","#f1c40f"],["WATCH","#2471a3"],["NORMAL","#27ae60"]].map(([key, color]) => (
          <div key={key} style={{ background: "#fff", borderRadius: 10, padding: "12px 18px", flex: "1 1 80px", boxShadow: "0 1px 6px rgba(0,0,0,0.06)", textAlign: "center", borderTop: "3px solid " + color }}>
            <div style={{ fontSize: "1.6rem", fontWeight: 800, color, lineHeight: 1.1 }}>{counts[key]}</div>
            <div style={{ fontSize: "0.72rem", color: "#888", marginTop: 3, fontWeight: 600, textTransform: "uppercase" }}>{key}</div>
          </div>
        ))}
      </div>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["ALL","CRITICAL","DANGER","ELEVATED","WATCH","NORMAL"].map(f => (
          <button key={f} onClick={() => setFilter(f)}
            style={{ padding: "6px 14px", borderRadius: 6, border: "1px solid", cursor: "pointer", fontSize: "0.8rem", fontWeight: 600,
              background: filter === f ? "#1a3c5e" : "#fff", color: filter === f ? "#fff" : "#555", borderColor: filter === f ? "#1a3c5e" : "#ddd" }}>
            {f}
          </button>
        ))}
      </div>

      <div style={{ flex: 1, overflowY: "auto", background: "#fff", borderRadius: 12, boxShadow: "0 2px 10px rgba(0,0,0,0.07)" }}>
        {filtered.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>
            {readings.length === 0 ? "No IoT data yet. Waiting for sensor readings..." : "No readings match filter."}
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead style={{ background: "#f0f4f8", position: "sticky", top: 0 }}>
              <tr>
                {["#","Sensor ID","Online","Water Level","Status","Rain","Timestamp"].map(h => (
                  <th key={h} style={{ padding: "10px 14px", textAlign: "left", fontWeight: 700, color: "#1a3c5e", fontSize: "0.78rem", textTransform: "uppercase", borderBottom: "2px solid #dde3ea" }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.map((row, i) => {
                const color = wlColor(row.water_level);
                const sid = row.sensor_id;
                const status = sensorStatus[sid];
                const isOnline = status?.online ?? false;
                return (
                  <tr key={i} style={{ background: i % 2 === 0 ? "#fff" : "#f9fafb", borderBottom: "1px solid #f0f0f0" }}>
                    <td style={{ padding: "9px 14px" }}>{i + 1}</td>
                    <td style={{ padding: "9px 14px", fontFamily: "monospace", fontWeight: 700, color: "#1a3c5e" }}>{sid || "-"}</td>
                    <td style={{ padding: "9px 14px" }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <span style={{ width: 8, height: 8, borderRadius: "50%", background: isOnline ? "#27ae60" : "#e74c3c", flexShrink: 0 }} />
                        <span style={{ fontSize: "0.72rem", fontWeight: 700, color: isOnline ? "#27ae60" : "#e74c3c" }}>
                          {isOnline ? "Online" : "Offline"}
                        </span>
                      </span>
                    </td>
                    <td style={{ padding: "9px 14px", fontWeight: 800, color, fontSize: "1rem" }}>{row.water_level != null ? row.water_level + " cm" : "-"}</td>
                    <td style={{ padding: "9px 14px" }}>
                      <span style={{ background: color, color: "#fff", borderRadius: 4, padding: "2px 8px", fontSize: "0.7rem", fontWeight: 700 }}>{wlLabel(row.water_level)}</span>
                    </td>
                    <td style={{ padding: "9px 14px", fontSize: "0.82rem" }}>
                      {row.rain == null
                        ? <span style={{ color: "#aaa" }}>—</span>
                        : row.rain
                          ? <span style={{ color: "#2471a3", fontWeight: 700 }}>🌧 Rain</span>
                          : <span style={{ color: "#27ae60" }}>☀️ Dry</span>
                      }
                    </td>
                    <td style={{ padding: "9px 14px", color: "#888", fontSize: "0.78rem", fontFamily: "monospace" }}>{fmtTime(row.timestamp)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}