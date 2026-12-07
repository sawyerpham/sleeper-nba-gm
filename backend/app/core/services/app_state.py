
from __future__ import annotations

import logging
import threading
from datetime import datetime, timezone
from typing import Iterable

from nba_fantasy_shared.models.export import DraftExport
from nba_fantasy_shared.models.league import LeagueSettings, Manager
from nba_fantasy_shared.models.players import ALL_POSITIONS, PlayerOverrides, PlayerRecord, PlayerValuation
from nba_fantasy_shared.models.scoring import ScoringSettings
from nba_fantasy_shared.providers.base import FantasyPlatformProvider, StatsProvider
from nba_fantasy_shared.providers.sleeper_provider import PLAYERS_CACHE_REL, fantasy_attributes_from_entry
from nba_fantasy_shared.reconcile.names import normalize_name
from nba_fantasy_shared.scoring import blend_availability
from nba_fantasy_shared.storage import JsonStore

from ... import config
from ...accounts import Accounts
from ...history import DB_NAME, career_id
from ..engine.session import DraftSession
from .league_repository import LeagueRepository, new_document
from .pull_service import PlayerDetailCache, PullService, PullStatus, load_overrides, load_projections, load_records, load_schedule, save_overrides
from .sleeper_league import load_details, sleeper_record
from .valuation_service import ValuationService

log = logging.getLogger(__name__)


class PullAlreadyRunning(RuntimeError):
    """Raised when a data pull is requested while one is already running."""
    pass


def _worth_listing(e: dict) -> bool:
    """A Sleeper player the pool should have: on an NBA team, or a free agent people still look up (a veteran in Sleeper's top 400)."""
    if not (e.get("full_name") and e.get("fantasy_positions") and e.get("active")):
        return False
    return bool(e.get("team")) or (e.get("status") == "FA" and (e.get("years_exp") or 0) >= 3 and (e.get("search_rank") or 9999) < 400)


