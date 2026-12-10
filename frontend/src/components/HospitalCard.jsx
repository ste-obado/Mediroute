import { PhoneIcon } from "./Icons";

export default function HospitalCard({ hospital, onSelect }) {
  const h = hospital;
  return (
    <li className="card">
      <button className="card-main" onClick={() => onSelect(h.id)}>
        <span className="card-distance">
          <strong>{h.distance_km}</strong> km
        </span>
        <span className="card-body">
          <span className="card-name">{h.name}</span>
          <span className="card-meta">
            {h.area || h.address || "Address not added yet"}
            {" - about "}{h.eta_minutes} min by road (estimate)
          </span>
          <span className="badges">
            {h.is_24_hours && <span className="badge">Open 24 hours</span>}
            {h.has_emergency_unit && <span className="badge">Emergency unit</span>}
            {h.ambulance_fleet === 0 ? (
              <span className="badge badge-warn">No ambulance listed</span>
            ) : h.free_ambulances > 0 ? (
              <span className="badge badge-ok">{h.free_ambulances} ambulance{h.free_ambulances > 1 ? "s" : ""} free</span>
            ) : h.ambulance_fleet > 0 ? (
              <span className="badge badge-warn">All ambulances busy</span>
            ) : null}
            {h.verified ? (
              <span className="badge badge-ok">Details checked</span>
            ) : (
              <span className="badge badge-warn">Not checked</span>
            )}
          </span>
        </span>
      </button>
      {h.phone && (
        <a className="call-btn" href={`tel:${h.phone}`} aria-label={`Call ${h.name}`}>
          <PhoneIcon />
        </a>
      )}
    </li>
  );
}
