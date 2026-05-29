import { useAuth, AuthProvider } from "./context/AuthContext";
import { useState, useEffect } from "react";
import Dashboard from "./pages/Dashboard";
import LoginPage from "./pages/LoginPage";
import AdminPanel from "./pages/AdminPanel";
import RegisterPage from "./pages/RegisterPage";
import Alerts from "./pages/Alerts";

function useRoute() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return path;
}

export function navigate(to) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function AppRoutes() {
  const { admin, checking } = useAuth();
  const path = useRoute();

  if (checking) {
    return (
      <div style={{ display: "flex", justifyContent: "center", alignItems: "center", height: "100vh", color: "#1a3c5e", fontSize: "1.2rem" }}>
        🌊 Loading...
      </div>
    );
  }

  if (path === "/admin-login") {
    if (admin) { navigate("/admin"); return null; }
    return <LoginPage />;
  }

  // /admin/register — requires login; redirect to login if not authenticated
  if (path === "/admin/register") {
    if (!admin) { navigate("/admin-login"); return null; }
    if (admin.role === "engineer") { navigate("/admin"); return null; }
    return <RegisterPage />;
  }

  if (path === "/admin") {
    if (!admin) { navigate("/admin-login"); return null; }
    return <AdminPanel />;
  }

  if (path === "/alerts") return <Alerts />;

  // Root and any unknown path → Dashboard
  if (path === "/" || path === "") return <Dashboard />;

  // 404 — unknown route
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center",
      justifyContent: "center", height: "100vh", background: "#eef2f7",
      fontFamily: "Segoe UI, sans-serif", color: "#1a3c5e", gap: 12,
    }}>
      <div style={{ fontSize: "3rem" }}>🌊</div>
      <div style={{ fontWeight: 800, fontSize: "1.4rem" }}>Page Not Found</div>
      <div style={{ fontSize: "0.9rem", color: "#888" }}>The route <code>{path}</code> doesn't exist.</div>
      <button
        onClick={() => navigate("/")}
        style={{
          marginTop: 8, padding: "9px 22px", borderRadius: 8,
          background: "#1a3c5e", color: "#fff", border: "none",
          cursor: "pointer", fontWeight: 700, fontSize: "0.9rem",
        }}
      >
        ← Back to Dashboard
      </button>
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <AppRoutes />
    </AuthProvider>
  );
}
