"""Sign-in by emailed magic link (Resend), the session cookie, and the access checks every API route goes through (P39).

The emailed link opens the app at /?login=<token> and the page POSTs the token to /api/auth/verify: a GET would let a mail
scanner that follows links use up the token. Without RESEND_API_KEY the link is logged instead of sent (local dev).

Env: RESEND_API_KEY, MAIL_FROM (a sender on a domain verified in Resend), APP_URL (where the link points, default
http://localhost:5173), ADMIN_EMAILS (comma-separated), DEMO_LEAGUE_ID (the league the read-only demo shows; no demo without it)."""

from __future__ import annotations

import json
import logging
import os
import time
from typing import Literal
from zoneinfo import ZoneInfo

import requests
from fastapi import APIRouter, Depends, HTTPException, Path, Query, Request, Response, status
from pydantic import AwareDatetime, BaseModel, Field, field_validator, model_validator

from .accounts import DEMO_TTL, SESSION_TTL, UI_COLORS, UI_DEFAULTS, RateLimited
from .core.api.deps import get_state

log = logging.getLogger(__name__)
COOKIE = "session"
RESEND = "https://api.resend.com/emails"
DEMO_EMAIL = "demo@demo.invalid"   # .invalid can't be a real address, so nobody can sign in as the demo by email

router = APIRouter(prefix="/auth", tags=["auth"])


def app_url() -> str:
    """The app's public address, no trailing slash."""
    return os.environ.get("APP_URL", "http://localhost:5173").rstrip("/")


def client_ip(request: Request) -> str | None:
    """The caller's IP (uvicorn resolves X-Forwarded-For from a trusted proxy into request.client)."""
    return request.client.host if request.client else None


def send_login_email(email: str, link: str) -> None:
    """Email the sign-in link through Resend; log it when RESEND_API_KEY isn't set. Raises on a Resend error."""
    key = os.environ.get("RESEND_API_KEY")
    if not key:
        log.warning("RESEND_API_KEY not set; sign-in link for %s: %s", email, link)
        return
    text = (f"Sign in to NBA Fantasy:\n\n{link}\n\nThe link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.\n\n"
            f"We only email you when someone asks for a sign-in link. Privacy policy: {app_url()}/privacy")
    html = (f'<p>Sign in to NBA Fantasy:</p><p><a href="{link}">Sign in</a></p>'
            "<p>The link works once and expires in 15 minutes. If you didn't ask for it, ignore this email.</p>"
            f'<p>We only email you when someone asks for a sign-in link. <a href="{app_url()}/privacy">Privacy policy</a></p>')
    r = requests.post(RESEND, headers={"Authorization": f"Bearer {key}"}, timeout=10,
                      json={"from": os.environ.get("MAIL_FROM", "NBA Fantasy <onboarding@resend.dev>"), "to": [email],
                            "subject": "Your NBA Fantasy sign-in link", "text": text, "html": html})
    r.raise_for_status()


def demo_league() -> str | None:
    """The league the demo account shows (DEMO_LEAGUE_ID), or None when the server has no demo."""
    return os.environ.get("DEMO_LEAGUE_ID") or None


def is_demo(user: dict) -> bool:
    """Whether this is the shared read-only demo account."""
    return user["email"] == DEMO_EMAIL


def current_user(request: Request) -> dict:
    """The signed-in user (401 otherwise). A route with a `league_id` (path or query) also needs the user to own that
    league: someone else's league is a 404, the same as one that doesn't exist."""
    accounts = get_state(request).accounts
    user = accounts.user_for_session(request.cookies.get(COOKIE))
    if user is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sign in first")
    lid = request.path_params.get("league_id") or request.query_params.get("league_id")
    if is_demo(user):   # the demo sees only DEMO_LEAGUE_ID, and changes nothing
        if request.method not in ("GET", "HEAD"):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You can't change anything in the demo")
        if lid and lid != demo_league():
            raise HTTPException(status.HTTP_404_NOT_FOUND, "This league isn't in your account")
    elif lid and accounts.owner(lid) != user["id"]:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "This league isn't in your account")
    request.state.user = user
    return user


