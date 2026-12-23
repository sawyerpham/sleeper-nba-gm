import { useSyncExternalStore } from "react";
import { api } from "../api.js";

/** The signed-in account's display settings (Settings > Appearance, Time zone), kept on the server: loaded with /auth/me, saved by PUT /auth/ui. */
let prefs = { swap_arrows: true, nicknames: true, timeline: true, table_view: false, x_theme: false, timezone: "" };
const listeners = new Set();

/** Put the X theme (x.css) on or off the page, and its black on the phone browser's own bar. */
function showLook(x) {
  const root = document.documentElement;
  if (x) root.dataset.look = "x"; else delete root.dataset.look;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.dataset.own ??= m.content;
    m.content = x ? getComputedStyle(root).getPropertyValue("--page").trim() : m.dataset.own;
  });
}
/** At startup, before the account's settings arrive: the look this browser had last, so the page doesn't change under you. */
export function savedLook() {
  try { showLook(localStorage.getItem("da.theme") === "x"); } catch { /* storage blocked */ }
}

/** Take the settings the server sent (and tell the pages showing them). */
export function loadUiPrefs(ui) {
  prefs = { ...prefs, ...ui };
  showLook(prefs.x_theme);
  try { localStorage.setItem("da.theme", prefs.x_theme ? "x" : "default"); } catch { /* storage blocked */ }
  listeners.forEach((f) => f());
}
/** Change one setting at once on screen, then save the set on the account. */
export function setUiPref(key, value) {
  loadUiPrefs({ [key]: value });
  api.put("/auth/ui", prefs).catch(() => {});
}
export const useUiPref = (key) => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => prefs[key]);
