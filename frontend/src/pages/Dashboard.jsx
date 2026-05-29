import { useState, useEffect, useRef } from "react";
import MapView from "../components/MapView";
import AlertBox from "../components/AlertBox";
import WardCard from "../components/WardCard";
import DivisionNodePanel from "../components/DivisionNodePanel";
import FloodPredictionPanel from "../components/FloodPredictionPanel";
import { navigate } from "../App";
import { getWardsLive, getSensors, getEvacuationRoutes } from "../services/api";

// SVG icon components — crisp at any size, no emoji rendering issues
const Icons = {
  divisions: (color) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/>
      <line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>
    </svg>
  ),
  highRisk: (color) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
      <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
    </svg>
  ),
  safe: (color) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
      <polyline points="9 12 11 14 15 10"/>
    </svg>
  ),
  score: (color) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/>
      <line x1="6" y1="20" x2="6" y2="14"/>
    </svg>
  ),
  sensor: (color) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="2"/>
      <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49m11.31-2.82a10 10 0 0 1 0 14.14m-14.14 0a10 10 0 0 1 0-14.14"/>
    </svg>
  ),
};

function StatCard({ iconKey, label, value, color, sub, flash }) {
  return (
    <div style={{
      ...sc.card,
      borderTop: `4px solid ${color}`,
      transition: "box-shadow 0.3s, transform 0.2s",
      boxShadow: flash ? `0 0 0 3px ${color}44, 0 4px 16px rgba(0,0,0,0.10)` : "0 2px 10px rgba(0,0,0,0.07)",
    }}
      onMouseEnter={e => e.currentTarget.style.transform = "translateY(-2px)"}
      onMouseLeave={e => e.currentTarget.style.transform = "translateY(0)"}
    >
      <div style={sc.iconWrap}>
        <div style={{ ...sc.iconBg, background: `${color}18` }}>
          {Icons[iconKey]?.(color)}
        </div>
      </div>
      <div style={sc.val}>{value}</div>
      <div style={sc.label}>{label}</div>
      {sub && <div style={sc.sub}>{sub}</div>}
    </div>
  );
}

