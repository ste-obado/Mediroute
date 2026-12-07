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
