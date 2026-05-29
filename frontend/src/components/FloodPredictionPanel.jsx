import { useEffect, useState, useCallback } from "react";

const STATUS_STYLE = {
  CRITICAL: { bg: "#fdecea", border: "#c0392b", badge: "#c0392b", icon: "🚨" },
  HIGH:     { bg: "#fff3e0", border: "#e67e22", badge: "#e67e22", icon: "⚠️" },
  MEDIUM:   { bg: "#fffde7", border: "#f1c40f", badge: "#e6ac00", icon: "🔶" },
  LOW:      { bg: "#e8f5e9", border: "#27ae60", badge: "#27ae60", icon: "✅" },
};

function RiskBar({ prob }) {
  const pct = Math.round(prob * 100);
  const color =
    pct >= 75 ? "#c0392b" :
    pct >= 55 ? "#e67e22" :
    pct >= 35 ? "#f1c40f" : "#27ae60";
  return (
    <div style={{ marginTop: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", color: "#888", marginBottom: 3 }}>
        <span>Flood Probability</span>
        <span style={{ fontWeight: 800, color }}>{pct}%</span>
      </div>
      <div style={{ height: 7, background: "#eee", borderRadius: 4, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 4, transition: "width 0.6s ease" }} />
      </div>
    </div>
  );
}

function SensorCard({ s }) {
  const st = STATUS_STYLE[s.status] || STATUS_STYLE.LOW;
  return (
    <div style={{ background: st.bg, border: `1px solid ${st.border}`, borderRadius: 10, padding: "12px 14px", borderLeft: `4px solid ${st.border}` }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 4 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
          <span style={{ fontSize: "1rem" }}>{st.icon}</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "#1a3c5e" }}>{s.sensor_name}</div>
            {s.division && <div style={{ fontSize: "0.72rem", color: "#666" }}>📍 {s.division}</div>}
          </div>
        </div>
        <span style={{ background: st.badge, color: "#fff", borderRadius: 5, padding: "2px 9px", fontSize: "0.68rem", fontWeight: 800 }}>
          {s.status}
        </span>
      </div>
      <div style={{ display: "flex", gap: 14, fontSize: "0.8rem", color: "#444", marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
        <span>💧 <strong>{s.water_level} cm</strong></span>
        <span style={{ fontSize: "0.72rem", color: "#666", fontStyle: "italic" }}>{s.water_level_label}</span>
        {s.rain === true  && <span style={{ background: "#d6eaf8", color: "#1a5276", borderRadius: 4, padding: "2px 7px", fontSize: "0.72rem", fontWeight: 700 }}>🌧 Raining</span>}
        {s.rain === false && <span style={{ background: "#eafaf1", color: "#1e8449", borderRadius: 4, padding: "2px 7px", fontSize: "0.72rem", fontWeight: 700 }}>☀️ Dry</span>}
        {s.rain === null  && <span style={{ background: "#f2f3f4", color: "#aaa",    borderRadius: 4, padding: "2px 7px", fontSize: "0.72rem" }}>Rain: N/A</span>}
        <span style={{ color: "#aaa", fontSize: "0.72rem", marginLeft: "auto" }}>
          {s.timestamp ? new Date(s.timestamp).toLocaleTimeString() : ""}
        </span>
      </div>
      <RiskBar prob={s.flood_risk} />
      <div style={{ marginTop: 5, fontSize: "0.75rem", color: "#555", fontStyle: "italic" }}>{s.label}</div>
    </div>
  );
}

export default function FloodPredictionPanel() {
  const [predictions, setPredictions] = useState([]);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetch_predictions = useCallback(() => {
    fetch("/predict/all-sensors")
      .then(r => r.ok ? r.json() : Promise.reject(r.statusText))
      .then(data => {
        setPredictions(Array.isArray(data) ? data : []);
        setLastUpdated(new Date());
        setError(null);
        setLoading(false);
      })
      .catch(e => {
        setError(typeof e === "string" ? e : "Failed to load predictions");
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetch_predictions();
    const t = setInterval(fetch_predictions, 10000);
    return () => clearInterval(t);
  }, [fetch_predictions]);

  const critical = predictions.filter(p => p.status === "CRITICAL").length;
  const high     = predictions.filter(p => p.status === "HIGH").length;
  const medium   = predictions.filter(p => p.status === "MEDIUM").length;
  const low      = predictions.filter(p => p.status === "LOW").length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>🤖 ML Flood Predictions</div>
          <div style={{ fontSize: "0.72rem", color: "#888", marginTop: 2 }}>
            Based on live water level · auto-refreshes every 10s
            {lastUpdated && ` · Updated ${lastUpdated.toLocaleTimeString()}`}
          </div>
        </div>
        <button onClick={fetch_predictions}
          style={{ padding: "6px 14px", borderRadius: 7, border: "1px solid #ddd", background: "#fff", cursor: "pointer", fontSize: "0.8rem", color: "#555" }}>
          🔄 Refresh
        </button>
      </div>

      {/* Summary row */}
      {predictions.length > 0 && (
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {[
            { label: "Critical", count: critical, color: "#c0392b" },
            { label: "High",     count: high,     color: "#e67e22" },
            { label: "Medium",   count: medium,   color: "#e6ac00" },
            { label: "Low",      count: low,      color: "#27ae60" },
          ].map(({ label, count, color }) => (
            <div key={label} style={{ background: "#fff", borderRadius: 9, padding: "10px 16px", flex: "1 1 80px", textAlign: "center", boxShadow: "0 1px 6px rgba(0,0,0,0.06)", borderTop: `3px solid ${color}` }}>
              <div style={{ fontSize: "1.4rem", fontWeight: 800, color, lineHeight: 1.1 }}>{count}</div>
              <div style={{ fontSize: "0.7rem", color: "#888", marginTop: 2, fontWeight: 600, textTransform: "uppercase" }}>{label}</div>
            </div>
          ))}
        </div>
      )}

      {/* States */}
      {loading && (
        <div style={{ padding: 30, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>Loading predictions...</div>
      )}
      {error && (
        <div style={{ padding: 16, background: "#fdecea", borderRadius: 8, color: "#c0392b", fontSize: "0.85rem" }}>
          ⚠️ {error} — make sure the backend is running and sensors have readings.
        </div>
      )}
      {!loading && !error && predictions.length === 0 && (
        <div style={{ padding: 30, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>
          No sensor readings available yet. Send data from your IoT devices to see predictions.
        </div>
      )}

      {/* Sensor cards */}
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {predictions.map(s => <SensorCard key={s.sensor_id} s={s} />)}
      </div>
    </div>
  );
}
