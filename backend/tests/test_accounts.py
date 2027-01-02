"""P39: sign-in, per-user leagues, admin-only routes, admin stats, and Telegram linking."""

import time
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from app import notify
from app.accounts import TERMS_VERSION, UI_COLORS, UI_DEFAULTS, Accounts, RateLimited
from app.auth import DEMO_EMAIL, get_ui
from app.core.services.app_state import AppState
from app.main import create_app
from nba_fantasy_shared.models.league import LeagueSettings
from nba_fantasy_shared.providers.fixture_provider import FixturePlatformProvider, FixtureStatsProvider
from nba_fantasy_shared.storage import JsonStore

from .conftest import ADMIN, sign_in


@pytest.fixture
def app(tmp_path, fixtures_dir):
    """A fresh app over a temp store (no leagues, no users)."""
    return create_app(AppState(JsonStore(tmp_path), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir)))


def test_signed_out_gets_401_except_health_and_calculators(app):
    """Every data route needs a session; health and the calculators stay public."""
    c = TestClient(app)
    assert c.get("/api/leagues").status_code == 401
    assert c.get("/api/players").status_code == 401
    assert c.get("/api/auth/me").status_code == 401
    assert c.get("/api/health").status_code == 200
    assert c.get("/api/calculations").status_code == 200


def test_login_token_is_single_use_and_logout_ends_the_session(app):
    """A sign-in link works once; signing out makes the cookie useless."""
    c = TestClient(app)
    token = app.state.app_state.accounts.request_login("Fan@Test.local ", None)
    assert c.post("/api/auth/verify", json={"token": token}).json()["email"] == "fan@test.local"
    assert c.post("/api/auth/verify", json={"token": token}).status_code == 400
    assert c.get("/api/auth/me").status_code == 200
    c.post("/api/auth/logout")
    assert c.get("/api/auth/me").status_code == 401


def test_login_route_validates_and_rate_limits(app):
    """Bad emails are 400; the fourth link for one email inside 15 minutes is 429."""
    c = TestClient(app)
    assert c.post("/api/auth/login", json={"email": "not-an-email", "agreed": True}).status_code == 400
    assert [c.post("/api/auth/login", json={"email": "a@b.co", "agreed": True}).status_code for _ in range(4)] == [200, 200, 200, 429]


def test_users_only_see_their_own_leagues(app):
    """Two users adding the same Sleeper league get separate copies; neither can read or delete the other's."""
    a, b = TestClient(app), TestClient(app)
    sign_in(a, "a@test.local")
    sign_in(b, "b@test.local")
    assert a.post("/api/leagues", json={"league_id": "sleeper-1", "name": "A"}).json()["league"]["league_id"] == "sleeper-1"
    assert b.post("/api/leagues", json={"league_id": "sleeper-1", "name": "B"}).json()["league"]["league_id"] == "sleeper-1-u2"
    assert a.post("/api/leagues", json={"league_id": "sleeper-1", "name": "A"}).status_code == 409
    assert [x["league_id"] for x in a.get("/api/leagues").json()] == ["sleeper-1"]
    assert [x["league_id"] for x in b.get("/api/leagues").json()] == ["sleeper-1-u2"]
    for path in ("/api/leagues/sleeper-1", "/api/leagues/sleeper-1/draft", "/api/leagues/sleeper-1/season/watch", "/api/players?league_id=sleeper-1"):
        assert b.get(path).status_code == 404, path
    assert b.delete("/api/leagues/sleeper-1").status_code == 404
    assert a.get("/api/leagues/sleeper-1").status_code == 200


def test_demo_sees_only_the_demo_league_and_changes_nothing(app, monkeypatch):
    """No demo without DEMO_LEAGUE_ID; the demo account lists and reads that league only, every write is 403, nicknames are off."""
    owner, other, d = TestClient(app), TestClient(app), TestClient(app)
    assert d.post("/api/auth/demo").status_code == 404
    sign_in(owner, "a@test.local")
    sign_in(other, "b@test.local")
    owner.post("/api/leagues", json={"league_id": "sleeper-1", "name": "Mine"})
    other.post("/api/leagues", json={"league_id": "sleeper-2", "name": "Theirs"})
    monkeypatch.setenv("DEMO_LEAGUE_ID", "sleeper-1")
    me = d.post("/api/auth/demo").json()
    assert me["demo"] and not me["admin"] and not me["telegram"] and me["ui"]["nicknames"] is False
    assert [x["league_id"] for x in d.get("/api/leagues").json()] == ["sleeper-1"]
    assert d.get("/api/leagues/sleeper-1").status_code == 200
    assert d.get("/api/leagues/sleeper-2").status_code == 404
    assert d.delete("/api/leagues/sleeper-1").status_code == 403
    assert d.post("/api/leagues/sleeper-1/season/watch", json={}).status_code == 403
    assert d.put("/api/auth/ui", json={"nicknames": True}).status_code == 403
    assert d.post("/api/auth/delete", json={"email": "demo@demo.invalid"}).status_code == 403
    assert owner.get("/api/leagues/sleeper-1").status_code == 200


