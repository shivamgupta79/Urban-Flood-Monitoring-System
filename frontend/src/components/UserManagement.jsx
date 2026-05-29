import { useEffect, useState, useCallback } from "react";
import { useAuth } from "../context/AuthContext";

const ALL_PERMISSIONS = ["view_map", "view_iot", "manage_alerts", "manage_users", "manage_sensors", "manage_wards"];

const PERM_LABELS = {
  view_map:        "🗺️ View Map",
  view_iot:        "📡 View IoT Data",
  manage_alerts:   "🔔 Manage Alerts",
  manage_users:    "👥 Manage Users",
  manage_sensors:  "📡 Manage Sensors",
  manage_wards:    "🏘️ Manage Divisions",
};

const ROLE_COLORS = {
  superadmin: { background: "#1a3c5e", color: "#fff" },
  admin:      { background: "#2980b9", color: "#fff" },
  engineer:   { background: "#27ae60", color: "#fff" },
};

export default function UserManagement() {
  const { admin, isSuperAdmin, isAdmin } = useAuth();
  const token = admin?.token;

  const [users, setUsers]     = useState([]);
  const [showForm, setShowForm] = useState(false);
  const [editUser, setEditUser] = useState(null);
  const [form, setForm]       = useState({ username: "", password: "", role: "engineer", permissions: ["view_map"] });
  const [msg, setMsg]         = useState({ text: "", type: "" });
  const [loading, setLoading] = useState(false);

  const authHeaders = useCallback(() => ({
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  }), [token]);

  const fetchUsers = useCallback(() => {
    fetch("/auth/users", { headers: authHeaders() })
      .then(r => r.json())
      .then(data => Array.isArray(data) ? setUsers(data) : setUsers([]))
      .catch(() => {});
  }, [authHeaders]);

  useEffect(() => { fetchUsers(); }, [fetchUsers]);

  const flash = (text, type = "success") => {
    setMsg({ text, type });
    setTimeout(() => setMsg({ text: "", type: "" }), 3000);
  };

  const openCreate = () => {
    setEditUser(null);
    setForm({ username: "", password: "", role: "engineer", permissions: ["view_map"] });
    setShowForm(true);
  };

  const openEdit = (u) => {
    setEditUser(u.username);
    setForm({ username: u.username, password: "", role: u.role, permissions: [...u.permissions] });
    setShowForm(true);
  };

  const togglePerm = (perm) => {
    setForm(f => ({
      ...f,
      permissions: f.permissions.includes(perm)
        ? f.permissions.filter(p => p !== perm)
        : [...f.permissions, perm],
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      let res;
      if (editUser) {
        res = await fetch(`/auth/users/${editUser}`, {
          method: "PUT",
          headers: authHeaders(),
          body: JSON.stringify({ role: form.role, permissions: form.permissions }),
        });
      } else {
        if (form.username.trim().length < 3) { flash("Username min 3 characters", "error"); setLoading(false); return; }
        if (form.password.length < 6) { flash("Password min 6 characters", "error"); setLoading(false); return; }
        res = await fetch("/auth/users", {
          method: "POST",
          headers: authHeaders(),
          body: JSON.stringify({
            username: form.username.trim(),
            password: form.password,
            role: form.role,
            permissions: form.permissions,
          }),
        });
      }
      const data = await res.json();
      if (res.ok) {
        flash(data.message || "Done");
        setShowForm(false);
        fetchUsers();
      } else {
        flash(data.error || "Error", "error");
      }
    } catch {
      flash("Server error", "error");
    }
    setLoading(false);
  };

  const handleDelete = async (username) => {
    if (!window.confirm(`Delete user "${username}"?`)) return;
    const res = await fetch(`/auth/users/${username}`, { method: "DELETE", headers: authHeaders() });
    const data = await res.json();
    if (res.ok) { flash(data.message); fetchUsers(); }
    else flash(data.error, "error");
  };

  const creatableRoles = isSuperAdmin()
    ? ["superadmin", "admin", "engineer"]
    : ["engineer"];

  const grantablePerms = ALL_PERMISSIONS.filter(p => admin?.permissions?.includes(p));

  return (
    <div style={styles.wrap}>
      <div style={styles.topBar}>
        <span style={styles.count}>{users.length} user{users.length !== 1 ? "s" : ""}</span>
        {isAdmin() && (
          <button style={styles.addBtn} onClick={openCreate}>➕ Add User</button>
        )}
      </div>

      {msg.text && (
        <div style={{
          ...styles.flash,
          background: msg.type === "error" ? "#fdecea" : "#e8f5e9",
          color: msg.type === "error" ? "#c0392b" : "#27ae60",
        }}>
          {msg.text}
        </div>
      )}

      <div style={styles.tableWrap}>
        <table style={styles.table}>
          <thead>
            <tr style={styles.thead}>
              <th style={styles.th}>Username</th>
              <th style={styles.th}>Role</th>
              <th style={styles.th}>Permissions</th>
              <th style={styles.th}>Created By</th>
              {isAdmin() && <th style={styles.th}>Actions</th>}
            </tr>
          </thead>
          <tbody>
            {users.map((u, i) => (
              <tr key={u.username} style={i % 2 === 0 ? styles.rowEven : styles.rowOdd}>
                <td style={styles.td}>
                  <strong>{u.username}</strong>
                  {u.username === admin?.username && <span style={styles.youBadge}>you</span>}
                </td>
                <td style={styles.td}>
                  <span style={{ ...styles.roleBadge, ...ROLE_COLORS[u.role] }}>{u.role}</span>
                </td>
                <td style={styles.td}>
                  <div style={styles.permList}>
                    {u.permissions.length > 0
                      ? u.permissions.map(p => (
                          <span key={p} style={styles.permTag}>{PERM_LABELS[p] || p}</span>
                        ))
                      : <span style={styles.noPerm}>No permissions</span>
                    }
                  </div>
                </td>
                <td style={styles.td}>{u.created_by || "—"}</td>
                {isAdmin() && (
                  <td style={styles.td}>
                    <div style={{ display: "flex", gap: 6 }}>
                      {(isSuperAdmin() || u.role === "engineer") && u.username !== admin?.username && (
                        <>
                          <button style={styles.editBtn} onClick={() => openEdit(u)}>✏️ Edit</button>
                          <button style={styles.delBtn} onClick={() => handleDelete(u.username)}>🗑️</button>
                        </>
                      )}
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showForm && (
        <div style={styles.overlay} onClick={() => setShowForm(false)}>
          <div style={styles.modal} onClick={e => e.stopPropagation()}>
            <h3 style={styles.modalTitle}>{editUser ? `Edit: ${editUser}` : "Create New User"}</h3>
            <form onSubmit={handleSubmit}>
              {!editUser && (
                <>
                  <div style={styles.field}>
                    <label style={styles.label}>Username</label>
                    <input style={styles.input} type="text" value={form.username}
                      onChange={e => setForm(f => ({ ...f, username: e.target.value }))}
                      placeholder="min 3 characters" required />
                  </div>
                  <div style={styles.field}>
                    <label style={styles.label}>Password</label>
                    <input style={styles.input} type="password" value={form.password}
                      onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                      placeholder="min 6 characters" required />
                  </div>
                </>
              )}
              <div style={styles.field}>
                <label style={styles.label}>Role</label>
                <select style={styles.input} value={form.role}
                  onChange={e => setForm(f => ({ ...f, role: e.target.value }))}>
                  {creatableRoles.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              </div>
              <div style={styles.field}>
                <label style={styles.label}>Permissions</label>
                <div style={styles.permGrid}>
                  {grantablePerms.map(p => (
                    <label key={p} style={styles.permCheck}>
                      <input type="checkbox" checked={form.permissions.includes(p)}
                        onChange={() => togglePerm(p)} />
                      {PERM_LABELS[p]}
                    </label>
                  ))}
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                <button style={styles.submitBtn} type="submit" disabled={loading}>
                  {loading ? "Saving..." : editUser ? "Update" : "Create User"}
                </button>
                <button style={styles.cancelBtn} type="button" onClick={() => setShowForm(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

const styles = {
  wrap: { background: "#fff", borderRadius: 10, overflow: "hidden", boxShadow: "0 2px 8px rgba(0,0,0,0.08)" },
  topBar: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 16px", borderBottom: "1px solid #eee" },
  count: { fontSize: "0.85rem", color: "#666" },
  addBtn: { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontWeight: "bold", fontSize: "0.85rem" },
  flash: { padding: "8px 16px", fontSize: "0.85rem", fontWeight: "bold" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse" },
  thead: { background: "#1a3c5e", color: "#fff" },
  th: { padding: "10px 14px", textAlign: "left", fontSize: "0.82rem", whiteSpace: "nowrap" },
  td: { padding: "10px 14px", fontSize: "0.82rem", borderBottom: "1px solid #f0f0f0", verticalAlign: "middle" },
  rowEven: { background: "#fff" },
  rowOdd: { background: "#f9fbfc" },
  roleBadge: { padding: "2px 8px", borderRadius: 4, fontSize: "0.75rem", fontWeight: "bold" },
  youBadge: { marginLeft: 6, background: "#e8f0fe", color: "#1a3c5e", padding: "1px 6px", borderRadius: 4, fontSize: "0.7rem" },
  permList: { display: "flex", flexWrap: "wrap", gap: 4 },
  permTag: { background: "#e8f0fe", color: "#1a3c5e", padding: "2px 7px", borderRadius: 4, fontSize: "0.72rem" },
  noPerm: { color: "#aaa", fontSize: "0.75rem" },
  editBtn: { background: "#2980b9", color: "#fff", border: "none", borderRadius: 4, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem" },
  delBtn: { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 4, padding: "4px 8px", cursor: "pointer", fontSize: "0.78rem" },
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000 },
  modal: { background: "#fff", borderRadius: 12, padding: 28, width: "100%", maxWidth: 440, boxShadow: "0 8px 32px rgba(0,0,0,0.2)" },
  modalTitle: { color: "#1a3c5e", marginBottom: 20, fontSize: "1.1rem" },
  field: { marginBottom: 14 },
  label: { display: "block", fontSize: "0.82rem", fontWeight: "bold", color: "#444", marginBottom: 5 },
  input: { width: "100%", padding: "9px 12px", borderRadius: 7, border: "1px solid #ccc", fontSize: "0.9rem", outline: "none", boxSizing: "border-box" },
  permGrid: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 },
  permCheck: { display: "flex", alignItems: "center", gap: 6, fontSize: "0.82rem", cursor: "pointer" },
  submitBtn: { flex: 1, padding: "9px", background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 7, fontWeight: "bold", cursor: "pointer" },
  cancelBtn: { flex: 1, padding: "9px", background: "#eee", color: "#333", border: "none", borderRadius: 7, fontWeight: "bold", cursor: "pointer" },
};
