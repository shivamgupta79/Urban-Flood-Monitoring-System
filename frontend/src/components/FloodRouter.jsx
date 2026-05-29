/**
 * FloodRouter
 * Click anywhere on the map → checks if you're in a flood zone →
 * finds the nearest evacuation route → shows turn-by-turn guidance.
 *
 * Props:
 *   mapInstance   — Leaflet map ref.current
 *   wardsGeoJSON  — live GeoJSON FeatureCollection from /wards/live
 *   routes        — GeoJSON FeatureCollection from /evacuation/routes
 *   active        — bool, whether routing mode is on
 *   onToggle      — callback to toggle active state
 */
import { useEffect, useRef, useState } from "react";
import L from "leaflet";

// ── Geometry helpers ──────────────────────────────────────────────

// Point-in-polygon (ray casting) for GeoJSON Polygon / MultiPolygon
function pointInPolygon(point, polygon) {
  const [px, py] = point;
  const rings =
    polygon.type === "MultiPolygon"
      ? polygon.coordinates.flat(1)
      : polygon.coordinates;

  for (const ring of rings) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      const intersect =
        yi > py !== yj > py &&
        px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (intersect) inside = !inside;
    }
    if (inside) return true;
  }
  return false;
}

// Haversine distance in km between two [lat, lng] pairs
function haversine([lat1, lng1], [lat2, lng2]) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Nearest point on a LineString to a given [lat, lng]
function nearestPointOnLine(coords, userLatLng) {
  let minDist = Infinity;
  let nearest = coords[0];
  for (const [lng, lat] of coords) {
    const d = haversine(userLatLng, [lat, lng]);
    if (d < minDist) { minDist = d; nearest = [lat, lng]; }
  }
  return { point: nearest, dist: minDist };
}

// Cardinal bearing label
function bearingLabel(from, to) {
  const dLng = to[1] - from[1];
  const dLat = to[0] - from[0];
  const angle = (Math.atan2(dLng, dLat) * 180) / Math.PI;
  const norm = (angle + 360) % 360;
  const dirs = ["N","NE","E","SE","S","SW","W","NW"];
  return dirs[Math.round(norm / 45) % 8];
}

// Risk level from ward score
function riskLevel(score) {
  if (score < 35) return { label: "DANGER",    color: "#e74c3c" };
  if (score < 50) return { label: "HIGH RISK", color: "#e67e22" };
  if (score < 70) return { label: "MODERATE",  color: "#f1c40f" };
  return               { label: "SAFE",        color: "#27ae60" };
}

