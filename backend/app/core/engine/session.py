"""DraftSession: one league's settings, managers, draft state and player data, wired to the engine.

The session owns the in-memory state the API serves; `to_export()` produces the versioned document
that is both the on-disk league file and the Fantasy Tracker import (DESIGN.md 1.8).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Callable, Mapping

from nba_fantasy_shared.models.draft import DraftState, KeeperHistory
from nba_fantasy_shared.models.export import DraftExport, ExportedPlayer, KeeperBlock
from nba_fantasy_shared.models.league import LeagueSettings, Manager
from nba_fantasy_shared.models.players import PlayerOverrides, PlayerRecord, PlayerValuation
from nba_fantasy_shared.providers.base import utcnow

from . import roster
from .bidding import BidRecommendation, market_rate, recommend_bid
from .budget import ManagerBudget
from .draft_state import DraftEngine, DraftError, KeeperAssignment
from .ranking import RankedPlayer, pool_values, rank_players, scarcity_bonus, schedule_factors
from .spending import SpendingGuide, spending_guide


@dataclass
class ManagerSummary:
    """One manager's row for the room view: money, open slots, roster, strength estimates and drafting habits."""
    manager_id: str
    name: str
    is_user: bool
    budget: ManagerBudget
    open_slots: dict[str, int]
    picks: list[dict]
    stack: dict[str, int]
    is_next_nominator: bool
    behavior: dict
    tendency: dict | None = None


