"""Week plan for a Lock-In matchup: which game fills each starting slot, what to lock, and in which slot.

Every starting slot ends the week with exactly one game: the one locked into it, else its occupant's last game
(a DNP last game scores 0). Moving a player between starting slots is free; moving one to the bench forfeits his
unlocked game. The plan maximizes the week's expected fantasy points:

  locked      L = the locked score; he stays in his slot.
  lock now    X = his latest game, when he sits in a starting slot, is unlocked and his next game hasn't started
                  (bench players can't lock, and the window closes at his next tip).
  wait        W = the value of his remaining games played optimally: going backwards from his last game,
                  V_last = p·μ_last (a DNP last game counts 0), V_k = p·E[max(X_k, V_k+1)] + (1-p)·V_k+1,
                  each game X_k ~ Normal(Sleeper's projection μ_k, σ_k = μ_k × his swing).
  value       = L, else max(X, W). LOCK when X ≥ W, else PASS.

Seating: locked players keep their slots; everyone else, highest value first, takes a slot he can play, sliding
already-seated multi-position players to other slots when that makes room (augmenting paths). Highest-value-first
with augmenting paths is optimal for this kind of slot filling (a transversal matroid), and it is what puts a
PG/SG's lock in the SG slot when two better PGs still have games: they claim the PG slots first.
Players left without a slot don't count this week.

swing = one game's spread as a share of its mean: the player's own game-to-game variation under the league's scoring
(std / mean of last season's games) pulled toward the league's, which is what real games show (swing_of); a game's
mean is Sleeper's projection scaled by PROJ_SCALE (the projections run high).
ponytail: games are independent normals and the plan ignores the option of swapping several later players
through one slot; good enough to rank lock/pass, revisit if the calls look off in practice.
"""

from __future__ import annotations

import copy
import math
from dataclasses import dataclass, field, replace

from ..core.engine import roster
from .calls import decided

MIN_SWING, MAX_SWING, MIN_GAMES_FOR_SWING = 0.12, 0.6, 15
PROJ_SCALE = 0.925
SWING_CENTER, SWING_SHRINK = 0.45, 0.4
PLAY_CHANCE = {"healthy": (0.97, 0.93), "day_to_day": (0.6, 0.9), "out_short_term": (0.0, 0.3),
               "out_long_term": (0.0, 0.0), "out_season": (0.0, 0.0)}
B2B_PLAY, B2B_PLAY_VET, VET_AGE = 0.95, 0.85, 31


def play_chance(g: "Game", injury: str, first: bool) -> float:
    """Chance he plays game g: his injury status (next game / later ones), lower on a back-to-back's second night.
    A game that has tipped: 1 once he has stats; 0 if he is ruled out, or still has none by the second half (an
    inactive or a DNP: his projection must not count as if he were on the floor)."""
    if g.started:
        if g.fp is not None or g.min:
            return 1.0
        return 0.0 if injury in OUT or g.period >= 3 or g.final else 1.0
    nxt, later = PLAY_CHANCE.get(injury, PLAY_CHANCE["healthy"])
    return (nxt if first else later) * ((B2B_PLAY_VET if g.vet else B2B_PLAY) if g.b2b else 1.0)


@dataclass
class Game:
    """One game of a player's week: projection, actual points, tip-off, whether it is in progress or over, minutes and clock, and whether his team played the night before."""
    date: str
    proj: float | None
    fp: float | None = None
    started: bool = False
    live: bool = False
    tip: str | None = None
    final: bool = False
    min: float | None = None
    proj_min: float | None = None
    period: int = 0
    clock: float = 0.0
    b2b: bool = False
    vet: bool = False
    dead: bool = False


@dataclass
class PlanPlayer:
    """One player in the week plan: his slot, games, locked score, value of waiting, the LOCK / PASS call, win chances and the open-slot and lock-slot options."""
    sid: str
    name: str
    eligibility: list[str]
    slot: str
    games: list[Game]
    swing: float = SWING_CENTER
    injury: str = "healthy"
    locked: float | None = None
    x: float | None = None
    x_final: bool = False
    w: float = 0.0
    w_var: float = 0.0
    w_zero: float = 0.0
    value: float = 0.0
    seat: str | None = None
    action: str = ""
    why: str = ""
    win_lock: float | None = None
    win_wait: float | None = None
    slot_w: float | None = None
    slot_var: float = 0.0
    slot_zero: float = 0.0
    slot_from: list = field(default_factory=list)
    lock_at: list = field(default_factory=list)
    lock_check: dict | None = None


@dataclass
class WeekPlan:
    """The week plan for one team: every player, the expected score and the slot counts."""
    players: list[PlanPlayer]
    expected: float
    slots: dict[str, int] = field(default_factory=dict)


def swing_of(per_game_fpts: list[float]) -> float:
    """How much one game can swing a player's night, as a share of its mean: last season's std / mean of his per-game
    fantasy points, pulled toward the league's (SWING_CENTER; that alone with too few games)."""
    games = [f for f in per_game_fpts if f is not None]
    m = sum(games) / len(games) if games else 0.0
    if len(games) < MIN_GAMES_FOR_SWING or m <= 0:
        return SWING_CENTER
    own = min(MAX_SWING, max(MIN_SWING, math.sqrt(sum((f - m) ** 2 for f in games) / len(games)) / m))
    return SWING_CENTER + SWING_SHRINK * (own - SWING_CENTER)


def _mu(g: "Game") -> float:
    """The mean of a game still to come: Sleeper's projection, scaled down (it runs high: PROJ_SCALE)."""
    return max(0.0, (g.proj or 0.0) * PROJ_SCALE)


def _phi(z: float) -> float:
    """The standard normal density at z."""
    return math.exp(-z * z / 2) / math.sqrt(2 * math.pi)


