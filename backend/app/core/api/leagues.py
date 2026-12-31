
from __future__ import annotations

import logging
import re
from collections import Counter
from dataclasses import asdict
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status

from nba_fantasy_shared.models.league import KeeperEscalation, LeagueSettings, Manager, RosterSlotSpec
from nba_fantasy_shared.models.players import SLOT_ACCEPTS
from nba_fantasy_shared.scoring import map_sleeper_scoring

from ...auth import limited
from ..engine import roster
from ..services.app_state import AppState
from ..services.league_repository import default_managers, validate_league_id
from .deps import _session, get_state
from .schemas import SLEEPER_ID, CreateLeague, KeeperEvaluateIn, KeeperHistoryIn, ManagerPatch, SleeperApplyIn, SleeperPreviewIn, TimezoneIn

MAX_LEAGUES = 10  # per non-admin account: each league is a file on the server's disk, so a script can't fill it up

log = logging.getLogger(__name__)
router = APIRouter(prefix="/leagues", tags=["leagues"])


def _user(request: Request) -> dict:
    """The signed-in user, set by the router's auth dependency (auth.current_user)."""
    return request.state.user


def own_id(state: AppState, wanted: str, user_id: int) -> str:
    """The id a user's new league gets: `wanted` unless another user has it, then `wanted-u<user id>`, so two people can
    add the same Sleeper league without seeing or blocking each other."""
    owner = state.accounts.owner(wanted)
    if owner in (None, user_id) and (owner is not None or not state.leagues.exists(wanted)):
        return wanted
    return f"{wanted}-u{user_id}"


# Starts with a letter, digit or _ so "." / ".." can't walk the Sleeper URL (requests turns /v1/user/.. into /v1/).
SLEEPER_USERNAME = r"^[A-Za-z0-9_][A-Za-z0-9_.-]{0,39}$"


@router.get("/sleeper/find", dependencies=[Depends(limited("sleeper_find"))])
def find_sleeper_leagues(username: str = Query(..., pattern=SLEEPER_USERNAME), state: AppState = Depends(get_state)) -> dict:
    """The NBA leagues a Sleeper username is in this season, for Home's league picker: {user_id, leagues: [{league_id,
    name, status, teams}]}; 404 for an unknown username. Public Sleeper data, the same any visitor of sleeper.com sees."""
    from nba_fantasy_shared.providers.base import CallFailed

    from ... import config

    find_user, find_leagues = getattr(state.platform, "fetch_user_id", None), getattr(state.platform, "fetch_user_leagues", None)
    if not find_user or not find_leagues:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sleeper isn't available right now, try again later")
    try:
        uid = find_user(username)
        if not uid:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"No Sleeper user named {username}")
        docs = find_leagues(uid, config.DEFAULT_ROSTER_SEASON[:4])
    except CallFailed as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Sleeper unavailable, try again") from exc
    leagues = [{"league_id": str(d["league_id"]), "name": str(d.get("name") or "")[:100], "status": d.get("status"),
                "teams": d.get("total_rosters")} for d in docs if isinstance(d, dict) and re.fullmatch(r"\d{6,25}", str(d.get("league_id", "")))]
    return {"user_id": uid, "leagues": leagues}


