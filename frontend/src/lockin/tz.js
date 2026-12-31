let zone = "America/Chicago";
/** The device's own time zone ("" when the browser won't say). */
export const deviceZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { return ""; } };
/** The zone every time is shown in: Settings > Time zone, else the device's (useTimeZone). */
export const currentZone = () => zone;
export const setZone = (z) => { if (z) zone = z; };
export const fmt = (ms, opts) => new Date(ms).toLocaleString("en-US", { timeZone: zone, ...opts }).replace(/(\d)\s(?=[AP]M\b)|([A-Z][a-z]{2})\s(?=\d)/g, "$1$2\u00a0");
export const timeOf = (iso) => (iso ? fmt(iso, { hour: "numeric", minute: "2-digit" }) : "");

/** Today as YYYY-MM-DD to compare with game dates, which are Eastern: never ahead of them (backend: today_ct). */
export const todayIso = () => [zone, "America/New_York"].map((z) => new Date().toLocaleDateString("en-CA", { timeZone: z })).sort()[0];

const dayKey = (ms) => fmt(ms, { year: "numeric", month: "numeric", day: "numeric" });
/** A tip time as the game popup says it: minutes to go, "18h 27m" (or "Tips soon"), and "Tomorrow, 5:00 PM". */
export const tipInfo = (tip) => {
  const mins = tip ? Math.floor((new Date(tip).getTime() - Date.now()) / 60000) : 0;
  const rel = !tip ? "" : dayKey(tip) === dayKey(Date.now()) ? "Today" : dayKey(tip) === dayKey(Date.now() + 864e5) ? "Tomorrow" : fmt(tip, { weekday: "short", month: "short", day: "numeric" });
  const when = tip ? `${rel}, ${timeOf(tip)}` : "";
  const countdown = mins <= 0 ? "Tips soon" : [[Math.floor(mins / 1440), "d"], [Math.floor(mins / 60) % 24, "h"], [mins % 60, "m"]].filter(([n]) => n).map(([n, u]) => `${n}${u}`).join("\u00a0");
  return { mins, countdown, when };
};
