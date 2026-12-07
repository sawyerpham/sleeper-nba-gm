/** A team plan with one player's lock answer applied (his row on either team): date = the locked game, "" = not locked.
    The padlock changes on the tap; the server's numbers (win chance, calls) follow. */
export function markLock(plan, sid, date) {
  if (!plan) return plan;
  const rows = (ps) => ps.map((r) => (r.sid === sid ? { ...r, lock_status: date ? "locked" : "no", lock_date: date || null } : r));
  return { ...plan, players: rows(plan.players), ...(plan.opponent && { opponent: { ...plan.opponent, players: rows(plan.opponent.players) } }) };
}
