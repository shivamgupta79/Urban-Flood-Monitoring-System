import { useEffect, useRef, useState, useCallback } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useAuth } from "../context/AuthContext";
import { getWardsLive, createWard, updateWard, deleteWard, getSensors } from "../services/api";

function scoreColor(score) {
  if (score < 35) return "#e74c3c";
  if (score < 50) return "#e67e22";
  if (score < 70) return "#f1c40f";
  return "#27ae60";
}

function waterLevelColor(wl) {
  if (wl === null || wl === undefined) return null;
  if (wl >= 45) return "#c0392b";  // CRITICAL
  if (wl >= 35) return "#e67e22";  // DANGER
  if (wl >= 25) return "#f1c40f";  // ELEVATED
  if (wl >= 15) return "#2471a3";  // WATCH
  return "#27ae60";                // NORMAL
}

function waterLevelLabel(wl) {
  if (wl === null || wl === undefined) return null;
  if (wl >= 45) return "FLOOD";
  if (wl >= 35) return "DANGER";
  if (wl >= 25) return "ELEVATED";
  if (wl >= 15) return "WATCH";
  return "NORMAL";
}

function wardDisplayColor(w) {
  return waterLevelColor(w.live_water_level) || scoreColor(w.score);
}

function zoneTypeColor(zoneType) {
  if (zoneType === "Safe")      return "#27ae60";
  if (zoneType === "Moderate")  return "#f1c40f";
  if (zoneType === "High Risk") return "#e67e22";
  if (zoneType === "Danger")    return "#e74c3c";
  return "#aaa";
}

const EMPTY_FORM = { name: "" };

