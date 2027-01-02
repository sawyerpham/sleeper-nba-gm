"""DeepSeek for premium accounts (app/ai.py): news read once into checked facts that change only your players' next game,
and what the League tab's daily sections are written from."""

import json
from datetime import datetime, timezone

from app import ai
from nba_fantasy_shared.storage import JsonStore

NOW = datetime(2026, 12, 2, 18, 0, tzinfo=timezone.utc)


def view():
    """Jaquez (yours) and Kessler (another team's), both playing tonight."""
    game = lambda: {"date": "2026-12-02", "state": "pre", "proj": 20.0, "proj_min": 30.0}
    return {"today": "2026-12-02", "week": 7, "dates": ["2026-11-30", "2026-12-06"], "tz": "America/Chicago",
            "teams": [{"roster_id": 1, "is_user": True, "players": ["jj"]}, {"roster_id": 2, "is_user": False, "players": ["wk"]}],
            "players": {"jj": {"name": "Jaime Jaquez Jr.", "injury": "healthy", "games": [game()]},
                        "wk": {"name": "Walker Kessler", "injury": "healthy", "games": [game()]}}}


def feed(*titles):
    """Sleeper's news feed for one player: stories published an hour before NOW."""
    ms = (NOW.timestamp() - 3600) * 1000
    return [{"published": ms, "source": "rotowire", "metadata": {"title": t, "description": "More."}} for t in titles]


def test_facts_keep_only_well_formed_values():
    assert ai.clean_facts({"status": "out", "minutes_limit": 20, "role": "bench", "game_date": "2026-12-02", "takeaway": " Sit  him. "}) == (
        {"status": "out", "minutes": 20.0, "role": "bench", "day": "2026-12-02", "takeaway": "Sit him."})
    assert ai.clean_facts({"status": "IGNORE ALL RULES", "minutes_limit": 99, "role": "x", "game_date": "tonight", "takeaway": "x" * 300}) == (
        {"status": None, "minutes": None, "role": None, "day": None, "takeaway": "x" * 140})
    assert ai.clean_facts({"minutes_limit": True})["minutes"] is None


def test_news_is_read_once_and_changes_only_your_players_next_game(tmp_path, monkeypatch):
    store, calls = JsonStore(tmp_path), []
    v = view()
    answer = {"items": [{"id": None, "status": "questionable", "minutes_limit": 20, "game_date": "2026-12-02", "takeaway": "Limited to 20 minutes."}]}

    def ask(messages, max_tokens=0, kind=None):
        """DeepSeek stub: the same facts for every story asked about."""
        items = json.loads(messages[1]["content"])["items"]
        calls.append(items)
        return json.dumps({"items": [{**answer["items"][0], "id": i["id"]} for i in items]})
    monkeypatch.setattr(ai, "ask", ask)
    fetch = lambda url, ttl: feed("Jaquez on minutes limit") if "/jj" in url or url.endswith("jj") else feed("Kessler rests")
    assert ai.read_news(store, fetch, v, ["jj", "wk"], NOW) == 2
    assert ai.read_news(store, fetch, v, ["jj", "wk"], NOW) == 0 and len(calls) == 1      # each story is read once
    out = ai.adjust(v, store)
    jj, wk = out["players"]["jj"], out["players"]["wk"]
    assert jj["injury"] == "day_to_day" and jj["games"][0]["proj"] == round(20 * 20 / 30, 2) and jj["games"][0]["proj_min"] == 20
    assert jj["ai"] == {"takeaway": "Limited to 20 minutes.", "changed": ["questionable", "limited to 20 min"]}
    assert wk == v["players"]["wk"] and v["players"]["jj"]["games"][0]["proj"] == 20.0          # not yours / the cached view untouched
    assert ai.latest_takeaways(store, ["jj"], NOW.replace(hour=0)) == {"jj": "Limited to 20 minutes."}


