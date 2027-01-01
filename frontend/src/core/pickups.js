export const PICKUPS_SHOWN = 10;
export const PICKUPS_NOTE = "FP/G and minutes in the 3 weeks before each pickup, then since";
export const PICKUP_COLS = [
  ["cost", "Cost"],
  ["fpBefore", "FP/G before", "FP before"],
  ["fpAfter", "FP/G since", "FP since"],
  ["change", "Change", "Change"],
  ["minBefore", "MIN before"],
  ["minAfter", "MIN since"],
  ["games", "Games since", "Games"],
];

export const pickupValue = (p, k) => ({
  name: p.name,
  owner: p.manager.name,
  cost: p.claimed ? p.bid : null,
  fpBefore: p.before?.fp,
  fpAfter: p.after?.fp,
  change: p.change,
  minBefore: p.before?.min,
  minAfter: p.after?.min,
  games: p.after?.gp ?? 0,
})[k];

const costText = (p) => (!p.claimed ? "Free agent" : p.bid == null ? "Claim" : `$${p.bid}`);

export const pickupText = (p, k) => {
  if (k === "cost") return costText(p);
  const x = pickupValue(p, k);
  if (x == null) return "-";
  if (k === "change") return `${x > 0 ? "+" : x < 0 ? "\u2212" : ""}${Math.abs(x).toFixed(1)}`;
  return k.startsWith("fp") ? x.toFixed(1) : String(x);
};

export const droppedText = (p) => (p.dropped.length ? `dropped ${p.dropped.join(", ")}` : "");
