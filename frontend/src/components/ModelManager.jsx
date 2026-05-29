import { useState, useEffect, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import { listModelVersions, retrainModel, rollbackModel } from "../services/api";

export default function ModelManager() {
  const { admin } = useAuth();
  const token = admin?.token;

  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [retraining, setRetraining] = useState(false);
  const [rollingBack, setRollingBack] = useState(null);
  const [toast, setToast] = useState(null);

  const showToast = (msg, type = "success") => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchVersions = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listModelVersions(token);
      setVersions(data.versions || data || []);
    } catch (e) {
      showToast("Failed to load model versions: " + e.message, "error");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { fetchVersions(); }, [fetchVersions]);

  const handleRetrain = async () => {
    if (!window.confirm("Retrain the model with current IoT data? This may take a moment.")) return;
    setRetraining(true);
    try {
      const res = await retrainModel(token);
      showToast(`Retrain complete. Version: ${res.version_id || "new"}`);
      fetchVersions();
    } catch (e) {
      showToast("Retrain failed: " + e.message, "error");
    } finally {
      setRetraining(false);
    }
  };

  const handleRollback = async (versionId) => {
    if (!window.confirm(`Roll back to version ${versionId}?`)) return;
    setRollingBack(versionId);
    try {
      await rollbackModel(token, versionId);
      showToast(`Rolled back to ${versionId}`);
      fetchVersions();
    } catch (e) {
      showToast("Rollback failed: " + e.message, "error");
    } finally {
      setRollingBack(null);
    }
  };

  return (
    <div style={s.wrap}>
      {toast && (
        <div style={{ ...s.toast, background: toast.type === "error" ? "#c0392b" : "#27ae60" }}>
          {toast.msg}
        </div>
      )}

      <div style={s.header}>
        <h2 style={s.title}>🧠 AI Model Manager</h2>
        <button style={s.retrainBtn} onClick={handleRetrain} disabled={retraining}>
          {retraining ? "⏳ Retraining…" : "🔄 Retrain Now"}
        </button>
      </div>

      {loading ? (
        <p style={s.info}>Loading versions…</p>
      ) : versions.length === 0 ? (
        <p style={s.info}>No model versions found. Retrain to create the first version.</p>
      ) : (
        <div style={s.tableWrap}>
          <table style={s.table}>
            <thead>
              <tr>
                {["Version ID", "Timestamp", "Samples", "Accuracy", "Action"].map(h => (
                  <th key={h} style={s.th}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {versions.map((v, i) => (
                <tr key={v.version_id} style={{ background: i % 2 === 0 ? "#f8fafc" : "#fff" }}>
                  <td style={s.td}><code style={s.code}>{v.version_id}</code></td>
                  <td style={s.td}>{v.timestamp ? new Date(v.timestamp).toLocaleString() : "—"}</td>
                  <td style={s.td}>{v.sample_count ?? "—"}</td>
                  <td style={s.td}>
                    {v.training_accuracy != null
                      ? <span style={s.acc}>{(v.training_accuracy * 100).toFixed(1)}%</span>
                      : "—"}
                  </td>
                  <td style={s.td}>
                    <button
                      style={s.rollbackBtn}
                      onClick={() => handleRollback(v.version_id)}
                      disabled={rollingBack === v.version_id}
                    >
                      {rollingBack === v.version_id ? "…" : "↩ Rollback"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const s = {
  wrap: { padding: 4 },
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 18 },
  title: { margin: 0, fontSize: "1.1rem", color: "#1a3c5e" },
  retrainBtn: {
    background: "#2471a3", color: "#fff", border: "none",
    borderRadius: 7, padding: "9px 18px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.85rem",
  },
  info: { color: "#666", fontStyle: "italic" },
  tableWrap: { overflowX: "auto" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: "0.85rem" },
  th: {
    background: "#1a3c5e", color: "#fff", padding: "10px 14px",
    textAlign: "left", fontWeight: 700, whiteSpace: "nowrap",
  },
  td: { padding: "9px 14px", borderBottom: "1px solid #e8edf2", verticalAlign: "middle" },
  code: { fontSize: "0.78rem", background: "#eef2f7", padding: "2px 6px", borderRadius: 4 },
  acc: { fontWeight: 700, color: "#27ae60" },
  rollbackBtn: {
    background: "#e67e22", color: "#fff", border: "none",
    borderRadius: 5, padding: "5px 12px", cursor: "pointer",
    fontWeight: 600, fontSize: "0.78rem",
  },
  toast: {
    position: "fixed", top: 20, right: 20, zIndex: 9999,
    color: "#fff", padding: "12px 20px", borderRadius: 8,
    fontWeight: 600, fontSize: "0.88rem", boxShadow: "0 4px 16px rgba(0,0,0,0.2)",
  },
};