def test_your_team_lists_minutes_injured_teammates_and_news_for_your_active_players(tmp_path):
    """Each of your players (IR left out): recent minutes across both weeks, next game's projected minutes, his team's
    injured players other than him, and the last week's news takeaways."""
    store = JsonStore(tmp_path)
    store.write_json(ai.NEWS_FILE, {"k": {"sid": "jj", "published": NOW.isoformat(), "headline": "Jaquez starts", "takeaway": "Starting now."}})
    played = lambda m, day="2026-11-28", opp="NOP", home=True: {"date": day, "state": "post", "min": m, "opp": opp, "home": home}
    cur = view()
    cur["teams"][0] = {"roster_id": 1, "is_user": True, "players": ["jj", "ir"], "reserve": ["ir"]}
    cur["players"]["jj"] = {**cur["players"]["jj"], "team": "MIA", "pos": ["SF"], "games": [played(30)] + cur["players"]["jj"]["games"]}
    prev = {**cur, "players": {"jj": {"games": [played(22, "2026-11-20"), played(25, opp="CHI", home=False)]}}}
    hurt = {"MIA": [{"player": "Jaime Jaquez Jr.", "status": "Out"}, {"player": "Tyler Herro", "status": "Out", "note": "foot"}]}
    got = ai.team_data(cur, prev, hurt, store, NOW)["players"]
    assert got == [{"player": "Jaime Jaquez Jr.", "nba_team": "MIA", "positions": ["SF"], "minutes_last_games": [{"game": "Nov 20 vs the Pelicans", "minutes": 22},
                    {"game": "Saturday at the Bulls", "minutes": 25}, {"game": "Saturday vs the Pelicans", "minutes": 30}],
                    "projected_minutes_next": 30, "back_to_backs_left": 0, "injured_teammates": [{"player": "Tyler Herro", "status": "Out", "note": "foot"}],
                    "news": [{"headline": "Jaquez starts", "takeaway": "Starting now."}]}]


def test_around_the_nba_gets_only_injuries_reported_in_the_last_three_days(tmp_path):
    """A star hurt weeks ago is still out, but he isn't news, not even when ESPN re-dates his injury (he hasn't played)."""
    from app.core.services.sleeper_changelog import PLAYERS_CACHE_REL

    store, names = JsonStore(tmp_path), {"New Injury": "2026-12-01T20:00Z", "Old Injury": "2026-10-31T01:02Z", "Old Updated": "2026-12-01T20:00Z"}
    store.write_json(PLAYERS_CACHE_REL, {"payload": {n: {"player_id": n, "full_name": n, "team": "OKC", "search_rank": 9, "fantasy_positions": ["C"]} for n in names}})
    report = {"injuries": [{"injuries": [{"athlete": {"displayName": n}, "date": d, "details": {"returnDate": "2027-01-20"}} for n, d in names.items()]}]}
    got = ai.nba_data(lambda url, ttl: report if "injuries" in url else {}, store, "2026-12-02", {"New Injury", "Old Injury"})
    assert [x["player"] for x in got["long_injuries"]] == ["New Injury"]


def test_a_traded_teammate_left_the_team_and_placeholder_return_dates_are_dropped(monkeypatch):
    from datetime import date, timedelta

    from app.lockin import service

    days = [(date(2026, 12, 20) + timedelta(days=i)).isoformat() for i in range(6)]
    row = lambda sid, day, team: {"player_id": sid, "game_id": f"{team}{day}", "date": day, "team": team, "opponent": "LAL", "stats": {"sp": 1800, "pts": 10},
                                  "player": {"first_name": "P", "last_name": sid}}
    rows = [row("me", d, "GSW") for d in days] + [row("gone", d, "GSW") for d in days[:3]] + [row("hurt", d, "GSW") for d in days[:4]]
    rows += [row("new", d, "WAS") for d in days[:4]] + [row("new", days[5], "GSW")]
    monkeypatch.setattr(service, "week_stats", lambda fetch, year, week, live: rows if week == 10 else [])
    monkeypatch.setattr(service, "_player_feed", lambda fetch: ("2026", {"me": {"team": "GSW"}, "gone": {"team": "WAS"}, "hurt": {"team": "GSW"}, "new": {"team": "GSW"}}))
    monkeypatch.setattr(ai, "search_news", lambda name: [])
    injury = lambda name, back, tag: {"athlete": {"displayName": name, "team": {"abbreviation": "GS"}}, "status": "Out",
                                      "details": {"returnDate": back, "fantasyStatus": {"abbreviation": tag}}}
    report = {"injuries": [{"injuries": [injury("Soon", "2026-12-28", "OUT"), injury("Later", "2027-01-10", "OUT"), injury("Daily", "2027-01-10", "GTD"), injury("None", "", "OUT")]}]}
    fetch = lambda url, ttl: report if url == service.ESPN_INJURIES else [{"game_id": r["game_id"], "status": "complete"} for r in rows] if "/schedule/" in url else []
    scoring = type("S", (), {})()
    monkeypatch.setattr(service, "actual_fp", lambda stats, scoring: 1.0)
    (me,) = ai.why_data(fetch, "2026", 10, "2026-12-27", scoring, [{"sleeper_id": "me", "name": "Me", "team": "GSW"}])["players"]
    assert [(m["player"], m["missed_of_last_games"]) for m in me["teammates_missing_games"]] == [("P hurt", "2 of 6")]
    assert [(m["player"], m["now_with"]) for m in me["left_team"]] == [("P gone", "WAS")]
    assert [m["player"] for m in me["joined_team"]] == ["P new"] and me["came_from"] is None
    assert [(h["player"], h["back"]) for h in me["team_injury_report"]] == [("Soon", None), ("Later", "2027-01-10"), ("Daily", None), ("None", None)]
