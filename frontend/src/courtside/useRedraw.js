import { useLayoutEffect, useRef } from "react";
import { still } from "../core/motion.jsx";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const ERASE_MS = 110, DRAW_MS = 180, ENTER_MS = 200;
const WHOLE = "inset(0 0 0 0)", UNDRAWN = "inset(0 100% 0 0)", ERASED = "inset(0 0 0 100%)";

export function enter(element) {
  if (!element || still()) return;
  element.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: ENTER_MS, easing: EASE });
}

function erase(mark, tab) {
  const old = mark.cloneNode();
  old.dataset.old = "";
  tab.append(old);
  old.animate([{ clipPath: WHOLE }, { clipPath: ERASED }], { duration: ERASE_MS, easing: "ease-in", fill: "forwards" }).onfinish = () => old.remove();
}

export default function useRedraw(value, onMove) {
  const row = useRef(null), last = useRef({ value });
  useLayoutEffect(() => {
    const mark = row.current?.querySelector("[data-mark]:not([data-old])"), from = last.current;
    last.current = { value, mark, tab: mark?.parentElement };
    if (from.value === value) return;
    onMove?.(row.current);
    if (still()) return;
    const erasing = from.mark && from.tab.isConnected;
    if (erasing) erase(from.mark, from.tab);
    mark?.animate([{ clipPath: UNDRAWN }, { clipPath: WHOLE }], { duration: DRAW_MS, delay: erasing ? ERASE_MS : 0, easing: EASE, fill: "backwards" });
  }, [value]);
  return row;
}