def test_admin_only_routes_and_the_admin_takes_over_old_leagues(app):
    """Data pulls, player notes and stats are admin-only; the admin's sign-in claims leagues from before accounts."""
    state = app.state.app_state
    state.create_league(LeagueSettings(league_id="old", name="Old"))
    fan = TestClient(app)
    sign_in(fan, "fan@test.local")
    assert fan.post("/api/data/pull", json={}).status_code == 403
    assert fan.get("/api/admin/stats").status_code == 403
    assert fan.get("/api/leagues/old").status_code == 404
    admin = TestClient(app)
    assert sign_in(admin)["admin"] is True
    assert admin.get("/api/leagues/old").status_code == 200
    stats = admin.get("/api/admin/stats").json()
    assert stats["users"] == 2 and stats["leagues"] == 1 and stats["active_24h"] == 2 and stats["logins_24h"] == 2
    assert {r["email"]: r["role"] for r in stats["recent"]} == {ADMIN: "owner", "fan@test.local": "user"} and stats["admins"] == 1
    assert {k: (len(v), v[-1]["n"]) for k, v in stats["by_day"].items()} == {"logins": (14, 2), "signups": (14, 2), "demos": (14, 0), "alerts": (14, 0)}
    me = next(r for r in stats["recent"] if r["email"] == ADMIN)
    assert me["leagues"] == [{"id": "old", "name": "Old", "sleeper_id": None, "season": me["leagues"][0]["season"], "username": None,
                              "people": me["leagues"][0]["people"]}]
    doc = state.leagues.load("old")
    doc.managers[0].name, doc.managers[0].sleeper_user_id = "hoopfan", "123"
    state.leagues.save(doc)
    stats = admin.get("/api/admin/stats").json()
    assert next(r for r in stats["recent"] if r["email"] == ADMIN)["leagues"][0]["username"] == "hoopfan"
    assert (me["tg_name"], me["sent_7d"], me["last_sent"]) == (None, 0, None)
    assert fan.get("/api/notify").status_code == 403 and fan.post("/api/notify/link").status_code == 403


def _start(text, chat_id=7, kind="private"):
    """A Telegram update carrying one message."""
    return {"update_id": 1, "message": {"text": text, "chat": {"id": chat_id, "type": kind, "first_name": "Sam"}}}


def test_telegram_link_needs_the_users_own_start_and_stop_unlinks():
    """Only /start <token> from the chat itself links it; tokens are single-use; groups are ignored; /stop unlinks;
    a chat moves to the newest account that links it."""
    acc = Accounts(":memory:")
    uid = acc.verify_login(acc.request_login("a@test.local", None))[1]["id"]
    uid2 = acc.verify_login(acc.request_login("b@test.local", None))[1]["id"]
    assert "expired" in notify.handle_update(acc, _start("/start made-up"))
    token = acc.link_token(uid)
    assert notify.handle_update(acc, _start(f"/start {token}", kind="group")) is None
    assert notify.handle_update(acc, _start(f"/start {token}")).startswith("Linked to a@test.local")
    assert acc.user(uid)["tg_chat_id"] == 7 and acc.user(uid)["tg_name"] == "Sam"
    assert "expired" in notify.handle_update(acc, _start(f"/start {token}"))
    notify.handle_update(acc, _start(f"/start {acc.link_token(uid2)}"))
    assert acc.user(uid)["tg_chat_id"] is None and acc.user(uid2)["tg_chat_id"] == 7
    assert notify.handle_update(acc, _start("/stop")) == "Alerts are off for this chat."
    assert acc.user(uid2)["tg_chat_id"] is None
    for _ in range(4):
        acc.link_token(uid)
    with pytest.raises(RateLimited):
        acc.link_token(uid)


def test_send_unlinks_a_chat_that_blocked_the_bot(monkeypatch):
    """Telegram's 403 (bot blocked) unlinks the chat; a delivered message counts toward the stats."""
    acc = Accounts(":memory:")
    uid = acc.verify_login(acc.request_login("a@test.local", None))[1]["id"]
    acc.consume_link(acc.link_token(uid), 7, "Sam")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "x")

    class R:
        """A fake requests response."""
        def __init__(self, code):
            self.status_code = code

        def raise_for_status(self):
            """Like requests: raise on 4xx/5xx."""
            if self.status_code >= 400:
                raise notify.requests.HTTPError(str(self.status_code))

    monkeypatch.setattr(notify.requests, "post", lambda *a, **k: R(200))
    assert notify.send("hi", 7, acc) is True and acc.stats()["sent_24h"] == 1
    monkeypatch.setattr(notify.requests, "post", lambda *a, **k: R(403))
    assert notify.send("hi", 7, acc) is False and acc.user(uid)["tg_chat_id"] is None


def test_backup_has_the_accounts_and_leagues_but_not_the_caches(tmp_path):
    """The daily archive holds a readable copy of app.db plus league files; caches stay out; old archives are deleted."""
    import os
    import sqlite3
    import tarfile

    from app.backup import backup

    acc = Accounts(tmp_path / "app.db")
    acc.verify_login(acc.request_login("a@test.local", None))
    (tmp_path / "leagues").mkdir()
    (tmp_path / "leagues" / "lg.json").write_text("{}")
    (tmp_path / "cache").mkdir()
    (tmp_path / "cache" / "big.json").write_text("{}")
    (tmp_path / "backups").mkdir()
    old = tmp_path / "backups" / "data-2000-01-01.tgz"
    old.write_text("")
    os.utime(old, (0, 0))
    archive = backup(tmp_path)
    with tarfile.open(archive) as tar:
        names = set(tar.getnames())
        tar.extract("app.db", tmp_path / "restore", filter="data")
    assert {"app.db", "leagues", "leagues/lg.json"} <= names and not any(n.startswith("cache") for n in names)
    assert sqlite3.connect(tmp_path / "restore" / "app.db").execute("SELECT email FROM users").fetchall() == [("a@test.local",)]
    assert not old.exists() and not (tmp_path / "backups" / "app.db.tmp").exists()


