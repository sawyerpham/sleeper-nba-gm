"""Sleeper league details: managers, this year's keepers, past auctions, and the live draft's picks.

Everything here is read-only public Sleeper data (no login; league members are not notified).
pull_details() follows previous_league_id back up to MAX_SEASONS and caches
  cache/sleeper_details_<id>.json = {pulled_at, seasons: [{league, users, rosters, draft, picks}, ...]}  (newest first)
"""

from __future__ import annotations

import logging
import math
from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any, Mapping

from nba_fantasy_shared.models.draft import KeeperCost, KeeperRecord
from nba_fantasy_shared.models.league import KeeperEscalation, Manager
from nba_fantasy_shared.models.players import PlayerRecord
from nba_fantasy_shared.providers.base import as_int
from nba_fantasy_shared.providers.sleeper_provider import sleeper_season_to_roster_season
from nba_fantasy_shared.storage import JsonStore

log = logging.getLogger(__name__)

MAX_SEASONS = 3


def details_rel(sleeper_league_id: str) -> str:
    """Relative path of the cached details for a Sleeper league."""
    return f"cache/sleeper_details_{sleeper_league_id}.json"


def pull_details(platform: Any, store: JsonStore, sleeper_league_id: str) -> dict:
    """Download a Sleeper league's details and its previous seasons (up to MAX_SEASONS): users, rosters, draft and picks, plus draft ADP; cache and return them."""
    seasons: list[dict] = []
    league_id: str | None = sleeper_league_id
    while league_id and league_id != "0" and len(seasons) < MAX_SEASONS:
        league = platform.get_json(f"league/{league_id}")
        if not league:
            break
        draft_id = league.get("draft_id")
        draft = platform.get_json(f"draft/{draft_id}") if draft_id else None
        picks = (platform.get_json(f"draft/{draft_id}/picks") or []) if draft_id else []
        seasons.append({
            "league": league,
            "users": platform.get_json(f"league/{league_id}/users") or [],
            "rosters": platform.get_json(f"league/{league_id}/rosters") or [],
            "draft": draft,
            "picks": picks,
            "adp": _draft_adp(platform, league, draft, picks),
        })
        league_id = league.get("previous_league_id")
    old = load_details(store, sleeper_league_id)
    # A past season's pickups can't change any more: read once, then taken from the last pull.
    known = {s["league"]["league_id"]: s["pickups"] for s in (old or {}).get("seasons", [])[1:] if "pickups" in s}
    for s in seasons[1:]:
        past_id = s["league"]["league_id"]
        s["pickups"] = known[past_id] if past_id in known else pickup_prices(_season_transactions(platform, past_id))
    doc = {"pulled_at": datetime.now(timezone.utc).isoformat(), "seasons": seasons}
    if seasons:
        from .sleeper_changelog import fetch_transactions, update_changelog

        txs = fetch_transactions(platform, seasons[0]["league"]["league_id"])
        update_changelog(store, sleeper_league_id, old, doc, txs)
    store.write_json(details_rel(sleeper_league_id), doc, indent=None)
    log.info("Sleeper league %s: %d season(s) cached", sleeper_league_id, len(seasons))
    return doc


def _season_transactions(platform: Any, league_id: str) -> list[dict]:
    """Every transaction of a finished season (Sleeper serves them one week at a time)."""
    from .sleeper_changelog import MAX_TX_WEEKS

    return [t for leg in range(1, MAX_TX_WEEKS + 1) for t in platform.get_json(f"league/{league_id}/transactions/{leg}") or []]


def pickup_prices(transactions: list[dict]) -> dict[str, int]:
    """Sleeper player id -> what his latest pickup cost: the winning bid of a waiver claim (`settings.waiver_bid`:
    1 and 6 seen on real claims, 2026-11-14), 0 for a free-agent add. Trades move a player without changing his price.
    The league prices a keeper who wasn't bought at auction at his FAAB bid."""
    out: dict[str, int] = {}
    for t in sorted(transactions, key=lambda t: t.get("status_updated") or 0):
        if t.get("status") != "complete" or t.get("type") not in ("waiver", "free_agent"):
            continue
        bid = as_int((t.get("settings") or {}).get("waiver_bid")) or 0 if t["type"] == "waiver" else 0
        for sid in t.get("adds") or {}:
            out[str(sid)] = bid
    return out


