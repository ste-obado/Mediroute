import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, dispatchAssign, dispatchDecline, dispatchOverview, dispatcherLogin, errorMessage } from "../api";
import { dispatcherSession } from "../session";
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

function CopyLink({ code }) {
  const [state, setState] = useState("idle"); // idle | copied | manual
  const link = `${window.location.origin}/#/ambulance/${code}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setState("copied");
      setTimeout(() => setState("idle"), 2500);
    } catch {
      setState("manual");
    }
  }

  return (
    <>
      <button className="btn btn-outline" onClick={copy}>{state === "copied" ? "Link copied" : "Copy driver link"}</button>
      {state === "manual" && <input className="link-input" readOnly value={link} onFocus={(e) => e.target.select()} aria-label="Driver link" />}
    </>
  );
}

function PendingCard({ req, ambulances, token, onChanged }) {
  const free = ambulances.filter((a) => !a.busy);
  const [ambulanceId, setAmbulanceId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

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
    <li className="req req-pending">
      <div className="req-head">
        <strong>{req.emergency_type_label}</strong>
        <span className="wait">Waiting {minutes(req.seconds_waiting)}</span>
      </div>
      <p>
        {req.casualties} hurt, patient: {req.conscious_label.toLowerCase()}.
      </p>
      {req.description && <p className="muted">"{req.description}"</p>}
      <p>
        Caller: <a href={`tel:${req.contact_phone}`}>{req.contact_phone}</a>
        {" - "}pickup {req.pickup_latitude.toFixed(4)}, {req.pickup_longitude.toFixed(4)}
      </p>
      <div className="req-actions">
        <select value={ambulanceId} onChange={(e) => setAmbulanceId(e.target.value)} aria-label="Choose an ambulance">
          <option value="">{free.length ? "Choose an ambulance" : "No free ambulance"}</option>
          {free.map((a) => (
            <option key={a.id} value={a.id}>{a.name} ({a.registration})</option>
          ))}
        </select>
        <button className="btn btn-primary" disabled={busy || !ambulanceId} onClick={() => run(() => dispatchAssign(token, req.id, Number(ambulanceId)))}>
          Send ambulance
        </button>
        <button className="btn btn-outline" disabled={busy} onClick={() => run(() => dispatchDecline(token, req.id))}>
          Cannot send
        </button>
      </div>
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
      <main className="page wide">
        <div className="page-head">
          <div>
            <h1 className="title">Emergency requests</h1>
            {overview && <p className="muted">{overview.hospital_names.join(", ")}</p>}
          </div>
          <button className="btn btn-outline" onClick={logout}>Sign out</button>
        </div>
        {problem && <p className="note note-warn" role="status">Connection lost. Trying again...</p>}
        {!overview && <p className="empty">Loading...</p>}

        {overview && (
          <div className="dispatch-grid">
            <section>
              <h2>Waiting ({waiting.length})</h2>
              {waiting.length === 0 && <p className="empty">No requests waiting.</p>}
              <ul className="reqs">
                {waiting.map((r) => (
                  <PendingCard key={r.id} req={r} ambulances={overview.ambulances} token={token} onChanged={refresh} />
                ))}
              </ul>

              <h2>On the road ({onRoad.length})</h2>
              {onRoad.length === 0 && <p className="empty">No ambulances on a call.</p>}
              <ul className="reqs">
                {onRoad.map((r) => (
                  <li className="req" key={r.id}>
                    <div className="req-head">
                      <strong>{r.emergency_type_label}</strong>
                      <span className="badge">{r.status_label}</span>
                    </div>
                    <p>{r.ambulance_name} to {r.hospital.name}. Caller: <a href={`tel:${r.contact_phone}`}>{r.contact_phone}</a></p>
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <DispatchMap waiting={waiting} onRoad={onRoad} ambulances={overview.ambulances} />
              <h2>Your ambulances</h2>
              {overview.ambulances.length === 0 && <p className="empty">No ambulances added yet. Add them in the admin site.</p>}
              <ul className="reqs">
                {overview.ambulances.map((a) => (
                  <li className="req" key={a.id}>
                    <div className="req-head">
                      <strong>{a.name}</strong>
                      <span className={`badge ${a.busy ? "badge-warn" : "badge-ok"}`}>{a.busy ? "On a call" : "Free"}</span>
                    </div>
                    <p className="muted">{a.registration} - driver {a.driver_name || "not set"} - location {ago(a.location_updated_at)}</p>
                    <div className="req-actions"><CopyLink code={a.access_code} /></div>
                  </li>
                ))}
              </ul>
              {overview.recent.length > 0 && (
                <>
                  <h2>Recently closed</h2>
                  <ul className="reqs">
                    {overview.recent.map((r) => (
                      <li className="req req-closed" key={r.id}>{r.emergency_type_label}: {r.status_label}</li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
