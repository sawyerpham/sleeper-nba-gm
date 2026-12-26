"""In-season data for the Season tab: one fantasy week from Sleeper (schedule, rosters, standings, matchups, per-game
projections and box scores) plus ESPN tip-off times and game status, cached briefly so the page can poll.

Per-game fantasy points use the league's scoring:
  projected = base scoring of Sleeper's projected stat line for that game + the player's last-season bonus rate
              per game (the same as the draft rankings);
  actual    = the full formula on the box score, bonuses (40-point games, triple-doubles, ...) included.
Times are Central (the league's clock); a fantasy week runs Monday-Sunday (Sleeper's `week` on each game).
"""

from __future__ import annotations

import hashlib
import json
import logging
import re
import threading
import time
from collections import Counter, deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from contextvars import ContextVar, copy_context
from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from typing import Any, Callable
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests

from nba_fantasy_shared.models.players import GameLine
from nba_fantasy_shared.providers.sleeper_limit import LIMITER, priority
from nba_fantasy_shared.reconcile.names import normalize_name
from nba_fantasy_shared.scoring import base_points
from nba_fantasy_shared.scoring.formula import score_game
from nba_fantasy_shared.storage.json_store import JsonStore

from ..config import DEFAULT_DATA_DIR
from ..history import log_averages

CT = ZoneInfo("America/Chicago")
ET = ZoneInfo("America/New_York")   # the NBA's game dates are Eastern
log = logging.getLogger(__name__)


def league_tz(lg) -> ZoneInfo:
    """The league's time zone (America/Chicago when unset or unknown)."""
    try:
        return ZoneInfo(getattr(lg, "timezone", None) or "America/Chicago")
    except Exception:
        return CT
SLEEPER = "https://api.sleeper.app"
SLEEPER_GRAPHQL = "https://sleeper.com/graphql?query="   # what Sleeper's own app reads; undocumented, no login needed for the one query used here
ESPN_SCOREBOARD = "https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/scoreboard?dates={}"
# LIVE_TTL means "as fresh as the Sleeper budget allows" (LIMITER.live_ttl: 5 s on a quiet site, 90 s at worst; ESPN, whose
# limits are unknown, at least ESPN_LIVE_S). The others are plain seconds.
LIVE_TTL, WEEK_TTL, DAY_TTL, FUTURE_TTL = 90, 30 * 60, 6 * 3600, 3 * 3600
ESPN_LIVE_S = 15
ESPN_TEAM = {"GS": "GSW", "NO": "NOP", "NY": "NYK", "SA": "SAS", "UTAH": "UTA", "WSH": "WAS"}
STAT_KEYS = {"pts": "pts", "reb": "reb", "ast": "ast", "stl": "stl", "blk": "blk", "tov": "to",
             "fgm": "fgm", "fga": "fga", "ftm": "ftm", "fta": "fta", "fg3m": "tpm", "fg3a": "tpa",
             "oreb": "oreb", "dreb": "dreb", "pf": "pf", "plus_minus": "plus_minus"}

RETIRED = {"1434"}

SLEEPER_INJURY = {"GTD": "day_to_day", "DTD": "day_to_day", "Questionable": "day_to_day", "Doubtful": "day_to_day",
                  "Probable": "healthy", "Out": "out_short_term", "Suspended": "out_short_term", "Sus": "out_short_term",
                  "IR": "out_long_term"}
LOCKS_FILE = "season_locks.json"
_LONG_INJURY = re.compile(r"surgery|fracture|rupture|torn|tear|broken|dislocat|\bacl\b|achilles", re.I)


# Sleeper injury tag -> the league setting that lets it sit on IR (settings.reserve_allow_<flag>; seen 2026-11-30:
# out, dnr, cov, dtd, doubtful, sus, na). Sleeper's own "IR" tag is an Out.
IR_FLAG = {"Out": "out", "IR": "out", "DTD": "dtd", "GTD": "dtd", "Questionable": "dtd", "Doubtful": "doubtful",
           "Sus": "sus", "Suspended": "sus", "NA": "na", "COV": "cov", "DNR": "dnr"}


def ir_allowed(tag: str | None, rules: dict[str, bool]) -> bool:
    """Can a player with this Sleeper injury tag sit on IR in this league? `rules` = its reserve_allow_* switches
    (flag -> on); a league without them: Out only."""
    flag = IR_FLAG.get(tag or "")
    return bool(flag) and (rules.get(flag, False) if rules else flag == "out")


def ir_worthy(injury: str, note: str | None) -> bool:
    """Is an absence foreseeably longer than a week (worth an IR slot)? Sleeper has no return dates, so: its IR status,
    out for the season, or an Out whose note names a structural injury. Illness, soreness, bruises, strains: no."""
    return injury in ("out_long_term", "out_season") or (injury == "out_short_term" and bool(_LONG_INJURY.search(note or "")))

Fetch = Callable[[str, int], Any]
_cache: dict[str, tuple[float, Any]] = {}
_changed: dict[str, int] = {}                         # url -> when its answer last differed (time_ns), for live_version
_fetching: dict[tuple[str, bool], threading.Lock] = {}   # (url, background) -> held while it is being fetched
_failed: dict[str, tuple[float, Exception]] = {}         # url -> its last failed fetch
# matchups url -> [(time, {sid: counted points})], at most one a minute: seen_lock's evidence.
# ponytail: in memory, so a restart starts counting again; store it if predictions are missed after deploys.
_reads: dict[str, deque] = {}
_picked: dict[tuple[str, str], str] = {}   # (matchups url, sid) -> steady_count's pick: a game date, or "" = nothing counts
DATA_STORE = JsonStore(DEFAULT_DATA_DIR)   # the data dir; tests point it at a temp dir (conftest)
LEAGUE_URL = f"{SLEEPER}/v1/league/"


def _last_good_rel(url: str) -> str:
    """Where the last good answer of a Sleeper league URL is kept on disk."""
    return f"cache/sleeper_last_good/{hashlib.sha1(url.encode()).hexdigest()}.json"


def http_fetch(platform: Any, background: bool = False) -> Fetch:
    """GET JSON through the Sleeper provider's HTTP session, cached per URL for `ttl` seconds (shared by every user, so
    owners of the same Sleeper league share each call); None on 404. `background` calls (the watcher) get the smaller
    share of the server-wide Sleeper budget (sleeper_limit).
    A league URL (league, matchups, rosters ...) that Sleeper suddenly answers 404 keeps its last good answer, from
    memory or, after a restart, from disk: Sleeper's API has 404'd a live league and its week's matchups while the
    Sleeper app still showed them (2026-12-02)."""
    def fetch(url: str, ttl: int) -> Any:
        """Cached GET: reuse a response younger than `ttl` seconds, else fetch it. Callers who want the same URL at once
        share one request, failed or not. A live URL that fails keeps its answer until that is LIVE_TTL old, then raises."""
        fresh = ttl if ttl != LIVE_TTL else LIMITER.live_ttl() if url.startswith((SLEEPER, SLEEPER_GRAPHQL)) else max(ESPN_LIVE_S, LIMITER.live_ttl())
        hit = _cache.get(url)
        if hit and time.monotonic() - hit[0] < fresh:
            return hit[1]
        asked = time.monotonic()
        with waiting_on_source(), _fetching.setdefault((url, background), threading.Lock()):
            hit = _cache.get(url)
            if hit and time.monotonic() - hit[0] < fresh:
                return hit[1]
            try:
                failed = _failed.get(url)
                if failed and failed[0] > asked:
                    raise failed[1]
                return get(url, ttl, hit)
            except requests.RequestException as exc:
                if not failed or exc is not failed[1]:
                    _failed[url] = (time.monotonic(), exc)
                if ttl == LIVE_TTL and hit and time.monotonic() - hit[0] < LIVE_TTL:
                    return hit[1]
                raise

    def get(url: str, ttl: int, hit: tuple[float, Any] | None) -> Any:
        """The GET itself; `hit` = the cached answer it replaces."""
        # Sleeper's CDN serves rosters up to 10 min old and matchups up to 6 (s-maxage 300 / 60 + stale-while-revalidate 300,
        # seen 2026-12-07): a unique query string gets the live lineup. _cache keeps it to one call per live_ttl.
        live = f"?_={time.time_ns()}" if url.startswith(LEAGUE_URL) and ttl == LIVE_TTL else ""
        with priority(background):
            resp = platform.session.get(url + live, timeout=10)
        data = None if resp.status_code == 404 else (resp.raise_for_status() or resp.json())
        if url.startswith(LEAGUE_URL):
            rel = _last_good_rel(url)
            if data is None:
                data = hit[1] if hit else DATA_STORE.read_json(rel) if DATA_STORE.exists(rel) else None
            elif not hit or hit[1] != data:
                DATA_STORE.write_json(rel, data, indent=None)
        if "/matchups/" in url and data:
            reads = _reads.setdefault(url, deque(maxlen=120))
            if not reads or time.time() - reads[-1][0] >= 60:
                reads.append((time.time(), {sid: pts for m in data for sid, pts in (m.get("players_points") or {}).items()}))
        if not hit or (_lineups(hit[1]) != _lineups(data) if "/matchups/" in url else hit[1] != data):
            _changed[url] = time.time_ns()
        _cache[url] = (time.monotonic(), data)
        return data
    fetch.platform = platform
    return fetch


def _lineups(matchups: list[dict] | None) -> list[dict]:
    """A matchups answer without its points: they differ at every read with nothing played (steady_count), and real ones
    move the box scores too, so alone they are no change."""
    return [{k: v for k, v in m.items() if k not in ("points", "starters_points", "players_points")} for m in matchups or []]


def live_version(session, fetch: Fetch) -> str:
    """A stamp that changes when this week's lineups, rosters or box scores on Sleeper do: an open page asks for it every
    live_ttl and reloads the week only when it moved. A string: the number is past what JavaScript holds exactly."""
    lg = session.league
    if not lg.sleeper_league_id:
        raise ValueError("This league isn't linked to Sleeper: import it on the Home tab")
    year, base = lg.roster_season.split("-")[0], f"{LEAGUE_URL}{lg.sleeper_league_id}"
    week = current_week(week_dates(fetch(f"{SLEEPER}/schedule/nba/regular/{year}", DAY_TTL) or []), today_ct(league_tz(lg)))
    urls = [f"{base}/rosters", f"{base}/matchups/{week}", f"{SLEEPER}/stats/nba/{year}/{week}?season_type=regular"]
    with ContextPool(len(urls)) as pool:
        list(pool.map(lambda u: fetch(u, LIVE_TTL), urls))
    read_picks(fetch, lg.sleeper_league_id, week)
    return str(max(_changed.get(u, 0) for u in [*urls, picks_url(lg.sleeper_league_id, week)]))


def picks_url(lid: str, week: int) -> str:
    """Where Sleeper says which game each starter is locked on, for every team of a league in one week."""
    return SLEEPER_GRAPHQL + quote(f"{{matchup_legs_raw(league_id:{json.dumps(str(lid))},round:{int(week)}){{roster_id starters_games}}}}")


def read_picks(fetch: Fetch, lid: str, week: int) -> dict[int, dict[str, str]] | None:
    """Every team's locks as Sleeper has them: roster id -> {Sleeper id: game id}. Checked on weeks 1-9 of 2026-27: these
    games plus each unlocked starter's last scheduled one (0 if he missed it) give the standings' points and all 108
    results, where the public matchups' points got 90. When it can't be read, the last good answer (a lock is final, so
    it can only be missing new ones), else None: locks are then worked out from the counted points (seen_lock, detect_lock)."""
    url = picks_url(lid, week)
    try:
        data = fetch(url, LIVE_TTL)
        rows = data["data"]["matchup_legs_raw"]
        got = {r["roster_id"]: {str(s): str(g) for s, g in (r["starters_games"] or {}).items()} for r in rows}
    except (requests.RequestException, OSError, KeyError, TypeError, AttributeError, ValueError) as exc:
        log.info("Sleeper's locks not read: %s", type(exc).__name__)
        return _picks.get(url)
    if not got:
        return _picks.get(url)
    _picks[url] = got
    return got


_picks: dict[str, dict[int, dict[str, str]]] = {}   # url -> its last good answer


_final: dict[str, Any] = {}
TIMING: ContextVar[dict | None] = ContextVar("timing", default=None)   # the running request's {"calls", "ms"} spent waiting on data sources


class ContextPool(ThreadPoolExecutor):
    """A thread pool whose tasks see the caller's context, so their waiting on data sources counts for the request (TIMING)."""

    def submit(self, fn, /, *args, **kwargs):
        """Run `fn` in a worker with a copy of this thread's context."""
        return super().submit(copy_context().run, fn, *args, **kwargs)


@contextmanager
def waiting_on_source():
    """Counts the time spent inside the block against the running request (TIMING)."""
    spent, start = TIMING.get(), time.monotonic()
    try:
        yield
    finally:
        if spent is not None:
            spent["calls"] += 1
            spent["ms"] += (time.monotonic() - start) * 1000
STATS_SETTLE_DAYS = 2   # the NBA's stat corrections land within a couple of days of a game


def fetch_final(fetch: Fetch, url: str, ttl: int, final: Callable[[Any], bool]) -> Any:
    """`url`'s answer from disk once it is final, else fetched (cached `ttl`) and saved for good when final(answer):
    a finished draft, a finished week's transactions, a week's box scores STATS_SETTLE_DAYS after it ended (~1.7 MB a
    week, ~40 MB a season). Kept in cache/sleeper_final/ across restarts."""
    if url in _final:
        return _final[url]
    rel = f"cache/sleeper_final/{hashlib.sha1(url.encode()).hexdigest()}.json"
    if DATA_STORE.exists(rel):
        _final[url] = DATA_STORE.read_json(rel)
        return _final[url]
    data = fetch(url, ttl)
    if data is not None and final(data):
        DATA_STORE.write_json(rel, data, indent=None)
        _final[url] = data
    return data


def _week_ended_days(fetch: Fetch, year: str, week: int) -> int | None:
    """Days since the last game date of `week` (from the season schedule), None when the week is unknown."""
    dates = week_dates(fetch(f"{SLEEPER}/schedule/nba/regular/{year}", DAY_TTL) or []).get(week)
    return (today_ct() - date.fromisoformat(dates[-1])).days if dates else None


def week_stats(fetch: Fetch, year: str, week: int, live: bool) -> list[dict]:
    """Sleeper's per-game box scores of one week: every LIVE_TTL for the week being played, else every DAY_TTL until
    STATS_SETTLE_DAYS after the week ended, then read once and kept."""
    url = f"{SLEEPER}/stats/nba/{year}/{week}?season_type=regular"
    if live:
        return fetch(url, LIVE_TTL) or []
    ended = _week_ended_days(fetch, year, week)
    return fetch_final(fetch, url, DAY_TTL, lambda _: ended is not None and ended >= STATS_SETTLE_DAYS) or []


def today_ct(tz: ZoneInfo = CT) -> date:
    """Today's date in the given time zone, for comparing with game dates: never ahead of the NBA's own (Eastern) date, or
    in Manila tonight's games would already be yesterday's."""
    now = datetime.now(timezone.utc)
    return min(now.astimezone(tz).date(), now.astimezone(ET).date())


def projected_fp(stats: dict, scoring, bonus_per_game: float = 0.0) -> float:
    """A projected stat line in league fantasy points (base values plus the bonus per game)."""
    line = SimpleNamespace(**{f: float(stats.get(k) or 0.0) for f, k in STAT_KEYS.items()})
    return base_points(line, scoring.base) + bonus_per_game