const sc = {
  card:     { background: "#fff", borderRadius: 12, padding: "14px 16px", flex: "1 1 0", minWidth: 0, borderTop: "none" },
  iconWrap: { marginBottom: 10 },
  iconBg:   { width: 40, height: 40, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center" },
  val:      { fontSize: "1.75rem", fontWeight: 800, color: "#1a3c5e", lineHeight: 1.1 },
  label:    { fontSize: "0.67rem", color: "#8a9ab0", marginTop: 4, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.07em" },
  sub:      { fontSize: "0.63rem", color: "#b0bec5", marginTop: 2 },
};

// ── Compact WardCard for sidebar ─────────────────────────────────
function WardRow({ ward, score, rain, onClick }) {
  const color = score >= 70 ? "#27ae60" : score >= 50 ? "#e8a020" : score >= 35 ? "#e67e22" : "#e74c3c";
  const label = score >= 70 ? "SAFE" : score >= 50 ? "MOD" : score >= 35 ? "HIGH" : "DANGER";
  const pct   = Math.min(100, Math.max(0, score));
  return (
    <div onClick={() => onClick?.(ward)} style={{
      display: "flex", alignItems: "center", gap: 10, padding: "8px 10px",
      borderRadius: 8, background: "#f8fafc", cursor: "pointer",
      borderLeft: `3px solid ${color}`, transition: "background 0.15s",
    }}
      onMouseEnter={e => e.currentTarget.style.background = "#eef2f7"}
      onMouseLeave={e => e.currentTarget.style.background = "#f8fafc"}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700, fontSize: "0.82rem", color: "#1a3c5e", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{ward}</div>
        <div style={{ height: 4, background: "#e0e6ed", borderRadius: 2, marginTop: 4, overflow: "hidden" }}>
          <div style={{ height: "100%", width: `${pct}%`, background: color, borderRadius: 2, transition: "width 0.5s" }} />
        </div>
      </div>
      <div style={{ textAlign: "right", flexShrink: 0 }}>
        <div style={{ fontWeight: 800, fontSize: "0.95rem", color, lineHeight: 1 }}>{score}</div>
        <div style={{ fontSize: "0.58rem", fontWeight: 700, color, letterSpacing: "0.04em", marginTop: 1 }}>{label}</div>
      </div>
      {rain === true  && <span style={{ fontSize: "0.75rem" }}>🌧</span>}
      {rain === false && <span style={{ fontSize: "0.75rem" }}>☀️</span>}
    </div>
  );
}

function LiveClock() {
  const [time, setTime] = useState(new Date());
  useEffect(() => {
    const t = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  return (
    <span style={{ fontSize: "0.82rem", color: "rgba(255,255,255,0.75)", fontVariantNumeric: "tabular-nums" }}>
      {time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
      &nbsp;&nbsp;
      {time.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" })}
    </span>
  );
}

// Mini live sensor ticker shown in dashboard
function LiveSensorTicker({ readings }) {
  if (!readings.length) return null;
  const latest = readings[0];
  const wl = latest.water_level;
  const isHigh = wl >= 35;
  const isMed  = wl >= 25;
  const isWatch = wl >= 15;
  const color  = isHigh ? "#e74c3c" : isMed ? "#e67e22" : isWatch ? "#f1c40f" : "#27ae60";
  const label  = isHigh ? "DANGER" : isMed ? "ELEVATED" : isWatch ? "WATCH" : "NORMAL";

  return (
    <div style={{ ...ticker.wrap, borderLeft: `4px solid ${color}` }}>
      <div style={ticker.left}>
        <span style={{ ...ticker.pill, background: color }}>{label}</span>
        <span style={ticker.sensorId}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#1a3c5e" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:4,verticalAlign:"middle"}}>
            <circle cx="12" cy="12" r="2"/>
            <path d="M16.24 7.76a6 6 0 0 1 0 8.49m-8.48-.01a6 6 0 0 1 0-8.49"/>
          </svg>
          {latest.sensor_id ?? "sensor"}
        </span>
        <span style={ticker.wl}>{wl != null ? `${wl} cm` : "—"}</span>
        {latest.rain === true  && <span style={{ ...ticker.rain, background: "#d6eaf8", color: "#1a5276", borderRadius: 4, padding: "2px 7px", fontSize: "0.72rem", fontWeight: 700 }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:3,verticalAlign:"middle"}}><line x1="8" y1="19" x2="8" y2="21"/><line x1="8" y1="13" x2="8" y2="15"/><line x1="16" y1="19" x2="16" y2="21"/><line x1="16" y1="13" x2="16" y2="15"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="12" y1="15" x2="12" y2="17"/><path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25"/></svg>
          Raining
        </span>}
        {latest.rain === false && <span style={{ ...ticker.rain, background: "#eafaf1", color: "#1e8449", borderRadius: 4, padding: "2px 7px", fontSize: "0.72rem", fontWeight: 700 }}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:3,verticalAlign:"middle"}}><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
          Dry
        </span>}
      </div>
      <span style={ticker.time}>
        {latest.timestamp ? new Date(latest.timestamp).toLocaleTimeString() : ""}
      </span>
    </div>
  );
}

const ticker = {
  wrap:     { display: "flex", alignItems: "center", justifyContent: "space-between", background: "#fff", borderRadius: 8, padding: "7px 12px", boxShadow: "0 1px 6px rgba(0,0,0,0.06)", gap: 8, flexWrap: "wrap" },
  left:     { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  pill:     { color: "#fff", fontSize: "0.62rem", fontWeight: 800, padding: "2px 7px", borderRadius: 4, letterSpacing: "0.04em" },
  sensorId: { fontSize: "0.76rem", fontWeight: 700, color: "#1a3c5e" },
  wl:       { fontSize: "0.82rem", fontWeight: 800, color: "#1a3c5e" },
  rain:     { fontSize: "0.72rem", color: "#555" },
  time:     { fontSize: "0.65rem", color: "#aaa", fontFamily: "monospace", flexShrink: 0 },
};

export default function Dashboard() {
  const [wards, setWards]               = useState([]);
  const [wardsError, setWardsError]     = useState(false);
  const [wardsLoading, setWardsLoading] = useState(true);
  const [sensors, setSensors]           = useState([]);
  const [selectedDivision, setSelectedDivision] = useState(null);
  const [liveReadings, setLiveReadings] = useState([]);
  // "connecting" | "live" | "reconnecting"
  const [sseState, setSseState] = useState("connecting");
  const [flashSensor, setFlashSensor]   = useState(false);
  const [showEvacuation, setShowEvacuation] = useState(false);
  const [evacuationRoutes, setEvacuationRoutes] = useState(null);
  const [activeRouteCount, setActiveRouteCount] = useState(0);
  const esRef = useRef(null);

  // Load wards + sensors on mount in parallel, refresh sensors every 8s
  useEffect(() => {
    // Fetch both in parallel for faster initial load
    Promise.all([getWardsLive(), getSensors()])
      .then(([wardsData, sensorsData]) => {
        const features = wardsData?.features || [];
        setWards(features.map(f => ({
          ward:  f.properties.division,
          score: f.properties.auto_score ?? f.properties.score ?? 50,
          rain:  f.properties.rain_detected ?? null,
        })));
        setSensors(sensorsData);
        setWardsLoading(false);
      })
      .catch(() => {
        setWardsError(true);
        setWardsLoading(false);
      });

    const t = setInterval(() => getSensors().then(setSensors).catch(() => {}), 8000);

    // Load evacuation routes and refresh every 30 s
    const loadRoutes = () =>
      getEvacuationRoutes()
        .then(data => {
          setEvacuationRoutes(data);
          const active = (data?.features || []).filter(f => f.properties.active).length;
          setActiveRouteCount(active);
          if (active > 0) setShowEvacuation(true);
        })
        .catch(() => {});
    loadRoutes();
    const routeTimer = setInterval(loadRoutes, 30000);

    return () => { clearInterval(t); clearInterval(routeTimer); };
  }, []);

  // SSE for real-time IoT readings
  useEffect(() => {
    // Load last readings via REST first — if this succeeds, backend is reachable
    fetch("/iot/data")
      .then(r => r.ok ? r.json() : null)
      .then(rows => {
        if (rows && Array.isArray(rows)) {
          setLiveReadings(rows.slice(0, 5));
          // Backend is reachable → show Live immediately
          setSseState("live");
        }
      })
      .catch(() => {});

    const es = new EventSource("/iot/stream");
    esRef.current = es;

    es.addEventListener("init", e => {
      try {
        const rows = JSON.parse(e.data);
        if (Array.isArray(rows)) setLiveReadings(rows.slice(0, 5));
      } catch {}
      setSseState("live");
    });

    es.addEventListener("reading", e => {
      try {
        const row = JSON.parse(e.data);
        setLiveReadings(prev => [row, ...prev].slice(0, 5));
        setSseState("live");
        setFlashSensor(true);
        setTimeout(() => setFlashSensor(false), 1200);
        getSensors().then(setSensors).catch(() => {});
      } catch {}
    });

    es.addEventListener("sensor_update", e => {
      try {
        const { sensor_id, reading } = JSON.parse(e.data);
        setSseState("live");
        setSensors(prev => prev.map(s =>
          s.id === sensor_id ? { ...s, active: true, latest_reading: reading } : s
        ));
      } catch {}
      getSensors().then(setSensors).catch(() => {});
      getWardsLive()
        .then(data => {
          const features = data?.features || [];
          setWards(features.map(f => ({
            ward:  f.properties.division,
            score: f.properties.auto_score ?? f.properties.score ?? 50,
            rain:  f.properties.rain_detected ?? null,
          })));
        })
        .catch(() => {});
    });

    es.addEventListener("sensor_online", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setSensors(prev => prev.map(s =>
          s.id === sensor_id ? { ...s, active: true } : s
        ));
      } catch {}
    });

    es.addEventListener("sensor_offline", e => {
      try {
        const { sensor_id } = JSON.parse(e.data);
        setSensors(prev => prev.map(s =>
          s.id === sensor_id ? { ...s, active: false } : s
        ));
      } catch {}
    });

    es.onopen = () => setSseState("live");

    // onerror fires on every reconnect attempt — only downgrade if never connected
    es.onerror = () => setSseState(prev => prev === "live" ? "live" : "reconnecting");

    return () => { es.close(); esRef.current = null; };
  }, []);

  const highRisk     = wards.filter(w => w.score < 50).length;
  const avgScore     = wards.length ? Math.round(wards.reduce((s, w) => s + w.score, 0) / wards.length) : "—";
  const activeSensors = sensors.filter(s => s.active).length;
  const totalSensors  = sensors.length;

  return (
    <div style={styles.page}>
      {/* ══ NAVBAR ══ */}
      <nav style={styles.nav}>
        <div style={styles.navLeft}>
          <div style={styles.navLogoWrap}>
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#7ec8e3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12c1.5-3 3-4.5 4.5-4.5S9 9 10.5 9 13.5 7.5 15 7.5 18 9 19.5 9 21 7.5 22 7.5"/>
              <path d="M2 17c1.5-3 3-4.5 4.5-4.5S9 14 10.5 14 13.5 12.5 15 12.5 18 14 19.5 14 21 12.5 22 12.5"/>
            </svg>
          </div>
          <div>
            <div style={styles.navTitle}>Urban Flood Monitoring System</div>
            <div style={styles.navSub}>Prayagraj, Uttar Pradesh</div>
          </div>
        </div>
        <div style={styles.navCenter}>
          <div style={styles.sseChip}>
            <span style={{
              width: 7, height: 7, borderRadius: "50%", flexShrink: 0,
              background: sseState === "live" ? "#2ecc71" : sseState === "reconnecting" ? "#e67e22" : "#aaa",
              boxShadow: sseState === "live" ? "0 0 6px #2ecc71" : "none",
            }} />
            {sseState === "live" ? "Live Feed" : sseState === "reconnecting" ? "Reconnecting…" : "Connecting…"}
          </div>
        </div>
        <div style={styles.navRight}>
          <LiveClock />
          <button style={styles.navBtn} onClick={() => navigate("/alerts")}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:5,verticalAlign:"middle"}}>
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            Alerts
          </button>
          <button style={styles.adminBtn} onClick={() => navigate("/admin-login")}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:5,verticalAlign:"middle"}}>
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
            </svg>
            Admin
          </button>
        </div>
      </nav>

      {/* ══ BODY ══ */}
      <div style={styles.body}>

        {/* Stat cards */}
        <div style={styles.statsRow}>
          <StatCard iconKey="divisions" label="Total Divisions" value={wardsLoading ? "…" : (wards.length || 0)} color="#2471a3" sub="Monitored zones" />
          <StatCard iconKey="highRisk"  label="High Risk"       value={wardsLoading ? "…" : highRisk}            color="#e74c3c" sub="Score below 50" />
          <StatCard iconKey="safe"      label="Safe Zones"      value={wardsLoading ? "…" : (wards.length - highRisk)} color="#27ae60" sub="Score 50 or above" />
          <StatCard iconKey="score"     label="Avg Safety"      value={wardsLoading ? "…" : avgScore}            color="#e8a020" sub="Higher = safer" />
          <StatCard iconKey="sensor"    label="Sensor Nodes"    value={wardsLoading ? "…" : totalSensors}        color="#8e44ad" sub={`${activeSensors} active`} flash={flashSensor} />
        </div>

        {/* Alert + ticker */}
        <div style={styles.alertRow}>
          <div style={{flex:1,minWidth:0}}><AlertBox /></div>
          {liveReadings.length > 0 && (
            <div style={styles.tickerBox}>
              <div style={styles.tickerLabel}>Latest Reading</div>
              <LiveSensorTicker readings={liveReadings} />
            </div>
          )}
        </div>

        {/* Evacuation banner */}
        {activeRouteCount > 0 && (
          <div style={styles.evacBanner}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{flexShrink:0}}>
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
              <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
            </svg>
            <div style={{flex:1}}>
              <strong>FLOOD EVACUATION ALERT</strong> — {activeRouteCount} route{activeRouteCount > 1 ? "s" : ""} active. Follow marked paths to assembly points.
            </div>
            <button onClick={() => setShowEvacuation(true)} style={styles.evacBtn}>View on Map →</button>
          </div>
        )}

        {/* Map + Sidebar */}
        <div style={styles.mainGrid}>

          {/* MAP */}
          <div style={styles.mapPanel}>
            <div style={styles.panelHeader}>
              <div style={styles.panelTitle}>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#2471a3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:7}}>
                  <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/>
                  <line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>
                </svg>
                Live Division Risk Map
              </div>
              <div style={{display:"flex",alignItems:"center",gap:10}}>
                <div style={styles.legend}>
                  {[["#e74c3c","Danger"],["#e67e22","High"],["#f1c40f","Mod"],["#27ae60","Safe"]].map(([c,l]) => (
                    <span key={l} style={{display:"flex",alignItems:"center",gap:3,fontSize:"0.68rem",color:"#666"}}>
                      <span style={{width:8,height:8,borderRadius:"50%",background:c,display:"inline-block"}}/>
                      {l}
                    </span>
                  ))}
                </div>
                <button onClick={() => setShowEvacuation(v => !v)} style={{
                  display:"flex",alignItems:"center",gap:5,padding:"4px 11px",
                  borderRadius:6,cursor:"pointer",fontSize:"0.72rem",fontWeight:700,border:"none",
                  background: showEvacuation ? (activeRouteCount > 0 ? "#e74c3c" : "#2471a3") : "#eef2f7",
                  color: showEvacuation ? "#fff" : "#1a3c5e",
                }}>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                    <line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>
                  </svg>
                  Evacuation
                  {activeRouteCount > 0 && (
                    <span style={{background:showEvacuation?"rgba(255,255,255,0.3)":"#e74c3c",color:"#fff",borderRadius:10,padding:"0 5px",fontSize:"0.6rem",fontWeight:800}}>
                      {activeRouteCount}
                    </span>
                  )}
                </button>
              </div>
            </div>
            <div style={styles.mapWrap}>
              <MapView onDivisionClick={setSelectedDivision} evacuationRoutes={evacuationRoutes} showEvacuation={showEvacuation} />
            </div>
          </div>

          {/* SIDEBAR */}
          <div style={styles.sidebar}>
            <div style={styles.sidePanel}>
              <div style={styles.panelHeader}>
                <div style={styles.panelTitle}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2471a3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:7}}>
                    <rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/>
                    <rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>
                  </svg>
                  Divisions
                </div>
                <span style={{fontSize:"0.68rem",color:"#aaa",fontWeight:600}}>{wards.length} zones</span>
              </div>
              <div style={styles.wardList}>
                {wardsLoading && <div style={styles.empty}>Loading…</div>}
                {!wardsLoading && wards.length === 0 && <div style={styles.empty}>No divisions configured.</div>}
                {wards.map(w => <WardRow key={w.ward} ward={w.ward} score={w.score} rain={w.rain} onClick={setSelectedDivision} />)}
              </div>
            </div>

            <div style={{...styles.sidePanel, flex:"0 0 auto"}}>
              <div style={styles.panelHeader}>
                <div style={styles.panelTitle}>
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#2471a3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{marginRight:7}}>
                    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                  </svg>
                  ML Risk Predictions
                </div>
              </div>
              <div style={{padding:"8px 10px 10px",overflowY:"auto",maxHeight:210}}>
                <FloodPredictionPanel compact />
              </div>
            </div>
          </div>
        </div>
      </div>

      {selectedDivision && (
        <DivisionNodePanel division={selectedDivision} onClose={() => setSelectedDivision(null)} />
      )}
    </div>
  );
}