def _cdf(z: float) -> float:
    """The standard normal cumulative distribution at z."""
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def open_slot(p: PlanPlayer, players: list[PlanPlayer], sit=frozenset()) -> tuple[float, list[tuple[str, str]], float, float]:
    """(value, whose game each look is, variance, chance of nothing; `sit`: player ids left out): what his slot is worth left open (not locking him): one look at every remaining tip, his games or a bench
    player's who fits the slot and isn't seated in the plan, earliest first, with the option to keep the best one
    (wait_value). Same-day looks count too: start the 6:30 bench player, and if his game flops swap in the 9:00 one.
    Tips CLOSE_TIPS_MIN or less apart are one look (no time to judge the first): the bigger projection.
    Each look counts with its own player's swing and chance to play (a questionable player's game is a 60 % look).
    That's why locking a decent game can be wrong with a deep bench: it gives up every one of those chances.
    ponytail: two open slots can both count the same bench player; fine while one lock is decided at a time."""
    pool = [p] + [q for q in players if q is not p and q.seat is None and q.sid not in sit and q.slot != "IR" and q.locked is None
                  and q.injury not in OUT and p.seat in roster.candidate_slots(q.eligibility)]
    looks: list[tuple[Game, PlanPlayer]] = []
    for g, q in sorted(((g, q) for q in pool for g in q.games if not g.started), key=lambda gq: (gq[0].date, _minutes(gq[0].tip))):
        prev = looks[-1][0] if looks else None
        if prev and prev.date == g.date and (g.tip == prev.tip or _minutes(g.tip) - _minutes(prev.tip) <= CLOSE_TIPS_MIN):
            if (g.proj or 0) > (prev.proj or 0):
                looks[-1] = (g, q)
        else:
            looks.append((g, q))
    seen: set[str] = set()
    dists = []
    for g, q in looks:
        dists.append((*game_dist(g, q.swing), play_chance(g, q.injury, q.sid not in seen)))
        seen.add(q.sid)
    mean, var, zero = _moments(dists)
    return mean, [(g.date, q.name) for g, q in looks], var, zero


def game_dist(g: Game, swing: float) -> tuple[float, float]:
    """(mean, spread) of a game that isn't over. Before the tip: Sleeper's scaled projection and swing × it. In
    progress: where it is headed (live_estimate), and the whole game's spread shrunk by the square root of the share
    left, since points pile up minute by minute. Fit by backtest_live.py on 2,843 player games: the miss at 12 / 24 /
    36 / 42 minutes was 0.87 / 0.70 / 0.51 / 0.36 of the pre-game miss; √share left is 0.87 / 0.71 / 0.50 / 0.35."""
    mu = _mu(g)
    if not g.live:
        return mu, mu * swing
    est = live_estimate(g) if g.fp is not None else mu
    return est, (mu or est) * swing * math.sqrt(_share_left(g))


def _above(mu: float, sigma: float, v: float) -> tuple[float, float, float]:
    """For X ~ Normal(mu, sigma): P(X > v), E[X; X > v] and E[X²; X > v] (the part of X that beats v)."""
    if sigma <= 0:
        hit = 1.0 if mu > v else 0.0
        return hit, hit * mu, hit * mu * mu
    d = (mu - v) / sigma
    c, f = _cdf(d), _phi(d)
    return c, mu * c + sigma * f, (mu * mu + sigma * sigma) * c + (mu + v) * sigma * f


def wait_moments(remaining: list[Game], swing: float, injury: str) -> tuple[float, float, float]:
    """(mean, variance, chance of ending with nothing) of what his remaining games end up with under the optimal lock rule (see module doc): going
    backwards, a game he plays is locked when it beats the value of the games after it, else the wait goes on; a game
    he misses passes the wait on, and missing the final one leaves 0 (Sleeper counts an unlocked player's final game,
    even a zero). The variance is the real mix, not value × swing: a questionable player's 60 % of a 20 is far less
    certain than a healthy player's 12. One game: mean p·μ, variance p·(σ² + μ²) − (p·μ)².
    The chance of nothing (every game passed on or missed, the last one missed) is the lump at 0 a bell curve can't
    show: decide_by_win_chance counts it apart."""
    return _moments([(*game_dist(g, swing), play_chance(g, injury, i == 0)) for i, g in enumerate(remaining)])


def _moments(dists: list[tuple[float, float, float]]) -> tuple[float, float, float]:
    """wait_moments for games given as (mean, spread, chance to play), in order."""
    v = m2 = 0.0
    zero = 1.0
    for i in range(len(dists) - 1, -1, -1):
        mu, sigma, p = dists[i]
        last = i == len(dists) - 1
        zero *= 1 - p * (1.0 if last else _above(mu, sigma, v)[0])
        v, m2 = _then(mu, sigma, p, v, m2, last)
    return v, max(0.0, m2 - v * v), zero


def _then(mu: float, sigma: float, p: float, v: float, m2: float, last: bool) -> tuple[float, float]:
    """One game ~ Normal(mu, sigma), played with chance p, ahead of games worth (mean v, second moment m2): the mean
    and second moment of the two together. Played, it is locked when it beats v, else the wait goes on; `last` = there
    is nothing after it, so it counts whatever it is. Missed, the wait goes on."""
    if last:
        e1, e2 = mu, mu * mu + sigma * sigma
    else:
        c, a, b = _above(mu, sigma, v)
        e1, e2 = a + (1 - c) * v, b + (1 - c) * m2
    return p * e1 + (1 - p) * v, p * e2 + (1 - p) * m2


def wait_value(remaining: list[Game], swing: float, injury: str) -> float:
    """Value of his remaining games played with the optimal lock rule: wait_moments' mean."""
    return wait_moments(remaining, swing, injury)[0]