@router.get("/sleeper/member", dependencies=[Depends(limited("sleeper_find"))])
def sleeper_member(league: str = Query(..., pattern=r"^\d{6,25}$"), name: str = Query(..., min_length=1, max_length=60),
                   state: AppState = Depends(get_state)) -> dict:
    """Whose team a name is in a Sleeper league, asked before anything is saved: {user_id, roster_id, name} of the roster
    he owns or co-owns (its owner's id, the one the league's managers carry). `name` is a username or, failing that, a
    display name in the league. 404 when he has no team there."""
    from nba_fantasy_shared.providers.base import CallFailed

    if not hasattr(state.platform, "get_json"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sleeper isn't available right now, try again later")
    try:
        users = {u["user_id"]: u.get("display_name") or "" for u in state.platform.get_json(f"league/{league}/users") or []}
        rosters = state.platform.get_json(f"league/{league}/rosters") or []
        ids = [state.platform.fetch_user_id(name) if re.match(SLEEPER_USERNAME, name) else None]
    except CallFailed as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Sleeper unavailable, try again") from exc
    if not rosters:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Sleeper league {league} not found")
    ids += [uid for uid, shown in users.items() if shown.lower() == name.lower()]
    for uid in filter(None, ids):
        for r in rosters:
            if r.get("owner_id") and uid in (r["owner_id"], *(r.get("co_owners") or [])):
                return {"user_id": r["owner_id"], "roster_id": r["roster_id"], "name": users.get(r["owner_id"]) or name}
    raise HTTPException(status.HTTP_404_NOT_FOUND, f'No manager "{name}" in that league. Use your Sleeper username or display name.')


@router.get("")
def list_leagues(request: Request, state: AppState = Depends(get_state)) -> list[dict]:
    """List the signed-in user's leagues (id, name, status); the demo account's is DEMO_LEAGUE_ID."""
    from ...auth import demo_league, is_demo

    user = _user(request)
    return state.list_leagues([demo_league()] if is_demo(user) else state.accounts.owned(user["id"]))


@router.post("", status_code=status.HTTP_201_CREATED)
def create_league(body: CreateLeague, request: Request, state: AppState = Depends(get_state)) -> dict:
    """Create a league owned by the signed-in user (optionally with settings and managers); 201. The id may come back with a
    `-u<user id>` suffix when someone else already uses it (own_id)."""
    try:
        validate_league_id(body.league_id)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    user = _user(request)
    uid = user["id"]
    lid, owned = own_id(state, body.league_id, uid), state.accounts.owned(uid)
    if not user["admin"] and lid not in owned and len(owned) >= MAX_LEAGUES:   # re-adding one you have: "already exists"
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"You can have up to {MAX_LEAGUES} leagues: delete one first")
    if body.settings is not None:
        league = body.settings.model_copy(update={"league_id": lid, "name": body.name})
    else:
        base = {"league_id": lid, "name": body.name, "roster_season": state.roster_season, "stats_season": state.stats_season}
        try:
            league = LeagueSettings(**base, **({"timezone": body.timezone} if body.timezone else {}))
        except ValueError:
            league = LeagueSettings(**base)   # an unknown zone keeps the default
    try:
        session = state.create_league(league, body.managers)
    except FileExistsError:
        raise HTTPException(status.HTTP_409_CONFLICT, f"league {lid} already exists")
    state.accounts.own(lid, uid)
    return session.to_export().model_dump(mode="json")


@router.post("/timezone")
def set_timezone(body: TimezoneIn, request: Request, state: AppState = Depends(get_state)) -> dict:
    """Put every league the signed-in user owns on this time zone (theirs: Settings > Time zone, or their device's).
    Returns the ids of the leagues that changed."""
    from ...auth import known_zone

    try:
        zone = known_zone(body.timezone)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    mine = set(state.leagues.list_ids()) & set(state.accounts.owned(_user(request)["id"]))
    return {"changed": [lid for lid in sorted(mine) if state.set_timezone(lid, zone)]}


