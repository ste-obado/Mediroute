import { useEffect } from "react";
import L from "leaflet";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";

const NAIROBI = [-1.2864, 36.8172];

// Icons are drawn with CSS (see styles.css), so no image files are needed.
const originIcon = L.divIcon({
  className: "pin pin-origin",
  html: "<span></span>",
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

const hospitalIcon = (selected) =>
  L.divIcon({
    className: `pin pin-hospital${selected ? " is-selected" : ""}`,
    html: "<span>+</span>",
    iconSize: selected ? [40, 40] : [30, 30],
    iconAnchor: selected ? [20, 20] : [15, 15],
  });

// Keeps the view on the patient and the hospitals that matter.
function FitView({ origin, hospitals, selected, route }) {
  const map = useMap();
  useEffect(() => {
    if (!origin) return;
    const points = [[origin.lat, origin.lng]];
    if (route) points.push(...route.coords);
    else if (selected) points.push([selected.latitude, selected.longitude]);
    else hospitals.slice(0, 3).forEach((h) => points.push([h.latitude, h.longitude]));
    if (points.length === 1) map.setView(points[0], 14);
    else map.fitBounds(points, { padding: [40, 40], maxZoom: 15 });
  }, [map, origin, hospitals, selected, route]);
  return null;
}

export default function HospitalMap({ origin, hospitals, selected, route, onSelect, onMoveOrigin }) {
  return (
    <MapContainer
      className="map"
      center={origin ? [origin.lat, origin.lng] : NAIROBI}
      zoom={origin ? 14 : 11}
      scrollWheelZoom
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <FitView origin={origin} hospitals={hospitals} selected={selected} route={route} />

      {origin && (
        <Marker
          position={[origin.lat, origin.lng]}
          icon={originIcon}
          draggable
          zIndexOffset={1000}
          eventHandlers={{
            dragend(e) {
              const { lat, lng } = e.target.getLatLng();
              onMoveOrigin(lat, lng);
            },
          }}
        />
      )}

      {/* Real road route when we have it, otherwise a dashed straight line. */}
      {route && <Polyline positions={route.coords} pathOptions={{ color: "#c8102e", weight: 6, opacity: 0.9 }} />}
      {!route && origin && selected && (
        <Polyline
          positions={[[origin.lat, origin.lng], [selected.latitude, selected.longitude]]}
          pathOptions={{ color: "#c8102e", weight: 4, dashArray: "8 8" }}
        />
      )}

      {hospitals.map((h) => (
        <Marker
          key={h.id}
          position={[h.latitude, h.longitude]}
          icon={hospitalIcon(selected?.id === h.id)}
          title={h.name}
          eventHandlers={{ click: () => onSelect(h.id) }}
        />
      ))}
    </MapContainer>
  );
}