def test_admin_switches_the_bot_and_everyone_relinks(app, monkeypatch):
    """Only the admin can set the bot token; a bad token is refused; a new bot unlinks every chat; the token never comes back."""
    import os

    state = app.state.app_state
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.setattr(notify, "_bot", {})
    good = "123456789:" + "A" * 35
    monkeypatch.setattr(notify, "check_token", lambda t: "new_bot" if t == good else (_ for _ in ()).throw(ValueError("Telegram didn't accept that token")))
    fan, admin = TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    sign_in(admin)
    state.accounts.consume_link(state.accounts.link_token(fan_id), 7, "Sam")
    assert fan.put("/api/admin/telegram", json={"token": good}).status_code == 403
    assert admin.put("/api/admin/telegram", json={"token": "nope"}).status_code == 400
    assert admin.put("/api/admin/telegram", json={"token": good}).json() == {"bot": "new_bot", "unlinked": 1}
    assert os.environ["TELEGRAM_BOT_TOKEN"] == good and state.accounts.user(fan_id)["tg_chat_id"] is None
    monkeypatch.setattr(notify, "bot_username", lambda: "new_bot")
    got = admin.get("/api/admin/telegram").json()
    assert got == {"configured": True, "bot": "new_bot", "source": "app", "linked": 0} and good not in str(got)
    assert admin.put("/api/admin/telegram", json={"token": ""}).json()["bot"] is None
    assert "TELEGRAM_BOT_TOKEN" not in os.environ and admin.get("/api/admin/telegram").json()["configured"] is False


def test_admin_changes_who_someone_is_and_removes_them_from_a_league(app):
    """An admin picks another manager for a user or takes the league away; nobody else can, and an owner's is off limits."""
    state = app.state.app_state
    fan, admin, second = TestClient(app), TestClient(app), TestClient(app)
    sign_in(admin)
    sign_in(fan, "fan@test.local")
    second_id = sign_in(second, "second@test.local")["id"]
    admin.put(f"/api/admin/users/{second_id}/role", json={"role": "admin"})
    for who, lid in ((fan, "fans"), (admin, "owners")):
        assert who.post("/api/leagues", json={"league_id": lid, "name": lid}).status_code == 201
    you = lambda who, lid, m="m3": who.put(f"/api/admin/leagues/{lid}/you", json={"manager_id": m}).status_code  # noqa: E731
    assert you(fan, "fans") == 403 and fan.delete("/api/admin/leagues/owners").status_code == 403
    assert you(second, "owners") == 400 and second.delete("/api/admin/leagues/owners").status_code == 400
    assert you(admin, "nope") == 404 and you(admin, "fans", "m99") == 404 and you(second, "fans") == 200 and you(admin, "owners") == 200
    assert [m["manager_id"] for m in fan.get("/api/leagues/fans/managers").json() if m["is_user"]] == ["m3"]
    people = next(r for r in admin.get("/api/admin/stats").json()["recent"] if r["email"] == "fan@test.local")["leagues"][0]["people"]
    assert [p["id"] for p in people if p["me"]] == ["m3"]
    assert admin.delete("/api/admin/leagues/fans").json() == {"removed": True}
    assert fan.get("/api/leagues").json() == [] and state.accounts.owner("fans") is None and "owners" in state.leagues.list_ids()
    assert fan.post("/api/leagues", json={"league_id": "fans", "name": "fans"}).status_code == 201


def test_admin_sees_who_is_online(app):
    """Stats mark users seen in the last 3 minutes as online."""
    state = app.state.app_state
    fan, admin = TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    fan.get("/api/auth/me")
    sign_in(admin)
    st = admin.get("/api/admin/stats").json()
    assert st["online"] == 2 and next(u for u in st["recent"] if u["id"] == fan_id)["online"]
    state.accounts._q("UPDATE users SET last_seen = last_seen - 600 WHERE id = ?", fan_id)
    assert not next(u for u in admin.get("/api/admin/stats").json()["recent"] if u["id"] == fan_id)["online"]


def test_admin_sends_a_telegram_message(app, monkeypatch):
    """Admins message every linked premium-and-up user, or one of them; a plain user's leftover chat never gets it."""
    state = app.state.app_state
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123456789:" + "A" * 35)
    sent = []

    class R:
        """A Telegram 200."""
        status_code = 200

        def raise_for_status(self):
            """Nothing to raise."""

    monkeypatch.setattr(notify.requests, "post", lambda url, json, **k: sent.append((json["chat_id"], json["text"])) or R())
    fan, plain, admin = TestClient(app), TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    plain_id = sign_in(plain, "plain@test.local")["id"]
    sign_in(admin)
    state.accounts.set_role(fan_id, "premium")
    state.accounts.consume_link(state.accounts.link_token(fan_id), 7, "Sam")
    state.accounts._q("UPDATE users SET tg_chat_id = 8 WHERE id = ?", plain_id)
    assert fan.post("/api/admin/telegram/send", json={"text": "hi"}).status_code == 403
    assert admin.post("/api/admin/telegram/send", json={"text": "  "}).status_code == 400
    assert admin.post("/api/admin/telegram/send", json={"text": "<b>Lineups lock</b> soon"}).json() == {"sent": 1, "of": 1}
    assert sent == [(7, "<b>Lineups lock</b> soon")]
    assert admin.post("/api/admin/telegram/send", json={"text": "x", "user_ids": [fan_id, plain_id]}).status_code == 404
    assert admin.post("/api/admin/telegram/send", json={"text": "just you", "user_ids": [fan_id]}).json() == {"sent": 1, "of": 1}
    log = admin.get(f"/api/admin/sent/{fan_id}").json()["sent"]
    assert [m["text"] for m in log] == ["just you", "<b>Lineups lock</b> soon"]
    assert admin.get(f"/api/admin/sent/{plain_id}").json() == {"sent": []}
    assert fan.get(f"/api/admin/sent/{fan_id}").status_code == 403
    find = lambda q, **p: [u["email"] for u in admin.get("/api/admin/users", params={"q": q, **p}).json()["users"]]
    assert find("PLAIN") == ["plain@test.local"] and find("sam") == ["fan@test.local"]   # email, then Telegram name
    assert find("test.local", telegram=True) == ["fan@test.local"]   # a plain user's leftover chat can't be picked
    assert find("%") == [] and fan.get("/api/admin/users?q=a").status_code == 403


