import { useSyncExternalStore } from "react";
import { api } from "../api.js";
import { themes } from "../colors.js";

function last(key) {
  try { return localStorage.getItem(key) || ""; } catch { return ""; }
}

const FIRST = Object.keys(themes)[0];
export const colorKey = (theme) => `${theme}_color`;
const firstColor = (theme) => Object.keys(themes[theme].choices)[0];

function known(prefs) {
  const out = { ...prefs, theme: Object.hasOwn(themes, prefs.theme) ? prefs.theme : FIRST };
  for (const id of Object.keys(themes)) if (!Object.hasOwn(themes[id].choices, out[colorKey(id)])) out[colorKey(id)] = firstColor(id);
  return out;
}

let prefs = known({ nicknames: true, theme: last("da.theme"), ...Object.fromEntries(Object.keys(themes).map((id) => [colorKey(id), last(`da.${colorKey(id)}`)])), side_collapsed: false, timezone: "" });
const listeners = new Set();

function showLook() {
  const root = document.documentElement;
  root.dataset.theme = prefs.theme;
  root.dataset.color = prefs[colorKey(prefs.theme)];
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
    Object.keys(themes).forEach((id) => localStorage.setItem(`da.${colorKey(id)}`, prefs[colorKey(id)]));
    localStorage.removeItem("da.gradient");
  } catch {}
  listeners.forEach((f) => f());
}
export function setUiPref(key, value) {
  loadUiPrefs({ [key]: value });
  api.put("/auth/ui", prefs).catch(() => {});
}
export const useUiPref = (key) => useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => prefs[key]);
