import React, { useEffect, useRef, useState } from "react";
import { changedDigits } from "./digits.js";

// The app's shared motion (timings in styles.css, "Motion"). With prefers-reduced-motion every piece is an instant change.
// Num and Swap wrap text in <data>, not <span>: the panels style their spans as labels, and nothing styles <data>.

export const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A live value (text or number): when it changes, only its changed digits pop, one after another. Plain text again once they
 *  have. Give it a `key` when it can switch to another player or team, so that doesn't look like a live change. */
export function Num({ children }) {
  const text = [children].flat().join("");
  const [s, setS] = useState({ text, n: 0, hot: [] });
  if (s.text !== text) setS({ text, n: s.n + 1, hot: still() ? [] : changedDigits(s.text, text) });
  if (!s.hot.length) return <data>{text}</data>;
  const cool = () => setS((o) => (o.n === s.n ? { ...o, hot: [] } : o));
  return (
    <data>{[...text].map((c, i) => {
      const at = s.hot.indexOf(i);
      return at < 0 ? c : <data key={`${s.n}-${i}`} className="num-pop" style={{ "--i": at }} onAnimationEnd={at === s.hot.length - 1 ? cool : undefined}>{c}</data>;
    })}</data>
  );
}

const SWAP_OUT_MS = 100;

/** Text that switches between states: the old text blurs out, then the new one blurs in. `id` names the state (the text itself
 *  if left out); while it stays the same the children update in place. `as`: the element to draw. */
export function Swap({ id, as: Tag = "data", className = "", children, ...rest }) {
  const now = id ?? [children].flat().join("");
  const [shown, setShown] = useState({ id: now, moved: false });
  const last = useRef(children);
  const out = shown.id !== now && !still();
  useEffect(() => { if (shown.id === now) last.current = children; });
  useEffect(() => {
    if (shown.id === now) return undefined;
    const t = setTimeout(() => setShown({ id: now, moved: true }), still() ? 0 : SWAP_OUT_MS);
    return () => clearTimeout(t);
  }, [now, shown.id]);
  return <Tag className={`${className} ${out ? "swap-out" : shown.moved ? "swap-in" : ""}`.trim() || undefined} {...rest}>
    <React.Fragment key={String(shown.id)}>{out ? last.current : children}</React.Fragment></Tag>;   // keyed: a Num inside doesn't pop from the old state's number
}

const SHAKE_MS = 300, RED_MS = 1500;

/** Shakes a field or button that failed and turns its border red: a field until it is edited, anything else for a moment.
 *  Attributes, not classes, so a React re-render doesn't wipe them. */
export function shake(el) {
  if (!el) return;
  if (el.matches("input, select, textarea")) {
    el.setAttribute("aria-invalid", "true");
    el.addEventListener("input", () => el.removeAttribute("aria-invalid"), { once: true });
  } else {
    el.dataset.failed = "";
    setTimeout(() => delete el.dataset.failed, RED_MS);
  }
  if (!still()) el.animate([0, -6, 6, -6, 6, -6, 6, 0].map((x) => ({ transform: `translateX(${x}px)` })), { duration: SHAKE_MS, easing: "ease-in-out" });
}

/** An error message (nothing while empty). A new one shakes `field` (a ref to the input or button that failed), or itself. */
export function Err({ children, field, as: Tag = "div", className = "error", ...rest }) {
  const box = useRef(null);
  useEffect(() => { if (children) shake(field?.current || box.current); }, [children]);
  return children ? <Tag ref={box} role="alert" className={className} {...rest}>{children}</Tag> : null;
}

const DISSOLVE_MS = 180;

/** Clears a text box through `done`: its text blurs, fades and shrinks first. The moving text is a copy laid over the box, so
 *  the box itself stays put. Anything typed meanwhile is kept. */
export function dissolve(input, done) {
  if (!input?.value || still()) return done();
  const text = input.value, cs = getComputedStyle(input), box = input.getBoundingClientRect(), ghost = document.createElement("span");
  const pad = (side) => parseFloat(cs[`padding${side}`]) + parseFloat(cs[`border${side}Width`]);
  ghost.textContent = text;
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, { font: cs.font, letterSpacing: cs.letterSpacing, color: cs.color, position: "fixed", left: `${box.left + pad("Left")}px`, top: `${box.top}px`,
    width: `${box.width - pad("Left") - pad("Right")}px`, lineHeight: `${box.height}px`, overflow: "hidden", whiteSpace: "pre", pointerEvents: "none", zIndex: 1000, transformOrigin: "left center" });
  document.body.append(ghost);
  input.style.color = "transparent";
  ghost.animate([{ opacity: 1, filter: "blur(0)", transform: "none" }, { opacity: 0, filter: "blur(6px)", transform: "scale(0.94)" }], { duration: DISSOLVE_MS, easing: "ease-out" })
    .onfinish = () => { ghost.remove(); input.style.color = ""; if (input.value === text) done(); };
  return undefined;
}
