"""Past-season game logs (history.db) and finding a past game's ESPN event."""

from datetime import date

from app.history import (
    career,
    career_id,
    college_averages,
    connect,
    depth_chart,
    draft_class,
    drafted_position,
    last_college,
    origin,
    player_log,
    player_origin,
    player_seasons,
    school_name,
    school_short,
    store,
)
from app.lockin.service import find_event
from nba_fantasy_shared.models.players import GameLine
from nba_fantasy_shared.models.scoring import ScoringSettings
from nba_fantasy_shared.scoring.formula import score_game


def _line(season: str, game_id: str, day: date, pts: int) -> GameLine:
    """A game line for player 7 (a 1996-97 row as stats.nba.com's leaguegamelog gives it, parsed)."""
    return GameLine(player_id=7, season=season, game_id=game_id, game_date=day, team_abbr="SEA", opponent_abbr="NJN", home=False,
                    win=True, minutes=33.0, pts=pts, reb=5, ast=4, stl=1, blk=0, tov=2, fgm=8, fga=15, ftm=3, fta=4, fg3m=1,
                    fg3a=3, oreb=1, dreb=4, pf=2, plus_minus=-7)


def test_a_players_past_seasons_and_log_in_league_scoring(tmp_path):
    """Seasons newest first; a season's games oldest first, scored by the league's settings; no file means no history."""
    path = tmp_path / "history.db"
    assert player_seasons(path, 7) == [] and player_log(path, 7, "1996-97", ScoringSettings()) == []
    db = connect(path)
    late, early = _line("1996-97", "2", date(1996, 11, 3), 30), _line("1996-97", "1", date(1996, 11, 1), 12)
    store(db, [late, early, _line("2003-04", "3", date(2004, 1, 15), 20)])
    store(db, [early])  # a re-pull replaces, never duplicates
    db.close()
    assert player_seasons(path, 7) == ["2003-04", "1996-97"]
    assert career_id(path, [7, 8], 1974) == 7        # 8 has no games
    assert career_id(path, [7], 1999) is None        # his son, with the same name
    log = player_log(path, 7, "1996-97", ScoringSettings())
    assert [r["date"] for r in log] == ["1996-11-01", "1996-11-03"]
    assert log[1]["fp"] == round(score_game(late, ScoringSettings()).fpts, 2)
    assert (log[0]["team"], log[0]["opp"], log[0]["home"], log[0]["to"], log[0]["pm"]) == ("SEA", "NJN", False, 2, -7)


def test_past_weeks_run_monday_to_sunday_from_opening_night_through_the_playoffs(tmp_path):
    """Opening night Fri 1996-11-01 (another player's game) is week 1 with that Sunday; Monday starts week 2; a playoff
    game (id 004...) keeps counting weeks and is tagged PO."""
    path = tmp_path / "history.db"
    db = connect(path)
    store(db, [_line("1996-97", "0029600001", date(1996, 11, 1), 10).model_copy(update={"player_id": 8}),
               _line("1996-97", "0029600020", date(1996, 11, 3), 10), _line("1996-97", "0029600030", date(1996, 11, 4), 10),
               _line("1996-97", "0049600001", date(1997, 4, 24), 10)])
    db.close()
    log = player_log(path, 7, "1996-97", ScoringSettings())
    assert [(r["week"], r["stage"]) for r in log] == [(1, None), (2, None), (26, "PO")]


def test_find_event_maps_old_team_codes_to_espns():
    """stats.nba.com says NJN; ESPN's scoreboard says NJ (seen for 1996-11-01). Unknown teams find nothing."""
    board = {"events": [{"id": "961101", "date": "1996-11-02T00:30Z", "status": {"type": {"state": "post"}},
                         "competitions": [{"competitors": [{"homeAway": "home", "team": {"abbreviation": "NJ"}},
                                                           {"homeAway": "away", "team": {"abbreviation": "CLE"}}]}]}]}
    fetch = lambda url, ttl: board  # noqa: E731
    assert find_event(fetch, "1996-11-01", "NJN") == "961101"
    assert find_event(fetch, "1996-11-01", "SEA", "CLE") == "961101"
    assert find_event(fetch, "1996-11-01", "SEA") is None


def test_career_seasons_list_both_teams_of_a_trade_and_average_the_regular_season(tmp_path):
    """One season, SEA then MIA: both teams in order, averages over the two regular-season games, not the playoff one."""
    path = tmp_path / "history.db"
    db = connect(path)
    store(db, [_line("1996-97", "0029600001", date(1996, 11, 1), 10),
               _line("1996-97", "0029600900", date(1997, 3, 1), 20).model_copy(update={"team_abbr": "MIA"}),
               _line("1996-97", "0049600001", date(1997, 4, 24), 60).model_copy(update={"team_abbr": "MIA"})])
    db.close()
    (row,) = career(path, 7, ScoringSettings())
    assert (row["season"], row["teams"], row["gp"], row["averages"]["pts"]) == ("1996-97", ["SEA", "MIA"], 2, 15.0)