const styles = {
  page:        { height:"100vh", display:"flex", flexDirection:"column", overflow:"hidden", background:"#f0f4f8" },
  nav:         { background:"linear-gradient(135deg,#0f2744 0%,#1a3c5e 55%,#2471a3 100%)", color:"#fff", padding:"0 20px", display:"flex", alignItems:"center", justifyContent:"space-between", height:58, boxShadow:"0 3px 16px rgba(0,0,0,0.22)", flexShrink:0, gap:12 },
  navLeft:     { display:"flex", alignItems:"center", gap:12, flex:1 },
  navLogoWrap: { width:40, height:40, borderRadius:10, background:"rgba(126,200,227,0.15)", border:"1px solid rgba(126,200,227,0.28)", display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 },
  navTitle:    { fontWeight:800, fontSize:"1rem" },
  navSub:      { fontSize:"0.62rem", color:"rgba(255,255,255,0.52)", marginTop:1 },
  navCenter:   { display:"flex", alignItems:"center", justifyContent:"center" },
  sseChip:     { display:"flex", alignItems:"center", gap:6, background:"rgba(255,255,255,0.1)", border:"1px solid rgba(255,255,255,0.16)", borderRadius:20, padding:"4px 13px", fontSize:"0.72rem", color:"rgba(255,255,255,0.82)", fontWeight:600 },
  navRight:    { display:"flex", alignItems:"center", gap:10, flex:1, justifyContent:"flex-end" },
  navBtn:      { background:"rgba(255,255,255,0.1)", color:"#fff", border:"1px solid rgba(255,255,255,0.2)", borderRadius:7, padding:"5px 13px", cursor:"pointer", fontWeight:700, fontSize:"0.75rem", display:"flex", alignItems:"center", gap:4 },
  adminBtn:    { background:"rgba(126,200,227,0.15)", color:"#7ec8e3", border:"1px solid rgba(126,200,227,0.32)", borderRadius:7, padding:"5px 13px", cursor:"pointer", fontWeight:700, fontSize:"0.75rem", display:"flex", alignItems:"center", gap:4 },
  body:        { flex:1, display:"flex", flexDirection:"column", padding:"12px 16px", gap:10, overflow:"hidden", minHeight:0 },
  statsRow:    { display:"grid", gridTemplateColumns:"repeat(5,1fr)", gap:10, flexShrink:0 },
  alertRow:    { display:"flex", gap:10, flexShrink:0, alignItems:"stretch" },
  tickerBox:   { background:"#fff", borderRadius:10, padding:"8px 12px", boxShadow:"0 2px 8px rgba(0,0,0,0.06)", minWidth:260, flexShrink:0 },
  tickerLabel: { fontSize:"0.6rem", fontWeight:700, color:"#bbb", textTransform:"uppercase", letterSpacing:"0.06em", marginBottom:4 },
  evacBanner:  { background:"linear-gradient(135deg,#922b21,#e74c3c)", color:"#fff", borderRadius:10, padding:"10px 16px", display:"flex", alignItems:"center", gap:10, flexShrink:0, fontSize:"0.82rem", boxShadow:"0 4px 16px rgba(231,76,60,0.28)" },
  evacBtn:     { background:"rgba(255,255,255,0.2)", color:"#fff", border:"1px solid rgba(255,255,255,0.38)", borderRadius:6, padding:"4px 12px", cursor:"pointer", fontWeight:700, fontSize:"0.74rem", flexShrink:0, whiteSpace:"nowrap" },
  mainGrid:    { flex:1, display:"grid", gridTemplateColumns:"1fr 275px", gap:10, minHeight:0 },
  mapPanel:    { display:"flex", flexDirection:"column", background:"#fff", borderRadius:12, boxShadow:"0 2px 12px rgba(0,0,0,0.08)", overflow:"hidden", minHeight:0 },
  mapWrap:     { flex:1, minHeight:0 },
  sidebar:     { display:"flex", flexDirection:"column", gap:10, minHeight:0 },
  sidePanel:   { background:"#fff", borderRadius:12, boxShadow:"0 2px 12px rgba(0,0,0,0.08)", display:"flex", flexDirection:"column", flex:1, minHeight:0, overflow:"hidden" },
  wardList:    { flex:1, overflowY:"auto", padding:"6px 8px 8px", display:"flex", flexDirection:"column", gap:4 },
  empty:       { padding:16, color:"#ccc", fontSize:"0.8rem", textAlign:"center" },
  panelHeader: { display:"flex", alignItems:"center", justifyContent:"space-between", padding:"10px 14px", borderBottom:"1px solid #f0f3f7", flexShrink:0 },
  panelTitle:  { display:"flex", alignItems:"center", fontWeight:700, fontSize:"0.85rem", color:"#1a3c5e" },
  legend:      { display:"flex", alignItems:"center", gap:8 },
};
