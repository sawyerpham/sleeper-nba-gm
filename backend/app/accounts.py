"""Accounts (P39): users, magic-link login, sessions, league ownership, Telegram links and usage events, in one SQLite
file (data/app.db). Every token (login, session, Telegram link) is stored as its SHA-256 hash, so a copy of the database
can't be used to sign in. Account types: "owner" (the emails in ADMIN_EMAILS, comma-separated; can't be changed in the
app, so nobody can lock the owner out), "admin" (promoted by an owner or admin in the Admin tab), "premium" (Telegram alerts,
no Admin tab) and "user". Owners and admins count as admin; everyone but a plain user gets Telegram."""

from __future__ import annotations

import hashlib
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

LOGIN_TTL = 15 * 60
SESSION_TTL = 30 * 24 * 3600
DEMO_TTL = 24 * 3600
LINK_TTL = 10 * 60
SEEN_EVERY = 60
ONLINE_S = 3 * 60  # seen this recently = on the site now (open pages call the API every minute)
# Plain addresses only: letters, digits and . _ % + - before the @, a dotted domain after it. No spaces, quotes, angle
# brackets, commas or line breaks, so an address can't smuggle extra recipients, headers or markup into the email.
EMAIL = re.compile(r"^[a-z0-9._%+-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$")
ROLES = ("user", "premium", "admin")
# (event kind, key column, max count, window seconds)
LIMITS = {
    "login_email": [("email", 3, 15 * 60), ("ip", 10, 3600)],
    "tg_link": [("user_id", 5, 3600)],
    "tg_sent": [("user_id", 100, 24 * 3600)],
    "sleeper_sync": [("user_id", 30, 3600)],
    "demo": [("user_id", 500, 3600)],          # demo sign-ins, all visitors together (one shared demo account)
    "sleeper_find": [("user_id", 20, 3600)],   # Home's "find my leagues" and "whose team is this name": 2-3 Sleeper calls each   # each sync refetches from Sleeper; the season one empties the shared cache
}
PALETTES = Path(__file__).resolve().parents[2] / "frontend" / "src" / "palettes.json"
UI_COLORS = tuple(name.lower() for name in json.loads(PALETTES.read_text(encoding="utf-8")))
UI_DEFAULTS = {"nicknames": True, "theme": "courtside", "color": "cobalt",
               "side_collapsed": False, "timezone": ""}   # display settings, per account (Settings > Appearance, Time zone); timezone "": the device's
EVENT_KEEP_DAYS = 90
CONTACT_KEEP_S = 24 * 3600
TERMS_VERSION = "2026-12-31"

BANNER_SEEN = "SELECT COUNT(*) FROM users x WHERE x.banner_seen_at >= b.at AND (b.user_id IS NULL OR x.id = b.user_id)"

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, created_at REAL NOT NULL,
  last_seen REAL, prefs TEXT, tg_chat_id INTEGER UNIQUE, tg_name TEXT);
CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, kind TEXT NOT NULL, email TEXT, user_id INTEGER, expires REAL NOT NULL);
CREATE TABLE IF NOT EXISTS leagues (league_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events (at REAL NOT NULL, kind TEXT NOT NULL, user_id INTEGER, email TEXT, ip TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS ai_calls (at REAL NOT NULL, kind TEXT NOT NULL, model TEXT NOT NULL, ok INTEGER NOT NULL,
  cached INTEGER NOT NULL, fresh INTEGER NOT NULL, output INTEGER NOT NULL, cost REAL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS banners (id INTEGER PRIMARY KEY, at REAL NOT NULL, text TEXT NOT NULL, user_id INTEGER);
CREATE INDEX IF NOT EXISTS events_kind_at ON events (kind, at);
CREATE INDEX IF NOT EXISTS ai_calls_at ON ai_calls (at);
CREATE INDEX IF NOT EXISTS leagues_user ON leagues (user_id);
"""


class RateLimited(Exception):
    """Too many requests of one kind in the window."""


def _hash(token: str) -> str:
    """The stored form of a token."""
    return hashlib.sha256(token.encode()).hexdigest()


def admin_emails() -> set[str]:
    """The admin emails from ADMIN_EMAILS, lower-cased."""
    return {e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()}


def role_of(email: str, role: str | None) -> str:
    """An account's type: owner (in ADMIN_EMAILS), else its saved role (user when unknown)."""
    return "owner" if email in admin_emails() else (role if role in ROLES else "user")


def normalize_email(email: str) -> str:
    """The email lower-cased and trimmed; ValueError when it doesn't look like one."""
    email = (email or "").strip().lower()
    if len(email) > 254 or not EMAIL.match(email):
        raise ValueError("Enter a valid email address")
    return email


class Accounts:
    """The accounts database. One connection shared across threads behind a lock (sqlite3 serializes writes anyway)."""

    def __init__(self, path: Path | str) -> None:
        """Open (and create) the database at `path`; ":memory:" for tests."""
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self._db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        with self._lock:
            self._db.execute("PRAGMA journal_mode=WAL")
            self._db.executescript(SCHEMA)
            cols = {r[1] for r in self._db.execute("PRAGMA table_info(users)")}
            for col, ddl in (("role", "TEXT NOT NULL DEFAULT 'user'"), ("ui", "TEXT"),
                             ("banner_seen", "INTEGER NOT NULL DEFAULT 0"), ("terms_version", "TEXT"), ("terms_at", "REAL")):
                if col not in cols:
                    self._db.execute(f"ALTER TABLE users ADD COLUMN {col} {ddl}")
            if "banner_seen_at" not in cols:
                self._db.execute("ALTER TABLE users ADD COLUMN banner_seen_at REAL NOT NULL DEFAULT 0")
                self._db.execute("UPDATE users SET banner_seen_at = COALESCE((SELECT MAX(at) FROM banners WHERE id <= banner_seen), 0)")
            banner_cols = {r[1] for r in self._db.execute("PRAGMA table_info(banners)")}
            for col, ddl in (("ended_at", "REAL"), ("ended_by", "TEXT"), ("dismissed", "INTEGER")):
                if col not in banner_cols:
                    self._db.execute(f"ALTER TABLE banners ADD COLUMN {col} {ddl}")
            if "text" not in {r[1] for r in self._db.execute("PRAGMA table_info(events)")}:
                self._db.execute("ALTER TABLE events ADD COLUMN text TEXT")
            if "league_id" not in {r[1] for r in self._db.execute("PRAGMA table_info(tokens)")}:
                self._db.execute("ALTER TABLE tokens ADD COLUMN league_id TEXT")

    def _q(self, sql: str, *args) -> list[sqlite3.Row]:
        """Run one statement and return its rows."""
        with self._lock:
            return self._db.execute(sql, args).fetchall()

    def _one(self, sql: str, *args):
        """The first column of the first row, or None."""
        rows = self._q(sql, *args)
        return rows[0][0] if rows else None

    # --- usage events and rate limits ---

    def log(self, kind: str, user_id: int | None = None, email: str | None = None, ip: str | None = None, text: str | None = None) -> None:
        """Record one usage event (the admin stats and the rate limits count these); `text` is a sent Telegram message."""
        self._q("INSERT INTO events (at, kind, user_id, email, ip, text) VALUES (?, ?, ?, ?, ?, ?)", time.time(), kind, user_id, email, ip, text)

    def check_limit(self, kind: str, **keys) -> None:
        """RateLimited when an event of `kind` would go over one of its LIMITS for the given keys (email / ip / user_id)."""
        for col, cap, window in LIMITS.get(kind, []):
            if keys.get(col) is None:
                continue
            n = self._one(f"SELECT COUNT(*) FROM events WHERE kind = ? AND {col} = ? AND at > ?", kind, keys[col], time.time() - window)
            if n >= cap:
                raise RateLimited(f"Too many requests, try again in {window // 60} minutes")

    def prune(self, keep_days: int = EVENT_KEEP_DAYS) -> int:
        n = len(self._q("DELETE FROM events WHERE at < ? RETURNING at", time.time() - keep_days * 86400))
        self._q("UPDATE events SET ip = NULL, email = NULL WHERE at < ? AND (ip IS NOT NULL OR email IS NOT NULL)", time.time() - CONTACT_KEEP_S)
        self._q("DELETE FROM tokens WHERE expires < ?", time.time())
        return n

    def delete_user(self, user_id: int) -> list[str]:
        """Erase an account: its sessions and tokens, usage events (IPs included), league ownership and the user row.
        Returns the ids of the leagues it owned (the caller deletes their files first)."""
        user = self.user(user_id)
        if user is None:
            raise LookupError(user_id)
        leagues = self.owned(user_id)
        self._q("DELETE FROM tokens WHERE user_id = ? OR email = ?", user_id, user["email"])
        self._q("DELETE FROM events WHERE user_id = ? OR email = ?", user_id, user["email"])
        self._q("DELETE FROM leagues WHERE user_id = ?", user_id)
        self._q("DELETE FROM banners WHERE user_id = ?", user_id)
        self._q("DELETE FROM users WHERE id = ?", user_id)
        self._end_dismissed_banners()
        return leagues

    # --- login and sessions ---

    def request_login(self, email: str, ip: str | None) -> str:
        """A single-use login token for `email` (valid LOGIN_TTL); RateLimited past 3 per email per 15 min or 10 per IP per hour."""
        email = normalize_email(email)
        self.check_limit("login_email", email=email, ip=ip)
        token = secrets.token_urlsafe(32)
        self._q("INSERT INTO tokens (hash, kind, email, expires) VALUES (?, 'login', ?, ?)", _hash(token), email, time.time() + LOGIN_TTL)
        self.log("login_email", email=email, ip=ip)
        return token

    def verify_login(self, token: str) -> tuple[str, dict] | None:
        """Use a login token: (session token, user), creating the user on first sign-in; None when unknown, used or expired."""
        h = _hash(token or "")
        rows = self._q("DELETE FROM tokens WHERE hash = ? AND kind = 'login' RETURNING email, expires", h)
        if not rows or rows[0]["expires"] < time.time():
            return None
        email = rows[0]["email"]
        now = time.time()
        new = self._one("SELECT id FROM users WHERE email = ?", email) is None
        if new:
            self._q("INSERT INTO users (email, created_at, last_seen, ui) VALUES (?, ?, ?, ?)", email, now, now, json.dumps(UI_DEFAULTS))
        self._q("UPDATE users SET terms_version = ?, terms_at = ? WHERE email = ?", TERMS_VERSION, now, email)
        user = self.user_by_email(email)
        session = secrets.token_urlsafe(32)
        self._q("INSERT INTO tokens (hash, kind, user_id, expires) VALUES (?, 'session', ?, ?)", _hash(session), user["id"], now + SESSION_TTL)
        self.log("signup" if new else "login", user_id=user["id"])
        self._q("DELETE FROM tokens WHERE expires < ?", now)
        return session, user

    def demo_session(self, email: str) -> tuple[str, dict]:
        """(session token, user) for the shared read-only demo account `email`, created on first use with player nicknames
        off; RateLimited past LIMITS["demo"]. Demo sessions last DEMO_TTL."""
        now = time.time()
        self._q("INSERT OR IGNORE INTO users (email, created_at, last_seen, ui) VALUES (?, ?, ?, ?)", email, now, now,
                json.dumps({**UI_DEFAULTS, "nicknames": False}))
        user = self.user_by_email(email)
        self.check_limit("demo", user_id=user["id"])
        self.log("demo", user_id=user["id"])
        session = secrets.token_urlsafe(32)
        self._q("INSERT INTO tokens (hash, kind, user_id, expires) VALUES (?, 'session', ?, ?)", _hash(session), user["id"], now + DEMO_TTL)
        self._q("DELETE FROM tokens WHERE expires < ?", now)
        return session, user

    def user_for_session(self, session: str | None) -> dict | None:
        """The signed-in user for a session token (last_seen refreshed at most once a minute), or None."""
        if not session:
            return None
        rows = self._q("SELECT u.* FROM tokens t JOIN users u ON u.id = t.user_id WHERE t.hash = ? AND t.kind = 'session' AND t.expires > ?",
                       _hash(session), time.time())
        if not rows:
            return None
        user = self._user(rows[0])
        if (user["last_seen"] or 0) < time.time() - SEEN_EVERY:
            self._q("UPDATE users SET last_seen = ? WHERE id = ?", time.time(), user["id"])
        return user

    def telegram_recipients(self) -> list[dict]:
        """Users with a linked Telegram chat whose account type includes Telegram (premium and up)."""
        return [u for u in (self._user(r) for r in self._q("SELECT * FROM users WHERE tg_chat_id IS NOT NULL ORDER BY email")) if u["telegram"]]

    def logout(self, session: str | None) -> None:
        """End a session."""
        self._q("DELETE FROM tokens WHERE hash = ? AND kind = 'session'", _hash(session or ""))

    def _user(self, row: sqlite3.Row) -> dict:
        """A users row as a dict with its account type (`kind`: owner / admin / premium / user), `admin` (owner or admin)
        and `telegram` (may get Telegram alerts: anyone but a plain user)."""
        kind = role_of(row["email"], row["role"])
        return {**dict(row), "kind": kind, "admin": kind in ("owner", "admin"), "telegram": kind != "user"}

    def set_role(self, user_id: int, role: str) -> dict:
        """Set a user's type: user, premium or admin (ValueError for an owner, who is set in ADMIN_EMAILS, or an unknown
        role). Becoming a plain user removes the Telegram link, since alerts are for premium and up."""
        if role not in ROLES:
            raise ValueError(f"role must be one of {', '.join(ROLES)}")
        user = self.user(user_id)
        if user is None:
            raise LookupError(user_id)
        if user["kind"] == "owner":
            raise ValueError("An owner's type can't be changed here")
        self._q("UPDATE users SET role = ? WHERE id = ?", role, user_id)
        if role == "user":
            self.unlink_user(user_id)
        return self.user(user_id)

    def user(self, user_id: int) -> dict | None:
        """A user by id."""
        rows = self._q("SELECT * FROM users WHERE id = ?", user_id)
        return self._user(rows[0]) if rows else None

    def user_by_email(self, email: str) -> dict | None:
        """A user by email."""
        rows = self._q("SELECT * FROM users WHERE email = ?", email)
        return self._user(rows[0]) if rows else None

    # --- league ownership ---

    def owner(self, league_id: str) -> int | None:
        """The user who owns a league, or None."""
        return self._one("SELECT user_id FROM leagues WHERE league_id = ?", league_id)

    def own(self, league_id: str, user_id: int) -> None:
        """Make `user_id` the owner of a league."""
        self._q("INSERT OR REPLACE INTO leagues (league_id, user_id) VALUES (?, ?)", league_id, user_id)

    def disown(self, league_id: str) -> None:
        """Forget a league's owner (the league was deleted)."""
        self._q("DELETE FROM leagues WHERE league_id = ?", league_id)

    def owned(self, user_id: int) -> list[str]:
        """The ids of the leagues a user owns, sorted."""
        return [r[0] for r in self._q("SELECT league_id FROM leagues WHERE user_id = ? ORDER BY league_id", user_id)]

    def claim_unowned(self, league_ids: list[str], user_id: int) -> list[str]:
        """Give every league in `league_ids` that has no owner to `user_id` (the single-user data from before accounts)."""
        claimed = [lid for lid in league_ids if self.owner(lid) is None]
        for lid in claimed:
            self.own(lid, user_id)
        return claimed

    # --- notification settings and Telegram ---

    def prefs(self, user_id: int) -> dict:
        """A user's saved notification settings (raw; the caller fills defaults)."""
        raw = self._one("SELECT prefs FROM users WHERE id = ?", user_id)
        return json.loads(raw) if raw else {}

    def set_prefs(self, user_id: int, prefs: dict) -> None:
        """Save a user's notification settings."""
        self._q("UPDATE users SET prefs = ? WHERE id = ?", json.dumps(prefs), user_id)

    def ui(self, user_id: int) -> dict:
        """A user's saved display settings (Settings > Appearance), with defaults: every option on."""
        raw = self._one("SELECT ui FROM users WHERE id = ?", user_id)
        return {**UI_DEFAULTS, **(json.loads(raw) if raw else {})}

    def set_ui(self, user_id: int, ui: dict) -> dict:
        """Save a user's display settings; returns them."""
        ui = {k: type(v)(ui.get(k, v)) for k, v in UI_DEFAULTS.items()}
        self._q("UPDATE users SET ui = ? WHERE id = ?", json.dumps(ui), user_id)
        return ui

    def link_token(self, user_id: int) -> str:
        """A single-use Telegram link token for the bot's /start (valid LINK_TTL); RateLimited past 5 an hour."""
        self.check_limit("tg_link", user_id=user_id)
        token = secrets.token_urlsafe(24)
        self._q("INSERT INTO tokens (hash, kind, user_id, expires) VALUES (?, 'link', ?, ?)", _hash(token), user_id, time.time() + LINK_TTL)
        self.log("tg_link", user_id=user_id)
        return token

    def consume_link(self, token: str, chat_id: int, name: str | None) -> dict | None:
        """Link the Telegram chat that sent /start <token> to the token's user (moving it off any other account); None when
        the token is unknown, used or expired. Only the person holding that Telegram account can send from its chat, so
        nobody can link a chat that isn't theirs."""
        rows = self._q("DELETE FROM tokens WHERE hash = ? AND kind = 'link' RETURNING user_id, expires", _hash(token or ""))
        if not rows or rows[0]["expires"] < time.time():
            return None
        uid = rows[0]["user_id"]
        self._q("UPDATE users SET tg_chat_id = NULL, tg_name = NULL WHERE tg_chat_id = ?", chat_id)
        self._q("UPDATE users SET tg_chat_id = ?, tg_name = ? WHERE id = ?", chat_id, name, uid)
        self.log("tg_linked", user_id=uid)
        return self.user(uid)

    def unlink_chat(self, chat_id: int) -> int | None:
        """Unlink a Telegram chat (/stop, or the bot was blocked); the user it was linked to, or None."""
        uid = self._one("SELECT id FROM users WHERE tg_chat_id = ?", chat_id)
        self._q("UPDATE users SET tg_chat_id = NULL, tg_name = NULL WHERE tg_chat_id = ?", chat_id)
        return uid

    def user_id_for_chat(self, chat_id: int) -> int | None:
        """The user a Telegram chat is linked to, or None."""
        return self._one("SELECT id FROM users WHERE tg_chat_id = ?", chat_id)

    def unlink_user(self, user_id: int) -> None:
        """Unlink a user's Telegram chat (from Settings)."""
        self._q("UPDATE users SET tg_chat_id = NULL, tg_name = NULL WHERE id = ?", user_id)

    def unlink_all(self) -> int:
        """Unlink every Telegram chat (the bot changed: a new bot can't message chats that never started it); how many."""
        n = self._one("SELECT COUNT(*) FROM users WHERE tg_chat_id IS NOT NULL")
        self._q("UPDATE users SET tg_chat_id = NULL, tg_name = NULL")
        return int(n or 0)

    # --- phone widget links ---

    def widget_link(self, user_id: int, league_id: str) -> str:
        """A new private widget link secret for one of the user's leagues; the old one, if any, stops working. Kept until
        turned off (or the account is deleted)."""
        self.widget_off(user_id, league_id)
        secret = secrets.token_urlsafe(32)
        self._q("INSERT INTO tokens (hash, kind, user_id, league_id, expires) VALUES (?, ?, ?, ?, ?)",
                _hash(secret), "widget", user_id, league_id, float("inf"))
        return secret

    def widget_off(self, user_id: int, league_id: str) -> None:
        """Turn off the user's widget links for a league, those once made with lock buttons (widget_rw) too."""
        self._q("DELETE FROM tokens WHERE kind IN ('widget', 'widget_rw', 'widget_answer') AND user_id = ? AND league_id = ?", user_id, league_id)

    def widget_on(self, user_id: int, league_id: str) -> bool:
        """Whether the user has a widget link for a league."""
        return self._one("SELECT 1 FROM tokens WHERE kind IN ('widget', 'widget_rw') AND user_id = ? AND league_id = ?", user_id, league_id) is not None

    def _widget_row(self, secret: str, *kinds: str) -> sqlite3.Row | None:
        """The token row of a widget secret of one of `kinds`; a league the user no longer owns counts as none."""
        rows = self._q("SELECT kind, user_id, league_id FROM tokens WHERE hash = ?", _hash(secret or ""))
        return rows[0] if rows and rows[0]["kind"] in kinds and self.owner(rows[0]["league_id"]) == rows[0]["user_id"] else None

    def widget_for(self, secret: str) -> tuple[int, str] | None:
        """(user id, league id) of a widget link secret, or None. widget_rw: a link once made with lock buttons, now read-only."""
        row = self._widget_row(secret, "widget", "widget_rw")
        return row and (row["user_id"], row["league_id"])

    # --- server settings (admin) ---

    def setting(self, key: str) -> str | None:
        """A server setting, None when never set."""
        return self._one("SELECT value FROM settings WHERE key = ?", key)

    def set_setting(self, key: str, value: str) -> None:
        """Save a server setting."""
        self._q("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", key, value)

    # --- DeepSeek usage ---

    def log_ai_call(self, kind: str, model: str, ok: bool, cached: int, fresh: int, output: int, cost: float | None) -> None:
        self._q("INSERT INTO ai_calls (at, kind, model, ok, cached, fresh, output, cost) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                time.time(), kind, model, int(ok), cached, fresh, output, cost)

    def ai_usage(self) -> dict:
        eastern = ZoneInfo("America/New_York")
        today = datetime.now(eastern).replace(hour=0, minute=0, second=0, microsecond=0)
        sums = """COUNT(*) requests, COALESCE(SUM(NOT ok), 0) failed, COALESCE(SUM(cached), 0) cached, COALESCE(SUM(fresh), 0) fresh,
                  COALESCE(SUM(output), 0) output, COALESCE(SUM(cost), 0) cost"""

        def since(days_back: int | None) -> dict:
            start = 0.0 if days_back is None else (today - timedelta(days=days_back)).timestamp()
            return dict(self._q(f"SELECT {sums} FROM ai_calls WHERE at >= ?", start)[0])

        days = [(today - timedelta(days=k)).date().isoformat() for k in range(13, -1, -1)]
        by_day = {d: {"day": d, "n": 0, "cost": 0.0} for d in days}
        for r in self._q("SELECT at, cost FROM ai_calls WHERE at >= ?", (today - timedelta(days=13)).timestamp()):
            row = by_day.get(datetime.fromtimestamp(r["at"], eastern).date().isoformat())
            if row:
                row["n"] += 1
                row["cost"] += r["cost"] or 0
        return {
            "since": self._one("SELECT MIN(at) FROM ai_calls"),
            "today": since(0), "week": since(6), "month": since(29), "all": since(None),
            "by_day": list(by_day.values()),
            "by_kind": [dict(r) for r in self._q(f"SELECT kind, {sums} FROM ai_calls WHERE at >= ? GROUP BY kind ORDER BY cost DESC, requests DESC",
                                                 (today - timedelta(days=29)).timestamp())],
            "recent": [dict(r) for r in self._q("SELECT at, kind, model, ok, cached, fresh, output, cost FROM ai_calls ORDER BY at DESC LIMIT 20")],
        }

    # --- admin stats ---

    def add_banners(self, text: str, user_ids: list[int] | None = None, at: float | None = None) -> list[int]:
        """Post a site banner to everyone (user_ids None) or to each of the users, shown from `at` (now without one); the
        new ids. One post shares one `at`, which is how the admin list groups it and takes it down together."""
        at = time.time() if at is None else at
        with self._lock:
            return [self._db.execute("INSERT INTO banners (at, text, user_id) VALUES (?, ?, ?)", (at, text, uid)).lastrowid
                    for uid in (user_ids or [None])]

    def banner_for(self, user_id: int) -> dict | None:
        """The latest banner already showing for this user (to everyone or to them) that they haven't dismissed, else None.
        Dismissing it also hides the ones shown before it: only the latest word counts."""
        rows = self._q("""SELECT b.id, b.at, b.text FROM banners b, users u WHERE u.id = ? AND b.at > u.banner_seen_at AND b.at <= ? AND b.ended_at IS NULL
                          AND (b.user_id IS NULL OR b.user_id = u.id) ORDER BY b.at DESC, b.id DESC LIMIT 1""", user_id, time.time())
        return dict(rows[0]) if rows else None

    def dismiss_banner(self, user_id: int, banner_id: int) -> None:
        """Hide this banner (and every one shown before it) for the user; only a banner meant for them that is already
        showing, so a made-up or scheduled id can't silence banners they haven't seen."""
        self._q("""UPDATE users SET banner_seen_at = MAX(banner_seen_at, COALESCE((SELECT at FROM banners WHERE id = ?
                   AND at <= ? AND (user_id IS NULL OR user_id = ?)), 0)) WHERE id = ?""", banner_id, time.time(), user_id, user_id)
        self._end_dismissed_banners()

    def banners(self, ended: bool = False, limit: int = 50) -> list[dict]:
        """Banner posts for the admin panel, last to show first: the scheduled and showing ones, or with `ended` the history.
        Each has its text, when it shows, whether it is still scheduled, whether it went to everyone, how many users it was
        addressed to (and the address when just one), how many dismissed it, and when and why it ended."""
        seen = "b.dismissed" if ended else f"({BANNER_SEEN})"
        return [dict(r) for r in self._q(f"""SELECT MIN(b.id) AS id, b.at, b.text, b.at > ? AS scheduled, b.user_id IS NULL AS everyone,
                                              COUNT(*) AS recipients, MIN(u.email) AS to_email, SUM({seen}) AS dismissed,
                                              MAX(b.ended_at) AS ended_at, MAX(b.ended_by) AS ended_by
                                            FROM banners b LEFT JOIN users u ON u.id = b.user_id
                                            WHERE b.ended_at IS {"NOT" if ended else ""} NULL
                                            GROUP BY b.at, b.text, b.user_id IS NULL ORDER BY b.at DESC, id DESC LIMIT ?""", time.time(), limit)]

    def _end_banner(self, at: float, text: str, by: str) -> None:
        self._q(f"UPDATE banners AS b SET ended_at = ?, ended_by = ?, dismissed = ({BANNER_SEEN}) WHERE at = ? AND text = ? AND ended_at IS NULL",
                time.time(), by, at, text)

    def _end_dismissed_banners(self) -> None:
        for r in self._q("""SELECT at, text FROM banners b WHERE ended_at IS NULL AND at <= ? GROUP BY at, text
                            HAVING SUM((SELECT COUNT(*) FROM users x WHERE x.banner_seen_at < b.at
                                        AND (x.id = b.user_id OR (b.user_id IS NULL AND x.email NOT LIKE '%.invalid')))) = 0""", time.time()):
            self._end_banner(r["at"], r["text"], "everyone")

    def sent_messages(self, user_id: int, limit: int = 50) -> list[dict]:
        """The latest Telegram messages sent to one user, newest first (text is None for ones sent before it was kept)."""
        return [dict(r) for r in self._q("SELECT at, text FROM events WHERE kind = 'tg_sent' AND user_id = ? ORDER BY at DESC LIMIT ?",
                                         user_id, limit)]

    def delete_banner(self, banner_id: int) -> None:
        """Take a banner post down for everyone it went to: one that has shown moves to the history, a scheduled one is gone."""
        for r in self._q("SELECT at, text FROM banners WHERE id = ?", banner_id):
            self._q("DELETE FROM banners WHERE at = ? AND text = ? AND at > ?", r["at"], r["text"], time.time())
            self._end_banner(r["at"], r["text"], "admin")

    def find_users(self, q: str, telegram_only: bool = False, limit: int = 20) -> list[dict]:
        """Accounts whose email or Telegram name contains `q` (any case), by email; telegram_only keeps the ones a
        Telegram message can reach. For the admin's recipient search."""
        rows = self._q("""SELECT * FROM users WHERE (instr(lower(email), lower(?)) > 0 OR instr(lower(COALESCE(tg_name, '')), lower(?)) > 0)
                          AND (? = 0 OR tg_chat_id IS NOT NULL) ORDER BY email""", q, q, int(telegram_only))
        found = (self._user(r) for r in rows)
        return [{"id": u["id"], "email": u["email"], "tg_name": u["tg_name"]} for u in found if u["telegram"] or not telegram_only][:limit]

    def stats(self) -> dict:
        """Counts for the admin panel: users, activity, leagues, Telegram, sign-ins and pushes, by_day (sign-ins,
        sign-ups, demo visits and alerts on each of the last 14 days, US Eastern) and the 100 most recently seen users."""
        now, day = time.time(), 24 * 3600
        kinds = [role_of(r["email"], r["role"]) for r in self._q("SELECT email, role FROM users")]

        def count(sql: str, *args) -> int:
            """A COUNT(*) query's number."""
            return int(self._one(sql, *args) or 0)

        def events(kind: str, since: float) -> int:
            """How many events of a kind since a time."""
            return count("SELECT COUNT(*) FROM events WHERE kind = ? AND at > ?", kind, since)

        eastern = ZoneInfo("America/New_York")
        today = datetime.now(eastern).replace(hour=0, minute=0, second=0, microsecond=0)
        days = [(today - timedelta(days=k)).date().isoformat() for k in range(13, -1, -1)]
        logged = Counter((r["kind"], datetime.fromtimestamp(r["at"], eastern).date().isoformat())
                         for r in self._q("SELECT kind, at FROM events WHERE at > ? AND kind IN ('login', 'signup', 'demo', 'tg_sent')", now - 15 * day))

        def daily(*kinds: str) -> list[dict]:
            """Events of these kinds on each of the 14 days."""
            return [{"day": d, "n": sum(logged[k, d] for k in kinds)} for d in days]

        recent = self._q("""SELECT u.id, u.email, u.role, u.created_at, u.last_seen, u.tg_chat_id IS NOT NULL tg,
                                   u.tg_name, GROUP_CONCAT(l.league_id) leagues,
                                   (SELECT COUNT(*) FROM events e WHERE e.kind = 'tg_sent' AND e.user_id = u.id AND e.at > ?) sent_7d,
                                   (SELECT MAX(at) FROM events e WHERE e.kind = 'tg_sent' AND e.user_id = u.id) last_sent
                            FROM users u LEFT JOIN leagues l ON l.user_id = u.id GROUP BY u.id ORDER BY u.last_seen DESC LIMIT 100""",
                         now - 7 * day)
        return {
            "users": count("SELECT COUNT(*) FROM users"),
            "admins": sum(k in ("owner", "admin") for k in kinds),
            "premium": sum(k == "premium" for k in kinds),
            "new_7d": count("SELECT COUNT(*) FROM users WHERE created_at > ?", now - 7 * day),
            "online": count("SELECT COUNT(*) FROM users WHERE last_seen > ?", now - ONLINE_S),
            "active_24h": count("SELECT COUNT(*) FROM users WHERE last_seen > ?", now - day),
            "active_7d": count("SELECT COUNT(*) FROM users WHERE last_seen > ?", now - 7 * day),
            "leagues": count("SELECT COUNT(*) FROM leagues"),
            "telegram_linked": count("SELECT COUNT(*) FROM users WHERE tg_chat_id IS NOT NULL"),
            "sent_24h": events("tg_sent", now - day),
            "sent_7d": events("tg_sent", now - 7 * day),
            "logins_24h": events("login", now - day) + events("signup", now - day),
            "login_emails_24h": events("login_email", now - day),
            "by_day": {"logins": daily("login", "signup"), "signups": daily("signup"), "demos": daily("demo"), "alerts": daily("tg_sent")},
            "recent": [{"id": r["id"], "email": r["email"], "created_at": r["created_at"], "last_seen": r["last_seen"],
                        "telegram": bool(r["tg"]), "tg_name": r["tg_name"], "sent_7d": r["sent_7d"], "last_sent": r["last_sent"],
                        "leagues": sorted((r["leagues"] or "").split(",")) if r["leagues"] else [], "role": role_of(r["email"], r["role"]),
                        "online": (r["last_seen"] or 0) > now - ONLINE_S}
                       for r in recent],
        }
