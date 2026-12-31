const SCROLLERS = ".ap-center, .ap-scroll, .news-list, .news-teams, .ap-sheet > .panel";
const PINNED = "thead th:first-child, .news-filters";
const DEPTH = 28;

const scrolls = (el) => /auto|scroll/.test(getComputedStyle(el).overflowY);
function scrollerOf(el) {
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) if (scrolls(up)) return up;
  return document.documentElement;
}

function roomAbovePinned(scroller, top) {
  let room = DEPTH;
  for (const el of scroller.querySelectorAll(PINNED)) {
    const gap = el.getBoundingClientRect().top - top;
    if (gap > -1 && gap < room && getComputedStyle(el).position === "sticky" && scrollerOf(el) === scroller) room = Math.max(0, gap);
  }
  return room;
}

function update(e) {
  const page = e.target === document, scroller = page ? document.documentElement : e.target;
  if (!page && !scroller.matches?.(SCROLLERS)) return;
  const top = page ? 0 : scroller.getBoundingClientRect().top;
  const edge = Math.min(Math.max(0, scroller.scrollTop), roomAbovePinned(scroller, top));
  scroller.toggleAttribute("data-scrolled", edge > 0);
  scroller.style.setProperty("--edge", `${edge}px`);
  scroller.style.setProperty("--edge-strength", edge / DEPTH);
}

export function watchTopEdges() {
  const options = { capture: true, passive: true };
  document.addEventListener("scroll", update, options);
  return () => document.removeEventListener("scroll", update, options);
}
