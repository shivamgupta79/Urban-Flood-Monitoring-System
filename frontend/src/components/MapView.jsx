import { useEffect, useRef, useCallback, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { getWardsLive, getSensors, getSensorRainfall } from "../services/api";
import EvacuationLayer from "./EvacuationLayer";
import FloodRouter from "./FloodRouter";

// ── Tile layer options ────────────────────────────────────────────
// CartoDB Dark Matter — crisp dark basemap, flood colours pop perfectly
const TILE_URL  = "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png";
const TILE_ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
const TILE_OPTS = { attribution: TILE_ATTR, subdomains: "abcd", maxZoom: 19 };

function scoreColor(score) {
  if (score < 35) return "#e74c3c";
  if (score < 50) return "#e67e22";
  if (score < 70) return "#f1c40f";
  return "#27ae60";
}

function waterLevelColor(wl) {
  if (wl === null || wl === undefined) return null;
  if (wl >= 45) return "#c0392b";  // CRITICAL — overflow imminent
  if (wl >= 35) return "#e67e22";  // DANGER
  if (wl >= 25) return "#f1c40f";  // ELEVATED
  if (wl >= 15) return "#2471a3";  // WATCH
  return "#27ae60";                // NORMAL
}

function waterLevelLabel(wl) {
  if (wl === null || wl === undefined) return "No data";
  if (wl >= 45) return "CRITICAL";
  if (wl >= 35) return "DANGER";
  if (wl >= 25) return "ELEVATED";
  if (wl >= 15) return "WATCH";
  return "NORMAL";
}

function wardColor(props) {
  const liveColor = waterLevelColor(props.live_water_level);
  return liveColor || scoreColor(props.score);
}

let _pulseInjected = false;
function injectPulseStyle() {
  if (_pulseInjected) return;
  _pulseInjected = true;
  const style = document.createElement("style");
  style.textContent = `
    @keyframes sensorPulse {
      0%   { transform: scale(1);   opacity: 1; }
      50%  { transform: scale(1.5); opacity: 0; }
      100% { transform: scale(1);   opacity: 0; }
    }
    .sensor-pin-pulse {
      position: absolute; top: 0; left: 0;
      width: 100%; height: 100%;
      border-radius: 50%;
      animation: sensorPulse 2s ease-out infinite;
    }
  `;
  document.head.appendChild(style);
}

function makeSensorIcon(active, reading) {
  injectPulseStyle();
  const wl = reading?.water_level;
  const ringColor = waterLevelColor(wl) || (active ? "#27ae60" : "#aaa");
  const bg = active ? "#1a3c5e" : "#7f8c8d";
  const pulse = active
    ? `<div class="sensor-pin-pulse" style="background:${ringColor};opacity:0.5;"></div>`
    : "";
  return L.divIcon({
    className: "",
    html: `<div style="position:relative;width:34px;height:34px;">
      ${pulse}
      <div style="
        position:absolute;top:0;left:0;
        width:34px;height:34px;border-radius:50%;
        background:${bg};border:3px solid ${ringColor};
        display:flex;align-items:center;justify-content:center;
        font-size:14px;box-shadow:0 3px 10px rgba(0,0,0,0.45);cursor:pointer;
        color:#fff;font-weight:800;font-family:monospace;
      ">S</div>
    </div>`,
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -22],
  });
}

