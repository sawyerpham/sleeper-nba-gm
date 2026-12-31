import { useSyncExternalStore } from "react";
import { api } from "../api.js";

function last(key, fallback) {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
}

/** The signed-in account's display settings (Settings > Appearance, Time zone), kept on the server: loaded with /auth/me, saved by PUT /auth/ui. */
let prefs = { nicknames: true, theme: last("da.theme", "default"), gradient: last("da.gradient", "on") === "on", side_collapsed: false, timezone: "" };
const listeners = new Set();

function showLook() {
  const root = document.documentElement, { theme, gradient } = prefs;
  root.toggleAttribute("data-flat", !gradient);
  if (theme === "default") delete root.dataset.look; else root.dataset.look = theme;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    m.dataset.own ??= m.content;
    m.content = theme === "default" ? m.dataset.own : getComputedStyle(root).getPropertyValue("--page").trim();
  });
}
export function savedLook() {
  showLook();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showLook);
}

/** Take the settings the server sent (and tell the pages showing them). */
export function loadUiPrefs(ui) {
  prefs = { ...prefs, ...ui };
  showLook();
  try { localStorage.setItem("da.theme", prefs.theme); localStorage.setItem("da.gradient", prefs.gradient ? "on" : "off"); } catch { /* storage blocked */ }
  listeners.forEach((f) => f());
}
/** Change one setting at once on screen, then save the set on the account. */
export function setUiPref(key, value) {
  loadUiPrefs({ [key]: value });
  api.put("/auth/ui", prefs).catch(() => {});
}
export const useUiPref = (key) => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => prefs[key]);
