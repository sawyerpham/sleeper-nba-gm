"""Keeps premium owners' Sleeper data fetched ahead of time, so opening News or Waivers doesn't wait for hundreds of calls."""

from __future__ import annotations

import logging
import threading
import time

from .core.api.deps import _session
from .lockin.service import NEWS_TTL, http_fetch, read_watch, season_news, season_starters, sleeper_injuries, waivers, week_view

log = logging.getLogger(__name__)

EVERY_S = 10 * 60   # under NEWS_TTL, so what a page reads is always still fresh


def warm_once(state) -> None:
    """One round over every league whose owner has premium (and up), on the background share of the Sleeper budget. A
    note that would expire before the next round is fetched again. One league's failure doesn't stop the others."""
    cached = http_fetch(state.platform, background=True)

    def fetch(url: str, ttl: int):
        return cached(url, EVERY_S - 60 if ttl == NEWS_TTL else ttl)
    fetch.platform = state.platform

    for lid in state.leagues.list_ids():
        owner = state.accounts.user(state.accounts.owner(lid) or 0)
        if not owner or not owner["telegram"]:
            continue
        try:
            session = _session(state, lid)
            sids = [session.players[p].sleeper_id for p in read_watch(state.store, lid) if p in session.players and session.players[p].sleeper_id]
            view = week_view(session, fetch, extra=tuple(sids))
            season_news(view, fetch, sids)
            sleeper_injuries(fetch)
            season_starters(fetch)
            waivers(session, fetch, view)
        except Exception as exc:
            log.info("warm skipped %s: %s", lid, exc)


def start(state) -> None:
    """Run warm_once now and every EVERY_S in a daemon thread."""
    def loop() -> None:
        while True:
            try:
                warm_once(state)
            except Exception:
                log.warning("warm round failed", exc_info=True)
            time.sleep(EVERY_S)
    threading.Thread(target=loop, daemon=True, name="warm").start()
