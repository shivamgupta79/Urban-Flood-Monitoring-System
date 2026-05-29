import { useState, useEffect } from "react";
import { useAuth } from "../context/AuthContext";
import { navigate } from "../App";

const ROLE_DEFAULT_PERMISSIONS = {
  superadmin: ["view_map", "view_iot", "manage_alerts", "manage_users", "manage_sensors", "manage_wards"],
  admin: ["view_map", "view_iot", "manage_alerts", "manage_sensors", "manage_wards"],
  engineer: ["view_map"],
};

function buildAvailableRoles(callerRole) {
  if (callerRole === "superadmin") return ["superadmin", "admin", "engineer"];
  if (callerRole === "admin") return ["engineer"];
  return ["engineer"];
}

export default function RegisterPage() {
  const { admin } = useAuth();
  const [form, setForm] = useState({
    username: "",
    password: "",
    confirmPassword: "",
    role: "engineer",
    permissions: ["view_map"],
  });
  const [allPermissions, setAllPermissions] = useState([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!admin?.token) return;
    fetch("/auth/permissions", {
      headers: { Authorization: `Bearer ${admin.token}` },
    })
      .then(r => r.json())
      .then(data => setAllPermissions(data.all_permissions || []))
      .catch(() => setAllPermissions(["view_map", "view_iot", "manage_alerts", "manage_users"]));
  }, [admin?.token]);

  const onRoleChange = (newRole) => {
    const defaultPerms = ROLE_DEFAULT_PERMISSIONS[newRole] || [];
    const callerPerms = admin?.permissions || [];
    setForm(f => ({ ...f, role: newRole, permissions: defaultPerms.filter(p => callerPerms.includes(p)) }));
  };

  const onPermissionToggle = (perm) => {
    setForm(f => ({
      ...f,
      permissions: f.permissions.includes(perm)
        ? f.permissions.filter(p => p !== perm)
        : [...f.permissions, perm],
    }));
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    if (form.username.trim().length < 3) { setError("Username must be at least 3 characters"); return; }
    if (form.password.length < 6) { setError("Password must be at least 6 characters"); return; }
    if (form.password !== form.confirmPassword) { setError("Passwords do not match"); return; }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/auth/users", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({
          username: form.username.trim(),
          password: form.password,
          role: form.role,
          permissions: form.permissions,
        }),
      });
      const data = await res.json();
      if (res.status === 201) {
        setSuccess(`User "${data.username}" created successfully!`);
        setTimeout(() => navigate("/admin"), 1500);
      } else if (res.status === 401) {
        navigate("/admin-login");
      } else {
        setError(data.error || "Registration failed");
      }
    } catch {
      setError("Cannot reach server. Is the backend running?");
    } finally {
      setLoading(false);
    }
  };

  const availableRoles = buildAvailableRoles(admin?.role);
  const availablePermissions = (admin?.permissions || []).filter(p => allPermissions.includes(p));

  return (
    <div style={styles.page}>
      <div style={styles.card}>
        <div style={styles.logo}>🛡️</div>
        <h1 style={styles.title}>Flood Monitor</h1>
        <p style={styles.subtitle}>Register New User</p>
        <p style={styles.callerInfo}>Logged in as <strong>{admin?.username}</strong> ({admin?.role})</p>

        <form onSubmit={handleRegister} style={styles.form}>
          <div style={styles.field}>
            <label style={styles.label}>Username</label>
            <input style={styles.input} type="text" value={form.username}
              onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
              placeholder="min 3 characters" autoFocus required />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Password</label>
            <input style={styles.input} type="password" value={form.password}
              onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
              placeholder="min 6 characters" required />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Confirm Password</label>
            <input style={styles.input} type="password" value={form.confirmPassword}
              onChange={e => setForm(f => ({ ...f, confirmPassword: e.target.value }))}
              placeholder="••••••••" required />
          </div>
          <div style={styles.field}>
            <label style={styles.label}>Role</label>
            <select style={styles.input} value={form.role} onChange={e => onRoleChange(e.target.value)}>
              {availableRoles.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          {availablePermissions.length > 0 && (
            <div style={styles.field}>
              <label style={styles.label}>Permissions</label>
              {availablePermissions.map(perm => (
                <label key={perm} style={styles.checkboxLabel}>
                  <input type="checkbox" checked={form.permissions.includes(perm)}
                    onChange={() => onPermissionToggle(perm)} style={styles.checkbox} />
                  {perm}
                </label>
              ))}
            </div>
          )}
          {error && <p style={styles.error}>⚠️ {error}</p>}
          {success && <p style={styles.successMsg}>✅ {success}</p>}
          <button style={styles.btn} type="submit" disabled={loading}>
            {loading ? "Creating..." : "Create User"}
          </button>
        </form>

        <p style={styles.hint}>
          <button style={styles.linkBtn} onClick={() => navigate("/admin")}>
            ← Back to admin panel
          </button>
        </p>
      </div>
    </div>
  );
}

const styles = {
  page: { minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f0f4f8" },
  card: { background: "#fff", borderRadius: 16, padding: "36px 36px 28px", boxShadow: "0 4px 24px rgba(0,0,0,0.12)", width: "100%", maxWidth: 420, textAlign: "center" },
  logo: { fontSize: "2.8rem", marginBottom: 6 },
  title: { fontSize: "1.4rem", color: "#1a3c5e", marginBottom: 4 },
  subtitle: { color: "#888", fontSize: "0.85rem", marginBottom: 6 },
  callerInfo: { fontSize: "0.78rem", color: "#aaa", marginBottom: 20 },
  form: { textAlign: "left" },
  field: { marginBottom: 14 },
  label: { display: "block", fontSize: "0.82rem", fontWeight: "bold", color: "#444", marginBottom: 5 },
  input: { width: "100%", padding: "10px 12px", borderRadius: 8, border: "1px solid #ccc", fontSize: "0.92rem", outline: "none", boxSizing: "border-box" },
  checkboxLabel: { display: "flex", alignItems: "center", gap: 8, fontSize: "0.88rem", color: "#444", marginBottom: 6, cursor: "pointer" },
  checkbox: { width: 15, height: 15, cursor: "pointer" },
  error: { color: "#c0392b", fontSize: "0.82rem", marginBottom: 10, textAlign: "center" },
  successMsg: { color: "#27ae60", fontSize: "0.82rem", marginBottom: 10, textAlign: "center" },
  btn: { width: "100%", padding: "11px", background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 8, fontSize: "0.95rem", fontWeight: "bold", cursor: "pointer", marginTop: 4 },
  hint: { marginTop: 18, fontSize: "0.8rem" },
  linkBtn: { background: "none", border: "none", color: "#1a3c5e", fontWeight: "bold", cursor: "pointer", fontSize: "0.8rem", textDecoration: "underline" },
};