def actual_fp(stats: dict, scoring) -> float:
    """A box-score stat line in league fantasy points."""
    line = GameLine(player_id=0, season="", game_id="", game_date=date(2000, 1, 1), team_abbr="", opponent_abbr="",
                    home=False, minutes=float(stats.get("sp") or 0) / 60,
                    **{f: int(round(float(stats.get(k) or 0))) for f, k in STAT_KEYS.items()})
    return score_game(line, scoring).fpts


_LINE = ("sp", *STAT_KEYS.values())
_scored: dict[str, dict[tuple, float]] = {}   # scoring rules (hash) -> stat line -> FP, shared by every league with those rules
SCORED_MAX = 100_000   # a season is ~30,000 lines a set of rules, plus those a live game passes through


def scorer(scoring) -> Callable[[dict], float]:
    """actual_fp for many stat lines: each is scored once and remembered, so a season's finished games aren't scored again
    on every page. Keyed by the numbers themselves: a stat correction or a rule change is a new line, never a stale one."""
    known = _scored.setdefault(scoring.scoring_hash(), {})

    def fp(stats: dict) -> float:
        """The line's FP, from memory when it was scored before."""
        line = tuple([stats.get(k) for k in _LINE])
        got = known.get(line)
        if got is None:
            if len(known) >= SCORED_MAX:
                known.clear()
            got = known[line] = actual_fp(stats, scoring)
        return got
    return fp


def week_dates(schedule: list[dict]) -> dict[int, list[str]]:
    """The dates of each fantasy week (week number -> game dates) from the schedule."""
    out: dict[int, set[str]] = {}
    for g in schedule:
        out.setdefault(int(g["week"]), set()).add(g["date"])
    return {w: sorted(ds) for w, ds in out.items()}


def current_week(weeks: dict[int, list[str]], today: date) -> int:
    """The week whose Monday-Sunday span holds today; before the season week 1, after it the last week."""
    iso = today.isoformat()
    for w in sorted(weeks):
        monday = date.fromisoformat(weeks[w][0]) - timedelta(days=date.fromisoformat(weeks[w][0]).weekday())
        if iso <= (monday + timedelta(days=6)).isoformat():
            return w
    return max(weeks) if weeks else 1


# Days whose games are all final, as espn_day returns them (~3.6 KB a day, ~600 KB a season): a finished day never
# changes, so it is read from ESPN once and kept across restarts.
DAYS_REL = "cache/espn_days.json"
_days: dict[str, dict] | None = None
_days_lock = threading.Lock()


def _saved_days() -> dict[str, dict]:
    """The finished days saved on disk (loaded once)."""
    global _days
    if _days is None:
        try:
            _days = DATA_STORE.read_json(DAYS_REL)
        except (OSError, ValueError):
            _days = {}
    return _days


def espn_day(fetch: Fetch, day: str, today: date) -> dict[str, dict]:
    """team code -> {tip (UTC ISO), state pre/in/post, detail, opp, home, record, opp_record, spread (points this team gets from
    the sportsbooks: -7.5 = favored by 7.5; None without a line)} for one date's games.
    A finished day comes from disk; today and yesterday refresh every LIVE_TTL, later days every FUTURE_TTL."""
    saved = _saved_days().get(day)
    if saved is not None:
        return saved
    ttl = FUTURE_TTL if day > today.isoformat() else LIVE_TTL if day >= (today - timedelta(days=1)).isoformat() else DAY_TTL
    data = fetch(ESPN_SCOREBOARD.format(day.replace("-", "")), ttl) or {}
    out: dict[str, dict] = {}
    for e in data.get("events", []):
        comp = e["competitions"][0]
        teams = {c["homeAway"]: ESPN_TEAM.get(c["team"]["abbreviation"], c["team"]["abbreviation"]) for c in comp["competitors"]}
        score = {c["homeAway"]: c.get("score") for c in comp["competitors"]}
        rec = {c["homeAway"]: next((r.get("summary") for r in c.get("records") or [] if r.get("type") == "total"), None) for c in comp["competitors"]}
        line = next((o["spread"] for o in comp.get("odds") or [] if o and o.get("spread") is not None), None)   # the home team's
        st = e["status"]["type"]
        for side, team in teams.items():
            other = "away" if side == "home" else "home"
            out[team] = {"tip": e["date"], "state": st["state"], "detail": st.get("shortDetail", ""), "event": e.get("id"),
                         "opp": teams[other], "home": side == "home", "record": rec[side], "opp_record": rec[other],
                         "spread": line if line is None or side == "home" else -line,
                         "score": score[side] if st["state"] != "pre" else None, "opp_score": score[other] if st["state"] != "pre" else None,
                         "period": e["status"].get("period") or 0, "clock": float(e["status"].get("clock") or 0)}
    if out and all(g["state"] == "post" for g in out.values()):
        with _days_lock:
            _saved_days()[day] = out
            DATA_STORE.write_json(DAYS_REL, _days, indent=None)
    return out


def espn_day_safe(fetch: Fetch, day: str, today: date) -> dict[str, dict] | None:
    """espn_day, retried once; None when ESPN still fails (blocked or down) so pages load without tip times and live
    status instead of failing. The watcher (notify.slate_hot) calls espn_day itself, since it polls anyway on failure."""
    for attempt in (1, 2):
        try:
            return espn_day(fetch, day, today)
        except Exception as exc:
            if attempt == 2:
                log.warning("ESPN scoreboard for %s unavailable: %s", day, exc)
    return None


SLEEPER_STATE = {"pre_game": "pre", "complete": "post"}


def sleeper_day(schedule: list[dict], day: str) -> dict[str, dict]:
    """espn_day's shape from Sleeper's schedule, for when ESPN can't be read: state, score and record, without tip time,
    clock or ESPN event id. Sleeper says pre_game / in_game / complete (seen 2026-12-14); any other status is taken as live."""
    out: dict[str, dict] = {}
    for g in schedule:
        if g["date"] != day:
            continue
        state = SLEEPER_STATE.get(g.get("status"), "in")
        for side, other in (("home", "away"), ("away", "home")):
            me, them = g[side], g[other]
            out[me["team"]] = {"tip": None, "state": state, "detail": "Final" if state == "post" else "", "event": None,
                               "opp": them["team"], "home": side == "home", "record": me.get("record"), "opp_record": them.get("record"),
                               "score": me.get("points") if state != "pre" else None, "opp_score": them.get("points") if state != "pre" else None,
                               "period": 0, "clock": 0.0}
    return out


def season_schedule(fetch: Fetch, year: str) -> list[dict]:
    """Sleeper's season schedule with the games of yesterday and today it doesn't have as complete yet brought up to date
    from ESPN's scoreboard: in_game or complete, with the score. Sleeper's own is DAY_TTL old, so a final would otherwise
    reach averages, ranks and records hours late. A 0-0 game is left alone: ESPN calls a postponed one "post" too."""
    schedule = fetch(f"{SLEEPER}/schedule/nba/regular/{year}", DAY_TTL) or []
    today = today_ct()
    recent = {today.isoformat(), (today - timedelta(days=1)).isoformat()}
    days = {d: espn_day_safe(fetch, d, today) or {} for d in {g["date"] for g in schedule if g["date"] in recent and g.get("status") != "complete"}}
    out = []
    for g in schedule:
        e = days.get(g["date"], {}).get(g["home"]["team"])
        if e and g.get("status") != "complete" and e["opp"] == g["away"]["team"] and e["state"] in ("in", "post"):
            home, away = int(_num(e["score"])), int(_num(e["opp_score"]))
            if home + away:
                g = {**g, "status": "complete" if e["state"] == "post" else "in_game",
                     "home": {**g["home"], "points": home}, "away": {**g["away"], "points": away}}
        out.append(g)
    return out


BOX_KEYS = ("pts", "reb", "ast", "stl", "blk", "fgm", "fga", "tpm", "tpa", "ftm", "fta", "to", "pf")
SLEEPER_FLIP_HOUR = 4


def week_view(session, fetch: Fetch, week: int | None = None, today: date | None = None, extra: tuple[str, ...] = ()) -> dict:
    """The fantasy week view: matchups, standings, every rostered player's games with projections, scores, injuries and locks, the lineup day and the Sleeper gap. Reads Sleeper and ESPN through the cached fetcher."""
    from .weekplan import VET_AGE, Game, beat_chance, live_estimate, swing_of

    lg = session.league
    if not lg.sleeper_league_id:
        raise ValueError("This league isn't linked to Sleeper: import it on the Home tab")
    preview = today is not None
    tz = league_tz(lg)
    year, today = lg.roster_season.split("-")[0], today or today_ct(tz)
    schedule = fetch(f"{SLEEPER}/schedule/nba/regular/{year}", DAY_TTL) or []
    weeks = week_dates(schedule)
    week = week or current_week(weeks, today)
    dates = weeks.get(week, [])
    played_on = {(g["date"], g[side]["team"]) for g in schedule for side in ("home", "away")}
    b2b = lambda d, team: ((date.fromisoformat(d) - timedelta(days=1)).isoformat(), team) in played_on
    plays = {}
    for g in schedule:
        if int(g["week"]) == week:
            plays[(g["date"], g["home"]["team"])] = g["away"]["team"]
            plays[(g["date"], g["away"]["team"])] = g["home"]["team"]
    lid = lg.sleeper_league_id
    with ContextPool(16) as pool:
        days = {d: pool.submit(espn_day_safe, fetch, d, today) for d in dates}
        locks_read = pool.submit(read_picks, fetch, lid, week)
        for url, ttl in ((f"{SLEEPER}/projections/nba/{year}/{week}?season_type=regular", INJURY_TTL),
                         (f"{SLEEPER}/stats/nba/{year}/{week}?season_type=regular", LIVE_TTL),
                         (f"{SLEEPER}/v1/league/{lid}", WEEK_TTL), (f"{SLEEPER}/v1/league/{lid}/rosters", LIVE_TTL),
                         (f"{SLEEPER}/v1/league/{lid}/users", WEEK_TTL), (f"{SLEEPER}/v1/league/{lid}/matchups/{week}", LIVE_TTL)):
            pool.submit(fetch, url, ttl)
    tips = {d: f.result() if f.result() is not None else sleeper_day(schedule, d) for d, f in days.items()}

    proj, stats, injury, injury_tags = {}, {}, {}, {}
    # The projections' player objects carry Sleeper's live injury tags (checked 2026-12-02: every hurt player in
    # /players/nba is there, with today's GTDs), so they are the injury feed too, at INJURY_TTL.
    for e in fetch(f"{SLEEPER}/projections/nba/{year}/{week}?season_type=regular", INJURY_TTL) or []:
        proj[(str(e["player_id"]), e["date"])] = e.get("stats") or {}
        pl = e.get("player") or {}
        if pl.get("injury_status"):
            note = " - ".join(x for x in (pl.get("injury_body_part"), pl.get("injury_notes")) if x)
            injury[str(e["player_id"])] = (SLEEPER_INJURY.get(pl["injury_status"], "day_to_day"), f"{pl['injury_status']}: {note}".rstrip(": "))
            injury_tags[str(e["player_id"])] = pl["injury_status"]
    team_then: dict[tuple[str, str], str] = {}   # who he played for that day, and ("" = that week): a traded player's old games stay his
    for e in sorted(fetch(f"{SLEEPER}/stats/nba/{year}/{week}?season_type=regular", LIVE_TTL) or [], key=lambda e: e["date"]):
        stats[(str(e["player_id"]), e["date"])] = e.get("stats") or {}
        if e.get("team"):
            team_then[(str(e["player_id"]), e["date"])] = team_then[(str(e["player_id"]), "")] = e["team"]

    league =fetch(f"{SLEEPER}/v1/league/{lid}", WEEK_TTL) or {}
    positions = league.get("roster_positions") or []
    reserve_slots = (league.get("settings") or {}).get("reserve_slots", 0)
    ls = league.get("settings") or {}
    ir_rules = {k.removeprefix("reserve_allow_"): bool(v) for k, v in ls.items() if k.startswith("reserve_allow_")}
    waiver = {"type": WAIVER_TYPES.get(ls["waiver_type"], "unknown"), "budget": ls.get("waiver_budget"),
              "min_bid": ls.get("waiver_bid_min", 1), "daily": bool(ls.get("daily_waivers"))} if "waiver_type" in ls else None
    faab_budget = (waiver or {}).get("budget") or FAAB_TOTAL
    rosters = fetch(f"{SLEEPER}/v1/league/{lid}/rosters", LIVE_TTL) or []
    users = {u["user_id"]: u for u in fetch(f"{SLEEPER}/v1/league/{lid}/users", WEEK_TTL) or []}
    matchups = fetch(f"{SLEEPER}/v1/league/{lid}/matchups/{week}", LIVE_TTL) or []
    by_roster = {m.sleeper_roster_id: m for m in session.managers if m.sleeper_roster_id is not None}

    teams, nicks = [], {}
    for r in rosters:
        s, m = r.get("settings") or {}, by_roster.get(r["roster_id"])
        u = users.get(r.get("owner_id")) or {}
        um = u.get("metadata") or {}
        own = set(r.get("players") or [])
        nicks.update({k[7:]: v.strip() for k, v in (r.get("metadata") or {}).items()
                      if k.startswith("p_nick_") and k[7:] in own and isinstance(v, str) and v.strip()})
        teams.append({"roster_id": r["roster_id"], "manager_id": m.manager_id if m else None,
                      "name": um.get("team_name") or u.get("display_name") or (m.name if m else f"Team {r['roster_id']}"),
                      "user": u.get("display_name"),
                      "avatar": um.get("avatar") or (f"https://sleepercdn.com/avatars/thumbs/{u['avatar']}" if u.get("avatar") else None),
                      "is_user": bool(m and m.is_user), "wins": s.get("wins", 0), "losses": s.get("losses", 0),
                      "ties": s.get("ties", 0),
                      "last": ((r.get("metadata") or {}).get("record") or "")[-1:] or None,
                      "results": (r.get("metadata") or {}).get("record") or "",
                      "fpts": round(s.get("fpts", 0) + s.get("fpts_decimal", 0) / 100, 2),
                      "fpts_against": round(s.get("fpts_against", 0) + s.get("fpts_against_decimal", 0) / 100, 2),
                      "faab_used": s.get("waiver_budget_used", 0),
                      "players": r.get("players") or [], "starters": r.get("starters") or [], "reserve": r.get("reserve") or []})
    # League standing, in the standings table's order: wins, then points for.
    for rank, t in enumerate(sorted(teams, key=lambda t: (-t["wins"], -t["fpts"])), 1):
        t["rank"] = rank

    pairs: dict[int, list[dict]] = {}
    for m in matchups:
        side = {k: m.get(k) for k in ("roster_id", "points", "starters", "starters_points", "players_points", "players")}
        pairs.setdefault(m.get("matchup_id") or -m["roster_id"], []).append(side)
    # This week's lineup comes from its matchup: after the last game of a week /rosters keeps the old lineup for hours while
    # the new week's matchup already has the changes (2026-12-07, 1:30 AM CT: 4 swaps made, /rosters showed none).
    if week == current_week(weeks, today):
        lineup = {m["roster_id"]: m["starters"] for m in matchups if any(s and s != "0" for s in m.get("starters") or [])}
        for t in teams:
            t["starters"] = lineup.get(t["roster_id"], t["starters"])

    by_sleeper = {r.sleeper_id: r for r in session.players.values() if r.sleeper_id}
    rostered = {sid for t in teams for sid in t["players"]} | set(extra) | {sid for m in matchups for sid in m.get("players") or []}
    from ..core.services.sleeper_league import _add_sleeper_only
    for sid in rostered - by_sleeper.keys():
        rec = _add_sleeper_only(getattr(fetch, "platform", None), session, sid)
        if rec:
            by_sleeper[sid] = rec
    players = {}
    for sid in rostered:
        rec = by_sleeper.get(sid)
        ov = session.overrides.get(rec.player_id) if rec else None
        val = session.valuations.get(rec.player_id) if rec else None
        team = rec.team_abbr if rec else None
        bonus = val.bonus_fpts_per_game if val else 0.0
        retired = sid in RETIRED or (rec is not None and rec.sleeper_status == "RET")
        games = []
        for d in ([] if retired else dates):
            then = (team_then.get((sid, d)) or team_then.get((sid, "")) if d < today.isoformat() else None) or team
            opp = plays.get((d, then)) if then else None
            if opp is None:
                continue
            tip, p, st = tips.get(d, {}).get(then, {}), proj.get((sid, d)), stats.get((sid, d))
            played = bool(st and (st.get("sp") or st.get("gp")))
            games.append({"date": d, "opp": opp, "home": tip.get("home"), "tip": tip.get("tip"), "state": tip.get("state", "pre"),
                          "detail": tip.get("detail", ""), "proj": round(projected_fp(p, lg.scoring, bonus), 2) if p else None,
                          "fp": round(actual_fp(st, lg.scoring), 2) if played else None,
                          "min": round(float(st.get("sp") or 0) / 60, 1) if played else None,
                          "proj_min": round(float(p.get("sp") or 0) / 60, 1) if p else None,
                          "period": tip.get("period", 0), "clock": tip.get("clock", 0.0),
                          "score": tip.get("score"), "opp_score": tip.get("opp_score"),
                          "record": tip.get("record"), "opp_record": tip.get("opp_record"), "spread": tip.get("spread"),
                          "b2b": b2b(d, then), "event": tip.get("event"),
                          "box": {k: int(st.get(k) or 0) for k in BOX_KEYS} if played else None})
            g = games[-1]
            if g["state"] == "in" and played:
                g["pace"] = round(live_estimate(Game(date=d, proj=g["proj"], fp=g["fp"], started=True, live=True, min=g["min"],
                                                     proj_min=g["proj_min"], period=g["period"], clock=g["clock"])), 2)
        inj, note = injury.get(sid, ("healthy", ""))
        vet = bool(rec and rec.bio.age and rec.bio.age >= VET_AGE)
        left = [Game(date=g["date"], proj=g["proj"], fp=g["fp"], started=g["state"] != "pre", live=g["state"] == "in",
                     min=g["min"], proj_min=g["proj_min"], period=g["period"], clock=g["clock"], b2b=g["b2b"], vet=vet) for g in games if g["state"] != "post"]
        swing = swing_of(val.per_game_fpts if val else [])
        for g in games:
            if g["state"] == "post" and g["fp"] is not None:
                g["beat"] = round(beat_chance(g["fp"], left, swing, inj), 3)
        players[sid] = {"sleeper_id": sid, "player_id": rec.player_id if rec else None, "name": rec.full_name if rec else sid,
                        "team": team, "pos": list(ov.eligibility) if ov else [], "injury": inj,
                        "injury_tag": injury_tags.get(sid), "injury_note": note, "retired": retired, "games": games,
                        "nick": nicks.get(sid), "vet": vet}

    reads = list(_reads.get(f"{SLEEPER}/v1/league/{lid}/matchups/{week}", ()))
    answers = read_locks(DATA_STORE, lg.league_id, week)
    picks = locks_read.result()
    day_of = {str(g["game_id"]): g["date"] for g in schedule if g.get("game_id")}
    for m in (m for sides in pairs.values() for m in sides):
        if picks is not None and m["roster_id"] in picks:
            m["picks"] = {sid: day_of[g] for sid, g in picks[m["roster_id"]].items() if g in day_of}
            picked_score(m, players)
            continue
        m["seen_locks"] = {sid: when for sid in m["players"] or [] if (when := seen_lock(reads, sid, players[sid]["games"], answers.get(auto_key(sid))))}
        steady_score(m, players, reads, answers, f"{SLEEPER}/v1/league/{lid}/matchups/{week}")

    team_games: dict[str, int] = {}
    for (d, team) in plays:
        team_games[team] = team_games.get(team, 0) + 1
    iso = today.isoformat()
    sday = (datetime.now(ZoneInfo("America/New_York")) - timedelta(hours=SLEEPER_FLIP_HOUR)).date().isoformat()
    gap = not preview and bool(tips.get(sday)) and all(t["state"] == "post" for t in tips[sday].values())
    day = iso if preview else next((d for d in dates if d > iso or (d == iso and (not tips[d] or any(t["state"] != "post" for t in tips[d].values())))), None)
    view = {"week": week, "weeks": sorted(weeks), "dates": dates, "league_name": league.get("name") or lg.name, "today": iso, "day": day,
            "league_status": league.get("status"),
            "now": None if preview else datetime.now(tz).isoformat(), "tz": tz.key, "roster_positions": positions,
            "sleeper_gap": gap,
            "reserve_slots": reserve_slots, "ir_rules": ir_rules,
            "team_games": team_games, "injury_tags": injury_tags, "faab_budget": faab_budget, "waiver": waiver, "playoff_teams": ls.get("playoff_teams"),
            "teams": teams,
            "matchups": [sides for _, sides in sorted(pairs.items())], "players": players}
    locked_scores(session, view, answers)
    return view


