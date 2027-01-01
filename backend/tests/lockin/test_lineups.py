from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from app.lockin import lineups, service
from app.lockin.service import _plan_players, week_view
from app.lockin.weekplan import Game, PlanPlayer, plan_today, plan_week
from tests.lockin.test_season import _lock_world
from tests.test_session import fixture_world  # noqa: F401

TIP = datetime(2026, 10, 21, 0, 0, tzinfo=timezone.utc)
ISO = "2026-10-21T00:00Z"


def watched(store, *moments):
    for minutes, starters in moments:
        lineups.record_lineups(store, "L", 1, [{"roster_id": 1, "starters": starters}], TIP + timedelta(minutes=minutes))
    return lineups.read_lineups(store, "L", 1)["1"]


@pytest.mark.parametrize("moments, state", [
    ([(-10, ["a"]), (5, ["a"]), (900, ["a"])], "yes"),
    ([(-10, ["b"]), (5, ["b"]), (60, ["b"]), (200, ["a"])], "no"),
    ([(-10, ["a"]), (5, ["a"]), (200, ["b"]), (300, ["a"])], "no"),
    ([(-1, ["b"]), (1, ["a"])], "unsure"),
    ([(-1, ["b"]), (5, ["b"]), (6, ["a"])], "unsure"),
    ([(-600, ["a"]), (600, ["a"])], "unsure"),
    ([(300, ["a"])], "unsure"),
])
def test_a_game_is_lockable_only_when_he_started_at_tip_and_stayed_in(moments, state):
    assert lineups.lock_state(watched(service.DATA_STORE, *moments), "a", ISO) == state


def test_moving_between_starting_slots_keeps_the_game():
    spans = watched(service.DATA_STORE, (-5, ["a", "b"]), (5, ["b", "a"]))
    assert len(spans) == 1 and lineups.lock_state(spans, "a", ISO) == "yes"


def test_your_answer_wins_until_he_is_seen_benched_again():
    spans = watched(service.DATA_STORE, (-10, ["b"]), (60, ["b"]), (70, ["a"]))
    mark = lambda ok: {"lockable": ok, "at": (TIP + timedelta(minutes=80)).isoformat()}
    assert lineups.lock_state(spans, "a", ISO, mark(True)) == "yes"
    assert lineups.lock_state(watched(service.DATA_STORE, (90, ["b"]), (95, ["a"])), "a", ISO, mark(True)) == "no"
    assert lineups.lock_state([], "a", None, mark(True)) == "yes"
    assert lineups.lock_state([], "a", None, mark(False)) == "no"
    assert lineups.lock_state([], "a", None) == "unsure"


def test_marks_are_kept_per_league_and_old_ones_dropped():
    store = service.DATA_STORE
    lineups.write_mark(store, "one", "a", date(2026, 10, 1), False, TIP)
    lineups.write_mark(store, "one", "a", date(2026, 10, 20), False, TIP)
    lineups.write_mark(store, "two", "a", date(2026, 10, 20), True, TIP)
    assert list(lineups.read_marks(store, "one")) == ["a|2026-10-20"]
    service.forget_league(store, "one")
    assert lineups.read_marks(store, "one") == {} and lineups.read_marks(store, "two")["a|2026-10-20"]["lockable"]


def _jenkins(state, is_user=True):
    game = lambda day, fp, st: {"date": f"2026-12-{day}", "proj": 9.0, "fp": fp, "state": st, "tip": None, "b2b": False}
    view = {"dates": ["2026-12-28", "2027-01-03"], "today": "2026-12-31", "now": None, "roster_positions": ["PG", "BN"],
            "players": {"j": {"player_id": None, "name": "j", "pos": ["PG"], "injury": "healthy",
                              "games": [game(30, 9.4, "post"), game(31, None, "pre")]}},
            "matchups": [[{"roster_id": 1, "starters": ["j"], "players": ["j"], "lockable": {"j": {"2026-12-30": state}}}]]}
    team = {"roster_id": 1, "is_user": is_user, "starters": ["j"], "players": ["j"], "reserve": []}
    players, _, _ = _plan_players(SimpleNamespace(valuations={}), view, team)
    plan_week(players, {"PG": 1})
    return players[0]


