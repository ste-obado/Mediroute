// After the person finishes a step, bring the next part of the screen into view.

const isDesktop = () => window.matchMedia("(min-width: 900px)").matches;

/** Scroll to the top of the side panel (the form, the confirm screen...). */
export function focusPanelTop() {
  const panel = document.querySelector(".panel");
  if (!panel) return;
  if (isDesktop()) panel.scrollTo({ top: 0, behavior: "smooth" });
  else panel.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** On phones, scroll an element (for example the hospital list) into view. */
export function scrollIntoViewOnPhone(el) {
  if (!el || isDesktop()) return;
  el.scrollIntoView({ behavior: "smooth", block: "start" });
}