ESPN_SUMMARY = "https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event={}"
ESPN_BOX = {"points": "pts", "rebounds": "reb", "assists": "ast", "steals": "stl", "blocks": "blk", "turnovers": "to",
            "offensiveRebounds": "oreb", "defensiveRebounds": "dreb", "fouls": "pf", "plusMinus": "plus_minus"}
ESPN_PAIRS = {"fieldGoalsMade-fieldGoalsAttempted": ("fgm", "fga"), "threePointFieldGoalsMade-threePointFieldGoalsAttempted": ("tpm", "tpa"),
              "freeThrowsMade-freeThrowsAttempted": ("ftm", "fta")}


def _num(s) -> float:
    """A stat string as a number (+/- signs removed; 0 when it isn't one)."""
    try:
        return float(str(s).replace("+", ""))
    except ValueError:
        return 0.0


LEAD_STATS = (("PTS", "pts"), ("REB", "reb"), ("AST", "ast"), ("STL", "stl"), ("BLK", "blk"))


def lead_stats(stats: dict, scoring) -> list[list]:
    """A player's headline stat line (the game card's top performers, like Sleeper's): points always, then up to 4
    more, any he has (not 0), the ones worth the most fantasy points in the league's scoring first. Shooting (threes
    included) is shown next to it as made / attempted."""
    worth = {k: actual_fp({k: stats.get(k, 0)}, scoring) for _, k in LEAD_STATS[1:]}
    rest = sorted((x for x in LEAD_STATS[1:] if stats.get(x[1])), key=lambda x: -worth[x[1]])[:4]
    return [[label, int(stats.get(k, 0))] for label, k in [LEAD_STATS[0], *rest]]


def team_stat_rows(fetch: Fetch, year: str) -> tuple[list[dict], set[str], list[dict]]:
    """This season's per-game Sleeper rows (every week that has a finished game), the finished games' ids (what
    team_ranks reads) and the schedule they come from."""
    schedule = season_schedule(fetch, year)
    done = {g.get("game_id") for g in schedule if g.get("status") == "complete"}
    last = max((int(g["week"]) for g in schedule if g.get("status") == "complete"), default=0)
    rows = [e for w in range(1, last + 1)
            for e in week_stats(fetch, year, w, w == last)]
    return rows, done, schedule


def game_detail(session, fetch: Fetch, event: str) -> dict:
    """One NBA game for the right-side game card (ESPN's summary): status and date, then both teams (before the tip
    too): name, logo, record and score, every player's box score once it starts (players who got minutes; DNPs listed
    apart) with fantasy points in the league's scoring and a headline stat line, the team's offense / defense ranks
    (team_ranks) and its depth chart (the player profile's, Sleeper's): PG -> C, 1st / 2nd / 3rd."""
    from ..core.api.players import depth_grid, team_rosters

    by_team, hurt = team_rosters(session)[0], sleeper_injuries(fetch)
    data = fetch(ESPN_SUMMARY.format(event), LIVE_TTL) or {}
    comp = ((data.get("header") or {}).get("competitions") or [{}])[0]
    st = (comp.get("status") or {}).get("type") or {}
    year = session.league.roster_season.split("-")[0]
    now = (comp.get("date") or "9999")[:10] >= f"{year}-08-01"  # a past season's game: no ranks or depth chart (they're this season's)
    rows, done, _ = team_stat_rows(fetch, year) if now else ([], set(), [])
    box = {ESPN_TEAM.get(t["team"]["abbreviation"], t["team"]["abbreviation"]): t
           for t in (data.get("boxscore") or {}).get("players") or []}
    teams = []
    for c in comp.get("competitors") or []:
        abbr = ESPN_TEAM.get(c["team"]["abbreviation"], c["team"]["abbreviation"])
        t = box.get(abbr) or {}
        ids = {normalize_name(r.full_name): pid for pid, r in sorted(session.players.items(), key=lambda x: x[1].team_abbr == abbr)}
        block = (t.get("statistics") or [{}])[0]
        keys, played, dnp = block.get("keys") or [], [], []
        for a in block.get("athletes") or []:
            ath, vals = a.get("athlete") or {}, a.get("stats") or []
            if a.get("didNotPlay") or not vals or _num(vals[0]) == 0:
                dnp.append({"name": ath.get("displayName"), "reason": a.get("reason") if a.get("didNotPlay") else None})
                continue
            raw = dict(zip(keys, vals))
            st_ = {"sp": _num(raw.get("minutes")) * 60}
            for k, v in raw.items():
                if k in ESPN_BOX:
                    st_[ESPN_BOX[k]] = _num(v)
                elif k in ESPN_PAIRS and "-" in str(v):
                    m, att = str(v).split("-", 1)
                    st_[ESPN_PAIRS[k][0]], st_[ESPN_PAIRS[k][1]] = _num(m), _num(att)
            played.append({"name": ath.get("displayName"), "player_id": ids.get(normalize_name(ath.get("displayName"))), "pos": (ath.get("position") or {}).get("abbreviation"),
                           "head": (ath.get("headshot") or {}).get("href"), "jersey": ath.get("jersey"), "starter": bool(a.get("starter")),
                           "min": int(_num(raw.get("minutes"))), "stats": {k: int(v) for k, v in st_.items() if k != "sp"},
                           "fp": round(actual_fp(st_, session.league.scoring), 2), "lead": lead_stats(st_, session.league.scoring)})
        teams.append({"abbr": abbr, "name": c["team"].get("displayName"), "logo": ((c["team"].get("logos") or [{}])[0]).get("href"),
                      "score": c.get("score"), "home": c.get("homeAway") == "home",
                      "record": next((r.get("summary") for r in c.get("record") or [] if r.get("type") == "total"), None),
                      "players": played, "dnp": dnp, "ranks": team_ranks(rows, abbr, done) if now else None,
                      "depth_grid": depth_grid(session, sorted(by_team.get(abbr, []), reverse=True), inj=hurt) if now else None})
    teams.sort(key=lambda t: t["home"])
    return {"event": event, "tip": comp.get("date"), "state": st.get("state"), "detail": st.get("shortDetail"), "teams": teams}


ESPN_OLD = {"NJN": "NJ", "CHH": "CHA", "NOH": "NOP", "NOK": "NOP"}  # stats.nba.com codes of moved teams -> ESPN's (seen 2026-11-25)


def find_event(fetch: Fetch, day: str, team: str, opp: str | None = None) -> str | None:
    """The ESPN event id of `team`'s game on `day` (any season; stats.nba.com team codes work), else its opponent's."""
    games = espn_day_safe(fetch, day, today_ct()) or {}
    hit = next((games[ESPN_OLD.get(t, t)] for t in (team, opp) if t and ESPN_OLD.get(t, t) in games), None)
    return hit and hit.get("event")


def weekly_report(view: dict) -> dict | None:
    """The report on a finished week (None while it is still going). `teams`: every manager ranked by efficiency, their
    points as a share of the best lineup they could have played (every starting slot a different player who can play it,
    with his best game of the week; weekplan.seat_players highest first is optimal for slot filling). `best` / `worst`:
    most and fewest points; `high_loss` / `low_win`: most points that still lost, fewest that still won (None without a
    decided matchup)."""
    from collections import Counter

    from .weekplan import PlanPlayer, seat_players

    if not view["dates"] or view["today"] <= view["dates"][-1]:
        return None
    counts = Counter(s for s in view["roster_positions"] if s not in ("BN", "IR"))
    team = {t["roster_id"]: t for t in view["teams"]}
    rows = []
    for m, other in ((m, next((x for x in pair if x is not m), None)) for pair in view["matchups"] for m in pair if m["roster_id"] in team):
        best = []
        for sid in m.get("players") or []:
            p = view["players"].get(sid) or {}
            fps = [g["fp"] for g in p.get("games", []) if g["fp"] is not None]
            if fps:
                best.append((max(fps), PlanPlayer(sid=sid, name=p["name"], eligibility=p["pos"], slot="BN", games=[])))
        best.sort(key=lambda b: -b[0])
        seat_players([q for _, q in best], counts)
        perfect, pts = sum(v for v, q in best if q.seat), m.get("points") or 0.0
        rows.append({**_team_tag(team[m["roster_id"]]), "points": round(pts, 2), "perfect": round(perfect, 2),
                     "share": round(pts / perfect, 3) if perfect else None,
                     "won": None if other is None or pts == (other.get("points") or 0.0) else pts > (other.get("points") or 0.0)})
    rated = sorted((r for r in rows if r["share"] is not None), key=lambda r: -r["share"])
    if not rated:
        return None
    points = lambda r: r["points"]
    return {"week": view["week"], "teams": rated, "best": max(rows, key=points), "worst": min(rows, key=points),
            "high_loss": max((r for r in rows if r["won"] is False), key=points, default=None),
            "low_win": min((r for r in rows if r["won"]), key=points, default=None)}


