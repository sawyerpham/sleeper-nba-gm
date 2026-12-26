
from datetime import date

from app.lockin.service import actual_fp, current_week, days_still_out, ir_worthy, merge_sources, week_view
from tests.test_session import JOKIC, fixture_world, make_session  # noqa: F401  (pytest fixture)


def test_week_view_joins_schedule_projections_scores_and_tips(fixture_world):
    """Week view joins schedule projections scores and tips."""
    s = make_session(fixture_world, sleeper_league_id="L1")
    rec = s.players[JOKIC]
    s.players[JOKIC] = rec = rec.model_copy(update={"sleeper_id": "999", "team_abbr": "DEN"})
    s.managers[0] = s.managers[0].model_copy(update={"sleeper_roster_id": 1})
    box = {"pts": 40, "reb": 12, "ast": 10, "stl": 1, "blk": 1, "to": 3, "fgm": 15, "fga": 25, "ftm": 8, "fta": 9, "tpm": 2, "sp": 2160}
    canned = {
        "schedule/nba/regular/2026": [{"date": "2026-10-20", "week": 1, "home": {"team": "DEN"}, "away": {"team": "LAL"}},
                                      {"date": "2026-10-22", "week": 1, "home": {"team": "PHX"}, "away": {"team": "DEN"}},
                                      {"date": "2026-10-27", "week": 2, "home": {"team": "DEN"}, "away": {"team": "UTA"}}],
        "projections/nba/2026/1": [{"player_id": "999", "date": "2026-10-22", "stats": {"pts": 28, "reb": 12, "ast": 10}}],
        "stats/nba/2026/1": [{"player_id": "999", "date": "2026-10-20", "stats": box}],
        "league/L1/rosters": [{"roster_id": 1, "owner_id": "u1", "players": ["999"], "starters": ["999"],
                               "settings": {"wins": 1, "losses": 0, "fpts": 50, "fpts_decimal": 25},
                               "metadata": {"p_nick_999": " The Joker ", "p_nick_123": "traded away", "allow_pn": "on"}}],
        "league/L1/users": [{"user_id": "u1", "display_name": "me", "avatar": "abc", "metadata": {"team_name": "Joker Fans"}}],
        "league/L1/matchups/1": [{"roster_id": 1, "matchup_id": 1, "points": 31.5}, {"roster_id": 2, "matchup_id": 1, "points": 20}],
        "scoreboard?dates=20261020": {"events": [{"date": "2026-10-21T02:00Z", "status": {"type": {"state": "post", "shortDetail": "Final"}},
                                                  "competitions": [{"competitors": [{"homeAway": "home", "team": {"abbreviation": "DEN"}},
                                                                                    {"homeAway": "away", "team": {"abbreviation": "LAL"}}]}]}]},
    }
    fetch = lambda url, ttl: next((v for k, v in canned.items() if k in url), None)

    w = week_view(s, fetch, today=date(2026, 10, 21))
    assert w["week"] == 1 and w["dates"] == ["2026-10-20", "2026-10-22"]
    team = w["teams"][0]
    assert team["name"] == "Joker Fans" and team["user"] == "me" and team["avatar"] == "https://sleepercdn.com/avatars/thumbs/abc"
    assert w["players"]["999"]["nick"] == "The Joker" and "123" not in w["players"]
    assert team["is_user"] and team["fpts"] == 50.25 and team["wins"] == 1
    assert [len(m) for m in w["matchups"]] == [2]
    g1, g2 = w["players"]["999"]["games"]
    assert g1["opp"] == "LAL" and g1["state"] == "post" and g1["min"] == 36.0
    assert g1["fp"] == round(actual_fp(box, s.league.scoring), 2) and g1["fp"] > 20
    assert g2["opp"] == "PHX" and g2["fp"] is None and g2["proj"] > 0 and g2["tip"] is None
    assert team["starters"] == ["999"]   # a matchup without a lineup: /rosters'
    canned["league/L1/matchups/1"][0]["starters"] = ["0", "999"]   # this week's matchup has the newer lineup
    assert week_view(s, fetch, today=date(2026, 10, 21))["teams"][0]["starters"] == ["0", "999"]
    assert week_view(s, fetch, 1, today=date(2026, 10, 27))["teams"][0]["starters"] == ["999"]   # another week's doesn't count

    from app.lockin import service as season
    real = season.today_ct
    season.today_ct = lambda *_: date(2026, 10, 20)
    try:
        assert week_view(s, fetch)["day"] == "2026-10-22"
    finally:
        season.today_ct = real
    season.RETIRED.add("999")
    try:
        p = week_view(s, fetch, today=date(2026, 10, 21))["players"]["999"]
        assert p["retired"] and p["games"] == []
    finally:
        season.RETIRED.discard("999")


def test_week_view_falls_back_on_sleepers_schedule_when_espn_refuses_us(fixture_world):
    """ESPN blocking the server (403 since 2026-12-02): state, score and record come from Sleeper's schedule, no tip times."""
    s = make_session(fixture_world, sleeper_league_id="L1")
    s.players[JOKIC] = s.players[JOKIC].model_copy(update={"sleeper_id": "999", "team_abbr": "DEN"})
    s.managers[0] = s.managers[0].model_copy(update={"sleeper_roster_id": 1})
    canned = {
        "schedule/nba/regular/2026": [{"date": "2026-10-20", "week": 1, "status": "complete", "home": {"team": "DEN", "points": 110, "record": "1-0"},
                                       "away": {"team": "LAL", "points": 99, "record": "0-1"}},
                                      {"date": "2026-10-22", "week": 1, "status": "pre_game", "home": {"team": "PHX"}, "away": {"team": "DEN"}}],
        "league/L1/rosters": [{"roster_id": 1, "owner_id": "u1", "players": ["999"], "starters": ["999"], "settings": {}}],
    }

    def fetch(url, ttl):
        if "espn.com" in url:
            raise OSError("403 Client Error: Forbidden")
        return next((v for k, v in canned.items() if k in url), None)

    w = week_view(s, fetch, today=date(2026, 10, 21))
    g1, g2 = w["players"]["999"]["games"]
    assert (g1["state"], g2["state"]) == ("post", "pre") and g1["tip"] is None
    assert (g1["home"], g1["score"], g1["opp_score"], g1["record"], g2["score"]) == (True, 110, 99, "1-0", None)


def test_best_games_ranks_every_players_games_by_league_fp_with_the_game(fixture_world):
    """Best games: anyone's games (rostered or not) ranked by league FP, best first, with stat line and ESPN game."""
    from app.lockin.service import best_games

    s = make_session(fixture_world, sleeper_league_id="L1")
    s.players[JOKIC] = s.players[JOKIC].model_copy(update={"sleeper_id": "999", "team_abbr": "DEN"})
    big = {"pts": 40, "reb": 12, "ast": 10, "fgm": 15, "fga": 25, "ftm": 8, "fta": 9, "sp": 2160}
    canned = {
        "schedule/nba/regular/2026": [{"date": "2026-10-20", "week": 1, "home": {"team": "DEN"}, "away": {"team": "LAL"}}],
        "stats/nba/2026/1": [{"player_id": "5", "date": "2026-10-20", "team": "LAL", "opponent": "DEN", "stats": {"pts": 10, "sp": 1200},
                              "player": {"first_name": "Some", "last_name": "Guy", "fantasy_positions": ["SF"]}},
                             {"player_id": "999", "date": "2026-10-20", "team": "DEN", "opponent": "LAL", "stats": big},
                             {"player_id": "7", "date": "2026-10-20", "team": "LAL", "stats": {}},
                             {"player_id": "TEAM_DEN", "date": "2026-10-20", "team": "DEN", "stats": {"pts": 120, "sp": 14400}}],
        "scoreboard?dates=20261020": {"events": [{"id": "401", "date": "2026-10-21T02:00Z", "status": {"type": {"state": "post"}},
                                                  "competitions": [{"competitors": [{"homeAway": "home", "score": "120", "team": {"abbreviation": "DEN"}},
                                                                                    {"homeAway": "away", "score": "110", "team": {"abbreviation": "LAL"}}]}]}]},
    }
    got = best_games(s, lambda url, ttl: next((v for k, v in canned.items() if k in url), None), today=date(2026, 10, 21))
    assert [g["sid"] for g in got] == ["999", "5"] and got[0]["player_id"] == JOKIC and got[1]["name"] == "Some Guy"
    assert got[0]["fp"] == round(actual_fp(big, s.league.scoring), 2) and got[0]["lead"][0] == ["PTS", 40] and got[0]["fg"] == [15, 25]
    assert got[0]["game"].items() >= {"event": "401", "opp": "LAL", "home": True, "score": "120", "opp_score": "110", "state": "post"}.items()


def test_current_week_is_the_monday_to_sunday_span_holding_today():
    """Current week is the monday to sunday span holding today."""
    weeks = {1: ["2026-10-20", "2026-10-25"], 2: ["2026-10-26", "2026-11-01"]}
    assert current_week(weeks, date(2026, 10, 16)) == 1
    assert current_week(weeks, date(2026, 10, 25)) == 1
    assert current_week(weeks, date(2026, 10, 26)) == 2
    assert current_week(weeks, date(2027, 6, 1)) == 2


def test_lock_detection_and_your_answers():
    """Lock detection and your answers."""
    from app.lockin.service import detect_lock

    games = [{"date": "2026-10-20", "fp": 18.5}, {"date": "2026-10-22", "fp": 11.0}, {"date": "2026-10-24", "fp": None}]
    assert detect_lock(18.5, games, None) == ("locked", "2026-10-20")
    assert detect_lock(11.0, games, None) == ("maybe", "2026-10-22")
    assert detect_lock(0, games, None) == ("no", None)
    # Your answer always wins, even when Sleeper counts another game.
    assert detect_lock(11.0, games, "2026-10-22") == ("locked", "2026-10-22")
    assert detect_lock(11.0, games, "") == ("no", None)
    assert detect_lock(0, games, "2026-10-20") == ("locked", "2026-10-20")
    assert detect_lock(18.5, games, "") == ("no", None)
    assert detect_lock(18.5, games, "2026-10-22") == ("locked", "2026-10-22")
    # Locked on Thursday's 11.60, Sleeper counting Saturday's live 0.60 (2026-12-12): still locked on Thursday.
    live = [{"date": "2026-12-10", "fp": 11.6}, {"date": "2026-12-12", "fp": 0.6}]
    assert detect_lock(0.6, live, "2026-12-10") == ("locked", "2026-12-10")