def require_telegram(user: dict = Depends(current_user)) -> dict:
    """The signed-in user when their account type includes Telegram alerts (premium, admin, owner); 403 otherwise."""
    if not user["telegram"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Telegram alerts come with a premium account")
    return user


def limited(kind: str):
    """A route dependency that counts one `kind` event for the signed-in user and answers 429 past its LIMITS."""
    def check(request: Request, user: dict = Depends(current_user)) -> None:
        """Refuse past the limit, else record the use."""
        accounts = get_state(request).accounts
        try:
            accounts.check_limit(kind, user_id=user["id"])
        except RateLimited as exc:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc)) from exc
        accounts.log(kind, user_id=user["id"])
    return check


def require_admin(user: dict = Depends(current_user)) -> dict:
    """The signed-in user when they are an admin; 403 otherwise."""
    if not user["admin"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admins only")
    return user


class LoginIn(BaseModel):
    """POST /auth/login body."""
    email: str
    agreed: bool = False


class VerifyIn(BaseModel):
    """POST /auth/verify body."""
    token: str


@router.post("/login")
def login(body: LoginIn, request: Request) -> dict:
    """Email a sign-in link. The answer is the same whether or not the email has an account."""
    accounts = get_state(request).accounts
    if not body.agreed:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Confirm your age and agree to the terms first")
    try:
        token = accounts.request_login(body.email, client_ip(request))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    except RateLimited as exc:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc)) from exc
    try:
        send_login_email(body.email.strip().lower(), f"{app_url()}/?login={token}")
    except requests.RequestException as exc:
        log.warning("login email failed: %s", exc)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Couldn't send the email, try again") from exc
    return {"sent": True}


@router.post("/verify")
def verify(body: VerifyIn, request: Request, response: Response) -> dict:
    """Trade a sign-in token for a session cookie. An owner's sign-in also takes over the leagues that have no owner (the
    data from before accounts)."""
    state = get_state(request)
    got = state.accounts.verify_login(body.token)
    if got is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "That sign-in link is used or expired. Ask for a new one.")
    session, user = got
    if user["kind"] == "owner":
        claimed = state.accounts.claim_unowned(state.leagues.list_ids(), user["id"])
        if claimed:
            log.info("admin %s took over %s", user["id"], claimed)
    response.set_cookie(COOKIE, session, max_age=SESSION_TTL, httponly=True, samesite="lax",
                        secure=app_url().startswith("https://"), path="/")
    return me_of(user)


@router.post("/demo")
def demo(request: Request, response: Response) -> dict:
    """Sign in as the shared read-only demo account, which sees the league in DEMO_LEAGUE_ID (404 when the server has none)."""
    state = get_state(request)
    lid = demo_league()
    if not lid or not state.leagues.exists(lid):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "The demo isn't available right now")
    try:
        session, user = state.accounts.demo_session(DEMO_EMAIL)
    except RateLimited as exc:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "The demo is busy, try again later") from exc
    response.set_cookie(COOKIE, session, max_age=DEMO_TTL, httponly=True, samesite="lax",
                        secure=app_url().startswith("https://"), path="/")
    return me_of(user)


@router.post("/logout")
def logout(request: Request, response: Response) -> dict:
    """End the session and clear the cookie."""
    get_state(request).accounts.logout(request.cookies.get(COOKIE))
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


def me_of(user: dict) -> dict:
    """What the frontend needs about the signed-in user."""
    return {"id": user["id"], "email": user["email"], "admin": user["admin"], "telegram": user["telegram"], "kind": user["kind"],
            "ui": get_ui(user), "demo": is_demo(user)}


def known_zone(name: str) -> str:
    """The IANA time zone name when it is a real one; ValueError otherwise."""
    try:
        ZoneInfo(name)
    except Exception as exc:
        raise ValueError(f"unknown time zone {name!r}") from exc
    return name


UI_CHOICES = {
    "theme": ("courtside", "scorebook"),
    "color": UI_COLORS,
}


