"""The phone widget: today's calls and the matchup as a small JSON at a private link (GET /api/widget/<secret>), for a
Home Screen widget that can't sign in. The secret is the only key: it reads one league's Today calls and nothing else,
is stored as its hash, and Settings makes a new one (the old one stops working) or turns it off. A second sort of link,
made on its own in Settings, also hands the widget an address (`answer_url`, with a secret of its own) that saves lock
answers as the site's three padlock buttons do. The access log shows /api/widget/... instead of the secrets (HideLinks)."""

from __future__ import annotations

import logging
import re
from datetime import datetime, timezone
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from .accounts import RateLimited
from .auth import app_url
from .core.api.deps import _session, get_state

router = APIRouter(prefix="/leagues/{league_id}/widget", tags=["widget"])   # behind sign-in: make, check, turn off
public = APIRouter(tags=["widget"])   # the links themselves
SECRET = re.compile(r"(/api/widget/(?:answer/)?)[^/?\s\"]+")
LOCK_ID = re.compile(r"w(\d{1,2})-lock-([A-Za-z0-9]+)-(\d{4})(\d\d)(\d\d)", re.ASCII)
OTHER_ID = re.compile(r"w(\d{1,2})-(?:swap|gtd|out)-([A-Za-z0-9]+)-(?:[A-Za-z0-9]+-)?\d{8}", re.ASCII)


class HideLinks(logging.Filter):
    """Masks the secret in uvicorn's access log lines."""

    def filter(self, record: logging.LogRecord) -> bool:
        """Rewrite the logged path; never drops a line."""
        if isinstance(record.args, tuple):
            record.args = tuple(SECRET.sub(r"\1...", a) if isinstance(a, str) else a for a in record.args)
        return True