function buildSensorPopup(sensor, rainfall) {
  const r = sensor.latest_reading;
  const wl = r?.water_level;
  const rain = r?.rain;
  const wlColor = waterLevelColor(wl) || "#aaa";
  const wlLabel = waterLevelLabel(wl);

  const rainfallHtml = rainfall ? (() => {
    const mm = rainfall.rain_1h;
    const mmColor = mm >= 10 ? "#c0392b" : mm >= 5 ? "#e67e22" : mm > 0 ? "#2471a3" : "#27ae60";
    const mmLabel = mm >= 10 ? "HEAVY" : mm >= 5 ? "MODERATE" : mm > 0 ? "LIGHT" : "DRY";
    return `
      <div style="margin-top:8px;border-top:1px solid #2e3f52;padding-top:8px">
        <div style="font-size:0.72rem;color:#7a9ab0;margin-bottom:4px">Rainfall (last 1h)</div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-weight:800;font-size:1.1rem;color:${mmColor}">${mm != null ? mm.toFixed(1) + " mm" : "—"}</span>
          <span style="padding:2px 7px;border-radius:4px;font-size:0.68rem;font-weight:700;background:${mmColor};color:#fff">${mmLabel}</span>
        </div>
        ${rainfall.description ? `<div style="font-size:0.72rem;color:#6a8090;margin-top:3px;text-transform:capitalize">${rainfall.description}</div>` : ""}
        ${rainfall.humidity != null ? `<div style="font-size:0.7rem;color:#4a6070;margin-top:2px">Humidity: ${rainfall.humidity}%</div>` : ""}
        <div style="font-size:0.62rem;color:#3a5060;margin-top:3px">Source: OpenWeatherMap</div>
      </div>
    `;
  })() : "";

  const readingHtml = r ? `
    <div style="margin-top:8px;border-top:1px solid #2e3f52;padding-top:8px">
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
        <div>
          <div style="font-size:0.72rem;color:#7a9ab0">Water Level</div>
          <div style="font-weight:800;font-size:1.05rem;color:${wlColor}">${wl} cm</div>
        </div>
        <span style="margin-left:auto;padding:3px 9px;border-radius:5px;font-size:0.7rem;font-weight:700;background:${wlColor};color:#fff">${wlLabel}</span>
      </div>
      <div style="display:flex;gap:6px;align-items:center;font-size:0.78rem">
        <span style="color:#7a9ab0">Sensor Rain:</span>
        <span style="font-weight:700;color:${rain ? '#5dade2' : '#58d68d'}">
          ${rain === null || rain === undefined ? "—" : rain ? "🌧 Raining" : "☀️ No Rain"}
        </span>
      </div>
      <div style="font-size:0.65rem;color:#3a5060;margin-top:5px">${r.timestamp}</div>
    </div>
  ` : `<div style="margin-top:8px;font-size:0.78rem;color:#4a6070;border-top:1px solid #2e3f52;padding-top:8px">No readings yet</div>`;

  return `
    <div style="font-family:Segoe UI,sans-serif;min-width:200px;max-width:260px;background:#1a2535;color:#e8edf3;border-radius:8px;padding:4px 2px">
      <div style="display:flex;align-items:center;gap:7px;margin-bottom:4px">
        <div style="width:10px;height:10px;border-radius:50%;background:${sensor.active ? '#27ae60' : '#aaa'};flex-shrink:0"></div>
        <div style="font-weight:800;font-size:0.95rem;color:#7ec8e3">${sensor.name}</div>
      </div>
      ${sensor.division ? `<div style="font-size:0.78rem;color:#8aa0b0;margin-bottom:2px">Division: <strong style="color:#c8d8e8">${sensor.division}</strong></div>` : ""}
      <div style="font-size:0.7rem;color:#4a6070;font-family:monospace">${Number(sensor.lat).toFixed(5)}, ${Number(sensor.lng).toFixed(5)}</div>
      <div style="margin-top:4px">
        <span style="padding:2px 7px;border-radius:4px;font-size:0.68rem;font-weight:700;
          background:${sensor.active ? '#27ae60' : '#555'};color:#fff">
          ${sensor.active ? "ACTIVE" : "INACTIVE"}
        </span>
        <span style="font-size:0.68rem;color:#4a6070;margin-left:5px">by ${sensor.created_by}</span>
      </div>
      ${rainfallHtml}
      ${readingHtml}
    </div>
  `;
}

