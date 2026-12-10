import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, dispatchAssign, dispatchDecline, dispatchForward, dispatchOverview, dispatchResetLink, dispatcherLogin, errorMessage } from "../api";
import { dispatcherSession } from "../session";
import { formatDuration } from "../routing";
import { useLiveRoute } from "../useLiveRoute";
import EmergencyBar from "../components/EmergencyBar";
import DispatchMap from "../components/DispatchMap";

function minutes(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function ago(iso) {
  if (!iso) return "no signal yet";
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return sec < 60 ? `${sec}s ago` : `${Math.round(sec / 60)} min ago`;
}

// A short beep when a new request arrives. Browsers may block sound until the page has been clicked.
function beep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = 880;
    gain.gain.value = 0.15;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {
    /* no sound available */
  }
}

function LoginForm({ onLoggedIn, notice }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { token } = await dispatcherLogin(username.trim(), password);
      dispatcherSession.set(token);
      onLoggedIn(token);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="page narrow" onSubmit={submit}>
      <h1 className="title">Hospital sign in</h1>
      {notice && <p className="note note-warn">{notice}</p>}
      <div className="field">
        <label htmlFor="u">Username</label>
        <input id="u" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
      </div>
      <div className="field">
        <label htmlFor="p">Password</label>
        <input id="p" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      </div>
      {error && <p className="note note-warn" role="alert">{error}</p>}
      <button className="btn btn-primary btn-wide" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
    </form>
  );
}

function CopyButton({ text, label, doneLabel = "Copied" }) {
  const [state, setState] = useState("idle"); // idle | copied | manual

  async function copy(e) {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("manual");
    }
  }

  return (
    <>
      <button className="btn btn-outline btn-sm" onClick={copy}>{state === "copied" ? doneLabel : label}</button>
      {state === "manual" && (
        <input className="link-input" readOnly value={text} onClick={(e) => e.stopPropagation()} onFocus={(e) => e.target.select()} aria-label={label} />
      )}
    </>
  );
}

// The driver's private link. "Reset" makes the old link stop working (lost phone, driver left).
function DriverLink({ ambulance, token, onChanged }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState("");
  const link = `${window.location.origin}/#/ambulance/${ambulance.access_code}`;

  async function reset() {
    setError("");
    try {
      await dispatchResetLink(token, ambulance.id);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    }
    setConfirming(false);
  }

  return (
    <>
      <div className="rrow-actions">
        <CopyButton text={link} label="Copy driver link" doneLabel="Link copied" />
        {!confirming && <button className="btn btn-outline btn-sm" onClick={() => setConfirming(true)}>Reset link</button>}
        {confirming && (
          <>
            <span className="small">The old link will stop working.</span>
            <button className="btn btn-primary btn-sm" onClick={reset}>Reset</button>
            <button className="btn btn-outline btn-sm" onClick={() => setConfirming(false)}>Keep</button>
          </>
        )}
      </div>
      {error && <p className="note note-warn" role="alert">{error}</p>}
    </>
  );
}

