import { useEffect, useState } from "react";
import { ApiError, cancelEmergency, errorMessage, getEmergency } from "../api";
import { activeRequest } from "../session";
import { go } from "../router";
import { formatDuration } from "../routing";
import { useLiveRoute } from "../useLiveRoute";
import EmergencyBar from "../components/EmergencyBar";
import LiveMap from "../components/LiveMap";
import { PhoneIcon, ShareIcon } from "../components/Icons";

const WAIT_LIMIT_SECONDS = 60;

function initials(name) {
  return (name || "A").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
}

export default function TrackPage({ id }) {
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState(""); // "" | "notfound" | "network"
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [copied, setCopied] = useState(false);

  // Check the request every 3 seconds until it ends.
  useEffect(() => {
    let stopped = false;
    let timer;
    const controller = new AbortController();

    async function tick() {
      try {
        const d = await getEmergency(id, controller.signal);
        if (stopped) return;
        setData(d);
        setProblem("");
        if (!d.is_active) {
          activeRequest.clear(); // nothing left to come back to
          return;
        }
      } catch (e) {
        if (stopped || e.name === "AbortError") return;
        if (e instanceof ApiError && e.status === 404) {
          setProblem("notfound");
          activeRequest.clear();
          return;
        }
        setProblem("network");
      }
      timer = setTimeout(tick, 3000);
    }
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [id]);

  // Live route: ambulance -> patient, then ambulance -> hospital after pickup.
  const status = data?.status;
  const amb = data?.ambulance;
  const ambPos = amb && amb.latitude != null ? { lat: amb.latitude, lng: amb.longitude } : null;
  const pickup = data ? { lat: data.pickup_latitude, lng: data.pickup_longitude } : null;
  const hospital = data ? { lat: data.hospital.latitude, lng: data.hospital.longitude } : null;
  const target = status === "accepted" ? pickup : status === "picked_up" ? hospital : null;
  const live = useLiveRoute({ from: ambPos, to: target, legKey: status || "none" });

  async function doCancel() {
    setCancelError("");
    try {
      const d = await cancelEmergency(id);
      setData(d);
      activeRequest.clear();
    } catch (e) {
      setCancelError(errorMessage(e));
    }
    setConfirmCancel(false);
  }

  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: "Ambulance tracking", url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      }
    } catch {
      /* the person closed the share sheet */
    }
  }

  if (problem === "notfound") {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <main className="page">
          <h1 className="title">Request not found</h1>
          <p className="note note-warn">We could not find this request. If you need help now, call 999 or 112.</p>
          <button className="btn btn-primary" onClick={() => go("/")}>Back to hospitals</button>
        </main>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <main className="page">
          <p className="empty">{problem === "network" ? "Cannot reach the server. Trying again..." : "Loading your request..."}</p>
        </main>
      </div>
    );
  }

  const noAmbulance = status === "declined" || (status === "pending" && data.seconds_waiting >= WAIT_LIMIT_SECONDS);
  const cancellable = status === "pending" || status === "accepted";
  const liveOk = live.state === "ok" && live.route;
  const staleSeconds = amb?.location_age_seconds ?? null;

  let title;
  let sub;
  let barPercent;
  if (status === "pending") {
    title = "Finding an ambulance";
    sub = `Asking ${data.hospital.name} to send one`;
    barPercent = Math.min(100, (data.seconds_waiting / WAIT_LIMIT_SECONDS) * 100);
  } else if (status === "accepted") {
    title = liveOk ? `Arriving in ${formatDuration(live.route.durationMin)}` : "Ambulance on the way";
    sub = liveOk
      ? "The ambulance is on its way to you"
      : ambPos ? "Finding the road route..." : "Waiting for the ambulance's live location";
    barPercent = Math.max(6, live.progress * 100);
  } else if (status === "picked_up") {
    title = liveOk ? `Hospital in ${formatDuration(live.route.durationMin)}` : "Heading to the hospital";
    sub = `Taking the patient to ${data.hospital.name}`;
    barPercent = Math.max(6, live.progress * 100);
  } else if (status === "completed") {
    title = "You have arrived";
    sub = data.hospital.name;
    barPercent = 100;
  } else if (status === "cancelled") {
    title = "Request cancelled";
    sub = "No ambulance is coming for this request.";
    barPercent = 0;
  } else {
    title = "No ambulance available";
    sub = `${data.hospital.name} could not send one.`;
    barPercent = 0;
  }

  return (
    <div className="app">
      <EmergencyBar demoMode={data.is_demo} />
      <main className="main">
        <section className="map-wrap" aria-label="Live map">
          <LiveMap
            pickup={pickup}
            hospital={hospital}
            ambulance={ambPos}
            route={live.route?.coords}
            showPickup={status !== "picked_up" && status !== "completed"}
            fitKey={`${status}:${ambPos ? "live" : "none"}`}
          />
        </section>

        <section className="panel">
          <div>
            <h1 className="title">{title}</h1>
            <p className="muted">{sub}</p>
          </div>

          {data.is_active && (
            <div className="progress" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(barPercent)}>
              <div className={`progress-bar${status === "pending" ? " is-waiting" : ""}`} style={{ width: `${barPercent}%` }} />
            </div>
          )}

          {problem === "network" && <p className="note note-warn" role="status">Connection lost. Trying again...</p>}

          {noAmbulance && (
            <div className="alarm" role="alert">
              <p>
                {status === "declined" ? "No ambulance is available right now." : "No ambulance has accepted yet."}{" "}
                Do not wait. Call for help now.
              </p>
              <a className="btn btn-light btn-wide btn-big" href="tel:999">Call 999</a>
              <a className="btn btn-light btn-wide" href="tel:112">Call 112</a>
            </div>
          )}

          <ul className="stops" aria-label="Trip">
            <li className="stop-pickup">
              <strong>Pickup point</strong>
              <span className="muted">Where the patient is</span>
            </li>
            <li className="stop-hospital">
              <strong>{data.hospital.name}</strong>
              <span className="muted">{data.hospital.address || "Hospital"}</span>
            </li>
          </ul>

          {amb && (status === "accepted" || status === "picked_up") && (
            <section className="driver-card" aria-label="Ambulance details">
              <div className="avatar" aria-hidden="true">{initials(amb.driver_name)}</div>
              <div className="driver-info">
                <strong>{amb.driver_name || amb.name}</strong>
                <span className="muted">{amb.name}</span>
              </div>
              <div className="plate">{amb.registration}</div>
              {amb.driver_phone && (
                <a className="call-btn" href={`tel:${amb.driver_phone}`} aria-label="Call the driver">
                  <PhoneIcon />
                </a>
              )}
            </section>
          )}

          {staleSeconds != null && staleSeconds > 60 && data.is_active && (
            <p className="note note-warn">
              The ambulance has not updated its location for {Math.round(staleSeconds / 60)} min. Call the driver if you are worried.
            </p>
          )}
          {status === "pending" && !noAmbulance && (
            <p className="note">Keep your phone on and stay where you are. If the patient gets worse, call 999.</p>
          )}
          {live.state === "error" && data.is_active && ambPos && (
            <p className="note">Live route is unavailable. The ambulance position on the map is still updating.</p>
          )}

          {data.is_active && (
            <button className="btn btn-outline btn-wide" onClick={share}>
              <ShareIcon />{copied ? "Link copied" : "Share tracking link"}
            </button>
          )}

          {cancelError && <p className="note note-warn" role="alert">{cancelError}</p>}
          {cancellable && !confirmCancel && (
            <button className="btn btn-cancel btn-wide" onClick={() => setConfirmCancel(true)}>Cancel request</button>
          )}
          {cancellable && confirmCancel && (
            <div className="confirm-box">
              <p><strong>Cancel this ambulance request?</strong></p>
              <button className="btn btn-primary btn-wide" onClick={doCancel}>Yes, cancel it</button>
              <button className="btn btn-outline btn-wide" onClick={() => setConfirmCancel(false)}>No, keep it</button>
            </div>
          )}

          {!data.is_active && (
            <button className="btn btn-primary btn-wide" onClick={() => go("/")}>Back to hospitals</button>
          )}
        </section>
      </main>
    </div>
  );
}
