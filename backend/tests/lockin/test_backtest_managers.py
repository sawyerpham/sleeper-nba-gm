import pytest

from app.lockin.backtest_managers import follow_app, gains
from app.lockin.weekplan import PlanPlayer

DAYS = ["2026-10-21", "2026-10-23"]


def entry(sid, played, proj=10.0, eligibility=("PG",)):
    player = PlanPlayer(sid=sid, name=sid, eligibility=list(eligibility), slot="BN", games=[], swing=0.45)
    return {"player": player, "days": list(played), "proj": dict.fromkeys(played, proj), "usual": proj, "played": played,
            "b2b": dict.fromkeys(DAYS, False), "benched": set()}


@pytest.mark.parametrize("first, last, counted", [(30.0, 1.0, 30.0), (2.0, 12.0, 12.0)])
def test_a_great_game_is_locked_and_a_poor_one_waits_for_the_last(first, last, counted):
    assert follow_app([entry("a", {DAYS[0]: first, DAYS[1]: last})], {"PG": 1}, DAYS) == counted


def test_a_game_played_on_the_bench_never_counts():
    starter, bench = entry("starter", {DAYS[0]: 9.0}, proj=20.0), entry("bench", {DAYS[0]: 50.0}, proj=5.0)
    assert follow_app([starter, bench], {"PG": 1}, DAYS) == 9.0


def test_the_choice_ignores_scores_that_have_not_happened_yet():
    totals = [follow_app([entry("a", {DAYS[0]: 30.0, DAYS[1]: later})], {"PG": 1}, DAYS) for later in (0.0, 99.0)]
    assert totals == [30.0, 30.0]


def test_gains_are_averaged_per_team_week():
    rows = [{"real": 100, "app": 110, "won": False, "app_won": True}, {"real": 100, "app": 104, "won": True, "app_won": True}]
    assert gains(rows) == (7.0, 0.5)
