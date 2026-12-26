"""The phone widget's private link: made, replaced and turned off from Settings by the league's owner only; the link reads
that league's calls as plain JSON with no sign-in; the access log never shows it."""

import logging

import pytest
from fastapi.testclient import TestClient

from app import accounts, widget
from app.core.services.app_state import AppState
from app.lockin import api as season
from app.lockin import service
from app.lockin.calls import ir_words, words
from app.main import create_app
from nba_fantasy_shared.providers.fixture_provider import FixturePlatformProvider, FixtureStatsProvider
from nba_fantasy_shared.storage import JsonStore

from .conftest import sign_in

LOCK = {"kind": "lock", "sid": "1", "name": "Ja Morant", "slot": "PG", "game_date": "2026-11-20", "x": 41.2, "wait": 30.0, "win_lock": None, "win_wait": None,
        "alarm": "2026-11-21T23:30:00+00:00", "by": "2026-11-22T00:00:00+00:00"}
PLAN = {"name": "Mine", "user": "fan", "points": 210.5, "expected": 655.42, "win_chance": 0.634,
        "opponent": {"name": "Theirs", "user": "rival", "points": 198.0, "expected": 640.0},
        "today": {"watch": [{**LOCK, "words": words(LOCK)}], "moves": [{"sid": "2", "name": "B", "from": "BN", "to": "SG", "by": None}]},
        "roster": {"illegal": [], "ir_candidates": [ir_words("C", 10, False, "Finger", "Sprain")]}}


@pytest.fixture
def app(tmp_path, fixtures_dir, monkeypatch):
    """A fresh app whose week view and plan are canned (no Sleeper)."""
    monkeypatch.setattr(season, "_fetch", lambda state: None)
    monkeypatch.setattr(season, "cached_plan", lambda who, view, compute: compute())
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"week": 9, "tz": "America/Chicago", "league_name": "Lock-In"})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: PLAN)
    return create_app(AppState(JsonStore(tmp_path), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir)))


def test_the_owner_makes_replaces_and_turns_off_the_link(app):
    """Only the league's owner can make a link; it reads with no sign-in; a new link kills the old one; off kills it."""
    fan, other = TestClient(app), TestClient(app)
    sign_in(fan, "fan@test.local")
    sign_in(other, "other@test.local")
    assert fan.post("/api/leagues", json={"league_id": "lg", "name": "Lock-In"}).status_code == 201
    assert TestClient(app).post("/api/leagues/lg/widget").status_code == 401
    assert other.post("/api/leagues/lg/widget").status_code == 404
    assert fan.get("/api/leagues/lg/widget").json() == {"on": False}
    first = fan.post("/api/leagues/lg/widget").json()["url"]
    assert first.startswith("http") and "/api/widget/" in first and fan.get("/api/leagues/lg/widget").json() == {"on": True}
    path = first[first.index("/api/widget/"):]
    r = TestClient(app).get(path)
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    second = fan.post("/api/leagues/lg/widget").json()["url"]
    assert TestClient(app).get(path).status_code == 404
    assert fan.delete("/api/leagues/lg/widget").json() == {"on": False}
    assert TestClient(app).get(second[second.index("/api/widget/"):]).status_code == 404
    assert TestClient(app).get("/api/widget/made-up").status_code == 404


def test_the_link_reads_the_calls_as_plain_text(app):
    """The JSON: matchup numbers, the call in the Today page's words, the lineup moves and roster alerts."""
    fan = TestClient(app)
    sign_in(fan, "fan@test.local")
    fan.post("/api/leagues", json={"league_id": "lg", "name": "Lock-In"})
    url = fan.post("/api/leagues/lg/widget").json()["url"]
    d = TestClient(app).get(url[url.index("/api/widget/"):]).json()
    assert (d["league"], d["week"], d["tz"], d["win_chance"]) == ("Lock-In", 9, "America/Chicago", 63.4)
    assert d["me"] == {"team": "Mine", "manager": "fan", "points": 210.5, "expected": 655.4}
    assert d["opponent"]["team"] == "Theirs"
    assert d["calls"] == [{"kind": "lock", "text": "Lock Ja Morant at PG for 41.2 FP", "line": None,
                           "detail": ["+11.2 FP over the ~30 FP still to come"], "at": LOCK["alarm"], "by": LOCK["by"],
                           "id": "w9-lock-1-20261120", "wp_gain": None, "fp_gain": 11.2, "show": "fp", "status": None, "can_answer": False}]
    assert d["answer_url"] is None
    assert d["moves"] == [{"name": "B", "from": "BN", "to": "SG", "by": None}] and d["alerts"] == ["C out for ~10 days with finger sprain, move to IR"]