class AppState:
    """Process-wide state: the providers, the JSON store, the player pool and overrides, the background data pull and one DraftSession per league (all guarded by a lock)."""
    def __init__(
        self,
        store: JsonStore,
        stats: StatsProvider,
        platform: FantasyPlatformProvider | None,
        roster_season: str = config.DEFAULT_ROSTER_SEASON,
        stats_season: str = config.DEFAULT_STATS_SEASON,
    ) -> None:
        """Create the state with its providers and seasons; the player pool is loaded separately (load_pool)."""
        self.store = store
        self.stats = stats
        self.platform = platform
        self.roster_season = roster_season
        self.stats_season = stats_season
        self.leagues = LeagueRepository(store)
        self.accounts = Accounts(store.root / "app.db")
        self.details = PlayerDetailCache(store, stats)
        self.players: dict[int, PlayerRecord] = {}
        self.overrides: dict[int, PlayerOverrides] = {}
        self.sessions: dict[str, DraftSession] = {}
        self._lock = threading.RLock()
        self._sleeper_at: datetime | None = None   # the Sleeper players copy the pool was last brought up to date with
        self._pull_thread: threading.Thread | None = None
        self._pull_service: PullService | None = None
        self.last_pull: PullStatus | None = None
        self.load_pool()


    def load_pool(self) -> None:
        """(Re)load the reconciled player pool with Sleeper projections attached, plus the overrides, and refresh any open sessions."""
        with self._lock:
            projections = load_projections(self.store, self.roster_season)
            self.players = {
                r.player_id: r.model_copy(update={"projection": projections.get(r.sleeper_id or "")})
                for r in load_records(self.store, self.roster_season)
            }
            self.overrides = load_overrides(self.store)
            self.schedule_games = load_schedule(self.store, self.roster_season)
            for session in self.sessions.values():
                session.schedule_games = self.schedule_games
                session.players = dict(self.players)
                session.overrides = self.overrides
                session.set_valuations(self.valuations_for(session.league.scoring, session.league.stats_season))
                session.sleeper_details = load_details(self.store, session.league.sleeper_league_id)
                session.sleeper_history = self._history(session.league)
            self._sleeper_at = None
            self.sync_sleeper_players()
        log.info("pool loaded: %d players, %d overrides", len(self.players), len(self.overrides))

    def sync_sleeper_players(self) -> None:
        """Bring the pool (built by a data pull, often weeks ago) up to date with Sleeper's players list whenever a newer daily
        copy is on disk: trades, cuts, positions and popularity, plus players signed since and known free agents. Never calls Sleeper."""
        cached = getattr(self.platform, "cached_players", lambda: None)()
        if not cached or cached[1] == self._sleeper_at or not self.players:
            return
        payload, self._sleeper_at = cached
        fresh, overrides, moved = {}, {}, {}
        for pid, r in self.players.items():
            if e := payload.get(r.sleeper_id or ""):
                fresh[pid] = r.model_copy(update={"team_abbr": e.get("team"), "sleeper_status": e.get("status") or r.sleeper_status,
                                                  "fantasy": fantasy_attributes_from_entry(e)})
                old, pos = self.overrides.get(pid), sorted(fresh[pid].fantasy.fantasy_positions, key=ALL_POSITIONS.index)
                if pos and old and old.eligibility_source == "sleeper" and set(old.eligibility) != set(pos):
                    moved[pid] = old.model_copy(update={"eligibility": pos})
        have = {r.sleeper_id for r in self.players.values()}
        projections = load_projections(self.store, self.roster_season)
        names: dict[str, list[int]] = {}
        for ref in self.stats.list_players(active_only=False):
            names.setdefault(normalize_name(ref.full_name), []).append(ref.player_id)
        for sid, e in payload.items():
            if sid not in have and _worth_listing(e):
                rec, override = sleeper_record(e, sid)
                # Someone who has played before gets his NBA.com id, and with it his past seasons.
                ids = [i for i in names.get(rec.normalized_name, []) if i not in self.players and i not in fresh]
                if ids and rec.bio.birthdate and rec.bio.years_exp and (nba := career_id(self.store.root / DB_NAME, ids, rec.bio.birthdate.year)):
                    rec = rec.model_copy(update={"player_id": nba, "has_stats": True, "match_method": "static_list"})
                    override = override.model_copy(update={"player_id": nba})
                fresh[rec.player_id] = rec.model_copy(update={"projection": projections.get(sid)})
                overrides[rec.player_id] = override
        self.players = {**self.players, **fresh}
        self.overrides = {**overrides, **self.overrides, **moved}
        for session in self.sessions.values():
            session.players = session.engine.players = {**session.players, **fresh}
            session.overrides = self.overrides
            session.engine.overrides = {**overrides, **session.engine.overrides, **moved}
            session.invalidate()

    def _history(self, league: LeagueSettings) -> list[dict]:
        """The cached Sleeper details of the league's history leagues."""
        return [d for d in (load_details(self.store, i) for i in league.sleeper_history_league_ids) if d]

    def valuations_for(self, scoring: ScoringSettings, stats_season: str | None = None) -> dict[int, PlayerValuation]:
        """Valuations for a scoring setup and season (empty when no game logs are cached), with the three-season availability blend applied."""
        service = ValuationService(self.store, stats_season or self.stats_season)
        if not self.store.exists(config.game_logs_rel(service.stats_season)):
            return {}
        return self._blend_availability(service.compute(scoring), service.stats_season)

    def _blend_availability(self, valuations: dict[int, PlayerValuation], stats_season: str) -> dict[int, PlayerValuation]:
        """availability = last season and the two before it, 50/30/20 (seasons before his NBA career skipped);
        one lost season from an otherwise durable player is partly forgiven by age (scoring.blend_availability)."""
        if not self.store.exists(config.AVAILABILITY_HISTORY_REL):
            return valuations
        history = self.store.read_json(config.AVAILABILITY_HISTORY_REL).get("seasons", {})
        seasons = config.prior_seasons(stats_season)
        out = {}
        for pid, v in valuations.items():
            rec = self.players.get(pid)
            exp = rec.bio.years_exp if rec and rec.bio else None
            shares: list[float | None] = [v.availability]
            for k, season in enumerate(seasons, start=2):
                share = history.get(season, {}).get(str(pid))
                in_league = exp >= k if exp is not None else share is not None
                shares.append((share or 0.0) if in_league else None)
            per_season = {stats_season: v.availability, **{s: x for s, x in zip(seasons, shares[1:]) if x is not None}}
            out[pid] = v.model_copy(update={"availability": blend_availability(shares, rec.bio.age if rec and rec.bio else None), "availability_seasons": per_season})
        return out

    def data_status(self) -> dict:
        """Status of the data pool for the Data panel: counts, cache ages in hours, the last pull and the reconcile summary."""
        def age(rel: str) -> float | None:
            """A cache file's age in hours, or None when it doesn't exist."""
            delta = self.store.age(rel)
            return round(delta.total_seconds() / 3600, 2) if delta is not None else None

        reconcile = None
        rel = config.reconcile_rel(self.roster_season)
        if self.store.exists(rel):
            reconcile = self.store.read_json(rel)["report"]
        return {
            "roster_season": self.roster_season,
            "stats_season": self.stats_season,
            "players": len(self.players),
            "overrides": len(self.overrides),
            "caches": {
                "nba_player_pool_hours": age(config.nba_pool_rel(self.roster_season)),
                "game_logs_hours": age(config.game_logs_rel(self.stats_season)),
                "sleeper_players_hours": age(PLAYERS_CACHE_REL),
                "reconcile_hours": age(rel),
                "sleeper_projections_hours": age(config.projections_rel(self.roster_season)),
            },
            "reconcile": reconcile,
            "pull": self.pull_status(),
        }


    def save_overrides(self) -> None:
        """Save the overrides and push them into every open session."""
        with self._lock:
            save_overrides(self.store, self.overrides)
            for session in self.sessions.values():
                session.overrides = self.overrides
                session.invalidate()

    def update_override(self, player_id: int, changes: dict) -> PlayerOverrides:
        """The user's notes (eligibility and injury always come from Sleeper)."""
        if player_id not in self.players:
            raise KeyError(player_id)
        now = datetime.now(timezone.utc)
        current = self.overrides.get(player_id) or PlayerOverrides(player_id=player_id, updated_at=now)
        data = current.model_dump()
        if "notes" in changes:
            data["notes"] = changes["notes"]
        data["updated_at"] = now
        updated = PlayerOverrides.model_validate(data)
        self.overrides[player_id] = updated
        self.save_overrides()
        return updated


    def _injury_map(self) -> dict:
        """The Sleeper injury-tag map from any open session's ranking settings (the defaults when none is open)."""
        for session in self.sessions.values():
            return session.league.ranking.sleeper_injury_map
        return LeagueSettings(league_id="_", name="_").ranking.sleeper_injury_map


    def pull_running(self) -> bool:
        """Whether a pull thread is alive."""
        return self._pull_thread is not None and self._pull_thread.is_alive()

    def pull_status(self) -> dict:
        """Progress of the current or last pull (idle when none has run)."""
        service = self._pull_service
        if service is None:
            return {"state": "idle", "phase": "", "progress": None}
        return service.status.as_dict()

    def start_pull(self, sources: Iterable[str] = ("nba_api", "sleeper"), force_sleeper: bool = False,
                   skip_game_logs: bool = False, wait: bool = False) -> dict:
        """Start a pull on a background thread (PullAlreadyRunning when one is running); when it finishes, adopt its seasons and reload the pool. `wait` blocks until it is done."""
        with self._lock:
            if self.pull_running():
                raise PullAlreadyRunning("a pull is already running")
            service = PullService(self.store, self.stats, self.platform, roster_season=self.roster_season,
                                  stats_season=self.stats_season, injury_map=self._injury_map())
            self._pull_service = service
            sources = list(sources)

            def run() -> None:
                """Thread body: run the pull and record its final status."""
                try:
                    service.run(sources=sources, force_sleeper=force_sleeper, skip_game_logs=skip_game_logs)
                finally:
                    self.last_pull = service.status
                    if service.status.state == "done":
                        if service.roster_season:
                            self.roster_season = service.roster_season
                        if service.stats_season:
                            self.stats_season = service.stats_season
                        try:
                            self.load_pool()
                        except Exception:
                            log.exception("reloading the pool after the pull failed")

            thread = threading.Thread(target=run, name="data-pull", daemon=True)
            self._pull_thread = thread
            thread.start()
        if wait:
            thread.join()
        return self.pull_status()

    def join_pull(self, timeout: float | None = None) -> None:
        """Wait for the pull thread to finish (up to `timeout` seconds)."""
        if self._pull_thread is not None:
            self._pull_thread.join(timeout)


    def list_leagues(self, ids: list[str] | None = None) -> list[dict]:
        """Summaries of the given leagues (default: every league)."""
        return self.leagues.summaries(ids)

    def create_league(self, league: LeagueSettings, managers: list[Manager] | None = None) -> DraftSession:
        """Create and save a new league document, and return its session (FileExistsError when the id is taken)."""
        with self._lock:
            if self.leagues.exists(league.league_id):
                raise FileExistsError(league.league_id)
            doc = new_document(league, managers)
            self.leagues.save(doc)
            return self.get_session(league.league_id)

    def get_session(self, league_id: str) -> DraftSession:
        """The league's DraftSession, built from its document on first use and cached."""
        with self._lock:
            self.sync_sleeper_players()
            session = self.sessions.get(league_id)
            if session is None:
                doc = self.leagues.load(league_id)
                session = DraftSession.from_export(
                    doc, self.players, self.overrides, self.valuations_for(doc.league.scoring, doc.league.stats_season)
                )
                session.overrides = self.overrides
                session.sleeper_details = load_details(self.store, doc.league.sleeper_league_id)
                session.sleeper_history = self._history(doc.league)
                session.schedule_games = self.schedule_games
                self.sessions[league_id] = session
            return session

    def save_session(self, league_id: str) -> DraftExport:
        """Write the league's session back to its document and return it."""
        with self._lock:
            session = self.get_session(league_id)
            session.league.num_managers = len(session.managers)
            doc = session.to_export()
            self.leagues.save(doc)
            return doc

    def sync_league_name(self, league_id: str) -> str | None:
        """Take the linked Sleeper league's current name if it was renamed there; the new name, or None (unchanged,
        unlinked or Sleeper unreachable: a sync never fails over the name)."""
        session = self.get_session(league_id)
        sid = session.league.sleeper_league_id
        if not sid or not hasattr(self.platform, "fetch_league"):
            return None
        try:
            name = (getattr(self.platform.fetch_league(sid), "name", None) or "").strip()
        except Exception:
            return None
        if not name or name == session.league.name:
            return None
        with self._lock:
            session.league.name = name
            self.save_session(league_id)
        return name

    def replace_league_settings(self, league_id: str, league: LeagueSettings) -> DraftSession:
        """Replace a league's settings (the id can't change); recompute valuations when scoring or the stats season changed, and save."""
        with self._lock:
            session = self.get_session(league_id)
            if league.league_id != league_id:
                raise ValueError("league_id cannot be changed")
            scoring_changed = league.scoring.scoring_hash() != session.league.scoring.scoring_hash()
            season_changed = league.stats_season != session.league.stats_season
            session.set_league(league)
            if scoring_changed or season_changed:
                session.set_valuations(self.valuations_for(league.scoring, league.stats_season))
            session.sleeper_details = load_details(self.store, league.sleeper_league_id)
            session.sleeper_history = self._history(league)
            self.save_session(league_id)
            return session

    def delete_league(self, league_id: str) -> None:
        """Delete a league's session and document."""
        with self._lock:
            self.sessions.pop(league_id, None)
            self.leagues.delete(league_id)

    def export_league(self, league_id: str) -> tuple[str, DraftExport]:
        """Save the league and write a timestamped export copy; returns its path and the document."""
        with self._lock:
            doc = self.save_session(league_id)
            rel = self.leagues.export_copy(doc)
            return rel, doc
