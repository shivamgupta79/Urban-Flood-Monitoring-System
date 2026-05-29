import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { navigate } from "../App";

const ROLE_DEFAULT_PERMISSIONS = {
  superadmin: ["view_map", "view_iot", "manage_alerts", "manage_users", "manage_sensors", "manage_wards"],
  admin: ["view_map", "view_iot", "manage_alerts", "manage_sensors", "manage_wards"],
  engineer: ["view_map"],
};

const ALL_PERMISSIONS = ["view_map", "view_iot", "manage_alerts", "manage_users", "manage_sensors", "manage_wards"];

const PERM_LABELS = {
  view_map: "View Map",
  view_iot: "View IoT Data",
  manage_alerts: "Manage Alerts",
  manage_users: "Manage Users",
  manage_sensors: "Manage Sensors",
  manage_wards: "Manage Divisions",
};

function buildRoles(role) {
  if (role === "superadmin") return ["superadmin", "admin", "engineer"];
  if (role === "admin") return ["engineer"];
  return [];
}

export default function LoginPage() {
  const { login } = useAuth();
  const [tab, setTab] = useState("login");

  // --- Login state ---
  const [loginForm, setLoginForm] = useState({ username: "", password: "" });
  const [loginError, setLoginError] = useState("");
  const [loginLoading, setLoginLoading] = useState(false);

  // --- Register state ---
  // Step 1: admin credentials to get token
  const [adminCreds, setAdminCreds] = useState({ username: "", password: "" });
  const [adminToken, setAdminToken] = useState(null);
  const [adminInfo, setAdminInfo] = useState(null);
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  // Step 2: new user form
  const [regForm, setRegForm] = useState({ username: "", password: "", confirmPassword: "", role: "engineer", permissions: ["view_map"] });
  const [regError, setRegError] = useState("");
  const [regSuccess, setRegSuccess] = useState("");
  const [regLoading, setRegLoading] = useState(false);

  // ── Login handler ──
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError("");
    setLoginLoading(true);
    try {
      const res = await fetch("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: loginForm.username.trim(), password: loginForm.password }),
      });
      const data = await res.json();
      if (res.ok) {
        login(data.token, data.username, data.role, data.permissions);
        navigate("/admin");
      } else {
        setLoginError(`Wrong credentials for "${loginForm.username.trim()}". Check username and password.`);
      }
    } catch {
      setLoginError("Cannot reach server — make sure the backend is running on port 5000.");
    }
    setLoginLoading(false);
  };

  // ── Register: Step 1 — verify admin credentials ──
  const handleAdminAuth = async (e) => {
    e.preventDefault();
    setAuthError("");
    setAuthLoading(true);
    try {
      const res = await fetch("/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminCreds.username.trim(), password: adminCreds.password }),
      });
      const data = await res.json();
      if (res.ok) {
        if (data.role === "engineer") {
          setAuthError("Engineers cannot register new users. Need admin or superadmin.");
        } else {
          setAdminToken(data.token);
          setAdminInfo({ username: data.username, role: data.role, permissions: data.permissions || [] });
          const defaultPerms = ROLE_DEFAULT_PERMISSIONS["engineer"].filter(p => (data.permissions || []).includes(p));
          setRegForm(f => ({ ...f, permissions: defaultPerms }));
        }
      } else {
        setAuthError(`Wrong credentials for "${adminCreds.username.trim()}". Check username and password.`);
      }
    } catch {
      setAuthError("Cannot reach server — make sure the backend is running on port 5000.");
    }
    setAuthLoading(false);
  };

  // ── Register: Step 2 — create new user ──
  const handleRegister = async (e) => {
    e.preventDefault();
    if (regForm.username.trim().length < 3) { setRegError("Username must be at least 3 characters"); return; }
    if (regForm.password.length < 6) { setRegError("Password must be at least 6 characters"); return; }
    if (regForm.password !== regForm.confirmPassword) { setRegError("Passwords do not match"); return; }
    setRegLoading(true);
    setRegError("");
    try {
      const res = await fetch("/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          username: regForm.username.trim(),
          password: regForm.password,
          role: regForm.role,
          permissions: regForm.permissions,
        }),
      });
      const data = await res.json();
      if (res.status === 201) {
        setRegSuccess(`User "${data.username}" created! You can now log in.`);
        setRegForm({ username: "", password: "", confirmPassword: "", role: "engineer", permissions: ["view_map"] });
      } else if (res.status === 401) {
        setAdminToken(null);
        setAdminInfo(null);
        setAuthError("Session expired. Please re-enter admin credentials.");
      } else {
        setRegError(data.error || "Registration failed");
      }
    } catch {
      setRegError("Cannot reach server.");
    } finally {
      setRegLoading(false);
    }
  };

  const onRoleChange = (newRole) => {
    const defaultPerms = ROLE_DEFAULT_PERMISSIONS[newRole] || [];
    const allowed = adminInfo?.permissions || [];
    setRegForm(f => ({ ...f, role: newRole, permissions: defaultPerms.filter(p => allowed.includes(p)) }));
  };

  const togglePerm = (perm) => {
    setRegForm(f => ({
      ...f,
      permissions: f.permissions.includes(perm)
        ? f.permissions.filter(p => p !== perm)
        : [...f.permissions, perm],
    }));
  };

  const availableRoles = adminInfo ? buildRoles(adminInfo.role) : [];
  const grantablePerms = adminInfo ? ALL_PERMISSIONS.filter(p => adminInfo.permissions.includes(p)) : [];

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>🌊</div>
        <h1 style={styles.title}>Flood Monitor</h1>

        {/* Tabs */}
        <div style={styles.tabs}>
          <button
            style={{ ...styles.tab, ...(tab === "login" ? styles.tabActive : {}) }}
            onClick={() => setTab("login")}
          >
            Login
          </button>
          <button
            style={{ ...styles.tab, ...(tab === "register" ? styles.tabActive : {}) }}
            onClick={() => setTab("register")}
          >
            Register User
          </button>
        </div>

        {/* ── LOGIN TAB ── */}
        {tab === "login" && (
          <>
            <p style={styles.subtitle}>Admin Login</p>
            <form onSubmit={handleLogin} style={styles.form}>
              <div style={styles.field}>
                <label style={styles.label}>Username</label>
                <input style={styles.input} type="text" value={loginForm.username}
                  onChange={e => setLoginForm(f => ({ ...f, username: e.target.value }))}
                  placeholder="Enter username" autoFocus required />
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Password</label>
                <input style={styles.input} type="password" value={loginForm.password}
                  onChange={e => setLoginForm(f => ({ ...f, password: e.target.value }))}
                  placeholder="••••••••" required />
              </div>
              {loginError && <p style={styles.error}>⚠️ {loginError}</p>}
              <p style={styles.credHint}>Default: <code>admin</code> / <code>admin123</code></p>
              <button style={styles.btn} type="submit" disabled={loginLoading}>
                {loginLoading ? "Logging in..." : "Login"}
              </button>
            </form>
          </>
        )}

        {/* ── REGISTER TAB ── */}
        {tab === "register" && (
          <>
            <p style={styles.subtitle}>Register New User</p>

            {/* Step 1: Admin auth */}
            {!adminToken ? (
              <>
                <div style={styles.stepBanner}>
                  Step 1 of 2 — Verify your admin credentials
                </div>
                <form onSubmit={handleAdminAuth} style={styles.form}>
                  <div style={styles.field}>
                    <label style={styles.label}>Your Admin Username</label>
                    <input style={styles.input} type="text" value={adminCreds.username}
                      onChange={e => setAdminCreds(f => ({ ...f, username: e.target.value }))}
                      placeholder="Enter your username" autoFocus required />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>Your Admin Password</label>
                    <input style={styles.input} type="password" value={adminCreds.password}
                      onChange={e => setAdminCreds(f => ({ ...f, password: e.target.value }))}
                      placeholder="••••••••" required />
                  </div>
                  {authError && <p style={styles.error}>⚠️ {authError}</p>}
                  <p style={styles.credHint}>Default superadmin: <code>admin</code> / <code>admin123</code></p>
                  <button style={styles.btn} type="submit" disabled={authLoading}>
                    {authLoading ? "Verifying..." : "Verify & Continue"}
                  </button>
                </form>
              </>
            ) : (
              /* Step 2: New user form */
              <>
                <div style={styles.stepBanner}>
                  Step 2 of 2 — Create new user &nbsp;
                  <span style={styles.adminBadge}>as {adminInfo.username} ({adminInfo.role})</span>
                </div>
                {regSuccess ? (
                  <div style={styles.successBox}>
                    <div style={styles.successIcon}>✅</div>
                    <p style={styles.successText}>{regSuccess}</p>
                    <button style={styles.btn} onClick={() => { setRegSuccess(""); setAdminToken(null); setAdminInfo(null); setTab("login"); }}>
                      Go to Login
                    </button>
                    <button style={{ ...styles.btn, background: "#27ae60", marginTop: 8 }}
                      onClick={() => { setRegSuccess(""); setRegForm({ username: "", password: "", confirmPassword: "", role: "engineer", permissions: ["view_map"] }); }}>
                      Register Another
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleRegister} style={styles.form}>
                    <div style={styles.field}>
                      <label style={styles.label}>New Username</label>
                      <input style={styles.input} type="text" value={regForm.username}
                        onChange={e => setRegForm(f => ({ ...f, username: e.target.value }))}
                        placeholder="min 3 characters" autoFocus required />
                    </div>
                    <div style={styles.field}>
                      <label style={styles.label}>Password</label>
                      <input style={styles.input} type="password" value={regForm.password}
                        onChange={e => setRegForm(f => ({ ...f, password: e.target.value }))}
                        placeholder="min 6 characters" required />
                    </div>
                    <div style={styles.field}>
                      <label style={styles.label}>Confirm Password</label>
                      <input style={styles.input} type="password" value={regForm.confirmPassword}
                        onChange={e => setRegForm(f => ({ ...f, confirmPassword: e.target.value }))}
                        placeholder="••••••••" required />
                    </div>
                    <div style={styles.field}>
                      <label style={styles.label}>Role</label>
                      <select style={styles.input} value={regForm.role} onChange={e => onRoleChange(e.target.value)}>
                        {availableRoles.map(r => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    {grantablePerms.length > 0 && (
                      <div style={styles.field}>
                        <label style={styles.label}>Permissions</label>
                        <div style={styles.permGrid}>
                          {grantablePerms.map(p => (
                            <label key={p} style={styles.permCheck}>
                              <input type="checkbox" checked={regForm.permissions.includes(p)}
                                onChange={() => togglePerm(p)} />
                              {PERM_LABELS[p] || p}
                            </label>
                          ))}
                        </div>
                      </div>
                    )}
                    {regError && <p style={styles.error}>⚠️ {regError}</p>}
                    <button style={styles.btn} type="submit" disabled={regLoading}>
                      {regLoading ? "Creating..." : "Create User"}
                    </button>
                    <button type="button" style={styles.backBtn}
                      onClick={() => { setAdminToken(null); setAdminInfo(null); setAuthError(""); }}>
                      ← Change admin credentials
                    </button>
                  </form>
                )}
              </>
            )}
          </>
        )}

        <p style={styles.hint}>
          <button style={styles.linkBtn} onClick={() => navigate("/")}>
            ← Back to public dashboard
          </button>
        </p>
      </div>
    </div>
  );
}