def lock_slots(p: PlanPlayer, players: list[PlanPlayer], slot_counts: dict[str, int]) -> list[dict]:
    """Where to lock him (a lock freezes him in that slot for the week): for every starting slot he can play, the value
    the rest of the lineup can still reach with him locked there (everyone else seated around him by value, sliding
    multi-position players: seat_players), and how many other players could use that slot. Best first.
    Each unlocked slot counts as open_slot values it: its own player's games plus the bench games that fit it on other
    days. So a PG/SG locks at SG when a PG-only bench player (Saturday) can share the open PG slot with the SGA in it (Sunday).
    [{slot, team: value of the other slots, others: other unlocked players who can play it, open: free slots left}]"""
    saved = {id(q): (q.seat, q.slot) for q in players}
    locked = [q for q in players if q.locked is not None and q.slot in slot_counts]
    others = sorted((q for q in players if q is not p and q.locked is None and q.slot != "IR" and q.value > 0),
                    key=lambda q: -q.value)
    out = []
    for s in roster.candidate_slots(p.eligibility):
        if s not in slot_counts or sum(q.slot == s for q in locked) >= slot_counts[s]:
            continue
        p.slot = s
        seats = seat_players(others, slot_counts, locked + [p])
        seated = [q for ss in seats.values() for q in ss if q in others]
        out.append({"slot": s, "team": round(sum(max(q.value, open_slot(q, players)[0]) for q in seated), 2),
                    "others": sum(1 for q in others if s in roster.candidate_slots(q.eligibility)),
                    "open": slot_counts[s] - 1 - sum(q.slot == s for q in locked)})
        p.slot = saved[id(p)][1]
    for q in players:
        q.seat, q.slot = saved[id(q)]
    return sorted(out, key=lambda o: (-o["team"], o["slot"] != p.slot))


def seat_players(order: list[PlanPlayer], slot_counts: dict[str, int], pinned=()) -> dict[str, list[PlanPlayer]]:
    """Pinned players keep their current slot; then each player in `order` takes a slot he can play, sliding
    already-seated (unpinned) multi-position players elsewhere when that makes room. Sets .seat."""
    seats: dict[str, list[PlanPlayer]] = {s: [] for s in slot_counts}
    fixed = {id(p) for p in pinned}
    for p in pinned:
        p.seat = p.slot
        seats[p.slot].append(p)

    def place(p: PlanPlayer, seen: set[str]) -> bool:
        """Seat one player in the first slot he can play (his current slot first), sliding other players along a chain when that is needed; False when no seat is possible."""
        slots = roster.candidate_slots(p.eligibility)
        if p.slot in slots:
            slots = [p.slot] + [x for x in slots if x != p.slot]
        for slot in slots:
            if slot not in seats or slot in seen:
                continue
            seen.add(slot)
            if len(seats[slot]) < slot_counts[slot]:
                seats[slot].append(p)
                p.seat = slot
                return True
            for q in list(seats[slot]):
                if id(q) in fixed:
                    continue
                seats[slot].remove(q)
                if place(q, seen):
                    seats[slot].append(p)
                    p.seat = slot
                    return True
                seats[slot].append(q)
                q.seat = slot
        return False

    for p in order:
        p.seat = None
        place(p, set())
    return seats


def plan_week(players: list[PlanPlayer], slot_counts: dict[str, int], sit=frozenset(), hold=frozenset()) -> WeekPlan:
    """Plan the week: seat the players in the starting slots (his current slot first, fewest moves) and value each unlocked slot by what waiting on its games is worth; a played, final game gets a LOCK / PASS call. `sit`: player ids the plan leaves out; `hold`: ids it seats first (best_plan)."""
    starting = set(slot_counts)
    for p in players:
        played = [g for g in p.games if g.fp is not None]
        remaining = [g for g in p.games if not g.started]
        live = next((g for g in p.games if g.live), None)
        if live and not live.dead and p.locked is None and p.slot in starting:
            remaining = [live] + remaining
        p.x, p.x_final, p.win_lock, p.win_wait = None, False, None, None
        if p.locked is None and p.slot in starting and played:
            last = played[-1]
            later_started = any(g.started for g in p.games if g.date > last.date)
            if not later_started and not last.dead:
                p.x, p.x_final = last.fp, not last.live
        p.w, p.w_var, p.w_zero = wait_moments(remaining, p.swing, p.injury) if p.locked is None else (0.0, 0.0, 0.0)
        p.value = p.locked if p.locked is not None else max(p.x or 0.0, p.w)

    for p in players:
        p.seat = None
    pinned = [p for p in players if p.locked is not None and p.slot in slot_counts]
    order = sorted((p for p in players if p.locked is None and p.slot != "IR" and p.value > 0 and p.sid not in sit),
                   key=lambda p: (p.sid not in hold, -p.value))
    seats = seat_players(order, slot_counts, pinned)

    for p in players:
        p.slot_w, p.slot_from, p.slot_var, p.slot_zero = (open_slot(p, players, sit) if p.seat and p.x is not None and p.x_final
                                                          and p.locked is None else (None, [], 0.0, 0.0))
    for p in players:
        if p.locked is not None:
            p.action, p.why = "LOCKED", f"locked {p.locked:.1f}"
        elif p.seat is None:
            p.action = "DONE" if p.value <= 0 else "BENCH"
            p.why = "no games left" if p.value <= 0 else "his games aren't worth a slot this week"
        elif p.x is not None and not p.x_final:
            p.action, p.why = "LIVE", "his game isn't over: it can only be locked once it's final"
        elif p.x is not None and p.x >= p.slot_w:
            p.action = "LOCK"
            move = f" (move him {p.slot} → {p.seat} first)" if p.seat != p.slot else ""
            p.why = f"{p.x:.1f} beats keeping the slot open (~{p.slot_w:.1f}): lock in the {p.seat} slot{move}"
        elif p.x is not None:
            p.action, p.why = "PASS", f"the {p.seat} slot's games still to come are worth ~{p.slot_w:.1f}, more than {p.x:.1f}"
        else:
            p.action, p.why = "WAIT", f"{p.seat} slot: his games are worth ~{p.w:.1f}"
    expected = sum(p.value for s in seats.values() for p in s)
    return WeekPlan(players=players, expected=round(expected, 2), slots=dict(slot_counts))



