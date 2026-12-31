import { still } from "./motion.jsx";

export const GLIDE_END = "glide-end";
const REGROUPING = ".ap-matchups, .league-matchups";
const JUMP = 24;
const SLIDE = { duration: 420, easing: "cubic-bezier(0.4, 0, 0.1, 1)" };
let watcher = null;

export const gliding = () => !!document.querySelector(".ap[data-moving]");

const slide = (el, x, y) => (x || y) && el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], SLIDE);

function below(grid) {
  const list = [];
  for (let el = grid; el && !el.matches(".ap-page"); el = el.parentElement) {
    for (let next = el.nextElementSibling; next; next = next.nextElementSibling) list.push(next);
  }
  return list;
}

function watchRegrouping() {
  const seen = new Map();
  const read = (grid) => ({ height: grid.offsetHeight, columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length, spots: [...grid.children].map((c) => [c.offsetLeft, c.offsetTop]) });
  watcher = new ResizeObserver((entries) => entries.forEach(({ target: grid }) => {
    const was = seen.get(grid), now = read(grid);
    seen.set(grid, now);
    if (!was || was.columns === now.columns) return;
    [...grid.children].forEach((c, i) => was.spots[i] && slide(c, was.spots[i][0] - now.spots[i][0], was.spots[i][1] - now.spots[i][1]));
    if (Math.abs(was.height - now.height) > JUMP) below(grid).forEach((el) => slide(el, 0, was.height - now.height));
  }));
  document.querySelectorAll(REGROUPING).forEach((grid) => { seen.set(grid, read(grid)); watcher.observe(grid); });
}

export function startGlide(el) {
  if (still()) return;
  el.dataset.moving = "";
  watcher?.disconnect();
  watchRegrouping();
}

export function endGlide(el) {
  delete el.dataset.moving;
  watcher?.disconnect();
  watcher = null;
  window.dispatchEvent(new Event(GLIDE_END));
}
