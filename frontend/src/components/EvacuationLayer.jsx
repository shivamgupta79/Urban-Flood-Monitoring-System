/**
 * EvacuationLayer
 * Renders evacuation routes on a Leaflet map instance.
 *
 * Props:
 *   mapInstance  — Leaflet map ref.current
 *   visible      — bool, whether to show the layer
 *   routes       — GeoJSON FeatureCollection from /evacuation/routes
 */
import { useEffect, useRef } from "react";
import L from "leaflet";

// Inject dash-animation CSS once
let _cssInjected = false;
function injectRouteCSS() {
  if (_cssInjected) return;
  _cssInjected = true;
  const style = document.createElement("style");
  style.textContent = `
    @keyframes dashMove {
      to { stroke-dashoffset: -20; }
    }
    .evac-route-active {
      animation: dashMove 0.6s linear infinite;
    }
  `;
  document.head.appendChild(style);
}

function assemblyIcon(active) {
  const bg    = active ? "#e74c3c" : "#2471a3";
  const emoji = active ? "🏕️" : "🏕️";
  return L.divIcon({
    className: "",
    html: `<div style="
      width:32px;height:32px;border-radius:50%;
      background:${bg};border:3px solid #fff;
      display:flex;align-items:center;justify-content:center;
      font-size:14px;box-shadow:0 2px 8px rgba(0,0,0,0.4);
      cursor:pointer;
    ">${emoji}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -20],
  });
}

export default function EvacuationLayer({ mapInstance, visible, routes }) {
  const layerRef = useRef(null);

  useEffect(() => {
    injectRouteCSS();
  }, []);

  useEffect(() => {
    if (!mapInstance) return;

    // Ensure layer group exists and is added to the map
    if (!layerRef.current) {
      layerRef.current = L.layerGroup().addTo(mapInstance);
    }

    // Always clear first
    layerRef.current.clearLayers();

    if (!visible || !routes?.features?.length) return;
    routes.features.forEach(feature => {
      const p      = feature.properties;
      const active = p.active;
      const color  = active ? "#e74c3c" : "#2471a3";
      const weight = active ? 5 : 3;
      const dash   = active ? "10 6" : "8 8";

      // ── Route line ──────────────────────────────────────────────
      const line = L.geoJSON(feature, {
        style: {
          color,
          weight,
          opacity: active ? 0.95 : 0.55,
          dashArray: dash,
          lineCap: "round",
          lineJoin: "round",
          className: active ? "evac-route-active" : "",
        },
      });

      const triggeredHtml = active && p.triggered_by?.length
        ? `<div style="margin-top:6px;font-size:0.72rem;color:#e74c3c;font-weight:700">
             ⚠️ Triggered by: ${p.triggered_by.map(t =>
               t.charAt(0).toUpperCase() + t.slice(1)
             ).join(", ")}
           </div>`
        : "";

      const capacityColor = p.capacity === "High" ? "#27ae60" : "#e67e22";

      line.bindPopup(`
        <div style="font-family:Segoe UI,sans-serif;min-width:220px;max-width:280px">
          <div style="display:flex;align-items:center;gap:7px;margin-bottom:6px">
            <span style="font-size:1.1rem">${active ? "🚨" : "🟢"}</span>
            <div style="font-weight:800;font-size:0.92rem;color:#1a3c5e">${p.name}</div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
            <span style="padding:2px 8px;border-radius:4px;font-size:0.68rem;font-weight:700;
              background:${active ? "#e74c3c" : "#27ae60"};color:#fff">
              ${active ? "ACTIVE — EVACUATE NOW" : "STANDBY"}
            </span>
            <span style="padding:2px 8px;border-radius:4px;font-size:0.68rem;font-weight:700;
              background:${capacityColor};color:#fff">
              ${p.capacity} Capacity
            </span>
          </div>
          <div style="font-size:0.78rem;color:#555;margin-bottom:4px">
            📍 <strong>${p.from}</strong> → <strong>${p.to}</strong>
          </div>
          <div style="font-size:0.75rem;color:#777;margin-bottom:4px">${p.description}</div>
          <div style="font-size:0.72rem;color:#888">
            📏 Distance: <strong>${p.distance_km} km</strong>
          </div>
          <div style="margin-top:6px;padding:6px 8px;background:#f0f4f8;border-radius:5px;font-size:0.72rem">
            🏕️ <strong>Assembly Point:</strong><br/>
            ${p.assembly_point}
          </div>
          ${triggeredHtml}
        </div>
      `, { maxWidth: 300 });

      layerRef.current.addLayer(line);

      // ── Assembly point marker ────────────────────────────────────
      if (p.assembly_lat && p.assembly_lng) {
        const marker = L.marker([p.assembly_lat, p.assembly_lng], {
          icon: assemblyIcon(active),
          zIndexOffset: 500,
        });
        marker.bindPopup(`
          <div style="font-family:Segoe UI,sans-serif;min-width:180px">
            <div style="font-weight:800;color:#1a3c5e;margin-bottom:4px">🏕️ Assembly Point</div>
            <div style="font-size:0.82rem;color:#333">${p.assembly_point}</div>
            <div style="font-size:0.72rem;color:#888;margin-top:4px">
              Route: ${p.name}
            </div>
            <div style="margin-top:6px">
              <span style="padding:2px 8px;border-radius:4px;font-size:0.68rem;font-weight:700;
                background:${active ? "#e74c3c" : "#27ae60"};color:#fff">
                ${active ? "ACTIVE" : "STANDBY"}
              </span>
            </div>
          </div>
        `);
        layerRef.current.addLayer(marker);
      }
    });

    return () => {
      if (layerRef.current) {
        layerRef.current.clearLayers();
      }
    };
  }, [mapInstance, visible, routes]);

  return null;
}