@dataclass
class TodayLineup:
    """Today's lineup: the seat of each player, the moves from the current Sleeper lineup and the swap-watch and GTD lines."""
    seats: dict[str, list[str]]
    moves: list[dict]
    watch: list[dict]


def sits_out(p: PlanPlayer, g: Game | None) -> bool:
    """This game can't count for his slot: it can't be locked (Game.dead), or he is ruled OUT and hasn't played a minute of it."""
    return g is not None and (g.dead or (p.injury in OUT and not (g.min or g.fp)))


def awaits_answer(p: PlanPlayer) -> bool:
    return p.locked is None and bool(p.lock_check) and p.lock_check["final"] and p.lock_check["state"] == "unsure"


def _today(p: PlanPlayer, today: str) -> Game | None:
    """The player's game on `today`, if any."""
    return next((g for g in p.games if g.date == today), None)


def replaceable(p: PlanPlayer, players: list[PlanPlayer], slot_counts: dict[str, int], day: str | None = None) -> bool:
    """If p doesn't play on `day` (default: his next game's), does a teammate who plays that day get into the lineup because
    of it? Only then is there a swap to make. Other starters may slide to make room; locked players and games in progress
    keep their slots. False when he has no game left, is locked, or every slot he fits is taken by those."""
    day = day or next((g.date for g in p.games if not g.started), None)
    if day is None or p.locked is not None:
        return False
    playing = [q for q in players if _today(q, day) and _today(q, day).started and not sits_out(q, _today(q, day))]
    pinned = [q for q in players if q is not p and q.slot in slot_counts and (q.locked is not None or q in playing)]
    rest = [q for q in players if q is not p and q not in pinned and q not in playing and q.slot != "IR" and q.locked is None]
    locking = [q for q in rest if q.action == "LOCK"]
    others = [q for q in rest if q not in locking and _today(q, day) and not _today(q, day).started and q.injury not in OUT]
    was = [(q, q.seat) for q in players]
    seat_players(locking + [p] + others, slot_counts, pinned)
    fits, beside = p.seat is not None, sum(q.seat is not None for q in others)
    seat_players(locking + others, slot_counts, pinned)
    without = sum(q.seat is not None for q in others)
    for q, seat in was:
        q.seat = seat
    return fits and without > beside


def _by_tip(ps: list[PlanPlayer], game) -> list[PlanPlayer]:
    """Start order by game(p): earliest tip first. If the early game goes badly you swap the later player in before
    his tip (see today_watch); starting the later one first gives that chance away. Tips CLOSE_TIPS_MIN or less
    apart are one group (no time to judge the first game): the bigger projection starts, unless within CLOSE_PROJ."""
    from functools import cmp_to_key
    tips = [game(q).tip for q in ps]

    def first(a: PlanPlayer, b: PlanPlayer) -> int:
        """Order two players by seating priority: -1 when `a` starts ahead of `b` (earlier tip group first, then the bigger projection; a near tie goes to the earlier tip)."""
        A, B = game(a), game(b)
        ga, gb = _tip_group(A.tip, tips), _tip_group(B.tip, tips)
        if ga != gb:
            return -1 if ga < gb else 1
        pa, pb = A.proj or 0, B.proj or 0
        if abs(pa - pb) <= CLOSE_PROJ:
            return -1 if _minutes(A.tip) < _minutes(B.tip) else 1
        return -1 if pa > pb else 1
    return sorted(ps, key=cmp_to_key(first))


def plan_today(players: list[PlanPlayer], slot_counts: dict[str, int], today: str, now: str | None = None, judge=None) -> TodayLineup:
    """Plan today's lineup: pin locked and in-progress players, then seat everyone who plays today (LOCK players first, then by projection), then players by next tip, with moves from the current Sleeper lineup.
    A SWAP call joins the lineup only from its check-in (`now` ≥ the backup's tip - CHECK_LEAD_MIN): until then the starter's game can still turn.
    `judge` decides the swap calls by win chance (today_watch), so the lineup and the calls never disagree: before that
    check-in a call on a game still being played is only a check (_unsettled)."""
    playing = {id(p) for p in players if _today(p, today) and _today(p, today).started and not sits_out(p, _today(p, today))}
    live_today = {id(p) for p in players if id(p) in playing and _today(p, today).live}
    pinned = [p for p in players if p.slot in slot_counts and (p.locked is not None or id(p) in playing or awaits_answer(p))]
    free = [p for p in players if p not in pinned and id(p) not in live_today and p.slot != "IR" and p.locked is None]
    tier1 = [p for p in free if p.action == "LOCK"]
    plays = [p for p in free if p not in tier1 and _today(p, today) and not _today(p, today).started and p.injury not in OUT]
    tier2 = _by_tip(plays, lambda p: _today(p, today))
    def nxt(p: PlanPlayer) -> Game | None:
        """A player's next game after today that hasn't started."""
        return next((g for g in p.games if g.date > today and not g.started), None)
    rest = [p for p in free if p not in tier1 and p not in tier2]
    held = sorted((p for p in rest if p.slot in slot_counts and any(g.date < today or g.started for g in p.games)
                   and p.injury not in OUT), key=lambda p: -given_up(p))
    tier3 = held + _by_tip([p for p in rest if p not in held and nxt(p) and p.injury not in OUT], nxt)
    tier3 += sorted((p for p in rest if p not in tier3 and p.slot in slot_counts), key=lambda p: -p.value)
    plan_seat = {id(p): p.seat for p in players}
    for p in players:
        p.seat = None
    order = tier1 + tier2 + tier3
    seats = seat_players(order, slot_counts, pinned)
    today_seat = {id(p): p.seat for p in players}
    watch = today_watch(players, today, today_seat, slot_counts, pinned, judge)
    by_sid = {p.sid: p for p in players}
    swaps = {}
    for w in watch:
        gs = _today(by_sid[w["sid"]], today) if w["kind"] == "swap" else None
        if (w["kind"] == "swap" and w["decision"] in ("SWAP", "PENDING") and w["sid"] not in swaps and now
                and (_minutes(now) >= _minutes(w["by"]) - CHECK_LEAD_MIN or (gs.started and not gs.live))):
            swaps[w["sid"]] = by_sid[w["backup_sid"]]
    if swaps:
        sat = {id(by_sid[s]) for s in swaps}
        backups = list(swaps.values())
        for p in players:
            p.seat = None
        seats = seat_players(backups + [p for p in order if id(p) not in sat and p not in backups], slot_counts,
                             [p for p in pinned if id(p) not in sat])
        today_seat = {id(p): p.seat for p in players}
    for p in players:
        p.seat = plan_seat[id(p)]
    watch = [_unsettled(w) if w["kind"] == "swap" and now and _minutes(now) < _minutes(w["by"]) - CHECK_LEAD_MIN else w for w in watch]

    moves = []
    for p in players:
        to = today_seat[id(p)] or ("IR" if p.slot == "IR" else "BN")
        if to != p.slot and not (p.slot not in slot_counts and to == "BN"):
            g = _today(p, today)
            moves.append({"sid": p.sid, "name": p.name, "from": p.slot, "to": to,
                          "by": g.tip if g and not g.started else None})
    moves.sort(key=lambda m: (m["by"] or "~", m["to"] == "BN"))
    return TodayLineup(seats={s: [p.sid for p in ps] for s, ps in seats.items()}, moves=moves, watch=watch)