@router.get("/{league_id}")
def get_league(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """A league's document."""
    return _session(state, league_id).to_export().model_dump(mode="json")


def _only_used_by(state: AppState, league_id: str) -> set[str]:
    used: dict[bool, set[str]] = {True: set(), False: set()}
    for lid in state.leagues.list_ids():
        try:
            league = state.leagues.load(lid).league
        except Exception:
            return set()
        used[lid == league_id] |= {league.sleeper_league_id, *league.sleeper_history_league_ids} - {None, ""}
    return used[True] - used[False]


def remove_league(state: AppState, league_id: str) -> None:
    """Delete everything kept for a league: its file, export copies, lock answers, watched players and owner."""
    from ...lockin.service import forget_league
    from ..services.sleeper_league import forget_sleeper_leagues

    unused = _only_used_by(state, league_id)
    state.delete_league(league_id)
    for f in state.store.path("exports").glob(f"{league_id}_*.json"):
        f.unlink()
    forget_league(state.store, league_id)
    forget_sleeper_leagues(state.store, unused)
    state.accounts.disown(league_id)


@router.delete("/{league_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_league(league_id: str, state: AppState = Depends(get_state)) -> None:
    """Delete a league; 204."""
    _session(state, league_id)
    remove_league(state, league_id)


@router.get("/{league_id}/settings")
def get_settings(league_id: str, state: AppState = Depends(get_state)) -> LeagueSettings:
    """A league's settings."""
    return _session(state, league_id).league


@router.put("/{league_id}/settings")
def put_settings(league_id: str, body: LeagueSettings, state: AppState = Depends(get_state)) -> LeagueSettings:
    """Replace a league's settings (validated; valuations recompute when scoring changed). The Sleeper ids must be
    numbers (they go into Sleeper URLs). The time zone isn't changed here but by set_timezone, so a form opened before
    it changed can't put the old one back."""
    now = _session(state, league_id).league
    body = body.model_copy(update={"timezone": now.timezone, "waiver_timezone": now.waiver_timezone})
    if any(not re.fullmatch(SLEEPER_ID, i) for i in [body.sleeper_league_id or "0", *body.sleeper_history_league_ids]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Sleeper league ids are numbers")
    try:
        session = state.replace_league_settings(league_id, body)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return session.league


@router.get("/{league_id}/managers")
def get_managers(league_id: str, state: AppState = Depends(get_state)) -> list[Manager]:
    """A league's managers."""
    return _session(state, league_id).managers


@router.put("/{league_id}/managers")
def put_managers(league_id: str, body: list[Manager], state: AppState = Depends(get_state)) -> list[Manager]:
    """Replace the league's managers (draft setup only)."""
    session = _session(state, league_id)
    if session.draft.status != "setup":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can only change who's in the league before the draft starts")
    if sum(1 for m in body if m.is_user) != 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick which manager is you")
    if len({m.manager_id for m in body}) != len(body):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "manager ids must be unique")
    session.managers = list(body)
    session.draft.nomination_order = [m.manager_id for m in body]
    session.invalidate()
    state.save_session(league_id)
    return session.managers


@router.post("/{league_id}/sleeper/managers")
def load_managers_from_sleeper(league_id: str, state: AppState = Depends(get_state)) -> list[Manager]:
    """Replace the managers with this season's Sleeper rosters (setup only; needs a data pull for the league)."""
    from ..services.sleeper_league import managers_from_sleeper

    session = _session(state, league_id)
    if session.draft.status != "setup":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You can only change who's in the league before the draft starts")
    if not session.sleeper_details:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Import this league from Sleeper on the Home tab first")
    session.managers = managers_from_sleeper(session.sleeper_details, session.managers)
    session.draft.nomination_order = [m.manager_id for m in session.managers]
    session.invalidate()
    state.save_session(league_id)
    return session.managers


@router.patch("/{league_id}/managers/{manager_id}")
def patch_manager(league_id: str, manager_id: str, body: ManagerPatch, state: AppState = Depends(get_state)) -> Manager:
    """Patch one manager (name, is-you, budget, behaviour, Sleeper ids); marking one as you un-marks the others."""
    session = _session(state, league_id)
    target = next((m for m in session.managers if m.manager_id == manager_id), None)
    if target is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"unknown manager {manager_id}")
    changes = body.model_dump(exclude_none=True)
    if changes.get("is_user"):
        for m in session.managers:
            m.is_user = False
    for key, value in changes.items():
        setattr(target, key, value if key != "behavior" else body.behavior)
    session.invalidate()
    state.save_session(league_id)
    return target


@router.get("/{league_id}/keepers/history")
def get_keeper_history(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """The league's keeper history."""
    session = _session(state, league_id)
    return {"records": [r.model_dump(mode="json") for r in session.keeper_history.records]}


@router.put("/{league_id}/keepers/history")
def put_keeper_history(league_id: str, body: KeeperHistoryIn, state: AppState = Depends(get_state)) -> dict:
    """Replace the league's keeper history."""
    session = _session(state, league_id)
    per_season_manager = Counter((r.season, r.manager_id) for r in body.records)
    over = [k for k, n in per_season_manager.items() if n > session.league.keeper.max_per_manager]
    if over:
        raise HTTPException(status.HTTP_400_BAD_REQUEST,
                            f"Each manager can have at most {session.league.keeper.max_per_manager} keeper(s) a season")
    session.keeper_history.records = list(body.records)
    state.save_session(league_id)
    return {"records": [r.model_dump(mode="json") for r in session.keeper_history.records]}


@router.post("/{league_id}/keepers/evaluate")
def evaluate_keepers_route(league_id: str, body: KeeperEvaluateIn, state: AppState = Depends(get_state)) -> list[dict]:
    """Evaluate keeper candidates: this year's price under the escalation rule and a keep / let-go verdict for each."""
    from ..engine.draft_state import DraftError
    from ..engine.keepers import KeeperCandidate, evaluate_keepers

    session = _session(state, league_id)
    candidates = [KeeperCandidate(c.manager_id, c.player_id, c.last_price, c.keeper_price) for c in body.candidates]
    try:
        return [asdict(e) for e in evaluate_keepers(session, candidates)]
    except DraftError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


def _sleeper_league(state: AppState, sleeper_league_id: str):
    """Fetch an NBA Sleeper league through the provider (503 without one, 404 when missing, 400 when it isn't NBA)."""
    if state.platform is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sleeper isn't available right now, try again later")
    league = state.platform.fetch_league(sleeper_league_id)
    if league is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Sleeper league {sleeper_league_id} not found")
    if league.sport != "nba":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"Sleeper league {sleeper_league_id} isn't an NBA league")
    return league


def _sleeper_positions(league) -> list[str]:
    """roster_positions plus IR: Sleeper keeps IR slots in settings.reserve_slots, not in roster_positions."""
    positions = list(league.roster_positions)
    if "IR" not in positions:
        positions += ["IR"] * int(league.settings.get("reserve_slots") or 0)
    return positions


def _roster_specs(positions: list[str]) -> tuple[list[RosterSlotSpec], list[str]]:
    """Count roster positions into RosterSlotSpecs; returns (specs, positions the app doesn't know)."""
    counts = Counter(positions)
    specs, unknown = [], []
    for slot, n in counts.items():
        if slot in SLOT_ACCEPTS:
            specs.append(RosterSlotSpec(slot=slot, count=n))
        else:
            unknown.append(slot)
    return specs, unknown


# Bump when the Sleeper import learns something new: every league linked to Sleeper is brought up to date once at the
# next server start (upgrade_leagues), so leagues added before the change get it too. 1: missed shots / FTA / 3PA /
# OREB / DREB / fouls in scoring, the auction budget, the waiver schedule (2026-11-30). 2: keeper prices and the keeper
# price rule (2026-12-12).
SLEEPER_IMPORT_VERSION = 2
RESYNC_FIELDS = ["scoring", "budget", "waivers"]
PACIFIC = ZoneInfo("America/Los_Angeles")


def sleeper_waiver_schedule(settings: dict, tz: ZoneInfo, today: date | None = None) -> tuple[list[int], int] | None:
    """(waiver days, Mon = 0, and hour) in the league's time zone from Sleeper's daily-waiver settings; None when daily
    waivers are off or unreadable. daily_waivers_days holds one 2-bit group per weekday, Sunday in the lowest two bits up
    to Monday in the highest, 1 = waivers run that day; daily_waivers_hour is the hour in Pacific time. Decoded 2026-11-30
    from two leagues with known schedules: 5802 = Mon + Tue and 10917 = Sat + Sun, both at 0 = 2 AM Central (every
    processed claim in both had a 00:00 PT timestamp)."""
    mask, hour = settings.get("daily_waivers_days"), settings.get("daily_waivers_hour")
    if not settings.get("daily_waivers") or mask is None or hour is None or not 0 <= int(hour) <= 23:
        return None
    days_pt = [6 - i for i in range(7) if (int(mask) >> (2 * i)) & 3 == 1]
    if not days_pt:
        return None
    today = today or date.today()
    monday = today - timedelta(days=today.weekday())   # this week, so daylight saving matches now
    runs = [datetime.combine(monday + timedelta(days=d), time(int(hour)), PACIFIC).astimezone(tz) for d in days_pt]
    return sorted({r.weekday() for r in runs}), runs[0].hour


def _draft_budget(state: AppState, league) -> int | None:
    """The auction budget of the league's Sleeper draft (draft.settings.budget, 200 in a real league 2026-11-30); None
    for a snake draft or when it can't be read."""
    get = getattr(state.platform, "get_json", None)
    draft = get(f"draft/{league.draft_id}") if get and league.draft_id else None
    budget = ((draft or {}).get("settings") or {}).get("budget")
    return int(budget) if (draft or {}).get("type") == "auction" and budget else None


def _diffs(session, league, mapping, budget: int | None = None) -> list[dict]:
    """Compare the league's current settings with a Sleeper league: name, scoring, roster slots, manager count and keeper limit; one entry per difference."""
    diffs: list[dict] = []
    current = session.league
    if league.name and league.name != current.name:
        diffs.append({"field": "name", "current": current.name, "sleeper": league.name})
    for key, cur_val in current.scoring.base.model_dump().items():
        new_val = getattr(mapping.settings.base, key)
        if new_val != cur_val:
            diffs.append({"field": f"scoring.base.{key}", "current": cur_val, "sleeper": new_val})
    cur_rules = {r.id: r for r in current.scoring.bonuses}
    new_rules = {r.id: r for r in mapping.settings.bonuses}
    for rule_id in sorted(set(cur_rules) | set(new_rules)):
        c, n = cur_rules.get(rule_id), new_rules.get(rule_id)
        if (c.bonus if c else None) != (n.bonus if n else None) or (c.threshold if c else None) != (n.threshold if n else None):
            diffs.append({"field": f"scoring.bonus.{rule_id}", "current": c.model_dump() if c else None,
                          "sleeper": n.model_dump() if n else None})
    specs, unknown = _roster_specs(_sleeper_positions(league))
    if {s.slot: s.count for s in specs} != roster.slot_capacity(current):
        diffs.append({"field": "roster_slots", "current": roster.slot_capacity(current),
                      "sleeper": {s.slot: s.count for s in specs}})
    if league.total_rosters and league.total_rosters != len(session.managers):
        diffs.append({"field": "num_managers", "current": len(session.managers), "sleeper": league.total_rosters})
    waivers = sleeper_waiver_schedule(league.settings, ZoneInfo(current.waiver_timezone or current.timezone))
    if waivers and waivers != (current.waiver_days, current.waiver_hour):
        diffs.append({"field": "waivers", "current": [current.waiver_days, current.waiver_hour], "sleeper": list(waivers)})
    if budget and budget != current.budget_per_manager:
        diffs.append({"field": "budget_per_manager", "current": current.budget_per_manager, "sleeper": budget})
    max_keepers = league.settings.get("max_keepers")
    if max_keepers is not None and int(max_keepers) != current.keeper.max_per_manager:
        diffs.append({"field": "keepers.max_per_manager", "current": current.keeper.max_per_manager, "sleeper": int(max_keepers)})
    return diffs


@router.post("/{league_id}/sleeper/preview")
def sleeper_preview(league_id: str, body: SleeperPreviewIn, state: AppState = Depends(get_state)) -> dict:
    """Preview what applying a Sleeper league would change (differences and scoring-map warnings)."""
    session = _session(state, league_id)
    league = _sleeper_league(state, body.sleeper_league_id)
    mapping = map_sleeper_scoring(league.scoring_settings)
    return {
        "league": league.model_dump(mode="json"),
        "scoring_map": {**asdict(mapping), "settings": mapping.settings.model_dump(mode="json")},
        "diffs": _diffs(session, league, mapping, _draft_budget(state, league)),
    }


@router.post("/{league_id}/sleeper/apply")
def sleeper_apply(league_id: str, body: SleeperApplyIn, state: AppState = Depends(get_state)) -> LeagueSettings:
    """Apply the chosen Sleeper fields to the league and return the new settings."""
    session = _session(state, league_id)
    league = _sleeper_league(state, body.sleeper_league_id)
    new = _applied(session, league, body.sleeper_league_id, body.apply, _draft_budget(state, league) if "budget" in body.apply else None)
    if set(RESYNC_FIELDS) <= set(body.apply):
        new.sleeper_import_version = SLEEPER_IMPORT_VERSION
    try:
        state.replace_league_settings(league_id, new)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return session.league


def _applied(session, league, sleeper_league_id: str, fields: list[str], budget: int | None = None) -> LeagueSettings:
    """A copy of the league settings with the chosen Sleeper fields applied (managers changed in place). `budget`: the
    Sleeper draft's auction budget, for "budget" (every manager's too while the draft is in setup)."""
    mapping = map_sleeper_scoring(league.scoring_settings)
    new = session.league.model_copy(deep=True)
    new.sleeper_league_id = sleeper_league_id
    for field in fields:
        if field == "name" and league.name:
            new.name = league.name
        elif field == "scoring":
            new.scoring = mapping.settings
        elif field == "roster_slots":
            specs, unknown = _roster_specs(_sleeper_positions(league))
            if unknown:
                raise HTTPException(status.HTTP_400_BAD_REQUEST, f"unknown roster positions from Sleeper: {unknown}")
            new.roster_slots = specs
        elif field == "num_managers":
            if session.draft.status != "setup":
                raise HTTPException(status.HTTP_400_BAD_REQUEST, "cannot change the manager count once the draft started")
            target = league.total_rosters
            managers = list(session.managers)
            if target > len(managers):
                extra = default_managers(target, new.budget_per_manager)[len(managers):]
                managers.extend(extra)
            elif target < len(managers):
                managers = managers[:target]
                if not any(m.is_user for m in managers):
                    managers[0].is_user = True
            session.managers = managers
            session.draft.nomination_order = [m.manager_id for m in managers]
        elif field == "waivers" and (waivers := sleeper_waiver_schedule(league.settings, ZoneInfo(new.waiver_timezone or new.timezone))):
            new.waiver_days, new.waiver_hour = waivers
        elif field == "budget" and budget:
            new.budget_per_manager = budget
            if session.draft.status == "setup":
                for m in session.managers:
                    m.budget_total = budget
        elif field == "keepers":
            max_keepers = league.settings.get("max_keepers")
            if max_keepers is not None:
                new.keeper.max_per_manager = int(max_keepers)
                new.keeper.enabled = int(max_keepers) > 0
    return new


@router.post("/{league_id}/sleeper/sync", dependencies=[Depends(limited("sleeper_sync"))])
def sleeper_sync(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """The one-click pre-draft sync: download the linked Sleeper league (and history leagues), refresh projections,
    then (before the draft) take over its managers and rules. Returns what changed in plain words."""
    from datetime import datetime, timezone

    from nba_fantasy_shared.providers.base import CallFailed

    from ... import config
    from ..services.sleeper_changelog import load_changelog
    from ..services.sleeper_league import current_keepers, load_details, managers_from_sleeper, pull_details, write_profiles

    session = _session(state, league_id)
    sid = session.league.sleeper_league_id
    if state.platform is None or not hasattr(state.platform, "get_json"):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Sleeper isn't available right now, try again later")
    if not sid:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Import this league from Sleeper on the Home tab first")
    changes: list[str] = []
    log_before = {e["id"] for e in load_changelog(state.store, sid)}
    try:
        details = pull_details(state.platform, state.store, sid)
        for hid in session.league.sleeper_history_league_ids:
            if load_details(state.store, hid) is None:
                pull_details(state.platform, state.store, hid)
    except CallFailed as exc:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Sleeper isn't answering, try again in a minute") from exc
    write_profiles(state.store)
    try:
        proj = state.platform.fetch_projections(session.league.roster_season)
        state.store.write_json(config.projections_rel(session.league.roster_season),
                               {"pulled_at": datetime.now(timezone.utc).isoformat(), "projections": proj}, indent=None)
        state.load_pool()
    except (CallFailed, ValueError, AttributeError) as exc:
        log.warning("projections not refreshed: %s", exc)
        changes.append("couldn't get new projections, the old ones stay")
    session = _session(state, league_id)

    if session.draft.status == "setup":
        before = {m.manager_id: m.name for m in session.managers}
        session.managers = managers_from_sleeper(details, session.managers)
        session.draft.nomination_order = [m.manager_id for m in session.managers]
        for m in session.managers:
            if before.get(m.manager_id) != m.name:
                changes.append(f"{m.name} replaced {before[m.manager_id]}" if m.manager_id in before else f"{m.name} added")
        league = _sleeper_league(state, sid)
        rule_diffs = [d for d in _diffs(session, league, map_sleeper_scoring(league.scoring_settings)) if d["field"] != "name"]
        for d in rule_diffs:
            changes.append(_describe(d))
        try:
            state.replace_league_settings(league_id, _applied(session, league, sid, ["scoring", "roster_slots", "keepers"]))
        except ValueError as exc:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
        session.invalidate()
        state.save_session(league_id)
    else:
        changes.append("draft already started: managers and rules were left as they are")

    session.sleeper_details = details
    if learned := _learn_keepers(session):
        changes += learned
        state.save_session(league_id)
    old_name = session.league.name
    if renamed := state.sync_league_name(league_id):
        changes.append(f"league name: {old_name} → {renamed}")
    keepers = current_keepers(session.sleeper_details, session.managers, session.players, session.league.keeper.escalation)
    new_log = [e for e in load_changelog(state.store, sid) if e["id"] not in log_before]
    return {"changes": changes or ["managers and rules already match Sleeper"], "keepers_set": len(keepers),
            "changelog_new": new_log, "synced_at": details.get("pulled_at")}


def _learn_keepers(session) -> list[str]:
    """Take the league's keepers and their prices from Sleeper (over anything typed in for those seasons), and the keeper
    price rule they follow unless the rule was already changed by hand. Returns what changed."""
    from ..services.sleeper_league import infer_escalation, keeper_records

    changes: list[str] = []
    records = keeper_records(session.sleeper_details, session.managers, session.players)
    seasons = {r.season for r in records}
    merged = [r for r in session.keeper_history.records if r.season not in seasons] + records
    if merged != session.keeper_history.records:
        session.keeper_history.records = merged
        changes.append(f"{len(records)} keepers and their prices taken from Sleeper")
    rule = infer_escalation(session.sleeper_details)
    if rule and session.league.keeper.escalation == KeeperEscalation() != rule:
        session.league.keeper.escalation = rule
        changes.append(f"keeper price rule: {rule.describe()}")
    if changes:
        session.invalidate()
    return changes


def upgrade_leagues(state: AppState) -> dict[str, list[str]]:
    """Bring every Sleeper-linked league imported by an older SLEEPER_IMPORT_VERSION up to date: re-apply the
    RESYNC_FIELDS from Sleeper (Sleeper's settings are the truth, as a pre-draft sync already treats them) and record the
    version, so it happens once per league. A league Sleeper can't answer for stays as it is and is retried next start.
    Returns league id -> what changed."""
    done: dict[str, list[str]] = {}
    for lid in state.leagues.list_ids():
        try:
            session = state.get_session(lid)
            sid = session.league.sleeper_league_id
            if not sid or session.league.sleeper_import_version >= SLEEPER_IMPORT_VERSION:
                continue
            league = state.platform.fetch_league(sid) if hasattr(state.platform, "fetch_league") else None
            if league is None:
                continue
            budget = _draft_budget(state, league)
            changes = [_describe(d) for d in _diffs(session, league, map_sleeper_scoring(league.scoring_settings), budget)
                       if d["field"].startswith("scoring") or d["field"] in ("waivers", "budget_per_manager")]
            new = _applied(session, league, sid, RESYNC_FIELDS, budget)
            new.sleeper_import_version = SLEEPER_IMPORT_VERSION
            session = state.replace_league_settings(lid, new)
            changes += _learn_keepers(session)
            state.save_session(lid)
            done[lid] = changes
            log.info("league %s brought up to Sleeper import v%s: %s", lid, SLEEPER_IMPORT_VERSION, "; ".join(changes) or "no changes")
        except Exception:   # one bad league must not stop the others (or the server)
            log.exception("upgrading league %s failed", lid)
    return done


def _describe(d: dict) -> str:
    """A one-line description of a settings difference for the activity log."""
    field, cur, new = d["field"], d["current"], d["sleeper"]
    if field == "roster_slots":
        fmt = lambda c: " ".join(f"{k}×{v}" for k, v in (c or {}).items() if v)
        return f"roster: {fmt(cur)} → {fmt(new)}"
    if field.startswith("scoring.bonus."):
        bonus = lambda r: f"+{r['bonus']:g}" if r else "none"
        return f"bonus {field.rsplit('.', 1)[1].replace('_', ' ')}: {bonus(cur)} → {bonus(new)}"
    if field.startswith("scoring.base."):
        return f"scoring {field.rsplit('.', 1)[1]}: {cur:g} → {new:g}"
    if field == "keepers.max_per_manager":
        return f"keeper limit: {cur} → {new}"
    if field == "waivers":
        def days(w) -> str:
            """[days, hour] as "Mon+Tue 2:00"."""
            return "+".join("Mon Tue Wed Thu Fri Sat Sun".split()[d] for d in w[0]) + f" {w[1]}:00"

        return f"waivers: {days(cur)} → {days(new)}"
    if field == "budget_per_manager":
        return f"auction budget: ${cur} → ${new}"
    return f"{field.replace('_', ' ')}: {cur} → {new}"


@router.get("/{league_id}/sleeper/changelog")
def sleeper_changelog(league_id: str, state: AppState = Depends(get_state)) -> list[dict]:
    """The league's Sleeper activity log (trades, waivers, keepers, rule changes)."""
    from ..services.sleeper_changelog import load_changelog

    return load_changelog(state.store, _session(state, league_id).league.sleeper_league_id)


@router.post("/{league_id}/export")
def export_league(league_id: str, state: AppState = Depends(get_state)) -> dict:
    """Write the versioned export document to the data directory and return it with its path."""
    _session(state, league_id)
    rel, doc = state.export_league(league_id)
    return {"path": str(state.store.path(rel)), "relative_path": rel, "document": doc.model_dump(mode="json")}