def _draft_adp(platform: Any, league: dict, draft: dict | None, picks: list[dict]) -> dict[str, float]:
    """For snake drafts: Sleeper's average draft position that season for each drafted player, so a profile can
    say whether a manager reaches. Dynasty leagues use dynasty ADP. Empty for auctions (prices say more)."""
    if not picks or (draft or {}).get("type") == "auction" or not hasattr(platform, "base_url"):
        return {}
    host = platform.base_url.rsplit("/v1", 1)[0]
    try:
        rows = platform.get_json(f"{host}/projections/nba/{league.get('season')}?season_type=regular") or []
    except Exception:
        return {}
    key = "adp_dynasty" if (league.get("settings") or {}).get("type") == 2 else "adp_std"
    picked = {str(p.get("player_id")) for p in picks}
    return {str(r["player_id"]): float(r["stats"][key]) for r in rows
            if str(r.get("player_id")) in picked and (r.get("stats") or {}).get(key)}


def load_details(store: JsonStore, sleeper_league_id: str | None) -> dict | None:
    """Load the cached details (None when missing)."""
    if not sleeper_league_id or not store.exists(details_rel(sleeper_league_id)):
        return None
    return store.read_json(details_rel(sleeper_league_id))


def _amount(pick: dict) -> int:
    """A pick's auction amount (0 when missing or invalid)."""
    try:
        return int((pick.get("metadata") or {}).get("amount") or 0)
    except (TypeError, ValueError):
        return 0


def last_auction(details: dict | None) -> dict | None:
    """The most recent completed auction (usually last season)."""
    for season in (details or {}).get("seasons", []):
        draft = season.get("draft") or {}
        if draft.get("type") == "auction" and draft.get("status") == "complete" and season.get("picks"):
            return season
    return None


