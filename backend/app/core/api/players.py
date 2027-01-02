
from __future__ import annotations

from difflib import SequenceMatcher
from itertools import permutations

import requests
from fastapi import APIRouter, Depends, HTTPException, Query, status

from nba_fantasy_shared.models.scoring import ScoringSettings
from nba_fantasy_shared.reconcile.names import normalize_name

from ...history import DB_NAME, player_origin
from ..services.app_state import AppState
from .deps import get_state

router = APIRouter(prefix="/players", tags=["players"])


def _brief(state: AppState, player_id: int, drafted_by: str | None = None) -> dict:
    """A short player row for search results and lists: ids, team, eligibility, injury, stats availability and who drafted him."""
    rec = state.players[player_id]
    ov = state.overrides.get(player_id)
    return {
        "player_id": player_id,
        "full_name": rec.full_name,
        "sleeper_id": rec.sleeper_id,
        "team_abbr": rec.team_abbr,
        "eligibility": list(ov.eligibility) if ov else [],
        "eligibility_source": ov.eligibility_source if ov else "none",
        "injury_status": ov.injury_status if ov else "healthy",
        "has_stats": rec.has_stats,
        "sleeper_status": rec.sleeper_status,
        "match_method": rec.match_method,
        "drafted_by": drafted_by,
    }


# Nicknames no spelling match can find (letters only: digits are dropped from what is typed).
NICKNAMES = {"sga": "Shai Gilgeous-Alexander", "kat": "Karl-Anthony Towns", "kd": "Kevin Durant", "ad": "Anthony Davis", "pg": "Paul George",
             "ant": "Anthony Edwards", "lbj": "LeBron James", "king james": "LeBron James", "joker": "Nikola Jokic", "greek freak": "Giannis Antetokounmpo",
             "the beard": "James Harden", "beard": "James Harden", "dame": "Damian Lillard", "spida": "Donovan Mitchell", "kpj": "Kevin Porter",
             "mpj": "Michael Porter", "jjj": "Jaren Jackson", "jdub": "Jalen Williams", "kcp": "Kentavious Caldwell-Pope", "naw": "Nickeil Alexander-Walker",
             "fvv": "Fred VanVleet", "dlo": "D'Angelo Russell", "kp": "Kristaps Porzingis"}
NICKNAMES = {k: normalize_name(v) for k, v in NICKNAMES.items()}
CLOSE_MIN, CLOSE_SPAN, CLOSE_MAX = 0.7, 0.15, 5


def closeness(query: str, name: str) -> float:
    """How alike a typed name and a real one are, 0-1: each typed word against its best word in the name (also cut to the typed
    length, so a half-typed name counts), averaged, or both without spaces if that is closer."""
    ratio = lambda a, b: SequenceMatcher(None, a, b).ratio()
    words, parts = query.split(), name.split()
    if not words or not parts:
        return 0.0
    each = sum(max(max(ratio(w, p), ratio(w, p[:len(w)])) for p in parts) for w in words) / len(words)
    return max(each, ratio(query.replace(" ", ""), name.replace(" ", "")))


def closest(query: str, names: list[tuple[str, int, dict]]) -> list[dict]:
    """The rows whose name is closest to a misspelled query, best first: at most CLOSE_MAX, all nearly as close as the best.
    `names`: (normalized name, popularity rank, row); the better known of two equally close names wins."""
    query = query[:40]
    if len(query) < 3:
        return []
    scored = sorted(((closeness(query, n) + 0.05 * (1 - min(rank, 1000) / 1000), i) for i, (n, rank, _) in enumerate(names)), reverse=True)
    return [names[i][2] for s, i in scored[:CLOSE_MAX] if s >= max(CLOSE_MIN, scored[0][0] - CLOSE_SPAN)]


def _rank(rec) -> int:
    """Sleeper's search rank (1 = most looked up; 9999 when it has none)."""
    return (rec.fantasy.search_rank if rec.fantasy else None) or 9999


