import { useEffect } from "react";
import { Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import { ambulanceIcon, hospitalIcon, labelAnchor, youIcon } from "../mapStyle";
import MapShell from "./MapShell";

const NAIROBI = [-1.2864, 36.8172];

// Fits the view when the leg changes or the ambulance first appears, then leaves the map alone
// so the person can pan and zoom while the ambulance keeps moving.
function FitOnce({ fitKey, points }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 15);
    else if (points.length > 1) map.fitBounds(points, { padding: [60, 60], maxZoom: 16 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, fitKey]);
  return null;
}

/**
 * pickup:        { lat, lng }  where the patient is
 * hospital:      { lat, lng, name }  destination
 * ambulance:     { lat, lng } | null  live position
 * route:         [[lat, lng], ...] | null  road line to draw
 * routeLabel:    text on the middle of the route, for example "4 min - 2.3 km"
 * pickupLabel:   text next to the pickup pin
 * fitKey:        change this to re-fit the view
 */
export default function LiveMap({ pickup, hospital, ambulance, route, routeLabel, pickupLabel = "Pickup point", fitKey, showPickup = true }) {
  const points = [];
  if (ambulance) points.push([ambulance.lat, ambulance.lng]);
  if (route?.length) points.push(route[route.length - 1]);
  else {
    if (pickup) points.push([pickup.lat, pickup.lng]);
    if (hospital) points.push([hospital.lat, hospital.lng]);
  }
  const middle = route?.length > 2 ? route[Math.floor(route.length / 2)] : null;

  return (
    <MapShell center={pickup ? [pickup.lat, pickup.lng] : NAIROBI} zoom={14}>
      <FitOnce fitKey={fitKey} points={points} />
      {route?.length > 1 && <Polyline positions={route} pathOptions={{ color: "#000", weight: 5, opacity: 1 }} />}

      {middle && routeLabel && (
        <Marker position={middle} icon={labelAnchor} interactive={false} keyboard={false}>
          <Tooltip className="map-label map-label-route" direction="center" permanent>{routeLabel}</Tooltip>
        </Marker>
      )}

      {showPickup && pickup && (
        <Marker position={[pickup.lat, pickup.lng]} icon={youIcon}>
          <Tooltip className="map-label" direction="top" offset={[0, -14]} permanent>{pickupLabel}</Tooltip>
        </Marker>
      )}
      {hospital && (
        <Marker position={[hospital.lat, hospital.lng]} icon={hospitalIcon(true)}>
          <Tooltip className="map-label" direction="top" offset={[0, -22]} permanent>{hospital.name || "Hospital"}</Tooltip>
        </Marker>
      )}
      {ambulance && (
        <Marker position={[ambulance.lat, ambulance.lng]} icon={ambulanceIcon} zIndexOffset={1000}>
          <Tooltip className="map-label" direction="bottom" offset={[0, 22]} permanent>Ambulance</Tooltip>
        </Marker>
      )}
    </MapShell>
  );
}