def best_games(session, fetch: Fetch, week: int | None = None, n: int = 10, today: date | None = None) -> list[dict]:
    """The League tab's Best games: the week's n best single games by any NBA player (rostered or not) in league FP,
    from Sleeper's weekly box scores, best first: the player, his stat line, and the game (ESPN: event id, score,
    status) for the game card."""
    lg = session.league
    year, today = lg.roster_season.split("-")[0], today or today_ct(league_tz(lg))
    week = week or current_week(week_dates(fetch(f"{SLEEPER}/schedule/nba/regular/{year}", DAY_TTL) or []), today)
    rows = [e for e in fetch(f"{SLEEPER}/stats/nba/{year}/{week}?season_type=regular", LIVE_TTL) or []
            if not str(e["player_id"]).startswith("TEAM_") and ((e.get("stats") or {}).get("sp") or (e.get("stats") or {}).get("gp"))]
    score = scorer(lg.scoring)
    top = sorted(((score(e["stats"]), e) for e in rows), key=lambda x: -x[0])[:n]
    by_sid = {r.sleeper_id: r for r in session.players.values() if r.sleeper_id}
    out = []
    for f, e in top:
        sid, st, pl, team = str(e["player_id"]), e["stats"], e.get("player") or {}, e.get("team")
        rec, g = by_sid.get(sid), (espn_day_safe(fetch, e["date"], today) or {}).get(team, {})
        out.append({"sid": sid, "player_id": rec.player_id if rec else None,
                    "name": rec.full_name if rec else f"{pl.get('first_name', '')} {pl.get('last_name', '')}".strip(),
                    "pos": pl.get("fantasy_positions") or [], "team": team, "fp": round(f, 2),
                    "min": round(float(st.get("sp") or 0) / 60), "lead": lead_stats(st, lg.scoring),
                    "fg": [int(st.get("fgm") or 0), int(st.get("fga") or 0)], "ft": [int(st.get("ftm") or 0), int(st.get("fta") or 0)],
                    "tp": [int(st.get("tpm") or 0), int(st.get("tpa") or 0)],
                    "game": {"date": e["date"], "opp": e.get("opponent") or g.get("opp"),
                             **{k: g.get(k) for k in ("event", "tip", "state", "detail", "home", "score", "opp_score")}}})
    return out


SETTLE_S = 3 * 3600   # tip to surely final and scored
SWITCH_MIN, SWITCH_SHARE = 5, 0.25   # steady_count: how far another game must lead to replace the one shown
SEEN_MIN, SEEN_SHARE = 20, 0.75   # on 4 h of reads (2026-12-10): 2 of 120 starters ever changed verdict, 6 at 10 / 0.6


def seen_lock(reads: list[tuple[float, dict]], sid: str, games: list[dict], saved: str | None = None) -> str | None:
    """The date of the game Sleeper's counted points say he is locked on, or None when they don't say. One read can't be
    trusted: the same player flips between his games from one read to the next, and an unlocked one shows his previous
    game while a new one is being played (2026-12-13). So: a later game of his must be over (tip + SETTLE_S), and since
    then SEEN_MIN reads or more must have counted an earlier game, SEEN_SHARE of them the same one. `saved`, the lock the app
    saved for him (auto_key), stands until that many reads clearly say another game, or his latest (so not locked on it)."""
    def settled(g: dict) -> float:
        """When the game is surely over and scored."""
        return datetime.fromisoformat(g["tip"].replace("Z", "+00:00")).timestamp() + SETTLE_S
    done = [g for g in games if g["fp"] is not None and g["state"] == "post" and g["tip"] and settled(g) <= time.time()]
    votes = [r.get(sid) for at, r in reads if at >= settled(done[-1])] if len(done) > 1 else []
    if len(votes) < SEEN_MIN:
        return saved
    pts, n = Counter(votes).most_common(1)[0]
    same = [g for g in done if pts and abs(g["fp"] - pts) < 0.06]
    if not same or n < SEEN_SHARE * len(votes):
        return saved
    when = same[-1]["date"]
    return when if same[-1] is not done[-1] or when == saved else None


def steady_count(key: tuple[str, str], reads: list[tuple[float, dict]], sid: str, games: list[dict], counted: float) -> float:
    """What a player counts for, from many of Sleeper's reads instead of the last one (`counted`). Each read counts any one
    of his games, with nothing being played (2026-12-20: one team's total was 111.4 to 135.7 within 75 s, while the box
    scores never moved). So the reads vote for a game, and its box score is the value. The pick (_picked) changes only
    when another game leads by SWITCH_MIN votes and SWITCH_SHARE of them, so a near tie can't flip back and forth.
    Reads from before his latest game's tip don't vote, nor, once it is over, those from while it was played."""
    played = [g for g in games if g["fp"] is not None]
    if not played:
        return counted
    last, since = played[-1], 0.0
    if last["tip"]:
        since = datetime.fromisoformat(last["tip"].replace("Z", "+00:00")).timestamp()
        since += SETTLE_S if since + SETTLE_S <= time.time() else 0
    votes: Counter = Counter()
    recent = [r for at, r in reads if at >= since] or ([] if key in _picked else [{sid: counted}])
    for pts, n in Counter(r.get(sid) or 0.0 for r in recent).items():
        same = [g for g in played if abs(g["fp"] - pts) < 0.06]
        if same or last["state"] == "in":
            votes[(same or [last])[-1]["date"]] += n
        elif not pts:
            votes[""] += n
    now = _picked.get(key)
    if votes:
        top, n = votes.most_common(1)[0]
        if now is None or n - votes[now] >= max(SWITCH_MIN, SWITCH_SHARE * votes.total()):
            now = _picked[key] = top
    return counted if now is None else next((g["fp"] for g in played if g["date"] == now), 0.0)


def picked_score(side: dict, players: dict[str, dict]) -> None:
    """A matchup side's points from Sleeper's own locks (side["picks"]): each player counts the game he is locked on, else
    his latest scheduled game that has started, 0 if he missed it (Sleeper's rule for the last game of the week)."""
    counts = {}
    for sid in side["players"] or []:
        games = players[sid]["games"]
        when = side["picks"].get(sid) or max((g["date"] for g in games if g["state"] != "pre" or g["fp"] is not None), default=None)
        counts[sid] = next((g["fp"] for g in games if g["date"] == when), None) or 0.0
    side["players_points"] = counts
    side["starters_points"] = [counts.get(sid, 0.0) for sid in side["starters"] or []]
    side["points"] = round(sum(side["starters_points"]), 2)


def steady_score(side: dict, players: dict[str, dict], reads: list[tuple[float, dict]], answers: dict[str, str], url: str) -> None:
    """Replaces a matchup side's points with ones that only move when something happened. Each player counts the game you
    marked as his lock, else the one seen_lock saw, else his latest game if you said he isn't locked (never one that can't
    be locked), else steady_count. The score here is every starter's, as Sleeper adds it up; locked_scores then leaves the unlocked out."""
    raw = side["players_points"]
    if not raw:
        return
    counts = {}
    for sid in side["players"] or []:
        games = players[sid]["games"]
        fp = {g["date"]: g["fp"] for g in games if g["fp"] is not None}
        when = answers.get(sid, side["seen_locks"].get(sid))
        if when == "":
            when = max((d for d in fp if game_key(sid, d) not in answers), default=None)
        counts[sid] = fp[when] if when in fp else steady_count((url, sid), reads, sid, games, raw.get(sid) or 0.0)
    side["players_points"] = counts
    side["starters_points"] = [counts.get(sid, raw.get(sid) or 0.0) for sid in side["starters"] or []]
    side["points"] = round(sum(side["starters_points"]), 2)


def detect_lock(counted: float | None, games: list[dict], manual: str | None) -> tuple[str, str | None]:
    """("locked" | "maybe" | "no", locked game date). Your answer ("" = not locked) always wins: Sleeper's public data
    can count a player's live game while he is locked on an earlier one (seen 2026-12-12). Without one, Sleeper's
    counted points decide: equal to an earlier game than his latest -> locked on it, equal to his latest -> maybe."""
    if manual is not None:
        return ("locked", manual) if manual else ("no", None)
    played = [g for g in games if g["fp"] is not None]
    same = [g for g in played if abs(g["fp"] - counted) < 0.06] if counted and played else []
    if not same:
        return "no", None
    g = same[-1]
    return ("maybe" if g is played[-1] else "locked"), g["date"]


def game_key(sid: str, day: str) -> str:
    """The lock answers' key for one game of a player: present = you marked that game as one that can't be locked."""
    return f"{sid}@{day}"


def auto_key(sid: str) -> str:
    """The lock answers' key for the lock the app saved for a player (a prediction you saw and left alone). Kept apart from
    your own answer (the plain id), which always wins; it shows as a predicted lock and seen_lock can correct it."""
    return f"{sid}@auto"


def read_locks(store, league_id: str, week: int) -> dict[str, str]:
    """The saved lock answers for a league and week: Sleeper id -> game date or "" (yours), auto_key -> game date (the
    app's), and game_key -> "unlockable"."""
    data = store.read_json(LOCKS_FILE) if store.exists(LOCKS_FILE) else {}
    return data.get(league_id, {}).get(str(week), {})


_file_lock = threading.Lock()


def write_lock(store, league_id: str, week: int, sid: str, game_date: str | None, auto: bool = False, mark: str = "locked") -> None:
    """game_date = the game `mark` is about: "locked", "unlocked" or "unlockable" (it can't be locked: never predicted,
    never counted). "" = not locked; None = forget your answer (back to detection). `auto` (a prediction you saw and left
    alone) is saved under auto_key and never replaces an answer of yours. One shared file for every league, so writes are serialized (_file_lock)."""
    with _file_lock:
        if not auto:
            _write_lock(store, league_id, week, sid, game_date, mark)
        elif not {sid, game_key(sid, game_date)} & read_locks(store, league_id, week).keys():
            _write_lock(store, league_id, week, auto_key(sid), game_date, "locked")


def _write_lock(store, league_id: str, week: int, sid: str, game_date: str | None, mark: str) -> None:
    """write_lock's read-modify-write. Only a lock on this very game is undone by "unlocked" / "unlockable"; "unlocked"
    without any answer yet also says not locked, so nothing is predicted for him that week."""
    data = store.read_json(LOCKS_FILE) if store.exists(LOCKS_FILE) else {}
    week_locks = data.setdefault(league_id, {}).setdefault(str(week), {})
    was = week_locks.get(sid, week_locks.get(auto_key(sid)))   # the lock shown: yours, else the app's
    if game_date is None:
        week_locks.pop(sid, None)
    elif not game_date or mark == "locked":
        week_locks[sid] = game_date
        week_locks.pop(game_key(sid, game_date), None)
    else:
        if mark == "unlockable":
            week_locks[game_key(sid, game_date)] = mark
        else:
            week_locks.pop(game_key(sid, game_date), None)
        if was == game_date or (was is None and mark == "unlocked"):
            week_locks[sid] = ""
    if game_date is None or sid in week_locks:
        week_locks.pop(auto_key(sid), None)   # your answer takes its place
    store.write_json(LOCKS_FILE, data)


WIDGET_ANSWERS_FILE = "season_widget_answers.json"   # league id -> call id -> the widget's last answer and what it replaced


def read_widget_answer(store, league_id: str, call_id: str) -> dict | None:
    """The phone widget's last answer to a call ({"answer", "before", "after"}; answer None: taken back), or None."""
    return (store.read_json(WIDGET_ANSWERS_FILE) if store.exists(WIDGET_ANSWERS_FILE) else {}).get(league_id, {}).get(call_id)


def widget_answer(store, league_id: str, week: int, sid: str, game_date: str, call_id: str, answer: str) -> None:
    """An answer from the phone widget about one game: "locked" / "unlocked" / "unlockable" save what the site's own three
    buttons save (_write_lock); "clear" puts back what was there before the last one. The same answer again changes
    nothing, so a resent tap can still be undone. An undo leaves an answer given on the site since then alone."""
    keys = (sid, game_key(sid, game_date))

    def state() -> dict:
        """The saved answers the buttons for this game touch."""
        saved = read_locks(store, league_id, week)
        return {k: saved[k] for k in (*keys, auto_key(sid)) if k in saved}

    def same(a: dict, b: dict) -> bool:
        """Whether your own answers match (the app may save a prediction in between)."""
        return all(a.get(k) == b.get(k) for k in keys)
    with _file_lock:
        old, now = read_widget_answer(store, league_id, call_id), state()
        standing = bool(old and old["answer"] and same(old["after"], now))
        if answer == "clear":
            if not old or not old["answer"]:
                return
            if standing:
                data = store.read_json(LOCKS_FILE)
                saved = data[league_id][str(week)]
                for k in keys:
                    saved.pop(k, None)
                saved.update({k: v for k, v in old["before"].items() if k in keys or k not in saved})
                store.write_json(LOCKS_FILE, data)
            record = {**old, "answer": None}
        elif standing and old["answer"] == answer:
            return
        else:
            _write_lock(store, league_id, week, sid, game_date, answer)
            record = {"answer": answer, "before": now, "after": state()}
        data = store.read_json(WIDGET_ANSWERS_FILE) if store.exists(WIDGET_ANSWERS_FILE) else {}
        data.setdefault(league_id, {})[call_id] = record
        store.write_json(WIDGET_ANSWERS_FILE, data)


WATCH_FILE = "season_watched.json"


def forget_league(store, league_id: str) -> None:
    """Drop a deleted league's lock answers (the widget's record of its own too) and watched players from the shared files."""
    with _file_lock:
        for rel in (LOCKS_FILE, WIDGET_ANSWERS_FILE, WATCH_FILE):
            if store.exists(rel):
                data = store.read_json(rel)
                if data.pop(league_id, None) is not None:
                    store.write_json(rel, data)


def read_watch(store, league_id: str) -> list[int]:
    """The player ids watched in a league (they get their own News tab)."""
    return (store.read_json(WATCH_FILE) if store.exists(WATCH_FILE) else {}).get(league_id, [])


def write_watch(store, league_id: str, player_id: int, watched: bool) -> list[int]:
    """Watch or unwatch one player; returns the league's watched ids (serialized with the lock writes: one shared file)."""
    with _file_lock:
        data = store.read_json(WATCH_FILE) if store.exists(WATCH_FILE) else {}
        ids = [p for p in data.get(league_id, []) if p != player_id] + ([player_id] if watched else [])
        data[league_id] = ids
        store.write_json(WATCH_FILE, data)
        return ids


def _slot_counts(positions: list[str]) -> dict[str, int]:
    """Count the starting slots of each type (bench and IR excluded)."""
    counts: dict[str, int] = {}
    for pos in positions:
        if pos not in ("BN", "IR"):
            counts[pos] = counts.get(pos, 0) + 1
    return counts