function RequestRow({ req, ambulances, token, selected, isNext, onSelect, onChanged }) {
  const free = ambulances.filter((a) => !a.busy);
  const [ambulanceId, setAmbulanceId] = useState("");
  const [forwardId, setForwardId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const isWaiting = req.status === "pending";
  const smsText = `MediRoute: your ambulance is on the way. Track it live: ${req.tracking_url}`;

  async function run(action) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  }

  return (
    <li
      className={`rrow${selected ? " is-selected" : ""}${isWaiting ? " is-waiting" : ""}`}
      onClick={() => onSelect(req.id)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          onSelect(req.id);
        }
      }}
      role="button"
      tabIndex={0}
      aria-pressed={selected}
    >
      <div className="rrow-top">
        <span className="rtype">
          {req.emergency_type_label}
          {req.priority === 1 && <span className="tag tag-dark tag-gap">Critical</span>}
          {req.priority === 2 && <span className="tag tag-gap">Urgent</span>}
          {isNext && <span className="tag tag-gap">Next</span>}
        </span>
        {isWaiting ? <span className="rwait">Waiting {minutes(req.seconds_waiting)}</span> : <span className="tag">{req.status_label}</span>}
      </div>
      <p className="rrow-meta">
        {req.casualties} hurt - {req.conscious_label.toLowerCase()} -{" "}
        <a href={`tel:${req.contact_phone}`} onClick={(e) => e.stopPropagation()}>{req.contact_phone}</a>
      </p>
      {req.description && <p className="rrow-note">"{req.description}"</p>}
      {req.original_hospital_name && <p className="rrow-meta">Passed on from {req.original_hospital_name}</p>}
      {!isWaiting && <p className="rrow-meta">{req.ambulance_name} to {req.hospital.name}</p>}
      {!isWaiting && (
        <div className="rrow-actions" onClick={(e) => e.stopPropagation()}>
          <span className="tag">{req.tracking_sent_at ? "Tracking link texted to caller" : "Link not sent"}</span>
          <CopyButton text={req.tracking_url} label="Copy tracking link" doneLabel="Link copied" />
          <a className="btn btn-outline btn-sm" href={`sms:${req.contact_phone}?&body=${encodeURIComponent(smsText)}`}>Text it</a>
        </div>
      )}

      {isWaiting && (
        <div className="rrow-actions" onClick={(e) => e.stopPropagation()}>
          <select value={ambulanceId} onChange={(e) => setAmbulanceId(e.target.value)} aria-label="Choose an ambulance">
            <option value="">{free.length ? "Choose ambulance" : "No free ambulance"}</option>
            {free.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.registration})</option>
            ))}
          </select>
          <button className="btn btn-primary btn-sm" disabled={busy || !ambulanceId} onClick={() => run(() => dispatchAssign(token, req.id, Number(ambulanceId)))}>
            Send
          </button>
          <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => run(() => dispatchDecline(token, req.id))}>
            Cannot send
          </button>
        </div>
      )}
      {isWaiting && req.alternatives?.length > 0 && (
        <div className="rrow-actions" onClick={(e) => e.stopPropagation()}>
          <select value={forwardId} onChange={(e) => setForwardId(e.target.value)} aria-label="Forward to another hospital">
            <option value="">No free ambulance here. Forward to...</option>
            {req.alternatives.map((a) => (
              <option key={a.id} value={a.id}>{a.name} - {a.distance_km} km - {a.free_ambulances} free</option>
            ))}
          </select>
          <button className="btn btn-outline btn-sm" disabled={busy || !forwardId} onClick={() => run(() => dispatchForward(token, req.id, Number(forwardId)))}>
            Forward
          </button>
        </div>
      )}
      {error && <p className="note note-warn" role="alert">{error}</p>}
    </li>
  );
}

