import L from "leaflet";

// A light grey map (CARTO "Positron", built on OpenStreetMap data) to match the black-and-white design.
export const TILE_URL = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
export const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>';
export const TILE_OPTIONS = { subdomains: "abcd", maxZoom: 20 };

const make = (cls, html, size) =>
  L.divIcon({ className: `pin ${cls}`, html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

// The person / pickup point: a black dot with a soft ring (like a ride-hailing pickup).
export const youIcon = make("pin-you", "<span></span>", 28);

// Hospitals: white circle with a plus; the chosen one is a bigger black square (the destination).
export const hospitalIcon = (selected) =>
  selected ? make("pin-hospital is-selected", "<span>+</span>", 40) : make("pin-hospital", "<span>+</span>", 30);

// The ambulance: black circle with a small ambulance drawn in white.
const AMBULANCE_SVG =
  '<svg viewBox="0 0 24 24" width="22" height="22"><path fill="#fff" d="M2.5 7h10v9h-10z"/><path fill="#fff" d="M12.5 9.5h4.2l3.3 3.3V16h-7.5z"/><circle cx="7" cy="17.2" r="2.2" fill="#fff" stroke="#000" stroke-width="1"/><circle cx="16.5" cy="17.2" r="2.2" fill="#fff" stroke="#000" stroke-width="1"/><path fill="#000" d="M6.3 8.6h1.5v1.7h1.7v1.5H7.8v1.7H6.3v-1.7H4.6v-1.5h1.7z"/></svg>';
export const ambulanceIcon = make("pin-ambulance", `<span>${AMBULANCE_SVG}</span>`, 40);

// Dispatch map: a request waiting for an ambulance.
export const requestIcon = make("pin-request", "<span>!</span>", 34);
export const requestOnRoadIcon = make("pin-request-road", "<span>!</span>", 28);
