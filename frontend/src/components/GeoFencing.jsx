import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { getWardsLive } from "../services/api";

function riskColor(score) {
  if (score < 35) return "#e74c3c";
  if (score < 50) return "#e67e22";
  if (score < 70) return "#f1c40f";
  return "#27ae60";
}

const ZONE_COLORS = ["#e74c3c","#e67e22","#3498db","#9b59b6","#1abc9c","#f39c12","#2ecc71"];
function zoneColor(idx) { return ZONE_COLORS[idx % ZONE_COLORS.length]; }

// Detect if a zone is an old axis-aligned rectangle (4 or 5 points, all right angles)
function isOldRectangle(coords) {
  const pts = coords.length === 5 ? coords.slice(0, 4) : coords;
  if (pts.length !== 4) return false;
  const lngs = pts.map(p => p[0]);
  const lats = pts.map(p => p[1]);
  const uniqueLngs = new Set(lngs.map(v => v.toFixed(6))).size;
  const uniqueLats = new Set(lats.map(v => v.toFixed(6))).size;
  return uniqueLngs === 2 && uniqueLats === 2;
}

function loadZones() {
  try {
    const raw = JSON.parse(localStorage.getItem("geo_poly_zones") || "[]");
    // Filter out old rectangular zones from before the polygon rewrite
    return raw.filter(z => z.coords && !isOldRectangle(z.coords));
  } catch { return []; }
}
function saveZones(z) { localStorage.setItem("geo_poly_zones", JSON.stringify(z)); }