def test_bot_token_format_is_checked_before_any_call(monkeypatch):
    """A malformed token never reaches Telegram (it would land in the request URL)."""
    monkeypatch.setattr(notify.requests, "get", lambda *a, **k: (_ for _ in ()).throw(AssertionError("called Telegram")))
    for bad in ("", "abc", "123:short", "123456789:" + "A" * 35 + "/../x"):
        with pytest.raises(ValueError, match="bot token"):
            notify.check_token(bad)


@pytest.mark.parametrize("bad", [
    "a@b.co\r\nBcc: victim@x.com", "a@b.co,c@d.co", "<script>alert(1)</script>@x.com", '"a b"@x.com', "a@b.co>", "a@b",
    "a@-b.co", "a@b.co' OR '1'='1", "x" * 65 + "@b.co", "a@b.c0", "",
])
def test_emails_that_try_to_inject_are_refused(app, bad):
    """Line breaks (extra headers), commas (extra recipients), markup and quotes never get through the email check."""
    assert TestClient(app).post("/api/auth/login", json={"email": bad, "agreed": True}).status_code == 400


def test_owner_promotes_and_demotes_and_nobody_else_can(app):
    """Owners and admins change user types; an owner can't be changed; a demoted admin loses admin pages and Telegram."""
    state = app.state.app_state
    owner, fan, other = TestClient(app), TestClient(app), TestClient(app)
    sign_in(owner)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    other_id = sign_in(other, "other@test.local")["id"]
    owner_id = state.accounts.user_by_email(ADMIN)["id"]
    assert fan.put(f"/api/admin/users/{other_id}/role", json={"role": "admin"}).status_code == 403
    assert fan.put(f"/api/admin/users/{fan_id}/role", json={"role": "admin"}).status_code == 403    # no self-promotion
    assert owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "boss"}).status_code == 422
    assert owner.put(f"/api/admin/users/{owner_id}/role", json={"role": "user"}).status_code == 400
    assert owner.put("/api/admin/users/999/role", json={"role": "admin"}).status_code == 404
    assert owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "admin"}).json()["role"] == "admin"
    assert fan.get("/api/auth/me").json() == {"id": fan_id, "email": "fan@test.local", "admin": True, "telegram": True, "kind": "admin",
                                                 "ui": UI_DEFAULTS, "demo": False}
    assert fan.get("/api/admin/stats").json()["admins"] == 2
    assert fan.put(f"/api/admin/users/{owner_id}/role", json={"role": "user"}).status_code == 400   # admins can't demote the owner
    state.accounts.consume_link(state.accounts.link_token(fan_id), 9, "Fan")
    assert owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "user"}).json()["role"] == "user"
    assert fan.get("/api/admin/stats").status_code == 403 and state.accounts.user(fan_id)["tg_chat_id"] is None


def test_cross_site_writes_are_refused_and_headers_are_set(app):
    """Another site can't make a signed-in browser change things; every response carries the security headers."""
    c = TestClient(app)
    sign_in(c)
    evil = {"Origin": "https://evil.example"}
    assert c.post("/api/leagues", json={"league_id": "x", "name": "X"}, headers=evil).status_code == 403
    assert c.post("/api/auth/logout", headers=evil).status_code == 403
    assert c.post("/api/leagues", json={"league_id": "x", "name": "X"}, headers={"Origin": "http://testserver"}).status_code == 201
    r = c.get("/api/leagues", headers=evil)                      # reads are fine: the browser won't hand them to evil.example
    assert r.status_code == 200 and r.headers["X-Frame-Options"] == "DENY" and r.headers["Cache-Control"] == "no-store"
    assert "script-src 'self'" in r.headers["Content-Security-Policy"] and r.headers["Referrer-Policy"] == "no-referrer"


def test_text_fields_are_bounded_and_ids_cant_escape(app):
    """Sleeper ids are numbers only (they go into URLs), league ids can't hold paths, names have a length cap."""
    c = TestClient(app)
    sign_in(c)
    assert c.post("/api/leagues", json={"league_id": "../../etc", "name": "X"}).status_code == 400
    assert c.post("/api/leagues", json={"league_id": "lg", "name": "x" * 101}).status_code == 422
    assert c.post("/api/leagues", json={"league_id": "lg", "name": ""}).status_code == 422
    assert c.post("/api/leagues", json={"league_id": "lg", "name": "<img src=x onerror=alert(1)>"}).status_code == 201
    for sid in ("1/../../v1/user/x", "123?x=1", "abc", ""):
        assert c.post("/api/leagues/lg/sleeper/preview", json={"sleeper_league_id": sid}).status_code == 422, sid
    settings = c.get("/api/leagues/lg/settings").json()
    assert c.put("/api/leagues/lg/settings", json={**settings, "sleeper_league_id": "1/../x"}).status_code == 400
    assert c.put("/api/leagues/lg/settings", json={**settings, "sleeper_history_league_ids": ["9", "x/y"]}).status_code == 400
    assert c.patch("/api/leagues/lg/managers/m1", json={"name": "y" * 61}).status_code == 422
    assert c.patch("/api/leagues/lg/managers/m1", json={"sleeper_user_id": "1 OR 1=1"}).status_code == 422


