"""In-season: the fantasy week (matchups, standings, per-game projections and scores) from Sleeper + ESPN, the week
plan (lock / pass / today's lineup), your lock answers, any player's season page and waiver claims."""

from __future__ import annotations

import hashlib
import json
import time
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel

from ..auth import limited
from ..core.api.deps import _session, get_state
from ..core.api.players import _team_role, team_rosters
from ..core.services.app_state import AppState
from ..history import DB_NAME, career, depth_chart, draft_class, log_averages, player_log, player_seasons
from .service import (
    LIMITER,
    _cache,
    best_games,
    find_event,
    game_detail,
    http_fetch,
    injury_report,
    league_players,
    live_version,
    read_locks,
    read_watch,
    season_news,
    season_player,
    sleeper_injuries,
    team_news,
    team_plan,
    team_player_stats,
    team_ranks,
    team_schedule,
    team_stat_rows,
    waivers,
    week_view,
    weekly_report,
    write_lock,
    write_watch,
)

router = APIRouter(prefix="/leagues/{league_id}/season", tags=["season"])


def _fetch(state: AppState):
    """The Sleeper HTTP fetcher for in-season data (503 when no live Sleeper provider is configured)."""
    if state.platform is None or not hasattr(state.platform, "session"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sleeper isn't available right now, try again later")
    return http_fetch(state.platform)


@router.get("/week")
def week(league_id: str, week: int | None = Query(None, ge=1), state: AppState = Depends(get_state)) -> dict:
    """The fantasy week: matchups, standings and every rostered player's games with projections and scores."""
    session = _session(state, league_id)
    try:
        return week_view(session, _fetch(state), week)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.get("/pulse")
def pulse(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """Has anything changed on Sleeper? `version` moves when this week's lineups, rosters or box scores do; ask again in
    `next_s` seconds (5 on a quiet site, longer as the Sleeper budget or the CPU fills up)."""
    session = _session(state, league_id)
    try:
        return {"version": live_version(session, _fetch(state)), "next_s": LIMITER.live_ttl()}
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


PLAN_TTL_S = 5 * 60   # a plan also moves with the clock (a swap's check-in), so unchanged data is recomputed this often
_plans: dict[tuple, tuple[str, float, dict]] = {}


def cached_plan(who: tuple, view: dict, manual: dict, compute) -> dict:
    """compute()'s plan, kept for PLAN_TTL_S while the week view (its clock aside) and the lock answers are unchanged,
    so reloading the page doesn't work it out again."""
    stamp = hashlib.sha1(json.dumps([{**view, "now": None}, manual], sort_keys=True, default=str).encode()).hexdigest()
    key = (*who, view.get("week"))
    hit = _plans.get(key)
    if hit and hit[0] == stamp and time.monotonic() - hit[1] < PLAN_TTL_S:
        return hit[2]
    if len(_plans) >= 200:   # ponytail: drop everything when full, an LRU if there are ever this many teams being viewed
        _plans.clear()
    plan = compute()
    _plans[key] = (stamp, time.monotonic(), plan)
    return plan


@router.get("/plan")
def plan(league_id: str, request: Request, week: int | None = Query(None, ge=1), roster_id: int | None = Query(None),
         today: date | None = Query(None, description="preview another day's lineup (testing)"),
         state: AppState = Depends(get_state)) -> dict:
    """Lock / pass / where to seat every player of one team this week (default: yours), today's lineup and the opponent.
    A premium account's own plan uses the news facts DeepSeek read (ai.adjust)."""
    from ..ai import adjust

    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        view = week_view(session, fetch, week, today)
        if roster_id is None and request.state.user["telegram"]:
            view = adjust(view, state.store)
        manual = read_locks(state.store, league_id, view["week"])
        return cached_plan((league_id, roster_id), view, manual, lambda: team_plan(session, view, roster_id, manual, fetch))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.get("/odds")
def odds(league_id: str, request: Request, week: int | None = Query(None, ge=1), state: AppState = Depends(get_state)) -> dict:
    """Every team's score, expected FP and win chance this week, for the matchup bar: one plan per matchup (the same
    cached ones /plan serves, so the bar and the page under it agree)."""
    session = _session(state, league_id)
    try:
        view = week_view(session, _fetch(state), week)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    mine = {t["roster_id"] for t in view["teams"] if t["is_user"]}
    out = {}
    # ponytail: a plan per matchup, redone as scores move; work out only mean and variance per team if the server struggles
    for pair in view["matchups"]:
        ids = [m["roster_id"] for m in pair]
        p = plan(league_id, request, week, None if mine & set(ids) else ids[0], None, state)
        chance = p["win_chance"]
        for side, win in ((p, chance), (p["opponent"], None if chance is None else round(1 - chance, 3))):
            if side:
                out[side["roster_id"]] = {"points": side["points"], "expected": side["expected"], "win_chance": win}
    return out


@router.get("/report")
def report(league_id: str, week: int = Query(..., ge=1), state: AppState = Depends(get_state)) -> dict:
    """The League tab's weekly report for a finished week (weekly_report; None while the week is still going)."""
    session = _session(state, league_id)
    try:
        return {"report": weekly_report(week_view(session, _fetch(state), week))}
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.get("/brief")
def ai_brief(league_id: str, request: Request, state: AppState = Depends(get_state)) -> dict:
    """Today's AI sections for a premium account (None otherwise, or before the first is written): Your team and
    Around the NBA."""
    from ..ai import brief

    if not request.state.user["telegram"]:
        return {"team": None, "nba": None}
    return {"team": (brief(state.store, league_id) or {}).get("text"), "nba": (brief(state.store, "nba") or {}).get("text")}


@router.get("/game")
def game(league_id: str, event: str | None = Query(None, pattern=r"^\d+$"), day: date | None = Query(None, alias="date"),
         team: str | None = Query(None, pattern=r"^[A-Z]{2,4}$"), opp: str | None = Query(None, pattern=r"^[A-Z]{2,4}$"),
         state: AppState = Depends(get_state)) -> dict:
    """One NBA game for the game card: score, box scores in league FP, depth charts. By ESPN event id, or by date and
    team (a game log row, any season)."""
    session, fetch = _session(state, league_id), _fetch(state)
    if event is None:
        if day is None or team is None:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "give event, or date and team")
        event = find_event(fetch, day.isoformat(), team, opp)
        if event is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "game not found")
    return game_detail(session, fetch, event)