def test_lock_answers_are_saved_per_league_and_week(tmp_path):
    """Lock answers are saved per league and week."""
    from app.lockin.service import read_locks, write_lock
    from nba_fantasy_shared.storage import JsonStore

    store = JsonStore(tmp_path)
    write_lock(store, "lg", 1, "999", "2026-10-20")
    write_lock(store, "lg", 1, "111", "")
    assert read_locks(store, "lg", 1) == {"999": "2026-10-20", "111": ""} and read_locks(store, "lg", 2) == {}
    write_lock(store, "lg", 1, "999", None)
    assert read_locks(store, "lg", 1) == {"111": ""}


def test_roster_rules_flag_a_healthy_player_on_ir_and_open_ir_spots(fixture_world):
    """Roster rules flag a healthy player on ir and open ir spots."""
    from app.lockin.service import team_plan

    s = make_session(fixture_world)
    positions = ["PG", "SG", "BN"]
    pl = lambda sid, inj="healthy": {"player_id": None, "name": sid, "team": "DEN", "pos": ["PG"], "injury": inj,
                                     "injury_note": "", "retired": False, "games": []}
    view = {"today": "2026-10-16", "dates": [], "roster_positions": positions, "reserve_slots": 2, "matchups": [],
            "players": {"a": pl("a"), "b": pl("b"), "c": pl("c", "out_long_term"), "back": pl("back")},
            "teams": [{"roster_id": 1, "name": "me", "is_user": True, "players": ["a", "b", "c", "back"],
                       "starters": ["a", "b"], "reserve": ["back"]}]}
    r = team_plan(s, view)["roster"]
    assert r["illegal"] == ["back"]
    assert r["ir_open"] == 1 and r["ir_candidates"] == [[{"name": "c"}, " out, move to IR"]]


def test_a_counted_latest_game_is_guessed_locked_when_locking_beats_waiting(fixture_world):
    """A counted latest game is guessed locked when locking beats waiting."""
    from app.lockin.service import team_plan

    s = make_session(fixture_world)
    g = lambda d, fp=None, proj=10.0, st="pre": {"date": d, "proj": proj, "fp": fp, "state": st, "tip": None, "min": None}
    pl = lambda sid, games: {"player_id": None, "name": sid, "team": "DEN", "pos": ["PG"], "injury": "healthy",
                             "injury_note": "", "retired": False, "games": games}
    view = {"today": "2026-10-21", "dates": [], "roster_positions": ["PG", "PG"], "reserve_slots": 0,
            "matchups": [[{"roster_id": 1, "points": 22.6, "players_points": {"hot": 18.6, "cold": 4.0}}]],
            "players": {"hot": pl("hot", [g("2026-10-20", 18.6, st="post"), g("2026-10-23")]),
                        "cold": pl("cold", [g("2026-10-20", 4.0, st="post"), g("2026-10-23")])},
            "teams": [{"roster_id": 1, "name": "rival", "is_user": False, "players": ["hot", "cold"], "starters": ["hot", "cold"], "reserve": []}]}
    out = {p["sid"]: p for p in team_plan(s, view, roster_id=1)["players"]}
    assert out["hot"]["lock_status"] == "guess" and out["hot"]["locked"] == 18.6
    assert out["cold"]["lock_status"] == "maybe" and out["cold"]["locked"] is None
    assert team_plan(s, view, roster_id=1)["points"] == 22.6   # the score is Sleeper's, never one built from guessed locks
    view["players"]["hot"]["games"][0]["state"] = "in"
    assert {p["sid"]: p["lock_status"] for p in team_plan(s, view, roster_id=1)["players"]}["hot"] == "maybe"
    view["players"]["hot"]["games"][0]["state"] = "post"
    view["teams"][0]["is_user"] = True
    mine = team_plan(s, view)
    assert mine["points"] == 22.6 and {p["lock_status"] for p in mine["players"]} == {"no"}   # your own team: never from one read