def test_a_link_dies_with_the_account_or_the_league(app):
    """Deleting the account, or the league leaving it, ends the link."""
    accounts = app.state.app_state.accounts
    fan = TestClient(app)
    uid = sign_in(fan, "fan@test.local")["id"]
    fan.post("/api/leagues", json={"league_id": "lg", "name": "Lock-In"})
    secret = accounts.widget_link(uid, "lg")
    assert accounts.widget_for(secret) == (uid, "lg")
    accounts.disown("lg")
    assert accounts.widget_for(secret) is None
    accounts.own("lg", uid)
    accounts.delete_user(uid)
    assert accounts.widget_for(secret) is None


def test_the_access_log_hides_the_secret():
    """uvicorn's access line shows /api/widget/... instead of the secret."""
    for path, shown in (("/api/widget/s3cr3t-x_y", "/api/widget/..."), ("/api/widget/answer/s3cr3t", "/api/widget/answer/...")):
        record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', ("ip", "GET", path, "1.1", 200), None)
        widget.HideLinks().filter(record)
        assert record.getMessage() == f'ip - "GET {shown} HTTP/1.1" 200'


# --- gains and ids ---

VIEW = {"week": 9, "today": "2026-11-21"}


def fields(w=LOCK, **plan):
    """gain_fields for one line."""
    return widget.gain_fields(w, VIEW, {"win_chance": 0.5, "today": {"date": "2026-11-21"}, **plan})


def test_which_gain_shows_and_its_sign():
    """FP only above 98% (unrounded), the other one when the chosen is unknown, null when both are, and real signs."""
    both = {**LOCK, "win_lock": 0.634, "win_wait": 0.6}
    assert [fields(both, win_exact=x)["show"] for x in (0.979, 0.98, 0.9804, 0.981)] == ["wp", "wp", "fp", "fp"]
    assert (fields(both)["wp_gain"], fields(both)["fp_gain"]) == (3.4, 11.2)
    assert fields(LOCK)["show"] == "fp" and fields({**both, "wait": None}, win_exact=0.99)["show"] == "wp"
    worse = fields({**both, "win_lock": 0.58, "x": 20.0})
    assert (worse["wp_gain"], worse["fp_gain"]) == (-2.0, -10.0)
    swap = {"kind": "swap", "sid": "1", "backup_sid": "2", "decision": "SWAP", "gain": 4.25, "win_keep": 0.5, "win_swap": 0.53}
    assert widget.gains(swap) == (3.0, 4.2) and widget.gains({**swap, "decision": "KEEP"}) == (-3.0, -4.2)
    assert widget.gains({**swap, "decision": "PENDING"}) == widget.gains({"kind": "gtd"}) == (None, None)
    assert not fields(swap)["can_answer"] and fields(swap)["id"] == "w9-swap-1-2-20261121"


def test_an_id_outlives_the_calls_numbers():
    """The id comes from the week, kind, player and game, not the words, gain or times."""
    later = {**LOCK, "x": 50.0, "win_lock": 0.7, "win_wait": 0.4, "alarm": "now", "slot": "SG"}
    assert fields(later)["id"] == fields()["id"] == "w9-lock-1-20261120"


def test_a_link_once_made_with_lock_buttons_still_reads_and_turns_off(app):
    """The lock buttons are gone: a phone still holding such a link reads the calls, nothing can be saved, and Settings'
    one link covers it."""
    fan, phone = TestClient(app), TestClient(app)
    uid = sign_in(fan, "fan@test.local")["id"]
    fan.post("/api/leagues", json={"league_id": "lg", "name": "Lock-In"})
    acc = app.state.app_state.accounts
    for kind in ("widget_rw", "widget_answer"):
        acc._q("INSERT INTO tokens (hash, kind, user_id, league_id, expires) VALUES (?, ?, ?, ?, ?)", accounts._hash(kind), kind, uid, "lg", float("inf"))
    d = phone.get("/api/widget/widget_rw").json()
    assert d["answer_url"] is None and not d["calls"][0]["can_answer"]
    assert phone.get("/api/widget/widget_answer").status_code == 404
    assert phone.post("/api/widget/answer/widget_answer", json={"id": "x", "answer": "locked"}).status_code in (404, 405)
    assert fan.get("/api/leagues/lg/widget").json() == {"on": True}
    fan.delete("/api/leagues/lg/widget")
    assert phone.get("/api/widget/widget_rw").status_code == 404 and fan.get("/api/leagues/lg/widget").json() == {"on": False}
