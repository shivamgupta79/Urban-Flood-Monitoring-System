export default function WardCard({ ward, score, rain, onClick }) {
  const isHigh = score < 50;
  const pct = Math.min(100, Math.max(0, score));
  const barColor = score >= 70 ? "#27ae60" : score >= 50 ? "#e8a020" : "#e74c3c";
  const riskLabel = score < 35 ? "DANGER" : score < 50 ? "HIGH RISK" : score < 70 ? "MODERATE" : "SAFE";

  return (
    <div
      style={{ ...styles.card, borderLeft: `4px solid ${barColor}`, ...(onClick ? { cursor: "pointer" } : {}) }}
      onClick={onClick ? () => onClick(ward) : undefined}
    >
      <div style={styles.top}>
        <span style={styles.name}>{ward}</span>
        <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
          {rain === true  && <span style={{ fontSize: "0.7rem" }}>🌧</span>}
          {rain === false && <span style={{ fontSize: "0.7rem" }}>☀️</span>}
          <span style={{ ...styles.badge, background: isHigh ? "#fdecea" : "#e8f8f0", color: isHigh ? "#c0392b" : "#1e8449", border: isHigh ? "1px solid #f5c6c6" : "1px solid #a9dfbf" }}>
            {riskLabel}
          </span>
        </div>
      </div>
      <div style={styles.scoreRow}>
        <span style={styles.scoreNum}>{score}</span>
        <span style={styles.scoreLabel}>/ 100</span>
      </div>
      <div style={styles.barBg}>
        <div style={{ ...styles.barFill, width: `${pct}%`, background: barColor }} />
      </div>
    </div>
  );
}

const styles = {
  card: {
    background: "#fff", borderRadius: 10, padding: "12px 14px",
    boxShadow: "0 1px 6px rgba(0,0,0,0.06)",
  },
  top: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  name: { fontWeight: 700, fontSize: "0.88rem", color: "#1a3c5e" },
  badge: { fontSize: "0.65rem", fontWeight: 700, padding: "2px 7px", borderRadius: 4, letterSpacing: "0.04em" },
  scoreRow: { display: "flex", alignItems: "baseline", gap: 3, marginBottom: 6 },
  scoreNum: { fontSize: "1.5rem", fontWeight: 800, color: "#1a3c5e" },
  scoreLabel: { fontSize: "0.75rem", color: "#aaa" },
  barBg: { height: 6, background: "#eee", borderRadius: 3, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 3, transition: "width 0.6s ease" },
};
