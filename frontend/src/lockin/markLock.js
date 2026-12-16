import { isLocked } from "./swaps.js";

/** A team plan with one answer about one game applied (the player's row on either team): mark = "locked", "unlocked" or
    "unlockable" (it can't be locked). A lock on another game stays, unless this one is locked instead.
    The padlock changes on the tap; the server's numbers (win chance, calls) follow. */
export function markLock(plan, sid, date, mark) {
  if (!plan) return plan;
  const apply = (r) => {
    const lock = mark === "locked" ? date : isLocked(r) && r.lock_date !== date ? r.lock_date : null;
    const unlockable = (r.unlockable || []).filter((d) => d !== date).concat(mark === "unlockable" ? date : []);
    return { ...r, unlockable, lock_date: lock, lock_status: !lock ? "no" : mark === "locked" ? "locked" : r.lock_status };
  };
  const rows = (ps) => ps.map((r) => (r.sid === sid ? apply(r) : r));
  return { ...plan, players: rows(plan.players), ...(plan.opponent && { opponent: { ...plan.opponent, players: rows(plan.opponent.players) } }) };
}
