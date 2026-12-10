import { useEffect, useState } from "react";
import { createEmergency, errorMessage } from "../api";
import { activeRequest } from "../session";
import { go } from "../router";
import { focusPanelTop } from "../scroll";

const TYPES = [
  ["accident", "Accident or injury"],
  ["cardiac", "Chest pain or heart problem"],
  ["breathing", "Difficulty breathing"],
  ["bleeding", "Heavy bleeding"],
  ["other", "Other emergency"],
];
const CONSCIOUS = [
  ["yes", "Awake"],
  ["no", "Not responding"],
  ["unsure", "Not sure"],
];
const PHONE = /^\+?\d{9,15}$/;

function Choice({ options, value, onChange, label }) {
  return (
    <fieldset className="field">
      <legend>{label}</legend>
      <div className="choices">
        {options.map(([key, text]) => (
          <button
            type="button"
            key={key}
            className={`choice${value === key ? " is-on" : ""}`}
            aria-pressed={value === key}
            onClick={() => onChange(key)}
          >
            {text}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export default function EmergencyForm({ hospital, origin, onBack }) {
  const [step, setStep] = useState("form"); // form | confirm
  const [type, setType] = useState("accident");
  const [casualties, setCasualties] = useState(1);
  const [conscious, setConscious] = useState("unsure");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  // Bring the form, then the confirm screen, into view as the person moves through the steps.
  useEffect(() => {
    focusPanelTop();
  }, [step]);

  const cleanPhone = phone.replace(/[\s\-()]/g, "");

  function review(e) {
    e.preventDefault();
    if (!PHONE.test(cleanPhone)) {
      setError("Enter a phone number the ambulance can call, for example 0712345678.");
      return;
    }
    setError("");
    setStep("confirm");
  }

  async function send() {
    setSending(true);
    setError("");
    try {
      const created = await createEmergency({
        hospital: hospital.id,
        pickup_latitude: origin.lat,
        pickup_longitude: origin.lng,
        contact_phone: cleanPhone,
        emergency_type: type,
        casualties,
        conscious,
        description: notes.trim(),
      });
      activeRequest.set(created.public_id);
      go(`/track/${created.public_id}`);
    } catch (err) {
      setError(errorMessage(err) + " If this is urgent, call 999 or 112 now.");
      setSending(false);
    }
  }

  const typeLabel = TYPES.find(([k]) => k === type)[1];
  const consciousLabel = CONSCIOUS.find(([k]) => k === conscious)[1];

  if (step === "confirm") {
    return (
      <article className="profile">
        <h2>Confirm emergency</h2>
        <dl className="facts">
          <dt>Pickup point</dt>
          <dd>{origin.label}</dd>
          <dt>Going to</dt>
          <dd>{hospital.name}</dd>
          <dt>Problem</dt>
          <dd>{typeLabel}</dd>
          <dt>People hurt</dt>
          <dd>{casualties}</dd>
          <dt>Patient</dt>
          <dd>{consciousLabel}</dd>
          <dt>Your phone</dt>
          <dd>{cleanPhone}</dd>
          {notes.trim() && (<><dt>Notes</dt><dd>{notes.trim()}</dd></>)}
        </dl>
        {error && <p className="note note-warn" role="alert">{error}</p>}
        <button className="btn btn-primary btn-wide btn-big" onClick={send} disabled={sending}>
          {sending ? "Sending..." : "Confirm emergency"}
        </button>
        <button className="btn btn-outline btn-wide" onClick={() => setStep("form")} disabled={sending}>
          Change details
        </button>
      </article>
    );
  }

  return (
    <form className="profile" onSubmit={review}>
      <button type="button" className="back" onClick={onBack}>Back to {hospital.name}</button>
      <h2>Request an ambulance</h2>
      <p className="note">
        Pickup point: <strong>{origin.label}</strong>. If this is wrong, go back and drag the blue pin on the map.
      </p>

      <Choice label="What happened?" options={TYPES} value={type} onChange={setType} />

      <fieldset className="field">
        <legend>How many people are hurt?</legend>
        <div className="stepper">
          <button type="button" className="btn btn-outline" onClick={() => setCasualties((n) => Math.max(1, n - 1))} aria-label="Fewer people">-</button>
          <output aria-live="polite">{casualties}</output>
          <button type="button" className="btn btn-outline" onClick={() => setCasualties((n) => Math.min(50, n + 1))} aria-label="More people">+</button>
        </div>
      </fieldset>

      <Choice label="Is the patient awake?" options={CONSCIOUS} value={conscious} onChange={setConscious} />

      <div className="field">
        <label htmlFor="phone"><strong>Your phone number</strong> (the ambulance will call you)</label>
        <input id="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="0712345678"
          value={phone} onChange={(e) => setPhone(e.target.value)} required />
      </div>

      <div className="field">
        <label htmlFor="notes">Anything else? (optional)</label>
        <textarea id="notes" rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)}
          placeholder="For example: near the petrol station, blue gate" />
      </div>

      {error && <p className="note note-warn" role="alert">{error}</p>}
      <button className="btn btn-primary btn-wide btn-big" type="submit">Review request</button>
    </form>
  );
}
