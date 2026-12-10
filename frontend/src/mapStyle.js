import L from "leaflet";

// Map backgrounds that need NO account or API key. The first is a light grey street map that
// matches the black-and-white design. If a source keeps failing the map moves to the next one,
// and the person can also switch by hand with the "Change map" button.
const ESRI = "https://server.arcgisonline.com/ArcGIS/rest/services";
export const PROVIDERS = [
  {
    name: "Light grey",
    attribution: "Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ",
    layers: [
      { url: `${ESRI}/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}`, options: { maxNativeZoom: 16, maxZoom: 19 } },
      { url: `${ESRI}/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, options: { maxNativeZoom: 16, maxZoom: 19 } }, // street and place names
    ],
  },
  {
    name: "Streets",
    attribution: "Tiles &copy; Esri &mdash; Source: Esri, DeLorme, NAVTEQ, USGS, and others",
    layers: [{ url: `${ESRI}/World_Street_Map/MapServer/tile/{z}/{y}/{x}`, options: { maxNativeZoom: 19, maxZoom: 19 } }],
  },
  {
    name: "OpenStreetMap",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    layers: [{ url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", options: { maxZoom: 19 } }],
  },
];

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

// An invisible pin used only to hang a text label on a point of the map (for example the route's ETA).
export const labelAnchor = L.divIcon({ className: "pin-none", html: "", iconSize: [1, 1], iconAnchor: [0, 0] });