@router.get("")
def search_players(
    q: str = Query("", description="name prefix or substring, accent-insensitive"),
    limit: int = Query(20, ge=1, le=100),
    league_id: str | None = Query(None, description="mark players already drafted in this league"),
    everything: bool = Query(False, description="a misspelling may also mean an NBA team ({abbr}) or a manager of the league ({roster_id})"),
    state: AppState = Depends(get_state),
) -> list[dict]:
    """Player search for autocomplete: a nickname's player, then name matches, best known first; with none, the closest
    spellings (rows marked `close`). Marks who drafted each player in the league."""
    query = normalize_name(q)
    drafted: dict[int, str] = {}
    session = None
    if league_id:
        session = state.get_session(league_id)
        drafted = {p.player_id: p.manager_id for p in session.draft.picks}
    prefix, inner = [], []
    for pid, rec in state.players.items():
        name = rec.normalized_name
        if not query:
            prefix.append(pid)
        elif name.startswith(query) or all(any(part.startswith(w) for part in name.split()) for w in query.split()):
            prefix.append(pid)
        elif query in name:
            inner.append(pid)
    key = lambda pid: (_rank(state.players[pid]) if query else 0, not state.players[pid].has_stats, state.players[pid].last_name.lower(),
                       state.players[pid].first_name.lower())
    nick = [pid for pid, rec in state.players.items() if query in NICKNAMES and rec.normalized_name == NICKNAMES[query]]
    ordered = list(dict.fromkeys(nick + sorted(prefix, key=key) + sorted(inner, key=key)))
    if ordered or not query:
        return [_brief(state, pid, drafted.get(pid)) for pid in ordered[:limit]]
    names = [(rec.normalized_name, _rank(rec), {"player_id": pid}) for pid, rec in state.players.items()]
    if everything:
        names += [(normalize_name(t.full_name), 0, {"abbr": t.abbreviation}) for t in getattr(state.stats, "list_teams", list)()]
        names += [(normalize_name(m.name), 0, {"roster_id": m.sleeper_roster_id}) for m in (session.managers if session else []) if m.sleeper_roster_id is not None]
    return [{**(_brief(state, r["player_id"], drafted.get(r["player_id"])) if "player_id" in r else r), "close": True} for r in closest(query, names)[:limit]]


@router.get("/{player_id}")
def player_detail(
    player_id: int,
    league_id: str | None = Query(None, description="use this league's scoring for the valuation"),
    include_history: bool = Query(True, description="fetch per-season totals (network on first request, cached)"),
    state: AppState = Depends(get_state),
) -> dict:
    """A player's full detail for the sidebar: record, overrides, valuation, fantasy info and (optionally) season history."""
    rec = state.players.get(player_id)
    if rec is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"unknown player {player_id}")
    if league_id:
        session = state.get_session(league_id)
        valuation = session.valuations.get(player_id)
        scoring_hash = session.league.scoring.scoring_hash()
    else:
        valuation = state.valuations_for(ScoringSettings()).get(player_id)
        scoring_hash = ScoringSettings().scoring_hash()
    detail = state.details.get(player_id) if (include_history and rec.has_stats) else None
    return {
        "team": _team_block(state, state.get_session(league_id), player_id) if league_id and rec.team_abbr else None,
        "record": rec.model_dump(mode="json"),
        "origin": player_origin(state.store.root / DB_NAME, player_id, rec.bio.college),
        "overrides": state.overrides.get(player_id).model_dump(mode="json") if player_id in state.overrides else None,
        "valuation": valuation.model_dump(mode="json") if valuation else None,
        "scoring_hash": scoring_hash,
        "detail": detail.model_dump(mode="json") if detail else None,
    }


ROTATION = 8