def _unsettled(w: dict) -> dict:
    """A swap line before the backup's check-in: KEEP / SWAP only once the game it rests on is over, else PENDING with the
    live estimates kept. A SWAP rests on the starter it benches; a KEEP on every starter he could replace, so it
    waits on the one still playing whom the swap is worth most against."""
    playing = [o for o in w["options"] if not o["final"] and (w["decision"] != "SWAP" or o["sid"] == w["sid"])]
    if w["decision"] == "PENDING" or not playing:
        return w
    return {**w, **max(playing, key=lambda o: o["gain"]), "decision": "PENDING"}


GAME_SECONDS, QUARTER_SECONDS, OT_SECONDS = 48 * 60, 12 * 60, 5 * 60
PRIOR_MINUTES, MINUTES_LEFT_SCALE = 60.0, 0.9
CLOSE_TIPS_MIN = 15
CLOSE_PROJ = 1.0
CHECK_LEAD_MIN = 15
OUT = ("out_short_term", "out_long_term", "out_season")


def _minutes(iso: str | None) -> float:
    """An ISO timestamp as minutes since the epoch (infinity when missing)."""
    from datetime import datetime
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() / 60 if iso else float("inf")


def _tip_group(tip: str | None, tips: list[str | None]) -> float:
    """The start of his tip's group: groups open at the earliest tip and hold every tip within CLOSE_TIPS_MIN of
    that opening tip (6:00, 6:10 together; 6:20 opens the next group)."""
    start = None
    for t in sorted(_minutes(x) for x in tips):
        if start is None or t - start > CLOSE_TIPS_MIN:
            start = t
        if t >= _minutes(tip):
            return start
    return _minutes(tip)


def live_estimate(g: Game) -> float | None:
    """Where his game will likely finish: points so far + his scoring rate × the minutes he has left. The rate is
    his rate tonight shrunk toward his projected rate (as if he'd played PRIOR_MINUTES more at it), so a hot or cold
    first few minutes don't swing the call; minutes left = his projected minutes × the share of the game left, cut by
    MINUTES_LEFT_SCALE. In overtime the share left is the rest of that period."""
    if g.fp is None:
        return None
    if g.final or not g.live:
        return g.fp
    played = g.min or 0.0
    proj_rate = (g.proj or 0.0) / g.proj_min if g.proj_min else 0.0
    rate = (g.fp + proj_rate * PRIOR_MINUTES) / (played + PRIOR_MINUTES)
    left = max(0.0, (g.proj_min or played) * _share_left(g) * MINUTES_LEFT_SCALE)
    return g.fp + rate * left


def given_up(p: PlanPlayer) -> float:
    """What benching him now gives up: his latest game, a game in progress at its projected finish (live_estimate, by
    ESPN's clock now). Only that game: his later games stay usable in any slot, so they don't decide who sits."""
    last = next((g for g in reversed(p.games) if g.fp is not None), None)
    if last is None:
        return p.value
    if last.dead:
        return 0.0
    return live_estimate(replace(last, live=True)) if not last.final and last.period else last.fp


def _share_left(g: Game) -> float:
    """What is left of a live game, as a share of regulation: in overtime, the rest of that 5-minute period (a player
    still on the floor is still scoring; 0 here would freeze his game as if it were final)."""
    if g.period > 4:
        return min(OT_SECONDS, max(0.0, g.clock)) / GAME_SECONDS
    elapsed = min(GAME_SECONDS, (max(1, g.period) - 1) * QUARTER_SECONDS + (QUARTER_SECONDS - g.clock)) if g.period else 0
    return 1 - elapsed / GAME_SECONDS


def beat_chance(score: float, games: list[Game], swing: float, injury: str, spread: float = 0.0) -> float:
    """Chance at least one of his unfinished games beats `score` (± `spread` when that game isn't over yet). Each game ~ Normal(game_dist), played at his
    play_chance (injury, back-to-backs); a live game centres on his pace, its spread shrinking with the time left.
    ponytail: games taken as independent, so it runs a little high when hot / cold streaks carry over."""
    miss = 1.0
    for i, g in enumerate(games):
        (mu, sd), p = game_dist(g, swing), play_chance(g, injury, i == 0)
        sd = math.hypot(sd, spread)
        hit = (1.0 if mu > score else 0.0) if sd <= 0 else 1 - _cdf((score - mu) / sd)
        miss *= 1 - p * hit
    return 1 - miss


