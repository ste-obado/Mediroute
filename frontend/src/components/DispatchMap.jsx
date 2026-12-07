import { useEffect } from "react";
import L from "leaflet";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";

const NAIROBI = [-1.2864, 36.8172];

const icon = (cls, text, size) =>
  L.divIcon({ className: `pin ${cls}`, html: `<span>${text}</span>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });

const requestIcon = icon("pin-request", "!", 34);
const roadIcon = icon("pin-road", "!", 28);
const ambulanceIcon = icon("pin-ambulance", "A", 30);

function Fit({ points, signature }) {
  const map = useMap();
  // Re-fit only when the number of pins changes, so the dispatcher can pan freely between updates.
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(points, { padding: [40, 40], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature]);
  return null;
}

export default function DispatchMap({ waiting, onRoad, ambulances }) {
  const located = ambulances.filter((a) => a.latitude != null);
  const points = [
    ...waiting.map((r) => [r.pickup_latitude, r.pickup_longitude]),
    ...onRoad.map((r) => [r.pickup_latitude, r.pickup_longitude]),
    ...located.map((a) => [a.latitude, a.longitude]),
  ];
  return (
    <MapContainer className="map dispatch-map" center={NAIROBI} zoom={11} scrollWheelZoom>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Fit points={points} signature={`${waiting.length}/${onRoad.length}/${located.length}`} />
      {waiting.map((r) => (
        <Marker key={`w${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={requestIcon} title="Waiting for an ambulance" />
      ))}
      {onRoad.map((r) => (
        <Marker key={`r${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={roadIcon} title="Ambulance assigned" />
      ))}
      {located.map((a) => (
        <Marker key={`a${a.id}`} position={[a.latitude, a.longitude]} icon={ambulanceIcon} title={a.name} />
      ))}
    </MapContainer>
  );
}