def tendencies(details: dict | None) -> dict[str, dict]:
    """Per Sleeper user id, how they spent in the last completed auction. top3_share = his three biggest buys as a
    share of what he spent there (not of the budget: a manager who kept players had less to spend at auction, and
    against the full budget he would read as spreading his money)."""
    season = last_auction(details)
    if season is None:
        return {}
    budget = int((season["draft"].get("settings") or {}).get("budget") or 200)
    by_user: dict[str, list[tuple[int, str]]] = {}
    for p in season["picks"]:
        meta = p.get("metadata") or {}
        by_user.setdefault(p.get("picked_by") or "", []).append((_amount(p), f"{meta.get('first_name', '')} {meta.get('last_name', '')}".strip()))
    shares = {}
    for uid, buys in by_user.items():
        buys.sort(reverse=True)
        spent = sum(a for a, _ in buys) or budget
        shares[uid] = sum(a for a, _ in buys[:3]) / spent if spent else 0.0
    median = sorted(shares.values())[len(shares) // 2] if shares else 0.0
    out = {}
    for uid, buys in by_user.items():
        share = shares[uid]
        style = "star chaser" if share >= median + 0.07 else "spreads money" if share <= median - 0.07 else "typical"
        out[uid] = {
            "season": season["league"].get("season"),
            "top_buys": [{"name": n, "price": a} for a, n in buys[:3]],
            "top3_share": round(share, 2),
            "max_price": buys[0][0] if buys else 0,
            "dollar_picks": sum(1 for a, _ in buys if a <= 1),
            "style": style,
        }
    return out


FAVORITE_TEAM_MIN = 5


def draft_habits(all_details: list[dict]) -> dict[str, dict]:
    """Per Sleeper user, across every draft in every given league (auction or snake): favourite NBA teams,
    young/veteran lean of their early picks, and every Sleeper player id they have drafted (with where)."""
    teams: dict[str, Counter] = defaultdict(Counter)
    early_exp: dict[str, list[int]] = defaultdict(list)
    early_pos: dict[str, Counter] = defaultdict(Counter)
    reach: dict[str, list[float]] = defaultdict(list)
    drafted: dict[str, dict[str, str]] = defaultdict(dict)
    names: dict[str, str] = {}
    times: dict[str, Counter] = defaultdict(Counter)
    for details in all_details:
        for season in (details or {}).get("seasons", []):
            draft = season.get("draft") or {}
            kind = {2: "dynasty ", 1: "keeper "}.get((season["league"].get("settings") or {}).get("type"), "")
            year = season["league"].get("season")
            picks = season.get("picks") or []
            adp = season.get("adp") or {}
            by_user: dict[str, list[dict]] = defaultdict(list)
            for p in picks:
                by_user[p.get("picked_by") or ""].append(p)
            for uid, ps in by_user.items():
                if draft.get("type") == "auction":
                    ps = sorted(ps, key=lambda p: -_amount(p))
                    how = lambda p: f"paid ${_amount(p)} in the {year} {kind}auction"
                else:
                    ps = sorted(ps, key=lambda p: p.get("pick_no") or 0)
                    how = lambda p: f"took him in round {p.get('round')} of the {year} {kind}draft"
                for i, p in enumerate(ps):
                    meta = p.get("metadata") or {}
                    sid = str(p.get("player_id"))
                    names[sid] = f"{meta.get('first_name', '')} {meta.get('last_name', '')}".strip() or sid
                    times[uid][sid] += 1
                    if meta.get("team"):
                        teams[uid][meta["team"]] += 1
                    if i < 6:
                        try:
                            early_exp[uid].append(int(meta.get("years_exp") or 0))
                        except ValueError:
                            pass
                        if meta.get("position"):
                            early_pos[uid][meta["position"]] += 1
                        if sid in adp and p.get("pick_no"):
                            reach[uid].append(adp[sid] - p["pick_no"])
                    drafted[uid].setdefault(sid, how(p))
    out = {}
    for uid in set(teams) | set(drafted):
        exp = early_exp.get(uid) or []
        avg = sum(exp) / len(exp) if exp else None
        r = reach.get(uid) or []
        avg_reach = sum(r) / len(r) if r else None
        out[uid] = {
            "favorite_teams": [t for t, n in teams[uid].most_common() if n >= FAVORITE_TEAM_MIN],
            "team_counts": dict(teams[uid].most_common(5)),
            "lean": None if avg is None else "young players" if avg <= 3.5 else "veterans" if avg >= 8 else None,
            "early_years_exp": round(avg, 1) if avg is not None else None,
            "early_positions": dict(early_pos[uid].most_common()),
            "reach": round(avg_reach, 1) if avg_reach is not None else None,
            "reach_style": None if avg_reach is None else "reaches early" if avg_reach >= 3 else "waits for value" if avg_reach <= -3 else None,
            "repeat_players": sorted(names[s] for s, n in times[uid].items() if n >= 2),
            "drafted": drafted[uid],
            "drafted_names": {s: names[s] for s in drafted[uid]},
        }
    return out


PROFILES_REL = "manager_profiles.json"


def write_profiles(store: JsonStore) -> dict:
    """data/manager_profiles.json: one entry per Sleeper username with their traits from every cached Sleeper
    league (auctions and snake drafts). Rebuilt on every pull; the 'notes' field is yours and is kept."""
    all_details = [store.read_json(f"cache/{p.name}") for p in sorted((store.root / "cache").glob("sleeper_details_*.json"))]
    habits = draft_habits(all_details)
    old = store.read_json(PROFILES_REL)["managers"] if store.exists(PROFILES_REL) else {}
    old_notes = {v.get("user_id"): v.get("notes", "") for v in old.values()}
    users: dict[str, str] = {}
    leagues: dict[str, list[str]] = defaultdict(list)
    auctions: dict[str, list[dict]] = defaultdict(list)
    sources = []
    for details in all_details:
        for season in details.get("seasons", []):
            lg, draft = season["league"], season.get("draft") or {}
            kind = {2: "dynasty", 1: "keeper", 0: "redraft"}.get((lg.get("settings") or {}).get("type"), "")
            label = f"{lg.get('season')} {lg.get('name')} ({kind} {draft.get('type') or 'no draft'})"
            sources.append({"league_id": lg.get("league_id"), "label": label, "picks": len(season.get("picks") or [])})
            for u in season.get("users", []):
                users.setdefault(u["user_id"], u.get("display_name") or u["user_id"])
                leagues[u["user_id"]].append(label)
            if draft.get("type") == "auction" and draft.get("status") == "complete":
                for uid, t in tendencies({"seasons": [season]}).items():
                    auctions[uid].append({"league": label, **t})
    managers = {}
    for uid, name in sorted(users.items(), key=lambda kv: kv[1].lower()):
        h = habits.get(uid, {})
        managers[name] = {
            "user_id": uid,
            "leagues": leagues[uid],
            "auctions": auctions.get(uid, []),
            "favorite_teams": h.get("favorite_teams", []),
            "team_counts": h.get("team_counts", {}),
            "lean": h.get("lean"),
            "early_years_exp": h.get("early_years_exp"),
            "early_positions": h.get("early_positions", {}),
            "reach": h.get("reach"),
            "reach_style": h.get("reach_style"),
            "repeat_players": h.get("repeat_players", []),
            "drafted": [{"player": h["drafted_names"][s], "how": how} for s, how in h.get("drafted", {}).items()],
            "notes": old_notes.get(uid, ""),
        }
    doc = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "about": "Built from Sleeper drafts on every data pull. Edit only 'notes'; everything else is regenerated. "
                 "reach = average (Sleeper ADP minus pick number) over each manager's first 6 snake picks: + takes players "
                 "earlier than usual. Auction style is relative to that league (star chaser / typical / spreads money).",
        "sources": sources,
        "managers": managers,
    }
    store.write_json(PROFILES_REL, doc)
    return doc


