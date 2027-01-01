from types import SimpleNamespace

import pytest

from app.lockin import backtest_week


@pytest.fixture
def week(monkeypatch):
    monkeypatch.setattr(backtest_week, "actual_fp", lambda stats, scoring: stats["fp"])

    def line(sid, game, fp):
        return {"player_id": sid, "game_id": game, "team": "BOS", "stats": {"fp": fp}}

    def game(gid, day):
        return {"week": 1, "date": day, "game_id": gid, "home": {"team": "BOS"}, "away": {"team": "NYK"}}

    return {
        "session": SimpleNamespace(league=SimpleNamespace(scoring=None)),
        "schedule": [game("g2", "2026-10-23"), game("g1", "2026-10-21")],
        "stats": {1: [line("locked", "g1", 20.0), line("locked", "g2", 5.0), line("open", "g1", 30.0), line("open", "g2", 7.5),
                      line("missed", "g1", 40.0)]},
        "matchups": {1: [{"roster_id": 1, "starters": ["locked", "open", "missed", "0"], "points": 999.0}]},
        "picks": {1: {1: {"locked": "g1"}}},
    }


def test_locked_games_count_and_open_slots_take_the_last_scheduled_game(week):
    assert backtest_week.real_points(week, 1) == {1: 27.5}


def test_unreadable_locks_stop_the_backtest(week):
    week["picks"] = {1: {}}
    with pytest.raises(SystemExit):
        backtest_week.real_points(week, 1)
