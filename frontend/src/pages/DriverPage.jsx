import { useCallback, useEffect, useState } from "react";
import { ApiError, driverAdvance, driverMe, driverSendLocation, errorMessage } from "../api";
import { driverSession } from "../session";
import EmergencyBar from "../components/EmergencyBar";

function CodeForm({ onSubmit, notice }) {
  const [code, setCode] = useState("");
  return (
    <form
      className="page narrow"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(code.trim().toUpperCase());
      }}
    >
      <h1>Ambulance driver</h1>
      {notice && <p className="note note-warn">{notice}</p>}
      <div className="field">
        <label htmlFor="code">Your ambulance code</label>
        <input id="code" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoComplete="off" maxLength={12} required />
      </div>
      <button className="btn btn-dark btn-wide">Start shift</button>
    </form>
  );
}

export default function DriverPage() {
  const [code, setCode] = useState(() => driverSession.get());
  const [me, setMe] = useState(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState(false);
  const [gps, setGps] = useState("waiting"); // waiting | ok | denied | error | unsupported
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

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
          setNotice("That code is not valid. Check it and try again.");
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

  // Share this phone's GPS position with the server, at most once every 4 seconds.
  useEffect(() => {
    if (!code) return;
    if (!("geolocation" in navigator)) {
      setGps("unsupported");
      return;
    }
    let last = 0;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGps("ok");
        const now = Date.now();
        if (now - last < 4000) return;
        last = now;
        driverSendLocation(code, pos.coords.latitude, pos.coords.longitude).catch(() => {});
      },
      (err) => setGps(err.code === 1 ? "denied" : "error"),
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [code]);

  async function advance(action) {
    setBusy(true);
    setActionError("");
    try {
      await driverAdvance(code, action);
      refresh();
    } catch (e) {
      setActionError(errorMessage(e));
      refresh();
    } finally {
      setBusy(false);
    }
  }

  if (!code) {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <CodeForm
          notice={notice}
          onSubmit={(c) => {
            driverSession.set(c);
            setNotice("");
            setCode(c);
          }}
        />
      </div>
    );
  }

  const job = me?.request;
  const gpsText = {
    waiting: "Waiting for GPS...",
    ok: "Sharing your location",
    denied: "Location is blocked. Allow it in your browser settings.",
    error: "Cannot read your GPS. Move to open sky.",
    unsupported: "This browser cannot share location.",
  }[gps];

  return (
    <div className="app">
      <EmergencyBar demoMode={me?.demo_mode ?? true} />
      <main className="page">
        <div className="page-head">
          <h1>{me ? me.ambulance.name : "Ambulance"}</h1>
          <button
            className="btn btn-outline"
            onClick={() => {
              driverSession.clear();
              setCode(null);
              setMe(null);
            }}
          >
            End shift
          </button>
        </div>

        <p className={`note ${gps === "ok" ? "" : "note-warn"}`} role="status">{gpsText}</p>
        {problem && <p className="note note-warn" role="status">Connection lost. Trying again...</p>}
        {actionError && <p className="note note-warn" role="alert">{actionError}</p>}

        {me && !job && (
          <p className="empty">Waiting for a dispatch. Keep this page open and your screen on.</p>
        )}

        {job && (
          <section className="panel-card job" aria-label="Current job">
            <h2>{job.status === "accepted" ? "Go to the patient" : "Take the patient to hospital"}</h2>
            <p><strong>{job.emergency_type_label}</strong>. {job.casualties} hurt, patient: {job.conscious_label.toLowerCase()}.</p>
            {job.description && <p className="muted">"{job.description}"</p>}
            <p>Pickup: {job.pickup_latitude.toFixed(5)}, {job.pickup_longitude.toFixed(5)}</p>
            <p>Hospital: <strong>{job.hospital.name}</strong></p>
            <a className="btn btn-dark btn-wide" href={`tel:${job.contact_phone}`}>Call patient: {job.contact_phone}</a>
            {job.hospital.phone && (
              <a className="btn btn-outline btn-wide" href={`tel:${job.hospital.phone}`}>Call hospital</a>
            )}
            {job.status === "accepted" ? (
              <button className="btn btn-primary btn-wide btn-big" disabled={busy} onClick={() => advance("picked_up")}>
                Patient picked up
              </button>
            ) : (
              <button className="btn btn-primary btn-wide btn-big" disabled={busy} onClick={() => advance("completed")}>
                Arrived at hospital
              </button>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
