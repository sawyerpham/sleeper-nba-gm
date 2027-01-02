import { useLayoutEffect, useRef } from "react";
import { still } from "../core/motion.jsx";

const EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
const SLIDE_MS = 240, ENTER_MS = 200;

export function enter(element) {
  if (!element || still()) return;
  element.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: ENTER_MS, easing: EASE });
}

export default function useSlide(value, onMove) {
  const row = useRef(null), last = useRef({ value, tab: null });
  useLayoutEffect(() => {
    const mark = row.current?.querySelector("[data-mark]"), tab = mark?.parentElement ?? null, from = last.current;
    last.current = { value, tab };
    if (from.value === value) return;
    onMove?.(row.current);
    if (!mark || still()) return;
    const now = tab.getBoundingClientRect(), before = from.tab?.isConnected ? from.tab.getBoundingClientRect() : null;
    const start = before ? `translateX(${before.left - now.left}px) scaleX(${before.width / now.width})` : "scaleX(0)";
    mark.animate([{ transform: start }, { transform: "none" }], { duration: SLIDE_MS, easing: EASE });
  }, [value]);
  return row;
}