def with_one_color(ui: dict) -> dict:
    """Settings saved when each theme had its own color: the color of the theme in use becomes the color."""
    old = ui.get(f"{ui.get('theme', UI_DEFAULTS['theme'])}_color")
    return {"color": old, **ui} if old else ui


def get_ui(user: dict) -> dict:
    """The user's display settings from their row, defaults filled in."""
    saved = with_one_color(json.loads(user.get("ui") or "{}"))
    ui = {key: saved.get(key, default) for key, default in UI_DEFAULTS.items()}
    return {key: UI_DEFAULTS[key] if key in UI_CHOICES and value not in UI_CHOICES[key] else value for key, value in ui.items()}


class UiIn(BaseModel):
    """PUT /auth/ui body: the display settings (Settings > Appearance, Time zone)."""
    nicknames: bool = True
    theme: Literal[UI_CHOICES["theme"]] = UI_DEFAULTS["theme"]
    color: Literal[UI_CHOICES["color"]] = UI_DEFAULTS["color"]
    side_collapsed: bool = False
    timezone: str = Field("", max_length=64)   # an IANA name; "" follows the device

    @model_validator(mode="before")
    @classmethod
    def _one_color(cls, data: object) -> object:
        """Accept a page still open from before the themes shared one color."""
        return with_one_color(data) if isinstance(data, dict) else data

    @field_validator("timezone")
    @classmethod
    def _known_zone(cls, v: str) -> str:
        """Refuse a zone the server doesn't know."""
        return v and known_zone(v)


@router.put("/ui")
def set_ui(body: UiIn, request: Request, user: dict = Depends(current_user)) -> dict:
    """Save the signed-in user's display settings on their account."""
    return get_state(request).accounts.set_ui(user["id"], body.model_dump())


@router.get("/me")
def me(user: dict = Depends(current_user)) -> dict:
    """The signed-in user (401 when signed out)."""
    return me_of(user)


@router.get("/banner")
def banner(request: Request, user: dict = Depends(current_user)) -> dict:
    """The site banner an admin posted that this user hasn't dismissed (None when there is none)."""
    return {"banner": get_state(request).accounts.banner_for(user["id"])}


@router.post("/banner/{banner_id}/dismiss")
def dismiss_banner(request: Request, banner_id: int = Path(ge=1, le=2**62), user: dict = Depends(current_user)) -> dict:
    """Hide that banner (and any older one) for this user."""
    get_state(request).accounts.dismiss_banner(user["id"], banner_id)
    return {"banner": None}


class DeleteMeIn(BaseModel):
    """POST /auth/delete body: the account's email, typed again to confirm."""
    email: str = Field(max_length=254)


@router.post("/delete")
def delete_me(body: DeleteMeIn, request: Request, response: Response, user: dict = Depends(current_user)) -> dict:
    """Delete the signed-in account and everything kept for it: its leagues (files, locks, watch lists, exports), sessions,
    usage events and IPs. The email must be typed again; an owner (ADMIN_EMAILS) can't delete itself here. The daily
    backups still hold it until they age out (14 days)."""
    from .core.api.leagues import remove_league

    if body.email.strip().lower() != user["email"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Type your account's email to confirm")
    if user["kind"] == "owner":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An owner account can't be deleted here")
    state = get_state(request)
    for lid in state.accounts.owned(user["id"]):
        remove_league(state, lid)
    state.accounts.delete_user(user["id"])
    response.delete_cookie(COOKIE, path="/")
    log.info("account %s deleted itself", user["id"])
    return {"deleted": True}


admin_router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(require_admin)])


class BotTokenIn(BaseModel):
    """PUT /admin/telegram body: a bot token from @BotFather, or "" to remove the bot."""
    token: str


@admin_router.get("/telegram")
def admin_telegram(request: Request) -> dict:
    """The bot alerts go out from (its @username, never the token), where its token comes from, and how many chats are linked."""
    from . import notify

    state = get_state(request)
    saved = state.accounts.setting(notify.TOKEN_SETTING)
    return {"configured": notify.configured(), "bot": notify.bot_username() if notify.configured() else None,
            "source": "app" if saved else ".env" if notify.configured() else None,
            "linked": state.accounts.stats()["telegram_linked"]}


