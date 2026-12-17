"""The phone widget's private link: made, replaced and turned off from Settings by the league's owner only; the link reads
that league's calls as plain JSON with no sign-in; the access log never shows it."""

import logging

import pytest
from fastapi.testclient import TestClient

from app import widget
from app.core.services.app_state import AppState
from app.lockin import api as season
from app.lockin import service
from app.lockin.calls import ir_words, words
from app.main import create_app
from nba_fantasy_shared.providers.fixture_provider import FixturePlatformProvider, FixtureStatsProvider
from nba_fantasy_shared.storage import JsonStore

from .conftest import sign_in

LOCK = {"kind": "lock", "sid": "1", "name": "Ja Morant", "slot": "PG", "x": 41.2, "wait": 30.0, "win_lock": None, "win_wait": None,
        "alarm": "2026-11-21T23:30:00+00:00", "by": "2026-11-22T00:00:00+00:00"}
PLAN = {"name": "Mine", "user": "fan", "points": 210.5, "expected": 655.42, "win_chance": 0.634,
        "opponent": {"name": "Theirs", "user": "rival", "points": 198.0, "expected": 640.0},
        "today": {"watch": [{**LOCK, "words": words(LOCK)}], "moves": [{"sid": "2", "name": "B", "from": "BN", "to": "SG", "by": None}]},
        "roster": {"illegal": [], "ir_candidates": [ir_words("C", 10, False, "Finger", "Sprain")]}}


@pytest.fixture
def app(tmp_path, fixtures_dir, monkeypatch):
    """A fresh app whose week view and plan are canned (no Sleeper)."""
    monkeypatch.setattr(season, "_fetch", lambda state: None)
    monkeypatch.setattr(season, "cached_plan", lambda who, view, manual, compute: compute())
    monkeypatch.setattr(service, "week_view", lambda *a, **k: {"week": 9, "tz": "America/Chicago", "league_name": "Lock-In"})
    monkeypatch.setattr(service, "team_plan", lambda *a, **k: PLAN)
    monkeypatch.setattr(service, "read_locks", lambda *a: {})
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
                           "detail": ["+11.2 FP over the ~30 FP still to come"], "at": LOCK["alarm"], "by": LOCK["by"]}]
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
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', ("ip", "GET", "/api/widget/s3cr3t-x_y", "1.1", 200), None)
    widget.HideLinks().filter(record)
    assert record.getMessage() == 'ip - "GET /api/widget/... HTTP/1.1" 200'