def manager_tendency(details: dict | None, manager: Manager) -> dict | None:
    """A manager's drafting tendencies from the details (None without a linked Sleeper user)."""
    if not manager.sleeper_user_id:
        return None
    return tendencies(details).get(manager.sleeper_user_id)


def current_keepers(
    details: dict | None, managers: list[Manager], players: Mapping[int, PlayerRecord], escalation: KeeperEscalation
) -> list[dict]:
    """Keepers already set in Sleeper for this season, priced with the league's escalation rule on what each cost
    last season: his auction price, or his latest pickup after it (FAAB bid; a free-agent add costs nothing, so it
    escalates from the minimum). No cost only when Sleeper shows neither."""
    if not details or not details.get("seasons"):
        return []
    current = details["seasons"][0]
    prev = last_auction({"seasons": details["seasons"][1:]})
    last_price = {p.get("player_id"): _amount(p) for p in (prev or {}).get("picks", [])}
    last_price.update((prev or {}).get("pickups") or {})
    by_sleeper = {r.sleeper_id: r for r in players.values() if r.sleeper_id}
    by_roster = {m.sleeper_roster_id: m for m in managers if m.sleeper_roster_id is not None}
    by_user = {m.sleeper_user_id: m for m in managers if m.sleeper_user_id}
    out = []
    for roster in current.get("rosters", []):
        manager = by_roster.get(roster.get("roster_id")) or by_user.get(roster.get("owner_id"))
        for sid in roster.get("keepers") or []:
            rec = by_sleeper.get(str(sid))
            if manager is None or rec is None:
                log.warning("Sleeper keeper %s on roster %s could not be mapped", sid, roster.get("roster_id"))
                continue
            last = last_price.get(str(sid))
            out.append({
                "manager_id": manager.manager_id, "player_id": rec.player_id, "full_name": rec.full_name,
                "last_price": last, "cost": escalation.price(last) if last is not None else None,
            })
    return out


