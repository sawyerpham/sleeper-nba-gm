"""The phone widget: today's calls and the matchup as a small JSON at a private link (GET /api/widget/<secret>), for a
Home Screen widget that can't sign in. The secret is the only key: it reads one league's Today calls and nothing else,
is stored as its hash, and Settings makes a new one (the old one stops working) or turns it off. The
access log shows /api/widget/... instead of the secrets (HideLinks)."""

from __future__ import annotations

import logging
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, status

from .auth import app_url
from .core.api.deps import _session, get_state

router = APIRouter(prefix="/leagues/{league_id}/widget", tags=["widget"])   # behind sign-in: make, check, turn off
public = APIRouter(tags=["widget"])   # the links themselves
SECRET = re.compile(r"(/api/widget/(?:answer/)?)[^/?\s\"]+")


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


def _load(state, user_id: int, league_id: str) -> tuple[dict, dict]:
    """(week view, your plan) for this week. The plan is the Today page's own
    (cached_plan), so the widget and the page agree."""
    from .ai import adjust
    from .lockin.api import _fetch, cached_plan
    from .lockin.service import team_plan, week_view

    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        view = week_view(session, fetch)
        if (state.accounts.user(user_id) or {}).get("telegram"):
            view = adjust(view, state.store)
        return view, cached_plan((league_id, None), view, lambda: team_plan(session, view, None, fetch))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc


@public.get("/widget/{secret}")
def widget(secret: str, state=Depends(get_state)) -> dict:
    """The widget's JSON (card) for the league behind the link; 404 for a link that is unknown or turned off."""
    found = state.accounts.widget_for(secret)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown link")
    return card(*_load(state, *found))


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


def gain_fields(w: dict, view: dict, plan: dict) -> dict:
    """What the widget needs beside a call's words: a lasting id, the gains and which to show (FP once the win chance is
    above 98%). `status` and `can_answer` stay for widgets made when it had lock buttons: never any now."""
    sid, lock = w["sid"], w["kind"] == "lock"
    day = w["game_date"] if lock else (plan.get("today") or {}).get("date") or view["today"]
    wp, fp = gains(w)
    chance = plan.get("win_exact", plan.get("win_chance"))
    show = "fp" if chance is not None and chance > 0.98 else "wp"
    if (wp if show == "wp" else fp) is None and (fp if show == "wp" else wp) is not None:
        show = "fp" if show == "wp" else "wp"
    who = [sid, w["backup_sid"]] if w["kind"] == "swap" else [sid]
    return {"id": "-".join([f"w{view['week']}", w["kind"], *who, day.replace("-", "")]),
            "wp_gain": wp, "fp_gain": fp, "show": show, "status": None, "can_answer": False}


def card(view: dict, plan: dict) -> dict:
    """The widget's JSON: league, week, when it was made, win chance (whole percent), both teams' Sleeper score and expected
    FP, today's calls in the Today page's order and words (plain text; "at" is when to act: "now" or a time), the lineup
    moves to make in Sleeper, and roster alerts. Times are ISO with their offset; `tz` is the league's time zone."""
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
              **gain_fields(w, view, plan)}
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
            "alerts": alerts, "answer_url": None}