def _plan_players(session, view: dict, team: dict, manual: dict[str, str]):
    """Build the plan players for one team: games with projections and results, current slots, locks and values, as the week plan needs them.
    Sleeper's own locks (side["picks"]) decide when they could be read. Then an answer of yours only fills in, on your own
    team, a lock Sleeper doesn't show yet: until a later game of his tips or the week is over, when it would show it.
    Without them your answers always win. On your own team a player without one is at most predicted locked ("guess") from many reads
    (seen_lock), never from a single one. A game you marked as one that can't be locked is never his lock and is worth 0."""
    from .weekplan import Game, PlanPlayer, swing_of, wait_value

    positions = view["roster_positions"]
    side = next((m for pair in view["matchups"] for m in pair if m["roster_id"] == team["roster_id"]), {}) or {}
    # Over for this team: the week has ended, or none of its players has a game left, so nothing can change any more.
    # Then Sleeper's matchup says who started and what each counted, whatever the answers for that team
    # say. On your own team your answers and predicted locks stay, and a starter without one counts his last game (Sleeper's rule).
    week_games = [g for sid in team["players"] if sid not in (team["reserve"] or []) for g in (view["players"].get(sid) or {}).get("games", [])]
    done = bool(week_games) and all(g["state"] == "post" for g in week_games)
    over = (done or (bool(view["dates"]) and view["today"] > view["dates"][-1])) and bool(side.get("players"))
    starters, roster_ids, reserve = (side["starters"] or [], side["players"], []) if over else (team["starters"], team["players"], team["reserve"])
    slot_of = {sid: positions[i] for i, sid in enumerate(starters) if i < len(positions) and sid and sid != "0"}
    counted = side.get("players_points") or {}
    now = datetime.fromisoformat(view["now"]) if view.get("now") else None
    def tipped(g: dict) -> bool:
        """Whether the clock says the game has tipped (ESPN's state can lag a minute or two)."""
        return bool(now and g["tip"] and datetime.fromisoformat(g["tip"].replace("Z", "+00:00")) <= now)
    out, locks, mine = [], {}, bool(team.get("is_user"))
    picks = side.get("picks")
    for sid in roster_ids:
        p = view["players"].get(sid)
        if p is None:
            continue
        val = session.valuations.get(p["player_id"]) if p["player_id"] else None
        slot = "IR" if sid in reserve else slot_of.get(sid, "BN")
        pick, answer = (picks or {}).get(sid), manual.get(sid)
        if picks is not None:
            late = over or not mine or any(g["date"] > (answer or "") and (g["state"] != "pre" or tipped(g)) for g in p["games"])
            answer = pick or ("" if late else answer or "")
        marked = [g["date"] for g in p["games"] if game_key(sid, g["date"]) in manual and g["date"] != pick]
        games = [Game(date=g["date"], proj=g["proj"], fp=0.0 if g["date"] in marked else g["fp"], lockable=g["date"] not in marked, started=g["state"] != "pre" or g["fp"] is not None or tipped(g),
                      live=g["state"] == "in" or (g["state"] == "pre" and tipped(g)), tip=g["tip"], final=g["state"] == "post", min=g.get("min"),
                      proj_min=g.get("proj_min"), period=g.get("period", 0), clock=g.get("clock", 0.0), b2b=g.get("b2b", False), vet=p.get("vet", False))
                 for g in p["games"]]
        swing = swing_of(val.per_game_fpts) if val else swing_of([])
        status, when = detect_lock(None if mine else counted.get(sid), p["games"], answer) if slot not in ("BN", "IR") else ("no", None)
        seen = (side.get("seen_locks") or {}).get(sid)
        if seen and sid not in manual and slot not in ("BN", "IR"):
            status, when = "guess" if mine else "locked", seen
        if when in marked:
            status, when = "no", None
        if status == "maybe":
            then = next(g for g in p["games"] if g["date"] == when)
            final = then["state"] == "post"
            status = "guess" if final and then["fp"] >= wait_value([g for g in games if not g.started], swing, p["injury"]) else "maybe"
        locked = next((g["fp"] for g in p["games"] if g["date"] == when), None) if status in ("locked", "guess") else None
        if over and slot not in ("BN", "IR") and picks is not None:
            status, when, locked = "locked", pick or (p["games"][-1]["date"] if p["games"] else None), counted.get(sid) or 0.0
        elif over and slot not in ("BN", "IR") and not (mine and locked is not None):
            pts = None if mine else counted.get(sid)
            same = [g for g in p["games"] if pts is not None and g["fp"] is not None and abs(g["fp"] - pts) < 0.06]
            last = (same or [g for g in p["games"] if not mine or g["date"] not in marked] or [None])[-1]
            status, when = "locked", last["date"] if last else None
            locked = pts if pts is not None else (last or {}).get("fp") or 0.0
        locks[sid] = (status, when, marked, status == "guess" and manual.get(auto_key(sid)) == when)
        out.append(PlanPlayer(sid=sid, name=p["name"], eligibility=p["pos"], games=games, slot=slot, locked=locked,
                              swing=swing, injury=p["injury"]))
    return out, locks, {**side, "over": over}


def locked_scores(session, view: dict, answers: dict[str, str]) -> None:
    """Sets each team's score in a week_view to its locked games alone (the padlocks shown, yours and predicted ones): a
    starter who isn't locked counts for nothing until he is, or until his team's week is over (_plan_players)."""
    teams = {t["roster_id"]: t for t in view["teams"]}
    for side in (m for pair in view["matchups"] for m in pair):
        if side.get("players_points") and side["roster_id"] in teams:
            players = _plan_players(session, view, teams[side["roster_id"]], answers)[0]
            side["points"] = round(sum(p.locked for p in players if p.locked is not None), 2)


LOCK_REMINDER_MIN = 30
GAME_MINUTES = 135


def _team_tag(team: dict) -> dict:
    """A team's identity fields as the frontend's TeamName shows them."""
    return {k: team.get(k) for k in ("roster_id", "name", "user", "avatar", "wins", "losses", "ties", "last", "rank")}


def week_timeline(players, counts: dict[str, int], view: dict, today_seats: dict | None, judge=None) -> dict:
    """The best lineup at every moment from now to the end of the week, for the timeline slider. The lineup changes
    only at check-ins, CHECK_LEAD_MIN before a tip where someone moves in, so you open Sleeper as few times as
    possible: at that check every swap available then happens at once (later players too, e.g. the 9:30 game
    moves in at the 8:45 check for the 9:00 games). A game counts as in progress for GAME_MINUTES after its tip,
    so a player still playing is never swapped out. Each check plans the games still to come (plan_today for the
    next game's day) from the previous lineup, so the moves chain; locked players never move. `judge`: plan_today's."""
    from .weekplan import CHECK_LEAD_MIN, plan_today

    tz = ZoneInfo(view.get("tz") or "America/Chicago")
    first = date.fromisoformat(view["dates"][0])
    monday = first - timedelta(days=first.weekday())
    # A zone ahead of Eastern keeps the NBA's week: its own midnights would cut off Sunday night's games.
    start = max(datetime.combine(monday, datetime.min.time(), z) for z in (tz, ET))
    tz = start.tzinfo
    end = start + timedelta(days=7)
    if not view.get("day") or not view["dates"]:
        return {"start": start.isoformat(), "end": end.isoformat(), "segments": []}

    def at(iso: str) -> datetime:
        """Parse an ISO timestamp."""
        return datetime.fromisoformat(iso.replace("Z", "+00:00"))
    active = [p for p in players if p.slot != "IR"]
    tips = sorted({at(g.tip) for p in active for g in p.games if g.tip and not g.started})

    def starters(seats: dict) -> set[str]:
        """The player ids seated in a starting slot."""
        return {sid for ids in seats.values() for sid in ids}

    def next_day() -> str | None:
        """The date of the next game still to tip."""
        g = min((g for p in active for g in p.games if not g.started), key=lambda g: (g.date, g.tip or "~"), default=None)
        return g.date if g else None
    saved = {id(g): (g.started, g.live) for p in players for g in p.games}
    slots = {p.sid: p.slot for p in players}
    seats = today_seats if today_seats is not None else plan_today(players, counts, next_day() or view["day"], view.get("now")).seats
    segments = [{"date": view["day"], "seats": seats}]
    lead, length = timedelta(minutes=CHECK_LEAD_MIN), timedelta(minutes=GAME_MINUTES)
    for t in tips:
        check = t - lead
        for p in players:
            for g in p.games:
                if g.tip and at(g.tip) <= check:
                    g.started, g.live = True, check < at(g.tip) + length
            if p.slot != "IR" and p.locked is None:
                p.slot = next((s for s, ids in seats.items() if p.sid in ids), "BN")
        d = next_day()
        if d is None:
            break
        nxt = plan_today(players, counts, d, check.isoformat(), judge).seats
        tipping = {p.sid for p in active for g in p.games if g.tip and at(g.tip) == t}
        if (starters(nxt) - starters(seats)) & tipping:
            segments[-1]["to"] = check.astimezone(tz).isoformat()
            seats = nxt
            segments.append({"date": d, "seats": seats})
    for p in players:
        p.slot = slots[p.sid]
        for g in p.games:
            g.started, g.live = saved[id(g)]
    segments[-1]["to"] = end.isoformat()
    return {"start": start.isoformat(), "end": end.isoformat(), "segments": segments}


def _sleeper_points(side: dict) -> float:
    """A team's score this week: its matchup's points, which week_view made its locked games' sum (locked_scores)."""
    return round(side.get("points") or 0.0, 2)


def team_plan(session, view: dict, roster_id: int | None = None, manual: dict[str, str] | None = None, fetch: Fetch | None = None) -> dict:
    """The week plan (engine/weekplan.py) for one team of a week_view (default: yours), with lock status, the
    opponent's outlook, every lock / pass / swap decided by the chance to win the week, and today's lineup."""
    from .calls import ir_words, words
    from .weekplan import (
        _minus_minutes,
        bench_lock_chance,
        best_plan,
        lineup_odds,
        lock_slots,
        plan_today,
        plan_week,
        replaceable,
        replaced_chance,
        scenario_total,
        swap_win_chance,
        team_total,
        win_chance,
    )

    team = next((t for t in view["teams"] if (t["roster_id"] == roster_id if roster_id else t["is_user"])), None)
    if team is None:
        raise ValueError("no such team in this league")
    counts = _slot_counts(view["roster_positions"])
    players, locks, side = _plan_players(session, view, team, manual or {})
    plan = plan_week(players, counts)

    opp = None
    pair = next((pr for pr in view["matchups"] if any(m["roster_id"] == team["roster_id"] for m in pr)), [])
    other = next((m for m in pair if m["roster_id"] != team["roster_id"]), None)
    chance, theirs, outlook = None, None, None
    if other:
        oteam = next(t for t in view["teams"] if t["roster_id"] == other["roster_id"])
        oplayers, olocks, oside = _plan_players(session, view, oteam, manual or {})
        oplan = plan_week(oplayers, counts)
        for _ in range(3):
            mine_t, theirs = team_total(players), team_total(oplayers)
            _, plan = best_plan(players, counts, theirs)
            _, oplan = best_plan(oplayers, counts, mine_t)
        theirs = team_total(oplayers)
        chance = win_chance(team_total(players), theirs)
        for q in players:
            if q.seat is None and q.locked is None and q.x is not None and q.x_final:
                q.lock_at = lock_slots(q, players, counts)
                if q.lock_at:
                    q.win_lock = bench_lock_chance(q, players, counts, q.lock_at[0]["slot"], theirs)
                    q.win_wait = chance
            elif q.win_lock is not None and not q.slot_w:
                q.win_wait = replaced_chance(q, players, counts, theirs)
        outlook = {"safe": round(win_chance(scenario_total(players, True), theirs), 3),
                   "risky": round(win_chance(scenario_total(players, False), theirs), 3)}
        if side["over"] and oside["over"]:   # both done: Sleeper's final scores say who won
            us, them = _sleeper_points(side), _sleeper_points(oside)
            chance = 1.0 if us > them else 0.0 if us < them else 0.5
            outlook = {"safe": chance, "risky": chance}
        opp = {**_team_tag(oteam),
               "expected": oplan.expected,
               "points": _sleeper_points(oside), "locked": sum(1 for v in olocks.values() if v[0] in ("locked", "guess")),
               "games_left": sum(1 for q in oplayers if q.slot != "IR" for g in q.games if not g.started),
               "players": [_player_out(q, olocks) for q in sorted(oplan.players, key=lambda q: (q.seat is None, -q.value))]}

    # same-night locks are decided one at a time, best game first: each later call sees the earlier LOCKs locked in
    # their slot, or two PG/SGs each lock at PG counting on the other to slide to SG
    lockers = sorted((q for q in players if q.seat and q.x is not None and q.x_final and q.locked is None), key=lambda q: -q.x)
    held = [(q, q.slot) for q in lockers]
    for q in lockers:
        q.lock_at = lock_slots(q, players, counts)
        if theirs and q.win_lock is not None and q.lock_at:
            mean, var = team_total(players, skip=q)
            for o in q.lock_at:
                o["win"] = round(win_chance((mean + q.x - (q.lock_at[0]["team"] - o["team"]), var), theirs), 3)
        if q.action == "LOCK" and q.lock_at:
            q.locked, q.slot = q.x, q.lock_at[0]["slot"]
    for q, slot in held:
        q.locked, q.slot = None, slot
    today = view.get("day", view["today"])
    seated = {q.sid for q in players if q.seat}   # the week plan's seats: plan_today moves .seat while it works

    def judge(s, b, call: dict, slot: str) -> tuple[float, float]:
        """(win chance keeping s, swapping b in). When s's finished game is lockable and the card says LOCK, or replacing
        him means b, that is the lock card's question: its two numbers are used, so the card and the call always agree."""
        if s.win_lock is not None and (b.sid in seated if s.sid not in seated else s.action == "LOCK" or (today, b.name) in s.slot_from):
            return s.win_lock, s.win_wait
        return swap_win_chance(players, s, b, call, slot, counts, theirs)
    judge = judge if theirs else None
    t = plan_today(players, counts, today, view.get("now"), judge) if today in view["dates"] else None
    def worded(watch: list[dict]) -> list[dict]:
        """The watch lines with their short wording (calls.words) for the Today page and Telegram."""
        return [{**w, "words": words(w, view["players"].get(w["sid"], {}).get("injury_tag"))} for w in watch]

    reminders = []
    for q in players:
        if q.action == "LOCK" and q.locked is None:
            nxt = next((g for g in q.games if not g.started), None)
            if nxt and nxt.tip:
                done = next(g.date for g in reversed(q.games) if g.fp == q.x)   # the finished game to lock
                wait = q.slot_w if q.slot_w is not None else q.w
                reminders.append({"kind": "lock", "sid": q.sid, "game_date": done, "name": q.name, "slot": q.seat, "by": nxt.tip,
                                  "alarm": _minus_minutes(nxt.tip, LOCK_REMINDER_MIN), "decision": "LOCK",
                                  "x": round(q.x, 1), "wait": round(wait, 1), "win_lock": q.win_lock, "win_wait": q.win_wait})
    timeline = week_timeline(players, counts, view, t.seats if t else None, judge) if view["dates"] else None
    if opp:
        ot = plan_today(oplayers, counts, today, view.get("now")) if today in view["dates"] else None
        opp["today"] = {"date": today, "seats": ot.seats} if ot else None
        opp["timeline"] = week_timeline(oplayers, counts, view, ot.seats if ot else None) if view["dates"] else None
    out_now = ("out_short_term", "out_long_term")
    active = [q for q in players if q.slot != "IR"]
    def tag(q) -> str | None:
        """His Sleeper injury tag (Out, DTD, ...); "Out" when only his injury state says so."""
        return view["players"].get(q.sid, {}).get("injury_tag") or ("Out" if q.injury in (*out_now, "out_season") else None)

    healthy_ir = [q.name for q in players if q.slot == "IR" and not ir_allowed(tag(q), view.get("ir_rules") or {})]
    ir_open = max(0, view.get("reserve_slots", 0) - sum(1 for q in players if q.slot == "IR"))
    outs = (*out_now, "out_season")
    espn = espn_injuries(fetch) if fetch and ir_open and any(q.injury in outs for q in active) else {}

    def long_out(q) -> bool:
        """An unlocked Out player foreseeably gone more than IR_MIN_DAYS. Sleeper IR / out-for-season; else ESPN's return date;
        else (no ESPN row) a structural-injury note, else what the news says."""
        if q.locked is not None or q.injury not in outs:
            return False
        if q.injury in ("out_long_term", "out_season"):
            return True
        if row := espn.get(normalize_name(q.name)):
            return (row["back"] - date.fromisoformat(view["today"])).days > IR_MIN_DAYS
        if ir_worthy(q.injury, view["players"].get(q.sid, {}).get("injury_note")):
            return True
        left = days_still_out(player_news(fetch, q.sid, 8), datetime.now(timezone.utc)) if fetch else None
        return left is not None and left > IR_MIN_DAYS

    def ir_call(q) -> list:
        """His IR call's words: how long (ESPN's estimate, else the news) and the injury (ESPN's, else Sleeper's note)."""
        from ..notify import return_estimate, season_ending  # notify reads the week through this module

        today_d, row = date.fromisoformat(view["today"]), espn.get(normalize_name(q.name))
        part, _, detail = (view["players"].get(q.sid, {}).get("injury_note") or "").partition(": ")[2].partition(" - ")
        if row:
            back = return_estimate(row, today_d)
            days = (back - today_d).days if back else None
            part, detail = (row["part"], row["detail"]) if row.get("part") else (part, detail)
        else:
            left = days_still_out(player_news(fetch, q.sid, 8), datetime.now(timezone.utc)) if fetch else None
            days = round(left) if left and 1 < left < 900 else None   # 999: long, with no date
        return ir_words(q.name, days, q.injury == "out_season" or season_ending(row, today_d), part, detail)

    roster_state = {"active": len(active), "limit": len(view["roster_positions"]), "ir_open": ir_open,
                    "illegal": healthy_ir if len(active) + len(healthy_ir) > len(view["roster_positions"]) else [],
                    "ir_candidates": [ir_call(q) for q in active if ir_allowed(tag(q), view.get("ir_rules") or {}) and long_out(q)] if ir_open else []}
    return {**_team_tag(team),
            "expected": plan.expected, "slots": counts,
            "points": _sleeper_points(side), "win_chance": round(chance, 3) if chance is not None else None, "win_exact": chance,
            "outlook": outlook,
            "games_left": sum(1 for q in players if q.slot != "IR" for g in q.games if not g.started),
            "players": [{**_player_out(q, locks), "replaceable": q.slot == "IR" or replaceable(q, players, counts)}
                        for q in sorted(plan.players, key=lambda q: (q.seat is None, -q.value))],
            "today": {"date": today, "seats": t.seats, "moves": t.moves, "watch": worded(reminders + t.watch),
                      "odds": lineup_odds(players, counts, today)} if t else
                     ({"date": today, "seats": {}, "moves": [], "watch": worded(reminders)} if reminders else None),
            "roster": roster_state, "timeline": timeline,
            "opponent": opp}


