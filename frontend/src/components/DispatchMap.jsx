import { useEffect } from "react";
import { Marker, Polyline, Tooltip, useMap } from "react-leaflet";
import { ambulanceIcon, hospitalIcon, labelAnchor, requestIcon, requestOnRoadIcon } from "../mapStyle";
import MapShell from "./MapShell";

const NAIROBI = [-1.2864, 36.8172];

// Re-fits when the number of pins changes, and flies to a request when one is chosen in the list.
function Focus({ points, signature, focus }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 14);
    else if (points.length > 1) map.fitBounds(points, { padding: [60, 60], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, signature]);
  useEffect(() => {
    if (focus) map.flyTo(focus, Math.max(map.getZoom(), 14), { duration: 0.6 });
  }, [map, focus]);
  return null;
}

export default function DispatchMap({ waiting, onRoad, ambulances, hospitals, selectedId, route, routeLabel, onSelect }) {
  const located = ambulances.filter((a) => a.latitude != null);
  const requests = [...waiting, ...onRoad];
  const selected = requests.find((r) => r.id === selectedId) || null;
  const points = [
    ...hospitals.map((h) => [h.latitude, h.longitude]),
    ...requests.map((r) => [r.pickup_latitude, r.pickup_longitude]),
    ...located.map((a) => [a.latitude, a.longitude]),
  ];
  const middle = route?.length > 2 ? route[Math.floor(route.length / 2)] : null;

  return (
    <MapShell center={NAIROBI} zoom={11}>
      <Focus
        points={points}
        signature={`${hospitals.length}/${waiting.length}/${onRoad.length}/${located.length}`}
        focus={selected ? [selected.pickup_latitude, selected.pickup_longitude] : null}
      />

      {route?.length > 1 && <Polyline positions={route} pathOptions={{ color: "#000", weight: 5 }} />}
      {middle && routeLabel && (
        <Marker position={middle} icon={labelAnchor} interactive={false} keyboard={false}>
          <Tooltip className="map-label map-label-route" direction="center" permanent>{routeLabel}</Tooltip>
        </Marker>
      )}

      {hospitals.map((h) => (
        <Marker key={`h${h.id}`} position={[h.latitude, h.longitude]} icon={hospitalIcon(true)}>
          <Tooltip className="map-label" direction="top" offset={[0, -22]} permanent>{h.name}</Tooltip>
        </Marker>
      ))}

      {waiting.map((r) => (
        <Marker key={`w${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={requestIcon} eventHandlers={{ click: () => onSelect(r.id) }}>
          <Tooltip className="map-label" direction="right" offset={[16, 0]} permanent={r.id === selectedId}>
            {r.emergency_type_label} - waiting
          </Tooltip>
        </Marker>
      ))}
      {onRoad.map((r) => (
        <Marker key={`r${r.id}`} position={[r.pickup_latitude, r.pickup_longitude]} icon={requestOnRoadIcon} eventHandlers={{ click: () => onSelect(r.id) }}>
          <Tooltip className="map-label" direction="right" offset={[14, 0]} permanent={r.id === selectedId}>
            {r.emergency_type_label}
          </Tooltip>
        </Marker>
      ))}
      {located.map((a) => (
        <Marker key={`a${a.id}`} position={[a.latitude, a.longitude]} icon={ambulanceIcon} zIndexOffset={1000}>
          <Tooltip className="map-label" direction="bottom" offset={[0, 22]} permanent>{a.name}</Tooltip>
        </Marker>
      ))}
    </MapShell>
  );
}