def swap_odds(s: PlanPlayer, b: PlanPlayer, today: str, score: float, later: list[Game], spread: float = 0.0) -> dict:
    """Swapping b in for starter s, whose game at `score` (± `spread` mid-game) is given up: "beat", the chance b's game
    today beats it, and "beat_later", the chance b's or one of s's `later` games does (None when s has none)."""
    b_beats = beat_chance(score, [_today(b, today)], b.swing, b.injury, spread)
    s_beats = beat_chance(score, later, s.swing, s.injury, spread)
    return {"score": round(score, 1), "beat": round(b_beats, 3), "beat_later": round(1 - (1 - b_beats) * (1 - s_beats), 3) if later else None}


def lineup_odds(players: list[PlanPlayer], slot_counts: dict[str, int], today: str) -> dict[str, dict[str, dict]]:
    """{bench player still to play today: {starter with a finished, lockable game: swap_odds}}, for the lineup's swaps."""
    outs = [s for s in players if s.slot in slot_counts and s.locked is None and s.x is not None and s.x_final]
    return {b.sid: {s.sid: swap_odds(s, b, today, s.x, [g for g in s.games if not g.started]) for s in outs}
            for b in players if b.slot == "BN" and b.locked is None and b.injury not in OUT
            and _today(b, today) and not _today(b, today).started}


def swap_call(s: PlanPlayer, b: PlanPlayer, today: str) -> dict:
    """Keep S (his game tonight is the slot's chance; pass on it if his later games are worth more) or swap B in
    (S's game tonight is forfeited, the slot gets B's game, S still has his later games). Both sides are valued the
    same way (_then): tonight's game, with S's later games behind it as the fallback, so a game still in progress
    keeps the upside it has left just as B's game does. gain = swap − keep, whatever state S's game is in."""
    gs, gb = _today(s, today), _today(b, today)
    later = [g for g in s.games if g.date > today and not g.started]
    bar, bar_var, _ = wait_moments(later, s.swing, s.injury)
    bar_m2 = bar_var + bar * bar
    (mu_b, sd_b), p_b = game_dist(gb, b.swing), play_chance(gb, b.injury, True)
    swap, swap_m2 = _then(mu_b, sd_b, p_b, bar, bar_m2, last=not later)
    now = replace(gs, live=True) if gs.started and not gs.final and gs.period else gs
    sd_s, final = 0.0, False   # final: his game is over, or he is out of it
    if not gs.started:
        est = None
        keep, keep_m2 = _then(*game_dist(gs, s.swing), play_chance(gs, s.injury, True), bar, bar_m2, last=not later)
    elif now.live and now.fp is not None and not sits_out(s, gs):
        (est, sd_s) = game_dist(now, s.swing)
        keep, keep_m2 = _then(est, sd_s, 1.0, bar, bar_m2, last=not later)
    elif now.live and s.injury not in OUT:
        est = None
        keep, keep_m2 = _then(*game_dist(now, s.swing), 1.0, bar, bar_m2, last=not later)
    else:
        est, final = gs.fp or 0.0, True
        keep, keep_m2 = (est, est * est) if est >= bar else (bar, bar_m2)
    out = {"swap": round(swap, 1), "bar": round(bar, 1), "swap_mean": swap, "keep_mean": keep,
           "open": est is not None and (est <= mu_b or not later), "final": final,
           "gain": round(swap - keep, 2), "swap_var": max(0.0, swap_m2 - swap * swap), "keep_var": max(0.0, keep_m2 - keep * keep)}
    if est is None:
        return {"decision": "PENDING", "est": None, "keep": None, **out}
    return {"decision": "SWAP" if swap > keep and est <= mu_b else "KEEP", "est": round(est, 1), "keep": round(keep, 1), **out,
            **swap_odds(s, b, today, est, later, sd_s)}


def _minus_minutes(iso: str | None, minutes: int) -> str | None:
    """An ISO timestamp minus some minutes (None when missing)."""
    from datetime import datetime, timedelta, timezone
    if not iso:
        return None
    t = datetime.fromisoformat(iso.replace("Z", "+00:00")) - timedelta(minutes=minutes)
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")


