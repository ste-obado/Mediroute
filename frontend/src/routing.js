// Road routing through the public OSRM demo server (free, no key, no traffic data).
// Reused later for the ambulance: ambulance -> casualty -> hospital.
const OSRM = "https://router.project-osrm.org/route/v1/driving";

const DIRECTION = {
  left: "left",
  right: "right",
  "slight left": "slightly left",
  "slight right": "slightly right",
  "sharp left": "sharply left",
  "sharp right": "sharply right",
  straight: "straight",
  uturn: "around (U-turn)",
};

export function describeStep(step) {
  const { type, modifier, exit } = step.maneuver;
  const dir = DIRECTION[modifier] || "";
  const onto = step.name ? ` onto ${step.name}` : "";
  const on = step.name ? ` on ${step.name}` : "";
  switch (type) {
    case "depart":
      return `Start${on}`;
    case "arrive":
      return "Arrive at your destination";
    case "turn":
    case "end of road":
      return `Turn ${dir}${onto}`.replace("  ", " ");
    case "fork":
      return `Keep ${dir}${onto}`;
    case "merge":
      return `Merge${onto}`;
    case "on ramp":
    case "off ramp":
      return `Take the ramp${onto}`;
    case "roundabout":
    case "rotary":
    case "roundabout turn":
    case "exit roundabout":
      return `At the roundabout, take exit ${exit ?? ""}${onto}`.replace("exit  ", "exit ");
    default:
      return `Continue${on}`;
  }
}

export function formatDistance(meters) {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
}

export function formatDuration(minutes) {
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const h = Math.floor(minutes / 60);
  return `${h} h ${Math.round(minutes - h * 60)} min`;
}

/** Turns an OSRM response into what the UI needs. */
export function parseRoute(data) {
  if (data.code !== "Ok" || !data.routes?.length) throw new Error("No route found");
  const route = data.routes[0];
  return {
    // OSRM gives [lng, lat]; Leaflet wants [lat, lng].
    coords: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
    distanceKm: route.distance / 1000,
    durationMin: route.duration / 60,
    steps: route.legs
      .flatMap((leg) => leg.steps)
      .map((s) => ({ text: describeStep(s), distanceM: s.distance, type: s.maneuver.type })),
  };
}

export async function fetchRoute(from, to, signal) {
  const url =
    `${OSRM}/${from.lng},${from.lat};${to.lng},${to.lat}` +
    "?overview=full&geometries=geojson&steps=true";
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Routing error ${res.status}`);
  return parseRoute(await res.json());
}

// ---------- small geometry helpers (also used by the demo driving simulation) ----------
const R = 6371008.8; // metres

export function distanceMeters(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b[0] - a[0]);
  const dLng = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Move `meters` along a polyline. Returns the new point and the part of the line still ahead
 * (its first element is the new point). At the end of the line it stays on the last point.
 */
export function walkAlong(coords, meters) {
  let left = meters;
  for (let i = 0; i < coords.length - 1; i++) {
    const seg = distanceMeters(coords[i], coords[i + 1]);
    if (seg >= left) {
      const t = seg === 0 ? 0 : left / seg;
      const point = [
        coords[i][0] + (coords[i + 1][0] - coords[i][0]) * t,
        coords[i][1] + (coords[i + 1][1] - coords[i][1]) * t,
      ];
      return { point, rest: [point, ...coords.slice(i + 1)] };
    }
    left -= seg;
  }
  const last = coords[coords.length - 1];
  return { point: last, rest: [last] };
}

/** A point roughly 2.5 km north-east of a location: where the demo ambulance starts from. */
export function offsetPoint(p) {
  return { lat: p.lat + 0.016, lng: p.lng + 0.012 };
}
