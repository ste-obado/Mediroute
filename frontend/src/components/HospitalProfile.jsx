import { useState } from "react";
import { formatDistance, formatDuration } from "../routing";
import EmergencyForm from "./EmergencyForm";
import { PhoneIcon } from "./Icons";

export default function HospitalProfile({ hospital, origin, route, routeState, onBack }) {
  const h = hospital;
  const [requesting, setRequesting] = useState(false);
  const [showSteps, setShowSteps] = useState(false);

  // Only used if in-app routing fails, so the person is never left without directions.
  const googleFallback =
    `https://www.google.com/maps/dir/?api=1&destination=${h.latitude},${h.longitude}` +
    `&origin=${origin.lat},${origin.lng}&travelmode=driving`;

  if (requesting) {
    return <EmergencyForm hospital={h} origin={origin} onBack={() => setRequesting(false)} />;
  }

  return (
    <article className="profile">
      <button className="back" onClick={onBack}>Back to all hospitals</button>

      <h2>{h.name}</h2>
      <p className="profile-distance">
        {routeState === "ok" ? (
          <>
            <strong>{route.distanceKm.toFixed(1)} km</strong> by road, about{" "}
            <strong>{formatDuration(route.durationMin)}</strong> (no traffic)
          </>
        ) : (
          <>
            <strong>{h.distance_km} km</strong> away in a straight line
            {routeState === "loading" && ". Finding the road route..."}
          </>
        )}
      </p>

      <div className="badges">
        {h.is_24_hours && <span className="badge">Open 24 hours</span>}
        {h.has_emergency_unit && <span className="badge">Emergency unit</span>}
        {h.verified ? (
          <span className="badge badge-ok">Details checked</span>
        ) : (
          <span className="badge badge-warn">Not checked</span>
        )}
      </div>
      {h.ambulance_fleet != null && h.free_ambulances === 0 && (
        <p className="note note-warn">
          {h.ambulance_fleet === 0
            ? "This hospital has no ambulance listed."
            : "All of this hospital's ambulances are busy right now."}{" "}
          If you request one, your request is passed to the nearest hospital that has an ambulance free. Call 999 if it
          cannot wait.
        </p>
      )}
      {!h.verified && (
        <p className="note note-warn">
          Nobody has checked this hospital's details yet. Confirm by phone before you travel.
        </p>
      )}

      <div className="actions">
        {h.phone ? (
          <a className="btn btn-outline btn-wide" href={`tel:${h.phone}`}><PhoneIcon />Call hospital: {h.phone}</a>
        ) : (
          <p className="note">No phone number added for this hospital yet. Call 999 or 112.</p>
        )}
        <button className="btn btn-primary btn-wide btn-big" onClick={() => setRequesting(true)}>
          Request ambulance
        </button>
        <button
          className="btn btn-outline btn-wide"
          onClick={() => setShowSteps((v) => !v)}
          disabled={routeState !== "ok"}
          aria-expanded={showSteps}
        >
          {routeState === "loading" && "Loading directions..."}
          {routeState === "ok" && (showSteps ? "Hide directions" : "Show directions")}
          {routeState === "error" && "Directions unavailable"}
          {routeState === "idle" && "Directions"}
        </button>
      </div>

      {routeState === "error" && (
        <p className="note note-warn">
          Could not load road directions in the app.{" "}
          <a href={googleFallback} target="_blank" rel="noreferrer">Open them in Google Maps</a>.
        </p>
      )}

      {routeState === "ok" && showSteps && (
        <ol className="steps" aria-label="Directions">
          {route.steps.map((s, i) => (
            <li key={i}>
              <span className="step-text">{s.text}</span>
              {s.type !== "arrive" && <span className="step-dist">{formatDistance(s.distanceM)}</span>}
            </li>
          ))}
        </ol>
      )}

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
