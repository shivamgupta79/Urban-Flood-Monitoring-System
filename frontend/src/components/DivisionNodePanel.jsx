import { useEffect, useState, useRef, useCallback } from "react";
import { getDivisionNodes } from "../services/api";

export default function DivisionNodePanel({ division, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const isMountedRef = useRef(true);

  const fetchData = useCallback(async () => {
    try {
      const result = await getDivisionNodes(division);
      if (isMountedRef.current) {
        setData(result);
        setError(null);
      }
    } catch (err) {
      if (isMountedRef.current) {
        setError(err.message || "Failed to load data");
      }
    } finally {
      if (isMountedRef.current) setLoading(false);
    }
  }, [division]);

  useEffect(() => {
    isMountedRef.current = true;

    fetchData();
    const interval = setInterval(fetchData, 8000);

    // SSE: refresh immediately when any sensor in this division gets a new reading
    const es = new EventSource("/iot/stream");
    es.addEventListener("sensor_update", () => {
      if (isMountedRef.current) fetchData();
    });

    return () => {
      isMountedRef.current = false;
      clearInterval(interval);
      es.close();
    };
  }, [fetchData]);

  const rainLabel = (rain) => {
    if (rain === null || rain === undefined) return "—";
    return rain ? "Raining" : "No Rain";
  };

  return (
    <div style={styles.backdrop} onClick={onClose}>
      <div style={styles.panel} className="division-panel-slide" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={styles.header}>
          <h2 style={styles.heading}>{division}</h2>
          <button style={styles.closeBtn} onClick={onClose} aria-label="Close panel">×</button>
        </div>

        {/* Error banner */}
        {error && (
          <div style={styles.errorBanner}>
            ⚠ {error}
          </div>
        )}

        {/* Loading state */}
        {loading && !data && (
          <div style={styles.loading}>Loading...</div>
        )}

        {/* Summary counts */}
        {data && (
          <>
            <div style={styles.summary}>
              <div style={styles.summaryItem}>
                <span style={styles.summaryLabel}>Active</span>
                <span style={{ ...styles.summaryValue, color: "#22c55e" }}>{data.active_count}</span>
              </div>
              <div style={styles.summaryItem}>
                <span style={styles.summaryLabel}>Inactive</span>
                <span style={{ ...styles.summaryValue, color: "#ef4444" }}>{data.inactive_count}</span>
              </div>
              <div style={styles.summaryItem}>
                <span style={styles.summaryLabel}>Total</span>
                <span style={styles.summaryValue}>{data.total_count}</span>
              </div>
            </div>

            {/* Node list */}
            {data.nodes.length === 0 ? (
              <div style={styles.empty}>No sensors assigned to this division</div>
            ) : (
              <div style={styles.nodeList}>
                {data.nodes.map((node) => {
                  const hasReading = node.latest_reading && node.latest_reading.water_level != null;
                  const wl = node.latest_reading?.water_level;
                  // Thresholds match backend iot.py and ESP32 firmware exactly
                  const wlColor = wl == null ? "#aaa"
                    : wl >= 45 ? "#c0392b"   // CRITICAL
                    : wl >= 35 ? "#e67e22"   // DANGER
                    : wl >= 25 ? "#f1c40f"   // ELEVATED
                    : wl >= 15 ? "#2471a3"   // WATCH
                    : "#27ae60";             // NORMAL
                  const wlLabel = wl == null ? null
                    : wl >= 45 ? "CRITICAL"
                    : wl >= 35 ? "DANGER"
                    : wl >= 25 ? "ELEVATED"
                    : wl >= 15 ? "WATCH"
                    : "NORMAL";

                  return (
                    <div key={node.id} style={{
                      ...styles.nodeCard,
                      borderLeft: `4px solid ${node.active && hasReading ? wlColor : node.active ? "#f1c40f" : "#9ca3af"}`
                    }}>
                      <div style={styles.nodeHeader}>
                        <span
                          style={{
                            ...styles.statusDot,
                            background: node.active && hasReading ? "#22c55e" : node.active ? "#f1c40f" : "#9ca3af",
                          }}
                          title={node.active ? "Active" : "Inactive"}
                        />
                        <span style={styles.nodeName}>{node.name}</span>
                        <span style={{ fontSize: "0.72rem", color: "#9ca3af", marginLeft: "auto", fontFamily: "monospace" }}>{node.id}</span>
                      </div>
                      {hasReading ? (
                        <div style={styles.reading}>
                          <span style={{ ...styles.readingItem, fontWeight: 700, color: wlColor, fontSize: "1rem" }}>
                            💧 {wl} cm
                          </span>
                          {wlLabel && (
                            <span style={{ padding: "1px 7px", borderRadius: 4, background: wlColor, color: "#fff", fontSize: "0.68rem", fontWeight: 700 }}>
                              {wlLabel}
                            </span>
                          )}
                          <span style={styles.readingItem}>
                            🌧 {rainLabel(node.latest_reading.rain)}
                          </span>
                          <span style={styles.readingTimestamp}>
                            {node.latest_reading.timestamp}
                          </span>
                        </div>
                      ) : node.active ? (
                        <div style={{ ...styles.noData, color: "#d97706" }}>⏳ Active — waiting for first reading</div>
                      ) : (
                        <div style={styles.noData}>No reading — sensor inactive</div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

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
    width: 360,
    maxWidth: "100vw",
    height: "100%",
    background: "#fff",
    boxShadow: "-4px 0 20px rgba(0,0,0,0.15)",
    display: "flex",
    flexDirection: "column",
    overflowY: "auto",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    padding: "16px 20px",
    background: "#1a3c5e",
    color: "#fff",
    flexShrink: 0,
  },
  heading: {
    margin: 0,
    fontSize: "1.1rem",
    fontWeight: 600,
  },
  closeBtn: {
    background: "none",
    border: "none",
    color: "#fff",
    fontSize: "1.5rem",
    cursor: "pointer",
    lineHeight: 1,
    padding: "0 4px",
  },
  errorBanner: {
    background: "#fef2f2",
    color: "#b91c1c",
    padding: "10px 16px",
    fontSize: "0.85rem",
    borderBottom: "1px solid #fecaca",
    flexShrink: 0,
  },
  loading: {
    padding: 20,
    color: "#888",
    fontSize: "0.9rem",
    textAlign: "center",
  },
  summary: {
    display: "flex",
    gap: 0,
    borderBottom: "1px solid #e5e7eb",
    flexShrink: 0,
  },
  summaryItem: {
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    padding: "14px 8px",
    borderRight: "1px solid #e5e7eb",
  },
  summaryLabel: {
    fontSize: "0.75rem",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: "0.05em",
  },
  summaryValue: {
    fontSize: "1.5rem",
    fontWeight: 700,
    color: "#1a3c5e",
    marginTop: 2,
  },
  empty: {
    padding: 24,
    color: "#6b7280",
    fontSize: "0.9rem",
    textAlign: "center",
  },
  nodeList: {
    padding: "12px 16px",
    display: "flex",
    flexDirection: "column",
    gap: 10,
  },
  nodeCard: {
    background: "#f9fafb",
    border: "1px solid #e5e7eb",
    borderRadius: 8,
    padding: "10px 14px",
  },
  nodeHeader: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: "50%",
    flexShrink: 0,
  },
  nodeName: {
    fontWeight: 600,
    fontSize: "0.9rem",
    color: "#111827",
  },
  reading: {
    display: "flex",
    flexWrap: "wrap",
    gap: "4px 12px",
    fontSize: "0.82rem",
    color: "#374151",
  },
  readingItem: {
    whiteSpace: "nowrap",
  },
  readingTimestamp: {
    color: "#9ca3af",
    fontSize: "0.78rem",
    width: "100%",
    marginTop: 2,
  },
  noData: {
    fontSize: "0.82rem",
    color: "#9ca3af",
    fontStyle: "italic",
  },
};
