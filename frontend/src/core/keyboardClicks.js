const NATIVE = "button, a[href], input, select, textarea, summary";
const PRESS = ".clickable, .sortable, [data-press]";

export default function keyboardClicks() {
  const fix = () => document.querySelectorAll(PRESS).forEach((el) => {
    if (el.matches(NATIVE)) return;
    if (!el.hasAttribute("tabindex")) el.tabIndex = 0;
    if (/^(TR|TD|TH)$/.test(el.tagName)) return;
    const holdsControls = el.querySelector(`${PRESS}, ${NATIVE}, [tabindex]`);
    if (!el.hasAttribute("role") && !holdsControls) el.setAttribute("role", "button");
    else if (el.getAttribute("role") === "button" && holdsControls) el.removeAttribute("role");
  });
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fix(); });
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if ((e.key === "Enter" || e.key === " ") && el.matches?.(PRESS) && !el.matches(NATIVE)) { e.preventDefault(); el.click(); }
  });
  fix();
}
