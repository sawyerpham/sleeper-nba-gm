"""A call's short wording (a Today watch line: OUT, GTD, lock, swap check), built once here: the Today page draws it
with colours, Telegram sends it as text. words() gives {"title": segs, "line": segs | None, "sub": [segs, ...]}: the
title (and a second white line) say what to do, never an "if": while the starter's game is being played the call is to
check what he scores, and the swap or keep gets its own words once that is settled (weekplan._unsettled); the grey `sub` lines only add the numbers, assuming the title was read.
A seg is a plain string or {"name": ...}, {"pos": ...}, {"status": word, "out": bool} or {"time": iso} (the reader
formats it in the league's time zone).

"Expected FP" is where a game is headed: before the tip his projection, mid-game points so far plus his rate × the
minutes left (weekplan.live_estimate)."""

from __future__ import annotations

# Sleeper injury tag -> (short word, red?) as the app's injury tags show them (core/InjuryTag.jsx).
STATUS = {"Out": ("OUT", True), "IR": ("OUT", True), "Sus": ("SUS", True), "Suspended": ("SUS", True), "Doubtful": ("D", True),
          "DTD": ("DTD", False), "GTD": ("GTD", False), "Questionable": ("Q", False), "Probable": ("P", False)}


def _status(tag: str | None, fallback: str) -> dict:
    """His tag's word, else the fallback (OUT is red, the rest yellow)."""
    word, out = STATUS.get(tag, (tag, False)) if tag else (fallback, fallback == "OUT")
    return {"status": word, "out": out}


def _pct(x: float) -> str:
    """0.351 -> "35%" (half up, like the page's other percentages)."""
    return f"{int(x * 100 + 0.5)}%"


def _wp(x: float) -> str:
    """A win chance, to a tenth like the page's: 0.3512 -> "35.1%"."""
    return f"{x * 100:.1f}%"


def _n(x: float) -> str:
    """11.9 -> "11.9", 12.0 -> "12"."""
    return f"{x:g}"


def decided(*chances: float) -> bool:
    """Whether the week is won or lost either way (every chance within 2% of the same end): win % then says about
    the same on both sides, so the call gives FP instead."""
    return all(c >= 0.98 for c in chances) or all(c <= 0.02 for c in chances)


def odds_line(w: dict) -> list:
    """The grey line with a swap's chance to pay off (weekplan.swap_odds), as a list of 0 or 1 sub lines."""
    if w.get("beat") is None:
        return []
    later = [f", {_pct(w['beat_later'])} with his games still to come"] if w.get("beat_later") is not None else []
    return [[{"name": w["backup"]}, f": {_pct(w['beat'])} chance to beat ", {"name": w["name"]}, f"'s {'' if w.get('final') else '~'}{_n(w['est'])} FP", *later]]


def fp_line(w: dict) -> list:
    """The grey line with both players' FP: the starter's score once his game is over, else where it is headed."""
    if w.get("final"):
        return [{"name": w["name"]}, f" scored {_n(w['est'])} FP, ", {"name": w["backup"]}, f" is expected to score ~{_n(w['swap'])} FP"]
    return [{"name": w["name"]}, f" is expected to finish ~{_n(w['est'])} FP, ", {"name": w["backup"]}, f" ~{_n(w['swap'])} FP"]


def words(w: dict, tag: str | None = None) -> dict:
    """The call for one watch line; `tag` is the starter's Sleeper injury tag (GTD / Out ...)."""
    name, backup, at = {"name": w["name"]}, {"name": w.get("backup")}, {"pos": w.get("slot")}
    kind, decision = w["kind"], w.get("decision")
    if kind == "gtd":
        return {"title": [name, " ", at, " is ", _status(tag, "GTD")], "line": None, "sub": []}
    if kind == "out":
        return {"title": [name, " ", at, " is ", _status(tag, "OUT")], "sub": [],
                "line": ["Start ", backup, " ", at, " now"] if w.get("backup") else ["Nobody on the bench tonight fits ", at]}
    if kind == "lock":
        odds = w.get("win_lock") is not None and w.get("win_wait") is not None and not decided(w["win_lock"], w["win_wait"])
        return {"title": ["Lock ", name, " at " if w.get("slot") else "", at, f" for {_n(w['x'])} FP"], "line": None,
                "sub": [[f"{_wp(w['win_lock'])} WP now vs {_wp(w['win_wait'])} WP waiting" if odds else f"+{_n(round(w['x'] - w['wait'], 1))} FP over the ~{_n(w['wait'])} FP still to come"]]}
    odds = w.get("win_swap") is not None and w.get("win_keep") is not None and not decided(w["win_swap"], w["win_keep"])
    if decision == "SWAP":
        return {"title": ["Start ", backup, " for ", name, " ", at], "line": None,
                "sub": [fp_line(w)]
                + ([[f"{_wp(w['win_swap'])} WP swapping vs {_wp(w['win_keep'])} WP keeping"]] if odds else [])
                + odds_line(w)}
    if decision == "KEEP":
        if w.get("win_keep") is not None or w.get("final"):
            return {"title": ["Keep ", name, " ", at, " over ", backup], "line": None,
                    "sub": [[f"{_wp(w['win_keep'])} WP keeping vs {_wp(w['win_swap'])} WP swapping"] if odds else
                            fp_line(w), *odds_line(w)]}
        return {"title": ["No swap for ", backup], "line": None, "sub": [["No starter he could replace is expected to finish low enough"]]}
    if w.get("est") is not None:
        return {"title": ["Check what ", name, " ", at, " scores"], "line": None,
                "sub": [[name, f" is on pace for ~{_n(w['est'])} FP, ", backup, f" ~{_n(w['swap'])} FP if you swap him in later"]]}
    return {"title": ["Check ", backup, " @ ", {"time": w["alarm"]}], "line": None, "sub": []}


_NO_REASON = {"", "undisclosed", "not specified", "not injury related"}


def ir_words(name: str, days: int | None, season: bool, part: str | None, detail: str | None) -> list:
    """The IR move as segs, with why: "P.J. Washington out for ~10 days with finger sprain, move to IR". `days` is an
    estimate (None: unknown, left out); `part` and `detail` are the feed's words ("Finger", "Sprain"), either may be missing."""
    part, detail = ("" if (x or "").lower() in _NO_REASON else x.lower().replace("achilles", "Achilles") for x in (part, detail))
    if part in ("personal", "rest"):
        why = " for personal reasons" if part == "personal" else " for rest"
    elif detail:
        why = f" {'after' if detail == 'surgery' else 'with'} {f'{part} {detail}'.strip()}"
    else:
        why = f" with {part}{'' if part == 'illness' else ' injury'}" if part else ""
    return [{"name": name}, f" out{' for the season' if season else f' for ~{days} days' if days else ''}{why}, move to IR"]


def plain(segs: list, tz) -> str:
    """A seg list as text (Telegram); times in `tz`."""
    from datetime import datetime

    def one(s) -> str:
        if isinstance(s, str):
            return s
        if "time" in s:
            return datetime.fromisoformat(s["time"].replace("Z", "+00:00")).astimezone(tz).strftime("%I:%M %p").lstrip("0")
        return str(s.get("name") or s.get("pos") or s.get("status") or "")
    return "".join(one(s) for s in segs)