def _player_out(q, locks: dict) -> dict:
    """A plan player as the API returns him: ids, slot, seat, value, swing, lock state and the win chances."""
    status, when, marked, saved = locks.get(q.sid, ("no", None, [], False))
    return {"sid": q.sid, "name": q.name, "pos": q.eligibility, "slot": q.slot, "seat": q.seat, "x": q.x,
            "w": round(q.w, 2), "value": round(q.value, 2), "swing": round(q.swing, 2), "locked": q.locked,
            "lock_status": status, "lock_date": when, "lock_saved": saved, "unlockable": marked, "action": q.action, "why": q.why, "injury": q.injury,
            "win_lock": round(q.win_lock, 3) if q.win_lock is not None else None,
            "win_wait": round(q.win_wait, 3) if q.win_wait is not None else None,
            "slot_w": round(q.slot_w, 2) if q.slot_w is not None else None, "slot_from": [list(d) for d in q.slot_from],
            "lock_at": q.lock_at, "x_final": q.x_final}


INJURY_TTL = 10 * 60   # this week's projections, the injury feed: Sleeper's CDN refreshes them every 10 min (max-age=600)
OUT_TAGS = {"Out", "IR", "Sus", "Doubtful"}


def sleeper_injuries(fetch: Fetch) -> dict[str, dict]:
    """Every NBA player Sleeper tags as hurt right now: sleeper id -> {sid, name, team, pos, status, group, body, note,
    starter (first on Sleeper's depth chart at his spot)}.
    group "out" (Out, IR, suspended, doubtful) or "q" (questionable / game-time / day-to-day). Colours the depth
    charts' names and fills the Team card's Injuries tab and the News tab's teams report; {} if Sleeper fails.
    Tags come from this week's projections (the week view's cached copy, INJURY_TTL); depth order, which they lack, from
    the /players/nba copy the provider keeps on disk (refreshed at most once a day, as Sleeper asks)."""
    try:
        state = fetch(f"{SLEEPER}/v1/state/nba", WEEK_TTL) or {}
        rows = fetch(f"{SLEEPER}/projections/nba/{state['season']}/{state['week']}?season_type=regular", INJURY_TTL) or []
    except Exception:
        return {}
    feed = {str(e["player_id"]): e.get("player") or {} for e in rows}
    depth = _depth_orders(fetch)
    return {sid: {"sid": sid, "name": p.get("full_name") or f"{p.get('first_name', '')} {p.get('last_name', '')}".strip(),
                  "team": p["team"], "pos": p.get("fantasy_positions") or [], "status": p["injury_status"],
                  "group": "out" if p["injury_status"] in OUT_TAGS else "q",
                  "body": p.get("injury_body_part"), "note": p.get("injury_notes"), "starter": depth.get(sid) == 1}
            for sid, p in feed.items() if p.get("injury_status") and p.get("team")}


def _depth_orders(fetch: Fetch) -> dict[str, int]:
    """sleeper id -> depth chart order, from the provider's once-a-day /players/nba copy ({} without one)."""
    try:
        payload = fetch.platform.load_players_payload()[0]
    except Exception:
        return {}
    return {sid: p["depth_chart_order"] for sid, p in payload.items() if p.get("depth_chart_order")}


def injury_report(hurt: dict[str, dict]) -> list[dict]:
    """The News tab's teams report: every team with an injured player, most starters out first (then starters
    questionable, then everyone out, then everyone hurt): {abbr, starters_out, starters_q, out, q, players: starters
    first, out before questionable}."""
    teams: dict[str, list[dict]] = {}
    for h in hurt.values():
        teams.setdefault(h["team"], []).append(h)
    count = lambda ps, group, starter=False: sum(h["group"] == group and (h.get("starter") or not starter) for h in ps)
    return sorted(({"abbr": t, "starters_out": count(ps, "out", True), "starters_q": count(ps, "q", True),
                    "out": count(ps, "out"), "q": count(ps, "q"),
                    "players": sorted(ps, key=lambda h: (not h.get("starter"), h["group"] != "out", h["name"]))}
                   for t, ps in teams.items()),
                  key=lambda t: (-t["starters_out"], -t["starters_q"], -t["out"], -(t["out"] + t["q"]), t["abbr"]))


TEAM_STAT_KEYS = ("pts", "reb", "ast", "stl", "blk", "to", "pf", "fgm", "fga", "ftm", "fta", "tpm", "tpa")


def team_schedule(schedule: list[dict], abbr: str) -> list[dict]:
    """The Team card's Schedule tab, from Sleeper's season schedule: every game in date order, home or away, the
    opponent and, once it's over, both scores and W / L."""
    out = []
    for g in sorted(schedule, key=lambda g: g["date"]):
        side = "home" if g["home"]["team"] == abbr else "away" if g["away"]["team"] == abbr else None
        if not side:
            continue
        other = g["away" if side == "home" else "home"]
        us, them = g[side].get("points"), other.get("points")
        over = g.get("status") == "complete" and us is not None and them is not None
        out.append({"date": g["date"], "home": side == "home", "opp": other["team"], "status": g.get("status"),
                    "pts": us, "opp_pts": them, "result": ("W" if us > them else "L") if over else None})
    return out


def team_player_stats(session, rows: list[dict], done: set[str], abbr: str) -> list[dict]:
    """The Team card's Stats tab: every player's per-game line for this team (Sleeper's per-game rows, finished games
    only; a traded player counts only his games here): MIN PTS REB AST FG% FT% 3P% STL BLK TO PF, most minutes first.
    His current roster too, at 0 GP before they've played."""
    sums: dict[str, dict | None] = {}
    for e in rows:
        st = e.get("stats") or {}
        if (e.get("team") == abbr and e.get("game_id") in done and st.get("sp")
                and not str(e.get("player_id", "")).startswith("TEAM_")):
            sid = str(e["player_id"])
            s = sums[sid] = sums.get(sid) or dict.fromkeys(("gp", "sp") + TEAM_STAT_KEYS, 0.0)
            s["gp"] += 1
            s["sp"] += float(st["sp"])
            for k in TEAM_STAT_KEYS:
                s[k] += float(st.get(k) or 0)
    for r in session.players.values():
        if r.team_abbr == abbr and r.sleeper_id:
            sums.setdefault(r.sleeper_id, None)
    by_sid = {r.sleeper_id: (pid, r) for pid, r in session.players.items() if r.sleeper_id}
    out = []
    for sid, s in sums.items():
        if sid not in by_sid:
            continue
        pid, r = by_sid[sid]
        ov = session.overrides.get(pid)
        row = {"player_id": pid, "sleeper_id": sid, "name": r.full_name, "pos": list(ov.eligibility) if ov else [], "gp": int(s["gp"]) if s else 0}
        if s:
            g = s["gp"]
            pct = lambda m, a: round(100 * s[m] / s[a], 1) if s[a] else None
            row.update({"min": round(s["sp"] / 60 / g, 1), **{k: round(s[k] / g, 1) for k in ("pts", "reb", "ast", "stl", "blk", "to", "pf", "tpm", "tpa")},
                        "fg_pct": pct("fgm", "fga"), "ft_pct": pct("ftm", "fta"), "tp_pct": pct("tpm", "tpa")})
        out.append(row)
    return sorted(out, key=lambda x: (-(x.get("min") or 0), x["name"]))


def team_news(session, fetch: Fetch, abbr: str) -> list[dict]:
    """The Team card's News tab: the News tab's notes (player_news, RotoWire via Sleeper) on every player of this
    team, newest first. One request per player, in parallel, cached NEWS_TTL."""
    hurt = sleeper_injuries(fetch)
    roster = [(pid, r) for pid, r in session.players.items() if r.team_abbr == abbr and r.sleeper_id]
    with ContextPool(8) as pool:
        notes = list(pool.map(lambda x: player_news(fetch, x[1].sleeper_id), roster))
    out = [{**n, "sid": r.sleeper_id, "player_id": pid, "name": r.full_name, "team": abbr,
            "injury_tag": (hurt.get(r.sleeper_id) or {}).get("status"), "injury_note": (hurt.get(r.sleeper_id) or {}).get("body")}
           for (pid, r), ns in zip(roster, notes) for n in ns]
    return sorted(out, key=lambda n: n["published"] or "", reverse=True)


SLEEPER_NEWS = "https://api.sleeper.com/players/nba/{}/news?limit=12"
NEWS_TTL = 15 * 60
GAME_LOG = 10


INJURY_TAG = re.compile(r"\((?!rest\)|personal\))[a-z][a-z /-]*\)")
INJURY_WORD = re.compile(r"injur|illness|sore|sprain|strain|tear\b|torn|surgery|fractur|concussion|achilles|out indefinitely", re.I)