@router.get("")
def widget_status(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Whether this league has a read-only widget link (the link itself is shown only when made)."""
    return {"on": state.accounts.widget_on(request.state.user["id"], league_id)}


@router.post("")
def widget_make(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """A new private read-only link for this league; any older one stops working."""
    return {"url": f"{app_url()}/api/widget/{state.accounts.widget_link(request.state.user['id'], league_id)}"}


@router.delete("")
def widget_off(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Turn the read-only link off."""
    state.accounts.widget_off(request.state.user["id"], league_id)
    return {"on": False}


@router.get("/answers")
def answers_status(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Whether this league has a widget link that can also save lock answers."""
    return {"on": state.accounts.widget_on(request.state.user["id"], league_id, answers=True)}


@router.post("/answers")
def answers_make(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """A new link that can also save lock answers; any older one like it stops working, the read-only one stays."""
    return {"url": f"{app_url()}/api/widget/{state.accounts.widget_link(request.state.user['id'], league_id, answers=True)}"}


@router.delete("/answers")
def answers_off(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Turn the link with answers off, its answer address too."""
    state.accounts.widget_off(request.state.user["id"], league_id, answers=True)
    return {"on": False}


def _load(state, user_id: int, league_id: str, week: int | None = None) -> tuple[dict, dict, dict]:
    """(week view, your plan, saved lock answers) for a week, this one by default. The plan is the Today page's own
    (cached_plan), so the widget and the page agree."""
    from .ai import adjust
    from .lockin.api import _fetch, cached_plan
    from .lockin.service import read_locks, team_plan, week_view

    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        view = week_view(session, fetch, week)
        if (state.accounts.user(user_id) or {}).get("telegram"):
            view = adjust(view, state.store)
        manual = read_locks(state.store, league_id, view["week"])
        return view, cached_plan((league_id, None), view, manual, lambda: team_plan(session, view, None, manual, fetch)), manual
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


def _answer_url(token: str | None) -> str | None:
    """The address that saves answers, for an answer token."""
    return f"{app_url()}/api/widget/answer/{token}" if token else None


@public.get("/widget/{secret}")
def widget(secret: str, state=Depends(get_state)) -> dict:
    """The widget's JSON (card) for the league behind the link; 404 for a link that is unknown or turned off."""
    found = state.accounts.widget_for(secret)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown link")
    return card(*_load(state, *found), _answer_url(state.accounts.widget_answer_token(secret)))


class AnswerIn(BaseModel):
    """A tap on the widget: which call, and what its game is ("clear": take the last answer back)."""
    id: str = Field(max_length=80)
    answer: Literal["locked", "unlocked", "unlockable", "clear"]


@public.post("/widget/answer/{token}")
def answer(token: str, body: AnswerIn, state=Depends(get_state)) -> dict:
    """Save a lock answer as the site's own buttons would, and return the feed as it is now. It records what you did; it
    changes nothing in Sleeper. 404: unknown token or call; 409: too late, or not a call the buttons are offered for."""
    from .lockin.service import read_widget_answer, widget_answer

    found = state.accounts.widget_answer_for(token)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown link")
    user_id, league_id = found
    try:
        state.accounts.check_limit("widget_answer", user_id=user_id)
    except RateLimited as exc:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, str(exc)) from exc
    state.accounts.log("widget_answer", user_id=user_id)
    old = read_widget_answer(state.store, league_id, body.id)
    if not (old and body.answer in ("clear", old["answer"])):   # an undo or a resent tap works however late it comes
        _check(state, user_id, league_id, body.id)
    week, sid, *day = LOCK_ID.fullmatch(body.id).groups()
    widget_answer(state.store, league_id, int(week), sid, "-".join(day), body.id, body.answer)
    return card(*_load(state, user_id, league_id), _answer_url(token))


def _check(state, user_id: int, league_id: str, call_id: str) -> None:
    """Refuse a call that was never this team's (404), or that the site wouldn't offer its three buttons for any more, or
    whose time is up: his next game has tipped, or the week is over (409)."""
    unknown = HTTPException(status.HTTP_404_NOT_FOUND, "Unknown call")
    late = HTTPException(status.HTTP_409_CONFLICT, "This call can't be answered any more")
    lock = LOCK_ID.fullmatch(call_id)
    m = lock or OTHER_ID.fullmatch(call_id)
    if m is None:
        raise unknown
    view, plan, _ = _load(state, user_id, league_id)
    week, sid = int(m[1]), m[2]
    if week not in view["weeks"] or week > view["week"]:
        raise unknown
    past = week < view["week"]
    if past:
        view, plan, _ = _load(state, user_id, league_id, week)
    row = next((r for r in plan["players"] if r["sid"] == sid), None)
    if row is None:
        raise unknown
    if not lock:
        raise late   # a swap or injury call: there is nothing to answer
    day = "-".join(lock.groups()[2:])
    games = view["players"][sid]["games"]
    game = next((g for g in games if g["date"] == day and g["state"] == "post" and g["fp"] is not None), None)
    if game is None:
        raise unknown
    now = datetime.now(timezone.utc)
    begun = any(g["date"] > day and (g["state"] != "pre" or g["fp"] is not None
                                     or (g["tip"] and datetime.fromisoformat(g["tip"].replace("Z", "+00:00")) <= now)) for g in games)
    if past or begun or view["today"] > view["dates"][-1] or not _offered(row, day):
        raise late


def _offered(row: dict, day: str) -> bool:
    """Whether the site shows its three buttons on this finished game (frontend SeasonPage.jsx GameChips): it is his lock,
    it is marked, or he is a starter with no lock."""
    locked = row["lock_date"] if row["lock_status"] in ("locked", "guess") else None
    return locked == day or day in row["unlockable"] or (locked is None and bool(row["seat"] or row["slot"] not in ("BN", "IR")))


def gains(w: dict) -> tuple[float | None, float | None]:
    """(win chance, FP) gained by following a watch line's call, in points; None where it isn't worked out: injury calls,
    and a swap check whose starter hasn't played yet."""
    def points(a, b, scale=1) -> float | None:
        """a - b, to a tenth."""
        return None if a is None or b is None else round((a - b) * scale, 1) + 0.0   # + 0.0: never "-0.0"
    if w["kind"] == "lock":
        return points(w.get("win_lock"), w.get("win_wait"), 100), points(w.get("x"), w.get("wait"))
    if w["kind"] == "swap" and w.get("decision") in ("SWAP", "KEEP"):
        sign = 1 if w["decision"] == "SWAP" else -1
        return points(w.get("win_swap"), w.get("win_keep"), 100 * sign), points(w.get("gain"), 0, sign)
    return None, None


def answer_fields(w: dict, view: dict, plan: dict, manual: dict, can_write: bool) -> dict:
    """What the widget needs beside a call's words: a lasting id, the gains and which to show (FP once the win chance is
    above 98%), the saved answer, and whether to draw the three buttons."""
    from .lockin.service import game_key

    sid, lock = w["sid"], w["kind"] == "lock"
    day = w["game_date"] if lock else (plan.get("today") or {}).get("date") or view["today"]
    wp, fp = gains(w)
    chance = plan.get("win_exact", plan.get("win_chance"))
    show = "fp" if chance is not None and chance > 0.98 else "wp"
    if (wp if show == "wp" else fp) is None and (fp if show == "wp" else wp) is not None:
        show = "fp" if show == "wp" else "wp"
    saved = None
    if lock:
        saved = "unlockable" if game_key(sid, day) in manual else {day: "locked", "": "unlocked"}.get(manual.get(sid))
    who = [sid, w["backup_sid"]] if w["kind"] == "swap" else [sid]
    return {"id": "-".join([f"w{view['week']}", w["kind"], *who, day.replace("-", "")]),
            "wp_gain": wp, "fp_gain": fp, "show": show, "status": saved, "can_answer": lock and can_write}


def card(view: dict, plan: dict, manual: dict, answer_url: str | None = None) -> dict:
    """The widget's JSON: league, week, when it was made, win chance (whole percent), both teams' Sleeper score and expected
    FP, today's calls in the Today page's order and words (plain text; "at" is when to act: "now" or a time), the lineup
    moves to make in Sleeper, and roster alerts; `answer_url` only for a link that can save answers. Times are ISO with their offset; `tz` is the league's time zone."""
    from .lockin.calls import plain

    tz = ZoneInfo(view["tz"])
    today = plan.get("today") or {}
    opp = plan.get("opponent")
    def side(t: dict | None) -> dict | None:
        """One team's line."""
        return t and {"team": t.get("name"), "manager": t.get("user"), "points": t.get("points"), "expected": round(t.get("expected") or 0, 1)}
    def when(w: dict) -> str:
        """Its sort key: "now" first, then by time, timeless last."""
        return "" if w.get("alarm") == "now" else w.get("alarm") or "~"
    calls = [{"kind": w["kind"], "text": plain(c["title"], tz), "line": plain(c["line"], tz) if c.get("line") else None,
              "detail": [plain(s, tz) for s in c["sub"]], "at": w.get("alarm"), "by": w.get("by"),
              **answer_fields(w, view, plan, manual, answer_url is not None)}
             for w in sorted(today.get("watch") or [], key=when) if (c := w.get("words"))]
    r = plan.get("roster") or {}
    alerts = ([f"Roster illegal: {', '.join(r['illegal'])} healthy on IR"] if r.get("illegal") else []) + \
             [plain(c, tz) for c in r.get("ir_candidates") or []]
    chance = plan.get("win_chance")
    return {"league": view.get("league_name"), "week": view["week"], "updated": datetime.now(tz).isoformat(timespec="seconds"),
            "tz": view["tz"], "url": f"{app_url()}/today",
            "win_chance": round(chance * 100, 1) if chance is not None else None,
            "me": side(plan), "opponent": side(opp), "calls": calls,
            "moves": [{"name": m["name"], "from": m["from"], "to": m["to"], "by": m.get("by")} for m in today.get("moves") or []],
            "alerts": alerts, "answer_url": answer_url}
