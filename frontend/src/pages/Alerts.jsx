import { useEffect, useState, useCallback } from "react";
import AlertBox from "../components/AlertBox";

const RISK_COLORS = {
  HIGH:    { bg: "#fdecea", border: "#e74c3c", badge: "#e74c3c", text: "#c0392b" },
  MEDIUM:  { bg: "#fff3e0", border: "#e67e22", badge: "#e67e22", text: "#d35400" },
  LOW:     { bg: "#e8f5e9", border: "#27ae60", badge: "#27ae60", text: "#1e8449" },
  default: { bg: "#f5f5f5", border: "#bbb",    badge: "#888",    text: "#555" },
};

function formatTime(iso) {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString([], { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export default function Alerts() {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ALL");

  const fetchHistory = useCallback(() => {
    fetch("/alerts/history")
      .then(r => r.json())
      .then(data => {
        setHistory(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to load alert history");
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    fetchHistory();
    const t = setInterval(fetchHistory, 15000);
    return () => clearInterval(t);
  }, [fetchHistory]);

  const filtered = filter === "ALL" ? history : history.filter(a => a.risk_level === filter);

  const counts = {
    ALL:    history.length,
    HIGH:   history.filter(a => a.risk_level === "HIGH").length,
    MEDIUM: history.filter(a => a.risk_level === "MEDIUM").length,
    LOW:    history.filter(a => a.risk_level === "LOW").length,
  };

  return (
    <div style={st.page}>
      {/* Navbar */}
      <nav style={st.nav}>
        <span style={st.navLogo}>🌊</span>
        <div style={{ flex: 1 }}>
          <div style={st.navTitle}>Flood Alerts</div>
          <div style={st.navSub}>Urban Flood Monitoring System</div>
        </div>
        <button
          onClick={() => window.history.back()}
          style={{ background: "rgba(255,255,255,0.15)", color: "#fff", border: "1px solid rgba(255,255,255,0.3)", borderRadius: 7, padding: "6px 14px", cursor: "pointer", fontWeight: 700, fontSize: "0.82rem" }}
        >
          ← Back
        </button>
      </nav>

      <div style={st.body}>
        {/* Live status banner */}
        <AlertBox />

        {/* Filter tabs */}
        <div style={st.tabs}>
          {["ALL", "HIGH", "MEDIUM", "LOW"].map(f => {
            const c = RISK_COLORS[f] || RISK_COLORS.default;
            return (
              <button
                key={f}
                style={{
                  ...st.tab,
                  ...(filter === f ? { ...st.tabActive, borderColor: c.badge, color: c.text } : {}),
                }}
                onClick={() => setFilter(f)}
              >
                {f === "ALL" ? "All" : f}
                <span style={{ ...st.tabCount, background: filter === f ? c.badge : "#ddd", color: filter === f ? "#fff" : "#555" }}>
                  {counts[f]}
                </span>
              </button>
            );
          })}
          <button style={st.refreshBtn} onClick={fetchHistory}>🔄 Refresh</button>
        </div>

        {/* History list */}
        <div style={st.card}>
          <div style={st.cardHeader}>
            <span style={st.cardTitle}>📋 Alert History</span>
            <span style={st.cardSub}>Last 50 alerts · auto-refreshes every 15s</span>
          </div>

          {loading && <div style={st.empty}>Loading...</div>}
          {error && <div style={{ ...st.empty, color: "#e74c3c" }}>{error}</div>}

          {!loading && !error && filtered.length === 0 && (
            <div style={st.empty}>
              {filter === "ALL" ? "No alerts recorded yet." : `No ${filter} alerts.`}
            </div>
          )}

          <div style={st.list}>
            {filtered.map((alert, i) => {
              const c = RISK_COLORS[alert.risk_level] || RISK_COLORS.default;
              return (
                <div key={i} style={{ ...st.row, background: c.bg, borderLeft: `4px solid ${c.border}` }}>
                  <div style={st.rowLeft}>
                    <span style={{ ...st.badge, background: c.badge }}>
                      {alert.risk_level === "HIGH" ? "🚨" : alert.risk_level === "MEDIUM" ? "⚠️" : "✅"} {alert.risk_level}
                    </span>
                    <span style={st.message}>{alert.message}</span>
                  </div>
                  <div style={st.rowRight}>
                    <span style={st.time}>{formatTime(alert.timestamp)}</span>
                    {alert.channels && (
                      <div style={st.channels}>
                        {Object.entries(alert.channels).map(([ch, ok]) => (
                          <span key={ch} style={{ ...st.chTag, background: ok ? "#e8f5e9" : "#fdecea", color: ok ? "#27ae60" : "#e74c3c" }}>
                            {ch}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

const st = {
  page: { minHeight: "100vh", background: "#eef2f7" },
  nav: {
    background: "linear-gradient(135deg, #1a3c5e 0%, #2471a3 100%)",
    color: "#fff", padding: "0 24px", display: "flex", alignItems: "center",
    gap: 12, height: 64, boxShadow: "0 2px 12px rgba(0,0,0,0.18)",
  },
  navLogo: { fontSize: "2rem" },
  navTitle: { fontWeight: 800, fontSize: "1.05rem" },
  navSub: { fontSize: "0.72rem", color: "rgba(255,255,255,0.65)" },
  body: { maxWidth: 900, margin: "0 auto", padding: "24px 20px 40px" },

  tabs: { display: "flex", gap: 8, marginBottom: 16, flexWrap: "wrap", alignItems: "center" },
  tab: {
    display: "flex", alignItems: "center", gap: 6,
    padding: "7px 14px", borderRadius: 7, border: "2px solid #ddd",
    background: "#fff", cursor: "pointer", fontWeight: 700,
    fontSize: "0.82rem", color: "#555", transition: "all 0.15s",
  },
  tabActive: { background: "#fff", fontWeight: 800 },
  tabCount: { borderRadius: 10, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  refreshBtn: {
    marginLeft: "auto", padding: "7px 14px", borderRadius: 7,
    border: "1px solid #ccc", background: "#fff", cursor: "pointer",
    fontSize: "0.82rem", color: "#555",
  },

  card: { background: "#fff", borderRadius: 14, boxShadow: "0 2px 10px rgba(0,0,0,0.07)", overflow: "hidden" },
  cardHeader: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "14px 18px", borderBottom: "1px solid #f0f0f0",
  },
  cardTitle: { fontWeight: 700, fontSize: "0.95rem", color: "#1a3c5e" },
  cardSub: { fontSize: "0.75rem", color: "#aaa" },

  empty: { padding: "32px 20px", textAlign: "center", color: "#aaa", fontSize: "0.9rem" },
  list: { display: "flex", flexDirection: "column" },
  row: {
    display: "flex", alignItems: "flex-start", justifyContent: "space-between",
    padding: "12px 18px", borderBottom: "1px solid rgba(0,0,0,0.04)",
    gap: 12, flexWrap: "wrap",
  },
  rowLeft: { display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 0 },
  badge: { color: "#fff", borderRadius: 5, padding: "2px 8px", fontSize: "0.72rem", fontWeight: 700, flexShrink: 0 },
  message: { fontSize: "0.88rem", color: "#333", overflow: "hidden", textOverflow: "ellipsis" },
  rowRight: { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 },
  time: { fontSize: "0.75rem", color: "#888", whiteSpace: "nowrap" },
  channels: { display: "flex", gap: 4, flexWrap: "wrap" },
  chTag: { borderRadius: 4, padding: "1px 6px", fontSize: "0.68rem", fontWeight: 700 },
};
