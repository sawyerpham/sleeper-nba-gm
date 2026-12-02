"""DeepSeek for premium accounts (app/ai.py): news read once into checked facts that change only your players' next game,
and the weekly recap written once, on time."""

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

    def ask(messages, max_tokens=0):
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


def test_the_recap_is_due_the_morning_the_next_week_starts_and_is_written_once(tmp_path, monkeypatch):
    v = view()
    assert ai.recap_due(v, datetime(2026, 11, 30, 14, 0, tzinfo=timezone.utc)) is None      # 8 am Chicago on the first day
    assert ai.recap_due(v, datetime(2026, 11, 30, 15, 0, tzinfo=timezone.utc)) == 6         # 9 am
    assert ai.recap_due({**v, "week": 1}, NOW) is None
    store = JsonStore(tmp_path)
    monkeypatch.setattr(ai, "ask", lambda messages, max_tokens=0: "Goat won big.")
    prev = {**v, "week": 6, "dates": ["2026-11-23", "2026-11-29"], "matchups": [], "roster_positions": ["PG"],
            "teams": [{"roster_id": 1, "name": "Goat", "wins": 5, "losses": 1, "players": []}]}
    assert ai.write_recap(store, "lg", prev, []) == "Goat won big."
    assert ai.recap(store, "lg", 6) == "Goat won big." and ai.recap(store, "lg", 5) is None
