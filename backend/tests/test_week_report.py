from app.lockin.service import best_by_position, weekly_report


def test_report_ranks_efficiency_by_position_and_finds_the_awards():
    def team(rid):
        return {"roster_id": rid, "name": f"T{rid}"}

    def player(pos, best):
        return {"name": pos, "pos": [pos], "games": [{"fp": best}, {"fp": None}]}

    # Two centers, one C slot: the second center's 40 can't count toward the maximum.
    players = {"c1": player("C", 50), "c2": player("C", 40), "g": player("PG", 10)}
    sides = [{"roster_id": r, "points": p, "players": list(players)} for r, p in ((1, 60), (2, 45), (3, 30), (4, 20))]
    rep = weekly_report({"week": 7, "dates": ["2026-12-06"], "today": "2026-12-07", "roster_positions": ["PG", "C", "BN"],
                         "teams": [team(r) for r in range(1, 5)], "matchups": [sides[:2], sides[2:]], "players": players})
    assert [(t["roster_id"], t["perfect"], t["share"]) for t in rep["teams"]][0] == (1, 60, 1.0)
    assert [t["roster_id"] for t in rep["teams"]] == [1, 2, 3, 4]
    assert (rep["best"]["roster_id"], rep["worst"]["roster_id"]) == (1, 4)
    assert (rep["high_loss"]["roster_id"], rep["low_win"]["roster_id"]) == (2, 3)


def test_best_by_position_shows_each_player_once():
    ranked = [("a", ["PG", "SG"]), ("b", ["SG"]), ("c", ["C"])]
    assert best_by_position(ranked) == [("PG", "a"), ("SG", "b"), ("C", "c")]