export default function MapView({ onDivisionClick, evacuationRoutes, showEvacuation }) {
  const mapRef         = useRef(null);
  const mapInstance    = useRef(null);
  const wardLayerRef   = useRef(null);
  const sensorLayerRef = useRef(null);
  const sensorsRef     = useRef([]);
  const rainfallMapRef = useRef({});
  const wardsDataRef   = useRef(null);   // latest wards GeoJSON for router
  const [routingActive, setRoutingActive] = useState(false);

  const renderWards = useCallback((data) => {
    if (!wardLayerRef.current) return;
    wardLayerRef.current.clearLayers();
    L.geoJSON(data, {
      style: feature => {
        const props = feature.properties;
        const color = wardColor(props);
        const hasLive = props.live_water_level !== null && props.live_water_level !== undefined;
        return {
          // Brighter borders + higher fill opacity so zones pop on dark basemap
          color,
          weight: hasLive ? 2.5 : 1.5,
          opacity: 1,
          fillColor: color,
          fillOpacity: hasLive ? 0.45 : 0.28,
          dashArray: props._source === "custom" ? "6 3" : null,
        };
      },
      onEachFeature: (feature, layer) => {
        const p = feature.properties;
        const color = wardColor(p);
        const hasLive = p.live_water_level !== null && p.live_water_level !== undefined;
        const riskLabel = p.score < 50 ? "HIGH RISK" : p.score < 70 ? "MODERATE" : "SAFE";

        const zoneColorMap = {
          "Safe": "#27ae60", "Moderate": "#f1c40f",
          "High Risk": "#e67e22", "Danger": "#e74c3c",
        };
        const zoneColor = zoneColorMap[p.zone_type] || "#aaa";

        const aggregationHtml = `
          <div style="margin-top:7px;padding-top:7px;border-top:1px solid #2e3f52">
            <div style="font-size:0.72rem;color:#7a9ab0;margin-bottom:3px">
              Sensors: <strong style="color:#c8d8e8">${p.active_sensor_count ?? 0} active / ${p.sensor_count ?? 0} total</strong>
            </div>
            <div style="font-size:0.72rem;color:#7a9ab0;margin-bottom:4px">
              Auto Score: <strong style="color:#c8d8e8">${p.auto_score != null ? p.auto_score : "No sensor data"}</strong>
            </div>
            ${p.rain_detected === true  ? `<div style="font-size:0.72rem;color:#5dade2;margin-bottom:4px">🌧 Rain detected in division</div>` : ""}
            ${p.rain_detected === false ? `<div style="font-size:0.72rem;color:#58d68d;margin-bottom:4px">☀️ No rain in division</div>` : ""}
            <span style="padding:2px 8px;border-radius:4px;font-size:0.68rem;font-weight:700;background:${zoneColor};color:#fff">
              ${p.zone_type || "Unknown"}
            </span>
          </div>
        `;

        const liveHtml = hasLive ? `
          <div style="margin-top:7px;padding-top:7px;border-top:1px solid #2e3f52">
            <div style="font-size:0.72rem;color:#7a9ab0;margin-bottom:3px">Sensor: <strong style="color:#c8d8e8">${p.live_sensor_name}</strong></div>
            <div style="display:flex;align-items:center;gap:6px">
              <span style="font-weight:800;font-size:0.95rem;color:${color}">${p.live_water_level} cm</span>
              <span style="padding:2px 7px;border-radius:4px;font-size:0.7rem;font-weight:700;background:${color};color:#fff">
                ${waterLevelLabel(p.live_water_level)}
              </span>
            </div>
            ${p.live_rain !== null && p.live_rain !== undefined
              ? `<div style="font-size:0.75rem;color:#a0b8c8;margin-top:3px">${p.live_rain ? "🌧 Raining" : "☀️ No Rain"}</div>`
              : ""}
            <div style="font-size:0.65rem;color:#4a6070;margin-top:3px">${p.live_timestamp || "—"}</div>
          </div>
        ` : `<div style="margin-top:6px;font-size:0.72rem;color:#4a6070">No sensor linked</div>`;

        layer.bindPopup(`
          <div style="font-family:Segoe UI,sans-serif;min-width:190px;background:#1a2535;color:#e8edf3;border-radius:8px;padding:4px 2px">
            <div style="font-weight:800;font-size:1rem;color:#7ec8e3;margin-bottom:3px">${p.division}</div>
            <div style="font-size:0.82rem;color:#a0b0c0">Score: <strong style="color:#fff">${p.score}/100</strong></div>
            <div style="margin-top:4px;padding:2px 8px;border-radius:4px;display:inline-block;font-size:0.72rem;font-weight:700;background:${scoreColor(p.score)};color:#fff">${riskLabel}</div>
            ${p._source === "custom" ? `<div style="font-size:0.7rem;color:#6a7f90;margin-top:3px">Custom division</div>` : ""}
            ${aggregationHtml}
            ${liveHtml}
          </div>
        `, { maxWidth: 270, className: "dark-popup" });

        if (onDivisionClick) {
          layer.on("click", () => onDivisionClick(p.division));
        }
        layer.on("mouseover", () => layer.setStyle({ fillOpacity: 0.72, weight: 3, color: "#fff" }));
        layer.on("mouseout",  () => layer.setStyle({ fillOpacity: hasLive ? 0.45 : 0.28, weight: hasLive ? 2.5 : 1.5, color }));
      },
    }).addTo(wardLayerRef.current);
  }, [onDivisionClick]);

  const renderSensors = useCallback((sensors, rainfallMap = {}) => {
    if (!sensorLayerRef.current) return;
    sensorLayerRef.current.clearLayers();
    sensors.forEach(sensor => {
      // Skip auto-registered sensors with no real location yet
      if (sensor.lat === 0 && sensor.lng === 0) return;

      const rainfall = rainfallMap[sensor.id] || null;
      const marker = L.marker([sensor.lat, sensor.lng], {
        icon: makeSensorIcon(sensor.active, sensor.latest_reading),
        zIndexOffset: 1000,
      });
      marker.bindPopup(buildSensorPopup(sensor, rainfall), { maxWidth: 280 });
      sensorLayerRef.current.addLayer(marker);
    });
  }, []);

  const refresh = useCallback(() => {
    Promise.all([getWardsLive(), getSensors(), getSensorRainfall()])
      .then(([wardsData, sensors, rainfallList]) => {
        const rainfallMap = {};
        rainfallList.forEach(r => { rainfallMap[r.sensor_id] = r; });
        sensorsRef.current = sensors;
        rainfallMapRef.current = rainfallMap;
        wardsDataRef.current = wardsData;
        renderWards(wardsData);
        renderSensors(sensors, rainfallMap);
      })
      .catch(() => {
        Promise.all([getWardsLive(), getSensors()])
          .then(([wardsData, sensors]) => {
            sensorsRef.current = sensors;
            wardsDataRef.current = wardsData;
            renderWards(wardsData);
            renderSensors(sensors, {});
          })
          .catch(() => {});
      });
  }, [renderWards, renderSensors]);

  useEffect(() => {
    if (mapInstance.current) return;

    mapInstance.current = L.map(mapRef.current, { zoomControl: true }).setView([25.46, 81.85], 12);
    L.tileLayer(TILE_URL, TILE_OPTS).addTo(mapInstance.current);

    wardLayerRef.current   = L.layerGroup().addTo(mapInstance.current);
    sensorLayerRef.current = L.layerGroup().addTo(mapInstance.current);

    refresh();
    const interval = setInterval(refresh, 8000);

    // SSE: react instantly to sensor_update events — no need to wait for poll
    const es = new EventSource("/iot/stream");
    es.addEventListener("sensor_update", () => {
      // Re-fetch sensors + wards so map reflects new reading immediately
      Promise.all([getWardsLive(), getSensors()])
        .then(([wardsData, sensors]) => {
          sensorsRef.current = sensors;
          renderWards(wardsData);
          renderSensors(sensors, rainfallMapRef.current);
        })
        .catch(() => {});
    });

    return () => {
      clearInterval(interval);
      es.close();
      mapInstance.current?.remove();
      mapInstance.current = null;
    };
  }, [refresh, renderWards, renderSensors]);

  const resetView = () => {
    if (mapInstance.current) {
      mapInstance.current.flyTo([25.46, 81.85], 12, { duration: 1.2 });
    }
  };

  return (
    <div style={{ position: "relative", height: "100%", width: "100%", minHeight: 480 }}>
      <div ref={mapRef} style={{ height: "100%", width: "100%" }} />

      {/* ── Routing mode button ── */}
      <button
        onClick={() => setRoutingActive(v => !v)}
        title={routingActive ? "Exit routing mode" : "Click a point on the map to find evacuation route"}
        style={{
          position: "absolute",
          bottom: 72,
          right: 16,
          zIndex: 1000,
          width: 42,
          height: 42,
          borderRadius: "50%",
          background: routingActive ? "#e74c3c" : "#1a2535",
          border: `2px solid ${routingActive ? "#e74c3c" : "#2e3f52"}`,
          boxShadow: routingActive
            ? "0 0 0 4px rgba(231,76,60,0.3), 0 4px 16px rgba(0,0,0,0.45)"
            : "0 4px 16px rgba(0,0,0,0.45)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "background 0.2s, transform 0.15s",
        }}
        onMouseEnter={e => { if (!routingActive) { e.currentTarget.style.background = "#2e3f52"; e.currentTarget.style.transform = "scale(1.1)"; }}}
        onMouseLeave={e => { if (!routingActive) { e.currentTarget.style.background = "#1a2535"; e.currentTarget.style.transform = "scale(1)"; }}}
      >
        {/* Route / navigation icon */}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
          stroke={routingActive ? "#fff" : "#7ec8e3"} strokeWidth="2.2"
          strokeLinecap="round" strokeLinejoin="round">
          <polygon points="3 11 22 2 13 21 11 13 3 11"/>
        </svg>
      </button>

      {/* ── Reset / Re-center button ── */}
      <button
        onClick={resetView}
        title="Reset map to Prayagraj"
        style={{
          position: "absolute",
          bottom: 24,
          right: 16,
          zIndex: 1000,
          width: 42,
          height: 42,
          borderRadius: "50%",
          background: "#1a2535",
          border: "2px solid #2e3f52",
          boxShadow: "0 4px 16px rgba(0,0,0,0.45)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          transition: "background 0.2s, transform 0.15s",
        }}
        onMouseEnter={e => {
          e.currentTarget.style.background = "#2e3f52";
          e.currentTarget.style.transform = "scale(1.1)";
        }}
        onMouseLeave={e => {
          e.currentTarget.style.background = "#1a2535";
          e.currentTarget.style.transform = "scale(1)";
        }}
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
          stroke="#7ec8e3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="3" />
          <line x1="12" y1="2"  x2="12" y2="6"  />
          <line x1="12" y1="18" x2="12" y2="22" />
          <line x1="2"  y1="12" x2="6"  y2="12" />
          <line x1="18" y1="12" x2="22" y2="12" />
        </svg>
      </button>

      {/* ── Routing mode hint ── */}
      {routingActive && (
        <div style={{
          position: "absolute", top: 12, left: "50%",
          transform: "translateX(-50%)",
          zIndex: 1000,
          background: "#e74c3c",
          color: "#fff",
          padding: "7px 16px",
          borderRadius: 20,
          fontSize: "0.78rem",
          fontWeight: 700,
          boxShadow: "0 4px 16px rgba(0,0,0,0.4)",
          pointerEvents: "none",
          whiteSpace: "nowrap",
        }}>
          Click anywhere on the map to find your evacuation route
        </div>
      )}

      {/* ── Flood Router panel ── */}
      <FloodRouter
        mapInstance={mapInstance.current}
        wardsGeoJSON={wardsDataRef.current}
        routes={evacuationRoutes}
        active={routingActive}
        onToggle={() => setRoutingActive(false)}
      />

      <EvacuationLayer
        mapInstance={mapInstance.current}
        visible={!!showEvacuation}
        routes={evacuationRoutes}
      />
    </div>
  );
}