def today_watch(players: list[PlanPlayer], today: str, seat: dict[int, str | None], slot_counts: dict[str, int] | None = None,
                pinned=(), judge=None) -> list[dict]:
    """For every starter who plays today, the best bench player who could take his slot and tips LATER (any gap,
    even 45 minutes): an alarm at that tip's check-in (CHECK_LEAD_MIN before it), and the call KEEP / SWAP from the live score of the
    starter's game (PENDING until it starts). Also questionable (GTD) starters with a backup who plays today.
    judge(starter, backup, call, his slot) -> (win chance keeping, swapping) decides KEEP / SWAP, and which starter makes
    way, instead of expected FP. Not asked when his game beats the backup's and he has later games (call "open" False)."""
    lines, candidates = [], {}
    starters = [p for p in players if seat.get(id(p)) and p.locked is None and _today(p, today) and not _today(p, today).dead]
    bench = [p for p in players if not seat.get(id(p)) and p.slot != "IR" and p.locked is None
             and _today(p, today) and not _today(p, today).started and p.injury not in OUT]
    for p in players:
        g = _today(p, today)
        if p.slot not in ("BN", "IR") and p.locked is None and g and (not g.started or sits_out(p, g)) and p.injury in OUT:
            fits = [b for b in players if b is not p and b.slot in ("BN",) and seat.get(id(b)) and _today(b, today)]                 or [b for b in bench if p.slot in roster.candidate_slots(b.eligibility)]
            if slot_counts and not replaceable(p, players, slot_counts, today):
                fits = []   # whoever comes in tonight would have had a slot next to him
            backup = max(fits, key=lambda b: _today(b, today).proj or 0, default=None)
            lines.append({"kind": "out", "sid": p.sid, "name": p.name, "slot": p.slot, "by": g.tip, "alarm": "now",
                          "backup": backup.name if backup else None, "backup_sid": backup.sid if backup else None})
    seated = [p for p in players if seat.get(id(p))]

    def can_replace(s: PlanPlayer, b: PlanPlayer) -> bool:
        """Can b take s's place: straight into his slot, or with other starters sliding along (Reaves PG/SG to PG so an
        SG/SF fits at SG)? Only starters still movable at b's check-in can slide: anyone whose game tips before b's is
        in his game by then and keeps his slot, so a PF/C backup then replaces only a PF or C."""
        if seat[id(s)] in roster.candidate_slots(b.eligibility):
            return True
        if not slot_counts:
            return False
        check = _minutes(_today(b, today).tip)
        stuck = [p for p in seated if p is not s and p not in pinned and _today(p, today) and _minutes(_today(p, today).tip) < check]
        was = {id(p): (p.seat, p.slot) for p in players}
        for p in stuck:
            p.slot = seat[id(p)]   # held where today's lineup seats him (seat_players pins by .slot)
        fixed = [p for p in pinned if p is not s] + stuck
        rest = [p for p in seated if p is not s]
        seat_players([b] + [p for p in rest if p not in fixed], slot_counts, fixed)
        ok = b.seat is not None and all(p.seat for p in rest)
        for p in players:
            p.seat, p.slot = was[id(p)]
        return ok

    for s in starters:
        gs, slot = _today(s, today), seat[id(s)]
        fits = [b for b in bench if slot in roster.candidate_slots(b.eligibility)]
        if s.injury == "day_to_day" and fits and not gs.started:
            backup = max(fits, key=lambda b: _today(b, today).proj or 0)
            lines.append({"kind": "gtd", "sid": s.sid, "name": s.name, "slot": slot, "by": gs.tip,
                          "alarm": _minus_minutes(gs.tip, 30), "backup": backup.name, "backup_sid": backup.sid})
        for b in (b for b in bench if can_replace(s, b)):
            if _minutes(_today(b, today).tip) - _minutes(gs.tip) <= CLOSE_TIPS_MIN:
                continue
            call = swap_call(s, b, today)
            if judge and call["open"]:
                keep, swap = judge(s, b, call, slot)
                call["win_keep"], call["win_swap"] = round(keep, 3), round(swap, 3)
                if abs(swap - keep) > MIN_GAIN and not decided(keep, swap):   # a tie or a decided week: expected FP stands
                    call["decision"] = "SWAP" if swap > keep else "KEEP"
            candidates.setdefault(b.sid, (b, []))[1].append((s, slot, call))

    def win(call: dict) -> float:
        """The swap's win chance for ranking starters: none once the week is decided, so expected FP ranks them."""
        return 0 if "win_swap" not in call or decided(call["win_keep"], call["win_swap"]) else call["win_swap"]

    claimed = set()
    for b, opts in sorted(candidates.values(), key=lambda c: (_minutes(_today(c[0], today).tip), -max(o[2]["swap"] for o in c[1]))):
        opts = [o for o in opts if o[0].sid not in claimed]
        if not opts:
            continue
        tip = _today(b, today).tip
        live = [o for o in opts if o[2]["decision"] != "PENDING"]
        best = min((o for o in live if o[2]["decision"] == "SWAP"), key=lambda o: (-win(o[2]), o[2]["est"]), default=None) \
            or max(live, key=lambda o: (win(o[2]), o[2]["swap"] - o[2]["keep"]), default=None)
        if best and best[2]["decision"] == "SWAP":
            s, slot, call = best
            decision = "SWAP"
        elif live and len(live) == len(opts):
            s, slot, call = best
            decision = "KEEP"
        else:
            s, slot, call = max((o for o in opts if o[2]["decision"] == "PENDING"), key=lambda o: o[2]["gain"])
            decision = "PENDING"
        if decision != "KEEP":
            claimed.add(s.sid)
        lines.append({"kind": "swap", "sid": s.sid, "name": s.name, "slot": slot, "backup": b.name, "backup_sid": b.sid,
                      "by": tip, "alarm": _minus_minutes(tip, CHECK_LEAD_MIN), **call, "decision": decision,
                      "options": [{"sid": o[0].sid, "name": o[0].name, "slot": o[1], **o[2]} for o in opts]})
    return lines



def slot_spread(p: PlanPlayer, lock: bool) -> tuple[float, float]:
    """(expected FP, variance) a seated player adds to his team's final: certain once locked (or locking now)."""
    if p.locked is not None:
        return p.locked, 0.0
    if lock and p.x is not None:
        return p.x, 0.0
    return (p.slot_w, p.slot_var) if p.slot_w is not None else (p.w, p.w_var)


def team_total(players: list[PlanPlayer], skip: PlanPlayer | None = None) -> tuple[float, float]:
    """A team's expected total and variance across its seated players (optionally leaving one out)."""
    mean = var = 0.0
    for p in players:
        if p.seat is None or p is skip:
            continue
        m, v = slot_spread(p, lock=p.action == "LOCK")
        mean, var = mean + m, var + v
    return mean, var


def scenario_total(players: list[PlanPlayer], lock_all: bool) -> tuple[float, float]:
    """The team's final (mean, variance) if you lock every game you can now (safe) or wait on every player who still
    has games to come (risky; a player with nothing left to play still locks what he has)."""
    mean = var = 0.0
    for p in players:
        if p.seat is None:
            continue
        m, v = slot_spread(p, lock=p.x is not None and p.x_final and (lock_all or p.w <= 0))
        mean, var = mean + m, var + v
    return mean, var


