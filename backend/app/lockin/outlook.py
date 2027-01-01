from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from statistics import median, quantiles
from typing import Callable, Iterable, NamedTuple

from .weekplan import PROJ_SCALE, Game, wait_value

MINUTES_HALF_LIFE = 8
PRIOR_GAMES = 2
MIN_GAMES = 4
ACTIVE_DAYS = 10
REGULAR_MINUTES = 24
SPLIT_GAMES = 2
ABSENCE_GAMES = 3
TEAMMATES_SHOWN = 3
SAME_RUN_MS = 60 * 60 * 1000


class Played(NamedTuple):
    day: str
    game: str
    team: str | None
    min: float
    fp: float


Logs = dict[str, list[Played]]
TeamGames = dict[str, list[tuple[str, str]]]


def game_logs(rows: Iterable[dict], done: set, score: Callable[[dict], float]) -> Logs:
    logs: Logs = defaultdict(list)
    for e in rows:
        sid, stats = str(e.get("player_id")), e.get("stats") or {}
        if stats.get("sp") and e.get("game_id") in done and not sid.startswith("TEAM_"):
            logs[sid].append(Played(e["date"], e["game_id"], e.get("team"), stats["sp"] / 60, score(stats)))
    return {sid: sorted(games) for sid, games in logs.items()}


def games_by_team(schedule: Iterable[dict], done: set) -> TeamGames:
    games: TeamGames = defaultdict(list)
    for g in schedule:
        if g.get("game_id") in done:
            for side in ("home", "away"):
                games[g[side]["team"]].append((g["date"], g["game_id"]))
    return {team: sorted(played) for team, played in games.items()}


def before(games: list[Played], day: str) -> list[Played]:
    return [g for g in games if g.day < day]


def average(games: list[Played]) -> dict | None:
    if not games:
        return None
    return {"min": round(sum(g.min for g in games) / len(games)), "fp": round(sum(g.fp for g in games) / len(games), 1), "gp": len(games)}


def forecast(games: list[Played], last_season: float | None) -> float | None:
    if not games:
        return last_season
    weights = [0.5 ** (i / MINUTES_HALF_LIFE) for i in range(len(games) - 1, -1, -1)]
    minutes = sum(w * g.min for w, g in zip(weights, games)) / sum(weights)
    now = sum(g.fp for g in games) / sum(g.min for g in games) * minutes
    if last_season is None:
        return now
    return (len(games) * now + PRIOR_GAMES * last_season) / (len(games) + PRIOR_GAMES)


def locked_forecast(fp: float, days: list[str], playing: set[str], swing: float, injury: str, vet: bool) -> float:
    yesterday = lambda d: (date.fromisoformat(d) - timedelta(days=1)).isoformat()
    return wait_value([Game(date=d, proj=fp / PROJ_SCALE, b2b=yesterday(d) in playing, vet=vet) for d in days], swing, injury)


def regulars(logs: Logs, team: str | None, day: str, skip: str) -> dict[str, list[Played]]:
    out = {}
    for sid, games in logs.items():
        past = before(games, day) if sid != skip else []
        if past and past[-1].team == team:
            past = [g for g in past if g.team == team]
            if len(past) >= MIN_GAMES and sum(g.min for g in past) / len(past) >= REGULAR_MINUTES:
                out[sid] = past
    return dict(sorted(out.items(), key=lambda x: -sum(g.min for g in x[1]) / len(x[1])))


def split_by_teammate(games: list[Played], teammate: list[Played]) -> dict:
    his = {g.game for g in teammate}
    together = [g for g in games if g.team == teammate[0].team and g.day >= teammate[0].day]
    without, beside = [g for g in together if g.game not in his], [g for g in together if g.game in his]
    enough = len(without) >= SPLIT_GAMES and len(beside) >= SPLIT_GAMES
    return {"without": average(without) if enough else None, "with": average(beside) if enough else None}


def teammates_now(sid: str, team: str, logs: Logs, played: TeamGames, out: set[str], today: str, still_there: Callable[[str], bool]) -> list[dict]:
    recent = [game for day, game in played.get(team, []) if day < today][-(ABSENCE_GAMES + 1):]
    found = []
    for mate, games in regulars(logs, team, today, sid).items():
        if not still_there(mate):
            continue
        his = {g.game for g in games}
        returned = len(recent) > ABSENCE_GAMES and recent[-1] in his and not his & set(recent[:-1])
        if mate in out or returned:
            found.append({"sleeper_id": mate, "state": "out" if mate in out else "returned", "min": average(games)["min"],
                          **split_by_teammate(logs.get(sid, []), games)})
    return found[:TEAMMATES_SHOWN]


def teammates_then(sid: str, logs: Logs, played: TeamGames, day: str) -> list[dict]:
    mine = logs.get(sid, [])
    past, later = before(mine, day), [g for g in mine if g.day >= day]
    team = past[-1].team if past else None
    earlier = [game for d, game in played.get(team, []) if d < day]
    found = []
    for mate, games in (regulars(logs, team, day, sid) if earlier else {}).items():
        if earlier[-1] in {g.game for g in games}:
            continue
        back = next((g.day for g in logs[mate] if g.day >= day and g.team == team), None)
        found.append({"sleeper_id": mate, "back": back,
                      "while_out": average([g for g in later if back is None or g.day < back]),
                      "since_back": average([g for g in later if back is not None and g.day >= back])})
    return found[:TEAMMATES_SHOWN]


def losing_bids(claim: dict, sid: str, transactions: list[dict]) -> list[int]:
    won = (claim.get("settings") or {}).get("waiver_bid")
    if claim.get("type") != "waiver" or won is None:
        return []
    winner, best = claim["adds"][sid], {}
    for t in transactions:
        bid = (t.get("settings") or {}).get("waiver_bid")
        roster = (t.get("adds") or {}).get(sid)
        if (t.get("type") == "waiver" and t.get("status") == "failed" and roster not in (None, winner) and bid is not None and bid <= won
                and abs(t["status_updated"] - claim["status_updated"]) < SAME_RUN_MS):
            best[roster] = max(bid, best.get(roster, 0))
    return sorted(best.values(), reverse=True)


def winning_bids(transactions: list[dict]) -> dict | None:
    bids = [t["settings"]["waiver_bid"] for t in transactions
            if t.get("type") == "waiver" and t.get("status") == "complete" and t.get("adds") and (t.get("settings") or {}).get("waiver_bid") is not None]
    if len(bids) < MIN_GAMES:
        return None
    return {"typical": round(median(bids)), "high": round(quantiles(bids, n=4, method="inclusive")[2]), "claims": len(bids)}
