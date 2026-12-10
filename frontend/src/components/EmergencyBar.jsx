import { PhoneIcon } from "./Icons";

export default function EmergencyBar({ demoMode }) {
  return (
    <header className="top">
      <div className="topbar">
        <a className="brand" href="#/" aria-label="MediRoute home">MediRoute</a>
        <div className="sos" role="group" aria-label="Emergency numbers">
          <a className="sos-main" href="tel:999" aria-label="Call 999">
            <PhoneIcon />
            <span>Call 999</span>
          </a>
          <a className="sos-sub" href="tel:112" aria-label="Call 112">112</a>
        </div>
      </div>
      {demoMode && (
        <p className="demo-banner" role="note">
          Call 999 or 112 for help.
        </p>
      )}
    </header>
  );
}
