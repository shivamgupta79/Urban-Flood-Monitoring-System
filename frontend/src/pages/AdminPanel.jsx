import { useState, useCallback, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { navigate } from "../App";
import AlertSettings from "../components/AlertSettings";
import IoTDataPanel from "../components/IoTDataPanel";
import UserManagement from "../components/UserManagement";
import SensorManager from "../components/SensorManager";
import WardManager from "../components/WardManager";
import GeoFencing from "../components/GeoFencing";
import MapView from "../components/MapView";
import FloodPredictionPanel from "../components/FloodPredictionPanel";
import ModelManager from "../components/ModelManager";
import DivisionGeoManager from "../components/DivisionGeoManager";
import SituationReportPanel from "../components/SituationReportPanel";
import { getAlertDedupStats, setAlertDedupConfig } from "../services/api";

// ── Inline Alert Dedup Panel ───────────────────────────────────────────────────
function AlertDedupPanel() {
  const { admin } = useAuth();
  const [stats, setStats] = useState(null);
  const [cooldown, setCooldown] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    setLoading(true);
    getAlertDedupStats(admin?.token)
      .then(data => { setStats(data); setLoading(false); })
      .catch(() => setLoading(false));
  }, [admin]);

  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const mins = parseInt(cooldown, 10);
    if (!mins || mins < 1 || mins > 60) {
      setMsg({ ok: false, text: "Enter a value between 1 and 60." });
      return;
    }
    setSaving(true);
    try {
      await setAlertDedupConfig(admin?.token, mins);
      setMsg({ ok: true, text: `Cooldown updated to ${mins} min.` });
      setCooldown("");
      load();
    } catch (e) {
      setMsg({ ok: false, text: e.message || "Failed to update." });
    } finally {
      setSaving(false);
      setTimeout(() => setMsg(null), 4000);
    }
  };

  return (
    <div style={{ maxWidth: 520, display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" }}>🔕 Alert Deduplication</div>
      {loading ? (
        <div style={{ color: "#aaa" }}>Loading…</div>
      ) : stats ? (
        <div style={{ background: "#fff", borderRadius: 10, padding: 16, boxShadow: "0 1px 6px rgba(0,0,0,0.07)" }}>
          <div style={{ fontSize: "0.85rem", color: "#555", marginBottom: 8 }}>
            Current cooldown: <strong>{stats.cooldown_minutes ?? "—"} min</strong>
          </div>
          <div style={{ fontSize: "0.82rem", color: "#888" }}>
            Tracked sensors: {stats.tracked_sensors ?? 0}
          </div>
        </div>
      ) : (
        <div style={{ color: "#e74c3c", fontSize: "0.85rem" }}>Could not load stats.</div>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input
          type="number" min={1} max={60} placeholder="New cooldown (min)"
          value={cooldown} onChange={e => setCooldown(e.target.value)}
          style={{ padding: "7px 12px", borderRadius: 7, border: "1px solid #ddd", fontSize: "0.85rem", width: 180 }}
        />
        <button onClick={save} disabled={saving}
          style={{ padding: "7px 16px", borderRadius: 7, background: "#1a3c5e", color: "#fff", border: "none", fontWeight: 700, cursor: "pointer" }}>
          {saving ? "Saving…" : "Update"}
        </button>
        <button onClick={load}
          style={{ padding: "7px 12px", borderRadius: 7, background: "#f0f4f8", color: "#555", border: "1px solid #ddd", cursor: "pointer" }}>
          ↻
        </button>
      </div>
      {msg && (
        <div style={{ padding: "8px 14px", borderRadius: 7, fontSize: "0.82rem", fontWeight: 600,
          background: msg.ok ? "#e8f5e9" : "#fdecea", color: msg.ok ? "#1e8449" : "#c0392b" }}>
          {msg.text}
        </div>
      )}
    </div>
  );
}

const NAV = [
  { id: "map",        label: "Live Map",        icon: "🗺️",  perm: null },
  { id: "wards",      label: "Divisions",       icon: "🏘️", perm: "manage_wards" },
  { id: "sensors",    label: "Sensor Nodes",    icon: "📡", perm: "manage_sensors" },
  { id: "iot",        label: "IoT Data",        icon: "📊",  perm: "view_iot" },
  { id: "prediction", label: "ML Predictions",  icon: "🤖",  perm: "view_iot" },
  { id: "alerts",     label: "Alert Channels",  icon: "🔔", perm: "manage_alerts" },
  { id: "geofence",   label: "Geo-Fencing",     icon: "📍",  perm: "manage_wards" },
  { id: "users",      label: "User Management", icon: "👥", perm: "manage_users" },
  { id: "models",     label: "AI Models",       icon: "🧠", perm: "manage_sensors" },
  { id: "divgeo",     label: "Division Geo",    icon: "🗺️", perm: "manage_wards" },
  { id: "dedup",      label: "Alert Dedup",     icon: "🔕", perm: "manage_alerts" },
  { id: "sitreport",  label: "Situation Report",icon: "📋", perm: "manage_alerts" },
];

export default function AdminPanel() {
  const { admin, logout } = useAuth();
  const [active, setActive] = useState("map");
  const [collapsed, setCollapsed] = useState(false);

  if (!admin) { navigate("/admin-login"); return null; }

  const perms = admin.permissions || [];
  const visibleNav = NAV.filter(n => !n.perm || perms.includes(n.perm));
  const current = visibleNav.find(n => n.id === active) || visibleNav[0];

  const roleBg =
    admin.role === "superadmin" ? "#0d2b45"
    : admin.role === "admin"    ? "#2471a3"
    : "#1e8449";

  return (
    <div style={s.shell}>

      {/* ── LEFT SIDEBAR ── */}
      <aside style={{ ...s.sidebar, width: collapsed ? 58 : 220 }}>

        {/* Brand */}
        <div style={s.brand}>
          {!collapsed && <span style={s.brandText}>🌊 FloodAdmin</span>}
          <button style={s.collapseBtn}
            onClick={() => setCollapsed(c => !c)}
            title={collapsed ? "Expand" : "Collapse"}>
            {collapsed ? "▶" : "◀"}
          </button>
        </div>

        {/* Nav links */}
        <nav style={s.nav}>
          {visibleNav.map(item => {
            const on = active === item.id;
            return (
              <button key={item.id}
                onClick={() => setActive(item.id)}
                title={collapsed ? item.label : undefined}
                style={{
                  ...s.navBtn,
                  background: on ? "rgba(126,200,227,0.15)" : "transparent",
                  borderLeft: on ? "3px solid #7ec8e3" : "3px solid transparent",
                  color: on ? "#fff" : "#8fb8d4",
                  paddingLeft: collapsed ? 0 : 13,
                  justifyContent: collapsed ? "center" : "flex-start",
                }}>
                <span style={s.navIcon}>{item.icon}</span>
                {!collapsed && <span style={s.navLabel}>{item.label}</span>}
              </button>
            );
          })}
        </nav>

        {/* User + logout */}
        <div style={s.sideFooter}>
          {!collapsed && (
            <div style={s.userRow}>
              <span style={{ ...s.rolePill, background: roleBg }}>{admin.role}</span>
              <span style={s.uname}>{admin.username}</span>
            </div>
          )}
          <button style={{ ...s.logoutBtn, justifyContent: collapsed ? "center" : "flex-start" }}
            onClick={() => { logout(); navigate("/admin-login"); }}
            title="Logout">
            <span>🚪</span>
            {!collapsed && <span style={{ marginLeft: 8 }}>Logout</span>}
          </button>
        </div>
      </aside>

      {/* ── RIGHT: topbar + content ── */}
      <div style={s.main}>

        {/* Top navbar */}
        <header style={s.topbar}>
          <div style={s.topLeft}>
            <span style={s.pageIcon}>{current.icon}</span>
            <span style={s.pageTitle}>{current.label}</span>
          </div>
          <div style={s.topRight}>
            <span style={s.topUser}>
              <span style={{ ...s.rolePill, background: roleBg, fontSize: "0.65rem" }}>{admin.role}</span>
              <span style={{ fontSize: "0.82rem", color: "#555" }}>{admin.username}</span>
            </span>
            {(admin.role === "superadmin" || admin.role === "admin") && (
              <button style={s.regBtn} onClick={() => navigate("/admin/register")}>
                ➕ Register User
              </button>
            )}
            <button style={s.dashBtn} onClick={() => navigate("/")}>
              🏠 Dashboard
            </button>
          </div>
        </header>

        {/* Page content */}
        <div style={s.content}>
          {active === "map"        && <div style={s.mapWrap}><MapView /></div>}
          {active === "wards"      && <WardManager />}
          {active === "sensors"    && <SensorManager />}
          {active === "iot"        && <IoTDataPanel />}
          {active === "prediction" && <FloodPredictionPanel />}
          {active === "alerts"     && <AlertSettings />}
          {active === "geofence"   && <GeoFencing />}
          {active === "users"      && <UserManagement />}
          {active === "models"     && <ModelManager />}
          {active === "divgeo"     && <DivisionGeoManager />}
          {active === "dedup"      && <AlertDedupPanel />}
          {active === "sitreport"  && <SituationReportPanel />}
        </div>
      </div>
    </div>
  );
}

const s = {
  /* layout */
  shell: {
    display: "flex", height: "100vh", overflow: "hidden",
    fontFamily: "'Segoe UI', sans-serif", background: "#eef2f7",
  },

  /* sidebar */
  sidebar: {
    background: "linear-gradient(180deg,#0d2137 0%,#1a3c5e 100%)",
    display: "flex", flexDirection: "column", flexShrink: 0,
    transition: "width 0.2s ease", overflow: "hidden",
    boxShadow: "3px 0 16px rgba(0,0,0,0.22)",
  },
  brand: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "15px 10px 12px", borderBottom: "1px solid rgba(255,255,255,0.07)",
    minHeight: 54, gap: 6,
  },
  brandText: {
    color: "#7ec8e3", fontWeight: 800, fontSize: "0.9rem",
    whiteSpace: "nowrap", letterSpacing: "0.03em",
  },
  collapseBtn: {
    background: "rgba(255,255,255,0.07)", border: "none",
    color: "#7ec8e3", cursor: "pointer", fontSize: "0.7rem",
    padding: "4px 8px", borderRadius: 5, flexShrink: 0,
  },
  nav: {
    flex: 1, padding: "10px 6px",
    display: "flex", flexDirection: "column", gap: 2, overflowY: "auto",
  },
  navBtn: {
    display: "flex", alignItems: "center", gap: 10, width: "100%",
    border: "none", borderRadius: 7, padding: "10px 0",
    cursor: "pointer", fontSize: "0.84rem", fontWeight: 600,
    transition: "all 0.15s", textAlign: "left",
  },
  navIcon: { fontSize: "1.1rem", width: 30, textAlign: "center", flexShrink: 0 },
  navLabel: { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" },
  sideFooter: {
    padding: "10px 8px 16px", borderTop: "1px solid rgba(255,255,255,0.07)",
    display: "flex", flexDirection: "column", gap: 7,
  },
  userRow: {
    display: "flex", alignItems: "center", gap: 7,
    padding: "0 4px", overflow: "hidden",
  },
  rolePill: {
    padding: "2px 7px", borderRadius: 4, fontSize: "0.68rem",
    fontWeight: 800, color: "#fff", flexShrink: 0, textTransform: "uppercase",
  },
  uname: {
    color: "#8fb8d4", fontSize: "0.78rem",
    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
  },
  logoutBtn: {
    display: "flex", alignItems: "center", width: "100%",
    background: "rgba(231,76,60,0.15)", color: "#e87c6e",
    border: "1px solid rgba(231,76,60,0.25)", borderRadius: 7,
    padding: "8px 10px", cursor: "pointer", fontWeight: 700, fontSize: "0.82rem",
  },

  /* main */
  main: { flex: 1, display: "flex", flexDirection: "column", overflow: "hidden", minWidth: 0 },
  topbar: {
    display: "flex", justifyContent: "space-between", alignItems: "center",
    background: "#fff", padding: "0 20px", height: 56, flexShrink: 0,
    borderBottom: "1px solid #dde3ea", gap: 12, flexWrap: "wrap",
    boxShadow: "0 1px 6px rgba(0,0,0,0.06)",
  },
  topLeft: { display: "flex", alignItems: "center", gap: 10 },
  pageIcon: { fontSize: "1.25rem" },
  pageTitle: { fontWeight: 800, fontSize: "1rem", color: "#1a3c5e" },
  topRight: { display: "flex", alignItems: "center", gap: 10 },
  topUser: { display: "flex", alignItems: "center", gap: 6 },
  regBtn: {
    background: "#27ae60", color: "#fff", border: "none",
    borderRadius: 7, padding: "7px 14px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.82rem",
  },
  dashBtn: {
    background: "#1a3c5e", color: "#fff", border: "none",
    borderRadius: 7, padding: "7px 14px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.82rem",
  },
  content: { flex: 1, overflow: "auto", padding: 18 },
  mapWrap: { height: "calc(100vh - 56px - 36px)", minHeight: 400 },
};