# The keeper price rules tried on a league's real prices: unchanged, +$n per $step (full steps or rounded up), and a flat
# +$n (one started step of $1000).
_RULES = [KeeperEscalation(enabled=False),
          *(KeeperEscalation(step_dollars=step, increase_per_step=n, round_up=up)
            for step in (*range(1, 11), 20, 25) for n in range(1, 11) for up in (False, True)),
          *(KeeperEscalation(step_dollars=1000, increase_per_step=n, round_up=True) for n in range(1, 21))]
MIN_RULE_KEEPERS = 5


def infer_escalation(details: dict | None) -> KeeperEscalation | None:
    """The league's keeper price rule, worked out from Sleeper: what a season's keepers cost against what each went for
    at the auction before (the newest two seasons that show it). Players picked up after that auction are left out:
    leagues differ on what a pickup's price counts from. None unless a rule prices every keeper exactly and no other
    rule that does would price a $1-$100 player differently."""
    seasons = (details or {}).get("seasons") or []
    for now, before in zip(seasons, seasons[1:]):
        if any((s.get("draft") or {}).get("type") != "auction" for s in (now, before)):
            continue
        paid = {p.get("player_id"): _amount(p) for p in before.get("picks") or []}
        pairs = [(paid[p["player_id"]], _amount(p)) for p in now.get("picks") or []
                 if p.get("is_keeper") and paid.get(p.get("player_id")) and p["player_id"] not in (before.get("pickups") or {})]
        if len(pairs) < MIN_RULE_KEEPERS:
            continue
        fits = [r for r in _RULES if all(r.price(last) == cost for last, cost in pairs)]
        prices = {tuple(r.price(x) for x in range(1, 101)) for r in fits}
        return fits[0] if len(prices) == 1 else None
    return None


def keeper_records(details: dict | None, managers: list[Manager], players: Mapping[int, PlayerRecord]) -> list[KeeperRecord]:
    """Every keeper Sleeper's auctions show, this season and before, at the price he was kept for. Someone who has left
    the league, and a player the app doesn't know, are skipped."""
    by_sleeper = {r.sleeper_id: r for r in players.values() if r.sleeper_id}
    by_user = {m.sleeper_user_id: m for m in managers if m.sleeper_user_id}
    out = []
    for s in (details or {}).get("seasons") or []:
        if (s.get("draft") or {}).get("type") != "auction":
            continue
        season = sleeper_season_to_roster_season(str(s["league"]["season"]))
        owner = {r["roster_id"]: r.get("owner_id") for r in s.get("rosters") or []}
        for p in s.get("picks") or []:
            manager, rec = by_user.get(owner.get(p.get("roster_id"))), by_sleeper.get(str(p.get("player_id")))
            if p.get("is_keeper") and manager and rec:
                out.append(KeeperRecord(season=season, manager_id=manager.manager_id, player_id=rec.player_id,
                                        player_name=rec.full_name, cost=KeeperCost(type="auction", amount=_amount(p))))
    return out


def managers_from_sleeper(details: dict | None, existing: list[Manager]) -> list[Manager]:
    """This season's Sleeper rosters as managers (roster order); keeps budgets/behaviour of known roster ids."""
    if not details or not details.get("seasons"):
        return existing
    current = details["seasons"][0]
    users = {u["user_id"]: u.get("display_name") or u["user_id"] for u in current.get("users", [])}
    old = {m.sleeper_roster_id: m for m in existing if m.sleeper_roster_id is not None}
    me = next((m.sleeper_user_id for m in existing if m.is_user), None)
    out = []
    for r in sorted(current.get("rosters", []), key=lambda r: r["roster_id"]):
        owner = r.get("owner_id")
        prev = old.get(r["roster_id"])
        same_person = prev is not None and prev.sleeper_user_id == owner
        out.append(Manager(
            manager_id=f"m{r['roster_id']}",
            name=users.get(owner, f"open spot {r['roster_id']}") if owner else f"open spot {r['roster_id']}",
            is_user=bool(owner) and owner == me,
            budget_total=prev.budget_total if prev else 200,
            behavior=prev.behavior if same_person else Manager.model_fields["behavior"].default_factory(),
            sleeper_user_id=owner,
            sleeper_roster_id=r["roster_id"],
        ))
    if out and not any(m.is_user for m in out):
        out[0].is_user = True
    return out


