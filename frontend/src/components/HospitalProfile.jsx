import { useState } from "react";

export default function HospitalProfile({ hospital, origin, onBack }) {
  const h = hospital;
  const [showAmbulanceNote, setShowAmbulanceNote] = useState(false);

  const directions =
    `https://www.google.com/maps/dir/?api=1&destination=${h.latitude},${h.longitude}` +
    `&origin=${origin.lat},${origin.lng}&travelmode=driving`;

  return (
    <article className="profile">
      <button className="back" onClick={onBack}>Back to all hospitals</button>

      <h2>{h.name}</h2>
      <p className="profile-distance">
        <strong>{h.distance_km} km</strong> away, about {h.eta_minutes} min by road (estimate)
      </p>

      <div className="badges">
        {h.is_24_hours && <span className="badge">Open 24 hours</span>}
        {h.has_emergency_unit && <span className="badge">Emergency unit</span>}
        {h.verified ? (
          <span className="badge badge-ok">Details checked</span>
        ) : (
          <span className="badge badge-warn">Details not checked</span>
        )}
      </div>
      {!h.verified && (
        <p className="note note-warn">
          Nobody has checked this hospital's details yet. Confirm by phone before you travel.
        </p>
      )}

      <div className="actions">
        {h.phone ? (
          <a className="btn btn-dark btn-wide" href={`tel:${h.phone}`}>Call hospital: {h.phone}</a>
        ) : (
          <p className="note">No phone number added for this hospital yet. Call 999 or 112.</p>
        )}
        <button className="btn btn-primary btn-wide" onClick={() => setShowAmbulanceNote(true)}>
          Request ambulance
        </button>
        {showAmbulanceNote && (
          <p className="note note-warn" role="alert">
            Ambulance requests are not connected yet. Call 999 or 112 now.
          </p>
        )}
        <a className="btn btn-outline btn-wide" href={directions} target="_blank" rel="noreferrer">
          Get directions
        </a>
      </div>

      <dl className="facts">
        <dt>Address</dt>
        <dd>{h.address || "Not added yet"}</dd>
        <dt>Area</dt>
        <dd>{h.area || "Not added yet"}</dd>
        <dt>Emergency phone</dt>
        <dd>{h.emergency_phone || "Not added yet"}</dd>
        <dt>Ambulance</dt>
        <dd>
          {h.ambulance_verified
            ? "Ambulance available (checked)"
            : h.ambulance_available
              ? "Ambulance reported, not checked"
              : "No ambulance information yet"}
        </dd>
        <dt>Services</dt>
        <dd>
          {h.services.length ? (
            <span className="badges">
              {h.services.map((s) => (
                <span className="badge" key={s.slug}>{s.name}</span>
              ))}
            </span>
          ) : (
            "Not added yet"
          )}
        </dd>
      </dl>
    </article>
  );
}
