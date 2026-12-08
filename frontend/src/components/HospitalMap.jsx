import { useEffect } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";
import { TILE_ATTRIBUTION, TILE_OPTIONS, TILE_URL, hospitalIcon, youIcon } from "../mapStyle";

const NAIROBI = [-1.2864, 36.8172];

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
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} {...TILE_OPTIONS} />
      <FitView origin={origin} hospitals={hospitals} selected={selected} route={route} />

      {origin && (
        <Marker
          position={[origin.lat, origin.lng]}
          icon={youIcon}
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
      {route && <Polyline positions={route.coords} pathOptions={{ color: "#000", weight: 5, opacity: 1 }} />}
      {!route && origin && selected && (
        <Polyline
          positions={[[origin.lat, origin.lng], [selected.latitude, selected.longitude]]}
          pathOptions={{ color: "#000", weight: 3, dashArray: "6 8" }}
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
