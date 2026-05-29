import { useEffect, useState, useCallback, useRef } from "react";
import { getFloodSpread, getAllFloodSpread } from "../services/api";

// ── Risk level styling ─────────────────────────────────────────────────────────

const RISK_STYLE = {
  CRITICAL: { bg: "#fdecea", border: "#c0392b", badge: "#c0392b", icon: "🚨" },
  HIGH:     { bg: "#fff3e0", border: "#e67e22", badge: "#e67e22", icon: "⚠️" },
  MEDIUM:   { bg: "#fffde7", border: "#f1c40f", badge: "#e6ac00", icon: "🔶" },
  LOW:      { bg: "#e8f5e9", border: "#27ae60", badge: "#27ae60", icon: "✅" },
};

function riskStyle(level) {
  return RISK_STYLE[level] || RISK_STYLE.LOW;
}

// ── Spread probability bar ─────────────────────────────────────────────────────
// Color thresholds per spec: green < 0.3, yellow 0.3–0.6, red > 0.6

function spreadColor(prob) {
  if (prob > 0.6) return "#c0392b";   // red
  if (prob >= 0.3) return "#e6ac00";  // yellow
  return "#27ae60";                   // green
}

function SpreadBar({ prob, label }) {
  const pct = Math.round(prob * 100);
  const color = spreadColor(prob);
  return (
    <div style={{ marginTop: 4 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.72rem", color: "#888", marginBottom: 3 }}>
        <span>{label || "Spread Probability"}</span>
        <span style={{ fontWeight: 800, color }}>{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`Spread probability ${pct}%`}
        style={{ height: 7, background: "#eee", borderRadius: 4, overflow: "hidden" }}
      >
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            background: color,
            borderRadius: 4,
            transition: "width 0.5s ease",
          }}
        />
      </div>
    </div>
  );
}

// ── Neighbor ward row ──────────────────────────────────────────────────────────

function NeighborRow({ ward, degree }) {
  const st = riskStyle(ward.risk_level);
  return (
    <div
      style={{
        background: "#f9fafb",
        border: "1px solid #e5e7eb",
        borderRadius: 8,
        padding: "10px 14px",
        borderLeft: `4px solid ${spreadColor(ward.spread_probability)}`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 2 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: "0.85rem" }}>{degree === 1 ? "🏘️" : "🗺️"}</span>
          <span style={{ fontWeight: 600, fontSize: "0.88rem", color: "#1a3c5e" }}>{ward.ward_id}</span>
          {degree === 2 && (
            <span style={{ fontSize: "0.65rem", color: "#aaa", fontStyle: "italic" }}>2nd degree</span>
          )}
        </div>
        <span
          style={{
            background: st.badge,
            color: "#fff",
            borderRadius: 4,
            padding: "2px 8px",
            fontSize: "0.65rem",
            fontWeight: 800,
          }}
        >
          {ward.risk_level}
        </span>
      </div>
      <SpreadBar prob={ward.spread_probability} />
    </div>
  );
}

// ── Source ward header ─────────────────────────────────────────────────────────

