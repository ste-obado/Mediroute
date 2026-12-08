export default function EmergencyBar({ demoMode }) {
  return (
    <header className="top">
      <div className="topbar">
        <a className="brand" href="#/" aria-label="MediRoute home">MediRoute</a>
        <div className="topbar-actions">
          <a className="pill pill-black" href="tel:999">Call 999</a>
          <a className="pill pill-grey" href="tel:112">112</a>
        </div>
      </div>
      {demoMode && (
        <p className="demo-banner" role="note">
          Demo mode: no real ambulance will be sent. Call 999 or 112 for real help.
        </p>
      )}
    </header>
  );
}
