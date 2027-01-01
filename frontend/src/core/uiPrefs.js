import { useSyncExternalStore } from "react";
import { api } from "../api.js";
import { choices, themes } from "../colors.js";

function last(key) {
  try { return localStorage.getItem(key) || ""; } catch { return ""; }
}

const oneOf = (options, id) => (Object.hasOwn(options, id) ? id : Object.keys(options)[0]);
const known = (prefs) => ({ ...prefs, theme: oneOf(themes, prefs.theme), color: oneOf(choices, prefs.color) });

let prefs = known({ nicknames: true, theme: last("da.theme"), color: last("da.color") || last(`da.${last("da.theme")}_color`), side_collapsed: false, timezone: "" });
const listeners = new Set();

function showLook() {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.color = prefs.color;
  const page = getComputedStyle(root).getPropertyValue("--page").trim();
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => { m.content = page; });
}
export function savedLook() {
  showLook();
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", showLook);
}

export function loadUiPrefs(ui) {
  prefs = known({ ...prefs, ...ui });
  showLook();
  try {
    localStorage.setItem("da.theme", prefs.theme);
    localStorage.setItem("da.color", prefs.color);
    ["da.gradient", "da.scorebook_color", "da.courtside_color"].forEach((key) => localStorage.removeItem(key));
  } catch {}
  listeners.forEach((f) => f());
}
export function setUiPref(key, value) {
  loadUiPrefs({ [key]: value });
  api.put("/auth/ui", prefs).catch(() => {});
}
export const useUiPref = (key) => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => prefs[key]);
