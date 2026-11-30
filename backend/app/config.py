
from __future__ import annotations

import os
from datetime import date
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DATA_DIR = Path(os.environ.get("DRAFT_ADVISOR_DATA_DIR", BACKEND_ROOT / "data"))
FIXTURES_DIR = BACKEND_ROOT / "tests" / "fixtures"


def current_seasons(today: date | None = None) -> tuple[str, str]:
    """(roster season, stats season) for a date. The roster season is the one being played, or drafted for: it turns
    over on July 1, after the Finals and the NBA draft, ahead of fantasy drafts. The stats season is the last finished one."""
    today = today or date.today()
    start = today.year if today.month >= 7 else today.year - 1
    return f"{start}-{str(start + 1)[-2:]}", f"{start - 1}-{str(start)[-2:]}"


# "2026-27" / "2025-26" from July 2026 to June 2027. ROSTER_SEASON in the environment (e.g. "2026-27") pins them: the
# tests' fixtures, or a manual override.
_PIN = os.environ.get("ROSTER_SEASON")
DEFAULT_ROSTER_SEASON, DEFAULT_STATS_SEASON = current_seasons(date(int(_PIN[:4]), 7, 1) if _PIN else None)

OVERRIDES_REL = "player_overrides.json"


def nba_pool_rel(roster_season: str) -> str:
    """Cache path of the reconciled nba_api player pool for a roster season."""
    return f"cache/nba_player_pool_{roster_season}.json"


def game_logs_rel(stats_season: str) -> str:
    """Cache path of the game logs for a stats season."""
    return f"cache/game_logs_{stats_season}.json"


def standings_rel(stats_season: str) -> str:
    """Cache path of the NBA standings for a stats season."""
    return f"cache/nba_standings_{stats_season}.json"


AVAILABILITY_HISTORY_REL = "cache/availability_history.json"


def prior_seasons(stats_season: str, n: int = 2) -> list[str]:
    """The n seasons before stats_season, most recent first: "2025-26" -> ["2024-25", "2023-24"]."""
    start = int(stats_season[:4])
    return [f"{y}-{str(y + 1)[-2:]}" for y in range(start - 1, start - 1 - n, -1)]


def schedule_rel(roster_season: str) -> str:
    """Cache path of the NBA schedule for a roster season."""
    return f"cache/nba_schedule_{roster_season}.json"


def projections_rel(roster_season: str) -> str:
    """Cache path of Sleeper's season projections for a roster season."""
    return f"cache/sleeper_projections_{roster_season}.json"


def reconcile_rel(roster_season: str) -> str:
    """Cache path of the reconcile report for a roster season."""
    return f"cache/reconcile_{roster_season}.json"


VALUATION_MODEL_VERSION = "v2"


def valuations_rel(stats_season: str, scoring_hash: str) -> str:
    """Cache path of the valuations for a stats season under one scoring hash (and the valuation model version)."""
    return f"cache/valuations_{stats_season}_{scoring_hash}_{VALUATION_MODEL_VERSION}.json"


def player_detail_rel(player_id: int) -> str:
    """Cache path of one player's detail (CommonPlayerInfo and career stats)."""
    return f"cache/player_detail/{player_id}.json"


def league_rel(league_id: str) -> str:
    """Path of a league's document in the data directory."""
    return f"leagues/{league_id}.json"
