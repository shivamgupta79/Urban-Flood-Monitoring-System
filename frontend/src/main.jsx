import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles/index.css";

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{
          display: "flex", flexDirection: "column", alignItems: "center",
          justifyContent: "center", height: "100vh", fontFamily: "Segoe UI, sans-serif",
          background: "#eef2f7", color: "#1a3c5e", gap: 12, padding: 24,
        }}>
          <div style={{ fontSize: "2rem" }}>🌊</div>
          <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>Something went wrong</div>
          <div style={{ fontSize: "0.85rem", color: "#e74c3c", maxWidth: 500, textAlign: "center" }}>
            {this.state.error.message}
          </div>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 8, padding: "8px 20px", borderRadius: 8,
              background: "#1a3c5e", color: "#fff", border: "none",
              cursor: "pointer", fontWeight: 700,
            }}
          >
            Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
