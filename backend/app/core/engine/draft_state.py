"""Live auction draft state machine: keepers, fixed-rotation (or snake) nomination, picks, undo.

Every pick is validated against the budget reservation rule (decision 10): a manager may never pay
more than `budget_remaining - min_bid * (open_mandatory_slots - 1)`, so all 15 mandatory slots stay
fillable. IR slots are never drafted into and never count toward the reservation.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Callable, Iterable, Mapping

from nba_fantasy_shared.models.draft import CurrentNomination, DraftState, KeeperCost, KeeperRecord, Pick
from nba_fantasy_shared.models.league import LeagueSettings, Manager
from nba_fantasy_shared.models.players import PlayerOverrides, PlayerRecord
from nba_fantasy_shared.providers.base import utcnow

from . import roster
from .budget import ManagerBudget, manager_budget, validate_bid


class DraftError(ValueError):
    """A rule violation the UI should show; never a bug."""


@dataclass(frozen=True)
class KeeperAssignment:
    """A keeper to place when the draft starts: manager, player and cost."""
    manager_id: str
    player_id: int
    cost: int


class DraftEngine:
    """The auction draft state machine over one league's draft: lookups, nomination order, commands (start, nominate, pick, undo, edit, remove, complete, reset) and their validation."""
    def __init__(
        self,
        league: LeagueSettings,
        managers: list[Manager],
        draft: DraftState,
        players: Mapping[int, PlayerRecord],
        overrides: Mapping[int, PlayerOverrides],
        now: Callable[[], datetime] = utcnow,
    ) -> None:
        """Bind the engine to the league, managers, draft state, player pool and overrides; `now` is injectable for tests."""
        self.league = league
        self.managers = managers
        self.draft = draft
        self.players = players
        self.overrides = overrides
        self._now = now
        if len({m.manager_id for m in managers}) != len(managers):
            raise DraftError("manager ids must be unique")


    def manager(self, manager_id: str) -> Manager:
        """A manager by id (DraftError when unknown)."""
        for m in self.managers:
            if m.manager_id == manager_id:
                return m
        raise DraftError(f"unknown manager {manager_id}")

    def user_manager(self) -> Manager | None:
        """The manager marked as you, if any."""
        return next((m for m in self.managers if m.is_user), None)

    def picks_for(self, manager_id: str) -> list[Pick]:
        """A manager's picks, in order."""
        return [p for p in self.draft.picks if p.manager_id == manager_id]

    def drafted_ids(self) -> set[int]:
        """Ids of every drafted player."""
        return {p.player_id for p in self.draft.picks}

    def is_available(self, player_id: int) -> bool:
        """Whether the player is in the pool and not yet drafted."""
        return player_id in self.players and player_id not in self.drafted_ids()

    def eligibility(self, player_id: int) -> list[str]:
        """A player's eligible positions from his overrides."""
        override = self.overrides.get(player_id)
        return list(override.eligibility) if override else []

    def budget(self, manager_id: str) -> ManagerBudget:
        """A manager's budget position."""
        return manager_budget(self.league, self.manager(manager_id), self.draft.picks)

    def open_slots(self, manager_id: str) -> dict[str, int]:
        """A manager's open roster slots by type."""
        return roster.open_slots(self.league, self.picks_for(manager_id))

    def can_draft(self, manager_id: str) -> bool:
        """Whether a manager can still draft (an open mandatory slot and enough money for the minimum bid)."""
        b = self.budget(manager_id)
        return b.open_mandatory > 0 and b.max_bid >= self.league.min_bid

    def stack(self, manager_id: str) -> dict[str, int]:
        """A manager's count of players per NBA team."""
        return dict(roster.team_stack(self.players, self.picks_for(manager_id)))

    def non_keeper_picks(self) -> list[Pick]:
        """Every pick that isn't a keeper."""
        return [p for p in self.draft.picks if not p.is_keeper]

    def total_draftable_slots(self) -> int:
        """The number of mandatory slots across the whole league."""
        return self.league.mandatory_slot_count() * len(self.managers)

    def progress(self) -> float:
        """Fraction of draftable (non-keeper) slots filled so far, 0..1."""
        keepers = sum(1 for p in self.draft.picks if p.is_keeper)
        remaining_total = self.total_draftable_slots() - keepers
        if remaining_total <= 0:
            return 1.0
        return min(1.0, len(self.non_keeper_picks()) / remaining_total)


    def set_nomination_order(self, order: list[str], keep_next: bool = True) -> None:
        """Replace the rotation. While live, the manager whose turn it is stays next (keep_next)."""
        ids = {m.manager_id for m in self.managers}
        if sorted(order) != sorted(ids):
            raise DraftError("nomination order must list every manager exactly once")
        current = self.next_nominator() if keep_next and self.draft.status == "live" else None
        self.draft.nomination_order = list(order)
        if current is not None:
            self.set_next_nominator(current)

    def set_next_nominator(self, manager_id: str) -> str:
        """Move the pointer forward so `manager_id` nominates next (e.g. the room skipped someone)."""
        self.manager(manager_id)
        n = len(self.draft.nomination_order)
        if n == 0:
            raise DraftError("nomination order is empty")
        if not self.can_draft(manager_id) and self.draft.status == "live":
            raise DraftError(f"{self.manager(manager_id).name} cannot draft any more players")
        for step in range(2 * n):
            index = self.draft.nomination_pointer + step
            if self._nominator_at(index) == manager_id:
                self.draft.nomination_pointer = index
                return manager_id
        raise DraftError(f"{self.manager(manager_id).name} is not in the nomination order")

    def _nominator_at(self, index: int) -> str:
        """The manager who nominates at a position in the rotation (reversed on odd rounds of a snake order)."""
        order = self.draft.nomination_order
        n = len(order)
        rnd, pos = divmod(index, n)
        if self.league.nomination_order_type == "snake" and rnd % 2 == 1:
            pos = n - 1 - pos
        return order[pos]

    def next_nominator(self) -> str | None:
        """Manager who nominates next; skips managers who can no longer draft."""
        if self.draft.status != "live" or not self.draft.nomination_order:
            return None
        n = len(self.draft.nomination_order)
        for step in range(n):
            candidate = self._nominator_at(self.draft.nomination_pointer + step)
            if self.can_draft(candidate):
                if step:
                    self.draft.nomination_pointer += step
                return candidate
        return None


    def start(self, keepers: Iterable[KeeperAssignment] = ()) -> list[Pick]:
        """Start the draft: place the keepers as picks and go live. DraftError when it isn't in setup."""
        if self.draft.status != "setup":
            raise DraftError(f"draft already {self.draft.status}")
        if not self.draft.nomination_order:
            self.draft.nomination_order = [m.manager_id for m in self.managers]
        else:
            self.set_nomination_order(self.draft.nomination_order)
        keepers = list(keepers)
        if keepers and not self.league.keeper.enabled:
            raise DraftError("league has keepers disabled")
        per_manager: dict[str, int] = {}
        for k in keepers:
            per_manager[k.manager_id] = per_manager.get(k.manager_id, 0) + 1
            if per_manager[k.manager_id] > self.league.keeper.max_per_manager:
                raise DraftError(
                    f"{self.manager(k.manager_id).name} has more than {self.league.keeper.max_per_manager} keeper(s)"
                )
        self.draft.picks = []
        self.draft.nomination_pointer = 0
        self.draft.current_nomination = None
        self.draft.status = "live"
        try:
            for k in keepers:
                self._record_pick(k.player_id, k.manager_id, k.cost, slot=None, is_keeper=True, nominated_by=None)
        except DraftError:
            self.draft.picks = []
            self.draft.status = "setup"
            raise
        return list(self.draft.picks)

    def nominate(self, player_id: int, manager_id: str | None = None, force: bool = False) -> CurrentNomination:
        """Put a player on the block for the next nominator (or a manager with `force`)."""
        self._require_live()
        if not self.is_available(player_id):
            raise DraftError("that player is not available")
        expected = self.next_nominator()
        if expected is None:
            raise DraftError("no manager can draft any more players")
        nominator = manager_id or expected
        if nominator != expected and not force:
            raise DraftError(f"it is {self.manager(expected).name}'s turn to nominate, not {self.manager(nominator).name}'s")
        self.manager(nominator)
        self.draft.current_nomination = CurrentNomination(player_id=player_id, nominated_by=nominator, opened_at=self._now())
        return self.draft.current_nomination

    def pick(self, player_id: int, manager_id: str, price: int, slot: str | None = None) -> Pick:
        """Record a pick: validates the manager, price and slot, closes the nomination and advances the nominator."""
        self._require_live()
        current = self.draft.current_nomination
        nominated_by = current.nominated_by if current and current.player_id == player_id else self.next_nominator()
        pick = self._record_pick(player_id, manager_id, price, slot, is_keeper=False, nominated_by=nominated_by)
        self.draft.current_nomination = None
        self.draft.nomination_pointer += 1
        return pick

    def undo(self) -> Pick:
        """Undo the last pick (keepers included) and put its player back."""
        self._require_live()
        if not self.draft.picks:
            raise DraftError("nothing to undo")
        last = self.draft.picks[-1]
        if last.is_keeper:
            raise DraftError("keepers are set at draft start; reset the draft to change them")
        self.draft.picks.pop()
        self.draft.nomination_pointer = max(0, self.draft.nomination_pointer - 1)
        self.draft.current_nomination = None
        return last

    def reassign_slot(self, pick_number: int, slot: str) -> Pick:
        """Move a pick to another slot."""
        return self.edit_pick(pick_number, slot=slot)

    def edit_pick(
        self, pick_number: int, manager_id: str | None = None, price: int | None = None, slot: str | None = None
    ) -> Pick:
        """Fix who drafted whom after the fact: move a recorded pick (keepers included) to another manager
        and/or change its price or slot. The new manager must afford it under the reservation rule and
        have a slot that fits; the pick keeps its number, nomination and timestamp."""
        pick = self._pick(pick_number)
        target = self.manager(manager_id or pick.manager_id)
        new_price = pick.price if price is None else price
        others = [p for p in self.draft.picks if p.pick_number != pick_number]
        error = validate_bid(new_price, manager_budget(self.league, target, others), self.league.min_bid)
        if error:
            raise DraftError(error)
        if self.league.bid_increment > 1 and (new_price - self.league.min_bid) % self.league.bid_increment:
            raise DraftError(f"bid ${new_price} is not a multiple of the ${self.league.bid_increment} increment")
        own = [p for p in others if p.manager_id == target.manager_id]
        eligibility = self.eligibility(pick.player_id)
        if slot is None:
            keep = pick.slot if target.manager_id == pick.manager_id else None
            if keep is None or roster.validate_slot(self.league, own, eligibility, keep):
                keep = roster.assign_slot(self.league, own, eligibility)
            if keep is None:
                raise DraftError(f"{target.name} has no open slot that fits {', '.join(eligibility) or 'this player'}")
            slot = keep
        else:
            error = roster.validate_slot(self.league, own, eligibility, slot)
            if error:
                raise DraftError(error)
        pick.manager_id = target.manager_id
        pick.price = new_price
        pick.slot = slot
        return pick

    def remove_pick(self, pick_number: int) -> Pick:
        """Delete any recorded pick, not just the last one; later picks are renumbered and the player is
        available again. Auction picks move the nomination pointer back one step, keepers do not."""
        pick = self._pick(pick_number)
        self.draft.picks = [p for p in self.draft.picks if p.pick_number != pick_number]
        for i, p in enumerate(self.draft.picks, 1):
            p.pick_number = i
        if not pick.is_keeper:
            self.draft.nomination_pointer = max(0, self.draft.nomination_pointer - 1)
        return pick

    def _pick(self, pick_number: int) -> Pick:
        """A pick by number (DraftError when missing)."""
        pick = next((p for p in self.draft.picks if p.pick_number == pick_number), None)
        if pick is None:
            raise DraftError(f"no pick #{pick_number}")
        return pick

    def complete(self) -> None:
        """Mark the draft complete and close any nomination."""
        self._require_live()
        self.draft.current_nomination = None
        self.draft.status = "complete"

    def reset(self) -> None:
        """Clear every pick and return the draft to setup."""
        self.draft.picks = []
        self.draft.nomination_pointer = 0
        self.draft.current_nomination = None
        self.draft.status = "setup"

    def keeper_records(self, season: str) -> list[KeeperRecord]:
        """Current keepers as history rows for `season` (Phase 2 reads these)."""
        out = []
        for p in self.draft.picks:
            if p.is_keeper:
                rec = self.players.get(p.player_id)
                out.append(KeeperRecord(season=season, manager_id=p.manager_id, player_id=p.player_id,
                                        player_name=rec.full_name if rec else str(p.player_id),
                                        cost=KeeperCost(type="auction", amount=p.price)))
        return out


    def _require_live(self) -> None:
        """DraftError unless the draft is live."""
        if self.draft.status != "live":
            raise DraftError("the draft is not live")

    def _record_pick(
        self, player_id: int, manager_id: str, price: int, slot: str | None, is_keeper: bool, nominated_by: str | None
    ) -> Pick:
        """Validate and record a pick (or keeper): the player must exist and be available, the price within the manager's max bid, and a slot must be free."""
        manager = self.manager(manager_id)
        if player_id not in self.players:
            raise DraftError(f"unknown player {player_id}")
        if not self.is_available(player_id):
            raise DraftError("that player is already drafted")
        budget = manager_budget(self.league, manager, self.draft.picks)
        error = validate_bid(price, budget, self.league.min_bid)
        if error:
            raise DraftError(error)
        if self.league.bid_increment > 1 and (price - self.league.min_bid) % self.league.bid_increment:
            raise DraftError(f"bid ${price} is not a multiple of the ${self.league.bid_increment} increment")
        own = self.picks_for(manager_id)
        eligibility = self.eligibility(player_id)
        if slot is None:
            slot = roster.assign_slot(self.league, own, eligibility)
            if slot is None:
                room = roster.make_room(self.league, own, eligibility, self.eligibility)
                if room is None:
                    raise DraftError(f"{manager.name} has no open slot that fits {', '.join(eligibility) or 'this player'}")
                slot, moves = room
                for moved, to in moves:
                    moved.slot = to
        else:
            error = roster.validate_slot(self.league, own, eligibility, slot)
            if error:
                raise DraftError(error)
        pick = Pick(
            pick_number=len(self.draft.picks) + 1,
            player_id=player_id,
            manager_id=manager_id,
            price=price,
            slot=slot,
            is_keeper=is_keeper,
            nominated_by=nominated_by,
            timestamp=self._now(),
        )
        self.draft.picks.append(pick)
        return pick