@admin_router.put("/telegram")
def admin_set_telegram(body: BotTokenIn, request: Request) -> dict:
    """Switch the bot alerts go out from ("" removes it); every linked chat is unlinked when it changes. 400 for a token
    Telegram doesn't accept."""
    from . import notify

    try:
        return notify.set_token(get_state(request).accounts, body.token)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@admin_router.get("/deepseek")
def admin_deepseek(request: Request) -> dict:
    from . import ai, ai_forecast

    configured = ai.configured()
    return {"configured": configured, "model": ai.model_name() if configured else None, "balance": ai.balance() if configured else None,
            "usage": get_state(request).accounts.ai_usage(), "forecasts": ai_forecast.report(get_state(request).store)}


class RoleIn(BaseModel):
    """PUT /admin/users/{id}/role body."""
    role: Literal["user", "premium", "admin"]


@admin_router.put("/users/{user_id}/role")
def admin_set_role(user_id: int, body: RoleIn, request: Request) -> dict:
    """Set a user's type (user, premium or admin). Owners (ADMIN_EMAILS) can't be changed here; 400 for them, 404 for no such user."""
    accounts = get_state(request).accounts
    try:
        user = accounts.set_role(user_id, body.role)
    except LookupError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such user") from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    log.info("%s set %s to %s", request.state.user["id"], user["id"], body.role)
    return {"id": user["id"], "email": user["email"], "role": user["kind"]}


@admin_router.get("/stats")
def admin_stats(request: Request) -> dict:
    """The admin panel's numbers: accounts.stats() plus the size of the player pool and how many leagues are on disk."""
    state = get_state(request)
    stats = state.accounts.stats()
    info = {s["league_id"]: s for s in state.leagues.summaries([lid for u in stats["recent"] for lid in u["leagues"]])}
    for u in stats["recent"]:
        u["leagues"] = [{"id": lid, "name": (info.get(lid) or {}).get("name"), "sleeper_id": (info.get(lid) or {}).get("sleeper_league_id"),
                         "season": (info.get(lid) or {}).get("roster_season"), "username": (info.get(lid) or {}).get("username"),
                         "people": (info.get(lid) or {}).get("people", [])} for lid in u["leagues"]]
    return {**stats, "players": len(state.players), "leagues_on_disk": len(state.leagues.list_ids()),
            **banner_lists(state.accounts),
            "telegram_recipients": len(state.accounts.telegram_recipients())}


def _users_league(request: Request, target: str) -> int:
    """The id of the user a league belongs to, for an admin about to change it. 404 for a league nobody has, 400 for
    an owner's (ADMIN_EMAILS) unless it's the owner asking. The routes call it `target`: current_user refuses a
    `league_id` that isn't the admin's own."""
    accounts = get_state(request).accounts
    user = accounts.user(accounts.owner(target) or 0)
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No user has this league")
    if user["kind"] == "owner" and user["id"] != request.state.user["id"]:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "An owner's leagues can't be changed here")
    return user["id"]


class YouIn(BaseModel):
    """PUT /admin/leagues/{id}/you body."""
    manager_id: str


@admin_router.put("/leagues/{target}/you")
def admin_set_you(target: str, body: YouIn, request: Request) -> dict:
    """Change which of the league's managers its user is (they picked or got the wrong one). 404 for an unknown manager."""
    from .core.api.leagues import patch_manager
    from .core.api.schemas import ManagerPatch

    user_id = _users_league(request, target)
    name = patch_manager(target, body.manager_id, ManagerPatch(is_user=True), get_state(request)).name
    log.info("%s made %s %s in %s", request.state.user["id"], user_id, body.manager_id, target)
    return {"username": name}


