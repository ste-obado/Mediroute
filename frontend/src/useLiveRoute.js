import { useEffect, useRef, useState } from "react";
import { fetchRoute } from "./routing";

/**
 * Road route from a MOVING point (the ambulance) to a fixed target.
 * Fetches right away, then every `refreshMs` using the latest position, so distance, time
 * and the next instruction stay current. `legKey` changes when the leg changes
 * (for example: going to the patient -> going to the hospital) and resets progress.
 */
export function useLiveRoute({ from, to, legKey, refreshMs = 12000 }) {
  const [route, setRoute] = useState(null);
  const [state, setState] = useState("idle"); // idle | loading | ok | error
  const [progress, setProgress] = useState(0);

  const fromRef = useRef(from);
  fromRef.current = from;
  const firstMinutes = useRef(null);

  const hasFrom = !!from;
  const toLat = to?.lat;
  const toLng = to?.lng;

  useEffect(() => {
    firstMinutes.current = null;
    setRoute(null);
    setProgress(0);
    setState("idle");
  }, [legKey]);

  useEffect(() => {
    if (!hasFrom || toLat == null || toLng == null) return;
    let stopped = false;
    let controller = new AbortController();

    async function load() {
      const origin = fromRef.current;
      if (!origin) return;
      controller.abort();
      controller = new AbortController();
      try {
        const r = await fetchRoute(origin, { lat: toLat, lng: toLng }, controller.signal);
        if (stopped) return;
        if (firstMinutes.current == null) firstMinutes.current = Math.max(r.durationMin, 0.1);
        setRoute(r);
        setProgress(Math.min(1, Math.max(0, 1 - r.durationMin / firstMinutes.current)));
        setState("ok");
      } catch (e) {
        if (stopped || e.name === "AbortError") return;
        setState((s) => (s === "ok" ? s : "error")); // keep showing the last good route
      }
    }
    setState((s) => (s === "ok" ? s : "loading"));
    load();
    const timer = setInterval(load, refreshMs);
    return () => {
      stopped = true;
      clearInterval(timer);
      controller.abort();
    };
  }, [hasFrom, toLat, toLng, legKey, refreshMs]);

  return { route, state, progress };
}