def draft_id(details: dict | None, override: str | None = None) -> str | None:
    """The draft id to sync: an override, else the newest season's draft."""
    if override:
        return override
    seasons = (details or {}).get("seasons") or []
    return seasons[0]["league"].get("draft_id") if seasons else None


def _fresh(platform: Any, path: str) -> Any:
    """A live-draft read that skips both caches in the way: Sleeper's CDN caches draft endpoints for 15-30 s (a unique
    query string forces a fresh answer) and the provider's polite 0.6 s gap between calls (meant for NBA.com)."""
    http = getattr(platform, "session", None)
    if http is None:
        return platform.get_json(path)
    resp = http.get(f"{platform.base_url}/{path}", params={"_": int(datetime.now(timezone.utc).timestamp() * 1000)}, timeout=5)
    if resp.status_code == 404:
        return None
    resp.raise_for_status()
    return resp.json()


def _add_sleeper_only(platform: Any, session: Any, sleeper_id: str) -> PlayerRecord | None:
    """A drafted player the pool left out (free agent / retired per Sleeper at pull time): add him from Sleeper's player
    list as a sleeper-only record (synthetic id, no stats) with his Sleeper positions, so the pick can be recorded.
    Drafted players are snapshotted in the league file, so he survives restarts."""
    try:
        payload = platform.load_players_payload()[0]
    except Exception:
        return None
    entry = payload.get(sleeper_id)
    if not entry:
        return None
    rec, override = sleeper_record(entry, sleeper_id)
    pid = rec.player_id
    session.players[pid] = rec
    session.overrides[pid] = session.engine.overrides[pid] = override
    session.invalidate()
    return rec


def sleeper_record(entry: dict, sleeper_id: str) -> tuple[PlayerRecord, Any]:
    """A player Sleeper lists and the pool doesn't, from his Sleeper entry: (record, overrides with his positions)."""
    from nba_fantasy_shared.models.players import PlayerOverrides
    from nba_fantasy_shared.providers.sleeper_provider import bio_from_sleeper_entry, fantasy_attributes_from_entry
    from nba_fantasy_shared.reconcile.reconciler import merge_bio, synthetic_player_id

    bio, fantasy = bio_from_sleeper_entry(entry), fantasy_attributes_from_entry(entry)
    pid = synthetic_player_id(sleeper_id)
    rec = PlayerRecord(player_id=pid, sleeper_id=sleeper_id, full_name=bio.full_name, first_name=bio.first_name,
                       last_name=bio.last_name, normalized_name=bio.normalized_name, team_abbr=bio.team_abbr,
                       sleeper_status=bio.roster_status, bio=merge_bio(None, bio), fantasy=fantasy,
                       match_method="sleeper_only", has_stats=False)
    return rec, PlayerOverrides(player_id=pid, eligibility=list(fantasy.fantasy_positions), eligibility_source="sleeper",
                                updated_at=datetime.now(timezone.utc))


