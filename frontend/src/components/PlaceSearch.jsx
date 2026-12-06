import { useState } from "react";
import { searchPlaces } from "../geocode";

const GEO_MESSAGES = {
  asking: "Finding your location...",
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
      setMessage("Place search is not working right now. Use the location button instead.");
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
      <button className="btn btn-primary btn-wide" onClick={onLocate} disabled={geoState === "asking"}>
        {geoState === "asking" ? "Finding your location..." : "Use my current location"}
      </button>

      <form className="search-form" onSubmit={submit}>
        <label className="sr-only" htmlFor="place">Search a town, estate or landmark</label>
        <input
          id="place"
          type="search"
          placeholder="Or search a town, estate or landmark"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        <button className="btn btn-dark" type="submit" disabled={busy}>
          {busy ? "Searching..." : "Search"}
        </button>
      </form>

      {GEO_MESSAGES[geoState] && geoState !== "asking" && <p className="note note-warn">{GEO_MESSAGES[geoState]}</p>}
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
          Showing hospitals near: <strong>{originLabel}</strong>. Drag the blue pin to move it.
        </p>
      )}
    </section>
  );
}
