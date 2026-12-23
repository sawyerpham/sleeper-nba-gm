from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .players import InjuryStatus, SlotType
from .scoring import ScoringSettings

GameMode = Literal["lock_in", "standard"]
DraftType = Literal["auction", "snake"]
NominationOrder = Literal["fixed_rotation", "snake"]
ScoringFormat = Literal["h2h_points"]


class RosterSlotSpec(BaseModel):
    """How many of one roster slot a team has (PG ... UTIL, bench, IR)."""
    slot: SlotType
    count: int = Field(ge=0)


def default_roster_slots() -> list[RosterSlotSpec]:
    """The default roster: 5 position slots, 2 UTIL, 8 bench and 2 IR."""
    return [
        RosterSlotSpec(slot="PG", count=1),
        RosterSlotSpec(slot="SG", count=1),
        RosterSlotSpec(slot="SF", count=1),
        RosterSlotSpec(slot="PF", count=1),
        RosterSlotSpec(slot="C", count=1),
        RosterSlotSpec(slot="UTIL", count=2),
        RosterSlotSpec(slot="BN", count=8),
        RosterSlotSpec(slot="IR", count=2),
    ]


class KeeperEscalation(BaseModel):
    """Next-year keeper price = last price + increase_per_step for every full step_dollars of the last price, and for a
    started one too with round_up: +$1 per $5 makes $17 -> $20, or $21 rounded up. A Sleeper import works the rule out
    from what keepers really cost (sleeper_league.infer_escalation).
    """

    enabled: bool = True
    step_dollars: int = Field(default=5, ge=1)
    increase_per_step: int = Field(default=1, ge=0)
    round_up: bool = False

    def price(self, last_price: int) -> int:
        """Next year's keeper price for `last_price` under this escalation rule (never below $1)."""
        if not self.enabled:
            return max(1, int(last_price))
        last = max(0, int(last_price))
        steps = -(-last // self.step_dollars) if self.round_up else last // self.step_dollars
        return max(1, last + self.increase_per_step * steps)

    def describe(self) -> str:
        """The rule in a few words, for the activity log."""
        if not self.enabled:
            return "same price as last year"
        per = f"${self.step_dollars}, rounded up" if self.round_up else f"full ${self.step_dollars}"
        return f"+${self.increase_per_step} per {per}"


class KeeperSettings(BaseModel):
    """Keeper rules: whether keepers are on, how many per manager, the deadline and the price escalation."""
    enabled: bool = True
    max_per_manager: int = 1
    deadline: date | None = None
    escalation: KeeperEscalation = Field(default_factory=KeeperEscalation)


def default_injury_multipliers() -> dict[str, float]:
    """Default ranking multiplier per injury status (how much of a season an injured player is expected to give)."""
    return {
        "healthy": 1.0,
        "day_to_day": 0.95,
        "out_short_term": 0.85,
        "out_long_term": 0.6,
        "out_season": 0.0,
    }


def default_sleeper_injury_map() -> dict[str, InjuryStatus]:
    """Default mapping from Sleeper's injury tags to this app's injury statuses."""
    return {"DTD": "day_to_day", "Out": "out_short_term", "IR": "out_long_term"}


CeilingMetric = Literal["weekly_best", "best_game", "top_quarter"]


class RankingSettings(BaseModel):
    """value = (weight_avg × FP/G + weight_ceiling × ceiling) × games confidence × injury × age × availability.

    ceiling defaults to the average of each week's best game (what Lock-In scores); 'best_game' is the single
    best game (noisy: one outlier night can lift a role player over a star), 'top_quarter' the mean of the
    top 25 % of games.
    """

    weight_avg: float = 0.5
    weight_ceiling: float = 0.5
    ceiling_metric: CeilingMetric = "weekly_best"
    availability_weight: float = 0.0
    injury_multipliers: dict[str, float] = Field(default_factory=default_injury_multipliers)
    sleeper_injury_map: dict[str, InjuryStatus] = Field(default_factory=default_sleeper_injury_map)
    age_penalty_start: int = 31
    age_penalty_per_year: float = 0.03
    age_penalty_max: float = 0.25
    min_games_full_confidence: int = 20
    hide_unrosterable: bool = True
    projection_weight: float = 1.0
    priced_bench_slots: int = 2
    schedule_weight: float = 1.0
    scarcity_weight: float = 1.0


class ManagerBehavior(BaseModel):
    """How a manager is expected to bid: spend pace and aggression."""
    spend_pace: Literal["early", "even", "late"] = "even"
    aggression: float = 1.0


class Manager(BaseModel):
    """A fantasy manager: id, name, whether it is you, budget, bidding behaviour and Sleeper ids."""
    manager_id: str
    name: str
    is_user: bool = False
    budget_total: int = 200
    behavior: ManagerBehavior = Field(default_factory=ManagerBehavior)
    sleeper_user_id: str | None = None
    sleeper_roster_id: int | None = None


class LeagueSettings(BaseModel):
    """A league's editable settings: roster slots, scoring, keepers, ranking knobs, budget and nomination rules, plus the in-season time zone and waiver schedule. Validated on assignment."""
    league_id: str
    name: str
    platform: Literal["sleeper"] = "sleeper"
    sleeper_league_id: str | None = None
    sleeper_draft_id: str | None = None
    sleeper_history_league_ids: list[str] = Field(default_factory=list)
    sleeper_import_version: int = 0   # which version of the Sleeper import these settings reflect (leagues.SLEEPER_IMPORT_VERSION)
    roster_season: str = "2026-27"
    stats_season: str = "2025-26"
    game_mode: GameMode = "lock_in"
    timezone: str = "America/Chicago"
    waiver_days: list[int] = Field(default_factory=lambda: [5, 6])
    waiver_hour: int = 2
    waiver_timezone: str | None = None   # the zone waiver_days and waiver_hour are in; None: `timezone` (set when that changes, so the runs stay put)
    scoring_format: ScoringFormat = "h2h_points"
    draft_type: DraftType = "auction"
    nomination_order_type: NominationOrder = "fixed_rotation"
    num_managers: int = 12
    roster_slots: list[RosterSlotSpec] = Field(default_factory=default_roster_slots)
    budget_per_manager: int = 200
    min_bid: int = 1
    bid_increment: int = 1
    keeper: KeeperSettings = Field(default_factory=KeeperSettings)
    scoring: ScoringSettings = Field(default_factory=ScoringSettings)
    ranking: RankingSettings = Field(default_factory=RankingSettings)

    @field_validator("timezone", "waiver_timezone")
    @classmethod
    def _known_zone(cls, v: str | None) -> str | None:
        """Validate an IANA time zone name."""
        if v is None:
            return v
        from zoneinfo import ZoneInfo

        try:
            ZoneInfo(v)
        except Exception as exc:
            raise ValueError(f"unknown time zone {v!r}") from exc
        return v

    @field_validator("waiver_days")
    @classmethod
    def _waiver_days(cls, v: list[int]) -> list[int]:
        """Validate the waiver days (0 = Mon to 6 = Sun) and return them sorted and unique."""
        if not v or any(d not in range(7) for d in v):
            raise ValueError("Pick at least one waiver day")
        return sorted(set(v))

    @field_validator("waiver_hour")
    @classmethod
    def _waiver_hour(cls, v: int) -> int:
        """Validate the waiver hour (0 to 23)."""
        if v not in range(24):
            raise ValueError("Pick a waiver hour from 0 to 23")
        return v

    @model_validator(mode="after")
    def _check_budget(self) -> "LeagueSettings":
        """Cross-field check: min_bid is at least $1 and the budget can fill every mandatory slot at min_bid."""
        if self.min_bid < 1:
            raise ValueError("The minimum bid must be at least $1")
        if self.budget_per_manager < self.min_bid * self.mandatory_slot_count():
            raise ValueError("The budget is too small to fill every roster spot at the minimum bid")
        return self

    def mandatory_slot_count(self) -> int:
        """Slots that must be filled by draft's end (everything except IR). Decision 10."""
        return sum(s.count for s in self.roster_slots if s.slot != "IR")

class PlatformState(BaseModel):
    """Normalized Sleeper /v1/state/nba."""

    season: str
    season_type: str
    previous_season: str | None = None
    season_start_date: date | None = None
    week: int | None = None
    league_season: str | None = None


class PlatformLeague(BaseModel):
    """Normalized Sleeper /v1/league/{id}. Structure verified on a public league."""

    league_id: str
    name: str
    sport: str
    season: str
    status: str
    total_rosters: int
    roster_positions: list[str]
    settings: dict[str, int | float | None]
    scoring_settings: dict[str, float]
    draft_id: str | None = None
    previous_league_id: str | None = None
