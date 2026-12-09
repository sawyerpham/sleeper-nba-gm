const NATIVE = "button, a[href], input, select, textarea, summary";

/** Makes everything marked `.clickable` that isn't a real button (a div, a table row ...) work from the keyboard: Tab reaches
 *  it and Enter or Space presses it. A screen reader calls it a button, except a table row or cell (they keep their table role)
 *  and a box with other clickable things inside (its children must stay reachable). Runs once, for the whole app. */
export default function keyboardClicks() {
  const fix = () => document.querySelectorAll(".clickable:not([tabindex])").forEach((el) => {
    if (el.matches(NATIVE)) return;
    el.tabIndex = 0;
    if (!/^(TR|TD|TH)$/.test(el.tagName) && !el.querySelector(`.clickable, ${NATIVE}`)) el.setAttribute("role", "button");
  });
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; fix(); });
  }).observe(document.body, { childList: true, subtree: true });
  document.addEventListener("keydown", (e) => {
    const el = e.target;
    if ((e.key === "Enter" || e.key === " ") && el.matches?.(".clickable") && !el.matches(NATIVE)) { e.preventDefault(); el.click(); }
  });
  fix();
}
