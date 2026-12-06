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
            {h.verified ? (
              <span className="badge badge-ok">Details checked</span>
            ) : (
              <span className="badge badge-warn">Details not checked</span>
            )}
          </span>
        </span>
      </button>
      {h.phone && (
        <a className="btn btn-dark card-call" href={`tel:${h.phone}`} aria-label={`Call ${h.name}`}>
          Call
        </a>
      )}
    </li>
  );
}
