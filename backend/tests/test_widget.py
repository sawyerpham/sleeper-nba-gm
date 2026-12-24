"""The phone widget's private link: made, replaced and turned off from Settings by the league's owner only; the link reads
that league's calls as plain JSON with no sign-in; the access log never shows it."""

import logging
from datetime import datetime, timedelta, timezone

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


# --- gains, ids and answers ---

VIEW = {"week": 9, "today": "2026-11-21"}


def fields(w=LOCK, manual=None, **plan):
    """answer_fields for one line."""
    return widget.answer_fields(w, VIEW, {"win_chance": 0.5, "today": {"date": "2026-11-21"}, **plan}, manual or {}, True)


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
    """The id comes from the week, kind, player and game, not the words, gain or times; the saved answer is its status."""
    later = {**LOCK, "x": 50.0, "win_lock": 0.7, "win_wait": 0.4, "alarm": "now", "slot": "SG"}
    assert fields(later)["id"] == fields()["id"] == "w9-lock-1-20261120"
    day = LOCK["game_date"]
    assert [fields(manual=m)["status"] for m in ({}, {"1": day}, {"1": ""}, {"1": "", f"1@{day}": "unlockable"})] == [None, "locked", "unlocked", "unlockable"]


@pytest.fixture
def live(tmp_path, fixtures_dir, monkeypatch):
    """A signed-in league with a canned week (two starters, a finished game each and one to come) and the real plan and
    lock answers; returns (site client, view, call id, post, get, read-only path)."""
    now = datetime.now(timezone.utc)
    days = [(now + timedelta(days=d)).date().isoformat() for d in (-3, -1, 2)]
    def games() -> list[dict]:
        """Two finished games, the latest a big one, and a small one to come."""
        g = lambda i, fp, state, h: {"date": days[i], "proj": 10.0, "fp": fp, "state": state, "tip": (now + timedelta(hours=h)).isoformat(), "min": 30.0 if fp else None}
        return [g(0, 12.0, "post", -72), g(1, 40.0, "post", -24), g(2, None, "pre", 48)]
    player = lambda n: {"player_id": None, "name": n, "team": "DEN", "pos": ["PG"], "injury": "healthy", "injury_note": "", "retired": False, "games": games()}
    side = lambda r, sid: {"roster_id": r, "points": 0.0, "starters": [sid], "players": [sid], "players_points": {}}
    team = lambda r, sid: {"roster_id": r, "name": f"t{r}", "is_user": r == 1, "players": [sid], "starters": [sid], "reserve": []}
    view = {"week": 9, "weeks": [8, 9, 10], "tz": "America/Chicago", "league_name": "Lock-In", "today": now.date().isoformat(), "day": days[2],
            "now": now.isoformat(), "dates": days, "roster_positions": ["PG", "BN"], "reserve_slots": 0, "matchups": [[side(1, "11"), side(2, "22")]],
            "players": {"11": player("Mine"), "22": player("Theirs")}, "teams": [team(1, "11"), team(2, "22")]}
    monkeypatch.setattr(season, "_fetch", lambda state: None)
    monkeypatch.setattr(service, "week_view", lambda s, f, week=None, **k: {**view, "week": week or 9})
    season._plans.clear()
    app = create_app(AppState(JsonStore(tmp_path), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir)))
    site, phone = TestClient(app), TestClient(app)
    sign_in(site, "fan@test.local")
    site.post("/api/leagues", json={"league_id": "lg", "name": "Lock-In"})
    path = lambda url: url[url.index("/api/widget/"):]
    old = path(site.post("/api/leagues/lg/widget").json()["url"])
    get = lambda: phone.get(link).json()
    link = path(site.post("/api/leagues/lg/widget/answers").json()["url"])
    to = path(get()["answer_url"])
    post = lambda answer, call=None, to=to: phone.post(to, json={"id": call or f"w9-lock-11-{days[1].replace('-', '')}", "answer": answer}, headers={"Origin": "null"})
    return site, view, days, post, get, phone, old, link, to


def saved(site) -> dict:
    """The league's lock answers as the site keeps them."""
    return service.read_locks(site.app.state.app_state.store, "lg", 9)


