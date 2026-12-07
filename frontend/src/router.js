import { useEffect, useState } from "react";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Hash routes work on any static host with no server setup. */
export function parseHash(hash) {
  const [first, second] = hash.replace(/^#\/?/, "").split("/");
  if (first === "track" && UUID.test(second || "")) return { name: "track", id: second };
  if (first === "dispatch") return { name: "dispatch" };
  if (first === "driver") return { name: "driver" };
  return { name: "home" };
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return route;
}

export function go(path) {
  window.location.hash = path;
  window.scrollTo({ top: 0 });
}
