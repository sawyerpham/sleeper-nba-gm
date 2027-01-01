import json
from datetime import datetime, timezone

from app import ai, ai_forecast
from app.lockin.outlook import Played
from nba_fantasy_shared.storage import JsonStore

CLAIMS = [{"sleeper_id": "a", "name": "Al", "forecast": 6.0}, {"sleeper_id": "b", "name": "Bo", "forecast": 5.0}]
DATA = {"players": [{"id": sid, "games": [], "news": [{"date": "2027-01-02", "headline": f"{sid} starts", "story": "He starts."}],
                     "web_search": [{"date": "2027-01-01", "headline": "Lineup", "summary": "Moves in."}]} for sid in "ab"]}


def answer(monkeypatch, *items):
    sent = []

    def ask(messages, kind=None, **_):
        sent.append(json.loads(messages[1]["content"]))
        return json.dumps({"items": list(items)})
    monkeypatch.setattr(ai, "ask", ask)
    return sent


def games(sid, fp, days=("2027-01-05", "2027-01-08")):
    return {sid: [Played(d, d, "BOS", 20, fp) for d in days]}


def test_a_change_needs_a_real_news_item_and_stays_in_bounds():
    clean = lambda change, news, forecast=10.0: ai_forecast.clean_change({"change": change, "news": news}, forecast, 2)
    assert clean(1.5, 2) == (1.5, 2)
    assert clean(9, 1) == (3.0, 1) and clean(-9, 1, 5.0) == (-2.0, 1)
    assert clean(1.5, None) == clean(1.5, 3) == clean("2", 1) == clean(True, 1) == clean(0, 1) == clean(float("nan"), 1) == (0.0, None)


def test_forecasts_are_saved_first_then_graded_once_on_later_games(tmp_path, monkeypatch):
    store = JsonStore(tmp_path)
    sent = answer(monkeypatch, {"id": "a", "change": 2, "news": 1, "reason": "Now  starts."}, {"id": "b", "change": 2, "news": 9, "reason": "Hunch."})
    assert ai_forecast.predict(store, "L", "2027-01-03", CLAIMS, DATA) == 2
    assert [n["n"] for n in sent[0]["players"][0]["news"]] == [1, 2] and sent[0]["past"] == []
    a, b = ai_forecast.read(store)
    assert (a["change"], a["source"], a["reason"], a["got"]) == (2.0, "a starts", "Now starts.", None) and b["change"] == 0
    logs = games("a", 9.0, ("2027-01-03", "2027-01-05", "2027-01-17", "2027-01-18"))
    logs["a"][0] = logs["a"][0]._replace(fp=50.0)
    logs["a"][3] = logs["a"][3]._replace(fp=50.0)
    assert ai_forecast.grade(store, "L", "2027-01-18", logs) == 0
    assert ai_forecast.grade(store, "L", "2027-01-19", logs) == 2
    assert ai_forecast.grade(store, "L", "2027-01-20", logs) == 0
    a, b = ai_forecast.read(store)
    assert (a["games"], a["got"], b["games"], b["got"]) == (2, 9.0, 0, None)
    got = ai_forecast.report(store)
    assert (got["made"], got["graded"], got["changed"], got["miss_plain"], got["miss_ai"], got["verdict"]) == (2, 1, 1, 3.0, 1.0, "waiting")
    ai_forecast.predict(store, "L", "2027-01-20", CLAIMS, DATA)
    assert sent[-1]["past"] == [{"reason": "Now starts.", "your_change": 2.0, "really_changed": 3.0}]


def test_a_verdict_waits_for_enough_graded_changes(tmp_path):
    store = JsonStore(tmp_path)
    row = lambda i, got: {"league": "L", "day": "2027-01-03", "sid": str(i), "name": "x", "forecast": 6.0, "change": 1.0, "reason": "", "source": "", "got": got, "games": 5}
    for count, got, verdict in ((99, 8.0, "waiting"), (100, 8.0, "better"), (100, 5.0, "worse")):
        store.write_json(ai_forecast.FILE, [row(i, got) for i in range(count)])
        assert ai_forecast.report(store)["verdict"] == verdict
    store.write_json(ai_forecast.FILE, [row(i, 8.0 if i % 2 else 5.0) for i in range(100)])
    assert ai_forecast.report(store)["verdict"] == "even"


def test_a_batch_is_made_once_a_week_the_day_before_a_run():
    rows = [{"league": "L", "day": "2027-01-03"}]
    due = ai_forecast.is_due
    assert due([], "L", "2027-01-03", 20) and not due([], "L", "2027-01-03", 30)
    assert not due(rows, "L", "2027-01-04", 5) and due(rows, "L", "2027-01-10", 20) and due(rows, "other", "2027-01-04", 5)


def test_a_failed_request_saves_nothing(tmp_path, monkeypatch):
    def fail(*_, **__):
        raise RuntimeError("down")
    monkeypatch.setattr(ai, "ask", fail)
    assert ai_forecast.predict(JsonStore(tmp_path), "L", "2027-01-03", CLAIMS, DATA) == 0
    assert ai_forecast.report(JsonStore(tmp_path))["made"] == 0


def test_news_search_keeps_recent_stories_once_and_prefers_summaries(monkeypatch):
    item = lambda title, day, text: f"<item><title>{title}</title><pubDate>{day} 12:00:00 GMT</pubDate><description>{text}</description></item>"
    bing = item("Al to start", "Fri, 01 Jan 2027", "He starts Saturday.") + item("Old story", "Fri, 28 Aug 2026", "Summer.")
    google = item("Al to start - ESPN", "Fri, 01 Jan 2027", "&lt;a href=x&gt;Al&lt;/a&gt;") + item("Al dunks - NBA.com", "Sat, 02 Jan 2027", "&lt;a href=x&gt;Al&lt;/a&gt;")

    class Answer:
        def __init__(self, items):
            self.content = f"<rss><channel>{items}</channel></rss>".encode()

        def raise_for_status(self):
            pass
    monkeypatch.setattr(ai.requests, "get", lambda url, **_: Answer(bing if url == ai.SUMMARY_URL else google))
    now = datetime(2027, 1, 3, tzinfo=timezone.utc)
    assert ai.search_news("Al", now=now) == [{"date": "2027-01-02", "headline": "Al dunks - NBA.com", "summary": ""},
                                             {"date": "2027-01-01", "headline": "Al to start", "summary": "He starts Saturday."}]
    assert [n["headline"] for n in ai.search_news("Al", limit=1, now=now)] == ["Al to start"]
