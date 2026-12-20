import { createRoot } from "react-dom/client";
import App from "./ui-apple/App.jsx";
import AuthGate from "./core/Auth.jsx";
import "virtual:colors.css";   // colors.js as CSS (vite.config.js)
import "./ui-apple/apple.css";
import "./x.css";
import { startEarly } from "./api.js";
import { SEASON_VIEWS, startingTab } from "./core/Shell.jsx";
import keyboardClicks from "./core/keyboardClicks.js";
import { shake } from "./core/motion.jsx";
import { savedLook } from "./core/uiPrefs.js";

// Today's lineup is asked for while the sign-in check is still on its way, when this page opens on a season tab (a refusal just
// means the check fails too, and the sign-in form shows).
const league = localStorage.getItem("da.league");
if (league && SEASON_VIEWS[startingTab()]) ["week", "plan"].forEach((p) => startEarly(`/leagues/${league}/season/${p}`));

document.addEventListener("focusin", (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === "number") e.target.select();
});

// Scrollbars show only while scrolling: mark the element that scrolls, unmark it 700 ms after it stops (styles.css
// [data-scrolling]). A data attribute, not a class, so React re-renders don't wipe it mid-scroll.
const stopTimers = new WeakMap();
document.addEventListener("scroll", (e) => {
  const el = e.target === document ? document.scrollingElement : e.target;
  if (!(el instanceof Element)) return;
  el.dataset.scrolling = "";
  clearTimeout(stopTimers.get(el));
  stopTimers.set(el, setTimeout(() => delete el.dataset.scrolling, 700));
}, { capture: true, passive: true });

// A field the browser itself refuses (a malformed email, a number out of range).
document.addEventListener("invalid", (e) => shake(e.target), true);

keyboardClicks();
document.documentElement.dataset.theme = "apple";   // before the sign-in gate, so the login page has the app's theme too
savedLook();

createRoot(document.getElementById("root")).render(<AuthGate>{(user) => <App user={user} />}</AuthGate>);
