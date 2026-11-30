
import json

from nba_fantasy_shared.models.scoring import BaseScoring, ScoringSettings
from nba_fantasy_shared.providers.sleeper_provider import platform_league_from_json
from nba_fantasy_shared.scoring import map_sleeper_scoring
from nba_fantasy_shared.scoring.sleeper_scoring_map import EXPECTED_KEYS


def load(fixtures_dir, rel):
    """Load a JSON fixture by relative path."""
    with (fixtures_dir / rel).open(encoding="utf-8") as fh:
        return json.load(fh)


def test_provisional_nba_fixture_maps_exactly_onto_spec_defaults(fixtures_dir):
    """Provisional nba fixture maps exactly onto spec defaults."""
    raw = load(fixtures_dir, "sleeper/league_nba_provisional.json")
    assert "PROVISIONAL" in raw["_fixture_note"]
    league = platform_league_from_json(raw)
    assert league.sport == "nba" and league.roster_positions.count("BN") == 8 and league.roster_positions.count("IR") == 2

    result = map_sleeper_scoring(league.scoring_settings)
    assert result.provisional is False
    assert result.clean, (result.unknown_keys, result.unsupported_nonzero, result.missing_expected)
    assert result.settings.source == "sleeper"
    assert result.settings.base == BaseScoring()
    default = ScoringSettings()
    assert [(r.id, r.kind, r.stat, r.threshold, r.bonus) for r in result.settings.bonuses] == \
        [(r.id, r.kind, r.stat, r.threshold, r.bonus) for r in default.bonuses]
    assert result.settings.scoring_hash() == default.scoring_hash()
    assert result.applied["to"] == "base.tov" and result.applied["tpm"] == "base.fg3m" and result.applied["td"] == "bonus.triple_double"


def test_real_nba_league_keys_map_cleanly():
    """Real nba league keys map cleanly."""
    real = {"ast": 0.5, "blk": 0.75, "bonus_ast_15p": 4.0, "bonus_pt_40p": 4.0, "bonus_pt_50p": 1.0, "bonus_reb_20p": 4.0,
            "fga": -0.1, "fgm": 0.25, "ftm": 0.05, "pts": 0.25, "reb": 0.4, "stl": 0.75, "td": 2.0, "to": -0.5, "tpm": 0.3,
            "ff": 0.0, "tf": 0.0}
    result = map_sleeper_scoring(real)
    assert result.clean, (result.unknown_keys, result.unsupported_nonzero, result.missing_expected)
    assert result.settings.scoring_hash() == ScoringSettings().scoring_hash()


def test_unknown_keys_are_reported_not_ignored():
    """Unknown keys are reported not ignored."""
    result = map_sleeper_scoring({"pts": 0.25, "some_new_key": 3.0, "another": 0.0})
    assert result.unknown_keys == ["some_new_key", "another"]
    assert not result.clean


def test_unsupported_categories_reported_only_when_nonzero():
    """Unsupported categories reported only when nonzero."""
    result = map_sleeper_scoring({"pts": 0.25, "dd": 1.5, "fta": 0.0, "oreb": 0.0})
    assert result.unsupported_nonzero == {"dd": 1.5}
    assert result.unknown_keys == []


def test_missing_expected_keys_are_listed():
    """Missing expected keys are listed."""
    result = map_sleeper_scoring({})
    assert result.missing_expected == list(EXPECTED_KEYS)
    assert result.settings.bonuses == []


def test_dynamic_bonus_thresholds_are_parsed():
    """Dynamic bonus thresholds are parsed."""
    result = map_sleeper_scoring({"bonus_stl_5": 2.0, "bonus_pts_30": 1.5, "bonus_blk_5": 2.5})
    rules = {r.id: r for r in result.settings.bonuses}
    assert rules["stl_5"].stat == "stl" and rules["stl_5"].threshold == 5 and rules["stl_5"].bonus == 2.0
    assert rules["pts_30"].stat == "pts" and rules["pts_30"].threshold == 30
    assert rules["blk_5"].bonus == 2.5
    assert result.unknown_keys == []


def test_values_override_spec_defaults():
    """Values override spec defaults."""
    result = map_sleeper_scoring({"pts": 1.0, "reb": 1.2, "td": 5.0, "bonus_pt_40": 0.0})
    assert result.settings.base.pts == 1.0 and result.settings.base.reb == 1.2
    assert result.settings.base.ast == BaseScoring().ast
    rules = {r.id: r for r in result.settings.bonuses}
    assert rules["triple_double"].bonus == 5.0 and rules["pts_40"].bonus == 0.0


def test_nfl_league_is_mostly_unknown_keys(fixtures_dir):
    """Nfl league is mostly unknown keys."""
    league = platform_league_from_json(load(fixtures_dir, "sleeper/league_289646328504385536.json"))
    assert league.sport == "nfl"
    result = map_sleeper_scoring(league.scoring_settings)
    assert len(result.unknown_keys) > 20 and not result.clean


def test_missed_shots_attempts_splits_and_fouls_are_scored():
    """Missed-shot keys become attempts and makes (a miss = an attempt that wasn't made), in any key order; FTA, 3PA,
    OREB / DREB and fouls are base values; a league that scores none of them keeps its old scoring hash."""
    from types import SimpleNamespace

    from nba_fantasy_shared.scoring import base_points

    sleeper = {"fgm": 1.0, "fgmi": -0.5, "ftmi": -0.25, "ftm": 1.0, "tpmi": -0.1, "tpm": 0.5, "oreb": 0.2, "dreb": 0.1, "pf": -0.3}
    result = map_sleeper_scoring(sleeper)
    assert not result.unsupported_nonzero and not result.unknown_keys
    b = result.settings.base
    got = tuple(round(getattr(b, f), 6) for f in ("fga", "fgm", "fta", "ftm", "fg3a", "fg3m", "oreb", "dreb", "pf"))
    assert got == (-0.5, 1.5, -0.25, 1.25, -0.1, 0.6, 0.2, 0.1, -0.3)   # attempts Sleeper didn't send start at 0, not our default
    # 8-of-15 FG (3-of-7 from three), 4-of-6 FT, 2 OREB, 5 DREB, 3 fouls, scored the Sleeper way and the mapped way
    line = SimpleNamespace(pts=23, reb=7, ast=0, stl=0, blk=0, tov=0, fgm=8, fga=15, ftm=4, fta=6, fg3m=3, fg3a=7, oreb=2, dreb=5, pf=3)
    by_sleeper = 8 * 1.0 + 7 * -0.5 + 4 * 1.0 + 2 * -0.25 + 3 * 0.5 + 4 * -0.1 + 2 * 0.2 + 5 * 0.1 + 3 * -0.3 + result.settings.base.pts * 23 \
        + result.settings.base.reb * 7
    assert abs(base_points(line, result.settings.base) - by_sleeper) < 1e-9
    assert ScoringSettings().scoring_hash() == ScoringSettings(base=BaseScoring(fta=0.0, pf=0.0)).scoring_hash() != \
        ScoringSettings(base=BaseScoring(pf=-1.0)).scoring_hash()