@admin_router.delete("/leagues/{target}")
def admin_remove_league(target: str, request: Request) -> dict:
    """Take a league away from its user: their copy of it, lock answers, watched players and exports. Nothing changes in
    Sleeper or for the league's other users, and they can add it again."""
    from .core.api.leagues import remove_league

    user_id = _users_league(request, target)
    remove_league(get_state(request), target)
    log.info("%s removed %s from %s", request.state.user["id"], target, user_id)
    return {"removed": True}


def banner_lists(accounts) -> dict:
    return {"banners": accounts.banners(), "banner_history": accounts.banners(ended=True)}


BANNER_AHEAD_S = 366 * 24 * 3600


class BannerIn(BaseModel):
    """POST /admin/banner body: the text, the users' ids (None = everyone) and when it shows (None = now)."""
    text: str = Field(min_length=1, max_length=500)
    user_ids: list[int] | None = Field(None, min_length=1, max_length=1000)
    show_at: AwareDatetime | None = None


@admin_router.post("/banner")
def admin_post_banner(body: BannerIn, request: Request) -> dict:
    """Post a banner across the top of the site for everyone or the chosen users, until they dismiss it (shown as plain
    text), now or from `show_at`. 400 for a blank text or a time that has passed or is over a year away, 404 (nothing
    posted) for an unknown user."""
    accounts = get_state(request).accounts
    text = body.text.strip()
    if not text:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Write a message first")
    to = None if body.user_ids is None else list(dict.fromkeys(body.user_ids))
    if any(not 0 < uid < 2**62 or accounts.user(uid) is None for uid in to or []):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such user")
    at = body.show_at.timestamp() if body.show_at else None
    if at is not None and not 0 < at - time.time() <= BANNER_AHEAD_S:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Pick a time in the next year")
    ids = accounts.add_banners(text, to, at)
    log.info("%s posted banners %s to %s", request.state.user["id"], ids, body.user_ids or "everyone")
    return {"ids": ids, **banner_lists(accounts)}


@admin_router.get("/users")
def admin_find_users(request: Request, q: str = Query(min_length=1, max_length=100), telegram: bool = False) -> dict:
    """Search accounts by email or Telegram name (first 20); `telegram` keeps only those a message can reach."""
    return {"users": get_state(request).accounts.find_users(q.strip(), telegram)}


@admin_router.get("/sent/{user_id}")
def admin_sent(request: Request, user_id: int = Path(ge=1, le=2**62)) -> dict:
    """The last 50 Telegram messages sent to one user."""
    return {"sent": get_state(request).accounts.sent_messages(user_id)}


@admin_router.delete("/banner/{banner_id}")
def admin_delete_banner(request: Request, banner_id: int = Path(ge=1, le=2**62)) -> dict:
    """Take a banner down for everyone (it moves to the history), or cancel a scheduled one."""
    accounts = get_state(request).accounts
    accounts.delete_banner(banner_id)
    return banner_lists(accounts)


class TelegramMessageIn(BaseModel):
    """POST /admin/telegram/send body: the text, and the users' ids (None = everyone with Telegram linked)."""
    text: str = Field(min_length=1, max_length=2000)
    user_ids: list[int] | None = Field(None, min_length=1, max_length=1000)


@admin_router.post("/telegram/send")
def admin_send_telegram(body: TelegramMessageIn, request: Request) -> dict:
    """Send a message from the bot to the chosen linked users or all of them (sent as plain text, so nothing in it is
    markup). 400 without a bot or a blank text, 404 (nothing sent) when a chosen user has no linked chat."""
    from . import notify

    accounts = get_state(request).accounts
    text = body.text.strip()
    if not notify.configured() or not text:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No bot set" if text else "Write a message first")
    ids = None if body.user_ids is None else set(body.user_ids)
    to = [u for u in accounts.telegram_recipients() if ids is None or u["id"] in ids]
    if ids is not None and len(to) < len(ids):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Someone chosen has no linked Telegram")
    sent = sum(notify.send(text, u["tg_chat_id"], accounts) for u in to)
    log.info("%s sent a Telegram message to %s of %s", request.state.user["id"], sent, len(to))
    return {"sent": sent, "of": len(to)}
