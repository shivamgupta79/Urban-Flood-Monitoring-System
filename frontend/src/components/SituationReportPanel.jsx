import { useEffect, useState, useCallback, useRef } from "react";
import { useAuth } from "../context/AuthContext";
import { getSituationReport, broadcastSituationReport } from "../services/api";

// ── Status colour map ──────────────────────────────────────────────────────────
const STATUS_STYLE = {
  CRITICAL:  { bg: "#fdecea", border: "#c0392b", badge: "#c0392b", icon: "🚨" },
  HIGH:      { bg: "#fff3e0", border: "#e67e22", badge: "#e67e22", icon: "⚠️" },
  MEDIUM:    { bg: "#fffde7", border: "#f1c40f", badge: "#e6ac00", icon: "🔶" },
  LOW:       { bg: "#e8f5e9", border: "#27ae60", badge: "#27ae60", icon: "✅" },
  ALL_CLEAR: { bg: "#e8f5e9", border: "#27ae60", badge: "#27ae60", icon: "✅" },
};

function statusStyle(status) {
  return STATUS_STYLE[status] || STATUS_STYLE.LOW;
}

// ── Small badge ────────────────────────────────────────────────────────────────
function Badge({ label, color }) {
  return (
    <span style={{
      background: color, color: "#fff", borderRadius: 5,
      padding: "2px 9px", fontSize: "0.68rem", fontWeight: 800,
      textTransform: "uppercase", letterSpacing: "0.04em",
    }}>
      {label}
    </span>
  );
}

// ── Sensor row inside critical/high list ───────────────────────────────────────
function SensorRow({ sensor, riskLevel }) {
  const st = statusStyle(riskLevel);
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "7px 12px", background: st.bg,
      borderLeft: `3px solid ${st.border}`, borderRadius: 6, gap: 8,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: "0.95rem" }}>{st.icon}</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "#1a3c5e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {sensor.name || sensor.sensor_id}
          </div>
          {sensor.division && (
            <div style={{ fontSize: "0.72rem", color: "#666" }}>📍 {sensor.division}</div>
          )}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {sensor.water_level != null && (
          <span style={{ fontSize: "0.8rem", color: "#444", fontWeight: 700 }}>
            💧 {sensor.water_level} cm
          </span>
        )}
        <Badge label={riskLevel} color={st.badge} />
      </div>
    </div>
  );
}

