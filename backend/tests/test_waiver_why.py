import json

from app import ai
from app.lockin.service import free_to_watch
from nba_fantasy_shared.storage.json_store import JsonStore


def test_free_to_watch_lists_a_player_once_with_both_reasons():
    top = [{"sleeper_id": "a", "slot": "PG", "fp": 20.0}, {"sleeper_id": "b", "slot": "C", "fp": 15.0}]
    got = free_to_watch(top, [("b", {"fp": 14}), ("c", {"fp": 9})], {"a": {"fp": 18}}, lambda sid, f: {"sleeper_id": sid, **f})
    assert [(p["sleeper_id"], p["best"], p["rising"]) for p in got] == [("a", "PG", False), ("b", "C", True), ("c", None, True)]


def test_reasons_stay_under_50_words_and_are_asked_once_a_day(tmp_path, monkeypatch):
    assert ai.clean_why("Short and  sweet.") == "Short and sweet."
    long = "He starts now. " + "word " * 80
    assert ai.clean_why(long) == "He starts now."
    assert len(ai.clean_why("word " * 80).split()) <= ai.WHY_WORDS
    store = JsonStore(tmp_path)
    monkeypatch.setattr(ai, "ask", lambda *_a, **_k: json.dumps({"items": [{"id": "a", "why": "Teammate hurt."}]}))
    players = [{"sleeper_id": "a"}, {"sleeper_id": "b"}]
    assert ai.why_due(store, "2026-12-08", players) == players
    ai.write_why(store, "2026-12-08", {"players": [{"id": "a"}, {"id": "b"}]})
    assert ai.why_due(store, "2026-12-08", players) == []   # b was skipped: not asked again today
    assert ai.why_due(store, "2026-12-09", players) == players
    now = ai.datetime(2026, 12, 9, tzinfo=ai.timezone.utc)
    assert ai.why_notes(store, now) == {"a": "Teammate hurt."}


def test_waiting_on_a_data_source_counts_for_the_request_even_in_a_worker_thread():
    from app.lockin.service import TIMING, ContextPool, waiting_on_source

    spent = {"calls": 0, "ms": 0.0}
    token = TIMING.set(spent)
    try:
        with ContextPool(2) as pool:
            def wait(_):
                with waiting_on_source():
                    pass
            list(pool.map(wait, range(3)))
    finally:
        TIMING.reset(token)
    assert spent["calls"] == 3
    with waiting_on_source():   # outside any request: harmless
        pass