def test_premium_gets_telegram_but_not_the_admin_tab(app):
    """Premium: Notifications and Telegram linking yes, Admin tab and role changes no; back to user drops the link."""
    state = app.state.app_state
    owner, fan = TestClient(app), TestClient(app)
    sign_in(owner)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    assert fan.get("/api/notify").status_code == 403
    assert owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "premium"}).json()["role"] == "premium"
    me = fan.get("/api/auth/me").json()
    assert me["kind"] == "premium" and me["telegram"] is True and me["admin"] is False
    assert fan.get("/api/notify").status_code == 200 and fan.put("/api/notify/prefs", json={"lock": False}).status_code == 200
    assert fan.get("/api/admin/stats").status_code == 403
    assert fan.put(f"/api/admin/users/{fan_id}/role", json={"role": "admin"}).status_code == 403
    assert owner.get("/api/admin/stats").json()["premium"] == 1
    state.accounts.consume_link(state.accounts.link_token(fan_id), 9, "Fan")
    owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "admin"})
    assert state.accounts.user(fan_id)["tg_chat_id"] == 9                     # premium -> admin keeps the link
    owner.put(f"/api/admin/users/{fan_id}/role", json={"role": "user"})
    assert state.accounts.user(fan_id)["tg_chat_id"] is None and fan.get("/api/notify").status_code == 403


def test_an_account_has_at_most_max_leagues(app, monkeypatch):
    """A script can't fill the disk with leagues: past the cap a new one is refused, re-adding an existing one isn't."""
    from app.core.api import leagues

    monkeypatch.setattr(leagues, "MAX_LEAGUES", 2)
    c = TestClient(app)
    sign_in(c, "fan@test.local")
    assert c.post("/api/leagues", json={"league_id": "a", "name": "A"}).status_code == 201
    assert c.post("/api/leagues", json={"league_id": "b", "name": "B"}).status_code == 201
    r = c.post("/api/leagues", json={"league_id": "c", "name": "C"})
    assert r.status_code == 400 and "up to 2 leagues" in r.json()["detail"]
    assert "already exists" in c.post("/api/leagues", json={"league_id": "a", "name": "A"}).json()["detail"]


def test_api_docs_are_off_on_the_https_site(tmp_path, fixtures_dir, monkeypatch):
    """/docs and /openapi.json would map every route for an attacker: served in local dev only."""
    monkeypatch.setenv("APP_URL", "https://fantasy.example.com")
    live = create_app(AppState(JsonStore(tmp_path), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir)))
    assert TestClient(live).get("/openapi.json").status_code == 404 and TestClient(live).get("/docs").status_code == 404


def test_syncing_with_sleeper_is_limited_per_account(app, monkeypatch):
    """Each sync refetches from Sleeper (the season one empties the shared cache): past the hourly cap it's a 429."""
    from app import accounts

    monkeypatch.setitem(accounts.LIMITS, "sleeper_sync", [("user_id", 2, 3600)])
    c = TestClient(app)
    sign_in(c, "fan@test.local")
    assert c.post("/api/leagues", json={"league_id": "a", "name": "A"}).status_code == 201
    assert [c.post("/api/leagues/a/season/sync").status_code for _ in range(3)] == [200, 200, 429]


def test_old_usage_events_and_their_ips_are_pruned():
    import time

    acc = Accounts(":memory:")
    acc.log("login", ip="1.2.3.4")
    acc._q("UPDATE events SET at = ?", time.time() - 91 * 86400)
    acc.log("login", ip="5.6.7.8")
    assert acc.prune() == 1
    assert [r["ip"] for r in acc._q("SELECT ip FROM events")] == ["5.6.7.8"]
    acc._q("UPDATE events SET at = ?, email = 'a@b.co'", time.time() - 2 * 86400)
    assert acc.prune() == 0
    assert [(r["ip"], r["email"]) for r in acc._q("SELECT ip, email FROM events")] == [(None, None)]


def test_a_sign_in_link_needs_the_age_and_terms_box(app):
    c = TestClient(app)
    accounts = app.state.app_state.accounts
    assert c.post("/api/auth/login", json={"email": "a@b.co"}).status_code == 400
    assert not accounts._q("SELECT 1 FROM events") and not accounts._q("SELECT 1 FROM tokens")
    assert c.post("/api/auth/login", json={"email": "a@b.co", "agreed": True}).status_code == 200


def test_signing_in_records_which_terms_were_agreed_and_no_ip():
    acc = Accounts(":memory:")
    user = acc.verify_login(acc.request_login("a@b.co", "1.2.3.4"))[1]
    assert user["terms_version"] == TERMS_VERSION and user["terms_at"] == pytest.approx(user["created_at"], abs=5)
    assert [r["kind"] for r in acc._q("SELECT kind FROM events WHERE ip IS NOT NULL")] == ["login_email"]


