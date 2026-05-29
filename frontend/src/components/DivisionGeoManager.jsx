import { useEffect, useState, useCallback } from "react";
import { useAuth } from "../context/AuthContext";
import { getDivisionGeo, upsertDivisionGeo, deleteDivisionGeo } from "../services/api";

// Validate that a value is a number in [0.0, 1.0]
function isValidGeoValue(val) {
  const n = parseFloat(val);
  return !isNaN(n) && n >= 0.0 && n <= 1.0;
}

export default function DivisionGeoManager() {
  const { admin } = useAuth();

  const [rows,    setRows]    = useState([]);   // [{division_name, elev, drain, updated_by, updated_at}]
  const [edits,   setEdits]   = useState({});   // { division_name: { elev: string, drain: string } }
  const [errors,  setErrors]  = useState({});   // { division_name: string }
  const [saving,  setSaving]  = useState({});   // { division_name: bool }
  const [deleting,setDeleting]= useState({});   // { division_name: bool }
  const [loadErr, setLoadErr] = useState("");
  const [toast,   setToast]   = useState(null); // { msg, ok }

  // ── Add-new form state ──────────────────────────────────────────────────────
  const [showAdd,   setShowAdd]   = useState(false);
  const [newForm,   setNewForm]   = useState({ division_name: "", elev: "0.40", drain: "0.40" });
  const [newErrors, setNewErrors] = useState({});
  const [addLoading,setAddLoading]= useState(false);

  const showToast = (msg, ok = true) => {
    setToast({ msg, ok });
    setTimeout(() => setToast(null), 3000);
  };

  const load = useCallback(() => {
    setLoadErr("");
    getDivisionGeo(admin?.token)
      .then(data => {
        const list = Array.isArray(data) ? data : (data.divisions || []);
        setRows(list);
        // Seed edit state with current values (as strings for controlled inputs)
        const initEdits = {};
        list.forEach(r => {
          initEdits[r.division_name] = {
            elev:  String(Number(r.elev).toFixed(2)),
            drain: String(Number(r.drain).toFixed(2)),
          };
        });
        setEdits(initEdits);
        setErrors({});
      })
      .catch(err => setLoadErr(err.message || "Failed to load division geo data"));
  }, [admin?.token]);

  useEffect(() => { load(); }, [load]);

  // ── Per-row field change ────────────────────────────────────────────────────
  const handleFieldChange = (divName, field, value) => {
    setEdits(prev => ({
      ...prev,
      [divName]: { ...(prev[divName] || {}), [field]: value },
    }));
    // Clear error for this row when user starts typing
    setErrors(prev => ({ ...prev, [divName]: "" }));
  };

  // ── Save a single row ───────────────────────────────────────────────────────
  const handleSave = async (divName) => {
    const edit = edits[divName] || {};
    const elevStr  = edit.elev  ?? "";
    const drainStr = edit.drain ?? "";

    // Client-side validation
    if (!isValidGeoValue(elevStr)) {
      setErrors(prev => ({ ...prev, [divName]: "Elevation must be between 0.00 and 1.00" }));
      return;
    }
    if (!isValidGeoValue(drainStr)) {
      setErrors(prev => ({ ...prev, [divName]: "Drainage must be between 0.00 and 1.00" }));
      return;
    }

    setSaving(prev => ({ ...prev, [divName]: true }));
    setErrors(prev => ({ ...prev, [divName]: "" }));
    try {
      await upsertDivisionGeo(admin.token, {
        division_name: divName,
        elev:  parseFloat(elevStr),
        drain: parseFloat(drainStr),
      });
      showToast(`Saved "${divName}"`);
      load();
    } catch (err) {
      setErrors(prev => ({ ...prev, [divName]: err.message || "Save failed" }));
    } finally {
      setSaving(prev => ({ ...prev, [divName]: false }));
    }
  };

  // ── Delete a row ────────────────────────────────────────────────────────────
  const handleDelete = async (divName) => {
    if (!window.confirm(`Delete geo override for "${divName}"? The division will revert to default values (elev=0.4, drain=0.4).`)) return;
    setDeleting(prev => ({ ...prev, [divName]: true }));
    try {
      await deleteDivisionGeo(admin.token, divName);
      showToast(`Deleted "${divName}"`, true);
      load();
    } catch (err) {
      setErrors(prev => ({ ...prev, [divName]: err.message || "Delete failed" }));
    } finally {
      setDeleting(prev => ({ ...prev, [divName]: false }));
    }
  };

  // ── Add-new form handlers ───────────────────────────────────────────────────
  const handleNewFieldChange = (field, value) => {
    setNewForm(prev => ({ ...prev, [field]: value }));
    setNewErrors(prev => ({ ...prev, [field]: "" }));
  };

  const handleAddSubmit = async (e) => {
    e.preventDefault();
    const errs = {};
    if (!newForm.division_name.trim()) errs.division_name = "Division name is required";
    if (!isValidGeoValue(newForm.elev))  errs.elev  = "Must be 0.00 – 1.00";
    if (!isValidGeoValue(newForm.drain)) errs.drain = "Must be 0.00 – 1.00";
    if (Object.keys(errs).length) { setNewErrors(errs); return; }

    setAddLoading(true);
    try {
      await upsertDivisionGeo(admin.token, {
        division_name: newForm.division_name.trim(),
        elev:  parseFloat(newForm.elev),
        drain: parseFloat(newForm.drain),
      });
      showToast(`Added "${newForm.division_name.trim()}"`);
      setNewForm({ division_name: "", elev: "0.40", drain: "0.40" });
      setNewErrors({});
      setShowAdd(false);
      load();
    } catch (err) {
      setNewErrors({ division_name: err.message || "Add failed" });
    } finally {
      setAddLoading(false);
    }
  };

  // ── Helpers ─────────────────────────────────────────────────────────────────
  const fmtDate = (iso) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleString(); } catch { return iso; }
  };

  const riskColor = (val) => {
    const n = parseFloat(val);
    if (isNaN(n)) return "#aaa";
    if (n >= 0.7) return "#27ae60";
    if (n >= 0.4) return "#f1c40f";
    return "#e74c3c";
  };

  return (
    <div style={st.wrap}>

      {/* ── Toast ── */}
      {toast && (
        <div style={{ ...st.toast, background: toast.ok ? "#27ae60" : "#e74c3c" }}>
          {toast.ok ? "✓" : "✗"} {toast.msg}
        </div>
      )}

      {/* ── Header row ── */}
      <div style={st.topRow}>
        <div>
          <span style={st.count}>{rows.length} division{rows.length !== 1 ? "s" : ""}</span>
          <span style={st.hint}> — per-division elevation &amp; drainage overrides for ML predictions</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button style={st.refreshBtn} onClick={load} title="Refresh">↻ Refresh</button>
          {!showAdd && (
            <button style={st.addBtn} onClick={() => { setShowAdd(true); setNewErrors({}); }}>
              + Add Division
            </button>
          )}
        </div>
      </div>

      {/* ── Load error ── */}
      {loadErr && <div style={st.loadErr}>⚠ {loadErr}</div>}

      {/* ── Add-new form ── */}
      {showAdd && (
        <form onSubmit={handleAddSubmit} style={st.addForm}>
          <div style={st.formTitle}>Add / Update Division Geo Override</div>
          <div style={st.addGrid}>
            <div style={st.field}>
              <label style={st.label}>Division Name *</label>
              <input
                style={{ ...st.input, borderColor: newErrors.division_name ? "#e74c3c" : "#ccc" }}
                value={newForm.division_name}
                onChange={e => handleNewFieldChange("division_name", e.target.value)}
                placeholder="e.g. Naini"
                autoFocus
              />
              {newErrors.division_name && <span style={st.fieldErr}>{newErrors.division_name}</span>}
            </div>
            <div style={st.field}>
              <label style={st.label}>Elevation (0.00 – 1.00) *</label>
              <input
                style={{ ...st.numInput, borderColor: newErrors.elev ? "#e74c3c" : "#ccc" }}
                type="number" min="0" max="1" step="0.01"
                value={newForm.elev}
                onChange={e => handleNewFieldChange("elev", e.target.value)}
              />
              {newErrors.elev && <span style={st.fieldErr}>{newErrors.elev}</span>}
            </div>
            <div style={st.field}>
              <label style={st.label}>Drainage (0.00 – 1.00) *</label>
              <input
                style={{ ...st.numInput, borderColor: newErrors.drain ? "#e74c3c" : "#ccc" }}
                type="number" min="0" max="1" step="0.01"
                value={newForm.drain}
                onChange={e => handleNewFieldChange("drain", e.target.value)}
              />
              {newErrors.drain && <span style={st.fieldErr}>{newErrors.drain}</span>}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button style={st.saveBtn} type="submit" disabled={addLoading}>
              {addLoading ? "Saving…" : "Save"}
            </button>
            <button style={st.cancelBtn} type="button" onClick={() => {
              setShowAdd(false);
              setNewForm({ division_name: "", elev: "0.40", drain: "0.40" });
              setNewErrors({});
            }}>
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* ── Info box ── */}
      <div style={st.infoBox}>
        <strong>Elevation</strong> — higher values (closer to 1.0) mean the area sits higher above flood level, reducing flood risk.{" "}
        <strong>Drainage</strong> — higher values mean better drainage capacity, also reducing flood risk.
        Default fallback for both is <code>0.40</code> when no override is set.
      </div>

      {/* ── Table ── */}
      {rows.length === 0 && !loadErr ? (
        <div style={st.empty}>No division geo overrides yet. Click "+ Add Division" to create one.</div>
      ) : (
        <div style={st.tableWrap}>
          <table style={st.table}>
            <thead>
              <tr>
                <th style={st.th}>Division</th>
                <th style={{ ...st.th, width: 160 }}>Elevation</th>
                <th style={{ ...st.th, width: 160 }}>Drainage</th>
                <th style={{ ...st.th, width: 160 }}>Updated By</th>
                <th style={{ ...st.th, width: 180 }}>Updated At</th>
                <th style={{ ...st.th, width: 140, textAlign: "right" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, idx) => {
                const edit    = edits[row.division_name] || { elev: String(row.elev), drain: String(row.drain) };
                const rowErr  = errors[row.division_name];
                const isSaving  = saving[row.division_name];
                const isDeleting = deleting[row.division_name];
                const elevChanged  = parseFloat(edit.elev)  !== row.elev;
                const drainChanged = parseFloat(edit.drain) !== row.drain;
                const isDirty = elevChanged || drainChanged;

                return (
                  <tr key={row.division_name} style={{ background: idx % 2 === 0 ? "#fff" : "#f7f9fc" }}>
                    {/* Division name */}
                    <td style={st.td}>
                      <span style={st.divName}>{row.division_name}</span>
                    </td>

                    {/* Elevation input */}
                    <td style={st.td}>
                      <div style={st.inputCell}>
                        <input
                          style={{
                            ...st.numInput,
                            borderColor: rowErr && rowErr.toLowerCase().includes("elevation") ? "#e74c3c" : "#ccc",
                          }}
                          type="number" min="0" max="1" step="0.01"
                          value={edit.elev}
                          onChange={e => handleFieldChange(row.division_name, "elev", e.target.value)}
                          aria-label={`Elevation for ${row.division_name}`}
                        />
                        <span style={{ ...st.valueDot, background: riskColor(edit.elev) }} title={`Elev: ${edit.elev}`} />
                      </div>
                    </td>

                    {/* Drainage input */}
                    <td style={st.td}>
                      <div style={st.inputCell}>
                        <input
                          style={{
                            ...st.numInput,
                            borderColor: rowErr && rowErr.toLowerCase().includes("drainage") ? "#e74c3c" : "#ccc",
                          }}
                          type="number" min="0" max="1" step="0.01"
                          value={edit.drain}
                          onChange={e => handleFieldChange(row.division_name, "drain", e.target.value)}
                          aria-label={`Drainage for ${row.division_name}`}
                        />
                        <span style={{ ...st.valueDot, background: riskColor(edit.drain) }} title={`Drain: ${edit.drain}`} />
                      </div>
                    </td>

                    {/* Updated by */}
                    <td style={st.td}>
                      <span style={st.metaText}>{row.updated_by || "—"}</span>
                    </td>

                    {/* Updated at */}
                    <td style={st.td}>
                      <span style={st.metaText}>{fmtDate(row.updated_at)}</span>
                    </td>

                    {/* Actions */}
                    <td style={{ ...st.td, textAlign: "right" }}>
                      <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", flexWrap: "wrap" }}>
                        <button
                          style={{
                            ...st.saveRowBtn,
                            opacity: isSaving ? 0.7 : 1,
                            background: isDirty ? "#1a3c5e" : "#8fb8d4",
                          }}
                          onClick={() => handleSave(row.division_name)}
                          disabled={isSaving || isDeleting}
                          title={isDirty ? "Save changes" : "No changes"}
                        >
                          {isSaving ? "Saving…" : "Save"}
                        </button>
                        <button
                          style={{ ...st.delRowBtn, opacity: isDeleting ? 0.7 : 1 }}
                          onClick={() => handleDelete(row.division_name)}
                          disabled={isSaving || isDeleting}
                          title={`Delete override for ${row.division_name}`}
                        >
                          {isDeleting ? "…" : "Delete"}
                        </button>
                      </div>
                      {/* Per-row validation error */}
                      {rowErr && (
                        <div style={st.rowErr}>{rowErr}</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* ── Legend ── */}
      <div style={st.legend}>
        <span style={st.legendTitle}>Value indicator:</span>
        {[["#27ae60", "≥ 0.70 — High (good)"], ["#f1c40f", "0.40–0.69 — Medium"], ["#e74c3c", "< 0.40 — Low (risk)"]].map(([c, l]) => (
          <span key={l} style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span style={{ ...st.dot, background: c }} />{l}
          </span>
        ))}
      </div>
    </div>
  );
}

const st = {
  wrap: {
    background: "#fff", borderRadius: 10, padding: "16px 18px",
    boxShadow: "0 2px 8px rgba(0,0,0,0.07)", position: "relative",
  },

  /* toast */
  toast: {
    position: "fixed", top: 20, right: 20, zIndex: 9999,
    color: "#fff", fontWeight: 700, fontSize: "0.88rem",
    padding: "10px 20px", borderRadius: 8,
    boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
    animation: "fadeIn 0.2s ease",
  },

  /* header */
  topRow: {
    display: "flex", justifyContent: "space-between", alignItems: "center",
    marginBottom: 12, flexWrap: "wrap", gap: 8,
  },
  count:      { fontSize: "0.82rem", color: "#555", fontWeight: 700 },
  hint:       { fontSize: "0.75rem", color: "#aaa" },
  refreshBtn: {
    background: "none", color: "#1a3c5e", border: "1px solid #ccd6e0",
    borderRadius: 6, padding: "6px 12px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.82rem",
  },
  addBtn: {
    background: "#1a3c5e", color: "#fff", border: "none",
    borderRadius: 6, padding: "7px 16px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.85rem",
  },

  /* load error */
  loadErr: {
    background: "#fef2f2", border: "1px solid #fca5a5", borderRadius: 7,
    padding: "8px 14px", fontSize: "0.82rem", color: "#b91c1c", marginBottom: 12,
  },

  /* add form */
  addForm: {
    background: "#f7f9fc", borderRadius: 8, padding: "14px 16px",
    marginBottom: 14, border: "1px solid #dde3ea",
  },
  formTitle: { fontWeight: 700, color: "#1a3c5e", marginBottom: 12, fontSize: "0.9rem" },
  addGrid: {
    display: "grid", gridTemplateColumns: "2fr 1fr 1fr",
    gap: 12, alignItems: "start",
  },
  field:    { display: "flex", flexDirection: "column", gap: 3 },
  label:    { fontSize: "0.78rem", fontWeight: 700, color: "#555" },
  input: {
    padding: "7px 10px", borderRadius: 6, border: "1px solid #ccc",
    fontSize: "0.88rem", outline: "none", boxSizing: "border-box", width: "100%",
  },
  numInput: {
    padding: "6px 8px", borderRadius: 6, border: "1px solid #ccc",
    fontSize: "0.88rem", outline: "none", width: 90, boxSizing: "border-box",
  },
  fieldErr: { fontSize: "0.75rem", color: "#e74c3c", marginTop: 2 },
  saveBtn: {
    background: "#1a3c5e", color: "#fff", border: "none",
    borderRadius: 6, padding: "7px 18px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.85rem",
  },
  cancelBtn: {
    background: "none", color: "#666", border: "1px solid #ccc",
    borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontSize: "0.85rem",
  },

  /* info box */
  infoBox: {
    background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: 7,
    padding: "8px 14px", fontSize: "0.78rem", color: "#1e40af",
    marginBottom: 14, lineHeight: 1.6,
  },

  /* empty state */
  empty: {
    textAlign: "center", color: "#aaa", fontSize: "0.88rem",
    padding: "32px 0",
  },

  /* table */
  tableWrap: { overflowX: "auto", borderRadius: 8, border: "1px solid #dde3ea" },
  table: {
    width: "100%", borderCollapse: "collapse", fontSize: "0.85rem",
  },
  th: {
    background: "#f0f4f8", padding: "9px 12px", textAlign: "left",
    fontWeight: 700, color: "#1a3c5e", fontSize: "0.78rem",
    borderBottom: "1px solid #dde3ea", whiteSpace: "nowrap",
  },
  td: {
    padding: "8px 12px", borderBottom: "1px solid #eef0f4",
    verticalAlign: "middle",
  },
  divName: { fontWeight: 700, color: "#1a3c5e", fontSize: "0.88rem" },
  inputCell: { display: "flex", alignItems: "center", gap: 6 },
  valueDot: {
    width: 10, height: 10, borderRadius: "50%", flexShrink: 0,
    display: "inline-block",
  },
  metaText: { fontSize: "0.75rem", color: "#888" },

  /* row action buttons */
  saveRowBtn: {
    color: "#fff", border: "none", borderRadius: 5,
    padding: "4px 12px", cursor: "pointer", fontWeight: 700,
    fontSize: "0.78rem", transition: "background 0.15s",
  },
  delRowBtn: {
    background: "#e74c3c", color: "#fff", border: "none",
    borderRadius: 5, padding: "4px 10px", cursor: "pointer",
    fontWeight: 700, fontSize: "0.78rem",
  },
  rowErr: {
    fontSize: "0.72rem", color: "#e74c3c", marginTop: 4, textAlign: "right",
  },

  /* legend */
  legend: {
    display: "flex", alignItems: "center", gap: 8, fontSize: "0.72rem",
    color: "#666", flexWrap: "wrap", marginTop: 12, padding: "8px 10px",
    background: "#f7f9fc", borderRadius: 7,
  },
  legendTitle: { fontWeight: 700, color: "#555", marginRight: 2 },
  dot: {
    display: "inline-block", width: 10, height: 10,
    borderRadius: "50%", flexShrink: 0,
  },
};
