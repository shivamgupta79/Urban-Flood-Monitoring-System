import { useEffect, useState, useCallback } from "react";
import { getAllMultistepForecasts, getLSTMForecast, getMultistepForecast } from "../services/api";
import { getSensors } from "../services/api";

const RISK_COLORS = {
  "CRITICAL": "#c0392b",
  "DANGER":   "#e67e22",
  "ELEVATED": "#f1c40f",
  "WATCH":    "#2471a3",
  "NORMAL":   "#27ae60",
};

function riskColor(label) {
  for (const [key, color] of Object.entries(RISK_COLORS)) {
    if (label && label.includes(key)) return color;
  }
  return "#27ae60";
}

function WaterBar({ wl, max = 50 }) {
  const pct = Math.min(100, Math.round((wl / max) * 100));
  const color = riskColor(
    wl >= 45 ? "CRITICAL" : wl >= 35 ? "DANGER" : wl >= 25 ? "ELEVATED" : wl >= 15 ? "WATCH" : "NORMAL"
  );
  return (
    <div style={{ marginTop: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.7rem", color: "#888", marginBottom: 2 }}>
        <span>Predicted Level</span>
        <span style={{ fontWeight: 800, color }}>{wl} cm</span>
      </div>
      <div style={{ height: 6, background: "#eee", borderRadius: 3, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 3, transition: "width 0.5s" }} />
      </div>
    </div>
  );
}

/** Resolve a caught API error to a short user-facing message */
function resolveErrorMsg(e) {
  if (e && e.status === 503) return "Model not trained yet";
  if (e && e.status === 422) return "Insufficient sensor history";
  return "Unavailable";
}

// ── LSTM Tab ──────────────────────────────────────────────────────────────────

function LSTMTab({ sensors }) {
  // Each entry: { sensor, forecast | null, errorMsg | null }
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    if (!sensors.length) {
      setLoading(false);
      return;
    }
    setLoading(true);
    const results = await Promise.all(
      sensors.map(async (s) => {
        try {
          const f = await getLSTMForecast(s.id);
          return { sensor: s, forecast: { ...f, sensor_name: s.name, division: s.division }, errorMsg: null };
        } catch (e) {
          return { sensor: s, forecast: null, errorMsg: resolveErrorMsg(e) };
        }
      })
    );
    setRows(results);
    setLoading(false);
  }, [sensors]);

  useEffect(() => {
    fetchAll();
    const t = setInterval(fetchAll, 30000);
    return () => clearInterval(t);
  }, [fetchAll]);

  if (loading) return <div style={styles.empty}>Loading LSTM forecasts…</div>;
  if (!sensors.length) return <div style={styles.empty}>No sensors found.</div>;

  const successRows = rows.filter(r => r.forecast !== null);
  const errorRows   = rows.filter(r => r.forecast === null);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {/* Successful forecasts */}
      {successRows.map(({ forecast: f }, i) => {
        const color = riskColor(f.risk_label);
        return (
          <div key={i} style={{ background: "#f8fafc", borderRadius: 9, padding: "10px 12px", borderLeft: `3px solid ${color}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "#1a3c5e" }}>{f.sensor_name}</div>
                {f.division && <div style={{ fontSize: "0.7rem", color: "#888" }}>📍 {f.division}</div>}
              </div>
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 3 }}>
                <span style={{ background: color, color: "#fff", borderRadius: 4, padding: "2px 8px", fontSize: "0.68rem", fontWeight: 800 }}>
                  {f.risk_label}
                </span>
                <span style={{ fontSize: "0.65rem", color: "#aaa" }}>
                  +{f.forecast_horizon_minutes} min ahead
                </span>
              </div>
            </div>
            <WaterBar wl={f.predicted_water_level} />
          </div>
        );
      })}

      {/* Error / unavailable sensors */}
      {errorRows.length > 0 && (
        <div style={{ marginTop: successRows.length ? 4 : 0 }}>
          {errorRows.map(({ sensor: s, errorMsg }, i) => (
            <div key={i} style={{ background: "#f9fafb", borderRadius: 8, padding: "8px 12px", borderLeft: "3px solid #d1d5db", marginBottom: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.82rem", color: "#374151" }}>{s.name}</div>
                {s.division && <div style={{ fontSize: "0.68rem", color: "#9ca3af" }}>📍 {s.division}</div>}
              </div>
              <span style={{ fontSize: "0.7rem", color: "#9ca3af", fontStyle: "italic" }}>{errorMsg}</span>
            </div>
          ))}
        </div>
      )}

      {/* All sensors unavailable */}
      {successRows.length === 0 && errorRows.length > 0 && (
        <div style={{ ...styles.empty, marginTop: 4 }}>
          No LSTM forecasts available.<br />
          <span style={{ fontSize: "0.72rem", color: "#aaa" }}>Admin: go to AI Models → Train LSTM</span>
        </div>
      )}
    </div>
  );
}

// ── Multi-Step Tab ────────────────────────────────────────────────────────────

function MultiStepTab({ sensors }) {
  const [forecasts, setForecasts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [globalError, setGlobalError] = useState(null);

  const fetchAll = useCallback(async () => {
    if (!sensors.length) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await getAllMultistepForecasts();
      setForecasts(Array.isArray(data) ? data : []);
      setGlobalError(null);
    } catch (e) {
      if (e && e.status === 503) {
        setGlobalError("not_trained");
      } else if (e && e.status === 422) {
        setGlobalError("insufficient");
      } else {
        setGlobalError("error");
      }
    }
    setLoading(false);
  }, [sensors]);

  useEffect(() => {
    fetchAll();
    const t = setInterval(fetchAll, 30000);
    return () => clearInterval(t);
  }, [fetchAll]);

  if (loading) return <div style={styles.empty}>Loading multi-step forecasts…</div>;

  if (globalError === "not_trained") return (
    <div style={styles.errorBox}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Model not trained yet</div>
      <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
        Admin: go to AI Models → Train Multi-Step
      </div>
    </div>
  );

  if (globalError === "insufficient") return (
    <div style={styles.errorBox}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Insufficient sensor history</div>
      <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>
        At least 10 readings per sensor are required.
      </div>
    </div>
  );

  if (globalError) return (
    <div style={styles.errorBox}>
      <div style={{ fontWeight: 700, marginBottom: 4 }}>Failed to load forecasts</div>
      <div style={{ fontSize: "0.75rem", color: "#6b7280" }}>Check that the backend is running.</div>
    </div>
  );

  if (!forecasts.length) return (
    <div style={styles.empty}>No sensor data available for forecasting.</div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {forecasts.map((f, i) => {
        const hasEta = f.flood_eta_minutes != null;
        const etaColor = hasEta
          ? (f.flood_eta_minutes <= 10 ? "#c0392b" : f.flood_eta_minutes <= 20 ? "#e67e22" : "#f1c40f")
          : "#27ae60";
        return (
          <div key={i} style={{ background: "#f8fafc", borderRadius: 9, padding: "10px 12px", borderLeft: `3px solid ${etaColor}` }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "#1a3c5e" }}>{f.sensor_name || f.sensor_id}</div>
                {f.division && <div style={{ fontSize: "0.7rem", color: "#888" }}>📍 {f.division}</div>}
              </div>
              {hasEta ? (
                <span style={{ background: etaColor, color: "#fff", borderRadius: 4, padding: "2px 8px", fontSize: "0.68rem", fontWeight: 800 }}>
                  ⏱ Flood in {f.flood_eta_minutes}min
                </span>
              ) : (
                <span style={{ background: "#27ae60", color: "#fff", borderRadius: 4, padding: "2px 8px", fontSize: "0.68rem", fontWeight: 700 }}>
                  No flood predicted
                </span>
              )}
            </div>

            {/* 6-step mini bar chart */}
            <div style={{ display: "flex", gap: 3, alignItems: "flex-end", height: 28 }}>
              {(f.steps || []).map((step, si) => {
                const pct = Math.min(100, Math.round((step.predicted_water_level / 50) * 100));
                const c = riskColor(step.risk_label);
                return (
                  <div
                    key={si}
                    title={`+${step.minutes_ahead}min: ${step.predicted_water_level.toFixed(1)}cm — ${step.risk_label}`}
                    style={{
                      flex: 1,
                      background: c,
                      borderRadius: "2px 2px 0 0",
                      height: `${Math.max(4, pct * 0.28)}px`,
                      opacity: 0.85,
                    }}
                  />
                );
              })}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.62rem", color: "#aaa", marginTop: 2 }}>
              <span>+5min</span><span>+30min</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────────

const styles = {
  empty: {
    padding: "24px 12px",
    textAlign: "center",
    color: "#aaa",
    fontSize: "0.82rem",
    lineHeight: 1.6,
  },
  errorBox: {
    padding: "14px 16px",
    background: "#fef3c7",
    borderRadius: 8,
    border: "1px solid #fcd34d",
    color: "#92400e",
    fontSize: "0.82rem",
    lineHeight: 1.5,
  },
};

// ── Root component ────────────────────────────────────────────────────────────

export default function ForecastPanel() {
  const [tab, setTab] = useState("multistep");
  const [sensors, setSensors] = useState([]);

  useEffect(() => {
    getSensors().then(setSensors).catch(() => {});
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Sub-tabs */}
      <div style={{ display: "flex", gap: 6 }}>
        {[
          ["multistep", "📊 Multi-Step Forecast"],
          ["lstm",      "🧠 LSTM Forecast"],
        ].map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            style={{
              flex: 1,
              padding: "5px 8px",
              borderRadius: 6,
              border: "1px solid",
              cursor: "pointer",
              fontSize: "0.73rem",
              fontWeight: 700,
              background: tab === id ? "#1a3c5e" : "#fff",
              color: tab === id ? "#fff" : "#555",
              borderColor: tab === id ? "#1a3c5e" : "#ddd",
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "lstm"      && <LSTMTab sensors={sensors} />}
      {tab === "multistep" && <MultiStepTab sensors={sensors} />}
    </div>
  );
}