def team_rosters(session) -> tuple[dict[str, list[tuple[float, int]]], dict[str, float]]:
    """({team: [(projected FP/G, player id), ...]}, {team: sum of the top 8 projected FP/G})."""
    from ..engine.ranking import expected_fpts

    lg = session.league
    by_team: dict[str, list[tuple[float, int]]] = {}
    for pid, rec in session.players.items():
        if not rec.team_abbr or not (rec.projection or session.valuations.get(pid)):
            continue
        fpg = expected_fpts(rec, session.valuations.get(pid), lg.ranking, lg.scoring)[0]
        by_team.setdefault(rec.team_abbr, []).append((fpg, pid))
    talent = {t: sum(f for f, _ in sorted(lst, reverse=True)[:ROTATION]) for t, lst in by_team.items()}
    return by_team, talent


def _team_block(state: AppState, session, player_id: int) -> dict:
    """His NBA team: the card head (team_header), his rank on the team and the top teammates with photos."""
    drafted = {p.player_id: p.manager_id for p in session.draft.picks}
    names = {m.manager_id: m.name for m in session.managers}
    rosters = team_rosters(session)
    by_team = rosters[0]
    abbr = session.players[player_id].team_abbr
    roster = sorted(by_team.get(abbr, []), reverse=True)
    pos_order = ("PG", "SG", "SF", "PF", "C")
    five = live_starters(state, abbr)

    def starts(pid: int) -> bool:
        """Is he in the starting five by games started; before the first game (or without ESPN), first on the depth chart?"""
        rec = session.players[pid]
        return rec.sleeper_id in five if five is not None else bool(rec.fantasy and rec.fantasy.depth_chart_order == 1)

    def depth(pid: int) -> tuple[bool, int, int]:
        """Sort key for a teammate card: starters PG -> C, then the rest by depth-chart order and position; unranked players last."""
        f = session.players[pid].fantasy
        if not f or not f.depth_chart_order or f.depth_chart_position not in pos_order:
            return (not starts(pid), 99, 9)
        return (not starts(pid), 1 if starts(pid) else f.depth_chart_order, pos_order.index(f.depth_chart_position))
    by_depth = sorted((pid for _, pid in roster), key=lambda pid: (depth(pid), -dict((p, f) for f, p in roster)[pid]))
    shown = by_depth[:ROTATION + 2]
    if player_id not in shown and player_id in session.players:   # a player with no projection is not in the roster
        shown.append(player_id)
    fpg_of = {pid: f for f, pid in roster}

    def mate(fpg: float, pid: int) -> dict:
        """A teammate card: ids, projected FP/G, depth-chart slot, starter flag, projected minutes, eligibility and who drafted him."""
        rec = session.players[pid]
        proj_min = (rec.projection or {}).get("sp")
        f, starter = rec.fantasy, starts(pid)
        # a starter's spot alone, and no "1" for a backup: a hurt starter is PF8 on the chart, his backup PF1
        order = f.depth_chart_order if f and not starter and f.depth_chart_order != 1 else ""
        return {"player_id": pid, "name": rec.full_name, "sleeper_id": rec.sleeper_id, "fpg": round(fpg, 1),
                "depth": f"{f.depth_chart_position}{order}" if f and f.depth_chart_order else None,
                "starter": starter,
                "min": round(proj_min / 60, 1) if proj_min else None,
                "pos": (session.overrides.get(pid).eligibility if session.overrides.get(pid) else []),
                "drafted_by": names.get(drafted.get(pid)), "is_self": pid == player_id}

    inj = live_injuries(state)
    return {
        **team_header(state, session, abbr, rosters),
        "teammates": [mate(fpg_of.get(pid, 0.0), pid) for pid in shown],
        "depth_grid": depth_grid(session, roster, player_id, inj=inj, five=five),
        "injuries": team_injuries(session, inj, abbr),
        "role": _team_role(session, roster, player_id),
    }


def team_injuries(session, inj: dict, abbr: str) -> list[dict]:
    """One NBA team's Questionable / Out players (inj: sleeper_injuries), outs first; each carries his player_id when we know him. The Team card's Roster status."""
    by_sid = {r.sleeper_id: pid for pid, r in session.players.items() if r.sleeper_id}
    hurt = [{**h, "player_id": by_sid.get(sid)} for sid, h in inj.items() if h["team"] == abbr]
    return sorted(hurt, key=lambda h: (h["group"] != "out", h["name"]))


