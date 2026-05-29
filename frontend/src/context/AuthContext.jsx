import { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [checking, setChecking] = useState(true);
  const logoutRef = useRef(null);

  const logout = useCallback(() => {
    localStorage.removeItem("admin_token");
    localStorage.removeItem("admin_username");
    setAdmin(null);
  }, []);

  // Keep a stable ref so apiFetch can call it without stale closure
  logoutRef.current = logout;

  const login = (token, username, role, permissions) => {
    localStorage.setItem("admin_token", token);
    localStorage.setItem("admin_username", username);
    setAdmin({ token, username, role, permissions: permissions || [] });
  };

  useEffect(() => {
    const token    = localStorage.getItem("admin_token");
    const username = localStorage.getItem("admin_username");
    if (token && username) {
      fetch("/auth/verify", { headers: { Authorization: `Bearer ${token}` } })
        .then(r => {
          if (r.status === 401) { logout(); return null; }
          return r.json();
        })
        .then(data => {
          if (!data) return;
          if (data.valid) {
            setAdmin({ token, username: data.username, role: data.role, permissions: data.permissions || [] });
          } else {
            logout();
          }
        })
        .catch(() => logout())
        .finally(() => setChecking(false));
    } else {
      setChecking(false);
    }
  }, [logout]);

  const can = (perm) => admin?.permissions?.includes(perm) ?? false;
  const isSuperAdmin = () => admin?.role === "superadmin";
  const isAdmin = () => admin?.role === "admin" || admin?.role === "superadmin";

  return (
    <AuthContext.Provider value={{ admin, login, logout, checking, can, isSuperAdmin, isAdmin }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
