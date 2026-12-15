"""The phone widget: today's calls and the matchup as a small JSON at a private link (GET /api/widget/<secret>), for a
Home Screen widget that can't sign in. The secret is the only key: it reads one league's Today calls and nothing else,
is stored as its hash, and Settings makes a new one (the old one stops working) or turns it off. The access log shows
/api/widget/... instead of the secret (HideLinks)."""

from __future__ import annotations

import logging
import re
from datetime import datetime
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request, status

from .auth import app_url
from .core.api.deps import _session, get_state

router = APIRouter(prefix="/leagues/{league_id}/widget", tags=["widget"])   # behind sign-in: make, check, turn off
public = APIRouter(tags=["widget"])   # the link itself
SECRET = re.compile(r"(/api/widget/)[^/?\s\"]+")


class HideLinks(logging.Filter):
    """Masks the secret in uvicorn's access log lines."""

    def filter(self, record: logging.LogRecord) -> bool:
        """Rewrite the logged path; never drops a line."""
        if isinstance(record.args, tuple):
            record.args = tuple(SECRET.sub(r"\1...", a) if isinstance(a, str) else a for a in record.args)
        return True


@router.get("")
def widget_status(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Whether this league has a widget link (the link itself is shown only when made)."""
    return {"on": state.accounts.widget_on(request.state.user["id"], league_id)}


@router.post("")
def widget_make(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """A new private link for this league; any older one stops working."""
    return {"url": f"{app_url()}/api/widget/{state.accounts.widget_link(request.state.user['id'], league_id)}"}


@router.delete("")
def widget_off(league_id: str, request: Request, state=Depends(get_state)) -> dict:
    """Turn the link off."""
    state.accounts.widget_off(request.state.user["id"], league_id)
    return {"on": False}


@public.get("/widget/{secret}")
def widget(secret: str, state=Depends(get_state)) -> dict:
    """The widget's JSON (card) for the league behind the link; 404 for a link that is unknown or turned off. The plan is
    the Today page's own (cached_plan), so the widget and the page agree."""
    from .ai import adjust
    from .lockin.api import _fetch, cached_plan
    from .lockin.service import read_locks, team_plan, week_view

    found = state.accounts.widget_for(secret)
    if found is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unknown link")
    user_id, league_id = found
    session = _session(state, league_id)
    try:
        fetch = _fetch(state)
        view = week_view(session, fetch, None)
        if (state.accounts.user(user_id) or {}).get("telegram"):
            view = adjust(view, state.store)
        manual = read_locks(state.store, league_id, view["week"])
        plan = cached_plan((league_id, None), view, manual, lambda: team_plan(session, view, None, manual, fetch))
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return card(view, plan)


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
              "detail": [plain(s, tz) for s in c["sub"]], "at": w.get("alarm"), "by": w.get("by")}
             for w in sorted(today.get("watch") or [], key=when) if (c := w.get("words"))]
    r = plan.get("roster") or {}
    alerts = ([f"Roster illegal: {', '.join(r['illegal'])} healthy on IR"] if r.get("illegal") else []) + \
             ([f"Move {', '.join(r['ir_candidates'])} to IR"] if r.get("ir_candidates") else [])
    chance = plan.get("win_chance")
    return {"league": view.get("league_name"), "week": view["week"], "updated": datetime.now(tz).isoformat(timespec="seconds"),
            "tz": view["tz"], "url": f"{app_url()}/today",
            "win_chance": round(chance * 100) if chance is not None else None,
            "me": side(plan), "opponent": side(opp), "calls": calls,
            "moves": [{"name": m["name"], "from": m["from"], "to": m["to"], "by": m.get("by")} for m in today.get("moves") or []],
            "alerts": alerts}