def test_a_past_depth_chart_lines_up_the_most_starts_and_always_shows_him(tmp_path):
    """Five starters smallest to biggest, the backup guard behind a guard and the backup center behind the center; the
    player whose card it is shows even when fifteen others played more. No names pulled yet: no chart."""
    path = tmp_path / "history.db"
    db = connect(path)
    who = [(1, "C", 84, 80), (2, "G", 73, 80), (3, "F", 80, 80), (4, "G", 77, 80), (5, "F-C", 82, 80), (6, "G", 74, 0), (7, "C", 83, 0)]
    who += [(i, "F", 80, 0) for i in range(8, 20)]
    store(db, [_line("2010-11", f"00210{i:05d}", date(2010, 11, 1), 10).model_copy(
        update={"player_id": i, "minutes": 40.0 - i, "ast": 8 if pos == "G" else 1, "reb": 25 if pos == "C" else 4}) for i, pos, _, _ in who])
    assert depth_chart(path, "2010-11", "SEA", 19) == {}
    db.executemany("INSERT INTO players VALUES (?, ?, ?, ?)", [(i, f"P {i}", pos, h) for i, pos, h, _ in who])
    db.executemany("INSERT INTO starts VALUES ('2010-11', ?, ?)", [(i, n) for i, _, _, n in who])
    db.commit()
    db.close()
    chart = {pos: [p["player_id"] for p in at] for pos, at in depth_chart(path, "2010-11", "SEA", 19).items()}
    assert [at[0] for at in chart.values()] == [2, 4, 3, 5, 1]
    assert 6 in chart["PG"] + chart["SG"] and 7 in chart["C"]
    assert sum(map(len, chart.values())) == 15 and 19 in sum(chart.values(), [])


def test_a_draft_class_names_the_first_team_only_when_another_one_picked_him(tmp_path):
    """Conferences: the nearest known season's, "other" outside Division I, None without a college. Pick 1 debuted for the team that moved and was renamed (same team id): nothing. Pick 2 was traded before his debut.
    Pick 3 has no game yet: his team now. The newest class is the default; a draft before the stored games says nothing."""
    path = tmp_path / "history.db"
    assert draft_class(path)["picks"] == []
    db = connect(path)
    assert draft_class(path) == {"years": [], "year": None, "through": None, "picks": []}
    db.executemany("INSERT INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", [
        (1997, 2, 1, 8, "B", "SEA", 60, "Seattle SuperSonics", "Duke"), (1997, 1, 1, 7, "A", "OKC", 60, "Oklahoma City Thunder", "Kansas"),
        (1997, 31, 2, 9, "C", "MIA", 48, "Miami Heat", "Real Madrid (Spain)"), (1990, 1, 1, 8, "B", "SEA", 60, "Seattle SuperSonics", "Duke")])
    db.executemany("INSERT INTO conferences VALUES (?, ?, ?)", [(2002, "150", "ACC"), (2003, "150", "SEC")])
    store(db, [_line("1997-98", "1", date(1997, 11, 1), 10),
               _line("1997-98", "1", date(1997, 11, 1), 10).model_copy(update={"player_id": 8, "team_abbr": "MIA"}),
               _line("1998-99", "2", date(1999, 2, 5), 10).model_copy(update={"player_id": 8})])
    db.close()
    newest = draft_class(path, teams_now={8: "SEA", 9: "SEA"})
    assert (newest["years"], newest["year"]) == ([1997, 1990], 1997)
    assert [(p["pick"], p["round"], p["first_team"]) for p in newest["picks"]] == [(1, 1, None), (2, 1, "MIA"), (31, 2, "SEA")]
    assert [p["first_team"] for p in draft_class(path, 1990)["picks"]] == [None]
    assert [p["conference"] for p in newest["picks"]] == ["other", "ACC", None]