// ── User location pin icon ────────────────────────────────────────
function userIcon(inFlood) {
  const color = inFlood ? "#e74c3c" : "#2471a3";
  return L.divIcon({
    className: "",
    html: `<div style="position:relative;width:36px;height:36px">
      <div style="position:absolute;top:0;left:0;width:36px;height:36px;border-radius:50%;
        background:${color}22;animation:userPing 1.5s ease-out infinite"></div>
      <div style="position:absolute;top:4px;left:4px;width:28px;height:28px;border-radius:50%;
        background:${color};border:3px solid #fff;box-shadow:0 3px 12px rgba(0,0,0,0.4);
        display:flex;align-items:center;justify-content:center">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff"
          stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/>
          <circle cx="12" cy="10" r="3"/>
        </svg>
      </div>
    </div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -22],
  });
}

// Inject ping animation once
let _pingInjected = false;
function injectPingCSS() {
  if (_pingInjected) return;
  _pingInjected = true;
  const s = document.createElement("style");
  s.textContent = `
    @keyframes userPing {
      0%   { transform: scale(1);   opacity: 0.6; }
      100% { transform: scale(2.2); opacity: 0; }
    }
    @keyframes routePulse {
      0%,100% { opacity: 1; }
      50%      { opacity: 0.5; }
    }
  `;
  document.head.appendChild(s);
}

export default function FloodRouter({ mapInstance, wardsGeoJSON, routes, active, onToggle }) {
  const markerRef    = useRef(null);
  const routeLineRef = useRef(null);
  const layerRef     = useRef(null);
  const [result, setResult] = useState(null); // routing result panel data

  // Inject CSS once
  useEffect(() => { injectPingCSS(); }, []);

  // Ensure layer group exists
  useEffect(() => {
    if (!mapInstance) return;
    if (!layerRef.current) {
      layerRef.current = L.layerGroup().addTo(mapInstance);
    }
  }, [mapInstance]);

  // Handle map click when active
  useEffect(() => {
    if (!mapInstance) return;

    const handleClick = (e) => {
      if (!active) return;
      const { lat, lng } = e.latlng;
      analyzeLocation(lat, lng);
    };

    mapInstance.on("click", handleClick);
    // Change cursor when active
    if (active) {
      mapInstance.getContainer().style.cursor = "crosshair";
    } else {
      mapInstance.getContainer().style.cursor = "";
      clearLayers();
      setResult(null);
    }

    return () => {
      mapInstance.off("click", handleClick);
      mapInstance.getContainer().style.cursor = "";
    };
  }, [mapInstance, active, wardsGeoJSON, routes]);

  function clearLayers() {
    if (layerRef.current) layerRef.current.clearLayers();
    markerRef.current = null;
    routeLineRef.current = null;
  }

  function analyzeLocation(lat, lng) {
    clearLayers();

    // 1. Find which ward the user is in
    let userWard = null;
    if (wardsGeoJSON?.features) {
      for (const f of wardsGeoJSON.features) {
        if (f.geometry && pointInPolygon([lng, lat], f.geometry)) {
          userWard = f.properties;
          break;
        }
      }
    }

    const score = userWard?.score ?? userWard?.auto_score ?? 70;
    const risk  = riskLevel(score);
    const inFlood = score < 50;

    // 2. Place user marker
    const marker = L.marker([lat, lng], { icon: userIcon(inFlood), zIndexOffset: 2000 });
    layerRef.current.addLayer(marker);
    markerRef.current = marker;

    // 3. Find nearest evacuation route
    let bestRoute = null;
    let bestDist  = Infinity;
    let bestEntry = null;

    if (routes?.features) {
      for (const f of routes.features) {
        if (f.geometry?.type !== "LineString") continue;
        const { point, dist } = nearestPointOnLine(f.geometry.coordinates, [lat, lng]);
        if (dist < bestDist) {
          bestDist  = dist;
          bestRoute = f;
          bestEntry = point;
        }
      }
    }

    // 4. Draw route line from user to entry point of best route
    if (bestRoute && bestEntry) {
      const routeCoords = bestRoute.geometry.coordinates.map(([lng, lat]) => [lat, lng]);

      // Connector line: user → nearest point on route
      const connector = L.polyline([[lat, lng], bestEntry], {
        color: "#f39c12",
        weight: 3,
        dashArray: "6 5",
        opacity: 0.9,
      });
      layerRef.current.addLayer(connector);

      // Highlight the full evacuation route
      const routeLine = L.polyline(routeCoords, {
        color: bestRoute.properties.active ? "#e74c3c" : "#27ae60",
        weight: 6,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round",
        className: "evac-route-active",
      });
      layerRef.current.addLayer(routeLine);

      // Assembly point marker
      const p = bestRoute.properties;
      if (p.assembly_lat && p.assembly_lng) {
        const asmIcon = L.divIcon({
          className: "",
          html: `<div style="width:38px;height:38px;border-radius:50%;
            background:#27ae60;border:3px solid #fff;
            display:flex;align-items:center;justify-content:center;
            box-shadow:0 3px 12px rgba(0,0,0,0.4)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fff"
              stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
              <polyline points="9 22 9 12 15 12 15 22"/>
            </svg>
          </div>`,
          iconSize: [38, 38],
          iconAnchor: [19, 19],
          popupAnchor: [0, -22],
        });
        const asmMarker = L.marker([p.assembly_lat, p.assembly_lng], {
          icon: asmIcon,
          zIndexOffset: 1500,
        });
        asmMarker.bindPopup(`
          <div style="font-family:Segoe UI,sans-serif;background:#1a2535;color:#e8edf3;
            border-radius:8px;padding:4px 2px;min-width:180px">
            <div style="font-weight:800;color:#58d68d;margin-bottom:4px">Assembly Point</div>
            <div style="font-size:0.85rem">${p.assembly_point}</div>
            <div style="font-size:0.72rem;color:#4a6070;margin-top:4px">Route: ${p.name}</div>
          </div>
        `, { className: "dark-popup" });
        layerRef.current.addLayer(asmMarker);
      }

      // Fit map to show user + assembly point
      const bounds = L.latLngBounds([[lat, lng]]);
      routeCoords.forEach(c => bounds.extend(c));
      mapInstance.fitBounds(bounds.pad(0.15), { maxZoom: 14, animate: true, duration: 1 });

      // Build step-by-step directions
      const steps = buildSteps(lat, lng, bestEntry, bestRoute);

      setResult({
        ward:       userWard?.division ?? "Unknown area",
        score,
        risk,
        inFlood,
        route:      bestRoute.properties,
        distToRoute: bestDist,
        steps,
        userLat: lat,
        userLng: lng,
      });
    } else {
      setResult({
        ward:    userWard?.division ?? "Unknown area",
        score,
        risk,
        inFlood,
        route:   null,
        steps:   [],
        userLat: lat,
        userLng: lng,
      });
    }
  }

  function buildSteps(userLat, userLng, entryPoint, routeFeature) {
    const p = routeFeature.properties;
    const coords = routeFeature.geometry.coordinates;
    const bearing = bearingLabel([userLat, userLng], entryPoint);
    const distToEntry = haversine([userLat, userLng], entryPoint);

    const steps = [
      {
        icon: "locate",
        text: `Head ${bearing} for ~${(distToEntry * 1000).toFixed(0)} m to reach the evacuation route`,
        color: "#f39c12",
      },
      {
        icon: "route",
        text: `Follow "${p.name}" — ${p.distance_km} km`,
        color: "#2471a3",
      },
      {
        icon: "info",
        text: p.description,
        color: "#7f8c8d",
      },
      {
        icon: "home",
        text: `Destination: ${p.assembly_point}`,
        color: "#27ae60",
      },
    ];

    if (p.capacity) {
      steps.push({
        icon: "people",
        text: `Route capacity: ${p.capacity}`,
        color: "#8e44ad",
      });
    }

    return steps;
  }

  // ── Step icon SVGs ────────────────────────────────────────────────
  function StepIcon({ type, color }) {
    const s = { width: 16, height: 16, flexShrink: 0 };
    if (type === "locate") return (
      <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="6"/>
        <line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/>
        <line x1="18" y1="12" x2="22" y2="12"/>
      </svg>
    );
    if (type === "route") return (
      <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="9 18 15 12 9 6"/>
      </svg>
    );
    if (type === "home") return (
      <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>
        <polyline points="9 22 9 12 15 12 15 22"/>
      </svg>
    );
    if (type === "people") return (
      <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
        <circle cx="9" cy="7" r="4"/>
        <path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>
      </svg>
    );
    return (
      <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="10"/>
        <line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
      </svg>
    );
  }

  // ── Result panel ─────────────────────────────────────────────────
  if (!result) return null;

  const { ward, risk, inFlood, route, steps, distToRoute } = result;

  return (
    <div style={{
      position: "absolute",
      bottom: 80,
      left: 16,
      zIndex: 1001,
      width: 300,
      background: "#1a2535",
      border: `2px solid ${risk.color}`,
      borderRadius: 14,
      boxShadow: "0 8px 32px rgba(0,0,0,0.55)",
      fontFamily: "Segoe UI, sans-serif",
      overflow: "hidden",
      animation: "slideUpPanel 0.25s ease",
    }}>
      <style>{`
        @keyframes slideUpPanel {
          from { transform: translateY(20px); opacity: 0; }
          to   { transform: translateY(0);    opacity: 1; }
        }
      `}</style>

      {/* Header */}
      <div style={{
        background: `${risk.color}22`,
        borderBottom: `1px solid ${risk.color}44`,
        padding: "12px 14px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
      }}>
        <div>
          <div style={{ fontWeight: 800, fontSize: "0.88rem", color: risk.color }}>
            {inFlood ? "⚠ FLOOD ZONE DETECTED" : "✓ AREA STATUS"}
          </div>
          <div style={{ fontSize: "0.78rem", color: "#a0b8c8", marginTop: 2 }}>
            {ward}
          </div>
        </div>
        <div style={{
          padding: "3px 10px", borderRadius: 6,
          background: risk.color, color: "#fff",
          fontSize: "0.68rem", fontWeight: 800,
        }}>
          {risk.label}
        </div>
      </div>

      {/* Route info */}
      {route ? (
        <div style={{ padding: "12px 14px" }}>
          <div style={{ fontSize: "0.72rem", color: "#7a9ab0", marginBottom: 8, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em" }}>
            Nearest Safe Route
          </div>
          <div style={{ fontWeight: 800, fontSize: "0.88rem", color: "#7ec8e3", marginBottom: 4 }}>
            {route.name}
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: "0.72rem", color: "#a0b8c8" }}>
              {route.from} → {route.to}
            </span>
          </div>
          <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
            <span style={{ padding: "2px 8px", borderRadius: 4, fontSize: "0.68rem", fontWeight: 700, background: "#f39c1222", color: "#f39c12", border: "1px solid #f39c1244" }}>
              ~{(distToRoute * 1000).toFixed(0)} m to route
            </span>
            <span style={{ padding: "2px 8px", borderRadius: 4, fontSize: "0.68rem", fontWeight: 700, background: "#2471a322", color: "#5dade2", border: "1px solid #2471a344" }}>
              {route.distance_km} km total
            </span>
          </div>

          {/* Steps */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {steps.map((step, i) => (
              <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <div style={{
                  width: 28, height: 28, borderRadius: "50%", flexShrink: 0,
                  background: `${step.color}22`,
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <StepIcon type={step.icon} color={step.color} />
                </div>
                <div style={{ fontSize: "0.78rem", color: "#c8d8e8", lineHeight: 1.4, paddingTop: 4 }}>
                  {step.text}
                </div>
              </div>
            ))}
          </div>

          {/* Assembly point */}
          <div style={{
            marginTop: 12, padding: "8px 10px",
            background: "#27ae6018", borderRadius: 8,
            border: "1px solid #27ae6044",
          }}>
            <div style={{ fontSize: "0.68rem", color: "#58d68d", fontWeight: 700, marginBottom: 2 }}>
              ASSEMBLY POINT
            </div>
            <div style={{ fontSize: "0.78rem", color: "#c8d8e8" }}>
              {route.assembly_point}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ padding: "14px", fontSize: "0.82rem", color: "#7a9ab0" }}>
          No evacuation routes configured for this area.
        </div>
      )}

      {/* Close */}
      <button
        onClick={() => { setResult(null); clearLayers(); onToggle(); }}
        style={{
          width: "100%", padding: "10px", border: "none",
          borderTop: "1px solid #2e3f52",
          background: "transparent", color: "#7a9ab0",
          cursor: "pointer", fontSize: "0.78rem", fontWeight: 700,
        }}
        onMouseEnter={e => e.currentTarget.style.background = "#2e3f52"}
        onMouseLeave={e => e.currentTarget.style.background = "transparent"}
      >
        Close &amp; Exit Routing Mode
      </button>
    </div>
  );
}