def win_chance(mine: tuple[float, float], theirs: tuple[float, float]) -> float:
    """Chance to win the week: the normal CDF of the difference of totals over the combined spread."""
    sd = math.sqrt(mine[1] + theirs[1])
    if sd == 0:
        return 1.0 if mine[0] > theirs[0] else 0.5 if mine[0] == theirs[0] else 0.0
    return _cdf((mine[0] - theirs[0]) / sd)


def decide_by_win_chance(players: list[PlanPlayer], theirs: tuple[float, float]) -> float:
    """Re-decide every lockable seated player (LOCK vs PASS) by the chance to win, and return the team's chance. When
    the week is won or lost either way (decided), by expected FP: 99.9999 % vs 99.9998 % must not cost points."""
    for p in players:
        if p.seat is None or p.locked is not None or p.x is None or not p.x_final:
            continue
        mean, var = team_total(players, skip=p)
        p.win_lock = win_chance((mean + p.x, var), theirs)
        w, w_var = slot_spread(p, lock=False)
        zero = p.slot_zero if p.slot_w is not None else p.w_zero
        if w <= 0:
            p.win_wait = 0.0
        elif zero >= 1:
            p.win_wait = win_chance((mean, var), theirs)
        else:
            m = w / (1 - zero)
            v = max(0.0, (w_var + w * w) / (1 - zero) - m * m)
            p.win_wait = zero * win_chance((mean, var), theirs) + (1 - zero) * win_chance((mean + m, var + v), theirs)
        p.action = "LOCK" if (p.x >= w if decided(p.win_lock, p.win_wait) else p.win_lock >= p.win_wait) else "PASS"
        p.why = (f"Lock {p.x:.1f}: {p.win_lock:.1%} to win · keep the slot open (~{w:.1f} from games still to come): {p.win_wait:.1%}"
                 + (f" · lock in the {p.seat} slot" if p.action == "LOCK" else ""))
    return win_chance(team_total(players), theirs)


MIN_GAIN = 1e-6   # a smaller change in win chance is a tie: expected FP stands


def best_plan(players: list[PlanPlayer], slot_counts: dict[str, int], theirs: tuple[float, float], sit=frozenset()) -> tuple[float, WeekPlan]:
    """(win chance, plan): the week planned by expected FP (plan_week), then, while it raises the chance to win, one
    seated player sits and the next best takes his place, or a benched starter's finished game is held. Behind late in the week, 10 FP ± 5 still to come can beat 10.5
    in the books. Only choices about a game already played or in progress (his or his replacement's): the rest stays by
    expected FP. A week already won or lost (decided) keeps the expected-FP plan. The ring, the lock cards and the swap calls all come from here. `sit`: players left out from the start."""
    def run(sit, hold) -> tuple[float, WeekPlan]:
        """The plan without `sit` and with `hold` seated first, its LOCK / PASS settled by win chance."""
        plan = plan_week(players, slot_counts, sit, hold)
        decide_by_win_chance(players, theirs)
        return decide_by_win_chance(players, theirs), plan

    now = (sit, frozenset())
    chance, plan = run(*now)
    while True:
        sit, hold = now
        seated = {p.sid for p in players if p.seat}
        at_stake = {p.sid for p in players if p.x is not None}
        spare = any(p.value > 0 and p.locked is None and p.slot != "IR" and p.sid not in seated | sit for p in players)
        tries = [(sit | {p.sid}, hold) for p in players if spare and p.seat and p.locked is None]
        tries += [(sit, hold | {p.sid}) for p in players if not p.seat and p.x is not None and p.x_final and p.sid not in sit | hold]
        for option in tries:
            c, _ = run(*option)
            if c > chance + MIN_GAIN and not decided(c, chance) and at_stake & (seated ^ {p.sid for p in players if p.seat}):
                chance, now = c, option
        chance, plan = run(*now)
        if now == (sit, hold):
            return chance, plan


def replaced_chance(p: PlanPlayer, players: list[PlanPlayer], slot_counts: dict[str, int], theirs: tuple[float, float]) -> float:
    """Chance to win without p's game, for a seated player with nothing worth waiting for: someone else takes his place. With no
    games left and nobody to take it, his game counts locked or not: the same chance as locking it."""
    clones = copy.deepcopy(players)
    chance, _ = best_plan(clones, slot_counts, theirs, frozenset({p.sid}))
    alone = sum(c.seat is not None for c in clones) < sum(q.seat is not None for q in players)
    return p.win_lock if alone and not any(not g.started for g in p.games) else chance


def bench_lock_chance(p: PlanPlayer, players: list[PlanPlayer], slot_counts: dict[str, int], slot: str,
                      theirs: tuple[float, float]) -> float:
    """Chance to win if a starter the plan benches locks his final game in `slot` anyway (Sleeper allows it while he
    sits in a starting slot): the week re-planned on copies with him locked there, decided by win chance."""
    clones = copy.deepcopy(players)
    c = clones[players.index(p)]
    c.locked, c.slot = c.x, slot
    return best_plan(clones, slot_counts, theirs)[0]


def swap_win_chance(players: list[PlanPlayer], s: PlanPlayer, b: PlanPlayer, call: dict, slot: str, slot_counts: dict[str, int],
                    theirs: tuple[float, float]) -> tuple[float, float]:
    """(win chance keeping starter s, win chance swapping b in) for one swap call: his slot worth the call's keep or swap
    value, and the week re-planned for everyone else. Both leave the rest: the plan may already seat b in s's place, and
    counting b there and in the slot gave two players' points for one slot (88 % next to a real 46 %, 2026-12-06)."""
    rest = [replace(p) for p in players if p is not s and p is not b]
    rest.append(replace(s, locked=0.0, slot=slot))
    best_plan(rest, slot_counts, theirs)
    mean, var = team_total(rest)
    return (win_chance((mean + call["keep_mean"], var + call["keep_var"]), theirs),
            win_chance((mean + call["swap_mean"], var + call["swap_var"]), theirs))