def sync_picks(platform: Any, session: Any, sleeper_draft_id: str) -> dict:
    """Fetch the Sleeper draft's picks live and record the ones not recorded yet (manual entries win)."""
    from ..engine.draft_state import DraftError

    draft = _fresh(platform, f"draft/{sleeper_draft_id}") or {}
    picks = _fresh(platform, f"draft/{sleeper_draft_id}/picks") or []
    by_sleeper = {r.sleeper_id: r for r in session.players.values() if r.sleeper_id}
    by_user = {m.sleeper_user_id: m for m in session.managers if m.sleeper_user_id}
    by_roster = {m.sleeper_roster_id: m for m in session.managers if m.sleeper_roster_id is not None}
    seat_user = {int(slot): uid for uid, slot in (draft.get("draft_order") or {}).items()}
    seat_roster = {int(slot): rid for slot, rid in (draft.get("slot_to_roster_id") or {}).items()}

    def manager_for(p: dict):
        """The manager a pick belongs to, found by Sleeper user, roster or draft seat."""
        seat = p.get("draft_slot")
        return (by_user.get(p.get("picked_by")) or by_roster.get(p.get("roster_id"))
                or by_user.get(seat_user.get(seat)) or by_roster.get(seat_roster.get(seat)))
    min_bid = session.league.min_bid
    added, errors = [], []
    if session.draft.status == "live":
        drafted = session.engine.drafted_ids()
        for p in sorted(picks, key=lambda x: x.get("pick_no") or 0):
            rec = by_sleeper.get(str(p.get("player_id")))
            if rec is None and p.get("player_id"):
                rec = _add_sleeper_only(platform, session, str(p["player_id"]))
            manager = manager_for(p)
            meta = p.get("metadata") or {}
            name = rec.full_name if rec else (f"{meta.get('first_name', '')} {meta.get('last_name', '')}".strip() or "a player")
            if rec is not None and rec.player_id in drafted:
                continue
            if rec is None or manager is None:
                errors.append(f"pick {p.get('pick_no')}: {name} {'was not found: add the pick yourself' if rec is None else 'went to a team with no manager here: add the pick yourself'}")
                continue
            try:
                fair = round(session.recommend(rec.player_id, manager.manager_id).fair_value)
            except Exception:
                fair = None
            try:
                session.engine.pick(rec.player_id, manager.manager_id, max(min_bid, _amount(p)), None)
            except DraftError as exc:
                errors.append(f"pick {p.get('pick_no')}: {name} to {manager.name}: {exc}")
                continue
            drafted.add(rec.player_id)
            added.append({"player": name, "player_id": rec.player_id, "manager": manager.name, "manager_id": manager.manager_id,
                          "price": max(min_bid, _amount(p)), "fair": fair,
                          "left": session.engine.budget(manager.manager_id).remaining})
        if added:
            session.invalidate()
    last_picked = draft.get("last_picked")
    now_ms = datetime.now(timezone.utc).timestamp() * 1000

    meta = draft.get("metadata") or {}
    live = None
    nominee = by_sleeper.get(str(meta.get("nominated_player_id") or ""))
    if draft.get("status") == "drafting" and nominee is not None and nominee.player_id not in session.engine.drafted_ids():
        seat = lambda key: (lambda m: m.name if m else None)(manager_for({"draft_slot": as_int(meta.get(key))}))
        leader = by_user.get(meta.get("offering_user_id")) if meta.get("offering_user_id") else None
        live = {"player_id": nominee.player_id, "full_name": nominee.full_name, "team_abbr": nominee.team_abbr,
                "sleeper_id": nominee.sleeper_id, "high_bid": as_int(meta.get("highest_offer")),
                "leader": leader.name if leader else seat("offering_slot"), "nominated_by": seat("nominating_slot"),
                "timer_end_at": meta.get("timer_end_at")}
    return {
        "live": live,
        "draft_id": sleeper_draft_id,
        "sleeper_status": draft.get("status"),
        "sleeper_picks": len(picks),
        "added": added,
        "errors": errors,
        "seconds_since_last_sleeper_pick": round((now_ms - last_picked) / 1000, 1) if last_picked else None,
    }


def fantasy_weeks(details: dict | None, games: dict[str, dict[str, int]]) -> tuple[list[int], list[int]]:
    """(scored weeks, playoff weeks) for this season. Sleeper legs are the NBA's Monday-Sunday weeks
    (checked against 2025 transaction dates); playoffs run one week per round from playoff_week_start.
    Without a linked league: every NBA week, no playoffs."""
    all_weeks = sorted({int(w) for by_week in games.values() for w in by_week})
    settings = (((details or {}).get("seasons") or [{}])[0].get("league") or {}).get("settings") or {}
    start, playoff_start = settings.get("start_week") or 1, settings.get("playoff_week_start")
    if not playoff_start:
        return all_weeks, []
    rounds = max(1, math.ceil(math.log2(max(2, settings.get("playoff_teams") or 2))))
    playoffs = list(range(playoff_start, playoff_start + rounds))
    return [w for w in all_weeks if start <= w <= playoffs[-1]], playoffs
