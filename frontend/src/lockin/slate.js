const dayBefore = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) - 864e5).toISOString().slice(0, 10);

/** The date the NBA Games panel shows: the first day from yesterday on with a game not yet over, so a night stays up until
 *  its last game ends (not at midnight); else the first day from today with games. `gamesOf(date)` lists that day's games. */
export function slateDate(dates, today, gamesOf) {
  const from = dayBefore(today);
  return dates.find((d) => d >= from && gamesOf(d).some((g) => g.state !== "post"))
    ?? dates.find((d) => d >= today && gamesOf(d).length) ?? null;
}
