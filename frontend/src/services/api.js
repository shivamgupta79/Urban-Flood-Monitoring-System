async function apiFetch(url, options = {}) {
  const res = await fetch(url, options);
  if (!res.ok) {
    // On 401, clear stored credentials so the next admin action redirects to login
    if (res.status === 401) {
      localStorage.removeItem("admin_token");
      localStorage.removeItem("admin_username");
    }
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw Object.assign(new Error(err.error || "Request failed"), { status: res.status });
  }
  return res.json();
}

export async function getWards() {
  return apiFetch("/wards");
}

export async function getWardsLive() {
  return apiFetch("/wards/live");
}

export async function predict(rain, water_level, elev, drain) {
  return apiFetch("/predict", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rain, water_level, elev, drain }),
  });
}

export async function saveAlertPreferences(prefs, token) {
  return apiFetch("/alerts/preferences", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ user_id: "default", ...prefs }),
  });
}

export async function getAlertPreferences(token) {
  return apiFetch("/alerts/preferences/default", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function sendAlert(message, risk_level) {
  // fire-and-forget — no auth needed on this endpoint
  return fetch("/alerts/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: "default", message, risk_level }),
  }).then(r => r.json());
}

export async function getAlertHistory() {
  return apiFetch("/alerts/history");
}

export async function testAlert(token) {
  return apiFetch("/alerts/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ user_id: "default" }),
  });
}

export async function broadcastAlert(token, message) {
  return apiFetch("/alerts/broadcast", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, risk_level: "HIGH" }),
  });
}

export async function getSensors() {
  return apiFetch("/sensors");
}

export async function getSensorRainfall() {
  return apiFetch("/sensors/rainfall");
}

export async function createSensor(sensor, token) {
  return apiFetch("/sensors", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(sensor),
  });
}

export async function updateSensor(id, data, token) {
  return apiFetch(`/sensors/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(data),
  });
}

export async function deleteSensor(id, token) {
  return apiFetch(`/sensors/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function createWard(division, token) {
  return apiFetch("/wards", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(division),
  });
}

export async function updateWard(id, data, token) {
  return apiFetch(`/wards/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(data),
  });
}

export async function deleteWard(id, token) {
  return apiFetch(`/wards/${id}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
  });
}

export async function getDivisionNodes(divisionName) {
  return apiFetch(`/wards/${encodeURIComponent(divisionName)}/nodes`);
}

export async function predictAllSensors() {
  return apiFetch("/predict/all-sensors");
}

export async function predictSensor(sensorId) {
  return apiFetch(`/predict/sensor/${sensorId}`);
}

export async function getEvacuationRoutes() {
  return apiFetch("/evacuation/routes");
}

// ── Forecasting ────────────────────────────────────────────────────────────────

export async function getLSTMForecast(sensorId) {
  return apiFetch(`/forecast/lstm/${sensorId}`);
}

export async function getMultistepForecast(sensorId) {
  return apiFetch(`/forecast/multistep/${sensorId}`);
}

export async function getAllMultistepForecasts() {
  return apiFetch("/forecast/multistep/all-sensors");
}

// ── Anomalies ──────────────────────────────────────────────────────────────────

export async function getAnomalies() {
  return apiFetch("/anomalies");
}

export async function getSensorAnomalies(sensorId) {
  return apiFetch(`/anomalies/sensor/${sensorId}`);
}

// ── Flood Spread ───────────────────────────────────────────────────────────────

export async function getFloodSpread(wardId) {
  return apiFetch(`/flood-spread/${encodeURIComponent(wardId)}`);
}

export async function getAllFloodSpread() {
  return apiFetch("/flood-spread/all");
}

// ── Situation Report ───────────────────────────────────────────────────────────

export async function getSituationReport(format = "json") {
  return apiFetch(`/alerts/situation-report?format=${format}`);
}

export async function broadcastSituationReport(token) {
  return apiFetch("/alerts/broadcast-report", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({}),
  });
}

// ── Admin ML ───────────────────────────────────────────────────────────────────

export async function retrainModel(token) {
  return apiFetch("/admin/retrain", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({}),
  });
}

export async function listModelVersions(token) {
  return apiFetch("/admin/models", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function rollbackModel(token, versionId) {
  return apiFetch("/admin/rollback", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ version_id: versionId }),
  });
}

export async function trainLSTM(token) {
  return apiFetch("/admin/lstm/train", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({}),
  });
}

export async function trainMultistep(token) {
  return apiFetch("/admin/multistep/train", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({}),
  });
}

// ── Division Geo ───────────────────────────────────────────────────────────────

export async function getDivisionGeo(token) {
  return apiFetch("/admin/division-geo", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function upsertDivisionGeo(token, data) {
  return apiFetch("/admin/division-geo", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(data),
  });
}

export async function deleteDivisionGeo(token, divisionName) {
  return apiFetch(`/admin/division-geo/${encodeURIComponent(divisionName)}`, {
    method: "DELETE",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

// ── Alert Dedup ────────────────────────────────────────────────────────────────

export async function getAlertDedupStats(token) {
  return apiFetch("/admin/alert-dedup/stats", {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

export async function setAlertDedupConfig(token, cooldownMinutes) {
  return apiFetch("/admin/alert-dedup/config", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ cooldown_minutes: cooldownMinutes }),
  });
}
