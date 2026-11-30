"""Map a Sleeper league's flat `scoring_settings` dict onto ScoringSettings.

Verified 2026-10-19 against a real Sleeper NBA league: every base key, `td` and the bonus keys (named with a
"p" suffix there: bonus_pt_40p ...) map as below; its only other keys are ff / tf (flagrant / technical
fouls, scored 0). Missed shots (fgmi / ftmi / tpmi) map onto attempts minus makes; fta / tpa / oreb / dreb / pf are
optional base values (added 2026-11-30). Every key that is not recognised is reported in
`unknown_keys`; recognised-but-unsupported categories with a non-zero value are reported in
`unsupported_nonzero`; expected keys that are absent are reported in `missing_expected`.
Nothing is silently ignored.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Mapping

from ..models.scoring import BaseScoring, BonusRule, ScoringSettings

PROVISIONAL = False

BASE_KEYS: dict[str, str] = {
    "pts": "pts",
    "reb": "reb",
    "ast": "ast",
    "stl": "stl",
    "blk": "blk",
    "to": "tov",
    "fgm": "fgm",
    "fga": "fga",
    "ftm": "ftm",
    "tpm": "fg3m",
    "fta": "fta",
    "tpa": "fg3a",
    "oreb": "oreb",
    "dreb": "dreb",
    "pf": "pf",
}

# A missed shot is an attempt that wasn't made: v per miss = v per attempt and -v per make (applied after the base keys).
MISS_KEYS: dict[str, tuple[str, str]] = {"fgmi": ("fga", "fgm"), "ftmi": ("fta", "ftm"), "tpmi": ("fg3a", "fg3m")}

UNSUPPORTED_KEYS: frozenset[str] = frozenset(
    {"min", "dd", "qd", "ejection", "tech", "flagrant", "ff", "tf"}
)

TRIPLE_DOUBLE_KEY = "td"

_BONUS_PATTERN = re.compile(r"^bonus_(pt|pts|reb|ast|stl|blk)_(\d+)p?$")
_BONUS_STAT = {"pt": "pts", "pts": "pts", "reb": "reb", "ast": "ast", "stl": "stl", "blk": "blk"}

EXPECTED_KEYS: tuple[str, ...] = tuple(k for k in BASE_KEYS if k not in ("fta", "tpa", "oreb", "dreb", "pf")) + (   # optional ones aren't expected
    TRIPLE_DOUBLE_KEY,
    "bonus_pt_40",
    "bonus_pt_50",
    "bonus_ast_15",
    "bonus_reb_20",
)


@dataclass
class SleeperScoringMapResult:
    """The result of mapping a Sleeper league's scoring: the ScoringSettings plus what was applied and everything that couldn't be (unknown keys, unsupported non-zero categories, missing expected keys)."""
    settings: ScoringSettings
    applied: dict[str, str] = field(default_factory=dict)
    unknown_keys: list[str] = field(default_factory=list)
    unsupported_nonzero: dict[str, float] = field(default_factory=dict)
    missing_expected: list[str] = field(default_factory=list)
    provisional: bool = PROVISIONAL
    note: str = (
        "Sleeper NBA scoring keys verified against a real NBA league. "
        "'unknown_keys' and 'unsupported_nonzero' list anything a league scores that the tool doesn't."
    )

    @property
    def clean(self) -> bool:
        """True when nothing in the Sleeper scoring was unknown, unsupported or missing."""
        return not self.unknown_keys and not self.unsupported_nonzero and not self.missing_expected


def map_sleeper_scoring(scoring_settings: Mapping[str, float]) -> SleeperScoringMapResult:
    """Map a Sleeper league's flat `scoring_settings` dict onto ScoringSettings. Base keys and bonus keys (either spelling, e.g. bonus_pt_40 / bonus_pt_40p) are applied in SPEC order; anything else is reported, never silently ignored."""
    base = BaseScoring()
    bonuses: list[BonusRule] = []
    result = SleeperScoringMapResult(settings=ScoringSettings(base=base, bonuses=bonuses, source="sleeper"))

    seen_bonus_ids: set[str] = set()
    misses: dict[str, float] = {}
    for key, raw in scoring_settings.items():
        value = float(raw) if raw is not None else 0.0
        if key in MISS_KEYS:
            misses[key] = value
            continue
        if key in BASE_KEYS:
            setattr(base, BASE_KEYS[key], value)
            result.applied[key] = f"base.{BASE_KEYS[key]}"
            continue
        if key == TRIPLE_DOUBLE_KEY:
            bonuses.append(BonusRule(id="triple_double", kind="triple_double", bonus=value))
            seen_bonus_ids.add("triple_double")
            result.applied[key] = "bonus.triple_double"
            continue
        match = _BONUS_PATTERN.match(key)
        if match:
            stat = _BONUS_STAT[match.group(1)]
            threshold = int(match.group(2))
            rule_id = f"{stat}_{threshold}"
            bonuses.append(BonusRule(id=rule_id, kind="stat_threshold", stat=stat, threshold=threshold, bonus=value))
            seen_bonus_ids.add(rule_id)
            result.applied[key] = f"bonus.{rule_id}"
            continue
        if key in UNSUPPORTED_KEYS:
            if value != 0.0:
                result.unsupported_nonzero[key] = value
            continue
        result.unknown_keys.append(key)

    sent = {BASE_KEYS[k] for k in scoring_settings if k in BASE_KEYS}
    for key, value in misses.items():
        attempts, makes = MISS_KEYS[key]
        for attr in (attempts, makes):   # a league scoring misses: an attempt / make value it didn't send is 0, not our default
            if attr not in sent:
                setattr(base, attr, 0.0)
                sent.add(attr)
        setattr(base, attempts, getattr(base, attempts) + value)
        setattr(base, makes, getattr(base, makes) - value)
        result.applied[key] = f"base.{attempts} +, base.{makes} -"
    result.missing_expected = [k for k in EXPECTED_KEYS if k not in scoring_settings and f"{k}p" not in scoring_settings]
    order = {"triple_double": 0, "pts_40": 1, "pts_50": 2, "ast_15": 3, "reb_20": 4}
    bonuses.sort(key=lambda r: (order.get(r.id, 99), r.id))
    result.settings = ScoringSettings(base=base, bonuses=bonuses, source="sleeper")
    return result
