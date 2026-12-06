export default function EmergencyBar({ demoMode }) {
  return (
    <header className="top">
      <div className="emergency-bar">
        <p className="emergency-text">Life in danger? Call now.</p>
        <div className="emergency-actions">
          <a className="btn btn-light" href="tel:999">Call 999</a>
          <a className="btn btn-light" href="tel:112">Call 112</a>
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