def test_a_game_played_on_the_bench_is_never_offered_as_a_lock():
    assert _jenkins("yes").x == 9.4
    for state in ("no", "unsure"):
        p = _jenkins(state)
        assert p.x is None and p.action == "WAIT" and p.value == p.w
        assert p.lock_check == {"date": "2026-12-30", "fp": 9.4, "final": True, "state": state}


def test_an_unsure_starter_keeps_his_slot_until_you_answer():
    day = "2026-10-22"
    for state, seated in (("unsure", "s"), ("no", "b")):
        check = {"date": "2026-10-21", "fp": 10.0, "final": True, "state": state}
        starter = PlanPlayer("s", "s", ["C"], "C", [Game("2026-10-21", 9, fp=10.0, started=True, final=True, dead=True), Game("2026-10-23", 9)], lock_check=check)
        tonight = PlanPlayer("b", "b", ["C"], "BN", [Game(day, 12, tip="2026-10-23T00:00Z")])
        plan_week([starter, tonight], {"C": 1})
        assert plan_today([starter, tonight], {"C": 1}, day).seats["C"] == [seated]


def test_an_unsure_game_still_counts_for_the_other_team():
    p = _jenkins("unsure", is_user=False)
    assert p.x == 9.4 and p.lock_check["state"] == "yes"


def test_a_starter_swapped_in_mid_game_can_make_way_for_a_later_player():
    day = "2026-10-21"
    live = PlanPlayer("s", "s", ["PG"], "PG", [Game(day, 20, fp=30.0, started=True, live=True, period=3, tip="2026-10-21T23:00Z", dead=True)])
    later = PlanPlayer("b", "b", ["PG"], "BN", [Game(day, 10, tip="2026-10-22T02:00Z")])
    plan_week([live, later], {"PG": 1})
    assert live.x is None and live.value == 0
    lineup = plan_today([live, later], {"PG": 1}, day, now="2026-10-22T00:30Z")
    assert lineup.seats["PG"] == ["b"] and not [w for w in lineup.watch if w["kind"] == "swap"]


def test_the_week_view_marks_your_games_only(fixture_world):
    s, canned, fetch = _lock_world(fixture_world)
    s.managers[0] = s.managers[0].model_copy(update={"is_user": True})
    store, view = service.DATA_STORE, lambda: week_view(s, fetch, 1, today=date(2026, 10, 23))["matchups"][0]
    for sid in ("a", "c"):
        lineups.write_mark(store, s.league.league_id, sid, date(2026, 10, 20), False, TIP)
    mine, theirs = view()
    assert mine["lockable"]["a"]["2026-10-20"] == "no" and theirs["lockable"]["c"]["2026-10-20"] == "unsure"


def test_the_recorder_reads_each_sleeper_league_once(monkeypatch):
    from app import notify

    league = SimpleNamespace(sleeper_league_id="L", roster_season="2026-27", timezone=None)
    asked = []

    def fetch(url, ttl):
        if "schedule" in url:
            return [{"week": 1, "date": "2000-01-03"}, {"week": 2, "date": "2999-01-01"}]
        asked.append(url)
        return [{"roster_id": 1, "starters": ["a", "0"]}, {"roster_id": 2, "starters": []}]
    monkeypatch.setattr(service, "http_fetch", lambda *a, **k: fetch)
    monkeypatch.setattr(notify, "slate_hot", lambda *a: False)
    state = SimpleNamespace(platform=None, store=service.DATA_STORE, leagues=SimpleNamespace(list_ids=lambda: ["x", "y"], load=lambda i: SimpleNamespace(league=league)))
    last = {}
    lineups.record_once(state, last)
    lineups.record_once(state, last)
    assert len(asked) == 1
    spans = lineups.read_lineups(service.DATA_STORE, "L", 2)
    assert list(spans) == ["1"] and spans["1"][0]["starters"] == ["a"]