def test_backups_have_no_ips_or_typed_emails(tmp_path):
    import sqlite3
    import tarfile

    from app.backup import backup

    Accounts(tmp_path / "app.db").request_login("a@b.co", "1.2.3.4")
    with tarfile.open(backup(tmp_path)) as tar:
        tar.extract("app.db", tmp_path / "out", filter="data")
    assert sqlite3.connect(tmp_path / "out" / "app.db").execute("SELECT ip, email FROM events").fetchall() == [(None, None)]


def test_the_access_log_has_no_addresses():
    import logging

    from app.main import HideAddresses

    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 0, '%s - "%s %s HTTP/%s" %d', ("1.2.3.4:5", "GET", "/", "1.1", 200), None)
    assert HideAddresses().filter(record) and record.getMessage() == '- - "GET / HTTP/1.1" 200'


def test_removing_a_league_drops_sleeper_files_nobody_else_uses(app):
    from app.core.api.leagues import remove_league
    from app.core.services.sleeper_changelog import changelog_rel
    from app.core.services.sleeper_league import details_rel

    state, c = app.state.app_state, TestClient(app)
    sign_in(c, "fan@test.local")
    for lid, shared in (("mine", "111111111111"), ("other", "111111111111")):
        assert c.post("/api/leagues", json={"league_id": lid, "name": lid}).status_code == 201
        doc = state.leagues.load(lid)
        doc.league.sleeper_league_id = shared
        doc.league.sleeper_history_league_ids = ["222222222222"] if lid == "mine" else []
        state.leagues.save(doc)
    for sid in ("111111111111", "222222222222"):
        state.store.write_json(details_rel(sid), {"seasons": []})
        state.store.write_json(changelog_rel(sid), {"entries": []})
    state.store.write_json("ai_brief.json", {"mine": {"text": "x"}, "nba": {"text": "y"}})
    remove_league(state, "mine")
    assert state.store.exists(details_rel("111111111111")) and not state.store.exists(details_rel("222222222222"))
    assert not state.store.exists(changelog_rel("222222222222"))
    assert list(state.store.read_json("ai_brief.json")) == ["nba"]
    remove_league(state, "other")
    assert not state.store.exists(details_rel("111111111111"))


def test_a_user_deletes_their_account_and_its_data(app):
    """Typing the email again deletes the account, its leagues (file, old lock marks, watch list), sessions and events; the
    owner can't delete itself here; a wrong email changes nothing."""
    from app.lockin.service import WATCH_FILE, write_watch

    state = app.state.app_state
    fan, owner = TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    sign_in(owner)
    assert fan.post("/api/leagues", json={"league_id": "mine", "name": "Mine"}).status_code == 201
    state.store.write_json("season_locks.json", {"mine": {"1": {"123": "2026-11-20"}}})   # from when lock marks were kept
    write_watch(state.store, "mine", 7, True)
    assert fan.post("/api/auth/delete", json={"email": "other@test.local"}).status_code == 400
    assert owner.post("/api/auth/delete", json={"email": ADMIN}).status_code == 400
    assert fan.post("/api/auth/delete", json={"email": "Fan@test.local "}).json() == {"deleted": True}
    assert fan.get("/api/auth/me").status_code == 401
    assert state.accounts.user(fan_id) is None and not state.leagues.exists("mine")
    assert "mine" not in state.store.read_json("season_locks.json") and "mine" not in state.store.read_json(WATCH_FILE)
    assert not state.accounts._q("SELECT 1 FROM events WHERE user_id = ? OR email = 'fan@test.local'", fan_id)
    assert owner.get("/api/auth/me").status_code == 200


def test_display_settings_are_saved_on_the_account(app):
    """/auth/ui keeps the Appearance checkboxes on the account: a new account starts with nicknames
    on; a PUT sticks and comes back with /auth/me."""
    c = TestClient(app)
    sign_in(c)
    first = {"nicknames": True, "theme": "courtside", "color": UI_DEFAULTS["color"], "side_collapsed": False, "timezone": ""}
    assert c.get("/api/auth/me").json()["ui"] == first
    changed = {"nicknames": True, "theme": "scorebook", "color": UI_COLORS[-1], "side_collapsed": True, "timezone": "Asia/Manila"}
    assert c.put("/api/auth/ui", json=changed).json() == changed
    assert c.get("/api/auth/me").json()["ui"] == changed
    for color in UI_COLORS:
        assert c.put("/api/auth/ui", json={"color": color}).json()["color"] == color
    assert c.put("/api/auth/ui", json={"timezone": "Mars/Olympus"}).status_code == 422
    assert c.put("/api/auth/ui", json={"theme": "navy"}).status_code == 422
    assert c.put("/api/auth/ui", json={"color": "navy"}).status_code == 422
    old_page = {"theme": "courtside", "scorebook_color": UI_COLORS[0], "courtside_color": UI_COLORS[1]}
    assert c.put("/api/auth/ui", json=old_page).json()["color"] == UI_COLORS[1]


def test_an_account_saved_with_a_deleted_theme_gets_courtside():
    for saved in ('{"theme": "navy", "gradient": false}', '{"x_theme": true}', '{"theme": "default"}', "{}"):
        ui = get_ui({"ui": saved})
        assert (ui["theme"], ui["color"]) == ("courtside", UI_DEFAULTS["color"])
        assert not {"gradient", "x_theme"} & ui.keys()


