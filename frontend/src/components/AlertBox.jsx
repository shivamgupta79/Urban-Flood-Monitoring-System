import { useEffect, useState, useRef } from "react";
import { sendAlert } from "../services/api";

/**
 * AlertBox — shows the highest-risk ML prediction across all sensors.
 * Consumes /predict/all-sensors so it always agrees with FloodPredictionPanel.
 */
export default function AlertBox() {
  const [top, setTop]           = useState(null);   // highest-risk sensor prediction
  const [loading, setLoading]   = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const lastStatusRef = useRef(null);

  useEffect(() => {
    const run = async () => {
      try {
        const res = await fetch("/predict/all-sensors");
        if (!res.ok) throw new Error("no data");
        const data = await res.json();

        if (!Array.isArray(data) || data.length === 0) {
          setTop({ status: "NO_DATA" });
          setLoading(false);
          return;
        }

        // Already sorted highest-risk first by the backend
        const best = data[0];
        setTop(best);
        setLoading(false);

        // Fire alert notification when status changes to HIGH or CRITICAL
        if (
          (best.status === "HIGH" || best.status === "CRITICAL") &&
          lastStatusRef.current !== best.status
        ) {
          setDismissed(false);
          const emoji = best.status === "CRITICAL" ? "🚨" : "⚠️";
          const loc = best.division ? `${best.sensor_name} | ${best.division}` : best.sensor_name;
          sendAlert(
            `${emoji} Flood Risk ${best.status}! Probability: ${Math.round(best.flood_risk * 100)}% (${loc})`,
            best.status === "CRITICAL" ? "HIGH" : best.status
          ).catch(() => {});
        }
        lastStatusRef.current = best.status;
      } catch {
        setTop({ status: "NO_DATA" });
        setLoading(false);
      }
    };

    run();
    const t = setInterval(run, 10000);
    return () => clearInterval(t);
  }, []);

  if (loading) {
    return (
      <div style={s.loading}>
        <span style={{ color: "#bdc3c7" }}>●</span> Checking sensor predictions...
      </div>
    );
  }

  if (!top || top.status === "NO_DATA") {
    return (
      <div style={{ ...s.banner, background: "linear-gradient(135deg,#7f8c8d,#95a5a6)" }}>
        <div style={s.left}>
          <div style={s.iconCircle}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="2"/>
              <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/>
            </svg>
          </div>
          <div style={s.title}>No Sensor Data Available</div>
        </div>
      </div>
    );
  }

  if (dismissed && top.status !== "CRITICAL" && top.status !== "HIGH") return null;

  const pct = Math.round((top.flood_risk ?? 0) * 100);

  const cfg = {
    CRITICAL: { bg: "linear-gradient(135deg,#922b21,#c0392b)", bar: "#e74c3c", icon: "🚨", title: `CRITICAL FLOOD RISK — ${top.sensor_name}` },
    HIGH:     { bg: "linear-gradient(135deg,#d35400,#e67e22)", bar: "#e67e22", icon: "⚠️", title: `Flood Risk HIGH — ${top.sensor_name}` },
    MEDIUM:   { bg: "linear-gradient(135deg,#b7950b,#d4ac0d)", bar: "#f1c40f", icon: "🔶", title: `Flood Risk MODERATE — ${top.sensor_name}` },
    LOW:      { bg: "linear-gradient(135deg,#1e8449,#27ae60)", bar: "#27ae60", icon: "✅", title: "Flood Risk LOW — All Clear" },
  }[top.status] || { bg: "linear-gradient(135deg,#7f8c8d,#95a5a6)", bar: "#aaa", icon: "📡", title: "Status Unknown" };

  const isAlert = top.status === "CRITICAL" || top.status === "HIGH";

  return (
    <div style={{
      ...s.banner,
      background: cfg.bg,
      animation: isAlert ? "alertPulse 1.5s infinite" : "none",
    }}>
      <style>{`
        @keyframes alertPulse {
          0%   { box-shadow: 0 0 0 0 rgba(192,57,43,0.45); }
          70%  { box-shadow: 0 0 0 14px rgba(192,57,43,0); }
          100% { box-shadow: 0 0 0 0 rgba(192,57,43,0); }
        }
      `}</style>

      <div style={s.left}>
        <div style={s.iconCircle}>
          <span style={s.bigIcon}>{cfg.icon}</span>
        </div>
        <div>
          <div style={s.title}>{cfg.title}</div>
          <div style={s.sub}>
            ML flood probability: <strong>{pct}%</strong>
            {top.division && <> &nbsp;·&nbsp; 📍 {top.division}</>}
            {top.water_level != null && <> &nbsp;·&nbsp; 💧 {top.water_level} cm</>}
            &nbsp;·&nbsp; {top.label}
          </div>
          <div style={s.barBg}>
            <div style={{ ...s.barFill, width: `${pct}%` }} />
          </div>
        </div>
      </div>

      <button style={s.dismiss} onClick={() => setDismissed(true)} title="Dismiss">✕</button>
    </div>
  );
}

const s = {
  banner: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "12px 18px", borderRadius: 10, color: "#fff",
    gap: 14, boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
  },
  left:       { display: "flex", alignItems: "center", gap: 16, flex: 1 },
  iconCircle: { width: 52, height: 52, borderRadius: "50%", background: "rgba(255,255,255,0.2)", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 },
  bigIcon:    { fontSize: "1.7rem", lineHeight: 1 },
  title:      { fontWeight: 800, fontSize: "1rem", letterSpacing: "0.01em" },
  sub:        { fontSize: "0.8rem", marginTop: 4, opacity: 0.9 },
  barBg:      { marginTop: 7, height: 5, background: "rgba(255,255,255,0.25)", borderRadius: 3, width: 220, overflow: "hidden" },
  barFill:    { height: "100%", borderRadius: 3, background: "rgba(255,255,255,0.8)", transition: "width 0.8s ease" },
  dismiss:    { background: "rgba(255,255,255,0.2)", border: "1px solid rgba(255,255,255,0.35)", color: "#fff", borderRadius: "50%", width: 30, height: 30, cursor: "pointer", fontSize: "0.85rem", fontWeight: 700, flexShrink: 0 },
  loading:    { padding: "14px 22px", background: "#fff", borderRadius: 12, marginBottom: 20, color: "#7f8c8d", fontSize: "0.9rem", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", display: "flex", alignItems: "center", gap: 8 },
};
