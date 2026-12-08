import { useEffect } from "react";
import { MapContainer, Marker, Polyline, TileLayer, useMap } from "react-leaflet";
import { TILE_ATTRIBUTION, TILE_OPTIONS, TILE_URL, ambulanceIcon, hospitalIcon, youIcon } from "../mapStyle";

const NAIROBI = [-1.2864, 36.8172];

// Fits the view when the leg changes or the ambulance first appears, then leaves the map alone
// so the person can pan and zoom while the ambulance keeps moving.
function FitOnce({ fitKey, points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 15);
    else if (points.length > 1) map.fitBounds(points, { padding: [50, 50], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey]);
  return null;
}

/**
 * pickup:    { lat, lng }  where the patient is
 * hospital:  { lat, lng }  destination
 * ambulance: { lat, lng } | null  live position
 * route:     [[lat, lng], ...] | null  road line to draw
 * fitKey:    change this to re-fit the view
 */
export default function LiveMap({ pickup, hospital, ambulance, route, fitKey, showPickup = true }) {
  const points = [];
  if (ambulance) points.push([ambulance.lat, ambulance.lng]);
  if (route?.length) points.push(route[route.length - 1]);
  else {
    if (pickup) points.push([pickup.lat, pickup.lng]);
    if (hospital) points.push([hospital.lat, hospital.lng]);
  }

  return (
    <MapContainer className="map" center={pickup ? [pickup.lat, pickup.lng] : NAIROBI} zoom={14} scrollWheelZoom>
      <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} {...TILE_OPTIONS} />
      <FitOnce fitKey={fitKey} points={points} />
      {route?.length > 1 && <Polyline positions={route} pathOptions={{ color: "#000", weight: 5, opacity: 1 }} />}
      {showPickup && pickup && <Marker position={[pickup.lat, pickup.lng]} icon={youIcon} title="Pickup point" />}
      {hospital && <Marker position={[hospital.lat, hospital.lng]} icon={hospitalIcon(true)} title="Hospital" />}
      {ambulance && <Marker position={[ambulance.lat, ambulance.lng]} icon={ambulanceIcon} title="Ambulance" zIndexOffset={1000} />}
    </MapContainer>
  );
}