def test_an_account_saved_with_a_deleted_color_gets_the_default():
    assert UI_DEFAULTS["color"] in UI_COLORS
    for saved in ('{"color": "deleted"}', '{"theme": "courtside", "courtside_color": "deleted"}'):
        assert get_ui({"ui": saved})["color"] == UI_DEFAULTS["color"]


def test_an_account_saved_with_a_color_per_theme_keeps_the_one_it_was_using():
    saved = f'"scorebook_color": "{UI_COLORS[0]}", "courtside_color": "{UI_COLORS[1]}"'
    for theme, color in (("scorebook", UI_COLORS[0]), ("courtside", UI_COLORS[1])):
        ui = get_ui({"ui": f'{{"theme": "{theme}", {saved}}}'})
        assert ui["color"] == color and "scorebook_color" not in ui
    assert get_ui({"ui": f'{{"theme": "courtside", "color": "{UI_COLORS[0]}", {saved}}}'})["color"] == UI_COLORS[0]


def test_admin_banner_reaches_everyone_or_one_user_until_dismissed(app):
    """A banner to everyone shows for each user until they dismiss it; a newer one replaces it; one to a single user
    shows only for them; taking one down hides it; only admins post."""
    fan, other, admin = TestClient(app), TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    other_id = sign_in(other, "other@test.local")["id"]
    sign_in(admin)
    assert fan.post("/api/admin/banner", json={"text": "hi"}).status_code == 403
    assert admin.post("/api/admin/banner", json={"text": "  "}).status_code == 400
    assert admin.post("/api/admin/banner", json={"text": "hi", "user_ids": [fan_id, 999]}).status_code == 404
    first = admin.post("/api/admin/banner", json={"text": "Site update tonight"}).json()["ids"][0]
    assert fan.get("/api/auth/banner").json()["banner"]["text"] == "Site update tonight"
    fan.post(f"/api/auth/banner/{first}/dismiss")
    assert fan.get("/api/auth/banner").json()["banner"] is None
    assert other.get("/api/auth/banner").json()["banner"]["id"] == first
    mine = admin.post("/api/admin/banner", json={"text": "Your trial ends", "user_ids": [fan_id, fan_id]}).json()
    assert fan.get("/api/auth/banner").json()["banner"]["text"] == "Your trial ends"
    assert other.get("/api/auth/banner").json()["banner"]["id"] == first
    assert [(b["text"], b["to_email"], b["dismissed"]) for b in mine["banners"]] == [("Your trial ends", "fan@test.local", 0),
                                                                                    ("Site update tonight", None, 1)]
    admin.delete(f"/api/admin/banner/{mine['ids'][0]}")
    assert fan.get("/api/auth/banner").json()["banner"] is None
    both = admin.post("/api/admin/banner", json={"text": "Draft night", "user_ids": [fan_id, other_id]}).json()
    post = both["banners"][0]
    assert (post["recipients"], post["everyone"], len(both["banners"])) == (2, 0, 2)   # one line per post, not per person
    left = admin.delete(f"/api/admin/banner/{post['id']}").json()["banners"]
    assert [b["text"] for b in left] == ["Site update tonight"] and other.get("/api/auth/banner").json()["banner"]["id"] == first


def test_a_scheduled_banner_waits_for_its_time_and_survives_later_dismissals(app, monkeypatch):
    fan, admin = TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    sign_in(admin)
    now = time.time()
    iso = lambda s: datetime.fromtimestamp(now + s, timezone.utc).isoformat()
    shown = lambda: (fan.get("/api/auth/banner").json()["banner"] or {}).get("text")
    for bad in (iso(-60), iso(400 * 86400)):
        assert admin.post("/api/admin/banner", json={"text": "x", "show_at": bad}).status_code == 400
    assert admin.post("/api/admin/banner", json={"text": "x", "show_at": "2027-01-08T09:00"}).status_code == 422
    later = admin.post("/api/admin/banner", json={"text": "In a week", "show_at": iso(7 * 86400)}).json()
    assert later["banners"][0]["scheduled"] == 1 and shown() is None
    fan.post(f"/api/auth/banner/{later['ids'][0]}/dismiss")
    today = admin.post("/api/admin/banner", json={"text": "Today"}).json()["ids"][0]
    assert shown() == "Today"
    fan.post(f"/api/auth/banner/{today}/dismiss")
    assert shown() is None
    accounts = app.state.app_state.accounts
    monkeypatch.setattr("app.accounts.time", SimpleNamespace(time=lambda: now + 7 * 86400 + 1))
    assert accounts.banner_for(fan_id)["text"] == "In a week"
    assert accounts.banners()[0]["scheduled"] == 0