@dataclass
class DraftSession:
    """One league's settings, managers, draft state and player data wired to the engine, with cached rankings and valuations. The API serves from it and `to_export()` produces the league file."""
    league: LeagueSettings
    managers: list[Manager]
    draft: DraftState
    keeper_history: KeeperHistory
    players: dict[int, PlayerRecord]
    overrides: dict[int, PlayerOverrides]
    valuations: dict[int, PlayerValuation]
    now: Callable[[], datetime] = utcnow
    sleeper_details: dict | None = None
    sleeper_history: list[dict] = field(default_factory=list)
    schedule_games: dict[str, dict[str, int]] = field(default_factory=dict)
    _pool_values: dict[int, float] | None = field(default=None, init=False, repr=False)
    _schedule: dict[str, float] | None = field(default=None, init=False, repr=False)
    _scarcity: dict[int, float] = field(default_factory=dict, init=False, repr=False)
    _opening_rate: float | None = field(default=None, init=False, repr=False)

    def __post_init__(self) -> None:
        """Create the draft engine over the session's state."""
        self.engine = DraftEngine(self.league, self.managers, self.draft, self.players, self.overrides, now=self.now)


    def invalidate(self) -> None:
        """Call after any override, valuation, or league-settings change."""
        self._pool_values = None
        self._schedule = None
        self._opening_rate = None
        self.engine.league = self.league
        self.engine.managers = self.managers

    def set_league(self, league: LeagueSettings) -> None:
        """Replace the league settings and invalidate cached rankings."""
        self.league = league
        self.invalidate()

    def set_override(self, override: PlayerOverrides) -> None:
        """Set one player's override and invalidate cached rankings."""
        self.overrides[override.player_id] = override
        self.invalidate()

    def set_valuations(self, valuations: Mapping[int, PlayerValuation]) -> None:
        """Replace the valuations and invalidate cached rankings."""
        self.valuations = dict(valuations)
        self.invalidate()


    def user_manager_id(self) -> str:
        """The id of the manager marked as you (DraftError when none)."""
        user = self.engine.user_manager()
        if user is None:
            raise DraftError("Pick which manager is you in Settings")
        return user.manager_id

    def schedule(self) -> dict[str, float]:
        """Lock-In schedule factor per NBA team for this league's fantasy weeks."""
        if self._schedule is None:
            from ..services.sleeper_league import fantasy_weeks

            weeks, playoffs = fantasy_weeks(self.sleeper_details, self.schedule_games)
            self._schedule = schedule_factors(self.schedule_games, weeks, playoffs)
        return self._schedule

    def pool_values(self) -> dict[int, float]:
        """Every player's value (drafted or not), schedule and position scarcity included."""
        if self._pool_values is None:
            base = pool_values(self.players, self.overrides, self.valuations, self.league.ranking, self.league.scoring,
                               self.schedule())
            eligibility = {pid: o.eligibility for pid, o in self.overrides.items()}
            self._scarcity = scarcity_bonus(base, eligibility, self.league)
            self._pool_values = {pid: max(0.0, v + self._scarcity.get(pid, 0.0)) for pid, v in base.items()}
        return self._pool_values

    def rank(self, my_picks, available_ids) -> list[RankedPlayer]:
        """Rank the available players for the given picks (computes the position-scarcity bonuses first)."""
        self.pool_values()
        return rank_players(self.league, self.players, self.overrides, self.valuations, my_picks, available_ids,
                            self.schedule(), self._scarcity)

    def available_ids(self) -> list[int]:
        """Ids of every player not yet drafted."""
        drafted = self.engine.drafted_ids()
        return [pid for pid in self.players if pid not in drafted]

    def rankings(self, manager_id: str | None = None, limit: int | None = None) -> list[RankedPlayer]:
        """Rankings for a manager (default: you), optionally limited to rosterable players and a row count."""
        manager_id = manager_id or self.user_manager_id()
        rows = self.rank(self.engine.picks_for(manager_id), self.available_ids(),
        )
        if self.league.ranking.hide_unrosterable:
            rows = [r for r in rows if r.rosterable]
        return rows[:limit] if limit else rows

    def recommend(self, player_id: int, manager_id: str | None = None) -> BidRecommendation:
        """The bid recommendation for an available player and a manager (default: you)."""
        manager_id = manager_id or self.user_manager_id()
        if not self.engine.is_available(player_id):
            raise DraftError(f"player {player_id} is not available")
        rows = self.rank(self.engine.picks_for(manager_id), self.available_ids(),
        )
        target = next(r for r in rows if r.player_id == player_id)
        return recommend_bid(
            self.league, self.managers, self.draft.picks, manager_id, target, rows, self.pool_values(),
            self.engine.progress(),
        )

    def opening_rate(self) -> float:
        """$/VAR with full budgets and nobody drafted: the baseline the spending guide measures inflation against."""
        if self._opening_rate is None:
            rows = self.rank([], list(self.players))
            self._opening_rate = market_rate(
                self.league, self.managers, [], (r.value for r in rows), self.pool_values()
            ).dollars_per_var
        return self._opening_rate

    def keeper_start_rate(self):
        """MarketRate at the first nomination: keepers (in the draft once live, else this season's keeper rows) are
        off the board and their cost is out of their managers' budgets. Nobody else's bidding moves it."""
        from nba_fantasy_shared.models.draft import Pick

        keepers = [p for p in self.draft.picks if p.is_keeper]
        if self.draft.status == "setup":
            season = self.league.roster_season
            keepers = [Pick(pick_number=i, player_id=r.player_id, manager_id=r.manager_id, price=r.cost.amount or 0,
                            slot="BN", is_keeper=True, timestamp=utcnow())
                       for i, r in enumerate((r for r in self.keeper_history.records if r.season == season), 1)]
        kept = {p.player_id for p in keepers}
        pool = self.pool_values()
        return market_rate(self.league, self.managers, keepers, (v for pid, v in pool.items() if pid not in kept), pool)

    def start_worth(self, value: float) -> int:
        """Worth at the first nomination: $1 + value above replacement × the post-keeper $ per point."""
        rate = self.keeper_start_rate()
        return round(min(self.league.min_bid + max(0.0, value - rate.replacement) * rate.dollars_per_var, rate.market_cap))

    def spending_guide(self, manager_id: str | None = None, player_id: int | None = None, call_ids=()) -> SpendingGuide:
        """The spending guide for a manager (default: you), with a go / pass call for `player_id` and calls for `call_ids`."""
        manager_id = manager_id or self.user_manager_id()
        rows = self.rank(self.engine.picks_for(manager_id), self.available_ids(),
        )
        return spending_guide(
            self.league, self.managers, self.draft.picks, manager_id, rows, self.pool_values(),
            self.engine.progress(), self.opening_rate(), focus_player_id=player_id, call_ids=call_ids,
        )

    def manager_summaries(self) -> list[ManagerSummary]:
        """Summaries of every manager for the room view, with Sleeper drafting habits and strength estimates."""
        from ..services.sleeper_league import draft_habits, tendencies

        nominator = self.engine.next_nominator()
        habits = tendencies(self.sleeper_details)
        drafts = draft_habits([self.sleeper_details, *self.sleeper_history]) if self.sleeper_details else {}
        by_sleeper = {r.sleeper_id: pid for pid, r in self.players.items() if r.sleeper_id}

        def tendency(m) -> dict | None:
            """A manager's drafting habits (style, top buys) from Sleeper history, or None without any."""
            if not habits and not drafts:
                return None
            t = dict(habits.get(m.sleeper_user_id) or {"style": "new", "top_buys": []})
            d = drafts.get(m.sleeper_user_id) or {}
            t["favorite_teams"] = d.get("favorite_teams", [])
            t["lean"] = d.get("lean")
            t["drafted_before"] = {str(by_sleeper[s]): how for s, how in d.get("drafted", {}).items() if s in by_sleeper}
            return t
        out = []
        for m in self.managers:
            picks = self.engine.picks_for(m.manager_id)
            out.append(
                ManagerSummary(
                    manager_id=m.manager_id,
                    name=m.name,
                    is_user=m.is_user,
                    budget=self.engine.budget(m.manager_id),
                    open_slots=self.engine.open_slots(m.manager_id),
                    picks=[
                        {**p.model_dump(mode="json"),
                         "player_name": self.players[p.player_id].full_name if p.player_id in self.players else str(p.player_id),
                         "team_abbr": self.players[p.player_id].team_abbr if p.player_id in self.players else None}
                        for p in picks
                    ],
                    stack=dict(roster.team_stack(self.players, picks)),
                    is_next_nominator=(m.manager_id == nominator),
                    behavior=m.behavior.model_dump(),
                    tendency=tendency(m),
                )
            )
        return out


    def start(self, keepers: list[KeeperAssignment]) -> None:
        """Start the draft with its keepers and record them in the keeper history."""
        self.engine.start(keepers)
        self.sync_keeper_history()

    def sync_keeper_history(self) -> None:
        """This season's keeper rows in the history mirror the keeper picks in the draft."""
        season = self.league.roster_season
        self.keeper_history.records = [
            r for r in self.keeper_history.records if r.season != season
        ] + self.engine.keeper_records(season)

    def edit_pick(self, pick_number: int, manager_id: str | None = None, price: int | None = None, slot: str | None = None):
        """Edit a pick; a keeper's change is mirrored into the keeper history."""
        pick = self.engine.edit_pick(pick_number, manager_id, price, slot)
        if pick.is_keeper:
            self.sync_keeper_history()
        return pick

    def remove_pick(self, pick_number: int):
        """Remove a pick; a keeper's removal is mirrored into the keeper history."""
        pick = self.engine.remove_pick(pick_number)
        if pick.is_keeper:
            self.sync_keeper_history()
        return pick


    def to_export(self) -> DraftExport:
        """Build the versioned export document (the on-disk league file) from the session."""
        drafted = self.engine.drafted_ids()
        players = {
            str(pid): ExportedPlayer(
                record=self.players[pid], overrides=self.overrides.get(pid), valuation=self.valuations.get(pid)
            )
            for pid in sorted(drafted)
            if pid in self.players
        }
        return DraftExport(
            generated_at=self.now(),
            league=self.league,
            managers=self.managers,
            draft=self.draft,
            keepers=KeeperBlock(
                current=[p for p in self.draft.picks if p.is_keeper],
                history=list(self.keeper_history.records),
            ),
            players=players,
        )

    @classmethod
    def from_export(
        cls,
        doc: DraftExport,
        players: Mapping[int, PlayerRecord],
        overrides: Mapping[int, PlayerOverrides],
        valuations: Mapping[int, PlayerValuation],
        now: Callable[[], datetime] = utcnow,
    ) -> "DraftSession":
        """Rebuild a session from a league document; drafted players saved in the document win over missing pool entries."""
        merged_players = dict(players)
        merged_overrides = dict(overrides)
        merged_valuations = dict(valuations)
        for key, exported in doc.players.items():
            pid = int(key)
            merged_players.setdefault(pid, exported.record)
            if exported.overrides is not None:
                merged_overrides.setdefault(pid, exported.overrides)
            if exported.valuation is not None:
                merged_valuations.setdefault(pid, exported.valuation)
        return cls(
            league=doc.league,
            managers=list(doc.managers),
            draft=doc.draft,
            keeper_history=KeeperHistory(records=list(doc.keepers.history)),
            players=merged_players,
            overrides=merged_overrides,
            valuations=merged_valuations,
            now=now,
        )