@router.get("/best")
def best(league_id: str, week: int | None = Query(None, ge=1), state: AppState = Depends(get_state)) -> dict:
    """The week's 10 best single games by any NBA player in league FP (the League tab's Best games)."""
    return {"games": best_games(_session(state, league_id), _fetch(state), week)}


@router.get("/team")
def team(league_id: str, abbr: str = Query(..., pattern=r"^[A-Z]{2,4}$"), state: AppState = Depends(get_state)) -> dict:
    """One NBA team for the Team card: name, logo, record and ranks, offense / defense ranks and depth chart."""
    from ..core.api.players import team_header, team_injuries

    session = _session(state, league_id)
    head = team_header(state, session, abbr)
    if head["fp_rank"] is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"unknown team {abbr}")
    fetch, year = _fetch(state), session.league.roster_season.split("-")[0]
    rows, done, schedule = team_stat_rows(fetch, year)
    return {**head, "ranks": team_ranks(rows, abbr, done), "names": _team_names(state),
            "schedule": team_schedule(schedule, abbr),
            "stats": team_player_stats(session, rows, done, abbr),
            "injuries": team_injuries(session, sleeper_injuries(fetch), abbr)}


def _team_names(state: AppState) -> dict[str, str]:
    """Abbreviation -> full name, every NBA team (the schedule's opponents)."""
    return {t.abbreviation: t.full_name for t in state.stats.list_teams()} if hasattr(state.stats, "list_teams") else {}


