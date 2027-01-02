from __future__ import annotations

import logging
import threading
import time
from datetime import datetime, timedelta, timezone

log = logging.getLogger(__name__)

WATCHED_GAP = timedelta(minutes=20)
TIP_SLACK = timedelta(minutes=15)

_record_lock = threading.Lock()


def lineups_rel(sleeper_id: str, week: int) -> str:
    return f"cache/lineups/{sleeper_id}_{week}.json"


def read_lineups(store, sleeper_id: str, week: int) -> dict[str, list[dict]]:
    rel = lineups_rel(sleeper_id, week)
    try:
        return store.read_json(rel) if store.exists(rel) else {}
    except ValueError:
        log.warning("lineup record unreadable: %s", rel)
        return {}


def record_lineups(store, sleeper_id: str, week: int, matchups: list[dict], at: datetime) -> None:
    with _record_lock:
        seen = read_lineups(store, sleeper_id, week)
        for m in matchups:
            starters = sorted(s for s in m.get("starters") or [] if s and s != "0")
            if not starters:
                continue
            spans = seen.setdefault(str(m["roster_id"]), [])
            last = spans[-1] if spans else None
            if last and last["starters"] == starters and at - datetime.fromisoformat(last["to"]) <= WATCHED_GAP:
                last["to"] = at.isoformat()
            else:
                spans.append({"starters": starters, "from": at.isoformat(), "to": at.isoformat()})
        if seen:
            store.write_json(lineups_rel(sleeper_id, week), seen, indent=None)


def _time(iso: str | None) -> datetime | None:
    return datetime.fromisoformat(iso.replace("Z", "+00:00")) if iso else None


def lock_state(spans: list[dict], sid: str, tip: str | None) -> str:
    tipped = _time(tip)
    if not tipped:
        return "unsure"
    benched = [_time(s["to"]) for s in spans if sid not in s["starters"]]
    if any(t >= tipped + TIP_SLACK for t in benched):
        return "no"
    if not any(t >= tipped for t in benched) and any(
            sid in s["starters"] and _time(s["from"]) <= tipped <= _time(s["to"]) for s in spans):
        return "yes"
    return "unsure"


def record_once(state, last: dict[str, float]) -> None:
    from ..notify import QUIET_S, slate_hot
    from .service import DAY_TTL, LEAGUE_URL, LIVE_TTL, SLEEPER, current_week, http_fetch, league_tz, today_ct, week_dates

    fetch = http_fetch(state.platform, background=True)
    hot = slate_hot(fetch, datetime.now(timezone.utc), today_ct())
    done: set[str] = set()
    for league_id in state.leagues.list_ids():
        try:
            league = state.leagues.load(league_id).league
            sleeper_id = league.sleeper_league_id
            if not sleeper_id or sleeper_id in done:
                continue
            done.add(sleeper_id)
            if not hot and time.monotonic() - last.get(sleeper_id, float("-inf")) < QUIET_S:
                continue
            weeks = week_dates(fetch(f"{SLEEPER}/schedule/nba/regular/{league.roster_season.split('-')[0]}", DAY_TTL) or [])
            today = today_ct(league_tz(league))
            if not weeks or today.isoformat() > weeks[max(weeks)][-1]:
                continue
            week = current_week(weeks, today)
            matchups = fetch(f"{LEAGUE_URL}{sleeper_id}/matchups/{week}", LIVE_TTL) or []
            last[sleeper_id] = time.monotonic()
            record_lineups(state.store, sleeper_id, week, matchups, datetime.now(timezone.utc))
        except Exception as exc:
            log.info("lineups not recorded for %s: %s", league_id, exc)


def start(state) -> None:
    from ..notify import POLL_S

    if state.platform is None or not hasattr(state.platform, "session"):
        return
    last: dict[str, float] = {}

    def loop() -> None:
        while True:
            try:
                record_once(state, last)
            except Exception:
                log.warning("lineup round failed", exc_info=True)
            time.sleep(POLL_S)
    threading.Thread(target=loop, daemon=True, name="lineups").start()