def test_college_averages_come_from_the_season_rows_not_espns_doubled_career_line():
    """Two seasons shaped like ESPN's answer (Carmelo Anthony's one season came back as 70 games in its own totals)."""
    per_game = {"name": "averages", "names": ["gamesPlayed", "avgMinutes"], "totals": ["80", "30.0"],
                "statistics": [{"stats": ["10", "20.0"]}, {"stats": ["30", "40.0"]}]}
    names = ["threePointFieldGoalsMade-threePointFieldGoalsAttempted", "totalRebounds", "assists", "blocks", "steals", "turnovers", "points"]
    sums = {"name": "totals", "names": names, "totals": [],
            "statistics": [{"stats": ["5-20", "40", "10", "0", "4", "8", "100"]}, {"stats": ["35-100", "200", "70", "20", "36", "72", "1,100"]}]}
    assert college_averages({"categories": [per_game, sums]}) == [40, 35.0, 30.0, 6.0, 2.0, 1.0, 0.5, 1.0, 3.0, 2.0]
    assert college_averages({}) is None


def test_a_drafted_players_position():
    """ESPN's lineup spot wins; without one a passing big guard is a PG (Magic Johnson), and without a career the listing stays."""
    magic = {"gp": 906, "min": 36.7, "ast": 11.2, "reb": 7.2}
    assert drafted_position("F-G", "SF", 81, magic) == "SF"
    assert drafted_position("F-G", None, 81, magic) == "PG"
    assert drafted_position("C", "F", 85, {"gp": 1045, "min": 45.8, "ast": 4.4, "reb": 22.9}) == "C"
    assert (drafted_position("G", None, 75, None), drafted_position(None, "F", None, None)) == ("G", "F")


def test_where_a_player_came_from_by_its_official_name():
    """A college with its logo, a club with its country's flag, and a name nobody mapped as it is."""
    assert origin("California-Los Angeles") == ("University of California, Los Angeles", "ncaa/500/26")
    assert origin("Real Madrid Baloncesto (Spain)") == ("Real Madrid Baloncesto", "countries/500/esp")
    assert origin("Ignite (G League)") == ("G League Ignite", "nba-development/500/gli")
    assert origin("Tampa") == ("University of Tampa", "ncaa.com/tampa")
    assert origin("Overtime Elite") == ("Overtime Elite", None)
    assert origin("Princeton High School") == ("Princeton High School", None) and origin("Princeton")[0] == "Princeton University"
    assert origin("") == (None, None)
    assert [school_short(s) for s in ("California-Los Angeles", "Albany State (GA)", "Indian Hills Community College", "Real Madrid Baloncesto (Spain)", "Princeton High School", "", None)] == [
        "UCLA", "Albany State", "Indian Hills CC", "Real Madrid Baloncesto", "Princeton High School", None, None]


def test_the_name_a_college_is_shown_by():
    assert [school_name(s) for s in ("Kentucky", "California-Los Angeles", "Gardner-Webb", "Miami (FL)", "Indian Hills Community College", "Real Madrid Baloncesto (Spain)", "Ignite (G League)", "", None)] == [
        "Kentucky", "UCLA", "Gardner-Webb", "Miami (FL)", "Indian Hills CC", "Real Madrid Baloncesto", "G League Ignite", None, None]


def test_a_players_college_and_stats_whether_or_not_he_was_drafted(tmp_path):
    path = tmp_path / "history.db"
    assert player_origin(path, 1) is None
    assert player_origin(path, 1, "Duke")["logo"] == "ncaa/500/150"
    db = connect(path)
    line = (30, 20.0, 10.0, 5.0, 2.0, 1.0, 0.5, 1.0, 3.0, 2.0)
    db.execute("INSERT INTO drafts VALUES (2020, 4, 1, 7, 'A', 'SEA', 60, 'Seattle', 'Duke')")
    db.execute("INSERT INTO drafts VALUES (2020, 5, 1, 8, 'B', 'SEA', 60, 'Seattle', 'Real Madrid (Spain)')")
    db.execute(f"INSERT INTO college VALUES (2020, 4, 'SG', {', '.join('?' * 10)})", line)
    db.execute(f"INSERT INTO college_careers VALUES (9, 2021, '150', {', '.join('?' * 10)})", line)
    db.execute("INSERT INTO conferences VALUES (2020, '150', 'ACC')")
    db.commit()
    db.close()
    drafted, abroad, undrafted = (player_origin(path, pid) for pid in (7, 8, 9))
    assert drafted == undrafted
    assert (drafted["name"], drafted["conference"], drafted["college"]["gp"], drafted["college"]["pts"]) == ("Duke", "ACC", 30, 10.0)
    assert (abroad["name"], abroad["conference"], abroad["college"]) == ("Real Madrid", None, None)


def test_a_transfers_last_college():
    seasons = [{"teamId": "2", "season": {"year": 2024}}, {"teamId": "1", "season": {"year": 2022}}]
    assert last_college({"categories": [{"name": "averages", "statistics": seasons}]}) == (2024, "2")
    assert last_college({}) == (None, None)
