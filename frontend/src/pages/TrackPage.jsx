import { useEffect, useState } from "react";
import { ApiError, cancelEmergency, errorMessage, getEmergency } from "../api";
import { activeRequest } from "../session";
import { go } from "../router";
import EmergencyBar from "../components/EmergencyBar";

const STEPS = [
  ["pending", "Request sent"],
  ["accepted", "Ambulance on the way"],
  ["picked_up", "Patient picked up, heading to hospital"],
  ["completed", "Arrived at hospital"],
];
const WAIT_LIMIT_SECONDS = 60;

export default function TrackPage({ id }) {
  const [data, setData] = useState(null);
  const [problem, setProblem] = useState(""); // "" | "notfound" | "network"
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelError, setCancelError] = useState("");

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

  if (problem === "notfound") {
    return (
      <div className="app">
        <EmergencyBar demoMode />
        <main className="page">
          <h1>Request not found</h1>
          <p className="note note-warn">We could not find this request. If you need help now, call 999 or 112.</p>
          <button className="btn btn-dark" onClick={() => go("/")}>Back to hospitals</button>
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

  const { status } = data;
  const noAmbulance = status === "declined" || (status === "pending" && data.seconds_waiting >= WAIT_LIMIT_SECONDS);
  const currentStep = STEPS.findIndex(([key]) => key === status);
  const cancellable = status === "pending" || status === "accepted";

  return (
    <div className="app">
      <EmergencyBar demoMode={data.is_demo} />
      <main className="page">
        <h1>{data.status_label}</h1>
        <p className="muted">Going to {data.hospital.name}</p>

        {problem === "network" && (
          <p className="note note-warn" role="status">Connection lost. Trying again...</p>
        )}

        {noAmbulance && (
          <div className="alarm" role="alert">
            <p>
              {status === "declined"
                ? "No ambulance is available right now."
                : "No ambulance has accepted yet."}{" "}
              Do not wait. Call for help now.
            </p>
            <a className="btn btn-light btn-wide btn-big" href="tel:999">Call 999</a>
            <a className="btn btn-light btn-wide" href="tel:112">Call 112</a>
          </div>
        )}

        {status !== "cancelled" && status !== "declined" && (
          <ol className="timeline" aria-label="Progress">
            {STEPS.map(([key, label], i) => (
              <li key={key} className={i < currentStep || status === "completed" ? "done" : i === currentStep ? "current" : ""}>
                {label}
              </li>
            ))}
          </ol>
        )}

        {data.ambulance && status !== "completed" && (
          <section className="panel-card" aria-label="Ambulance details">
            <h2>{data.ambulance.name}</h2>
            <p>Number plate: <strong>{data.ambulance.registration}</strong></p>
            {data.ambulance.driver_name && <p>Driver: <strong>{data.ambulance.driver_name}</strong></p>}
            {data.ambulance.driver_phone && (
              <a className="btn btn-dark btn-wide" href={`tel:${data.ambulance.driver_phone}`}>
                Call driver
              </a>
            )}
          </section>
        )}

        {status === "pending" && !noAmbulance && (
          <p className="note">
            We have sent your request. Keep your phone on and stay where you are. If the patient gets worse, call 999.
          </p>
        )}

        {status === "completed" && (
          <p className="note">The patient has arrived at {data.hospital.name}. Stay safe.</p>
        )}

        {cancelError && <p className="note note-warn" role="alert">{cancelError}</p>}
        {cancellable && !confirmCancel && (
          <button className="btn btn-outline btn-wide" onClick={() => setConfirmCancel(true)}>Cancel request</button>
        )}
        {cancellable && confirmCancel && (
          <div className="panel-card">
            <p>Cancel this ambulance request?</p>
            <button className="btn btn-primary btn-wide" onClick={doCancel}>Yes, cancel it</button>
            <button className="btn btn-outline btn-wide" onClick={() => setConfirmCancel(false)}>No, keep it</button>
          </div>
        )}

        {!data.is_active && (
          <button className="btn btn-dark btn-wide" onClick={() => go("/")}>Back to hospitals</button>
        )}
      </main>
    </div>
  );
}
