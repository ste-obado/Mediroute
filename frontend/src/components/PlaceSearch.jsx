import { useState } from "react";
import { searchPlaces } from "../geocode";
import { LocateIcon } from "./Icons";

const GEO_MESSAGES = {
  denied: "Location is blocked. Search for a place, or allow location in your browser settings.",
  unavailable: "Could not get your location. Search for a place instead.",
  unsupported: "This browser cannot share your location. Search for a place instead.",
};

export default function PlaceSearch({ geoState, originLabel, onLocate, onPick }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit(e) {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setBusy(true);
    setMessage("");
    setResults([]);
    try {
      const found = await searchPlaces(q);
      setResults(found);
      if (found.length === 0) setMessage("No place found. Try a nearby estate, town or landmark.");
    } catch {
      setMessage("Place search is not working right now. Use the location arrow instead.");
    } finally {
      setBusy(false);
    }
  }

  function pick(place) {
    setResults([]);
    setQuery("");
    onPick(place);
  }

  return (
    <section className="search" aria-label="Where is the patient?">
      <h1 className="title">Find emergency help</h1>

      <form className="field-box" onSubmit={submit}>
        <span className="dot" aria-hidden="true" />
        <label className="sr-only" htmlFor="place">Search a town, estate or landmark</label>
        <input
          id="place"
          type="search"
          placeholder={geoState === "asking" ? "Finding your location..." : "Enter pickup location"}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        <button type="button" className="icon-btn" onClick={onLocate} aria-label="Use my current location" disabled={geoState === "asking"}>
          <LocateIcon />
        </button>
      </form>

      {query.trim() && (
        <button className="btn btn-primary btn-wide" onClick={submit} disabled={busy}>
          {busy ? "Searching..." : "Search"}
        </button>
      )}

      {GEO_MESSAGES[geoState] && <p className="note note-warn">{GEO_MESSAGES[geoState]}</p>}
      {message && <p className="note note-warn">{message}</p>}

      {results.length > 0 && (
        <ul className="place-results">
          {results.map((p) => (
            <li key={`${p.lat},${p.lng}`}>
              <button onClick={() => pick(p)}>{p.label}</button>
            </li>
          ))}
        </ul>
      )}

      {originLabel && (
        <p className="origin-label">
          Hospitals near <strong>{originLabel}</strong>. Drag the black dot on the map to move it.
        </p>
      )}
    </section>
  );
}
