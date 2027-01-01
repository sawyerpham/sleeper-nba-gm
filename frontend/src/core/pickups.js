import { fmt } from "../lockin/tz.js";

export const PICKUPS_SHOWN = 10;
export const PICKUPS_NOTE = "FP/G in the 3 weeks before, and every game since";
export const PICKUP_COLS = [["cost", "Cost"], ["at", "At waiver"], ["after", "After waiver"], ["change", "Change"]];

export const pickupValue = (p, k) => ({
  name: p.name,
  owner: p.manager.name,
  cost: p.claimed ? p.bid : null,
  at: p.before?.fp,
  after: p.after?.fp,
  change: p.change,
})[k];

const costText = (p) => (!p.claimed ? "Free" : p.bid == null ? "Claim" : `$${p.bid}`);

export const pickupText = (p, k) => {
  if (k === "cost") return costText(p);
  const x = pickupValue(p, k);
  if (x == null) return "-";
  return k === "change" ? `${x > 0 ? "+" : x < 0 ? "\u2212" : ""}${Math.abs(x).toFixed(1)}` : x.toFixed(1);
};

export const pickupDetail = (p, k) => {
  const span = { at: p.before, after: p.after }[k];
  return span ? `${span.min} min, ${span.gp} ${span.gp === 1 ? "game" : "games"}` : "";
};

export const pickupWhen = (p) => [fmt(p.when, { month: "short", day: "numeric" }), p.dropped.length && `dropped ${p.dropped.join(", ")}`].filter(Boolean).join(", ");
