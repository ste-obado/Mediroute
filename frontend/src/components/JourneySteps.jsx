const STEPS = ["Location", "Hospital", "Request", "Ambulance", "Arrived"];

/** Shows where the person is, from searching to arriving. current: 1-5, or 6 when everything is done. */
export default function JourneySteps({ current }) {
  return (
    <nav aria-label="Progress">
      <ol className="journey">
        {STEPS.map((label, i) => {
          const n = i + 1;
          const state = n < current ? "done" : n === current ? "current" : "";
          return (
            <li key={label} className={state} aria-current={state === "current" ? "step" : undefined}>
              <span className="jdot" aria-hidden="true">{state === "done" ? "\u2713" : n}</span>
              <span className="jlabel">{label}</span>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