def team_header(state: AppState, session, abbr: str, rosters=None) -> dict:
    """An NBA team's card head: name, logo, record, overall / conference / fantasy ranks and Sleeper's depth chart. The
    record and ranks are this season's, from the Research tab's team table (season_teams), so the two always agree. Before
    the first game: last season's standings and the projected FP/G of its top 8 players (fp_projected). rosters:
    team_rosters(session), if already made. Shared by the player profile's Team tab and the season Team card."""
    from ... import config

    by_team, talent = rosters or team_rosters(session)
    team_ref = next((t for t in state.stats.list_teams() if t.abbreviation == abbr), None) if hasattr(state.stats, "list_teams") else None
    rel = config.standings_rel(session.league.stats_season)
    standings = state.store.read_json(rel)["teams"] if state.store.exists(rel) else {}
    conference = (standings.get(abbr) or {}).get("conference")
    now = season_teams(state, session)
    if now is None:
        standings = {}
    elif now:
        standings = {t: {**s, "conference": (standings.get(t) or {}).get("conference")} for t, s in now.items()}
    projected = not now or abbr not in now
    fp = talent if projected else {t: s["fp"] for t, s in now.items()}

    def place(pool: dict) -> int | None:
        """His 1-based place among `pool` by win % (ties broken by point differential)."""
        key = lambda s: (-(s["wins"] / max(s["wins"] + s["losses"], 1)), -(s["diff"] or 0))  # noqa: E731
        return sorted(pool, key=lambda t: key(pool[t])).index(abbr) + 1 if abbr in pool else None

    return {"abbr": abbr, "name": team_ref.full_name if team_ref else abbr, "conference": conference,
            "conf_rank": place({t: s for t, s in standings.items() if s["conference"] == conference}),
            "overall_rank": place(standings),
            "record": f"{standings[abbr]['wins']}-{standings[abbr]['losses']}" if abbr in standings else None,
            "logo": f"https://sleepercdn.com/images/team_logos/nba/{abbr.lower()}.png",
            "fp_rank": sum(v > fp[abbr] for v in fp.values()) + 1 if abbr in fp else None, "teams": len(fp),
            "fpg": round(fp.get(abbr, 0.0), 1), "fp_projected": projected,
            "depth_grid": depth_grid(session, sorted(by_team.get(abbr, []), reverse=True), inj=live_injuries(state), five=live_starters(state, abbr))}


def season_teams(state: AppState, session) -> dict[str, dict] | None:
    """This season's numbers per NBA team (lockin nba_team_stats: W-L, diff, FP per game ...); {} before the first
    finished game or without Sleeper, None when Sleeper doesn't answer."""
    from ...lockin.service import http_fetch, nba_team_stats, team_stat_rows

    if state.platform is None or not hasattr(state.platform, "session"):
        return {}
    try:
        rows, done, schedule = team_stat_rows(http_fetch(state.platform), session.league.roster_season.split("-")[0])
    except requests.RequestException:
        return None
    return {t["abbr"]: t for t in nba_team_stats(rows, schedule, done, session.league.scoring, {})}


def live_injuries(state: AppState) -> dict[str, dict]:
    """Sleeper's injury tags right now (lockin sleeper_injuries, re-read every few minutes); {} without Sleeper."""
    from ...lockin.service import http_fetch, sleeper_injuries

    if state.platform is None or not hasattr(state.platform, "session"):
        return {}
    return sleeper_injuries(http_fetch(state.platform))


def live_starters(state: AppState, abbr: str) -> set[str] | None:
    """One NBA team's starting five by games started (lockin season_starters), as sleeper ids; None when unknown."""
    from ...lockin.service import http_fetch, season_starters

    if state.platform is None or not hasattr(state.platform, "session"):
        return None
    return season_starters(http_fetch(state.platform), abbr).get(abbr)


DEPTH_SPOTS = ("PG", "SG", "SF", "PF", "C")