export default function WardManager() {
  const { admin } = useAuth();
  const mapRef       = useRef(null);
  const mapInstance  = useRef(null);
  const wardLayerRef = useRef(null);
  const drawLayerRef = useRef(null);
  const drawPoints   = useRef([]);

  const [wards,       setWards]       = useState([]);
  const [sensors,     setSensors]     = useState([]);
  const [form,        setForm]        = useState(EMPTY_FORM);
  const [editId,      setEditId]      = useState(null);
  const [drawing,     setDrawing]     = useState(false);
  const [drawnCoords, setDrawnCoords] = useState([]);
  const [showForm,    setShowForm]    = useState(false);
  const [error,       setError]       = useState("");
  const [success,     setSuccess]     = useState("");
  const [loading,     setLoading]     = useState(false);

  const loadWards = useCallback(() => {
    getWardsLive().then(data => {
      setWards((data.features || []).map(f => ({
        id:                  f.properties._id,
        name:                f.properties.division,
        score:               f.properties.score,
        auto_score:          f.properties.auto_score ?? null,
        zone_type:           f.properties.zone_type ?? null,
        sensor_count:        f.properties.sensor_count ?? 0,
        active_sensor_count: f.properties.active_sensor_count ?? 0,
        source:              f.properties._source || "static",
        created_by:          f.properties.created_by || "system",
        coordinates:         f.geometry.coordinates[0],
        live_water_level:    f.properties.live_water_level ?? null,
        live_sensor_name:    f.properties.live_sensor_name ?? null,
        live_rain:           f.properties.live_rain ?? null,
        live_timestamp:      f.properties.live_timestamp ?? null,
        live_risk:           f.properties.live_risk ?? null,
      })));
    }).catch(() => {});
  }, []);

  const loadSensors = useCallback(() => {
    getSensors().then(setSensors).catch(() => {});
  }, []);

  const renderWards = useCallback((wardList) => {
    if (!wardLayerRef.current) return;
    wardLayerRef.current.clearLayers();
    wardList.forEach(w => {
      const latlngs = w.coordinates.map(([lng, lat]) => [lat, lng]);
      const color   = wardDisplayColor(w);
      const hasLive = w.live_water_level !== null;
      const poly    = L.polygon(latlngs, {
        color, weight: hasLive ? 3 : 2,
        fillColor: color, fillOpacity: hasLive ? 0.45 : 0.3,
        dashArray: w.source === "custom" ? "6 3" : null,
      });

      const riskLabel = w.score < 50 ? "HIGH RISK" : w.score < 70 ? "MODERATE" : "SAFE";
      const liveHtml  = hasLive
        ? `<div style="margin-top:7px;padding-top:7px;border-top:1px solid #eee">
             <div style="font-size:0.72rem;color:#888">Sensor: ${w.live_sensor_name}</div>
             <div style="font-weight:800;font-size:0.95rem;color:${color}">${w.live_water_level} cm &mdash; ${waterLevelLabel(w.live_water_level)}</div>
             ${w.live_rain !== null ? `<div style="font-size:0.75rem;color:#555">${w.live_rain ? "Raining" : "No Rain"}</div>` : ""}
           </div>`
        : `<div style="margin-top:6px;font-size:0.72rem;color:#bbb">No sensor linked</div>`;

      poly.bindPopup(`
        <div style="font-family:Segoe UI,sans-serif;min-width:160px">
          <div style="font-weight:800;font-size:1rem;color:#1a3c5e;margin-bottom:3px">${w.name}</div>
          <div style="font-size:0.82rem;color:#555">Score: <strong>${w.score}/100</strong></div>
          <div style="margin-top:4px;padding:2px 8px;border-radius:4px;display:inline-block;font-size:0.72rem;font-weight:700;background:${scoreColor(w.score)};color:#fff">${riskLabel}</div>
          ${w.source === "custom" ? `<div style="font-size:0.7rem;color:#aaa;margin-top:3px">Custom &mdash; by ${w.created_by}</div>` : ""}
          ${liveHtml}
        </div>`);

      poly.on("mouseover", () => poly.setStyle({ fillOpacity: 0.65, weight: 4 }));
      poly.on("mouseout",  () => poly.setStyle({ fillOpacity: hasLive ? 0.45 : 0.3, weight: hasLive ? 3 : 2 }));
      wardLayerRef.current.addLayer(poly);
    });
  }, []);

  useEffect(() => { loadWards(); loadSensors(); }, [loadWards, loadSensors]);
  useEffect(() => {
    const t = setInterval(() => { loadWards(); loadSensors(); }, 8000);
    return () => clearInterval(t);
  }, [loadWards, loadSensors]);
  useEffect(() => { renderWards(wards); }, [wards, renderWards]);

  useEffect(() => {
    if (mapInstance.current) return;
    mapInstance.current = L.map(mapRef.current, { zoomControl: true }).setView([25.46, 81.85], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors", maxZoom: 18,
    }).addTo(mapInstance.current);
    wardLayerRef.current = L.layerGroup().addTo(mapInstance.current);
    drawLayerRef.current = L.layerGroup().addTo(mapInstance.current);
    return () => { mapInstance.current?.remove(); mapInstance.current = null; };
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!mapInstance.current) return;
    const onClick = (e) => {
      if (!drawing) return;
      const { lat, lng } = e.latlng;
      drawPoints.current = [...drawPoints.current, [lng, lat]];
      drawLayerRef.current.clearLayers();
      drawPoints.current.forEach(([plng, plat]) => {
        drawLayerRef.current.addLayer(L.circleMarker([plat, plng], {
          radius: 5, color: "#e67e22", fillColor: "#e67e22", fillOpacity: 1, weight: 2,
        }));
      });
      if (drawPoints.current.length > 1) {
        drawLayerRef.current.addLayer(L.polyline(
          drawPoints.current.map(([plng, plat]) => [plat, plng]),
          { color: "#e67e22", weight: 2, dashArray: "5 4" }
        ));
      }
    };
    mapInstance.current.on("click", onClick);
    return () => mapInstance.current?.off("click", onClick);
  }, [drawing]);

  const startDrawing = () => {
    drawPoints.current = [];
    drawLayerRef.current?.clearLayers();
    setDrawnCoords([]); setDrawing(true); setShowForm(false); setError(""); setSuccess("");
    if (mapInstance.current) mapInstance.current.getContainer().style.cursor = "crosshair";
  };

  const finishDrawing = () => {
    if (drawPoints.current.length < 3) { setError("Need at least 3 points."); return; }
    setDrawnCoords([...drawPoints.current]);
    setDrawing(false); setShowForm(true); setError("");
    if (mapInstance.current) mapInstance.current.getContainer().style.cursor = "";
    drawLayerRef.current?.clearLayers();
    const coords = [...drawPoints.current, drawPoints.current[0]];
    drawLayerRef.current?.addLayer(L.polygon(
      coords.map(([lng, lat]) => [lat, lng]),
      { color: "#e67e22", fillColor: "#e67e22", fillOpacity: 0.2, weight: 2, dashArray: "6 3" }
    ));
  };

  const cancelDrawing = () => {
    drawPoints.current = [];
    drawLayerRef.current?.clearLayers();
    setDrawing(false); setDrawnCoords([]); setShowForm(false); setError("");
    if (mapInstance.current) mapInstance.current.getContainer().style.cursor = "";
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(""); setSuccess("");
    if (!form.name.trim()) { setError("Division name is required"); return; }
    if (editId) {
      setLoading(true);
      try {
        await updateWard(editId, { division: form.name.trim() }, admin.token);
        setSuccess(`Division "${form.name}" updated.`);
        setEditId(null); setForm(EMPTY_FORM); setShowForm(false); loadWards();
      } catch (err) { setError(err.message || "Update failed"); }
      finally { setLoading(false); }
    } else {
      if (drawnCoords.length < 3) { setError("Draw the division boundary on the map first"); return; }
      setLoading(true);
      try {
        await createWard({ division: form.name.trim(), coordinates: drawnCoords }, admin.token);
        setSuccess(`Division "${form.name}" created.`);
        setForm(EMPTY_FORM); setDrawnCoords([]); setShowForm(false);
        drawLayerRef.current?.clearLayers(); loadWards();
      } catch (err) { setError(err.message || "Create failed"); }
      finally { setLoading(false); }
    }
  };

  const startEdit = (w) => {
    setEditId(w.id); setForm({ name: w.name });
    setShowForm(true); setDrawing(false); setError(""); setSuccess("");
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Delete division "${name}"?`)) return;
    try { await deleteWard(id, admin.token); loadWards(); }
    catch (err) { setError(err.message || "Delete failed"); }
  };

  const customWards    = wards.filter(w => w.source === "custom");
  const linkedSensors  = sensors.filter(s => s.division);

  return (
    <div style={st.wrap}>
      <div style={st.topRow}>
        <div>
          <span style={st.count}>{wards.length} divisions</span>
          <span style={st.hint}> &mdash; {customWards.length} custom &mdash; {linkedSensors.length} sensor{linkedSensors.length !== 1 ? "s" : ""} linked</span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {!drawing && !showForm && (
            <button style={st.drawBtn} onClick={startDrawing}>Add New Division</button>
          )}
          {drawing && (
            <>
              <button style={st.finishBtn} onClick={finishDrawing}>Finish ({drawPoints.current.length} pts)</button>
              <button style={st.cancelBtn} onClick={cancelDrawing}>Cancel</button>
            </>
          )}
        </div>
      </div>

      {drawing && (
        <div style={st.drawHint}>Click on the map to place polygon points. Need at least 3, then click "Finish".</div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} style={st.form}>
          <div style={st.formTitle}>
            {editId ? "Edit Division" : `New Division (${drawnCoords.length} points drawn)`}
          </div>
          <div style={st.field}>
            <label style={st.label}>Division Name *</label>
            <input style={st.input} value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="e.g. Naini - Civil Lines" autoFocus required />
          </div>
          {error   && <p style={st.error}>{error}</p>}
          {success && <p style={st.ok}>{success}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button style={st.saveBtn} type="submit" disabled={loading}>
              {loading ? "Saving..." : editId ? "Update Division" : "Create Division"}
            </button>
            <button style={st.cancelBtn2} type="button" onClick={() => {
              setShowForm(false); setEditId(null); setForm(EMPTY_FORM);
              setDrawnCoords([]); drawLayerRef.current?.clearLayers(); setError("");
            }}>Cancel</button>
          </div>
        </form>
      )}

      <div ref={mapRef} style={{ height: 440, borderRadius: 10, overflow: "hidden", border: "1px solid #dde3ea", marginBottom: 14 }} />

      <div style={st.legend}>
        <span style={st.legendTitle}>Score:</span>
        {[["#e74c3c","<35"],["#e67e22","35-49"],["#f1c40f","50-69"],["#27ae60","70+"]].map(([c,l]) => (
          <span key={l} style={{ display:"flex", alignItems:"center", gap:3 }}>
            <span style={{ ...st.dot, background: c }} />{l}
          </span>
        ))}
        <span style={st.legendSep}>|</span>
        <span style={st.legendTitle}>Live sensor:</span>
        {[["#c0392b","≥45cm FLOOD"],["#e67e22","≥35cm DANGER"],["#f1c40f","≥25cm ELEVATED"],["#2471a3","≥15cm WATCH"],["#27ae60","Normal"]].map(([c,l]) => (
          <span key={l} style={{ display:"flex", alignItems:"center", gap:3 }}>
            <span style={{ ...st.dot, background: c }} />{l}
          </span>
        ))}
      </div>

      {linkedSensors.length > 0 && (
        <div style={st.sensorInfo}>
          <span style={{ fontWeight: 700, fontSize: "0.8rem", color: "#1a3c5e" }}>Linked Sensors:</span>
          {linkedSensors.map(s => {
            const wl    = s.latest_reading?.water_level;
            const color = waterLevelColor(wl) || "#aaa";
            return (
              <span key={s.id} style={{ ...st.sensorTag, borderColor: color }}>
                <span style={{ ...st.sensorDot, background: color }} />
                {s.name} &rarr; <strong>{s.division}</strong>
                {wl != null ? ` &mdash; ${wl}cm` : " &mdash; no data"}
              </span>
            );
          })}
        </div>
      )}

      {customWards.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={st.listTitle}>Custom Divisions</div>
          <div style={st.list}>
            {customWards.map(w => {
              const color   = wardDisplayColor(w);
              const hasLive = w.live_water_level !== null;
              return (
                <div key={w.id} style={{ ...st.row, borderLeft: `4px solid ${color}` }}>
                  <div style={st.rowLeft}>
                    <div>
                      <div style={st.wardName}>{w.name}</div>
                      <div style={st.wardMeta}>
                        <span style={{ ...st.autoScorePill, background: zoneTypeColor(w.zone_type) }}>
                          {w.auto_score !== null ? w.auto_score.toFixed(1) : "No data"}
                        </span>
                        <span style={{ ...st.zoneTypePill, background: zoneTypeColor(w.zone_type) }}>
                          {w.zone_type || "Unknown"}
                        </span>
                        {hasLive && (
                          <span style={{ ...st.livePill, background: color }}>
                            {w.live_water_level}cm &mdash; {waterLevelLabel(w.live_water_level)}
                          </span>
                        )}
                        <span style={st.metaText}>
                          {w.active_sensor_count}/{w.sensor_count} sensors &middot; by {w.created_by}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    <button style={st.editBtn} onClick={() => startEdit(w)}>Edit</button>
                    <button style={st.delBtn}  onClick={() => handleDelete(w.id, w.name)}>Delete</button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const st = {
  wrap:         { background: "#fff", borderRadius: 10, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.07)" },
  topRow:       { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, flexWrap: "wrap", gap: 8 },
  count:        { fontSize: "0.82rem", color: "#555", fontWeight: 700 },
  hint:         { fontSize: "0.75rem", color: "#aaa" },
  drawBtn:      { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 16px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  finishBtn:    { background: "#27ae60", color: "#fff", border: "none", borderRadius: 6, padding: "7px 16px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  cancelBtn:    { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 6, padding: "7px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  drawHint:     { background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 7, padding: "8px 14px", fontSize: "0.82rem", color: "#7d5a00", marginBottom: 10 },
  form:         { background: "#f7f9fc", borderRadius: 8, padding: "14px 16px", marginBottom: 14, border: "1px solid #dde3ea" },
  formTitle:    { fontWeight: 700, color: "#1a3c5e", marginBottom: 12, fontSize: "0.9rem" },
  field:        { marginBottom: 10 },
  label:        { display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#555", marginBottom: 3 },
  input:        { width: "100%", padding: "7px 10px", borderRadius: 6, border: "1px solid #ccc", fontSize: "0.88rem", boxSizing: "border-box", outline: "none" },
  error:        { color: "#c0392b", fontSize: "0.8rem", margin: "6px 0" },
  ok:           { color: "#27ae60", fontSize: "0.8rem", margin: "6px 0" },
  saveBtn:      { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 18px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  cancelBtn2:   { background: "none", color: "#666", border: "1px solid #ccc", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontSize: "0.85rem" },
  legend:       { display: "flex", alignItems: "center", gap: 6, fontSize: "0.72rem", color: "#666", flexWrap: "wrap", marginBottom: 8, padding: "8px 10px", background: "#f7f9fc", borderRadius: 7 },
  legendTitle:  { fontWeight: 700, color: "#555", marginRight: 2 },
  legendSep:    { color: "#ccc", margin: "0 4px" },
  dot:          { display: "inline-block", width: 10, height: 10, borderRadius: "50%", flexShrink: 0 },
  sensorInfo:   { display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center", marginBottom: 10, padding: "8px 10px", background: "#f0f4f8", borderRadius: 7 },
  sensorTag:    { display: "flex", alignItems: "center", gap: 5, fontSize: "0.75rem", color: "#333", background: "#fff", border: "1.5px solid #ccc", borderRadius: 5, padding: "2px 8px" },
  sensorDot:    { width: 8, height: 8, borderRadius: "50%", flexShrink: 0 },
  listTitle:    { fontSize: "0.8rem", fontWeight: 700, color: "#888", marginBottom: 6, textTransform: "uppercase", letterSpacing: "0.05em" },
  list:         { display: "flex", flexDirection: "column", gap: 7 },
  row:          { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", borderRadius: 8, border: "1px solid #eef0f4", background: "#fafbfc" },
  rowLeft:      { display: "flex", alignItems: "center", gap: 10 },
  wardName:     { fontWeight: 700, fontSize: "0.9rem", color: "#1a3c5e" },
  wardMeta:     { display: "flex", gap: 6, alignItems: "center", marginTop: 3, flexWrap: "wrap" },
  autoScorePill:{ color: "#fff", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  zoneTypePill: { color: "#fff", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  livePill:     { color: "#fff", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  metaText:     { fontSize: "0.72rem", color: "#aaa" },
  editBtn:      { background: "#2471a3", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
  delBtn:       { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
};
