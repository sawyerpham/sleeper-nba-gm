from __future__ import annotations

import sys
from collections import defaultdict
from datetime import date, datetime, timedelta

from .backtest_week import load
from .outlook import MIN_GAMES, average, before, forecast, game_logs, games_by_team, teammates_then
from .service import DAY_TTL, ET, PICKUP_BEFORE_DAYS, PICKUP_KINDS, RISE_MIN, SLEEPER, scorer, week_dates

HORIZON_DAYS = 14
FIRST_WEEK = 4
TUNED_WEEKS = 3
TOP = 10
AFTER_GAMES = 3


def shift(day: str, days: int) -> str:
    return (date.fromisoformat(day) + timedelta(days=days)).isoformat()


def mean(xs: list[float]) -> float:
    return sum(xs) / len(xs) if xs else float("nan")


def methods(games: list, day: str, last_season: float | None) -> dict[str, float | None]:
    since = lambda days: [g.fp for g in games if g.day >= shift(day, -days)]
    return {"last 7 days": mean(since(7)) if since(7) else None, "last 21 days": mean(since(21)) if since(21) else None,
            "season average": mean([g.fp for g in games]) if games else None, "forecast": forecast(games, last_season)}


def free_agent_rows(d: dict, logs: dict, last_season: dict[str, float]) -> list[dict]:
    dates, out = week_dates(d["schedule"]), []
    for week in d["weeks"]:
        if week < FIRST_WEEK or week + 1 not in d["weeks"]:
            continue
        day = dates[week][0]
        rostered = {sid for m in d["matchups"][week] or [] for sid in m.get("players") or []}
        for sid, games in logs.items():
            past, later = before(games, day), [g.fp for g in games if day <= g.day < shift(day, HORIZON_DAYS)]
            if sid in rostered or len(past) < MIN_GAMES or past[-1].day < shift(day, -7) or len(later) < 2:
                continue
            new, old = [g for g in past if g.day >= shift(day, -7)], [g for g in past if shift(day, -28) <= g.day < shift(day, -7)]
            rising = len(new) >= 2 and len(old) >= 3 and average(new)["min"] - average(old)["min"] >= RISE_MIN and mean([g.fp for g in new]) > mean([g.fp for g in old])
            out.append({"week": week, "sid": sid, "got": mean(later), "rising": rising, **methods(past, day, last_season.get(sid))})
    return out


def claim_rows(d: dict, fetch, logs: dict, played: dict, last_season: dict[str, float]) -> tuple[list[dict], list[dict]]:
    lid, rows, mates = d["session"].league.sleeper_league_id, [], []
    for week in d["weeks"]:
        for t in fetch(f"{SLEEPER}/v1/league/{lid}/transactions/{week}", DAY_TTL) or []:
            if t.get("status") != "complete" or t.get("type") not in PICKUP_KINDS:
                continue
            day = datetime.fromtimestamp(t["status_updated"] / 1000, ET).date().isoformat()
            for sid in t.get("adds") or {}:
                games = logs.get(sid, [])
                past, later = before(games, day), [g.fp for g in games if g.day >= day]
                known = methods(past, day, last_season.get(sid))
                if len([g for g in past if g.day >= shift(day, -PICKUP_BEFORE_DAYS)]) >= 2 and known["last 7 days"] is not None and len(later) >= AFTER_GAMES:
                    rows.append({"got": mean(later), **known})
                mates += [m for m in teammates_then(sid, logs, played, day) if m["while_out"] and m["since_back"]]
    return rows, mates


def report(title: str, rows: list[dict]) -> None:
    print(f"\n{title}: {len(rows)}, really got {mean([r['got'] for r in rows]):.2f} FP a game")
    for name in ("last 7 days", "last 21 days", "season average", "forecast"):
        known = [r for r in rows if r[name] is not None]
        print(f"  {name:15} miss {mean([abs(r[name] - r['got']) for r in known]):.2f}   too high by {mean([r[name] - r['got'] for r in known]):+.2f}")


def report_top(rows: list[dict]) -> None:
    weeks = defaultdict(list)
    for r in rows:
        weeks[r["week"]].append(r)
    print(f"\nFP a game over the next {HORIZON_DAYS} days by the {TOP} best free agents each Monday, ranked by")
    for name in ("last 7 days", "last 21 days", "season average", "forecast"):
        top = [mean([r["got"] for r in sorted((x for x in week if x[name] is not None), key=lambda x: -x[name])[:TOP]]) for week in weeks.values()]
        print(f"  {name:15} {mean(top):.2f}")


def main() -> None:
    d = load(sys.argv[1])
    session = d["session"]
    done = {g["game_id"] for g in d["schedule"] if g.get("status") == "complete"}
    logs = game_logs([e for w in d["weeks"] for e in d["stats"][w] or []], done, scorer(session.league.scoring))
    last_season = {r.sleeper_id: v.avg_fpts for pid, r in session.players.items()
                   if r.sleeper_id and (v := session.valuations.get(pid)) and v.games_played}
    rows = free_agent_rows(d, logs, last_season)
    tuned = sorted({r["week"] for r in rows})[:TUNED_WEEKS]
    report(f"Free agents, weeks {tuned} (tuned on)", [r for r in rows if r["week"] in tuned])
    report("Free agents, later weeks (new)", [r for r in rows if r["week"] not in tuned])
    report("On the rise, every week", [r for r in rows if r["rising"]])
    report_top(rows)
    claims, mates = claim_rows(d, d["fetch"], logs, games_by_team(d["schedule"], done), last_season)
    report("This league's pickups", claims)
    worse = sum(r["got"] < r["last 21 days"] for r in claims)
    print(f"  {worse} of {len(claims)} scored less after the pickup than in the 21 days before it")
    print(f"\nPickups made while a regular teammate was out, who later returned: {len(mates)}")
    print(f"  while he was out {mean([m['while_out']['fp'] for m in mates]):.2f}, since he is back {mean([m['since_back']['fp'] for m in mates]):.2f}")


if __name__ == "__main__":
    main()