@router.get("/team/news")
def team_news_feed(league_id: str, abbr: str = Query(..., pattern=r"^[A-Z]{2,4}$"), state: AppState = Depends(get_state)) -> dict:
    """The Team card's News tab: notes on every player of one NBA team, newest first."""
    return {"news": team_news(_session(state, league_id), _fetch(state), abbr)}


@router.get("/injuries")
def injuries(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """The News tab's teams report: every NBA team with injured players, most first, with names."""
    session = _session(state, league_id)
    by_sid = {r.sleeper_id: pid for pid, r in session.players.items() if r.sleeper_id}
    by_team = team_rosters(session)[0]
    rosters = {t: sorted(r, reverse=True) for t, r in by_team.items()}
    hurt = {}
    for sid, h in sleeper_injuries(_fetch(state)).items():
        pid = by_sid.get(sid)
        role = _team_role(session, rosters.get(h["team"], []), pid) if pid else None
        fantasy = session.players[pid].fantasy if pid else None
        hurt[sid] = {**h, "player_id": pid, "role": role and {"label": role["label"], "star": role["star"], "rank": role["rank"],
                                                  "shared_with": role["shared_with"]},
                     "starter": fantasy.depth_chart_order == 1 if fantasy else h["starter"]}
    return {"teams": injury_report(hurt), "names": _team_names(state)}


@router.post("/sync", dependencies=[Depends(limited("sleeper_sync"))])
def sync(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """Forget every cached Sleeper / ESPN response: the next load pulls the lineup, scores and news fresh. Also takes
    the Sleeper league's name if it was renamed there."""
    _session(state, league_id)
    _cache.clear()
    return {"ok": True, "renamed": state.sync_league_name(league_id)}


class LockIn(BaseModel):
    """Body to set a lock answer: week, Sleeper player id, a game's date ("" = not locked, null = forget) and what it is.
    auto: a predicted lock the user saw on Today and left alone: saved as the app's, never over the user's answer."""
    week: int
    sleeper_id: str
    game_date: str | None
    mark: Literal["locked", "unlocked", "unlockable"] = "locked"
    auto: bool = False


@router.post("/locks")
def set_lock(league_id: str, body: LockIn, state: AppState = Depends(get_state)) -> dict:
    """Save a lock answer and return the week's locks."""
    _session(state, league_id)
    write_lock(state.store, league_id, body.week, body.sleeper_id, body.game_date, body.auto, body.mark)
    return {"locks": read_locks(state.store, league_id, body.week)}


@router.get("/player/{player_id}")
def player(league_id: str, player_id: int, week: int | None = Query(None, ge=1), state: AppState = Depends(get_state)) -> dict:
    """A player's in-season profile (summary, game log, history)."""
    session = _session(state, league_id)
    try:
        out = season_player(session, _fetch(state), player_id, week)
        now = session.league.roster_season
        out["seasons"] = [now, *(s for s in player_seasons(state.store.root / DB_NAME, player_id) if s != now)]
        return out
    except ValueError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc


@router.get("/player/{player_id}/log")
def player_past_log(league_id: str, player_id: int, season: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
                    state: AppState = Depends(get_state)) -> dict:
    """A player's game log for one past season (history.db), in the league's scoring, with his regular-season averages."""
    session = _session(state, league_id)
    log = player_log(state.store.root / DB_NAME, player_id, season, session.league.scoring)
    return {"season": season, "log": log, "averages": log_averages([r for r in log if not r["stage"]] or log)}


@router.get("/player/{player_id}/career")
def player_career(league_id: str, player_id: int, state: AppState = Depends(get_state)) -> dict:
    """The Career tab: every past season with his teams and averages (history.db), in the league's scoring."""
    return {"seasons": career(state.store.root / DB_NAME, player_id, _session(state, league_id).league.scoring)}


@router.get("/player/{player_id}/depth")
def player_past_depth(league_id: str, player_id: int, season: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
                      team: str = Query(..., pattern=r"^[A-Z]{3}$"), state: AppState = Depends(get_state)) -> dict:
    """A team's depth chart in one past season, shaped like the current one (depth_grid). known: he is still in the
    app's player list, so his card can be opened."""
    players = _session(state, league_id).players
    chart = depth_chart(state.store.root / DB_NAME, season, team, player_id)
    return {"grid": {pos: [{**p, "known": p["player_id"] in players, "is_self": p["player_id"] == player_id,
                            "sleeper_id": players[p["player_id"]].sleeper_id if p["player_id"] in players else None} for p in at]
                     for pos, at in chart.items()}}


@router.get("/news")
def news(league_id: str, request: Request, state: AppState = Depends(get_state)) -> dict:
    """Fantasy news: notes on your players, then on the other teams' players; for a premium account, DeepSeek's one-line
    takeaway under each story on your players (`ai`) once read."""
    from ..ai import story_key, takeaways

    session = _session(state, league_id)
    fetch = _fetch(state)
    try:
        sids = [session.players[p].sleeper_id for p in read_watch(state.store, league_id) if p in session.players and session.players[p].sleeper_id]
        out = season_news(week_view(session, fetch, extra=tuple(sids)), fetch, sids)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    rosters ={t: sorted(r, reverse=True) for t, r in team_rosters(session)[0].items()}
    for notes in out.values():
        for n in notes:
            role = _team_role(session, rosters.get(n["team"], []), n["player_id"]) if n.get("player_id") else None
            n["role"] = role and {"label": role["label"], "star": role["star"]}
    if request.state.user["telegram"]:
        take = takeaways(state.store, {n["sid"] for n in out.get("mine", [])})
        for n in out.get("mine", []):
            n["ai"] = take.get(story_key(n["sid"], n))
    return out


class Watch(BaseModel):
    """Body to watch or unwatch one player."""
    player_id: int
    watched: bool


@router.get("/watch")
def get_watch(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """The player ids you watch in this league."""
    _session(state, league_id)
    return {"watched": read_watch(state.store, league_id)}


@router.post("/watch")
def set_watch(league_id: str, body: Watch, state: AppState = Depends(get_state)) -> dict:
    """Watch or unwatch a player; returns the league's watched ids."""
    _session(state, league_id)
    return {"watched": write_watch(state.store, league_id, body.player_id, body.watched)}


@router.get("/waivers")
def waiver_claims(league_id: str, request: Request, state: AppState = Depends(get_state)) -> dict:
    """Waiver claims: free agents ranked by upgrade over your weakest player, with guide bids and the next waiver run. A
    premium account also gets DeepSeek's saved reason under each free agent to watch."""
    from ..ai import why_notes
    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        out = waivers(session, fetch, week_view(session, fetch))
        if request.state.user["telegram"]:
            notes = why_notes(state.store)
            for p in out.get("watch", []):
                p["why"] = notes.get(p["sleeper_id"])
        return out
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@router.get("/nba-draft")
def nba_draft(league_id: str, year: int | None = Query(None, ge=1900, le=2100), state: AppState = Depends(get_state)) -> dict:
    """Research's NBA Drafts tab: one draft class (draft_class). card: the player is in this season's pool, so his card opens;
    team_now: who he plays for (None once retired or without a team); pos: his Sleeper positions, else the one he is known by. add_season: the careers stop before this season."""
    session = _session(state, league_id)
    players = session.players
    out = draft_class(state.store.root / DB_NAME, year, {pid: r.team_abbr for pid, r in players.items()})
    for p in out["picks"]:
        r = players.get(p["player_id"])
        p["card"], p["team_now"] = bool(r and r.sleeper_id), r and r.team_abbr
        p["pos"] = list(getattr(session.overrides.get(p["player_id"]), "eligibility", None) or filter(None, [p["position"]]))
    out["add_season"] = (out["through"] or "") < session.league.roster_season
    return out


@router.get("/players")
def players(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """The Research tab: every player who has played this season or is rostered, who has him and his season averages."""
    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        return league_players(session, fetch, week_view(session, fetch))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