// Parse a "lat,lng" string into [lng, lat] pair
function parseLatLng(str) {
  const parts = str.trim().split(/[\s,]+/);
  if (parts.length < 2) return null;
  const lat = parseFloat(parts[0]);
  const lng = parseFloat(parts[1]);
  if (isNaN(lat) || isNaN(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return [lng, lat]; // stored as [lng, lat]
}

export default function GeoFencing() {
  const mapRef    = useRef(null);
  const mapInst   = useRef(null);
  const zoneLayer = useRef(null);
  const drawLayer = useRef(null);
  const drawPts   = useRef([]);

  const [zones,        setZones]        = useState(loadZones);
  const [drawing,      setDrawing]      = useState(false);
  const [ptCount,      setPtCount]      = useState(0);
  const [showForm,     setShowForm]     = useState(false);
  const [pendingCoords,setPendingCoords]= useState([]);
  const [zoneName,     setZoneName]     = useState("");
  const [zoneNote,     setZoneNote]     = useState("");
  const [editIdx,      setEditIdx]      = useState(null);
  const [error,        setError]        = useState("");

  // Manual input mode
  const [manualMode,   setManualMode]   = useState(false);
  const [manualRows,   setManualRows]   = useState([{ id: 0, val: "" }]);
  const [manualIdSeq,  setManualIdSeq]  = useState(1);

  // ── Render saved zones ──────────────────────────────────────────────────────
  const renderZones = (zoneList) => {
    if (!zoneLayer.current) return;
    zoneLayer.current.clearLayers();
    zoneList.forEach((zone, idx) => {
      const color = zoneColor(idx);
      const latlngs = zone.coords.map(([lng, lat]) => [lat, lng]);
      const poly = L.polygon(latlngs, {
        color, weight: 2.5, fillColor: color, fillOpacity: 0.18,
      });
      poly.bindPopup(`
        <div style="font-family:Segoe UI,sans-serif;min-width:150px">
          <div style="font-weight:800;font-size:0.95rem;color:#1a3c5e;margin-bottom:3px">${zone.name}</div>
          ${zone.note ? `<div style="font-size:0.78rem;color:#666;margin-bottom:4px">${zone.note}</div>` : ""}
          <div style="font-size:0.7rem;color:#aaa">${zone.coords.length} points</div>
        </div>
      `);
      poly.on("mouseover", () => poly.setStyle({ fillOpacity: 0.38, weight: 3.5 }));
      poly.on("mouseout",  () => poly.setStyle({ fillOpacity: 0.18, weight: 2.5 }));
      zoneLayer.current.addLayer(poly);
    });
  };

  // ── Init map ────────────────────────────────────────────────────────────────
  useEffect(() => {
    if (mapInst.current) return;
    mapInst.current = L.map(mapRef.current, { zoomControl: true }).setView([25.46, 81.85], 12);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap contributors", maxZoom: 18,
    }).addTo(mapInst.current);

    getWardsLive().then(data => {
      L.geoJSON(data, {
        style: f => ({
          color: riskColor(f.properties.score), weight: 1.5,
          fillColor: riskColor(f.properties.score), fillOpacity: 0.12,
        }),
        onEachFeature: (f, layer) => {
          layer.bindTooltip(f.properties.division || "", { permanent: false, direction: "center" });
        },
      }).addTo(mapInst.current);
    }).catch(() => {});

    zoneLayer.current = L.layerGroup().addTo(mapInst.current);
    drawLayer.current = L.layerGroup().addTo(mapInst.current);
    renderZones(loadZones());

    return () => { mapInst.current?.remove(); mapInst.current = null; };
  }, []); // eslint-disable-line

  // ── Map click handler ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!mapInst.current) return;
    const onClick = (e) => {
      if (!drawing) return;
      const { lat, lng } = e.latlng;
      drawPts.current = [...drawPts.current, [lng, lat]];
      setPtCount(drawPts.current.length);
      redrawPreview();
    };
    mapInst.current.on("click", onClick);
    return () => mapInst.current?.off("click", onClick);
  }, [drawing]); // eslint-disable-line

  useEffect(() => { renderZones(zones); }, [zones]); // eslint-disable-line

  const redrawPreview = (pts) => {
    const points = pts || drawPts.current;
    drawLayer.current.clearLayers();
    points.forEach(([plng, plat]) => {
      drawLayer.current.addLayer(L.circleMarker([plat, plng], {
        radius: 5, color: "#e67e22", fillColor: "#e67e22", fillOpacity: 1, weight: 2,
      }));
    });
    if (points.length > 1) {
      drawLayer.current.addLayer(L.polyline(
        points.map(([plng, plat]) => [plat, plng]),
        { color: "#e67e22", weight: 2, dashArray: "5 4" }
      ));
    }
  };

  // ── Draw controls ───────────────────────────────────────────────────────────
  const startDraw = () => {
    drawPts.current = [];
    drawLayer.current?.clearLayers();
    setPtCount(0); setDrawing(true); setShowForm(false);
    setManualMode(false); setError("");
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "crosshair";
  };

  const finishDraw = () => {
    if (drawPts.current.length < 3) { setError("Need at least 3 points to form a polygon."); return; }
    setPendingCoords([...drawPts.current]);
    setDrawing(false); setShowForm(true); setZoneName(""); setZoneNote(""); setError("");
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "";
    drawLayer.current?.clearLayers();
    const closed = [...drawPts.current, drawPts.current[0]];
    drawLayer.current?.addLayer(L.polygon(
      closed.map(([lng, lat]) => [lat, lng]),
      { color: "#e67e22", fillColor: "#e67e22", fillOpacity: 0.2, weight: 2, dashArray: "6 3" }
    ));
  };

  const cancelDraw = () => {
    drawPts.current = [];
    drawLayer.current?.clearLayers();
    setDrawing(false); setPtCount(0); setShowForm(false); setError("");
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "";
  };

  const undoPoint = () => {
    if (drawPts.current.length === 0) return;
    drawPts.current = drawPts.current.slice(0, -1);
    setPtCount(drawPts.current.length);
    redrawPreview();
  };

  // ── Manual input controls ───────────────────────────────────────────────────
  const startManual = () => {
    setManualMode(true); setDrawing(false); setShowForm(false);
    setManualRows([{ id: 0, val: "" }, { id: 1, val: "" }, { id: 2, val: "" }]);
    setManualIdSeq(3); setError("");
    drawLayer.current?.clearLayers();
    if (mapInst.current) mapInst.current.getContainer().style.cursor = "";
  };

  const cancelManual = () => {
    setManualMode(false); setError("");
    drawLayer.current?.clearLayers();
  };

  const updateManualRow = (id, val) => {
    setManualRows(rows => rows.map(r => r.id === id ? { ...r, val } : r));
    // Live preview on map
    const updated = manualRows.map(r => r.id === id ? { ...r, val } : r);
    const pts = updated.map(r => parseLatLng(r.val)).filter(Boolean);
    if (pts.length >= 2) redrawPreview(pts);
  };

  const addManualRow = () => {
    setManualRows(rows => [...rows, { id: manualIdSeq, val: "" }]);
    setManualIdSeq(s => s + 1);
  };

  const removeManualRow = (id) => {
    setManualRows(rows => rows.filter(r => r.id !== id));
  };

  const confirmManual = () => {
    const pts = manualRows.map(r => parseLatLng(r.val)).filter(Boolean);
    if (pts.length < 3) { setError("Enter at least 3 valid lat,lng points."); return; }
    setPendingCoords(pts);
    setManualMode(false); setShowForm(true); setZoneName(""); setZoneNote(""); setError("");
    drawLayer.current?.clearLayers();
    const closed = [...pts, pts[0]];
    drawLayer.current?.addLayer(L.polygon(
      closed.map(([lng, lat]) => [lat, lng]),
      { color: "#e67e22", fillColor: "#e67e22", fillOpacity: 0.2, weight: 2, dashArray: "6 3" }
    ));
    // Fit map to polygon
    if (mapInst.current) {
      const latlngs = pts.map(([lng, lat]) => [lat, lng]);
      mapInst.current.fitBounds(L.latLngBounds(latlngs), { padding: [30, 30] });
    }
  };

  // ── Save zone ───────────────────────────────────────────────────────────────
  const handleSave = (e) => {
    e.preventDefault();
    if (!zoneName.trim()) { setError("Zone name is required"); return; }
    const zone = { name: zoneName.trim(), note: zoneNote.trim(), coords: pendingCoords };
    let updated;
    if (editIdx !== null) {
      updated = zones.map((z, i) => i === editIdx ? zone : z);
      setEditIdx(null);
    } else {
      updated = [...zones, zone];
    }
    saveZones(updated);
    setZones(updated);
    drawLayer.current?.clearLayers();
    setPendingCoords([]); setShowForm(false); setZoneName(""); setZoneNote(""); setError("");
  };

  const startEdit = (idx) => {
    const z = zones[idx];
    setPendingCoords(z.coords);
    setZoneName(z.name); setZoneNote(z.note || "");
    setEditIdx(idx); setShowForm(true); setDrawing(false); setManualMode(false); setError("");
    drawLayer.current?.clearLayers();
    drawLayer.current?.addLayer(L.polygon(
      z.coords.map(([lng, lat]) => [lat, lng]),
      { color: "#e67e22", fillColor: "#e67e22", fillOpacity: 0.2, weight: 2, dashArray: "6 3" }
    ));
  };

  const deleteZone = (idx) => {
    if (!window.confirm(`Delete zone "${zones[idx].name}"?`)) return;
    const updated = zones.filter((_, i) => i !== idx);
    saveZones(updated); setZones(updated);
  };

  const clearAllZones = () => {
    if (!window.confirm("Delete all zones? This cannot be undone.")) return;
    saveZones([]); setZones([]);
    drawLayer.current?.clearLayers();
  };

  return (
    <div style={g.wrap}>

      {/* Toolbar */}
      <div style={g.toolbar}>
        <div style={g.toolLeft}>
          <span style={g.count}>{zones.length} zone{zones.length !== 1 ? "s" : ""}</span>
          {drawing && <span style={g.hint}> — click map to add points ({ptCount} so far)</span>}
          {manualMode && <span style={g.hint}> — enter coordinates manually</span>}
          {!drawing && !showForm && !manualMode && <span style={g.hint}> — draw or manually add polygon blocks</span>}
        </div>
        <div style={g.toolRight}>
          {!drawing && !showForm && !manualMode && (
            <>
              <button style={g.drawBtn} onClick={startDraw}>Draw on Map</button>
              <button style={g.manualBtn} onClick={startManual}>Manual Add</button>
              {zones.length > 0 && (
                <button style={g.clearBtn} onClick={clearAllZones}>Clear All</button>
              )}
            </>
          )}
          {drawing && (
            <>
              <button style={g.undoBtn} onClick={undoPoint} disabled={ptCount === 0}>Undo</button>
              <button style={g.finishBtn} onClick={finishDraw} disabled={ptCount < 3}>Finish ({ptCount} pts)</button>
              <button style={g.cancelBtn} onClick={cancelDraw}>Cancel</button>
            </>
          )}
        </div>
      </div>

      {/* Drawing hint */}
      {drawing && (
        <div style={g.drawHint}>
          Click on the map to place polygon points. Need at least 3, then click "Finish".
        </div>
      )}

      {/* Manual coordinate input */}
      {manualMode && (
        <div style={g.manualBox}>
          <div style={g.manualTitle}>Enter Coordinates Manually</div>
          <div style={g.manualSubtitle}>Enter each point as <strong>lat, lng</strong> (e.g. 25.4620, 81.8463)</div>
          <div style={g.manualRows}>
            {manualRows.map((row, i) => (
              <div key={row.id} style={g.manualRow}>
                <span style={g.manualNum}>{i + 1}</span>
                <input
                  style={g.manualInput}
                  value={row.val}
                  onChange={e => updateManualRow(row.id, e.target.value)}
                  placeholder="25.4620, 81.8463"
                  autoFocus={i === 0}
                />
                <span style={{ fontSize: "0.72rem", color: parseLatLng(row.val) ? "#27ae60" : "#ccc", minWidth: 14 }}>
                  {parseLatLng(row.val) ? "✓" : ""}
                </span>
                {manualRows.length > 3 && (
                  <button style={g.removeRowBtn} onClick={() => removeManualRow(row.id)}>×</button>
                )}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button style={g.addRowBtn} onClick={addManualRow}>+ Add Point</button>
            <button style={g.finishBtn} onClick={confirmManual}>
              Confirm ({manualRows.filter(r => parseLatLng(r.val)).length} valid pts)
            </button>
            <button style={g.cancelBtn} onClick={cancelManual}>Cancel</button>
          </div>
          {error && <p style={g.error}>{error}</p>}
        </div>
      )}

      {/* Name form (after drawing or manual input) */}
      {showForm && (
        <form onSubmit={handleSave} style={g.form}>
          <div style={g.formTitle}>
            {editIdx !== null ? "Edit Zone" : `Name this block (${pendingCoords.length} points)`}
          </div>
          <div style={g.grid2}>
            <div style={g.field}>
              <label style={g.label}>Zone Name *</label>
              <input style={g.input} value={zoneName} autoFocus required
                onChange={e => setZoneName(e.target.value)}
                placeholder="e.g. Flood Zone A" />
            </div>
            <div style={g.field}>
              <label style={g.label}>Notes (optional)</label>
              <input style={g.input} value={zoneNote}
                onChange={e => setZoneNote(e.target.value)}
                placeholder="e.g. High risk residential area" />
            </div>
          </div>
          {error && <p style={g.error}>{error}</p>}
          <div style={{ display: "flex", gap: 8 }}>
            <button style={g.saveBtn} type="submit">
              {editIdx !== null ? "Update Zone" : "Save Zone"}
            </button>
            <button style={g.cancelBtn2} type="button" onClick={() => {
              setShowForm(false); setEditIdx(null); setPendingCoords([]);
              drawLayer.current?.clearLayers(); setError("");
            }}>Cancel</button>
          </div>
        </form>
      )}

      {/* Map */}
      <div ref={mapRef} style={g.map} />

      {/* Legend */}
      <div style={g.legend}>
        <span style={g.legendTitle}>Ward risk:</span>
        {[["#e74c3c","High"],["#e67e22","Med"],["#f1c40f","Low"],["#27ae60","Safe"]].map(([c,l]) => (
          <span key={l} style={{ display:"flex", alignItems:"center", gap:3, fontSize:"0.72rem", color:"#666" }}>
            <span style={{ width:10, height:10, borderRadius:"50%", background:c, display:"inline-block" }} />{l}
          </span>
        ))}
      </div>

      {/* Zone list */}
      {zones.length === 0 ? (
        <div style={g.empty}>No zones yet. Click "Draw on Map" or "Manual Add" to create a polygon block.</div>
      ) : (
        <div style={g.list}>
          {zones.map((zone, idx) => (
            <div key={idx} style={{ ...g.row, borderLeft: `4px solid ${zoneColor(idx)}` }}>
              <div style={g.rowLeft}>
                <span style={{ ...g.colorDot, background: zoneColor(idx) }} />
                <div>
                  <div style={g.zoneName}>{zone.name}</div>
                  <div style={g.zoneMeta}>
                    <span style={g.tag}>{zone.coords.length} pts</span>
                    {zone.note && <span style={g.note}>{zone.note}</span>}
                  </div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 6 }}>
                <button style={g.editBtn} onClick={() => startEdit(idx)}>Edit</button>
                <button style={g.delBtn}  onClick={() => deleteZone(idx)}>Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const g = {
  wrap: { background: "#fff", borderRadius: 10, padding: "16px 18px", boxShadow: "0 2px 8px rgba(0,0,0,0.07)" },
  toolbar: { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 },
  toolLeft: { display: "flex", alignItems: "center", gap: 0 },
  toolRight: { display: "flex", gap: 7 },
  count: { fontSize: "0.82rem", color: "#555", fontWeight: 700 },
  hint: { fontSize: "0.75rem", color: "#aaa" },
  drawBtn: { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  manualBtn: { background: "#2471a3", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  clearBtn: { background: "none", color: "#e74c3c", border: "1px solid #e74c3c", borderRadius: 6, padding: "7px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.82rem" },
  undoBtn: { background: "#7f8c8d", color: "#fff", border: "none", borderRadius: 6, padding: "7px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.82rem" },
  finishBtn: { background: "#27ae60", color: "#fff", border: "none", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  cancelBtn: { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 6, padding: "7px 12px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  drawHint: { background: "#fff8e1", border: "1px solid #ffe082", borderRadius: 7, padding: "8px 14px", fontSize: "0.82rem", color: "#7d5a00", marginBottom: 10 },
  manualBox: { background: "#f0f4f8", border: "1px solid #dde3ea", borderRadius: 8, padding: "14px 16px", marginBottom: 14 },
  manualTitle: { fontWeight: 700, color: "#1a3c5e", fontSize: "0.9rem", marginBottom: 4 },
  manualSubtitle: { fontSize: "0.75rem", color: "#888", marginBottom: 10 },
  manualRows: { display: "flex", flexDirection: "column", gap: 6 },
  manualRow: { display: "flex", alignItems: "center", gap: 7 },
  manualNum: { fontSize: "0.72rem", color: "#aaa", fontWeight: 700, minWidth: 16, textAlign: "right" },
  manualInput: { flex: 1, padding: "6px 10px", borderRadius: 6, border: "1px solid #ccc", fontSize: "0.85rem", outline: "none", fontFamily: "monospace" },
  removeRowBtn: { background: "none", border: "none", color: "#e74c3c", cursor: "pointer", fontSize: "1rem", fontWeight: 700, padding: "0 4px" },
  addRowBtn: { background: "none", border: "1px solid #2471a3", color: "#2471a3", borderRadius: 6, padding: "5px 12px", cursor: "pointer", fontSize: "0.82rem", fontWeight: 700 },
  form: { background: "#f7f9fc", borderRadius: 8, padding: "14px 16px", marginBottom: 14, border: "1px solid #dde3ea" },
  formTitle: { fontWeight: 700, color: "#1a3c5e", marginBottom: 12, fontSize: "0.9rem" },
  grid2: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 14px" },
  field: { marginBottom: 10 },
  label: { display: "block", fontSize: "0.78rem", fontWeight: 700, color: "#555", marginBottom: 3 },
  input: { width: "100%", padding: "7px 10px", borderRadius: 6, border: "1px solid #ccc", fontSize: "0.88rem", boxSizing: "border-box", outline: "none" },
  error: { color: "#c0392b", fontSize: "0.8rem", margin: "6px 0" },
  saveBtn: { background: "#1a3c5e", color: "#fff", border: "none", borderRadius: 6, padding: "7px 18px", cursor: "pointer", fontWeight: 700, fontSize: "0.85rem" },
  cancelBtn2: { background: "none", color: "#666", border: "1px solid #ccc", borderRadius: 6, padding: "7px 14px", cursor: "pointer", fontSize: "0.85rem" },
  map: { height: 440, borderRadius: 10, overflow: "hidden", border: "1px solid #dde3ea", marginBottom: 12 },
  legend: { display: "flex", alignItems: "center", gap: 8, fontSize: "0.72rem", color: "#666", flexWrap: "wrap", marginBottom: 10, padding: "6px 10px", background: "#f7f9fc", borderRadius: 7 },
  legendTitle: { fontWeight: 700, color: "#555", marginRight: 2 },
  empty: { color: "#aaa", fontSize: "0.88rem", padding: "12px 0", textAlign: "center" },
  list: { display: "flex", flexDirection: "column", gap: 8 },
  row: { display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderRadius: 8, border: "1px solid #eef0f4", background: "#fafbfc" },
  rowLeft: { display: "flex", alignItems: "center", gap: 10 },
  colorDot: { width: 12, height: 12, borderRadius: "50%", flexShrink: 0 },
  zoneName: { fontWeight: 700, fontSize: "0.9rem", color: "#1a3c5e" },
  zoneMeta: { display: "flex", gap: 6, flexWrap: "wrap", marginTop: 3, alignItems: "center" },
  tag: { background: "#e8f0fe", color: "#1a3c5e", borderRadius: 4, padding: "1px 7px", fontSize: "0.72rem", fontWeight: 700 },
  note: { fontSize: "0.72rem", color: "#888" },
  editBtn: { background: "#2471a3", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
  delBtn: { background: "#e74c3c", color: "#fff", border: "none", borderRadius: 5, padding: "4px 10px", cursor: "pointer", fontSize: "0.78rem", fontWeight: 700 },
};