def test_a_banner_everyone_dismissed_comes_down_and_stays_in_the_history(app):
    fan, other, admin = TestClient(app), TestClient(app), TestClient(app)
    fan_id = sign_in(fan, "fan@test.local")["id"]
    sign_in(other, "other@test.local")
    sign_in(admin)
    accounts = app.state.app_state.accounts
    accounts.demo_session(DEMO_EMAIL)
    post = admin.post("/api/admin/banner", json={"text": "To all"}).json()["ids"][0]
    for client in (fan, other):
        client.post(f"/api/auth/banner/{post}/dismiss")
    assert [b["dismissed"] for b in accounts.banners()] == [2] and accounts.banners(ended=True) == []
    admin.post(f"/api/auth/banner/{post}/dismiss")
    assert accounts.banners() == []
    assert [(b["text"], b["ended_by"], b["dismissed"]) for b in accounts.banners(ended=True)] == [("To all", "everyone", 3)]
    down = admin.post("/api/admin/banner", json={"text": "For one", "user_ids": [fan_id]}).json()["ids"][0]
    lists = admin.delete(f"/api/admin/banner/{down}").json()
    newer = admin.post("/api/admin/banner", json={"text": "Newer", "user_ids": [fan_id]}).json()["ids"][0]
    fan.post(f"/api/auth/banner/{newer}/dismiss")
    assert lists["banners"] == [] and [(b["text"], b["ended_by"], b["dismissed"]) for b in accounts.banners(ended=True)] == [
        ("Newer", "everyone", 1), ("For one", "admin", 0), ("To all", "everyone", 3)]
    soon = (datetime.now(timezone.utc) + timedelta(days=1)).isoformat()
    later = admin.post("/api/admin/banner", json={"text": "Cancelled", "show_at": soon}).json()["ids"][0]
    lists = admin.delete(f"/api/admin/banner/{later}").json()
    assert lists["banners"] == [] and len(lists["banner_history"]) == 3
    last = admin.post("/api/admin/banner", json={"text": "Last one left"}).json()["ids"][0]
    for client in (admin, other):
        client.post(f"/api/auth/banner/{last}/dismiss")
    assert len(accounts.banners()) == 1
    accounts.delete_user(fan_id)
    assert accounts.banners() == [] and accounts.banners(ended=True)[0]["text"] == "Last one left"


def test_banners_dismissed_before_the_upgrade_stay_dismissed(tmp_path):
    import sqlite3

    path = tmp_path / "accounts.db"
    accounts = Accounts(path)
    user = accounts.verify_login(accounts.request_login("fan@test.local", None))[1]["id"]
    first = accounts.add_banners("old")[0]
    accounts.add_banners("new")
    accounts._db.close()
    db = sqlite3.connect(path)
    db.execute("ALTER TABLE users DROP COLUMN banner_seen_at")
    db.execute("UPDATE users SET banner_seen = ?", (first,))
    db.commit()
    db.close()
    upgraded = Accounts(path)
    assert upgraded.banner_for(user)["text"] == "new"
    upgraded.delete_banner(upgraded.banner_for(user)["id"])
    assert upgraded.banner_for(user) is None


def test_a_made_up_banner_id_cannot_silence_banners(app):
    """Security review 2026-11-30: dismissing an id that isn't a banner for you changes nothing (it used to hide every
    banner posted later), and an id too big for the database is a 422, not a crash."""
    fan, other = TestClient(app), TestClient(app)
    sign_in(fan, "fan@test.local")
    other_id = sign_in(other, "other@test.local")["id"]
    accounts = app.state.app_state.accounts
    assert fan.post("/api/auth/banner/999999/dismiss").status_code == 200
    assert fan.post(f"/api/auth/banner/{2**70}/dismiss").status_code == 422
    private = accounts.add_banners("only for other", [other_id])[0]
    fan.post(f"/api/auth/banner/{private}/dismiss")   # someone else's banner: not yours to dismiss
    public = accounts.add_banners("for everyone")[0]
    assert fan.get("/api/auth/banner").json()["banner"]["id"] == public


def test_tab_addresses_load_the_app_and_unknown_api_paths_stay_404(tmp_path, fixtures_dir, monkeypatch):
    """/today, /league ... get index.html (the app picks the tab from the path); real files are served as they are; any
    other path (an unknown /api/ one included) is still a 404, not the app page."""
    from app import main

    (tmp_path / "dist" / "assets").mkdir(parents=True)
    (tmp_path / "dist" / "index.html").write_text("<html>app</html>")
    (tmp_path / "dist" / "assets" / "a.js").write_text("js")
    monkeypatch.setattr(main, "STATIC_DIR", tmp_path / "dist")
    c = TestClient(create_app(AppState(JsonStore(tmp_path / "data"), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir))))
    for path in ("/", "/today", "/league", "/waivers/", "/privacy", "/terms"):
        r = c.get(path)
        assert r.status_code == 200 and "app" in r.text, path
    assert c.get("/assets/a.js").text == "js"
    assert c.get("/today").headers["cache-control"] == "no-cache"   # a deploy shows on the next load
    assert "immutable" in c.get("/assets/a.js").headers["cache-control"]
    assert c.get("/api/nope").status_code == 404 and c.get("/api/nope").headers["content-type"].startswith("application/json")
    assert c.get("/nope").status_code == 404


def test_api_answers_say_how_long_they_took_and_the_font_is_cached(tmp_path, fixtures_dir, monkeypatch):
    """Every /api/ answer carries Server-Timing (total and the time spent on data sources); /fonts files are kept like assets."""
    from app import main

    (tmp_path / "dist" / "fonts").mkdir(parents=True)
    (tmp_path / "dist" / "index.html").write_text("<html>app</html>")
    (tmp_path / "dist" / "fonts" / "f.woff2").write_text("font")
    monkeypatch.setattr(main, "STATIC_DIR", tmp_path / "dist")
    c = TestClient(create_app(AppState(JsonStore(tmp_path / "data"), FixtureStatsProvider(fixtures_dir), FixturePlatformProvider(fixtures_dir))))
    timing = c.get("/api/health").headers["server-timing"]
    assert timing.startswith("total;dur=") and 'outside;dur=0;desc="0 data calls"' in timing
    assert "immutable" in c.get("/fonts/f.woff2").headers["cache-control"]
    assert "fonts.googleapis.com" not in c.get("/").headers["content-security-policy"]