def starter_spots(session, five: set[str] | None) -> dict[int, str]:
    starters = sorted(pid for pid, r in session.players.items() if r.sleeper_id in (five or ()) and r.fantasy)[:len(DEPTH_SPOTS)]

    def misfit(pid: int, spot: str) -> int:
        f = session.players[pid].fantasy
        if f.depth_chart_position == spot:
            return 0
        eligible = [str(getattr(p, "value", p)) for p in f.fantasy_positions]
        listed = f.depth_chart_position if f.depth_chart_position in DEPTH_SPOTS else next((p for p in eligible if p in DEPTH_SPOTS), spot)
        return max(1, abs(DEPTH_SPOTS.index(listed) - DEPTH_SPOTS.index(spot))) + (0 if spot in eligible else 10)
    best = min(permutations(DEPTH_SPOTS, len(starters)), key=lambda spots: sum(map(misfit, starters, spots)))
    return dict(zip(starters, best))


def depth_grid(session, roster: list[tuple[float, int]], self_id: int | None = None, inj: dict | None = None,
               five: set[str] | None = None) -> dict:
    """Sleeper's depth chart for one NBA team (roster: team_rosters' [(projected FP/G, player id)]): PG -> C,
    1st to 5th option at each spot, each with his injury tag right now (inj: sleeper_injuries). The starting five
    (five: season_starters, sleeper ids) come first at their spots: Sleeper drops a hurt starter to the bottom. Shared by the
    player profile's Team tab, the season game card and the Team card."""
    inj = inj or {}
    drafted = {p.player_id: p.manager_id for p in session.draft.picks}
    names = {m.manager_id: m.name for m in session.managers}
    fpg_of = {pid: f for f, pid in roster}
    lead = starter_spots(session, five)

    def cell(pid: int) -> dict:
        """One depth-chart cell: the player with his projected FP/G, drafter and live injury tag."""
        rec = session.players[pid]
        return {"player_id": pid, "name": rec.full_name, "sleeper_id": rec.sleeper_id, "fpg": round(fpg_of.get(pid, 0.0), 1),
                "drafted_by": names.get(drafted.get(pid)), "is_self": pid == self_id,
                **{k: (inj.get(rec.sleeper_id) or {}).get(f) for k, f in (("injury", "status"), ("health", "group"), ("injury_body", "body"))}}

    def at(pos: str) -> list[int]:
        """The (up to five) players at one position: starters first, then in depth-chart order."""
        f = lambda pid: session.players[pid].fantasy
        bench = sorted((pid for pid in fpg_of if pid not in lead and f(pid) and f(pid).depth_chart_position == pos and f(pid).depth_chart_order),
                       key=lambda pid: f(pid).depth_chart_order)
        return ([pid for pid, spot in lead.items() if spot == pos] + bench)[:5]
    return {pos: [cell(pid) for pid in at(pos)] for pos in DEPTH_SPOTS}


def _team_role(session, roster: list[tuple[float, int]], player_id: int) -> dict | None:
    """Is he his team's star? Rank by Sleeper's projected FP/G on the team (usage, minutes and role are baked into
    it), his share of the top 8's projected FP/G, and the teammate he is compared with (#2 if he is #1, else #1)."""
    rank = next((i for i, (_, pid) in enumerate(roster, 1) if pid == player_id), None)
    if rank is None:
        return None
    fpg = roster[rank - 1][0]
    top8 = sum(f for f, _ in roster[:8]) or 1.0
    other = roster[1] if rank == 1 and len(roster) > 1 else roster[0]
    lead = fpg / other[0] if other[0] else 1.0
    if rank == 1:
        label = "Clear #1 option" if lead >= 1.15 else "#1 option (shared)"
    else:
        label = {2: "#2 option", 3: "#3 option"}.get(rank, "Role player")
    vs = {"name": session.players[other[1]].full_name, "fpg": round(other[0], 1)} if other[1] != player_id else None
    return {"rank": rank, "label": label, "star": rank == 1, "share": round(fpg / top8, 3), "fpg": round(fpg, 1), "vs": vs,
            "shared_with": vs if label == "#1 option (shared)" else None}