const styles = {
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f0f4f8", padding: "20px 0" },
  card: { background: "#fff", borderRadius: 16, padding: "32px 32px 24px", boxShadow: "0 4px 24px rgba(0,0,0,0.12)", width: "100%", maxWidth: 420, textAlign: "center" },
  logo: { fontSize: "2.6rem", marginBottom: 4 },
  title: { fontSize: "1.4rem", color: "#1a3c5e", marginBottom: 16 },
  tabs: { display: "flex", borderRadius: 8, overflow: "hidden", border: "1px solid #dde3ea", marginBottom: 20 },
  tab: { flex: 1, padding: "9px 0", background: "#f7f9fc", border: "none", cursor: "pointer", fontSize: "0.88rem", fontWeight: 600, color: "#666", transition: "all 0.2s" },
  tabActive: { background: "#1a3c5e", color: "#fff" },
  subtitle: { color: "#888", fontSize: "0.82rem", marginBottom: 18 },
  stepBanner: { background: "#e8f0fe", color: "#1a3c5e", borderRadius: 7, padding: "8px 12px", fontSize: "0.78rem", fontWeight: 600, marginBottom: 16, textAlign: "left" },
  adminBadge: { background: "#1a3c5e", color: "#fff", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem" },
  form: { textAlign: "left" },
  field: { marginBottom: 13 },
  label: { display: "block", fontSize: "0.8rem", fontWeight: "bold", color: "#444", marginBottom: 4 },
  input: { width: "100%", padding: "9px 11px", borderRadius: 7, border: "1px solid #ccc", fontSize: "0.9rem", outline: "none", boxSizing: "border-box" },
  permGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 },
  permCheck: { display: "flex", alignItems: "center", gap: 6, fontSize: "0.8rem", cursor: "pointer" },
  error: { color: "#c0392b", fontSize: "0.8rem", marginBottom: 8, textAlign: "center" },
  credHint: { color: "#888", fontSize: "0.74rem", marginBottom: 8, textAlign: "center" },
  btn: { width: "100%", padding: "10px", background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 8, fontSize: "0.92rem", fontWeight: "bold", cursor: "pointer", marginTop: 4, display: "block" },
  backBtn: { width: "100%", padding: "8px", background: "none", color: "#1a3c5e", border: "1px solid #1a3c5e", borderRadius: 8, fontSize: "0.82rem", cursor: "pointer", marginTop: 8 },
  successBox: { textAlign: "center", padding: "8px 0" },
  successIcon: { fontSize: "2.5rem", marginBottom: 8 },
  successText: { color: "#27ae60", fontWeight: 600, fontSize: "0.9rem", marginBottom: 16 },
  hint: { marginTop: 18, fontSize: "0.8rem" },
  linkBtn: { background: "none", border: "none", color: "#1a3c5e", fontWeight: "bold", cursor: "pointer", fontSize: "0.8rem", textDecoration: "underline" },
};