// ── Anomaly row ────────────────────────────────────────────────────────────────
function AnomalyRow({ anomaly }) {
  return (
    <div style={{
      display: "flex", alignItems: "center", justifyContent: "space-between",
      padding: "7px 12px", background: "#fff3e0",
      borderLeft: "3px solid #e67e22", borderRadius: 6, gap: 8,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
        <span style={{ fontSize: "0.95rem" }}>🔺</span>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.85rem", color: "#1a3c5e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {anomaly.sensor_name || anomaly.sensor_id}
          </div>
          {anomaly.division && (
            <div style={{ fontSize: "0.72rem", color: "#666" }}>📍 {anomaly.division}</div>
          )}
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {anomaly.rise_rate_cm_per_5min != null && (
          <span style={{ fontSize: "0.78rem", color: "#e67e22", fontWeight: 700 }}>
            ↑ {anomaly.rise_rate_cm_per_5min.toFixed(1)} cm/5min
          </span>
        )}
        {anomaly.detected_at && (
          <span style={{ fontSize: "0.72rem", color: "#aaa", fontFamily: "monospace" }}>
            {new Date(anomaly.detected_at).toLocaleTimeString()}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Section wrapper ────────────────────────────────────────────────────────────
function Section({ title, children, empty, emptyText }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ fontWeight: 700, fontSize: "0.82rem", color: "#1a3c5e", textTransform: "uppercase", letterSpacing: "0.05em" }}>
        {title}
      </div>
      {empty ? (
        <div style={{ fontSize: "0.82rem", color: "#aaa", fontStyle: "italic", padding: "6px 0" }}>
          {emptyText || "None"}
        </div>
      ) : children}
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function SituationReportPanel() {
  const { admin } = useAuth();
  const [report, setReport]           = useState(null);
  const [loading, setLoading]         = useState(true);
  const [error, setError]             = useState(null);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [broadcasting, setBroadcasting] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState(null);
  const [copied, setCopied]           = useState(false);
  const intervalRef                   = useRef(null);

  const fetchReport = useCallback(async () => {
    try {
      const data = await getSituationReport("json");
      setReport(data);
      setLastUpdated(new Date());
      setError(null);
    } catch (e) {
      setError(e.message || "Failed to load situation report");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchReport();
    intervalRef.current = setInterval(fetchReport, 60_000);
    return () => clearInterval(intervalRef.current);
  }, [fetchReport]);

  // ── Broadcast ──────────────────────────────────────────────────────────────
  const handleBroadcast = async () => {
    if (!admin?.token) return;
    setBroadcasting(true);
    setBroadcastResult(null);
    try {
      const result = await broadcastSituationReport(admin.token);
      setBroadcastResult({ ok: true, message: result.message || "Report broadcast successfully." });
    } catch (e) {
      setBroadcastResult({ ok: false, message: e.message || "Broadcast failed." });
    } finally {
      setBroadcasting(false);
      setTimeout(() => setBroadcastResult(null), 5000);
    }
  };

  // ── Copy to clipboard ──────────────────────────────────────────────────────
  const handleCopy = () => {
    const text = report?.full_text || "";
    if (!text) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      // Fallback for browsers without clipboard API
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  // ── Derived values ─────────────────────────────────────────────────────────
  const st = report ? statusStyle(report.overall_status) : statusStyle("LOW");
  const isAdmin = admin?.role === "admin" || admin?.role === "superadmin";

  const criticalSensors = report?.critical_sensors || [];
  const highSensors     = report?.high_sensors     || [];
  const safeDivisions   = report?.safe_divisions   || [];
  const anomalies       = report?.anomalies        || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>

      {/* ── Header ── */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>
            📋 Situation Report
          </div>
          <div style={{ fontSize: "0.72rem", color: "#888", marginTop: 2 }}>
            Auto-refreshes every 60s
            {lastUpdated && ` · Updated ${lastUpdated.toLocaleTimeString()}`}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            onClick={fetchReport}
            style={s.btnSecondary}
          >
            🔄 Refresh
          </button>
          {report?.full_text && (
            <button
              onClick={handleCopy}
              style={{ ...s.btnSecondary, minWidth: 110 }}
            >
              {copied ? "✅ Copied!" : "📋 Copy Text"}
            </button>
          )}
          {isAdmin && (
            <button
              onClick={handleBroadcast}
              disabled={broadcasting || !report}
              style={{
                ...s.btnPrimary,
                opacity: (broadcasting || !report) ? 0.6 : 1,
                cursor: (broadcasting || !report) ? "not-allowed" : "pointer",
              }}
            >
              {broadcasting ? "📡 Broadcasting…" : "📡 Broadcast Now"}
            </button>
          )}
        </div>
      </div>

      {/* ── Broadcast result toast ── */}
      {broadcastResult && (
        <div style={{
          padding: "10px 14px", borderRadius: 8, fontSize: "0.85rem", fontWeight: 600,
          background: broadcastResult.ok ? "#e8f5e9" : "#fdecea",
          color:      broadcastResult.ok ? "#1e8449" : "#c0392b",
          border:     `1px solid ${broadcastResult.ok ? "#a9dfbf" : "#f5b7b1"}`,
        }}>
          {broadcastResult.ok ? "✅" : "⚠️"} {broadcastResult.message}
        </div>
      )}

      {/* ── Loading / Error states ── */}
      {loading && (
        <div style={{ padding: 30, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>
          Loading situation report…
        </div>
      )}
      {error && (
        <div style={{ padding: 16, background: "#fdecea", borderRadius: 8, color: "#c0392b", fontSize: "0.85rem" }}>
          ⚠️ {error} — make sure the backend is running.
        </div>
      )}

      {/* ── Report body ── */}
      {!loading && !error && report && (
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>

          {/* Overall status card */}
          <div style={{
            background: st.bg, border: `1px solid ${st.border}`,
            borderLeft: `5px solid ${st.border}`, borderRadius: 10,
            padding: "14px 18px",
            display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap",
          }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ fontSize: "1.6rem" }}>{st.icon}</span>
              <div>
                <div style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>
                  Overall Status
                </div>
                {report.timestamp && (
                  <div style={{ fontSize: "0.72rem", color: "#888", marginTop: 2 }}>
                    {new Date(report.timestamp).toLocaleString()}
                  </div>
                )}
              </div>
            </div>
            <Badge label={report.overall_status} color={st.badge} />
          </div>

          {/* Recommended action */}
          {report.recommended_action && (
            <div style={{
              background: "#f0f4f8", borderRadius: 8, padding: "10px 14px",
              fontSize: "0.85rem", color: "#1a3c5e", fontWeight: 600,
              borderLeft: "4px solid #2471a3",
            }}>
              🎯 <strong>Recommended Action:</strong> {report.recommended_action}
            </div>
          )}

          {/* Stats row */}
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            {[
              { label: "Critical",       count: criticalSensors.length, color: "#c0392b" },
              { label: "High Risk",      count: highSensors.length,     color: "#e67e22" },
              { label: "Safe Divisions", count: safeDivisions.length,   color: "#27ae60" },
              { label: "Anomalies",      count: anomalies.length,       color: anomalies.length > 0 ? "#e67e22" : "#27ae60" },
            ].map(({ label, count, color }) => (
              <div key={label} style={{
                background: "#fff", borderRadius: 9, padding: "10px 16px",
                flex: "1 1 80px", textAlign: "center",
                boxShadow: "0 1px 6px rgba(0,0,0,0.06)",
                borderTop: `3px solid ${color}`,
              }}>
                <div style={{ fontSize: "1.4rem", fontWeight: 800, color, lineHeight: 1.1 }}>{count}</div>
                <div style={{ fontSize: "0.7rem", color: "#888", marginTop: 2, fontWeight: 600, textTransform: "uppercase" }}>{label}</div>
              </div>
            ))}
          </div>

          {/* Critical sensors */}
          <Section
            title="🚨 Critical Sensors"
            empty={criticalSensors.length === 0}
            emptyText="No critical sensors"
          >
            {criticalSensors.map((sensor, i) => (
              <SensorRow key={sensor.sensor_id || i} sensor={sensor} riskLevel="CRITICAL" />
            ))}
          </Section>

          {/* High risk sensors */}
          <Section
            title="⚠️ High Risk Sensors"
            empty={highSensors.length === 0}
            emptyText="No high-risk sensors"
          >
            {highSensors.map((sensor, i) => (
              <SensorRow key={sensor.sensor_id || i} sensor={sensor} riskLevel="HIGH" />
            ))}
          </Section>

          {/* Safe divisions */}
          <Section
            title="✅ Safe Divisions"
            empty={safeDivisions.length === 0}
            emptyText="No safe divisions reported"
          >
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {safeDivisions.map((div, i) => (
                <span key={i} style={{
                  background: "#e8f5e9", color: "#1e8449",
                  border: "1px solid #a9dfbf", borderRadius: 6,
                  padding: "4px 10px", fontSize: "0.82rem", fontWeight: 600,
                }}>
                  ✅ {typeof div === "string" ? div : div.name || div.division}
                </span>
              ))}
            </div>
          </Section>

          {/* Anomalies */}
          <Section
            title="🔺 Recent Anomalies (last 15 min)"
            empty={anomalies.length === 0}
            emptyText="No anomalies detected"
          >
            {anomalies.map((anomaly, i) => (
              <AnomalyRow key={anomaly.id || i} anomaly={anomaly} />
            ))}
          </Section>

          {/* Full text (collapsible) */}
          {report.full_text && (
            <details style={{ background: "#fff", borderRadius: 10, boxShadow: "0 1px 6px rgba(0,0,0,0.06)", overflow: "hidden" }}>
              <summary style={{
                padding: "12px 16px", cursor: "pointer",
                fontWeight: 700, fontSize: "0.85rem", color: "#1a3c5e",
                userSelect: "none", listStyle: "none",
                display: "flex", alignItems: "center", gap: 8,
              }}>
                📄 Full Plain-Text Report
                <span style={{ marginLeft: "auto", fontSize: "0.75rem", color: "#888", fontWeight: 400 }}>
                  click to expand
                </span>
              </summary>
              <div style={{ padding: "0 16px 16px" }}>
                <pre style={{
                  margin: 0, padding: "12px 14px",
                  background: "#f8f9fa", borderRadius: 8,
                  fontSize: "0.78rem", color: "#333",
                  whiteSpace: "pre-wrap", wordBreak: "break-word",
                  fontFamily: "'Courier New', Courier, monospace",
                  lineHeight: 1.6, maxHeight: 400, overflowY: "auto",
                }}>
                  {report.full_text}
                </pre>
              </div>
            </details>
          )}
        </div>
      )}

      {/* ── Empty state ── */}
      {!loading && !error && !report && (
        <div style={{ padding: 30, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>
          No situation report available yet. Make sure sensors are reporting data.
        </div>
      )}
    </div>
  );
}

// ── Shared button styles ───────────────────────────────────────────────────────
const s = {
  btnSecondary: {
    padding: "6px 14px", borderRadius: 7,
    border: "1px solid #ddd", background: "#fff",
    cursor: "pointer", fontSize: "0.8rem", color: "#555",
    fontWeight: 600,
  },
  btnPrimary: {
    padding: "6px 14px", borderRadius: 7,
    border: "none", background: "#1a3c5e",
    color: "#fff", fontWeight: 700, fontSize: "0.82rem",
  },
};
