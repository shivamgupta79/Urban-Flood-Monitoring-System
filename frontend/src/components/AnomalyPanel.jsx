import { useEffect, useState, useRef, useCallback } from "react";
import { getAnomalies } from "../services/api";

const MAX_EVENTS = 50;
const RECENT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

function fmtTime(ts) {
  if (!ts) return "—";
  try { return new Date(ts).toLocaleString(); } catch { return ts; }
}

function fmtRate(rate) {
  if (rate == null) return "—";
  return `${Number(rate).toFixed(1)} cm/5min`;
}

/**
 * Returns true if the anomaly was detected within the last 15 minutes.
 */
function isRecent(detectedAt) {
  if (!detectedAt) return false;
  try {
    return Date.now() - new Date(detectedAt).getTime() < RECENT_WINDOW_MS;
  } catch {
    return false;
  }
}

/**
 * AnomalyPanel — displays recent anomaly events and listens for live SSE updates.
 *
 * Props:
 *   compact  — if true, renders a condensed version suitable for a sidebar
 *   eventSource — optional existing EventSource instance to attach listeners to;
 *                 if omitted the component creates its own connection to /iot/stream
 */
export default function AnomalyPanel({ compact, eventSource }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const esRef = useRef(null);

  // ── Initial fetch ──────────────────────────────────────────────────────────
  const fetchAnomalies = useCallback(() => {
    setLoading(true);
    getAnomalies()
      .then(data => {
        setEvents(Array.isArray(data) ? data.slice(0, MAX_EVENTS) : []);
        setError(null);
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to load anomaly events.");
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchAnomalies();
  }, [fetchAnomalies]);

  // ── SSE listener ───────────────────────────────────────────────────────────
  useEffect(() => {
    // If a shared EventSource is passed in, attach to it; otherwise open our own.
    const es = eventSource ?? new EventSource("/iot/stream");
    if (!eventSource) esRef.current = es;

    const handler = (e) => {
      try {
        const anomaly = JSON.parse(e.data);
        setEvents(prev => [anomaly, ...prev].slice(0, MAX_EVENTS));
      } catch {
        // ignore malformed events
      }
    };

    es.addEventListener("anomaly_alert", handler);

    return () => {
      es.removeEventListener("anomaly_alert", handler);
      // Only close if we opened it ourselves
      if (!eventSource && esRef.current) {
        esRef.current.close();
        esRef.current = null;
      }
    };
  }, [eventSource]);

  // ── Derived state ──────────────────────────────────────────────────────────
  const hasRecentAnomaly = events.some(ev => isRecent(ev.detected_at));

  // ── Render ─────────────────────────────────────────────────────────────────
  if (loading) {
    return <div style={s.empty}>Loading anomaly events…</div>;
  }

  if (error) {
    return (
      <div style={s.empty}>
        {error}
        <br />
        <button onClick={fetchAnomalies} style={s.retryBtn}>Retry</button>
      </div>
    );
  }

  if (compact) {
    return <CompactView events={events} hasRecentAnomaly={hasRecentAnomaly} onRefresh={fetchAnomalies} />;
  }

  return <FullView events={events} hasRecentAnomaly={hasRecentAnomaly} onRefresh={fetchAnomalies} />;
}

// ── Compact view (for sidebar / stat bar badge) ────────────────────────────
function CompactView({ events, hasRecentAnomaly, onRefresh }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontWeight: 700, fontSize: "0.82rem", color: "#1a3c5e" }}>Recent Anomalies</span>
          {hasRecentAnomaly && (
            <span style={s.badge}>⚠️ {events.filter(ev => isRecent(ev.detected_at)).length}</span>
          )}
        </div>
        <button onClick={onRefresh} style={s.refreshBtn} title="Refresh">↻</button>
      </div>

      {events.length === 0 ? (
        <div style={s.empty}>No anomalies detected.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {events.slice(0, 5).map((ev, i) => (
            <AnomalyRow key={ev.id ?? i} ev={ev} compact />
          ))}
          {events.length > 5 && (
            <div style={{ fontSize: "0.68rem", color: "#aaa", textAlign: "center", paddingTop: 2 }}>
              +{events.length - 5} more
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Full view ──────────────────────────────────────────────────────────────
function FullView({ events, hasRecentAnomaly, onRefresh }) {
  const recentCount = events.filter(ev => isRecent(ev.detected_at)).length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, height: "100%" }}>
      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>Anomaly Events</span>
          {hasRecentAnomaly && (
            <span style={s.badge}>⚠️ {recentCount} in last 15 min</span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: "0.78rem", color: "#aaa" }}>{events.length} events</span>
          <button onClick={onRefresh} style={s.refreshBtn} title="Refresh">↻</button>
        </div>
      </div>

      {/* Alert banner when recent anomalies exist */}
      {hasRecentAnomaly && (
        <div style={s.alertBanner}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2"
            strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
            <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
          </svg>
          <span>
            <strong>{recentCount} anomal{recentCount === 1 ? "y" : "ies"}</strong> detected in the last 15 minutes.
            Abnormal water-level rise rates observed.
          </span>
        </div>
      )}

      {/* Table */}
      <div style={{ flex: 1, overflowY: "auto", background: "#fff", borderRadius: 12, boxShadow: "0 2px 10px rgba(0,0,0,0.07)" }}>
        {events.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "#aaa", fontSize: "0.9rem" }}>
            No anomaly events recorded yet.
          </div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" }}>
            <thead style={{ background: "#f0f4f8", position: "sticky", top: 0 }}>
              <tr>
                {["#", "Sensor", "Division", "Rise Rate", "Method", "Water Level", "Detected At"].map(h => (
                  <th key={h} style={s.th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((ev, i) => (
                <AnomalyRow key={ev.id ?? i} ev={ev} index={i} />
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

// ── Single anomaly row ─────────────────────────────────────────────────────
function AnomalyRow({ ev, index, compact }) {
  const recent = isRecent(ev.detected_at);
  const rowBg  = recent ? "#fff5f5" : (index % 2 === 0 ? "#fff" : "#f9fafb");

  const sensorLabel   = ev.sensor_name ?? ev.sensor_id ?? "—";
  const divisionLabel = ev.division    ?? "—";

  if (compact) {
    return (
      <div style={{
        display: "flex", alignItems: "center", gap: 8, padding: "6px 8px",
        borderRadius: 7, background: recent ? "#fff5f5" : "#f8fafc",
        borderLeft: `3px solid ${recent ? "#e74c3c" : "#e67e22"}`,
      }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: "0.78rem", color: "#1a3c5e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {sensorLabel}
            {divisionLabel !== "—" && (
              <span style={{ fontWeight: 400, color: "#888", marginLeft: 4 }}>· {divisionLabel}</span>
            )}
          </div>
          <div style={{ fontSize: "0.68rem", color: "#888", marginTop: 1 }}>
            {fmtRate(ev.rise_rate_cm_per_5min)} · {fmtTime(ev.detected_at)}
          </div>
        </div>
        {recent && <span style={{ ...s.badge, fontSize: "0.6rem", padding: "1px 5px" }}>NEW</span>}
      </div>
    );
  }

  return (
    <tr style={{ background: rowBg, borderBottom: "1px solid #f0f0f0" }}>
      <td style={s.td}>{(index ?? 0) + 1}</td>
      <td style={{ ...s.td, fontWeight: 700, color: "#1a3c5e" }}>
        {sensorLabel}
        {recent && <span style={{ ...s.badge, marginLeft: 6, fontSize: "0.6rem", padding: "1px 5px" }}>NEW</span>}
      </td>
      <td style={s.td}>{divisionLabel}</td>
      <td style={{ ...s.td, fontWeight: 800, color: "#e74c3c" }}>{fmtRate(ev.rise_rate_cm_per_5min)}</td>
      <td style={s.td}>
        <span style={{
          background: ev.method === "isolation_forest" ? "#8e44ad22" : "#e74c3c22",
          color:      ev.method === "isolation_forest" ? "#8e44ad"   : "#c0392b",
          borderRadius: 4, padding: "2px 7px", fontSize: "0.68rem", fontWeight: 700,
        }}>
          {ev.method ?? "zscore"}
        </span>
      </td>
      <td style={{ ...s.td, fontWeight: 700 }}>
        {ev.water_level_at_detection != null ? `${ev.water_level_at_detection} cm` : "—"}
      </td>
      <td style={{ ...s.td, color: "#888", fontSize: "0.78rem", fontFamily: "monospace" }}>
        {fmtTime(ev.detected_at)}
      </td>
    </tr>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────
const s = {
  empty: {
    padding: "24px 12px",
    textAlign: "center",
    color: "#aaa",
    fontSize: "0.82rem",
    lineHeight: 1.6,
  },
  badge: {
    background: "#e74c3c",
    color: "#fff",
    borderRadius: 10,
    padding: "2px 8px",
    fontSize: "0.68rem",
    fontWeight: 800,
    letterSpacing: "0.02em",
  },
  alertBanner: {
    background: "linear-gradient(135deg,#922b21,#e74c3c)",
    color: "#fff",
    borderRadius: 9,
    padding: "9px 14px",
    display: "flex",
    alignItems: "center",
    gap: 9,
    fontSize: "0.82rem",
    boxShadow: "0 3px 12px rgba(231,76,60,0.25)",
    flexShrink: 0,
  },
  th: {
    padding: "10px 14px",
    textAlign: "left",
    fontWeight: 700,
    color: "#1a3c5e",
    fontSize: "0.78rem",
    textTransform: "uppercase",
    borderBottom: "2px solid #dde3ea",
  },
  td: {
    padding: "9px 14px",
  },
  refreshBtn: {
    background: "none",
    border: "1px solid #dde3ea",
    borderRadius: 6,
    cursor: "pointer",
    fontSize: "0.9rem",
    color: "#888",
    padding: "2px 8px",
    lineHeight: 1.4,
  },
  retryBtn: {
    marginTop: 8,
    background: "#1a3c5e",
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "5px 14px",
    cursor: "pointer",
    fontSize: "0.78rem",
    fontWeight: 700,
  },
};
