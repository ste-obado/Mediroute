// All calls to the Django API live here, so components never build URLs themselves.
const BASE = import.meta.env.VITE_API_URL || "http://127.0.0.1:8000/api";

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
