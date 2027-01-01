import pytest

from app.lockin.outlook import (
    PRIOR_GAMES,
    Played,
    forecast,
    game_logs,
    games_by_team,
    locked_forecast,
    losing_bids,
    teammates_now,
    teammates_then,
    winning_bids,
)

DAYS = [f"2026-12-{d:02}" for d in range(1, 13)]
TEAM = {"BOS": [(d, d) for d in DAYS]}


def log(days, minutes, fp, team="BOS"):
    return [Played(d, d, team, minutes, fp) for d in days]


def test_a_forecast_leans_on_last_season_less_with_every_game():
    assert forecast([], None) is None and forecast([], 7.0) == 7.0
    assert forecast(log(DAYS[:2], 20, 10.0), None) == pytest.approx(10)
    assert forecast(log(DAYS[:2], 20, 10.0), 4.0) == pytest.approx((2 * 10 + PRIOR_GAMES * 4) / (2 + PRIOR_GAMES))
    assert forecast(log(DAYS, 20, 10.0), 4.0) > forecast(log(DAYS[:2], 20, 10.0), 4.0)


def test_one_hot_week_moves_the_forecast_less_than_the_last_games_average():
    steady, hot = log(DAYS[:9], 20, 5.0), log(DAYS[9:], 20, 15.0)
    assert 5 < forecast(steady + hot, None) < 10


def test_more_minutes_lately_raise_the_forecast_at_the_same_rate():
    games = log(DAYS[:6], 10, 5.0) + log(DAYS[6:], 30, 15.0)
    assert forecast(games, None) > sum(g.fp for g in games) / len(games)


def test_more_games_next_week_are_worth_a_higher_locked_score():
    worth = lambda days, injury="healthy": locked_forecast(8.0, days, set(), 0.45, injury, False)
    assert worth(DAYS[:1]) < worth(DAYS[:3]) < worth(DAYS[:5])
    assert worth(DAYS[:3], "out_short_term") < worth(DAYS[:3])


def test_a_teammate_out_now_comes_with_the_games_without_him():
    logs = {"me": log(DAYS[:6], 20, 5.0) + log(DAYS[6:], 30, 11.0), "star": log(DAYS[:6], 34, 20.0), "bench": log(DAYS[:6], 8, 2.0)}
    (star,) = teammates_now("me", "BOS", logs, TEAM, {"star", "bench"}, "2026-12-13", lambda sid: True)
    assert (star["sleeper_id"], star["state"], star["min"]) == ("star", "out", 34)
    assert (star["with"]["fp"], star["with"]["gp"], star["without"]["fp"], star["without"]["gp"]) == (5.0, 6, 11.0, 6)
    assert teammates_now("me", "BOS", logs, TEAM, {"star"}, "2026-12-13", lambda sid: False) == []
    assert teammates_now("me", "BOS", logs, TEAM, set(), "2026-12-13", lambda sid: True) == []


def test_a_teammate_back_after_three_missed_games_is_flagged():
    logs = {"me": log(DAYS, 20, 5.0), "star": log(DAYS[:8] + DAYS[11:], 34, 20.0)}
    (star,) = teammates_now("me", "BOS", logs, TEAM, set(), "2026-12-13", lambda sid: True)
    assert (star["state"], star["without"]["gp"]) == ("returned", 3)


def test_a_pickups_games_are_split_at_his_teammates_return():
    logs = {"me": log(DAYS[:8], 30, 11.0) + log(DAYS[8:], 18, 5.0), "star": log(DAYS[:4] + DAYS[8:], 34, 20.0), "fine": log(DAYS, 30, 9.0)}
    (star,) = teammates_then("me", logs, TEAM, DAYS[6])
    assert (star["sleeper_id"], star["back"]) == ("star", DAYS[8])
    assert (star["while_out"]["fp"], star["while_out"]["gp"], star["since_back"]["fp"], star["since_back"]["gp"]) == (11.0, 2, 5.0, 4)
    assert teammates_then("me", logs, TEAM, DAYS[3]) == []


def test_losing_bids_are_other_teams_lower_offers_in_the_same_run():
    bid = lambda roster, amount, status="failed", at=1000: {"type": "waiver", "status": status, "adds": {"9": roster}, "settings": {"waiver_bid": amount},
                                                            "status_updated": at}
    won = bid(1, 8, "complete")
    others = [won, bid(1, 2), bid(2, 6), bid(2, 3), bid(3, 1), bid(4, 12), bid(5, 7, at=10**9), {**bid(6, 5), "adds": {"8": 6}}]
    assert losing_bids(won, "9", others) == [6, 1]
    assert losing_bids({"type": "free_agent", "adds": {"9": 1}}, "9", others) == []


def test_winning_bids_need_a_few_claims_and_leave_out_failed_ones():
    claim = lambda amount, status="complete": {"type": "waiver", "status": status, "adds": {"9": 1}, "settings": {"waiver_bid": amount}}
    assert winning_bids([claim(1)] * 3) is None
    assert winning_bids([claim(1), claim(1), claim(1), claim(5), claim(9), claim(50, "failed")]) == {"typical": 1, "high": 5, "claims": 5}


def test_logs_and_team_games_keep_finished_games_only():
    row = lambda sid, game, seconds: {"player_id": sid, "game_id": game, "date": game, "team": "BOS", "stats": {"sp": seconds}}
    logs = game_logs([row("1", "b", 600), row("1", "a", 1200), row("1", "live", 60), row("TEAM_BOS", "a", 14400), row("2", "a", 0)], {"a", "b"}, lambda s: 1.0)
    assert {sid: [(g.game, g.min) for g in games] for sid, games in logs.items()} == {"1": [("a", 20), ("b", 10)]}
    game = lambda gid: {"game_id": gid, "date": gid, "home": {"team": "BOS"}, "away": {"team": "NYK"}}
    assert games_by_team([game("b"), game("a"), game("later")], {"a", "b"}) == {"BOS": [("a", "a"), ("b", "b")], "NYK": [("a", "a"), ("b", "b")]}
