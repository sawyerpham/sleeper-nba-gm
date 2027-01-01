import { fmt } from "../lockin/tz.js";

export const PICKUPS_SHOWN = 10;
export const PICKUPS_NOTE = "FP/G in the 3 weeks before, what the forecast said that day, and every game since";
export const PICKUP_COLS = [["cost", "Cost"], ["at", "At waiver"], ["forecast", "Forecast"], ["after", "After waiver"], ["change", "Change"]];
export const FORECAST_TIP = "FP a game to expect from here: his scoring rate and recent minutes this season, steadied by last season.";
export const LOCKED_TIP = "Games next week, and the score he would likely lock from them.";
const MATES_SHOWN = 2;

export const gainTip = (weakest) => (weakest?.length ? `Forecast against ${weakest[0].name}, your lowest (${weakest[0].forecast.toFixed(1)}).` : undefined);

export const signedText = (x) => (x == null ? "-" : `${x > 0 ? "+" : x < 0 ? "\u2212" : ""}${Math.abs(x).toFixed(1)}`);

export const pickupValue = (p, k) => ({
  name: p.name,
  owner: p.manager.name,
  cost: p.claimed ? p.bid : null,
  at: p.before?.fp,
  forecast: p.forecast,
  after: p.after?.fp,
  change: p.change,
})[k];

const costText = (p) => (!p.claimed ? "Free" : p.bid == null ? "Claim" : `$${p.bid}`);

export const pickupText = (p, k) => {
  if (k === "cost") return costText(p);
  const x = pickupValue(p, k);
  if (x == null) return "-";
  return k === "change" ? signedText(x) : x.toFixed(1);
};

export const pickupDetail = (p, k) => {
  if (k === "cost") return p.lost_bids?.length ? `next bid $${p.lost_bids[0]}` : "";
  const span = { at: p.before, after: p.after }[k];
  return span ? `${span.min} min, ${span.gp} ${span.gp === 1 ? "game" : "games"}` : "";
};

export const pickupWhen = (p) => [fmt(p.when, { month: "short", day: "numeric" }), p.dropped.length && `dropped ${p.dropped.join(", ")}`].filter(Boolean).join(", ");

const dayText = (iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const statusText = (m) => {
  if (m.state === "returned") return `${m.name} just came back`;
  if (m.season_over) return `${m.name} is out for the season`;
  return `${m.name} is out${m.back ? `, back around ${dayText(m.back)}` : ""}`;
};

export const teammateNotes = (p, shown = MATES_SHOWN) => [...(p.teammates || [])]
  .sort((a, b) => !!b.without - !!a.without)
  .slice(0, shown)
  .map((m) => `${statusText(m)}${m.without ? `: ${m.without.fp.toFixed(1)} FP/G without him, ${m.with.fp.toFixed(1)} with him` : ""}`);

export const pickupNotes = (p) => (p.teammates || [])
  .filter((m) => m.while_out)
  .slice(0, MATES_SHOWN)
  .map((m) => {
    if (!m.back) return `${m.name} was out and hasn't played since`;
    const since = m.since_back ? `, ${m.since_back.fp.toFixed(1)} since` : "";
    return `${m.name} was out until ${dayText(m.back)}: ${m.while_out.fp.toFixed(1)} FP/G until then${since}`;
  });
