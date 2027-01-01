import { useEffect, useState } from "react";
import { api } from "../api.js";
import { currentZone, deviceZone, fmt, setZone } from "../lockin/tz.js";
import { setUiPref, useUiPref } from "./uiPrefs.js";

const COMMON = [
  ["America/New_York", "Eastern (ET)"], ["America/Chicago", "Central (CT)"], ["America/Denver", "Mountain (MT)"],
  ["America/Phoenix", "Arizona (MST)"], ["America/Los_Angeles", "Pacific (PT)"], ["America/Anchorage", "Alaska (AKT)"],
  ["Pacific/Honolulu", "Hawaii (HT)"], ["America/Toronto", "Toronto (ET)"], ["America/Vancouver", "Vancouver (PT)"],
  ["Europe/London", "London (UK)"], ["Europe/Berlin", "Central Europe (CET)"], ["Asia/Manila", "Manila (PHT)"],
  ["Asia/Tokyo", "Tokyo (JST)"], ["Australia/Sydney", "Sydney (AET)"],
];
const common = new Set(COMMON.map(([z]) => z));
const words = (z) => z.replace(/_/g, " ");

/** Show every time in the picked zone, or the device's (checked again whenever the page comes back on screen), and put the
 *  account's leagues on it too, for what the server times: alerts, the widget, waivers. Returns a key that changes when
 *  the season pages must load again. */
export function useTimeZone(demo) {
  const picked = useUiPref("timezone");
  const [device, setDevice] = useState(deviceZone);
  const [moved, setMoved] = useState(0);
  useEffect(() => {
    const look = () => { if (document.visibilityState === "visible") setDevice(deviceZone()); };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, []);
  const zone = picked || device;
  setZone(zone);   // while rendering, so the pages below format with it at once
  useEffect(() => {
    if (demo || !zone) return;
    api.post("/leagues/timezone", { timezone: zone }).then((r) => { if (r.changed.length) setMoved((n) => n + 1); }).catch(() => {});
  }, [zone, demo]);
  return `${zone} ${moved}`;
}

/** Settings > Time zone: automatic, or one picked from the list. Saves at once. */
export default function TimeZonePicker() {
  const picked = useUiPref("timezone"), device = deviceZone();
  const all = (Intl.supportedValuesOf?.("timeZone") || []).filter((z) => !common.has(z));
  if (picked && !common.has(picked) && !all.includes(picked)) all.unshift(picked);
  return (
    <>
      <label className="inline" data-setting="timezone-pick">Time zone <select value={picked} onChange={(e) => setUiPref("timezone", e.target.value)} data-testid="timezone">
        <option value="">Automatic{device && ` (${words(device)})`}</option>
        <optgroup label="Common">{COMMON.map(([z, label]) => <option key={z} value={z}>{label}</option>)}</optgroup>
        {all.length > 0 && <optgroup label="All">{all.map((z) => <option key={z} value={z}>{words(z)}</option>)}</optgroup>}
      </select></label>
      <p className="small muted" data-testid="timezone-now">It's {fmt(Date.now(), { weekday: "short", hour: "numeric", minute: "2-digit", timeZoneName: "short" })} in {words(picked || device || currentZone())}. Automatic follows this device.</p>
    </>
  );
}