_WORDS = {"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12}
_NUM = r"(\d+|" + "|".join(_WORDS) + r")"
_SPAN = re.compile(rf"(?:miss|out|sidelined|absence|return|timeline|re-?evaluat\w*).{{0,40}}?\b{_NUM}(?:[\s-]*(?:to|–|-)[\s-]*{_NUM})?(?:\s+more)?[\s-]*(day|week|month)s?\b", re.I)
_SEASON = re.compile(r"rest of the (?:season|year)|for the season|season-ending|out indefinitely|miss the remainder|late-season return|later this season|at some point this season", re.I)
_PAST = re.compile(r"\b(?:past|last|previous|since|ago)\b", re.I)   # "has been out for the past two weeks" is history, not a forecast
_BACK = re.compile(r"cleared to (?:return|play)|has returned|is available|upgraded to (?:probable|questionable)|back in the lineup|expected to play", re.I)
IR_MIN_DAYS = 7
_UNIT_DAYS = {"day": 1, "week": 7, "month": 30}


ESPN_INJURIES = "https://site.web.api.espn.com/apis/site/v2/sports/basketball/nba/injuries"


def espn_injuries(fetch: Fetch) -> dict[str, dict]:
    """ESPN's injury report as {normalized player name: {"back": estimated return date, "what": "Right knee", "part": "Knee", "detail": "Sprain" (or None), "comment": ESPN's
    short note, "fantasy": "OUT" / "GTD" / "OFS", "reported": when ESPN last wrote about it}} (every injured player carries a return date, but see notify.return_estimate); {} if it fails."""
    try:
        data = fetch(ESPN_INJURIES, NEWS_TTL) or {}
        out = {}
        for t in data.get("injuries", []):
            for i in t.get("injuries", []):
                d = i.get("details") or {}
                if d.get("returnDate"):
                    what = " ".join(x for x in (d.get("side"), d.get("type")) if x and x != "Not Specified").lower().capitalize()
                    out[normalize_name(i["athlete"]["displayName"])] = {"back": date.fromisoformat(d["returnDate"][:10]), "what": what, "part": d.get("type"), "detail": d.get("detail"),
                                                                         "comment": i.get("shortComment") or "", "reported": i.get("date") or "",
                                                                         "fantasy": (d.get("fantasyStatus") or {}).get("abbreviation")}
        return out
    except Exception:
        return {}


def days_still_out(news: list[dict], now: datetime) -> float | None:
    """From a player's news (newest first, `player_news` items), how many days he is still expected out, or None when no
    story gives a duration. Reads headline + story: the lower bound of "6-8 weeks" / "at least six weeks", counted from the
    story's date; "rest of the season" is 999; a newer "cleared to return" beats an older duration. Week-to-week and
    day-to-day give no number, so they never count."""
    for n in news:
        text = f"{n['headline']} {n['story']}"
        if _BACK.search(text):
            return 0.0
        end = None
        if _SEASON.search(text):
            end = 999.0
        elif m := next((m for m in _SPAN.finditer(text) if not _PAST.search(m.group(0))), None):
            num = lambda s: int(s) if s.isdigit() else _WORDS[s.lower()]
            end = num(m.group(1)) * _UNIT_DAYS[m.group(3).lower()]
        if end is not None and n.get("published"):
            return end - (now - datetime.fromisoformat(n["published"])).total_seconds() / 86400
    return None


def player_news(fetch: Fetch, sid: str, limit: int = 4) -> list[dict]:
    """Latest fantasy notes (RotoWire, FantasyPros) on one player, from the feed the Sleeper app shows; [] if it fails."""
    try:
        feed = fetch(SLEEPER_NEWS.format(sid), NEWS_TTL) or []
    except Exception:
        return []
    out = []
    for a in feed:
        m = a.get("metadata") or {}
        if not m.get("title"):
            continue
        text = f"{m['title']} {m.get('description') or ''}"
        out.append({"published": datetime.fromtimestamp(a["published"] / 1000, timezone.utc).isoformat() if a.get("published") else None,
                    "headline": m["title"].strip(), "story": (m.get("description") or "").strip(), "source": a.get("source"),
                    "injury": bool(INJURY_TAG.search(text) or INJURY_WORD.search(text))})
    return merge_sources(out)[:limit]


NEWS_STOP = frozenset("that this with from have been were will they their after before over into than about against game games night team".split())
SAME_EVENT_HOURS = 14
PREFERRED_NEWS = "fantasy_pros"   # its headlines carry the injury tag "(knee)" the injury filters read, and a link


def merge_sources(items: list[dict]) -> list[dict]:
    """One entry per event: Sleeper's feed mixes FantasyPros and RotoWire, which report the same event a few minutes to hours apart.
    Two items from different providers are one event when they are within SAME_EVENT_HOURS and share 2+ meaningful words (the
    player's name, the words every headline has, is left out); the PREFERRED_NEWS item is the one kept. Newest first."""
    if len(items) < 2:
        return items
    words = lambda n: {w for w in re.findall(r"[a-z0-9][a-z0-9'-]{3,}", f"{n['headline']} {n['story']}".lower()) if w not in NEWS_STOP}
    name = set.intersection(*[words({"headline": n["headline"], "story": ""}) for n in items])
    when = lambda n: datetime.fromisoformat(n["published"]).timestamp() if n["published"] else 0.0
    kept = []
    for n in sorted(items, key=when, reverse=True):
        mine = words(n) - name
        twin = next((i for i, k in enumerate(kept) if k["source"] != n["source"] and abs(when(k) - when(n)) <= SAME_EVENT_HOURS * 3600
                     and len(mine & (words(k) - name)) >= 2), None)
        if twin is None:
            kept.append(n)
        elif n["source"] == PREFERRED_NEWS and kept[twin]["source"] != PREFERRED_NEWS:
            kept[twin] = n
    return sorted(kept, key=when, reverse=True)


def season_news(view: dict, fetch: Fetch, watch: list[str] = ()) -> dict:
    """The News tab: fantasy notes (RotoWire, via Sleeper) on every player of yours, then on every player the other teams
    roster, newest first. Sleeper's notes feed only works one player at a time (no league-wide feed), so this is one
    request per player, in parallel and cached NEWS_TTL (warm.py keeps it filled). `watch`: watched free agents, covered
    too, under "free" (the view must hold them, week_view(extra=...))."""
    players = view["players"]
    owner = {sid: t for t in view["teams"] for sid in t["players"]}
    free = [s for s in dict.fromkeys(watch) if s not in owner and (players.get(s) or {}).get("player_id")]

    def notes(sid: str) -> list[dict]:
        """A player's news notes with his identity, injury tag and owner."""
        p, t = players[sid], owner.get(sid)
        return [{**n, "sid": sid, "player_id": p["player_id"], "name": p["name"], "team": p.get("team"), "pos": p.get("pos") or [],
                 "injury_tag": p.get("injury_tag"), "injury_note": p.get("injury_note"), "owner": t["name"] if t else None,
                 "user": (t.get("user") or t["name"]) if t else None}
                for n in player_news(fetch, sid)]
    sids = [s for s in [*owner, *free] if s in players and s not in RETIRED]
    with ContextPool(16) as ex:
        every = [n for ns in ex.map(notes, sids) for n in ns]
    every.sort(key=lambda n: n.get("published") or "", reverse=True)
    side = lambda n: "free" if n["sid"] not in owner else "mine" if owner[n["sid"]]["is_user"] else "league"
    return {k: [n for n in every if side(n) == k] for k in ("mine", "league", "free")}


def draft_picks(fetch: Fetch, draft_id: str) -> tuple[dict, list[dict]]:
    """A Sleeper draft and its picks: re-read every DAY_TTL until Sleeper calls it complete, then read once and kept."""
    done = lambda d: isinstance(d, dict) and d.get("status") == "complete"
    draft = fetch_final(fetch, f"{SLEEPER}/v1/draft/{draft_id}", DAY_TTL, done) or {}
    return draft, fetch_final(fetch, f"{SLEEPER}/v1/draft/{draft_id}/picks", DAY_TTL, lambda _: done(draft)) or []


def _last_season_draft(fetch: Fetch, prev_lid: str | None, sid: str) -> list[dict]:
    """His pick in the previous season's draft of this league (Sleeper's previous_league_id): price, team, draft date."""
    if not prev_lid:
        return []
    prev = fetch(f"{SLEEPER}/v1/league/{prev_lid}", WEEK_TTL) or {}
    draft_id = prev.get("draft_id")
    pk = next((p for p in draft_picks(fetch, draft_id)[1] if p.get("player_id") == sid), None) if draft_id else None
    if not pk:
        return []
    users = {u["user_id"]: u.get("display_name") for u in fetch(f"{SLEEPER}/v1/league/{prev_lid}/users", WEEK_TTL) or []}
    owner = {r["roster_id"]: users.get(r.get("owner_id")) for r in fetch(f"{SLEEPER}/v1/league/{prev_lid}/rosters", WEEK_TTL) or []}
    amount = (pk.get("metadata") or {}).get("amount")
    return [{"kind": "drafted", "team": owner.get(pk.get("roster_id")), "price": int(amount) if amount else None,
             "when": draft_picks(fetch, draft_id)[0].get("start_time"), "season": prev.get("season")}]


def acquisitions(session, fetch: Fetch, view: dict, sid: str) -> list[dict]:
    """How he changed hands this season: the draft (auction price, keeper flag) from Sleeper's draft picks, then every
    completed transaction in order: waiver claims (FAAB bid), free-agent pickups, trades (to whom) and drops."""
    lid = session.league.sleeper_league_id
    team = {t["roster_id"]: t.get("user") or t["name"] for t in view["teams"]}
    out = []
    league = fetch(f"{SLEEPER}/v1/league/{lid}", WEEK_TTL) or {}
    draft_id = league.get("draft_id")
    draft, picks = draft_picks(fetch, draft_id) if draft_id else ({}, [])
    drafted_at = draft.get("start_time")
    for pk in picks:
        if pk.get("player_id") == sid:
            amount = (pk.get("metadata") or {}).get("amount")
            if pk.get("is_keeper"):
                out += _last_season_draft(fetch, league.get("previous_league_id"), sid)
            out.append({"kind": "keeper" if pk.get("is_keeper") else "drafted", "team": team.get(pk.get("roster_id")),
                        "price": int(amount) if amount else None, "when": drafted_at})
    moves = []
    for w in range(1, view["week"] + 1):
        url = f"{SLEEPER}/v1/league/{lid}/transactions/{w}"
        if w == view["week"]:
            moves += fetch(url, LIVE_TTL) or []
            continue
        over = (_week_ended_days(fetch, session.league.roster_season.split("-")[0], w) or 0) >= 1
        moves += fetch_final(fetch, url, DAY_TTL, lambda ts: over and not any(t.get("status") == "pending" for t in ts)) or []
    for t in sorted(moves, key=lambda t: t.get("status_updated") or 0):
        adds, drops = t.get("adds") or {}, t.get("drops") or {}
        if t.get("status") != "complete" or sid not in adds and sid not in drops:
            continue
        if sid in adds:
            bid = (t.get("settings") or {}).get("waiver_bid") if t.get("type") == "waiver" else None
            kind = {"waiver": "claimed", "free_agent": "picked up", "trade": "traded to"}.get(t.get("type"), "added")
            out.append({"kind": kind, "team": team.get(adds[sid]), "price": bid, "when": t.get("status_updated")})
        else:
            out.append({"kind": "dropped", "team": team.get(drops[sid]), "price": None, "when": t.get("status_updated")})
    return out


def next_keeper_price(session, fetch: Fetch, acquired: list[dict]) -> int | None:
    """What keeping him next season would cost: the league's price rule on his latest price in acquisitions() (the
    auction, the keeper price or his winning bid; a free-agent add starts from nothing; a trade changes nothing). None
    outside a Sleeper keeper league (settings.type 1) with an auction, and when nobody has him."""
    keeper = session.league.keeper
    league = fetch(f"{SLEEPER}/v1/league/{session.league.sleeper_league_id}", WEEK_TTL) or {}
    if not keeper.enabled or (league.get("settings") or {}).get("type") != 1 or not league.get("draft_id"):
        return None
    if not acquired or acquired[-1]["kind"] == "dropped" or draft_picks(fetch, league["draft_id"])[0].get("type") != "auction":
        return None
    last = None
    for a in acquired:
        if a["kind"] in ("drafted", "keeper", "claimed"):
            last = a["price"]
        elif a["kind"] == "picked up":
            last = 0
    return keeper.escalation.price(last) if last is not None else None


TEAM_STATS = ("pts", "reb", "ast", "blk", "stl", "tpm", "tpa", "fga", "to")


def team_ranks(rows: list[dict], team: str, done: set[str]) -> dict | None:
    """One NBA team's per-game offense (its own box scores) and defense (what its opponents put up against it), each
    stat ranked among every team (1 = best: most made, fewest allowed; turnovers the other way round). From Sleeper's
    per-game TEAM_ rows (stats/nba/{year}/{week}); the Sleeper app shows these ranks, its API sends only the totals.
    done: the schedule's finished game ids; a game in progress would count its half box score as a whole game.
    {games, teams, offense: {stat: {v, rank}}, defense: {...}} or None before his team has played."""
    sums = {"offense": {}, "defense": {}}
    games = {"offense": {}, "defense": {}}
    for e in rows:
        if not str(e.get("player_id", "")).startswith("TEAM_") or not e.get("opponent") or e.get("game_id") not in done:
            continue
        for side, t in (("offense", e["team"]), ("defense", e["opponent"])):
            s = sums[side].setdefault(t, {})
            for k in TEAM_STATS:
                s[k] = s.get(k, 0.0) + float((e.get("stats") or {}).get(k) or 0)
            games[side][t] = games[side].get(t, 0) + 1
    if team not in sums["offense"]:
        return None
    out = {"games": games["offense"][team], "teams": len(sums["offense"])}
    for side in ("offense", "defense"):
        per = {t: {k: v / games[side][t] for k, v in s.items()} for t, s in sums[side].items()}
        out[side] = {}
        for k in TEAM_STATS:
            more_is_better = (k == "to") == (side == "defense")
            mine = per[team][k]
            better = sum(1 for t in per if (per[t][k] > mine if more_is_better else per[t][k] < mine))
            out[side][k] = {"v": round(mine, 1), "rank": better + 1}
    return out


def next_game_of(week_games: list[dict], season_log: list[dict], team: str | None, fetch: Fetch, today: str) -> dict | None:
    """His next game that hasn't tipped: from this week's games when one is left (they carry ESPN's event, tip and records),
    else the next date in the season schedule, filled in from that day's ESPN scoreboard so the game card can open it."""
    g = next((x for x in week_games if x.get("state") == "pre"), None)
    if g or not team:
        return g
    row = next((r for r in season_log if r.get("status") == "pre_game" and r["date"] > today), None)
    if not row:
        return None
    espn = (espn_day_safe(fetch, row["date"], date.fromisoformat(today)) or {}).get(team) or {}
    return {**row, "state": "pre", **{k: espn.get(k) for k in ("tip", "event", "record", "opp_record")}}


def season_player(session, fetch: Fetch, player_id: int, week: int | None = None) -> dict:
    """Owner, this week's games, recent game log, ranks and news for any player (rostered or not)."""
    rec = session.players.get(player_id)
    if rec is None or not rec.sleeper_id:
        raise ValueError("unknown player")
    sid = rec.sleeper_id
    view = week_view(session, fetch, week, extra=(sid,))
    owner = next((t for t in view["teams"] if sid in t["players"]), None)
    me = view["players"].get(sid, {})

    year, log = session.league.roster_season.split("-")[0], []
    for w in range(view["week"], 0, -1):
        rows = [e for e in week_stats(fetch, year, w, w == view["week"])
                if str(e.get("player_id")) == sid and (e.get("stats") or {}).get("sp")]
        for e in sorted(rows, key=lambda e: e["date"], reverse=True):
            st = e["stats"]
            log.append({"date": e["date"], "opp": e.get("opponent"), "fp": round(actual_fp(st, session.league.scoring), 2),
                        "min": round(float(st.get("sp") or 0) / 60, 1), "pts": st.get("pts"), "reb": st.get("reb"),
                        "ast": st.get("ast"), "stl": st.get("stl"), "blk": st.get("blk"), "to": st.get("to"),
                        "pf": st.get("pf"), "pm": st.get("plus_minus")})
        if len(log) >= GAME_LOG:
            break

    team_abbr = me.get("team") or rec.team_abbr
    played, season_rows = {}, []
    for w in range(1, view["week"] + 1):
        rows = week_stats(fetch, year, w, w == view["week"])
        season_rows += rows
        for e in rows:
            if str(e.get("player_id")) == sid and (e.get("stats") or {}).get("sp"):
                played[e["date"]] = e["stats"]
    season_log, schedule = [], season_schedule(fetch, year)
    for g in sorted(schedule, key=lambda g: g["date"]):
        side = "home" if g["home"]["team"] == team_abbr else "away" if g["away"]["team"] == team_abbr else None
        if not side:
            continue
        other = g["away" if side == "home" else "home"]
        st = played.get(g["date"])
        row = {"week": int(g["week"]), "date": g["date"], "opp": other["team"], "home": side == "home", "status": g.get("status"),
               "team_pts": g[side].get("points"), "opp_pts": other.get("points")}
        if st:
            row.update({"fp": round(actual_fp(st, session.league.scoring), 2), "min": round(float(st.get("sp") or 0) / 60, 1),
                        **{k: int(st.get(k) or 0) for k in ("pts", "reb", "ast", "stl", "blk", "to", "pf", "fgm", "fga", "tpm", "tpa", "ftm", "fta")},
                        "pm": int(st.get("plus_minus") or 0)})
        season_log.append(row)
    games_played = [r for r in season_log if "fp" in r]
    done = [r for r in games_played if r["status"] == "complete"]
    averages = log_averages(done)
    last = games_played[-1] if games_played else None
    if last:
        wk = next((x for x in me.get("games", []) if x["date"] == last["date"]), None)
        last = {**last, "team": team_abbr, "state": wk["state"] if wk else "post", "detail": wk.get("detail") if wk else "Final",
                "team_pts": (wk or {}).get("score") or last["team_pts"], "opp_pts": (wk or {}).get("opp_score") or last["opp_pts"],
                "event": (wk or {}).get("event") or ((espn_day_safe(fetch, last["date"], date.fromisoformat(view["today"])) or {}).get(team_abbr) or {}).get("event")}
    research = (fetch(f"{SLEEPER}/players/nba/research/regular/{year}/{view['week']}", WEEK_TTL) or {}).get(sid) or {}
    next_game = next_game_of(me.get("games", []), season_log, team_abbr, fetch, view["today"])

    adp = sorted(((r.projection or {}).get("adp_std"), pid) for pid, r in session.players.items()
                 if (r.projection or {}).get("adp_std"))
    overall = next((i for i, (_, pid) in enumerate(adp, 1) if pid == player_id), None)
    main = rec.fantasy.position if rec.fantasy else None
    same = [pid for _, pid in adp if main and session.players[pid].fantasy and session.players[pid].fantasy.position == main]
    pos_rank = f"#{same.index(player_id) + 1} {main}" if player_id in same else None
    slot = None
    if owner:
        order, at = view["roster_positions"], owner["starters"].index(sid) if sid in owner["starters"] else None
        slot = "IR" if sid in owner["reserve"] else "Bench" if at is None else order[at] if at < len(order) else "Starter"
    acquired = acquisitions(session, fetch, view, sid)
    return {"player_id": player_id, "sleeper_id": sid, "team": team_abbr, "week": view["week"], "today": view["today"],
            "owner": {"name": owner["name"], "is_user": owner["is_user"], "roster_id": owner["roster_id"], "slot": slot} if owner else None,
            "games": me.get("games", []), "injury": me.get("injury", "healthy"), "injury_tag": me.get("injury_tag"),
            "injury_note": me.get("injury_note", ""),
            "retired": me.get("retired", False), "game_log": log[:GAME_LOG], "overall_rank": overall, "pos_rank": pos_rank,
            "team_ranks": team_ranks(season_rows, team_abbr, {g.get("game_id") for g in schedule if g.get("status") == "complete"})
            if team_abbr else None,
            "acquired": acquired, "next_keeper_price": next_keeper_price(session, fetch, acquired) if owner else None,
            "season_log": season_log, "averages": averages, "games_played": len(done), "last_game": last, "next_game": next_game,
            "owned": research.get("owned"), "started": research.get("started"),
            "news": player_news(fetch, sid)}


FAAB_TOTAL = 100
WAIVER_TYPES = {0: "rolling", 1: "reverse standings", 2: "FAAB"}
WAIVER_SHOW = 25
SLEEPER_RESEARCH = "https://api.sleeper.com/players/nba/research/regular/{year}/{week}"


AVG_STATS = ("pts", "reb", "ast", "stl", "blk", "tpm", "tpa", "to")


def next_waiver_run(now: datetime, days: list[int], hour: int) -> datetime:
    """The next time claims process after `now` (aware, league time): one of `days` (Mon = 0) at `hour`."""
    for d in range(8):
        t = (now + timedelta(days=d)).replace(hour=hour, minute=0, second=0, microsecond=0)
        if t.weekday() in days and t > now:
            return t
    raise ValueError("no waiver run day set")


def season_averages(rows: list[dict], sids: set[str], done: set[str], scoring) -> dict[str, dict]:
    """Per-game averages over his finished games (done: the schedule's complete game ids; a game in progress would
    count its first half as a whole game) from Sleeper's per-game rows: FP in the league's scoring and AVG_STATS."""
    sums: dict[str, dict] = {}
    score = scorer(scoring)
    for e in rows:
        sid, st = str(e.get("player_id")), e.get("stats") or {}
        if sid in sids and st.get("sp") and e.get("game_id") in done:
            s = sums.setdefault(sid, dict.fromkeys(("gp", "fp", "min") + AVG_STATS, 0.0))
            s["gp"] += 1
            s["fp"] += score(st)
            s["min"] += float(st.get("sp") or 0) / 60
            for k in AVG_STATS:
                s[k] += float(st.get(k) or 0)
    return {sid: {"gp": int(s["gp"]), "fp": round(s["fp"] / s["gp"], 2), **{k: round(s[k] / s["gp"], 1) for k in ("min",) + AVG_STATS}}
            for sid, s in sums.items()}


def league_players(session, fetch: Fetch, view: dict) -> dict:
    """The Research tab: every player who has played this season or is on a roster, with who has him (roster id, None for a
    free agent), his age and his season per-game averages (season_averages) from Sleeper's box scores."""
    year, week = session.league.roster_season.split("-")[0], view["week"]
    schedule = season_schedule(fetch, year)
    done = {g.get("game_id") for g in schedule if g.get("status") == "complete"}
    rows = [e for w in range(1, week + 1) for e in week_stats(fetch, year, w, w == week)]
    owner = {sid: t["roster_id"] for t in view["teams"] for sid in t["players"]}
    by_sid = {r.sleeper_id: (pid, r) for pid, r in session.players.items() if r.sleeper_id}
    avg = season_averages(rows, set(by_sid) | set(owner), done, session.league.scoring)
    tags, seen = view.get("injury_tags", {}), view.get("players", {})
    out = []
    for sid in set(avg) | set(owner):
        pid, r = by_sid.get(sid, (None, None))
        p = seen.get(sid) or {}
        if r is None and not p:
            continue
        out.append({"player_id": pid or p.get("player_id"), "sleeper_id": sid, "name": r.full_name if r else p["name"],
                    "team": r.team_abbr if r else p.get("team"),
                    "pos": p.get("pos") or list(getattr(session.overrides.get(pid), "eligibility", None) or []),
                    "age": r.bio.age if r else None, "owner": owner.get(sid), "injury_tag": tags.get(sid), "season": avg.get(sid)})
    return {"players": out, "nba_teams": nba_team_stats(rows, schedule, done, session.league.scoring, view.get("team_games", {}))}


NBA_TEAM_STATS = ("pts", "reb", "ast", "stl", "blk", "tpm", "tpa", "to")


def nba_team_stats(rows: list[dict], schedule: list[dict], done: set[str], scoring, team_games: dict) -> list[dict]:
    """Every NBA team's season so far, finished games only: W-L (schedule), its box score per game and the points it
    allows (Sleeper's TEAM_ rows), the fantasy points per game its players score and its opponents' players score against
    it (player rows, league scoring), and its games this fantasy week."""
    box: dict[str, dict] = {}
    score = scorer(scoring)
    for e in rows:
        sid, st, g = str(e.get("player_id", "")), e.get("stats") or {}, e.get("game_id")
        if g not in done or not e.get("team") or not e.get("opponent"):
            continue
        mine = box.setdefault(e["team"], {"games": set(), "fp": 0.0, "fp_allowed": 0.0, "pts_allowed": 0.0, **dict.fromkeys(NBA_TEAM_STATS, 0.0)})
        them = box.setdefault(e["opponent"], {"games": set(), "fp": 0.0, "fp_allowed": 0.0, "pts_allowed": 0.0, **dict.fromkeys(NBA_TEAM_STATS, 0.0)})
        if sid.startswith("TEAM_"):
            mine["games"].add(g)
            for k in NBA_TEAM_STATS:
                mine[k] += float(st.get(k) or 0)
            them["pts_allowed"] += float(st.get("pts") or 0)
        elif st.get("sp"):
            fp = score(st)
            mine["fp"] += fp
            them["fp_allowed"] += fp
    record: dict[str, list[int]] = {}
    for g in schedule:
        h, a = g.get("home") or {}, g.get("away") or {}
        if g.get("status") == "complete" and h.get("points") is not None and a.get("points") is not None:
            for us, them in ((h, a), (a, h)):
                record.setdefault(us["team"], [0, 0])[0 if us["points"] > them["points"] else 1] += 1
    out = []
    for team, b in box.items():
        n = len(b["games"])
        if not n:
            continue
        won, lost = record.get(team, [0, 0])
        per = {k: round(b[k] / n, 1) for k in ("fp", "fp_allowed", "pts_allowed") + NBA_TEAM_STATS}
        out.append({"abbr": team, "gp": n, "wins": won, "losses": lost, **per, "diff": round(per["pts"] - per["pts_allowed"], 1),
                    "games_week": team_games.get(team, 0)})
    return out


TOP_FREE_GP = 2   # games in the week before a free agent's average counts for Top free agents


def best_by_position(ranked: list[tuple[str, list[str]]]) -> list[tuple[str, str]]:
    """(position, id) for PG, SG, SF, PF and C from (id, eligibility) pairs ranked best first: each position takes the
    best player who can play it and isn't already shown at an earlier one."""
    out, used = [], set()
    for pos in ("PG", "SG", "SF", "PF", "C"):
        sid = next((s for s, elig in ranked if pos in elig and s not in used), None)
        if sid:
            used.add(sid)
            out.append((pos, sid))
    return out


def top_free_agents(session, fetch: Fetch, view: dict, week: int) -> list[dict]:
    """The best healthy free agent at each position by FP per game in `week` (view: the current week, for who is free)."""
    year = session.league.roster_season.split("-")[0]
    done = {g.get("game_id") for g in season_schedule(fetch, year) if g.get("status") == "complete"}
    rostered = {sid for t in view["teams"] for sid in t["players"]}
    tags = view.get("injury_tags", {})
    free = {r.sleeper_id: (pid, r) for pid, r in session.players.items()
            if r.sleeper_id and r.sleeper_id not in rostered and r.team_abbr and r.sleeper_id not in RETIRED
            and r.sleeper_status != "RET" and tags.get(r.sleeper_id) not in ("Out", "IR")}
    rows = week_stats(fetch, year, week, week == view["week"])
    avg = {sid: a for sid, a in season_averages(rows, set(free), done, session.league.scoring).items() if a["gp"] >= TOP_FREE_GP}
    elig = {sid: list(getattr(session.overrides.get(free[sid][0]), "eligibility", [])) for sid in avg}
    return [{"slot": pos, "player_id": free[sid][0], "sleeper_id": sid, "name": free[sid][1].full_name, "team": free[sid][1].team_abbr,
             "pos": elig[sid], "injury_tag": tags.get(sid), "fp": avg[sid]["fp"]}
            for pos, sid in best_by_position([(sid, elig[sid]) for sid in sorted(avg, key=lambda s: -avg[s]["fp"])])]


RISE_MIN = 4   # minutes a game a free agent must have gained to be on the rise


def form(rows: list[dict], done: set, scoring, today: date) -> dict[str, dict]:
    """sid -> {"min", "fp", "gp"} per game over the last 7 days, and the same over the 3 weeks before as "was" (None when
    he didn't play then), from Sleeper's box scores of finished games."""
    week, month = (today - timedelta(days=7)).isoformat(), (today - timedelta(days=28)).isoformat()
    games: dict[str, tuple[list, list]] = {}
    score = scorer(scoring)
    for e in rows:
        st = e.get("stats") or {}
        if st.get("sp") and e.get("game_id") in done and e["date"] >= month:
            games.setdefault(str(e["player_id"]), ([], []))[e["date"] < week].append((st["sp"] / 60, score(st)))
    avg = lambda gs: {"min": round(sum(m for m, _ in gs) / len(gs)), "fp": round(sum(f for _, f in gs) / len(gs), 1), "gp": len(gs)} if gs else None
    return {sid: {**avg(new), "was": avg(old)} for sid, (new, old) in games.items() if new}


def on_the_rise(now: dict[str, dict], free: set[str], mine: list[str]) -> dict:
    """The Waivers tab's top panel from `form`: up to 5 free agents whose minutes and points both grew (2+ games in the last
    week, 3+ before it), best lately first, and your two lowest scorers of that week to compare them with."""
    up = [(sid, f) for sid, f in now.items() if sid in free and f["gp"] >= 2 and f["was"] and f["was"]["gp"] >= 3
          and f["min"] - f["was"]["min"] >= RISE_MIN and f["fp"] > f["was"]["fp"]]
    low = sorted(((sid, now[sid]) for sid in mine if sid in now and now[sid]["gp"] >= 2), key=lambda x: x[1]["fp"])[:2]
    return {"rising": sorted(up, key=lambda x: -x[1]["fp"])[:5], "weakest": low}


def free_to_watch(top: list[dict], rising: list[tuple[str, dict]], now: dict[str, dict], who) -> list[dict]:
    """The Waivers tab's Free agents to watch: the best at each position last week (top_free_agents), then the others on
    the rise, as one list; a player in both appears once. `now` is `form`, `who` makes a player's card."""
    out = {p["sleeper_id"]: {**who(p["sleeper_id"], now.get(p["sleeper_id"]) or {}), "best": p["slot"], "week_fp": p["fp"], "rising": False}
           for p in top}
    for sid, f in rising:
        out.setdefault(sid, {**who(sid, f), "best": None, "week_fp": None})["rising"] = True
    return list(out.values())


def waivers(session, fetch: Fetch, view: dict) -> dict:
    """The best free agents in this league by how many Sleeper leagues roster them (Sleeper's research data, the
    "% rostered" its app shows; undocumented, on api.sleeper.com), with % started,
    his season averages and the games he plays once a claim lands (the next waiver run: this week after it and next); and
    the free agents to watch (free_to_watch)."""
    waiver = view.get("waiver")
    if waiver is None:
        return {"error": "Couldn't receive Sleeper waiver and FAAB data.", "claims": []}
    tz = ZoneInfo(view.get("tz") or "America/Chicago")
    lg = session.league
    wtz = ZoneInfo(lg.waiver_timezone) if lg.waiver_timezone else tz
    now_w = datetime.fromisoformat(view["now"]).astimezone(wtz) if view.get("now") else datetime.now(wtz)
    run = next_waiver_run(now_w, lg.waiver_days, lg.waiver_hour)
    lands = run.astimezone(ET).date().isoformat()   # a game date
    year, week = session.league.roster_season.split("-")[0], view["week"]
    schedule = season_schedule(fetch, year)
    after: dict[tuple[str, int], int] = {}
    for g in schedule:
        if g["date"] >= lands and int(g["week"]) in (week, week + 1):
            for side in ("home", "away"):
                key = (g[side]["team"], int(g["week"]))
                after[key] = after.get(key, 0) + 1
    me = next(t for t in view["teams"] if t["is_user"])
    rostered = {sid for t in view["teams"] for sid in t["players"]}
    try:
        research = fetch(SLEEPER_RESEARCH.format(year=year, week=week), WEEK_TTL) or {}
    except Exception:
        return {"error": "Couldn't reach Sleeper's ownership data.", "claims": []}
    free = sorted(((pid, research[r.sleeper_id]) for pid, r in session.players.items()
                   if r.sleeper_id in research and r.sleeper_id not in rostered and r.team_abbr
                   and r.sleeper_id not in RETIRED and r.sleeper_status != "RET"),
                  key=lambda x: -(x[1].get("owned") or 0))[:WAIVER_SHOW]
    rows = {r.player_id: r for r in session.rank([], [pid for pid, _ in free])}
    stat_rows = [e for w in range(1, week + 1)
                 for e in week_stats(fetch, year, w, w == week)]
    done = {g.get("game_id") for g in schedule if g.get("status") == "complete"}
    by_sid = {r.sleeper_id: (pid, r) for pid, r in session.players.items() if r.sleeper_id}
    tags = view.get("injury_tags", {})
    pickable = {sid for sid, (_, r) in by_sid.items() if sid not in rostered and r.team_abbr and tags.get(sid) not in ("Out", "IR")}
    now = form(stat_rows, done, lg.scoring, date.fromisoformat(view["today"]))
    rise = on_the_rise(now, pickable,
                       [sid for sid in me["players"] if sid not in (me.get("reserve") or [])])
    who = lambda sid, f: {"player_id": by_sid[sid][0], "sleeper_id": sid, "name": by_sid[sid][1].full_name, "team": by_sid[sid][1].team_abbr,
                          "pos": getattr(session.overrides.get(by_sid[sid][0]), "eligibility", []), "injury_tag": tags.get(sid), **f}
    avg = season_averages(stat_rows, {rows[pid].sleeper_id for pid, _ in free if pid in rows}, done, session.league.scoring)
    out = []
    for pid, res in free:
        r = rows.get(pid)
        if r:
            out.append({"player_id": pid, "sleeper_id": r.sleeper_id, "name": r.full_name, "team": r.team_abbr,
                        "pos": r.eligibility, "owned": res.get("owned"), "started": res.get("started"),
                        "injury": r.injury_status,
                        "injury_tag": view.get("injury_tags", {}).get(r.sleeper_id), "season": avg.get(r.sleeper_id),
                        "games_left": after.get((r.team_abbr, week), 0), "games_next": after.get((r.team_abbr, week + 1), 0)})
    budget = view.get("faab_budget", FAAB_TOTAL)
    over = view.get("dates") and view["today"] > view["dates"][-1]
    last = week if over else week - 1   # the newest finished week
    faab = waiver["type"] == "FAAB"
    return {"faab_left": budget - (me.get("faab_used") or 0), "claims": out, "budget": budget if faab else None,
            "type": waiver["type"], "next_run": run.isoformat(),
            "runs": [next_waiver_run(now_w, [d], lg.waiver_hour).isoformat() for d in lg.waiver_days],
            "weakest": [who(sid, f) for sid, f in rise["weakest"] if sid in by_sid],
            "watch": free_to_watch(top_free_agents(session, fetch, view, last) if last else [],
                                   [(sid, f) for sid, f in rise["rising"] if sid in by_sid], now, who)}