function SourceWardHeader({ data }) {
  const st = riskStyle(data.source_risk_level);
  const floodPct = Math.round((data.source_flood_risk || 0) * 100);
  return (
    <div
      style={{
        background: st.bg,
        border: `1px solid ${st.border}`,
        borderRadius: 10,
        padding: "12px 14px",
        borderLeft: `4px solid ${st.border}`,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span style={{ fontSize: "1.1rem" }}>{st.icon}</span>
          <div>
            <div style={{ fontWeight: 800, fontSize: "0.95rem", color: "#1a3c5e" }}>
              {data.source_ward}
            </div>
            <div style={{ fontSize: "0.72rem", color: "#666", marginTop: 1 }}>Source ward</div>
          </div>
        </div>
        <span
          style={{
            background: st.badge,
            color: "#fff",
            borderRadius: 5,
            padding: "3px 10px",
            fontSize: "0.72rem",
            fontWeight: 800,
          }}
        >
          {data.source_risk_level}
        </span>
      </div>
      <div style={{ marginTop: 8 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "0.72rem",
            color: "#888",
            marginBottom: 3,
          }}
        >
          <span>Flood Risk</span>
          <span style={{ fontWeight: 800, color: st.badge }}>{floodPct}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuenow={floodPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label={`Flood risk ${floodPct}%`}
          style={{ height: 7, background: "#e5e7eb", borderRadius: 4, overflow: "hidden" }}
        >
          <div
            style={{
              height: "100%",
              width: `${floodPct}%`,
              background: st.badge,
              borderRadius: 4,
              transition: "width 0.5s ease",
            }}
          />
        </div>
      </div>
    </div>
  );
}

// ── Ward spread detail view (single ward) ─────────────────────────────────────

function WardSpreadDetail({ wardId, onBack }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const isMountedRef = useRef(true);

  const fetchData = useCallback(async () => {
    try {
      const result = await getFloodSpread(wardId);
      if (isMountedRef.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(err.message || "Failed to load spread data");
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [wardId]);

  // SSE listener for spread_alert events
  useEffect(() => {
    isMountedRef.current = true;
    fetchData();

    const es = new EventSource("/iot/stream");
    es.addEventListener("spread_alert", (e) => {
      if (!isMountedRef.current) return;
      try {
        const payload = JSON.parse(e.data);
        // Refresh if this alert concerns our source ward or a neighbor
        if (payload.source_ward === wardId) {
          setData(payload);
        } else {
          fetchData();
        }
      } catch {
        fetchData();
      }
    });

    return () => {
      isMountedRef.current = false;
      es.close();
    };
  }, [fetchData, wardId]);

  if (loading) {
    return <div style={s.empty}>Loading spread data for {wardId}…</div>;
  }

  if (error) {
    return (
      <div style={{ padding: "12px 16px", background: "#fdecea", borderRadius: 8, color: "#c0392b", fontSize: "0.85rem" }}>
        ⚠️ {error}
      </div>
    );
  }

  if (!data) {
    return <div style={s.empty}>No spread data available for {wardId}.</div>;
  }

  const directNeighbors = data.direct_neighbors || [];
  const secondDegree = data.second_degree_neighbors || [];

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {onBack && (
        <button
          onClick={onBack}
          style={{
            alignSelf: "flex-start",
            background: "none",
            border: "none",
            color: "#1a3c5e",
            cursor: "pointer",
            fontSize: "0.82rem",
            padding: "2px 0",
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
          aria-label="Back to all wards"
        >
          ← Back
        </button>
      )}

      <SourceWardHeader data={data} />

      {directNeighbors.length > 0 && (
        <section aria-label="Direct neighbor wards">
          <div style={s.sectionLabel}>
            🏘️ Direct Neighbors ({directNeighbors.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {directNeighbors.map((w) => (
              <NeighborRow key={w.ward_id} ward={w} degree={1} />
            ))}
          </div>
        </section>
      )}

      {secondDegree.length > 0 && (
        <section aria-label="Second degree neighbor wards">
          <div style={s.sectionLabel}>
            🗺️ Second-Degree Neighbors ({secondDegree.length})
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {secondDegree.map((w) => (
              <NeighborRow key={w.ward_id} ward={w} degree={2} />
            ))}
          </div>
        </section>
      )}

      {directNeighbors.length === 0 && secondDegree.length === 0 && (
        <div style={s.empty}>No neighboring wards found for {wardId}.</div>
      )}
    </div>
  );
}

// ── All-wards overview ─────────────────────────────────────────────────────────

function AllWardsView({ onSelectWard }) {
  const [wards, setWards] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const isMountedRef = useRef(true);

  const fetchData = useCallback(async () => {
    try {
      const result = await getAllFloodSpread();
      if (isMountedRef.current) {
        setWards(Array.isArray(result) ? result : []);
        setError(null);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(err.message || "Failed to load flood spread data");
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, []);

  // SSE listener for spread_alert events — update in real time
  useEffect(() => {
    isMountedRef.current = true;
    fetchData();

    const es = new EventSource("/iot/stream");
    es.addEventListener("spread_alert", () => {
      if (isMountedRef.current) fetchData();
    });

    return () => {
      isMountedRef.current = false;
      es.close();
    };
  }, [fetchData]);

  if (loading) return <div style={s.empty}>Loading flood spread data…</div>;

  if (error) {
    return (
      <div style={{ padding: "12px 16px", background: "#fdecea", borderRadius: 8, color: "#c0392b", fontSize: "0.85rem" }}>
        ⚠️ {error}
      </div>
    );
  }

  if (!wards.length) {
    return (
      <div style={s.empty}>
        No HIGH or CRITICAL wards detected.<br />
        <span style={{ fontSize: "0.72rem", color: "#aaa" }}>
          Spread data appears when a ward reaches HIGH or CRITICAL risk.
        </span>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {wards.map((ward) => {
        const st = riskStyle(ward.source_risk_level);
        const directCount = (ward.direct_neighbors || []).length;
        const secondCount = (ward.second_degree_neighbors || []).length;
        const maxProb = Math.max(
          ...(ward.direct_neighbors || []).map((n) => n.spread_probability),
          ...(ward.second_degree_neighbors || []).map((n) => n.spread_probability),
          0
        );

        return (
          <button
            key={ward.source_ward}
            onClick={() => onSelectWard(ward.source_ward)}
            style={{
              background: st.bg,
              border: `1px solid ${st.border}`,
              borderRadius: 10,
              padding: "12px 14px",
              borderLeft: `4px solid ${st.border}`,
              cursor: "pointer",
              textAlign: "left",
              width: "100%",
            }}
            aria-label={`View spread details for ${ward.source_ward}`}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                <span style={{ fontSize: "1rem" }}>{st.icon}</span>
                <span style={{ fontWeight: 700, fontSize: "0.9rem", color: "#1a3c5e" }}>
                  {ward.source_ward}
                </span>
              </div>
              <span
                style={{
                  background: st.badge,
                  color: "#fff",
                  borderRadius: 4,
                  padding: "2px 8px",
                  fontSize: "0.65rem",
                  fontWeight: 800,
                }}
              >
                {ward.source_risk_level}
              </span>
            </div>
            <div style={{ display: "flex", gap: 10, fontSize: "0.75rem", color: "#666", marginBottom: 6 }}>
              <span>🏘️ {directCount} direct</span>
              <span>🗺️ {secondCount} 2nd-degree</span>
              {maxProb > 0 && (
                <span style={{ color: spreadColor(maxProb), fontWeight: 700 }}>
                  Max spread: {Math.round(maxProb * 100)}%
                </span>
              )}
            </div>
            <SpreadBar prob={maxProb} label="Highest Spread Probability" />
          </button>
        );
      })}
    </div>
  );
}

// ── Main FloodSpreadPanel ──────────────────────────────────────────────────────

/**
 * FloodSpreadPanel
 *
 * Props:
 *   wardId  {string|null}  — if provided, opens directly to that ward's detail view
 *   onClose {function}     — called when the panel requests to be closed (sidebar mode)
 *   mode    {"sidebar"|"inline"}  — "sidebar" renders as a slide-over panel with backdrop
 */
export default function FloodSpreadPanel({ wardId: initialWardId = null, onClose, mode = "inline" }) {
  const [selectedWard, setSelectedWard] = useState(initialWardId);

  // If the parent passes a new wardId (e.g. user clicks a different ward on the map),
  // sync the internal selection.
  useEffect(() => {
    setSelectedWard(initialWardId);
  }, [initialWardId]);

  const content = (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {/* Panel header */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6 }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>
            🌊 Flood Spread Risk
          </div>
          <div style={{ fontSize: "0.72rem", color: "#888", marginTop: 2 }}>
            {selectedWard
              ? `Spread analysis for ${selectedWard}`
              : "HIGH / CRITICAL wards · real-time via SSE"}
          </div>
        </div>
        {mode === "sidebar" && onClose && (
          <button
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              fontSize: "1.4rem",
              cursor: "pointer",
              color: "#888",
              lineHeight: 1,
              padding: "0 4px",
            }}
            aria-label="Close flood spread panel"
          >
            ×
          </button>
        )}
      </div>

      {/* Legend */}
      <div
        style={{
          display: "flex",
          gap: 10,
          fontSize: "0.68rem",
          color: "#666",
          flexWrap: "wrap",
          padding: "6px 10px",
          background: "#f8fafc",
          borderRadius: 6,
          border: "1px solid #e5e7eb",
        }}
        aria-label="Spread probability legend"
      >
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#27ae60", display: "inline-block" }} />
          Low (&lt;30%)
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#e6ac00", display: "inline-block" }} />
          Medium (30–60%)
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: "#c0392b", display: "inline-block" }} />
          High (&gt;60%)
        </span>
      </div>

      {/* Body */}
      {selectedWard ? (
        <WardSpreadDetail
          wardId={selectedWard}
          onBack={initialWardId ? null : () => setSelectedWard(null)}
        />
      ) : (
        <AllWardsView onSelectWard={setSelectedWard} />
      )}
    </div>
  );

  // Sidebar mode: render as a slide-over panel with backdrop (matches DivisionNodePanel pattern)
  if (mode === "sidebar") {
    return (
      <div style={styles.backdrop} onClick={onClose} role="dialog" aria-modal="true" aria-label="Flood Spread Panel">
        <div style={styles.panel} onClick={(e) => e.stopPropagation()}>
          <div style={{ padding: "16px 20px", overflowY: "auto", flex: 1 }}>{content}</div>
        </div>
      </div>
    );
  }

  // Inline mode: render directly in the parent container
  return content;
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const s = {
  empty: {
    padding: "24px 12px",
    textAlign: "center",
    color: "#aaa",
    fontSize: "0.82rem",
    lineHeight: 1.6,
  },
  sectionLabel: {
    fontSize: "0.75rem",
    fontWeight: 700,
    color: "#555",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
    marginBottom: 6,
    marginTop: 4,
  },
};

const styles = {
  backdrop: {
    position: "fixed",
    inset: 0,
    background: "rgba(0,0,0,0.4)",
    zIndex: 1000,
    display: "flex",
    justifyContent: "flex-end",
  },
  panel: {
    width: 380,
    maxWidth: "100vw",
    height: "100%",
    background: "#fff",
    boxShadow: "-4px 0 20px rgba(0,0,0,0.15)",
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
  },
};