def test_each_answer_saves_what_the_sites_button_does_and_clear_undoes_it(live):
    """The three answers leave the same state as the site's buttons; the feed follows at once; clear puts back what was
    there (an app's prediction too), also after the call left the feed; the same tap twice changes nothing."""
    site, view, days, post, get, *_ = live
    call = get()["calls"][0]
    assert call["kind"] == "lock" and call["can_answer"] and call["status"] is None and call["wp_gain"] > 0
    press = lambda day, mark: site.post("/api/leagues/lg/season/locks", json={"week": 9, "sleeper_id": "11", "game_date": day, "mark": mark})
    forget = lambda: site.post("/api/leagues/lg/season/locks", json={"week": 9, "sleeper_id": "11", "game_date": None})
    for mark, status in (("locked", None), ("unlocked", "unlocked"), ("unlockable", None)):
        press(days[1], mark)
        want = saved(site)
        press(days[1], "unlocked")
        forget()
        assert saved(site) == {}
        r = post(mark, call["id"])
        assert r.status_code == 200 and saved(site) == want and r.json() == {**get(), "updated": r.json()["updated"]}
        assert [c["status"] for c in r.json()["calls"] if c["id"] == call["id"]] == ([status] if status else [])   # answered: gone, or marked
        assert post(mark, call["id"]).status_code == 200 and saved(site) == want
        assert post("clear", call["id"]).json()["calls"][0]["status"] is None and saved(site) == {}
        assert post("clear", call["id"]).status_code == 200 and saved(site) == {}
    post("locked")
    post("unlockable")
    post("clear")
    assert saved(site) == {"11": days[1]}   # the state before the last answer
    post("unlocked")
    press(days[1], "unlockable")
    now = saved(site)
    post("clear")
    assert saved(site) == now   # answered on the site since: that stands


def test_clear_gives_a_predicted_lock_back(live):
    """An answer takes the place of the app's own prediction; undoing it brings the prediction back."""
    site, _, days, post, *_ = live
    service.write_lock(site.app.state.app_state.store, "lg", 9, "11", days[1], auto=True)
    assert post("unlocked").status_code == 200 and saved(site) == {"11": ""}
    post("clear")
    assert saved(site) == {"11@auto": days[1]}


def test_late_unknown_and_malformed_answers(live, monkeypatch):
    """404 for a token or call that never was, 409 once his next game has tipped or for a call without buttons (undo still
    works), 422 for a bad body, 429 past the limit."""
    site, view, days, post, get, phone, old, link, to = live
    d = [x.replace("-", "") for x in days]
    for call in ("junk", f"w9-lock-22-{d[1]}", f"w9-lock-11-{d[2]}", f"w12-lock-11-{d[1]}", "w9-lock-11-20200101"):
        assert post("locked", call).status_code == 404
    assert post("locked", f"w9-lock-11-{d[0]}").status_code == 409   # his next game began long ago
    assert post("locked", f"w8-lock-11-{d[1]}").status_code == post("locked", f"w9-swap-11-33-{d[1]}").status_code == 409
    assert post("locked", to="/api/widget/answer/nope").status_code == 404
    assert post("maybe").status_code == 422 and phone.post(to, json={"answer": "locked"}).status_code == 422
    assert saved(site) == {}
    post("locked")
    view["players"]["11"]["games"][2]["tip"] = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    assert post("unlocked").status_code == 409 and saved(site) == {"11": days[1]}
    assert post("clear").status_code == 200 and saved(site) == {}
    monkeypatch.setitem(accounts.LIMITS, "widget_answer", [("user_id", 1, 60)])
    assert post("clear").status_code == 429


def test_the_read_link_cannot_write_and_each_link_ends_on_its_own(live):
    """The old link still reads and never carries the answer address; neither link's own secret saves an answer; the answer
    secret reads nothing; turning the link with answers off ends both of its secrets and not the read-only link."""
    site, _, _, post, get, phone, old, link, to = live
    d = phone.get(old).json()
    assert d["answer_url"] is None and not d["calls"][0]["can_answer"]
    for path in (old, link):
        assert post("locked", to=path.replace("/widget/", "/widget/answer/")).status_code == 404
        assert phone.post(path, json={}).status_code == 405
    assert phone.get(to.replace("/answer/", "/")).status_code == 404 and phone.get(to).status_code in (404, 405)
    assert site.get("/api/leagues/lg/widget/answers").json() == {"on": True}
    assert TestClient(site.app).post("/api/leagues/lg/widget/answers").status_code == 401
    assert site.delete("/api/leagues/lg/widget/answers").json() == {"on": False}
    assert phone.get(link).status_code == 404 and post("locked").status_code == 404 and phone.get(old).status_code == 200
    assert saved(site) == {}
