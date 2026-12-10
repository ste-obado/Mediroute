// All calls to the Django API live here, so components never build URLs themselves.
const BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000/api";

export class ApiError extends Error {
  constructor(status, data) {
    super(data?.detail || `API error ${status}`);
    this.status = status;
    this.data = data;
  }
}

/** Turns a Django error body into one readable sentence. */
export function errorMessage(err) {
  if (!(err instanceof ApiError)) return "Cannot reach the MediRoute server. Check your connection.";
  const d = err.data;
  if (d && typeof d === "object") {
    const first = Object.values(d).flat()[0];
    if (typeof first === "string") return first;
  }
  return err.message;
}

async function request(method, path, { body, headers = {}, signal } = {}) {
  const res = await fetch(BASE + path, {
    method,
    signal,
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  if (!res.ok) throw new ApiError(res.status, data);
  return data;
}

async function get(path, params = {}, signal) {
  const url = new URL(BASE + path);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "" || value === false) continue;
    if (Array.isArray(value)) value.forEach((v) => url.searchParams.append(key, v));
    else url.searchParams.set(key, value);
  }
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

export function fetchServices() {
  return get("/services/");
}

/**
 * Nearest hospitals. Searches 25 km first; if nothing is found, widens to 100 km
 * so a person on the edge of town still gets an answer.
 */
export async function fetchNearby({ lat, lng, services, open24h, signal }) {
  const params = {
    lat,
    lng,
    service: services,
    open_24h: open24h ? "true" : "",
    limit: 15,
  };
  let data = await get("/hospitals/nearby/", { ...params, radius_km: 25 }, signal);
  let widened = false;
  if (data.results.length === 0) {
    data = await get("/hospitals/nearby/", { ...params, radius_km: 100 }, signal);
    widened = data.results.length > 0;
  }
  return { results: data.results, demo_mode: data.demo_mode, widened };
}

// ---------- emergency requests (public, no login) ----------
export const createEmergency = (payload) => request("POST", "/emergencies/", { body: payload });
export const getEmergency = (id, signal) => request("GET", `/emergencies/${id}/`, { signal });
export const cancelEmergency = (id) => request("POST", `/emergencies/${id}/cancel/`);

// ---------- dispatcher (token login) ----------
const bearer = (token) => ({ Authorization: `Token ${token}` });
export const dispatcherLogin = (username, password) =>
  request("POST", "/auth/login/", { body: { username, password } });
export const dispatchOverview = (token, signal) =>
  request("GET", "/dispatch/overview/", { headers: bearer(token), signal });
export const dispatchAssign = (token, requestId, ambulanceId) =>
  request("POST", `/dispatch/requests/${requestId}/assign/`, {
    headers: bearer(token),
    body: { ambulance_id: ambulanceId },
  });
export const dispatchDecline = (token, requestId) =>
  request("POST", `/dispatch/requests/${requestId}/decline/`, { headers: bearer(token) });

// ---------- driver (ambulance code) ----------
const code = (c) => ({ "X-Driver-Code": c });
export const driverMe = (c, signal) => request("GET", "/driver/me/", { headers: code(c), signal });
export const driverSendLocation = (c, lat, lng) =>
  request("POST", "/driver/location/", { headers: code(c), body: { lat, lng } });
export const driverAdvance = (c, action) =>
  request("POST", "/driver/advance/", { headers: code(c), body: { action } });

export const dispatchForward = (token, requestId, hospitalId) =>
  request("POST", `/dispatch/requests/${requestId}/forward/`, {
    headers: bearer(token),
    body: { hospital_id: hospitalId },
  });
export const dispatchResetLink = (token, ambulanceId) =>
  request("POST", `/dispatch/ambulances/${ambulanceId}/reset-link/`, { headers: bearer(token) });
