import { useEffect } from "react";
import { MapContainer, Marker, TileLayer, useMap } from "react-leaflet";
import { TILE_ATTRIBUTION, TILE_OPTIONS, TILE_URL, ambulanceIcon, requestIcon, requestOnRoadIcon } from "../mapStyle";

const NAIROBI = [-1.2864, 36.8172];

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
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} {...TILE_OPTIONS} />
      <Fit points={points} signature={`${waiting.length}/${onRoad.length}/${located.length}`} />
      {waiting.map((r) => (
        <Marker key={`w${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={requestIcon} title="Waiting for an ambulance" />
      ))}
      {onRoad.map((r) => (
        <Marker key={`r${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={requestOnRoadIcon} title="Ambulance assigned" />
      ))}
      {located.map((a) => (
        <Marker key={`a${a.id}`} position={[a.latitude, a.longitude]} icon={ambulanceIcon} title={a.name} />
      ))}
    </MapContainer>
  );
}