export default function HospitalPage() {
  const [token, setToken] = useState(() => dispatcherSession.get());
  const [overview, setOverview] = useState(null);
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState(false);
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState("requests"); // requests | ambulances
  const [selectedId, setSelectedId] = useState(null);
  const seenPending = useRef(null);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!token) return;
    let stopped = false;
    let timer;
    const controller = new AbortController();

    async function poll() {
      try {
        const data = await dispatchOverview(token, controller.signal);
        if (stopped) return;
        // Beep when a request appears that we have not seen yet.
        const ids = new Set(data.active.filter((r) => r.status === "pending").map((r) => r.id));
        if (seenPending.current && [...ids].some((i) => !seenPending.current.has(i))) beep();
        seenPending.current = ids;
        setOverview(data);
        setProblem(false);
      } catch (e) {
        if (stopped || e.name === "AbortError") return;
        if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
          dispatcherSession.clear();
          setToken(null);
          setNotice("Your session ended. Please sign in again.");
          return;
        }
        setProblem(true);
      }
      timer = setTimeout(poll, 3000);
    }
    poll();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [token, tick]);

  const waiting = overview?.active.filter((r) => r.status === "pending") ?? [];
  const onRoad = overview?.active.filter((r) => r.status !== "pending") ?? [];
  const freeCount = overview ? overview.ambulances.filter((a) => !a.busy).length : 0;

  // The request picked in the list: draw the ambulance's road route to it on the map.
  const selectedReq = overview?.active.find((r) => r.id === selectedId) ?? null;
  const selAmb = selectedReq?.ambulance_id ? overview.ambulances.find((a) => a.id === selectedReq.ambulance_id) : null;
  const ambPos = selAmb && selAmb.latitude != null ? { lat: selAmb.latitude, lng: selAmb.longitude } : null;
  const target = !selectedReq
    ? null
    : selectedReq.status === "accepted"
      ? { lat: selectedReq.pickup_latitude, lng: selectedReq.pickup_longitude }
      : selectedReq.status === "picked_up"
        ? { lat: selectedReq.hospital.latitude, lng: selectedReq.hospital.longitude }
        : null;
  const live = useLiveRoute({ from: ambPos, to: target, legKey: `${selectedId}:${selectedReq?.status}` });

  // Show the number of waiting requests in the browser tab.
  useEffect(() => {
    document.title = waiting.length ? `(${waiting.length}) MediRoute hospital` : "MediRoute hospital";
  }, [waiting.length]);

  if (!token) {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <LoginForm onLoggedIn={(t) => { setNotice(""); seenPending.current = null; setToken(t); }} notice={notice} />
      </div>
    );
  }

  const logout = () => {
    dispatcherSession.clear();
    setToken(null);
    setOverview(null);
  };

  return (
    <div className="app">
      <EmergencyBar demoMode={overview?.demo_mode ?? true} />
      <main className="main">
        <section className="map-wrap" aria-label="Map of requests and ambulances">
          {overview && (
            <DispatchMap
              waiting={waiting}
              onRoad={onRoad}
              ambulances={overview.ambulances}
              hospitals={overview.hospitals}
              selectedId={selectedId}
              route={live.route?.coords}
              routeLabel={live.route ? `${formatDuration(live.route.durationMin)} - ${live.route.distanceKm.toFixed(1)} km` : null}
              onSelect={(id) => { setSelectedId(id); setTab("requests"); }}
            />
          )}
        </section>

        <section className="panel dash">
          <div className="page-head">
            <div>
              <h1 className="title title-sm">Emergency requests</h1>
              {overview && <p className="muted">{overview.hospital_names.join(", ")}</p>}
            </div>
            <button className="btn btn-outline btn-sm" onClick={logout}>Sign out</button>
          </div>

          {problem && <p className="note note-warn" role="status">Connection lost. Trying again...</p>}
          {!overview && <p className="empty">Loading...</p>}

          {overview && (
            <>
              <dl className="stats">
                <div><dd>{waiting.length}</dd><dt>Waiting</dt></div>
                <div><dd>{onRoad.length}</dd><dt>On the road</dt></div>
                <div><dd>{freeCount}/{overview.ambulances.length}</dd><dt>Ambulances free</dt></div>
              </dl>

              {waiting.length > 0 && freeCount === 0 && (
                <p className="note note-warn" role="status">
                  All your ambulances are busy and {waiting.length} request{waiting.length > 1 ? "s are" : " is"} waiting.
                  Forward a request to a nearby hospital below. If you do nothing, the system passes it on after{" "}
                  {overview.overflow_after_seconds} seconds.
                </p>
              )}

              <div className="tabs" role="tablist" aria-label="Sections">
                <button role="tab" aria-selected={tab === "requests"} className={tab === "requests" ? "is-on" : ""} onClick={() => setTab("requests")}>Requests</button>
                <button role="tab" aria-selected={tab === "ambulances"} className={tab === "ambulances" ? "is-on" : ""} onClick={() => setTab("ambulances")}>Ambulances</button>
              </div>

              {tab === "requests" && (
                <div role="tabpanel">
                  {waiting.length === 0 && onRoad.length === 0 && <p className="empty">No active requests.</p>}
                  {waiting.length > 0 && <h2 className="group-title">Waiting for an ambulance</h2>}
                  <ul className="rlist">
                    {waiting.map((r, i) => (
                      <RequestRow key={r.id} req={r} ambulances={overview.ambulances} token={token} selected={r.id === selectedId} isNext={i === 0 && waiting.length > 1} onSelect={setSelectedId} onChanged={refresh} />
                    ))}
                  </ul>
                  {onRoad.length > 0 && <h2 className="group-title">On the road</h2>}
                  <ul className="rlist">
                    {onRoad.map((r) => (
                      <RequestRow key={r.id} req={r} ambulances={overview.ambulances} token={token} selected={r.id === selectedId} onSelect={setSelectedId} onChanged={refresh} />
                    ))}
                  </ul>
                  {overview.recent.length > 0 && (
                    <>
                      <h2 className="group-title">Recently closed</h2>
                      <ul className="rlist">
                        {overview.recent.map((r) => (
                          <li className="rrow rrow-closed" key={r.id}>
                            <div className="rrow-top"><span className="rtype">{r.emergency_type_label}</span><span className="tag">{r.status_label}</span></div>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              )}

              {tab === "ambulances" && (
                <div role="tabpanel">
                  {overview.ambulances.length === 0 && <p className="empty">No ambulances yet. Add them in the admin site.</p>}
                  <ul className="rlist">
                    {overview.ambulances.map((a) => (
                      <li className="rrow" key={a.id}>
                        <div className="rrow-top">
                          <span className="rtype">{a.name}</span>
                          <span className={`tag ${a.busy ? "tag-dark" : ""}`}>{a.busy ? "On a call" : "Free"}</span>
                        </div>
                        <p className="rrow-meta">{a.registration} - driver {a.driver_name || "not set"} - location {ago(a.location_updated_at)}</p>
                        <DriverLink ambulance={a} token={token} onChanged={refresh} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  );
}