def test_one_read_never_locks_your_own_player_and_your_answer_always_wins(fixture_world):
    """Sleeper counting an earlier game once locks a rival's player, never yours; many reads predict yours; your answer beats both."""
    from app.lockin.service import team_plan

    s = make_session(fixture_world)
    g = lambda d, fp, st="post": {"date": d, "proj": 10.0, "fp": fp, "state": st, "tip": None, "min": None}
    games = [g("2026-10-20", 18.0), g("2026-10-22", 5.0), g("2026-10-24", None, "pre")]
    view = {"today": "2026-10-23", "dates": ["2026-10-20", "2026-10-24"], "roster_positions": ["PG"], "reserve_slots": 0,
            "matchups": [[{"roster_id": 1, "points": 18.0, "starters": ["a"], "players": ["a"], "players_points": {"a": 18.0}}]],
            "players": {"a": {"player_id": None, "name": "a", "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False, "games": games}},
            "teams": [{"roster_id": 1, "name": "t", "is_user": False, "players": ["a"], "starters": ["a"], "reserve": []}]}

    def lock(manual=None):
        """His (lock status, locked game) in the team's plan."""
        p = team_plan(s, view, roster_id=1, manual=manual)["players"][0]
        return p["lock_status"], p["lock_date"]
    assert lock() == ("locked", "2026-10-20")
    view["teams"][0]["is_user"] = True
    assert lock() == ("no", None) and lock({"a": "2026-10-22"}) == ("locked", "2026-10-22")
    view["matchups"][0][0]["seen_locks"] = {"a": "2026-10-20"}   # many reads agree: predicted, until you answer
    assert lock() == ("guess", "2026-10-20") and lock({"a": ""}) == ("no", None) and lock({"a": "2026-10-22"}) == ("locked", "2026-10-22")
    del view["matchups"][0][0]["seen_locks"]
    games[2].update(state="post", fp=7.0)   # the week is done: your answer stays, else his last game
    assert lock({"a": "2026-10-22"}) == ("locked", "2026-10-22") and lock() == ("locked", "2026-10-24")


def test_a_lock_is_only_seen_in_many_reads_after_a_later_game_is_over():
    """Sharpe's 8.45 (2026-12-13): an earlier game counted while his next one is being played is no lock; nor is a split vote."""
    from datetime import datetime, timedelta, timezone

    from app.lockin.service import seen_lock

    now = datetime.now(timezone.utc)
    g = lambda hours, fp, st="post": {"date": f"-{hours}h", "fp": fp, "state": st, "tip": (now - timedelta(hours=hours)).isoformat()}
    reads = lambda *pts: [(now.timestamp() - 60 * i, {"a": x}) for i, x in enumerate(pts)]
    two = [g(50, 12.75), g(20, 4.3)]
    assert seen_lock(reads(*[12.75] * 16, *[4.3] * 4), "a", two) == "-50h"
    assert seen_lock(reads(*[12.75] * 19), "a", two) is None                  # too few reads
    assert seen_lock(reads(*[12.75] * 14, *[4.3] * 6), "a", two) is None      # no clear majority
    assert seen_lock(reads(*[4.3] * 30), "a", two) is None                   # his latest: locked or not looks the same
    live = [g(20, 8.45), g(1, 3.0, "in")]
    assert seen_lock(reads(*[8.45] * 30), "a", live) is None and seen_lock(reads(*[8.45] * 30), "a", [g(20, 8.45), g(2.5, 3.0)]) is None
    assert seen_lock([(now.timestamp() - 18 * 3600, {"a": 12.75})] * 30, "a", two) is None   # read before the later game was over


def test_the_score_holds_while_sleeper_counts_another_game_at_every_read():
    """2026-12-20: 111.4 to 135.7 within 75 s with nothing being played. Your locks count their own game, the rest what most reads say."""
    from datetime import datetime, timedelta, timezone

    from app.lockin.service import _lineups, steady_score

    now = datetime.now(timezone.utc)
    g = lambda day, hours, fp, st="post": {"date": f"2026-12-{day}", "fp": fp, "state": st, "tip": (now - timedelta(hours=hours)).isoformat()}
    players = {"mine": {"games": [g(14, 120, 24.4), g(18, 30, 3.3)]}, "open": {"games": [g(16, 80, 12.45), g(18, 30, 9.95)]},
               "other": {"games": [g(16, 80, 8.45), g(18, 30, 5.75)]}, "sat": {"games": [g(16, 80, 9.4)]}}
    answers = {"mine": "2026-12-14", "open": "", "open@2026-12-16": "unlockable"}
    reads = []

    def score(mine, open_, other, sat=0.0, who=players):
        """The score shown after one more read of Sleeper's counted points."""
        raw = {"mine": mine, "open": open_, "other": other, "sat": sat}
        reads.append((now.timestamp() - 600 + len(reads), raw))
        side = {"starters": [*raw, "0"], "players": [*raw], "players_points": raw, "points": sum(raw.values()), "seen_locks": {}}
        steady_score(side, who, reads, answers, "week")
        return side["points"]

    flips = [(24.4, 9.95, 8.45), (3.3, 12.45, 5.75)] * 20   # a 50/50 split never moves it
    assert {score(*f) for f in flips} == {round(24.4 + 9.95 + 8.45, 2)}
    assert [score(3.3, 9.95, 5.75) for _ in range(40)][-1] == round(24.4 + 9.95 + 5.75, 2)   # a clear lead does
    assert score(3.3, 9.95, 5.75, sat=9.4) == round(24.4 + 9.95 + 5.75, 2)   # in the lineup after his game: one read isn't enough
    live = {**players, "other": {"games": [g(16, 80, 8.45), g(20, 0.2, 7.0, "in")]}}
    reads.clear()
    assert [score(24.4, 9.95, x / 2, who=live) for x in range(8)][-1] == round(24.4 + 9.95 + 7.0, 2)   # a game being played counts as it goes
    a, b = ({"roster_id": 1, "starters": ["a"], "points": p, "players_points": {"a": p}} for p in (1.0, 2.0))
    assert _lineups([a]) == _lineups([b]) != _lineups([{**a, "starters": ["b"]}])   # no reload for points alone


def test_only_locked_games_count_in_the_score(fixture_world):
    """2026-12-20: 131.4 was shown with 121.45 locked, the rest an unlocked starter's last game. Once the week is over it counts."""
    from app.lockin.service import locked_scores

    g = lambda day, fp, st="post": {"date": f"2026-12-{day}", "proj": 10.0, "fp": fp, "state": st, "tip": None, "min": 30.0 if fp else None}
    who = lambda *games: {"player_id": None, "name": "x", "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False, "games": list(games)}
    view = {"today": "2026-12-19", "dates": ["2026-12-14", "2026-12-20"], "roster_positions": ["PG", "PG", "PG"], "reserve_slots": 0,
            "players": {"mine": who(g(14, 24.4), g(18, 3.3)), "guess": who(g(14, 10.0), g(18, 4.0)), "open": who(g(18, 9.95), g(20, None, "pre")),
                        "o1": who(g(14, 8.0), g(18, 5.0)), "o2": who(g(18, 2.0), g(20, None, "pre"))},
            "teams": [{"roster_id": i, "name": "t", "is_user": i == 1, "players": ps, "starters": ps, "reserve": []} for i, ps in ((1, ["mine", "guess", "open"]), (2, ["o1", "o2"]))],
            "matchups": [[{"roster_id": 1, "points": 38.35, "starters": ["mine", "guess", "open"], "players": ["mine", "guess", "open"], "seen_locks": {"guess": "2026-12-14"},
                           "players_points": {"mine": 24.4, "guess": 10.0, "open": 9.95}},
                          {"roster_id": 2, "points": 10.0, "starters": ["o1", "o2"], "players": ["o1", "o2"], "seen_locks": {}, "players_points": {"o1": 8.0, "o2": 2.0}}]]}
    score = lambda answers: (locked_scores(make_session(fixture_world), view, answers), [m["points"] for m in view["matchups"][0]])[1]
    assert score({"mine": "2026-12-14", "open": ""}) == [34.4, 8.0]
    assert score({"mine": "2026-12-14", "open": "2026-12-18"}) == [44.35, 8.0]
    view["today"] = "2026-12-21"
    assert score({"mine": "2026-12-14", "open": "2026-12-18"}) == [44.35, 10.0]


def test_the_apps_locks_are_kept_apart_and_yours_always_win(fixture_world, tmp_path):
    """Looking at Today saves a predicted lock as the app's: never over an answer of yours, gone once you give one, shown as
    predicted, and corrected when many reads clearly say otherwise."""
    from datetime import datetime, timedelta, timezone

    from app.lockin.service import read_locks, seen_lock, team_plan, write_lock
    from nba_fantasy_shared.storage import JsonStore

    store, mon, thu = JsonStore(tmp_path), "2026-12-07", "2026-12-10"
    saved = lambda: read_locks(store, "L", 8)
    write_lock(store, "L", 8, "a", "")
    write_lock(store, "L", 8, "a", thu, auto=True)
    assert saved() == {"a": ""}
    write_lock(store, "L", 8, "a", None)
    for yours, left in ((("locked", mon), {"a": mon}), (("unlocked", thu), {"a": ""}), (("unlocked", mon), {"a@auto": thu}),
                        (("unlockable", thu), {"a": "", f"a@{thu}": "unlockable"})):
        write_lock(store, "L", 8, "a", thu, auto=True)
        assert saved() == {"a@auto": thu}
        write_lock(store, "L", 8, "a", yours[1], mark=yours[0])
        assert saved() == left
        for day in (None, thu):   # back to no answers
            write_lock(store, "L", 8, "a", day, mark="unlocked")
        write_lock(store, "L", 8, "a", None)

    now = datetime.now(timezone.utc)
    g = lambda day, hours, fp: {"date": day, "proj": 10.0, "fp": fp, "state": "post", "tip": (now - timedelta(hours=hours)).isoformat()}
    two, reads = [g(mon, 90, 12.75), g(thu, 20, 4.3)], lambda *pts: [(now.timestamp() - 60 * i, {"a": x}) for i, x in enumerate(pts)]
    assert seen_lock([], "a", two, mon) == seen_lock(reads(*[4.3] * 10), "a", two, mon) == mon            # too few reads: it stands
    assert seen_lock(reads(*[12.75] * 14, *[4.3] * 16), "a", two, mon) == mon                              # no clear majority: it stands
    assert seen_lock(reads(*[4.3] * 30), "a", two, mon) is None                                            # clearly his latest: not locked on Monday
    assert seen_lock(reads(*[12.75] * 30), "a", two, thu) == mon and seen_lock(reads(*[4.3] * 30), "a", two, thu) == thu

    view = {"today": thu, "dates": [mon, "2026-12-13"], "roster_positions": ["PG"], "reserve_slots": 0,
            "matchups": [[{"roster_id": 1, "points": 0.0, "starters": ["a"], "players": ["a"], "players_points": {}, "seen_locks": {"a": mon}}]],
            "players": {"a": {"player_id": None, "name": "a", "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False,
                              "games": [*two, {**g("2026-12-12", -40, None), "state": "pre"}]}},
            "teams": [{"roster_id": 1, "name": "t", "is_user": True, "players": ["a"], "starters": ["a"], "reserve": []}]}
    row = lambda manual: [team_plan(make_session(fixture_world), view, manual=manual)["players"][0][k] for k in ("lock_status", "lock_date", "lock_saved")]
    assert row({}) == ["guess", mon, False] and row({"a@auto": mon}) == ["guess", mon, True]
    assert row({"a@auto": mon, "a": thu}) == ["locked", thu, False] and row({"a@auto": mon, "a": ""}) == ["no", None, False]


def test_a_game_marked_unlockable_is_never_locked_or_counted(fixture_world, tmp_path):
    """Marking a game unlockable undoes a lock on it, stops its prediction, takes it out of the plan and, with the week
    done, hands the slot to his last other game; unlocked and locked take the mark off again."""
    from app.lockin.service import read_locks, team_plan, write_lock
    from nba_fantasy_shared.storage import JsonStore

    s, store = make_session(fixture_world), JsonStore(tmp_path)
    g = lambda d, fp, st="post": {"date": d, "proj": 10.0, "fp": fp, "state": st, "tip": None, "min": 30.0 if fp else None}
    mon, wed, fri = "2026-10-19", "2026-10-21", "2026-10-23"
    games = [g(mon, 18.0), g(wed, 40.0), g(fri, None, "pre")]
    view = {"today": "2026-10-22", "dates": [mon, fri], "roster_positions": ["PG"], "reserve_slots": 0,
            "matchups": [[{"roster_id": 1, "points": 0.0, "starters": ["a"], "players": ["a"], "players_points": {}}]],
            "players": {"a": {"player_id": None, "name": "a", "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False, "games": games}},
            "teams": [{"roster_id": 1, "name": "t", "is_user": True, "players": ["a"], "starters": ["a"], "reserve": []}]}

    def mark(day, how, **kw):
        """Save an answer for one game, then his row in the plan."""
        write_lock(store, "L", 1, "a", day, mark=how, **kw)
        return team_plan(s, view, manual=read_locks(store, "L", 1))["players"][0]
    p = team_plan(s, view)["players"][0]
    assert p["x"] == 40.0 and p["action"] == "LOCK" and p["unlockable"] == []
    p = mark(wed, "unlockable")
    assert p["x"] is None and p["action"] == "WAIT" and p["unlockable"] == [wed]   # Monday's window closed when Wednesday's game began
    view["matchups"][0][0]["seen_locks"] = {"a": wed}
    p = mark(wed, "locked", auto=True)   # a prediction seen in a browser that didn't know
    assert p["lock_status"] == "no" and p["unlockable"] == [wed]
    p = mark(wed, "locked")
    assert (p["lock_status"], p["lock_date"], p["unlockable"]) == ("locked", wed, [])
    assert mark(wed, "unlockable")["lock_status"] == "no" and read_locks(store, "L", 1) == {"a": "", f"a@{wed}": "unlockable"}
    p = mark(wed, "unlocked")
    assert p["x"] == 40.0 and p["lock_status"] == "no" and read_locks(store, "L", 1) == {"a": ""}
    assert mark(mon, "locked")["lock_date"] == mon and mark(wed, "unlockable")["lock_date"] == mon   # the other game's lock stays
    games[2].update(state="post", fp=7.0)
    mark(mon, "unlocked")
    p = mark(fri, "unlockable")
    assert (p["lock_status"], p["lock_date"], p["locked"]) == ("locked", mon, 18.0)   # the week is done: never a marked game
    assert mark(mon, "unlockable")["locked"] == 0.0


def test_a_team_with_no_games_left_is_scored_by_sleeper_not_by_lock_answers(fixture_world):
    """Once every game is final (here on the week's last day, before the week is over), the score, each starter's
    points and who won come from Sleeper's matchup: an answer saying he locked his 30 doesn't count when Sleeper
    counted the 5 he played after it (week 7: a team shown winning on its locks lost on Sleeper)."""
    from app.lockin.service import team_plan

    s = make_session(fixture_world)
    g = lambda d, fp: {"date": d, "proj": 10.0, "fp": fp, "state": "post", "tip": None, "min": None}
    pl = lambda sid, games: {"player_id": None, "name": sid, "team": "DEN", "pos": ["PG"], "injury": "healthy",
                             "injury_note": "", "retired": False, "games": games}
    side = lambda rid, sid, pts: {"roster_id": rid, "points": pts, "starters": [sid], "players": [sid], "players_points": {sid: pts}}
    team = lambda rid, sid: {"roster_id": rid, "name": sid, "is_user": rid == 2, "players": [sid], "starters": [sid], "reserve": []}
    view = {"today": "2026-10-22", "dates": ["2026-10-20", "2026-10-22"], "roster_positions": ["PG"], "reserve_slots": 0,
            "matchups": [[side(1, "hot", 5.0), side(2, "x", 20.0)]],
            "players": {"hot": pl("hot", [g("2026-10-20", 30.0), g("2026-10-22", 5.0)]), "x": pl("x", [g("2026-10-20", 20.0)])},
            "teams": [team(1, "hot"), team(2, "x")]}
    plan = team_plan(s, view, roster_id=1, manual={"hot": "2026-10-20"})
    assert plan["points"] == 5.0 and plan["opponent"]["points"] == 20.0
    assert plan["players"][0]["locked"] == 5.0 and plan["win_chance"] == 0.0
    assert team_plan(s, view, manual={"hot": "2026-10-20"})["win_chance"] == 1.0   # the other side of it


def test_news_merges_my_players_newest_first_and_flags_injuries():
    """News merges my players newest first and flags injuries."""
    from app.lockin.service import season_news

    note = lambda t, d, ms: {"published": ms, "metadata": {"title": t, "description": d}}
    feeds = {"a": [note("Al Pha - Questionable", "Pha (ankle) is questionable Monday.", 1_792_000_000_000),
                   note("", "", 1_792_900_000_000)],
             "b": [note("Bo Ta - Resting Monday", "Ta (rest) won't play Monday.", 1_792_100_000_000)],
             "c": [note("Cy Ga - Suffers torn Achilles", "Ga suffered a season-ending Achilles tear, Shams Charania reports.", 1_792_200_000_000)],
             "f": [note("Ben Simmons - Suffers torn Achilles", "Simmons tore his right Achilles.", 1_792_300_000_000)]}
    fetch = lambda url, ttl: {} if "injuries" in url else feeds[url.split("/")[-2]]

    view = {"teams": [{"is_user": True, "name": "me", "user": "meuser", "players": ["a", "b"]},
                      {"is_user": False, "name": "rival", "user": "rivaluser", "players": ["c"]}],
            "players": {"a": {"name": "Al Pha", "player_id": 1}, "b": {"name": "Bo Ta", "player_id": 2}, "c": {"name": "Cy Ga", "player_id": 3},
                        "f": {"name": "Ben Simmons", "player_id": 4, "team": "SAC"}}}
    n = season_news(view, fetch, watch=["f", "c", "zz"])
    assert [(x["headline"], x["injury"]) for x in n["mine"]] == [("Bo Ta - Resting Monday", False), ("Al Pha - Questionable", True)]
    assert [(x["headline"], x["injury"], x["user"]) for x in n["league"]] == [("Cy Ga - Suffers torn Achilles", True, "rivaluser")]
    assert [(x["name"], x["team"], x["owner"]) for x in n["free"]] == [("Ben Simmons", "SAC", None)]
    assert n["mine"][0]["published"].startswith("2026-")


def test_acquisitions_draft_price_then_moves_in_order():
    """Acquisitions draft price then moves in order."""
    from types import SimpleNamespace

    from app.lockin.service import acquisitions

    def fetch(url, ttl):
        """Stub fetcher returning canned Sleeper league responses by URL."""
        if url.endswith("/league/L"):
            return {"draft_id": "D"}
        if "/draft/D/picks" in url:
            return [{"player_id": "9", "roster_id": 1, "is_keeper": False, "metadata": {"amount": "24"}}]
        if url.endswith("/transactions/1"):
            return [{"type": "waiver", "status": "complete", "adds": {"9": 2}, "drops": None, "settings": {"waiver_bid": 7}, "status_updated": 30},
                    {"type": "free_agent", "status": "complete", "adds": None, "drops": {"9": 1}, "status_updated": 20},
                    {"type": "waiver", "status": "failed", "adds": {"9": 3}, "settings": {"waiver_bid": 9}, "status_updated": 25}]
        return []

    session = SimpleNamespace(league=SimpleNamespace(sleeper_league_id="L"))
    view = {"week": 1, "teams": [{"roster_id": 1, "name": "me"}, {"roster_id": 2, "name": "rival"}, {"roster_id": 3, "name": "other"}]}
    assert [(a["kind"], a["team"], a["price"]) for a in acquisitions(session, fetch, view, "9")] == [
        ("drafted", "me", 24), ("dropped", "me", None), ("claimed", "rival", 7)]


def test_next_years_keeper_price_follows_his_latest_price():
    """The rule prices the last thing paid for him: auction, keeper price, bid, or nothing for a free-agent add; a trade
    keeps it. No price once dropped, in a league that isn't a keeper league, or after a snake draft."""
    from types import SimpleNamespace

    from app.lockin.service import next_keeper_price
    from nba_fantasy_shared.models.league import KeeperEscalation, KeeperSettings

    session = SimpleNamespace(league=SimpleNamespace(sleeper_league_id="L", keeper=KeeperSettings(escalation=KeeperEscalation(round_up=True))))

    def price(*moves, kind=1, draft="auction"):
        """next_keeper_price for (kind, price) moves in a league of that Sleeper type and draft type."""
        def fetch(url, ttl):
            """Stub Sleeper: the league, its draft, no picks."""
            return {"draft_id": "D", "settings": {"type": kind}} if url.endswith("/league/L") else [] if url.endswith("/picks") else {"type": draft}
        return next_keeper_price(session, fetch, [{"kind": k, "price": p} for k, p in moves])

    cade = [("drafted", 58), ("keeper", 70)]
    assert price(*cade) == 84 and price(*cade, ("traded to", None)) == 84
    assert price(*cade, ("dropped", None)) is None and price(*cade, ("dropped", None), ("claimed", 7)) == 9
    assert price(*cade, ("dropped", None), ("picked up", None)) == 1 and price() is None
    assert price(*cade, kind=0) is None and price(*cade, draft="snake") is None


def test_waivers_say_so_when_sleeper_sent_no_waiver_settings():
    """Waivers say so when sleeper sent no waiver settings."""
    from app.lockin.service import waivers

    assert waivers(None, None, {"teams": [], "waiver": None}) == {"error": "Couldn't receive Sleeper waiver and FAAB data.", "claims": []}


def test_free_agents_whose_minutes_and_points_grew_are_on_the_rise(fixture_world):
    """Last 7 days against the 3 weeks before, finished games only; owned players, and more minutes without more points, don't count."""
    from app.lockin.service import form, on_the_rise

    def games(sid, old, new):
        """Three games two weeks ago and two this week, as (minutes, points) a game."""
        return [{"player_id": sid, "game_id": "g", "date": d, "stats": {"sp": m * 60, "pts": p}}
                for d, (m, p) in [("2026-11-24", old)] * 3 + [("2026-12-04", new)] * 2]
    rows = games("up", (18, 8), (30, 20)) + games("owned", (18, 8), (30, 30)) + games("empty", (18, 8), (30, 4)) + games("same", (30, 20), (31, 25))
    rows += [{"player_id": "up", "game_id": "live", "date": "2026-12-07", "stats": {"sp": 60, "pts": 0}}]
    got = on_the_rise(form(rows, {"g"}, make_session(fixture_world).league.scoring, date(2026, 12, 7)), {"up", "empty", "same"}, ["owned"])
    assert [(sid, f["was"]["min"], f["min"], f["gp"]) for sid, f in got["rising"]] == [("up", 18, 30, 2)]
    assert [sid for sid, _ in got["weakest"]] == ["owned"]


def test_timeline_hands_the_slot_to_a_later_player_at_his_check_in():
    """Timeline hands the slot to a later player at his check in."""
    from app.lockin.service import week_timeline
    from app.lockin.weekplan import Game, PlanPlayer, plan_week

    shai = PlanPlayer(sid="s", name="s", eligibility=["PG"], slot="PG", games=[Game("2026-10-20", 15, tip="2026-10-21T01:30:00Z")])
    reav = PlanPlayer(sid="r", name="r", eligibility=["PG"], slot="BN", games=[Game("2026-10-21", 12, tip="2026-10-22T02:00:00Z")])
    plan_week([shai, reav], {"PG": 1})
    view = {"tz": "America/Chicago", "dates": ["2026-10-20", "2026-10-21"], "day": "2026-10-20"}
    segs = week_timeline([shai, reav], {"PG": 1}, view, None)["segments"]
    assert [(x["seats"]["PG"], x["to"][:16]) for x in segs] == [
        (["s"], "2026-10-21T20:45"),
        (["r"], "2026-10-26T00:00")]
    assert shai.slot == "PG" and not shai.games[0].started


def test_timeline_does_a_nights_swaps_at_one_check_in_and_never_moves_a_player_mid_game():
    """Timeline does a nights swaps at one check in and never moves a player mid game."""
    from app.lockin.service import week_timeline
    from app.lockin.weekplan import Game, PlanPlayer, plan_week

    def guy(sid, slot, tip):
        """A one-game plan player in slot `slot`, tipping at `tip` on Wed 10/21 (CDT)."""
        return PlanPlayer(sid=sid, name=sid, eligibility=["C"], slot=slot, games=[Game("2026-10-21", 20, tip=tip)])
    six, six30, seven = guy("6:00", "C", "2026-10-21T23:00:00Z"), guy("6:30", "C", "2026-10-21T23:30:00Z"), guy("7:00", "C", "2026-10-22T00:00:00Z")
    nine, nine30 = guy("9:00", "BN", "2026-10-22T02:00:00Z"), guy("9:30", "BN", "2026-10-22T02:30:00Z")
    ps = [six, six30, seven, nine, nine30]
    plan_week(ps, {"C": 3})
    view = {"tz": "America/Chicago", "dates": ["2026-10-21"], "day": "2026-10-21"}
    segs = week_timeline(ps, {"C": 3}, view, None)["segments"]
    assert [(sorted(x["seats"]["C"]), x["to"][:16]) for x in segs] == [
        (["6:00", "6:30", "7:00"], "2026-10-21T20:45"),
        (["7:00", "9:00", "9:30"], "2026-10-26T00:00")]


def test_lead_stats_points_first_then_what_is_worth_fantasy_points(fixture_world):
    """Lead stats points first then what is worth fantasy points."""
    from app.lockin.service import lead_stats

    s = make_session(fixture_world)
    lead = lead_stats({"pts": 20, "reb": 10, "ast": 1, "stl": 0, "blk": 3, "tpm": 0}, s.league.scoring)
    assert lead[0] == ["PTS", 20] and lead[1:] == [["REB", 10], ["BLK", 3], ["AST", 1]]
    assert not any(label == "STL" for label, _ in lead)
    assert lead_stats({"pts": 7, "reb": 2}, s.league.scoring) == [["PTS", 7], ["REB", 2]]
    many = lead_stats({"pts": 30, "reb": 9, "ast": 8, "stl": 3, "blk": 2, "tpm": 4}, s.league.scoring)
    assert len(many) == 5 and many[0][0] == "PTS"


def test_team_ranks_offense_from_its_box_scores_and_defense_from_its_opponents():
    """Team ranks offense from its box scores and defense from its opponents."""
    from app.lockin.service import team_ranks

    def row(team, opp, game="g1", **st):
        """One team's box-score row for a game."""
        return {"player_id": f"TEAM_{team}", "team": team, "opponent": opp, "game_id": game, "stats": st}
    rows = [row("MEM", "BOS", pts=120, reb=50, to=20), row("BOS", "MEM", pts=100, reb=40, to=10),
            row("MEM", "DEN", pts=110, reb=50, to=18), row("DEN", "MEM", pts=130, reb=45, to=12),
            row("DEN", "BOS", pts=105, reb=35, to=15), row("BOS", "DEN", pts=115, reb=40, to=14),
            {"player_id": "123", "team": "MEM", "opponent": "BOS", "game_id": "g1", "stats": {"pts": 40}},
            row("MEM", "LAL", game="live", pts=30, reb=9, to=2)]
    done = {"g1"}
    r = team_ranks(rows, "MEM", done)
    assert r["games"] == 2 and r["teams"] == 3
    assert r["offense"]["pts"] == {"v": 115.0, "rank": 2}
    assert r["offense"]["reb"]["rank"] == 1 and r["offense"]["to"]["rank"] == 3
    assert r["defense"]["pts"] == {"v": 115.0, "rank": 3}
    assert team_ranks(rows, "BOS", done)["offense"]["reb"]["rank"] == 2 == team_ranks(rows, "DEN", done)["offense"]["reb"]["rank"]
    assert team_ranks(rows, "LAL", done) is None


def test_next_waiver_run_is_the_coming_saturday_or_sunday_at_2_am():
    """Next waiver run is the coming saturday or sunday at 2 am."""
    from datetime import datetime
    from zoneinfo import ZoneInfo

    from app.lockin.service import next_waiver_run

    ct = ZoneInfo("America/Chicago")
    at = lambda *a: datetime(*a, tzinfo=ct)
    assert next_waiver_run(at(2026, 10, 21, 15, 0), [5, 6], 2) == at(2026, 10, 24, 2, 0)
    assert next_waiver_run(at(2026, 10, 24, 1, 59), [5, 6], 2) == at(2026, 10, 24, 2, 0)
    assert next_waiver_run(at(2026, 10, 24, 18, 0), [5, 6], 2) == at(2026, 10, 25, 2, 0)
    assert next_waiver_run(at(2026, 10, 25, 2, 0), [5, 6], 2) == at(2026, 10, 31, 2, 0)
    assert next_waiver_run(at(2026, 10, 24, 18, 0), [2], 0) == at(2026, 10, 28, 0, 0)


def test_season_averages_count_finished_games_in_league_scoring(fixture_world):
    """Season averages count finished games in league scoring."""
    from app.lockin.service import season_averages

    s = make_session(fixture_world)
    box = {"pts": 20, "reb": 10, "ast": 4, "stl": 1, "blk": 1, "to": 2, "tpm": 2, "sp": 1800}
    rows = [{"player_id": "7", "game_id": "g1", "stats": box},
            {"player_id": "7", "game_id": "g2", "stats": {**box, "pts": 10, "reb": 6}},
            {"player_id": "7", "game_id": "live", "stats": {**box, "pts": 2}},
            {"player_id": "7", "game_id": "g3", "stats": {"pts": 0}},
            {"player_id": "8", "game_id": "g1", "stats": box}]
    a = season_averages(rows, {"7"}, {"g1", "g2", "g3"}, s.league.scoring)
    assert set(a) == {"7"} and a["7"]["gp"] == 2 and a["7"]["pts"] == 15.0 and a["7"]["reb"] == 8.0
    assert a["7"]["fp"] == round((actual_fp(box, s.league.scoring) + actual_fp({**box, "pts": 10, "reb": 6}, s.league.scoring)) / 2, 2)


def test_game_card_shows_both_teams_before_the_tip_with_their_ranks(fixture_world):
    """Game card shows both teams before the tip with their ranks."""
    from app.lockin.service import game_detail

    s = make_session(fixture_world)
    team = lambda abbr, name, ha, rec: {"homeAway": ha, "team": {"abbreviation": abbr, "displayName": name,
                                                                "logos": [{"href": f"https://logo/{abbr}.png"}]},
                                       "record": [{"type": "total", "summary": rec}]}
    canned = {
        "summary?event=9": {"header": {"competitions": [{"date": "2026-10-25T22:00Z", "status": {"type": {"state": "pre"}},
                                                         "competitors": [team("UTAH", "Utah Jazz", "home", "1-1"), team("LAL", "Los Angeles Lakers", "away", "2-0")]}]}},
        "schedule/nba/regular/2026": [{"date": "2026-10-21", "week": 1, "status": "complete", "game_id": "g1",
                                       "home": {"team": "UTA"}, "away": {"team": "LAL"}}],
        "stats/nba/2026/1": [{"player_id": "TEAM_UTA", "team": "UTA", "opponent": "LAL", "game_id": "g1", "stats": {"pts": 100}},
                             {"player_id": "TEAM_LAL", "team": "LAL", "opponent": "UTA", "game_id": "g1", "stats": {"pts": 110}}],
    }
    g = game_detail(s, lambda url, ttl: next((v for k, v in canned.items() if k in url), None), "9")
    away, home = g["teams"]
    assert g["state"] == "pre" and (away["abbr"], home["abbr"]) == ("LAL", "UTA")
    assert home["name"] == "Utah Jazz" and home["record"] == "1-1" and home["logo"] == "https://logo/UTAH.png"
    assert home["players"] == [] and home["ranks"]["offense"]["pts"]["rank"] == 2 and away["ranks"]["offense"]["pts"]["rank"] == 1


def test_sleeper_injuries_tag_every_hurt_player_red_or_yellow():
    """Sleeper injuries tag every hurt player red or yellow."""
    from types import SimpleNamespace

    from app.lockin.service import sleeper_injuries

    players = {"1": {"first_name": "Zach", "last_name": "Edey", "team": "MEM", "injury_status": "Out", "injury_body_part": "Ankle"},
               "2": {"first_name": "Cedric", "last_name": "Coward", "team": "MEM", "injury_status": "GTD", "injury_body_part": "Wrist"},
               "3": {"first_name": "Healthy", "last_name": "Guy", "team": "MEM", "injury_status": None},
               "4": {"first_name": "Free", "last_name": "Agent", "team": None, "injury_status": "Out"},
               "5": {"first_name": "Long", "last_name": "Term", "team": "BKN", "injury_status": "IR"}}
    rows = [{"player_id": sid, "date": "2026-12-02", "player": p} for sid, p in players.items()]
    calls = []

    def fetch(url, ttl):
        calls.append(url)
        return {"season": "2026", "week": 7} if url.endswith("/v1/state/nba") else rows if "/projections/nba/2026/7?" in url else None
    fetch.platform = SimpleNamespace(load_players_payload=lambda: ({"1": {"depth_chart_order": 1}, "2": {"depth_chart_order": 2}}, True, None))
    hurt = sleeper_injuries(fetch)
    assert set(hurt) == {"1", "2", "5"}
    assert (hurt["1"]["group"], hurt["2"]["group"], hurt["5"]["group"]) == ("out", "q", "out")
    assert hurt["1"]["body"] == "Ankle" and hurt["2"]["team"] == "MEM" and hurt["1"]["name"] == "Zach Edey"
    assert (hurt["1"]["starter"], hurt["2"]["starter"]) == (True, False)
    assert not any("/v1/players/nba" in u for u in calls)   # the 2.5 MB list is Sleeper's once-a-day call, never this one
    assert sleeper_injuries(lambda url, ttl: (_ for _ in ()).throw(OSError("down"))) == {}


def test_team_card_schedule_stats_and_injury_report(fixture_world):
    """Team card schedule stats and injury report."""
    from app.lockin.service import injury_report, team_player_stats, team_schedule

    sched = [{"date": "2026-10-22", "status": "complete", "home": {"team": "MEM", "points": 110}, "away": {"team": "UTA", "points": 120}},
             {"date": "2026-10-20", "status": "complete", "home": {"team": "BOS", "points": 99}, "away": {"team": "MEM", "points": 101}},
             {"date": "2026-10-25", "status": "pre_game", "home": {"team": "SAC"}, "away": {"team": "MEM"}},
             {"date": "2026-10-21", "status": "complete", "home": {"team": "LAL"}, "away": {"team": "DEN"}}]
    s = team_schedule(sched, "MEM")
    assert [(g["date"], g["home"], g["opp"], g["result"]) for g in s] == [
        ("2026-10-20", False, "BOS", "W"), ("2026-10-22", True, "UTA", "L"), ("2026-10-25", False, "SAC", None)]
    assert (s[0]["pts"], s[0]["opp_pts"]) == (101, 99)

    sess = make_session(fixture_world)
    sess.players[JOKIC] = sess.players[JOKIC].model_copy(update={"sleeper_id": "999", "team_abbr": "DEN"})
    line = {"sp": 2100, "pts": 30, "reb": 12, "ast": 9, "fgm": 12, "fga": 20, "ftm": 4, "fta": 5, "tpm": 2, "tpa": 4}
    rows = [{"player_id": "999", "team": "DEN", "game_id": "g1", "stats": line},
            {"player_id": "999", "team": "DEN", "game_id": "g2", "stats": {**line, "pts": 20, "fgm": 8}},
            {"player_id": "999", "team": "DEN", "game_id": "live", "stats": line},
            {"player_id": "TEAM_DEN", "team": "DEN", "game_id": "g1", "stats": line}]
    j = next(r for r in team_player_stats(sess, rows, {"g1", "g2"}, "DEN") if r["sleeper_id"] == "999")
    assert j["gp"] == 2 and j["pts"] == 25.0 and j["min"] == 35.0 and j["fg_pct"] == 50.0 and j["ft_pct"] == 80.0
    assert (j["tpm"], j["tpa"], j["tp_pct"]) == (2.0, 4.0, 50.0)

    hurt = {"1": {"name": "A", "team": "MEM", "group": "out"}, "2": {"name": "B", "team": "MEM", "group": "q"},
            "3": {"name": "C", "team": "BKN", "group": "out", "starter": True}, "4": {"name": "D", "team": "LAL", "group": "q"},
            "5": {"name": "E", "team": "LAL", "group": "q", "starter": True}}
    rep = injury_report(hurt)
    assert [t["abbr"] for t in rep] == ["BKN", "LAL", "MEM"] and rep[0]["starters_out"] == 1 and rep[1]["starters_q"] == 1
    assert (rep[2]["out"], rep[2]["q"], rep[2]["starters_out"]) == (1, 1, 0) and rep[1]["players"][0]["name"] == "E"


def test_a_final_counts_at_once_and_a_live_game_shows_its_score(monkeypatch):
    """Sleeper's schedule is hours old: ESPN's live and final games of today are laid over it, a postponed (0-0) one isn't."""
    from app.lockin import service

    game = lambda home, away, day="2026-12-14": {"date": day, "week": 9, "status": "pre_game", "game_id": home, "home": {"team": home}, "away": {"team": away}}
    sched = [game("DEN", "LAL"), game("MEM", "UTA"), game("BOS", "NYK"), game("DEN", "PHX", "2026-12-20")]
    side = lambda opp, state, us, them: {"opp": opp, "state": state, "score": us, "opp_score": them}
    monkeypatch.setattr(service, "today_ct", lambda *_: date(2026, 12, 14))
    monkeypatch.setattr(service, "espn_day_safe", lambda fetch, day, today: {
        "DEN": side("LAL", "in", "61", "58"), "MEM": side("UTA", "post", "110", "120"), "BOS": side("NYK", "post", "0", "0")})
    got = service.season_schedule(lambda url, ttl: sched, "2026")
    assert [g["status"] for g in got] == ["in_game", "complete", "pre_game", "pre_game"]
    den, mem = service.team_schedule(got, "DEN")[0], service.team_schedule(got, "MEM")[0]
    assert (den["pts"], den["opp_pts"], den["result"]) == (61, 58, None) and (mem["pts"], mem["result"]) == (110, "L")
    assert sched[0]["status"] == "pre_game"   # the cached answer is never changed


def test_ir_only_for_foreseeable_long_absences():
    """Sleeper IR status or a structural-injury note qualifies; illness, bruise, strain, spasms, healthy don't."""
    assert ir_worthy("out_long_term", None) and ir_worthy("out_season", "")
    assert ir_worthy("out_short_term", "Achilles - Surgery") and ir_worthy("out_short_term", "Foot - Fracture")
    assert not any(ir_worthy("out_short_term", n) for n in ("Illness", "Hip - Bruise", "Calf - Strain", "Back - Spasms", None))
    assert not ir_worthy("healthy", "Knee - Surgery")


def _story(head, text, published):
    """A news item in player_news's shape."""
    return {"headline": head, "story": text, "published": published, "injury": True}


def test_days_still_out_reads_durations_from_news():
    """Real FantasyPros/RotoWire wording (Jaren Jackson Jr., torn MCL): lower bound of the range, counted from the story's date."""
    from datetime import datetime, timezone
    now = datetime(2026, 11, 21, tzinfo=timezone.utc)
    mcl = _story("Jaren Jackson Jr. (knee) to miss 6-8 weeks", "Jaren Jackson Jr. has been diagnosed with a torn MCL in his right knee and will be sidelined for 6-8 weeks.", "2026-10-28T00:00:00+00:00")
    assert round(days_still_out([mcl], now)) == 42 - 24
    least = _story("Jaren Jackson - Expected to miss at least six weeks", "", "2026-11-21T00:00:00+00:00")
    assert days_still_out([least], now) == 42
    assert days_still_out([_story("X out for the season", "", "2026-11-20T00:00:00+00:00")], now) > 900
    assert days_still_out([_story("X cleared to return", "", "2026-11-20T00:00:00+00:00"), mcl], now) == 0
    for vague in ("X (knee) is week-to-week", "X is day-to-day with a sore hip", "X suffers knee injury Monday"):
        assert days_still_out([_story(vague, "", "2026-11-20T00:00:00+00:00")], now) is None
    assert days_still_out([], now) is None
    history = _story("X (hip) update", "X has been out for the past two weeks.", "2026-11-20T00:00:00+00:00")
    assert days_still_out([history], now) is None   # how long he has been out is not how long he will be


def test_ir_candidate_comes_from_news_when_sleeper_only_says_out(fixture_world):
    """Sleeper marks him just Out, but the news says 6-8 weeks: he's an IR candidate; a different Out player is not."""
    from datetime import datetime, timezone

    from app.lockin.service import team_plan

    s = make_session(fixture_world)
    pl = lambda sid, inj="healthy": {"player_id": None, "name": sid, "team": "DEN", "pos": ["PG"], "injury": inj,
                                     "injury_note": "", "retired": False, "games": []}
    view = {"today": "2026-10-16", "dates": [], "roster_positions": ["PG", "SG", "BN"], "reserve_slots": 1, "matchups": [],
            "players": {"a": pl("a"), "jj": pl("jj", "out_short_term"), "ill": pl("ill", "out_short_term")},
            "teams": [{"roster_id": 1, "name": "me", "is_user": True, "players": ["a", "jj", "ill"], "starters": ["a", "jj"], "reserve": []}]}
    ms = int(datetime.now(timezone.utc).timestamp() * 1000)
    feeds = {"jj": [{"published": ms, "metadata": {"title": "JJ (knee) to miss 6-8 weeks", "description": "Torn MCL, sidelined for 6-8 weeks."}}],
             "ill": [{"published": ms, "metadata": {"title": "ill is out with an illness", "description": "Day-to-day."}}]}
    fetch = lambda url, ttl: {} if "injuries" in url else feeds[url.split("/")[-2]]
    assert team_plan(s, view, fetch=fetch)["roster"]["ir_candidates"] == [[{"name": "jj"}, " out for ~42 days, move to IR"]]
    assert team_plan(s, view)["roster"]["ir_candidates"] == []


def test_days_still_out_live_wording_cases():
    """Wording seen in the live feed: 'two more weeks' counts; 'will return at some point this season' is long, not back."""
    from datetime import datetime, timezone
    now = datetime(2026, 11, 21, tzinfo=timezone.utc)
    hali = _story("Tyrese Haliburton - Expected to miss at least two more weeks", "", "2026-11-20T00:00:00+00:00")
    assert round(days_still_out([hali], now)) == 13
    dv = _story("Donte DiVincenzo (Achilles) expected to return at some point this season", "Connelly believes DiVincenzo will return at some point this season", "2026-10-05T00:00:00+00:00")
    assert days_still_out([dv], now) > 900


def test_espn_return_date_decides_when_it_has_a_row(fixture_world):
    """ESPN's return date beats the news text: 8+ days out = IR candidate, 'tomorrow' = not, even if the news says weeks."""
    from app.lockin.service import ESPN_INJURIES, team_plan

    s = make_session(fixture_world)
    pl = lambda sid, inj="healthy": {"player_id": None, "name": sid, "team": "DEN", "pos": ["PG"], "injury": inj,
                                     "injury_note": "", "retired": False, "games": []}
    view = {"today": "2026-11-21", "dates": [], "roster_positions": ["PG", "SG", "BN"], "reserve_slots": 2, "matchups": [],
            "players": {"a": pl("a"), "far": pl("far", "out_short_term"), "near": pl("near", "out_short_term")},
            "teams": [{"roster_id": 1, "name": "me", "is_user": True, "players": ["a", "far", "near"], "starters": ["a", "far"], "reserve": []}]}
    row = lambda name, back: {"athlete": {"displayName": name}, "details": {"returnDate": back, "type": "Finger", "detail": "Sprain"}}
    espn = {"injuries": [{"injuries": [row("far", "2026-12-14"), row("near", "2026-11-22")]}]}
    fetch = lambda url, ttl: espn if url == ESPN_INJURIES else []
    assert team_plan(s, view, fetch=fetch)["roster"]["ir_candidates"] == [[{"name": "far"}, " out for ~23 days with finger sprain, move to IR"]]


def test_ir_call_says_how_long_and_why():
    """Every shape the feeds send (2026-12-16): part and detail, part only, surgery, illness, personal, nothing, season."""
    from app.lockin.calls import ir_words

    say = lambda *a: ir_words("X", *a)[1]
    assert say(10, False, "Finger", "Sprain") == " out for ~10 days with finger sprain, move to IR"
    assert say(11, False, "Knee", None) == say(11, False, "Knee", "Not Specified") == " out for ~11 days with knee injury, move to IR"
    assert say(None, True, "Achilles", "Surgery") == " out for the season after Achilles surgery, move to IR"
    assert say(9, False, "Illness", None) == " out for ~9 days with illness, move to IR"
    assert say(9, False, "Personal", None) == " out for ~9 days for personal reasons, move to IR"
    assert say(None, False, "Undisclosed", None) == say(None, False, "", "") == " out, move to IR"


def test_news_from_both_providers_is_one_entry_per_event():
    """Sleeper's feed has FantasyPros and RotoWire reporting each event; Shai's real entries merge to 3, FantasyPros kept."""
    item = lambda src, at, head, story: {"source": src, "published": f"2026-11-{at}:00+00:00", "headline": head, "story": story, "injury": False}
    sga = "Shai Gilgeous-Alexander"
    feed = [
        item("fantasy_pros", "21T23:00", f"{sga} (back/neck) listed questionable Sunday", f"{sga} is listed as questionable for Sunday's game against the Heat."),
        item("rotowire", "21T22:45", f"{sga} - Questionable to play Sunday", "Gilgeous-Alexander (back/neck) is listed as questionable for Sunday's game versus Miami."),
        item("fantasy_pros", "21T14:55", f"{sga} leads offense in Friday's win over Pelicans",
             f"{sga} led the Thunder offense Friday night, scoring 40 points (14-24 FG, 4-7 3PT, 8-11 FT) in a 126-120 win over the Pelicans."),
        item("rotowire", "21T03:37", f"{sga} - Drops 40-piece in win",
             "Gilgeous-Alexander recorded 40 points (14-24 FG, 4-7 3Pt, 8-11 FT) during Friday's 126-120 win over the Pelicans."),
        item("fantasy_pros", "19T15:20", f"{sga} scores 34 in Wednesday's loss", f"{sga} scored 34 points in a loss to the Grizzlies on Wednesday."),
    ]
    got = merge_sources(feed)
    assert [(n["source"], n["published"][8:16]) for n in got] == [("fantasy_pros", "21T23:00"), ("fantasy_pros", "21T14:55"), ("fantasy_pros", "19T15:20")]
    # two different events close together stay two (Edwards: the diagnosis vs an unrelated status line an hour earlier)
    ed = "Anthony Edwards"
    two = [item("fantasy_pros", "27T23:00", f"{ed} (knee) to miss up to two months", "Edwards will undergo an arthroscopic procedure and miss up to two months."),
           item("rotowire", "27T22:05", f"{ed} - Questionable for Wednesday", "Edwards is questionable for Wednesday's game against the Hawks.")]
    assert len(merge_sources(two)) == 2


def test_ir_follows_the_leagues_reserve_switches():
    """IR eligibility comes from the league's reserve_allow_* switches (these are a real league's, 2026-11-30); a
    league without them allows Out only; an unknown or missing tag never fits IR."""
    from app.lockin.service import ir_allowed

    real = {"out": True, "dnr": True, "cov": True, "dtd": False, "doubtful": False, "sus": False, "na": False}
    assert [ir_allowed(t, real) for t in ("Out", "IR", "DNR", "DTD", "GTD", "Doubtful", "Sus", None)] == \
        [True, True, True, False, False, False, False, False]
    assert ir_allowed("DTD", {**real, "dtd": True}) and not ir_allowed("Out", {**real, "out": False})
    assert ir_allowed("Out", {}) and not ir_allowed("DTD", {}) and not ir_allowed("Weird", real)


def test_seasons_turn_over_on_july_first():
    """The roster season is the one being played or drafted for (from July 1); the stats season is the one before."""
    from datetime import date

    from app.config import current_seasons

    assert current_seasons(date(2026, 11, 30)) == ("2026-27", "2025-26")
    assert current_seasons(date(2027, 6, 30)) == ("2026-27", "2025-26")
    assert current_seasons(date(2027, 7, 1)) == ("2027-28", "2026-27")


def test_a_finished_espn_day_is_fetched_once_and_kept_across_restarts(monkeypatch):
    """A day whose games are all final is read from ESPN once and then from disk; a day still being played is not saved."""
    from app.lockin import service

    def board(state):
        return {"events": [{"id": "1", "date": "2026-12-01T00:00Z", "status": {"type": {"state": state}},
                            "competitions": [{"competitors": [{"homeAway": "home", "team": {"abbreviation": "DEN"}},
                                                              {"homeAway": "away", "team": {"abbreviation": "LAL"}}]}]}]}
    calls = []
    fetch = lambda url, ttl: calls.append(url) or board("in" if "20261202" in url else "post")
    today = date(2026, 12, 2)
    assert service.espn_day(fetch, "2026-12-01", today)["DEN"]["state"] == "post"
    assert service.espn_day(fetch, "2026-12-02", today)["DEN"]["state"] == "in"
    monkeypatch.setattr(service, "_days", None)   # a restart: memory gone, the disk file stays
    service.espn_day(fetch, "2026-12-01", today)
    service.espn_day(fetch, "2026-12-02", today)
    assert [u[-8:] for u in calls] == ["20261201", "20261202", "20261202"]


def test_a_league_url_sleeper_suddenly_404s_keeps_its_last_good_answer_across_restarts(monkeypatch):
    """Sleeper's API 404'd a live league's matchups while its app showed them (2026-12-02): keep the last good answer."""
    from types import SimpleNamespace

    from app.lockin import service

    answers = {"status": 200, "body": [{"roster_id": 1, "matchup_id": 3}]}
    resp = lambda: SimpleNamespace(status_code=answers["status"], json=lambda: answers["body"], raise_for_status=lambda: None)
    platform = SimpleNamespace(session=SimpleNamespace(get=lambda url, timeout: resp()))
    fetch = service.http_fetch(platform)
    league, other = service.LEAGUE_URL + "L1/matchups/7", service.SLEEPER + "/projections/nba/2026/7"
    monkeypatch.setattr(service, "_cache", {})
    assert fetch(league, 0) == fetch(other, 0) == [{"roster_id": 1, "matchup_id": 3}]
    monkeypatch.setattr(service, "_cache", {})   # a restart
    answers["status"] = 404
    assert fetch(league, 0) == [{"roster_id": 1, "matchup_id": 3}] and fetch(other, 0) is None


def test_live_reads_are_shared_survive_a_hiccup_and_note_changes(monkeypatch):
    """Ten callers at once make one request; a failed live read keeps the last answer for LIVE_TTL, then raises; _changed
    moves only when the answer differs."""
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor
    from types import SimpleNamespace

    import pytest
    import requests

    from app.lockin import service

    calls, body, down = [], [1], []

    def get(url, timeout):
        """A slow Sleeper that can be down."""
        calls.append(url)
        time.sleep(0.3 if down else 0.05)
        if down:
            raise requests.ConnectionError("down")
        return SimpleNamespace(status_code=200, json=lambda: list(body), raise_for_status=lambda: None)

    age = lambda s: service._cache.update({url: (time.monotonic() - s, service._cache[url][1])})
    monkeypatch.setattr(service, "_cache", {})
    monkeypatch.setattr(service, "_changed", {})
    fetch, url = service.http_fetch(SimpleNamespace(session=SimpleNamespace(get=get))), service.SLEEPER + "/stats/x"
    with ThreadPoolExecutor(10) as pool:
        assert list(pool.map(lambda _: fetch(url, service.LIVE_TTL), range(10))) == [[1]] * 10
    assert len(calls) == 1
    first = service._changed[url]
    age(30)
    assert fetch(url, service.LIVE_TTL) == [1] and len(calls) == 2 and service._changed[url] == first
    body.append(2)
    age(30)
    assert fetch(url, service.LIVE_TTL) == [1, 2] and service._changed[url] > first
    down.append(1)
    age(30)
    assert fetch(url, service.LIVE_TTL) == [1, 2]
    age(91)
    calls.clear()

    together = threading.Barrier(10)

    def fails(_):
        """One of ten callers asking at the same moment while Sleeper is down."""
        together.wait()
        with pytest.raises(requests.ConnectionError):
            fetch(url, service.LIVE_TTL)

    with ThreadPoolExecutor(10) as pool:
        list(pool.map(fails, range(10)))
    assert len(calls) == 1   # they share the failure instead of each waiting out its own timeout


def test_settled_weeks_and_finished_drafts_are_read_once_and_kept(monkeypatch):
    """A week's box scores are kept STATS_SETTLE_DAYS after it ended (not before); a draft once Sleeper calls it complete."""
    from app.lockin import service

    schedule = [{"date": "2026-11-29", "week": 6}, {"date": "2026-11-30", "week": 7}]
    draft = {"status": "drafting"}
    calls = []

    def fetch(url, ttl):
        calls.append(url)
        return schedule if "/schedule/" in url else draft if url.endswith("/draft/D") else [{"player_id": "1"}]
    stats = lambda: [u for u in calls if "/stats/" in u]
    monkeypatch.setattr(service, "today_ct", lambda tz=None: date(2026, 11, 30))   # 1 day after week 6: not settled
    service.week_stats(fetch, "2026", 6, live=False)
    service.week_stats(fetch, "2026", 6, live=False)
    assert len(stats()) == 2
    monkeypatch.setattr(service, "today_ct", lambda tz=None: date(2026, 12, 1))    # 2 days after: read once, then kept
    service.week_stats(fetch, "2026", 6, live=False)
    monkeypatch.setattr(service, "_final", {})                                     # a restart
    assert service.week_stats(fetch, "2026", 6, live=False) == [{"player_id": "1"}] and len(stats()) == 3

    service.draft_picks(fetch, "D")
    draft["status"] = "complete"
    service.draft_picks(fetch, "D")
    service.draft_picks(fetch, "D")
    assert sum(u.endswith("/draft/D") for u in calls) == 2


def test_players_tab_lists_who_has_whom_with_season_averages(fixture_world):
    """Rostered players and anyone who has played show up, a free agent with no owner; a player with neither is left out."""
    from app.lockin.service import league_players

    s = make_session(fixture_world)
    other = next(pid for pid in s.players if pid != JOKIC)
    s.players[JOKIC] = s.players[JOKIC].model_copy(update={"sleeper_id": "999", "team_abbr": "DEN"})
    s.players[other] = s.players[other].model_copy(update={"sleeper_id": "888", "team_abbr": "LAL"})
    box = {"pts": 20, "reb": 10, "sp": 1800}
    canned = {"schedule/nba/regular/2026": [{"game_id": "g1", "date": "2026-10-20", "week": 1, "status": "complete", "home": {"team": "LAL"}, "away": {"team": "DEN"}}],
              "stats/nba/2026/1": [{"player_id": "888", "game_id": "g1", "stats": box}]}
    fetch = lambda url, ttl: next((v for k, v in canned.items() if k in url), None)
    view = {"week": 1, "teams": [{"roster_id": 4, "players": ["999"]}], "injury_tags": {"999": "Out"}, "players": {}}
    got = {p["sleeper_id"]: p for p in league_players(s, fetch, view)["players"]}
    assert set(got) == {"999", "888"}
    assert got["999"]["owner"] == 4 and got["999"]["season"] is None and got["999"]["injury_tag"] == "Out"
    assert got["888"]["owner"] is None and got["888"]["season"]["min"] == 30.0 and got["888"]["season"]["pts"] == 20.0


def test_scorer_remembers_lines_but_never_a_stale_one(fixture_world, monkeypatch):
    """The same FP as actual_fp, scored once; a corrected stat or other scoring rules are scored afresh."""
    from app.lockin import service

    scoring, line = make_session(fixture_world).league.scoring, {"sp": 1800, "pts": 31, "reb": 10, "ast": 4}
    calls = []
    monkeypatch.setattr(service, "_scored", {})
    monkeypatch.setattr(service, "actual_fp", lambda st, sc: calls.append(1) or actual_fp(st, sc))
    assert service.scorer(scoring)(line) == service.scorer(scoring)(dict(line)) == actual_fp(line, scoring) and len(calls) == 1
    fixed = {**line, "reb": 9}
    assert service.scorer(scoring)(fixed) == actual_fp(fixed, scoring) != actual_fp(line, scoring)
    other = scoring.model_copy(update={"base": scoring.base.model_copy(update={"pts": scoring.base.pts + 1})})
    assert service.scorer(other)(line) == actual_fp(line, other) != actual_fp(line, scoring)


def test_nba_team_table_counts_finished_games_from_both_sides(fixture_world):
    """A team's own box score and fantasy points, what its opponent scored against it, and W-L from the schedule."""
    from app.lockin.service import nba_team_stats

    scoring = make_session(fixture_world).league.scoring
    line = {"pts": 20, "reb": 10, "sp": 1800}
    rows = [{"player_id": "TEAM_DEN", "team": "DEN", "opponent": "LAL", "game_id": "g1", "stats": {"pts": 110, "reb": 40}},
            {"player_id": "TEAM_LAL", "team": "LAL", "opponent": "DEN", "game_id": "g1", "stats": {"pts": 100, "reb": 45}},
            {"player_id": "1", "team": "DEN", "opponent": "LAL", "game_id": "g1", "stats": line},
            {"player_id": "TEAM_DEN", "team": "DEN", "opponent": "UTA", "game_id": "live", "stats": {"pts": 50}}]
    schedule = [{"game_id": "g1", "status": "complete", "home": {"team": "DEN", "points": 110}, "away": {"team": "LAL", "points": 100}}]
    got = {t["abbr"]: t for t in nba_team_stats(rows, schedule, {"g1"}, scoring, {"DEN": 3})}
    den, lal = got["DEN"], got["LAL"]
    assert (den["wins"], den["losses"], den["gp"], den["pts"], den["pts_allowed"], den["diff"]) == (1, 0, 1, 110.0, 100.0, 10.0)
    assert den["fp"] == lal["fp_allowed"] == round(actual_fp(line, scoring), 1) and den["games_week"] == 3
    assert (lal["wins"], lal["losses"], lal["reb"]) == (0, 1, 45.0)


def test_each_team_gets_its_side_of_the_point_spread():
    """ESPN gives the home team's line (HOU @ TOR, "HOU -7.5", is 7.5); a game without one, or with a null entry, has None."""
    from app.lockin.service import espn_day

    def day(odds):
        """One HOU @ TOR scoreboard with these odds -> (TOR's line, HOU's line)."""
        teams = [{"homeAway": "home", "team": {"abbreviation": "TOR"}}, {"homeAway": "away", "team": {"abbreviation": "HOU"}}]
        out = espn_day(lambda url, ttl: {"events": [{"date": "2026-12-20T20:30Z", "status": {"type": {"state": "pre"}}, "competitions": [{"competitors": teams, **odds}]}]},
                       "2026-12-20", date(2026, 12, 20))
        return out["TOR"]["spread"], out["HOU"]["spread"]
    assert day({"odds": [None, {"details": "HOU -7.5", "spread": 7.5}]}) == (7.5, -7.5)
    assert day({}) == day({"odds": [None]}) == day({"odds": [{"details": "x"}]}) == (None, None)


def test_a_zone_ahead_of_eastern_keeps_the_nba_day_and_week(monkeypatch):
    """At 10 AM Thursday in Manila, Wednesday's games are on: today is still Wednesday, and the timeline's week runs on
    Eastern midnights. West of Eastern the zone's own date and midnights count."""
    from datetime import datetime, timezone
    from zoneinfo import ZoneInfo

    from app.lockin import service

    class Clock(datetime):
        """A stopped clock."""
        @classmethod
        def now(cls, tz=None):
            """Dec 23, 9 PM Eastern."""
            return datetime(2026, 12, 24, 2, 0, tzinfo=timezone.utc).astimezone(tz)
    monkeypatch.setattr(service, "datetime", Clock)
    assert service.today_ct(ZoneInfo("Asia/Manila")) == service.today_ct(ZoneInfo("America/Los_Angeles")) == date(2026, 12, 23)
    week = lambda tz: service.week_timeline([], {}, {"tz": tz, "dates": ["2026-12-21"], "day": None}, None)["start"]
    assert week("Asia/Manila") == "2026-12-21T00:00:00-05:00"
    assert week("America/Los_Angeles") == "2026-12-21T00:00:00-08:00"


def _lock_world(fixture_world):
    """A league of two teams in a finished week 1 and what Sleeper answers: "a" is locked on Tuesday's game, "b" isn't
    locked and missed Thursday's, "c" was traded to UTA since and is locked on his Tuesday game for DEN."""
    s = make_session(fixture_world, sleeper_league_id="L1")
    base = s.players[JOKIC]
    for i, (sid, team) in enumerate((("a", "DEN"), ("b", "DEN"), ("c", "UTA"))):
        s.players[JOKIC + i * 10**7] = base.model_copy(update={"player_id": JOKIC + i * 10**7, "sleeper_id": sid, "team_abbr": team})
    s.managers[0] = s.managers[0].model_copy(update={"sleeper_roster_id": 1})
    line = lambda sid, day, pts, team="DEN": {"player_id": sid, "date": f"2026-10-{day}", "team": team, "stats": {"pts": pts, "sp": 1800} if pts else {}}
    game = lambda n, day, away: {"game_id": n, "date": f"2026-10-{day}", "week": 1, "status": "complete", "home": {"team": "DEN"}, "away": {"team": away}}
    ros = lambda i, who: {"roster_id": i, "owner_id": f"u{i}", "players": who, "starters": who, "settings": {}}
    canned = {
        "schedule/nba/regular/2026": [game("g1", 20, "LAL"), game("g2", 22, "PHX")],
        "stats/nba/2026/1": [line("a", 20, 40), line("a", 22, 10), line("b", 20, 30), line("b", 22, 0), line("c", 20, 20)],
        "league/L1/rosters": [ros(1, ["a", "b"]), ros(2, ["c"])],
        "league/L1/matchups/1": [{"roster_id": 1, "matchup_id": 1, "points": 1.0, "players": ["a", "b"], "starters": ["a", "b"], "players_points": {"a": 1.0, "b": 9.0}},
                                 {"roster_id": 2, "matchup_id": 1, "points": 2.0, "players": ["c"], "starters": ["c"], "players_points": {"c": 2.0}}],
        "graphql": {"data": {"matchup_legs_raw": [{"roster_id": 1, "starters_games": {"a": "g1"}}, {"roster_id": 2, "starters_games": {"c": "g1"}}]}},
        "league/L1/users": [],
        "league/L1": {"roster_positions": ["C", "C"], "settings": {}},
    }

    def fetch(url, ttl):
        """Sleeper, with ESPN out of reach."""
        if "espn.com" in url:
            raise OSError("no ESPN")
        return next((v for k, v in canned.items() if k in url), None)
    return s, canned, fetch


def test_sleepers_own_locks_decide_the_score(fixture_world, monkeypatch):
    """Locked: that game. Not locked: his last scheduled game, 0 when he missed it. A traded player keeps his old team's games."""
    from app.lockin import service

    monkeypatch.setattr(service, "_picks", {})
    s, canned, fetch = _lock_world(fixture_world)
    fp = lambda pts: round(actual_fp({"pts": pts, "sp": 1800}, s.league.scoring), 2)
    points = lambda: [m["points"] for m in week_view(s, fetch, 1, today=date(2026, 10, 27))["matchups"][0]]
    assert points() == [fp(40), fp(20)]
    canned["graphql"] = {"data": {"matchup_legs_raw": None}, "errors": [{"code": "unauthorized"}]}
    assert points() == [fp(40), fp(20)]   # refused: the last good answer stands
    service._picks.clear()
    assert "picks" not in week_view(s, fetch, 1, today=date(2026, 10, 27))["matchups"][0][0]   # never read: worked out from the points


def test_your_answer_only_fills_in_a_lock_sleeper_doesnt_show_yet(fixture_world):
    """Sleeper's lock beats your answer; yours counts on your own team until his next game tips, and never on a rival's."""
    from app.lockin.service import locked_scores

    g = lambda day, fp, st="post": {"date": f"2026-12-{day}", "proj": 10.0, "fp": fp, "state": st, "tip": None, "min": 30.0 if fp else None}
    who = lambda *games: {"player_id": None, "name": "x", "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False, "games": list(games)}
    sides = {1: ["a", "b"], 2: ["c"]}
    view = {"today": "2026-12-16", "dates": ["2026-12-14", "2026-12-20"], "roster_positions": ["PG", "PG"], "reserve_slots": 0,
            "players": {"a": who(g(14, 24.0), g(15, 3.0), g(20, None, "pre")), "b": who(g(15, 8.0), g(18, None, "pre")), "c": who(g(15, 5.0), g(20, None, "pre"))},
            "teams": [{"roster_id": i, "name": "t", "is_user": i == 1, "players": ps, "starters": ps, "reserve": []} for i, ps in sides.items()],
            "matchups": [[{"roster_id": i, "points": 0.0, "starters": ps, "players": ps, "players_points": {p: 1.0 for p in ps}, "picks": {}} for i, ps in sides.items()]]}
    mine = view["matchups"][0][0]
    score = lambda answers: (locked_scores(make_session(fixture_world), view, answers), [m["points"] for m in view["matchups"][0]])[1]
    assert score({}) == [0, 0]
    assert score({"b": "2026-12-15", "c": "2026-12-15"}) == [8.0, 0]
    assert score({"a": "2026-12-14"}) == [0, 0]   # his next game was played: Sleeper would show the lock by now
    mine["picks"] = {"a": "2026-12-14"}
    assert score({"a": "", "b": ""}) == score({"a@2026-12-14": "unlockable"}) == [24.0, 0]
    view["players"]["b"]["games"][1]["state"] = "in"
    assert score({"b": "2026-12-15"}) == [24.0, 0]
