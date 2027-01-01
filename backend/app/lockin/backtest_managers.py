from __future__ import annotations

import random
import sys
from datetime import date, timedelta

from .backtest_week import load, real_points
from .service import _slot_counts, actual_fp, projected_fp
from .weekplan import Game, PlanPlayer, lock_slots, plan_today, plan_week, swing_of

RESAMPLES = 2000


def week_days(schedule: list[dict], week: int) -> dict[str, set[str]]:
    days: dict[str, set[str]] = {}
    for g in schedule:
        if int(g["week"]) == week:
            days.setdefault(g["date"], set()).update((g["home"]["team"], g["away"]["team"]))
    return dict(sorted(days.items()))


def roster(d: dict, week: int, sids: list[str]) -> list[dict]:
    session = d["session"]
    scoring = session.league.scoring
    records = {r.sleeper_id: r for r in session.players.values() if r.sleeper_id}
    playing = {(g["date"], g[side]["team"]) for g in d["schedule"] for side in ("home", "away")}
    days = week_days(d["schedule"], week)
    out = []
    for sid in sids:
        rows = [e for e in d["proj"][week] or [] if str(e["player_id"]) == sid and (e.get("stats") or {}).get("sp")]
        if sid not in records or not rows:
            continue
        pid, team = records[sid].player_id, rows[-1].get("team")
        value, override = session.valuations.get(pid), session.overrides.get(pid)
        bonus = value.bonus_fpts_per_game if value else 0.0
        proj = {e["date"]: projected_fp(e["stats"], scoring, bonus) for e in rows}
        played = {e["date"]: actual_fp(e["stats"], scoring) for e in d["stats"][week] or []
                  if str(e["player_id"]) == sid and ((e.get("stats") or {}).get("sp") or (e.get("stats") or {}).get("gp"))}
        b2b = {day: ((date.fromisoformat(day) - timedelta(days=1)).isoformat(), team) in playing for day in days}
        player = PlanPlayer(sid=sid, name=sid, eligibility=list(override.eligibility) if override else [], slot="BN", games=[],
                            swing=swing_of(value.per_game_fpts if value else []))
        out.append({"player": player, "days": [day for day, teams in days.items() if team in teams], "proj": proj,
                    "usual": sum(proj.values()) / len(proj), "played": played, "b2b": b2b, "benched": set()})
    return out


def known_games(entry: dict, today: str, evening: bool) -> list[Game]:
    games = []
    for day in entry["days"]:
        over = day < today or (evening and day == today)
        if day == today and not evening and day not in entry["proj"]:
            continue
        game = Game(date=day, proj=entry["proj"].get(day, entry["usual"]), fp=entry["played"].get(day) if over else None,
                    started=over, final=over, b2b=entry["b2b"][day])
        if over and entry["player"].slot == "BN":
            entry["benched"].add(day)
        game.dead = day in entry["benched"]
        games.append(game)
    return games


def follow_app(entries: list[dict], counts: dict[str, int], days: list[str]) -> float:
    players = [e["player"] for e in entries]

    def learn(today: str, evening: bool) -> None:
        for e in entries:
            e["player"].games = known_games(e, today, evening)
        plan_week(players, counts)

    for today in days:
        learn(today, evening=False)
        slot_of = {sid: slot for slot, sids in plan_today(players, counts, today).seats.items() for sid in sids}
        for p in players:
            if p.locked is None:
                p.slot = slot_of.get(p.sid, "BN")
        learn(today, evening=True)
        for p in sorted((p for p in players if p.action == "LOCK"), key=lambda p: -p.x):
            spots = lock_slots(p, players, counts)
            if spots:
                p.locked, p.slot = p.x, spots[0]["slot"]
    total = 0.0
    for p in players:
        if p.slot != "BN":
            last = p.games[-1] if p.games else None
            total += p.locked if p.locked is not None else last.fp or 0.0 if last and not last.dead else 0.0
    return round(total, 2)


def team_weeks(d: dict, first: int) -> list[dict]:
    counts = _slot_counts(d["league"]["roster_positions"])
    out = []
    for week in (w for w in d["weeks"] if w >= first and w - 1 in d["matchups"]):
        real = real_points(d, week)
        sides = {m["roster_id"]: m for m in d["matchups"][week] or []}
        before = {m["roster_id"]: set(m["players"] or []) for m in d["matchups"][week - 1] or []}
        days = list(week_days(d["schedule"], week))
        for rid, side in sides.items():
            rival = next((r for r, m in sides.items() if r != rid and m.get("matchup_id") and m["matchup_id"] == side.get("matchup_id")), None)
            if rival is None:
                continue
            kept = [sid for sid in side["players"] or [] if sid in before.get(rid, set())]
            app = follow_app(roster(d, week, kept), counts, days)
            out.append({"week": week, "team": rid, "real": real[rid], "app": app,
                        "won": real[rid] > real[rival], "app_won": app > real[rival]})
    return out


def gains(rows: list[dict]) -> tuple[float, float]:
    return (sum(r["app"] - r["real"] for r in rows) / len(rows), sum(r["app_won"] - r["won"] for r in rows) / len(rows))


def report(label: str, rows: list[dict]) -> None:
    n = len(rows)
    real, app = sum(r["real"] for r in rows) / n, sum(r["app"] for r in rows) / n
    by_team: dict[int, list[dict]] = {}
    for r in rows:
        by_team.setdefault(r["team"], []).append(r)
    points, wins = gains(rows)
    print(f"{label}: {n} team weeks, {len(by_team)} teams")
    print(f"  points a week  manager {real:.1f}  app {app:.1f}  {points:+.1f} ({app / real - 1:+.1%}), higher in {sum(r['app'] > r['real'] for r in rows) / n:.0%} of weeks")
    print(f"  win rate       manager {sum(r['won'] for r in rows) / n:.1%}  app {sum(r['app_won'] for r in rows) / n:.1%}  ({wins:+.1%})")
    if len(by_team) > 1:
        rng, teams = random.Random(1), list(by_team.values())
        draws = [gains([r for rows in rng.choices(teams, k=len(teams)) for r in rows]) for _ in range(RESAMPLES)]
        for name, values, style in (("points", sorted(p for p, _ in draws), "+.1f"), ("win rate", sorted(w for _, w in draws), "+.1%")):
            print(f"  95% range      {name} {values[int(RESAMPLES * 0.025)]:{style}} to {values[int(RESAMPLES * 0.975)]:{style}}")


def main(league_id: str = "tobedecided", first: str = "2", last: str | None = None, own_roster: str | None = None) -> None:
    start = max(2, int(first))
    rows = team_weeks(load(league_id, start - 1, int(last) if last else None), start)
    own = int(own_roster) if own_roster else None
    report("all teams", rows)
    if own is not None:
        report("other managers", [r for r in rows if r["team"] != own])
        report("your team", [r for r in rows if r["team"] == own])


if __name__ == "__main__":
    main(*sys.argv[1:])
