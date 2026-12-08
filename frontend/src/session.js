// Small wrappers around browser storage. Storage can be blocked (private mode),
// so every call is wrapped and failure is silent.
function store(area, key) {
  const storage = () => (area === "local" ? window.localStorage : window.sessionStorage);
  return {
    get() {
      try { return storage().getItem(key); } catch { return null; }
    },
    set(value) {
      try { storage().setItem(key, value); } catch { /* ignore */ }
    },
    clear() {
      try { storage().removeItem(key); } catch { /* ignore */ }
    },
  };
}

// The request id lets a reload bring the person back to their tracking screen.
export const activeRequest = store("local", "mediroute.activeRequest");
// Hospital staff sign out when the tab closes. The ambulance link token is remembered
// on the driver's phone until they end their shift.
export const dispatcherSession = store("session", "mediroute.dispatcherToken");
export const driverSession = store("local", "mediroute.driverCode");
