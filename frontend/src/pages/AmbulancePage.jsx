import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, driverAdvance, driverMe, driverSendLocation, errorMessage } from "../api";
import { driverSession } from "../session";
import { go } from "../router";
import { distanceMeters, formatDistance, formatDuration, offsetPoint, walkAlong } from "../routing";
import { useLiveRoute } from "../useLiveRoute";
import EmergencyBar from "../components/EmergencyBar";
import LiveMap from "../components/LiveMap";
import { PhoneIcon } from "../components/Icons";

const SIM_METERS_PER_TICK = 150; // demo driving speed: 150 m every 2 seconds
const ARRIVED_KM = 0.06;

export default function AmbulancePage({ code: linkCode }) {
  // The driver opens the private link once; the token is remembered on this phone.
  const [code, setCode] = useState(() => linkCode || driverSession.get());
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState(false);
  const [gps, setGps] = useState("waiting"); // waiting | ok | denied | error | unsupported
  const [pos, setPos] = useState(null); // the ambulance's latest known position
  const [simulate, setSimulate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [showSteps, setShowSteps] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  const simRef = useRef(false);
  simRef.current = simulate;

  useEffect(() => {
    if (linkCode) {
      driverSession.set(linkCode);
      setCode(linkCode);
    }
  }, [linkCode]);

  // Check for a new assignment every 4 seconds.
  useEffect(() => {
    if (!code) return;
    let stopped = false;
    let timer;
    const controller = new AbortController();

    async function poll() {
      try {
        const data = await driverMe(code, controller.signal);
        if (stopped) return;
        setMe(data);
        setProblem(false);
      } catch (e) {
        if (stopped || e.name === "AbortError") return;
        if (e instanceof ApiError && e.status === 401) {
          driverSession.clear();
          setCode(null);
          setMe(null);
          setNotice("This ambulance link is not valid any more. Ask your hospital for a new one.");
          return;
        }
        setProblem(true);
      }
      timer = setTimeout(poll, 4000);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [code, tick]);

  // Real GPS: share this phone's position, at most once every 4 seconds.
  useEffect(() => {
    if (!code) return;
    if (!("geolocation" in navigator)) {
      setGps("unsupported");
      return;
    }
    let last = 0;
    const watchId = navigator.geolocation.watchPosition(
      (p) => {
        setGps("ok");
        if (simRef.current) return; // the demo simulation is driving instead
        const here = { lat: p.coords.latitude, lng: p.coords.longitude };
        setPos(here);
        const now = Date.now();
        if (now - last < 4000) return;
        last = now;
        driverSendLocation(code, here.lat, here.lng).catch(() => {});
      },
      (err) => setGps(err.code === 1 ? "denied" : "error"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [code]);

  const job = me?.request;
  const pickup = job ? { lat: job.pickup_latitude, lng: job.pickup_longitude } : null;
  const hospital = job ? { lat: job.hospital.latitude, lng: job.hospital.longitude, name: job.hospital.name } : null;
  const target = job ? (job.status === "accepted" ? pickup : hospital) : null;

  const nav = useLiveRoute({
    from: pos,
    to: target,
    legKey: job ? `${job.id}:${job.status}:${simulate ? "sim" : "gps"}` : "none",
  });

  // Demo mode, step 1: start the pretend ambulance at a sensible place.
  useEffect(() => {
    if (!simulate || !job) return;
    setPos((prev) => {
      if (job.status === "accepted") {
        const d = prev ? distanceMeters([prev.lat, prev.lng], [pickup.lat, pickup.lng]) : 0;
        return !prev || d < 400 || d > 8000 ? offsetPoint(pickup) : prev; // start about 2.5 km away
      }
      const d = prev ? distanceMeters([prev.lat, prev.lng], [pickup.lat, pickup.lng]) : Infinity;
      return d < 1500 ? prev : pickup; // after pickup the ambulance is where the patient was
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulate, job?.id, job?.status]);

  // Demo mode, step 2: drive along the road route and report the position to the server.
  useEffect(() => {
    if (!simulate || !nav.route || !job) return;
    const walk = { coords: nav.route.coords };
    const timer = setInterval(() => {
      if (walk.coords.length < 2) {
        clearInterval(timer);
        return;
      }
      const { point, rest } = walkAlong(walk.coords, SIM_METERS_PER_TICK);
      walk.coords = rest;
      const here = { lat: point[0], lng: point[1] };
      setPos(here);
      driverSendLocation(code, here.lat, here.lng).catch(() => {});
    }, 2000);
    return () => clearInterval(timer);
  }, [simulate, nav.route, code, job]);

  async function advance(action) {
    setBusy(true);
    setActionError("");
    try {
      await driverAdvance(code, action);
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(false);
      refresh();
    }
  }

  function endShift() {
    driverSession.clear();
    go("/");
  }

  if (!code) {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <main className="page narrow">
          <h1 className="title">Ambulance</h1>
          <p className="note note-warn">
            {notice || "Open the private link your hospital sent you. It signs this phone in, so there is no code to type."}
          </p>
          <a className="btn btn-outline" href="#/">Back to MediRoute</a>
        </main>
      </div>
    );
  }

  const gpsText = {
    waiting: "Waiting for GPS...",
    ok: simulate ? "Demo driving: the ambulance is simulated" : "Sharing your location",
    denied: "Location is blocked. Allow it in your browser settings.",
    error: "Cannot read your GPS. Move to open sky.",
    unsupported: "This browser cannot share location.",
  }[gps];

  const route = nav.route;
  const arrived = route && route.distanceKm < ARRIVED_KM;
  const steps = route?.steps ?? [];
  const next = steps.length > 1 ? { text: steps[1].text, inM: steps[0].distanceM } : steps[0] ? { text: steps[0].text } : null;
  const googleFallback = target
    ? `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`
    : "#";

  return (
    <div className="app">
      <EmergencyBar demoMode={me?.demo_mode ?? true} />
      <main className="main">
        <section className="map-wrap" aria-label="Navigation map">
          <LiveMap
            pickup={pickup}
            hospital={job ? hospital : null}
            ambulance={pos}
            route={route?.coords}
            routeLabel={route ? `${formatDuration(route.durationMin)} - ${route.distanceKm.toFixed(1)} km` : null}
            pickupLabel="Patient"
            showPickup={!!job && job.status === "accepted"}
            fitKey={job ? `${job.id}:${job.status}:${pos ? "pos" : "none"}` : "none"}
          />
        </section>

        <section className="panel">
          <div className="page-head">
            <div>
              <h1 className="title">
                {!job ? "Waiting for a call" : job.status === "accepted" ? "Go to the patient" : "Take the patient to hospital"}
              </h1>
              <p className="muted">{me ? me.ambulance.name : "Ambulance"}</p>
            </div>
          </div>

          <p className={`note ${gps === "ok" ? "" : "note-warn"}`} role="status">{gpsText}</p>
          {problem && <p className="note note-warn" role="status">Connection lost. Trying again...</p>}
          {actionError && <p className="note note-warn" role="alert">{actionError}</p>}

          {me && !job && <p className="empty">Keep this page open and your screen on. A call will appear here.</p>}

          {job && (
            <>
              <div className="eta-card">
                {route ? (
                  <>
                    <p className="eta">
                      <strong>{formatDuration(route.durationMin)}</strong> <span>{route.distanceKm.toFixed(1)} km</span>
                    </p>
                    <p className="muted">
                      {job.status === "accepted" ? "to the patient" : `to ${job.hospital.name}`}
                    </p>
                  </>
                ) : (
                  <p className="muted">
                    {!pos ? "Waiting for your GPS position..." : nav.state === "error" ? "Could not load the route." : "Finding the route..."}
                  </p>
                )}
                {arrived ? (
                  <p className="next-step"><strong>You have arrived.</strong></p>
                ) : (
                  next && (
                    <p className="next-step">
                      {next.inM != null ? `In ${formatDistance(next.inM)}: ` : ""}
                      <strong>{next.text}</strong>
                    </p>
                  )
                )}
                {nav.state === "error" && !route && (
                  <a href={googleFallback} target="_blank" rel="noreferrer">Open directions in Google Maps</a>
                )}
              </div>

              {job.status === "accepted" ? (
                <button className="btn btn-primary btn-wide btn-big" disabled={busy} onClick={() => advance("picked_up")}>
                  Patient picked up
                </button>
              ) : (
                <button className="btn btn-primary btn-wide btn-big" disabled={busy} onClick={() => advance("completed")}>
                  Arrived at hospital
                </button>
              )}

              <a className="btn btn-outline btn-wide" href={`tel:${job.contact_phone}`}>
                <PhoneIcon />Call patient: {job.contact_phone}
              </a>

              {route && (
                <>
                  <button className="btn btn-outline btn-wide" onClick={() => setShowSteps((v) => !v)} aria-expanded={showSteps}>
                    {showSteps ? "Hide all directions" : "Show all directions"}
                  </button>
                  {showSteps && (
                    <ol className="steps" aria-label="Directions">
                      {steps.map((s, i) => (
                        <li key={i}>
                          <span className="step-text">{s.text}</span>
                          {s.type !== "arrive" && <span className="step-dist">{formatDistance(s.distanceM)}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}

              <dl className="facts">
                <dt>Emergency</dt>
                <dd>{job.emergency_type_label}</dd>
                <dt>People hurt</dt>
                <dd>{job.casualties}</dd>
                <dt>Patient</dt>
                <dd>{job.conscious_label}</dd>
                {job.description && (<><dt>Notes</dt><dd>{job.description}</dd></>)}
                <dt>Hospital</dt>
                <dd>{job.hospital.name}</dd>
              </dl>
            </>
          )}

          <div className="demo-tools">
            <label className="switch">
              <input type="checkbox" checked={simulate} onChange={(e) => setSimulate(e.target.checked)} />
              <span>Demo: simulate driving</span>
            </label>
            <button className="btn btn-outline" onClick={endShift}>End shift</button>
          </div>
        </section>
      </main>
    </div>
  );
}
