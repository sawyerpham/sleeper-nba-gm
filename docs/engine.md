# How the engine decides

The math behind the lineup calls, and how it was measured. Function and file names refer to `backend/app/lockin/`.
The formulas are also written out in [calculations.tex](calculations.tex). Back to the [README](../README.md).

## The interesting problems

**Lock or wait, decided by win probability.** In Lock-In each starting slot scores exactly one game a week: the game
you lock, or else the slot's last game. Locking a finished game is final; waiting risks a worse last game. For each
starter the engine compares *X*, his finished game, with *W*, the value of his remaining games played optimally,
computed backwards from his last game:

    V_last = p · μ_last
    V_k    = p · E[max(X_k, V_k+1)] + (1 − p) · V_k+1,     X_k ~ Normal(μ_k, μ_k · swing)

where *p* is his chance to play (from his injury tag, back-to-backs and age), *μ* is Sleeper's projection scaled by
0.925 (it runs high) and *swing* is one game's spread as a share of its mean: his own game-to-game variation pulled
toward the league's 0.45. The same recursion carries the second moment, so every open slot has its real variance:
a questionable player's 60 % of a 20 is far less certain than a healthy player's 12. The call is not "which is
bigger" but which gives the higher chance to win the matchup: the week's totals are summed and
P(win) = Φ(Δ / √(σ²<sub>me</sub> + σ²<sub>opp</sub>)), with the deciding slot's chance of scoring nothing counted
apart from the bell curve. Both chances are shown on every card (`weekplan.py: wait_moments, decide_by_win_chance`). Both managers in a matchup
decide against each other over a few rounds, so the two sides' chances always sum to 100 %.

**Seating a lineup under multi-position eligibility.** Slots are PG PG SG SG SF SF PF PF C C and most players fit
two or three. Seating highest value first and sliding already-seated players along augmenting paths is optimal here
(the slots form a transversal matroid), and it is what puts a PG/SG's lock in the SG slot when two better PGs still
have games (`seat_players`).

**The next check-ins.** Sleeper can only be changed by hand, so the lineup changes only at check-ins
15 minutes before a tip where someone moves in, and every swap available at that moment is made at once: one visit
per slate rather than one per game. They are found by
replanning the lineup at each coming tip and keeping those where someone tipping then moves in, and once one is due the Calls list gives
the swaps to make in Sleeper, in a legal order (`next_check_ins`, `swaps.js`).

**Keep or swap on a live score.** Where a game in progress will finish: points so far plus a rate times the minutes
left, with the rate shrunk toward the pregame projection as if he had played `PRIOR_MINUTES` more at it, so a hot or
cold first quarter does not swing the call. The two constants were fit by replaying this season's finished games at
fixed points on the game clock (`backtest_live.py`; numbers below).

**One player, three sources.** nba_api, Sleeper and ESPN each have their own ids and spellings. A five-stage
reconciliation matches on normalized name and team, then unique name, then birthdate, then nba_api's static list;
nothing is dropped silently and every non-trivial match lands in a report shown in Settings.

**Working with Sleeper as it is.** The multi-megabyte player file may be fetched once a day, so it sits behind an
on-disk guard that is never bypassed at startup. Sleeper's "% rostered" figures come from an undocumented endpoint on `api.sleeper.com` (its public API has no such
field), so the Waivers list shows an error rather than guessing if it changes. Sleeper serves one lineup day at a time and flips to the next in the early
morning, so the app knows when the lineup it reads is yesterday's. The game each
starter is locked on, for every team, comes from the endpoint Sleeper's own app reads (undocumented, no login): those
games plus each unlocked starter's last scheduled one give all 108 results of weeks 1-9 and the standings' points to
0.01 FP a team-week, where the public API's matchup points miss by 3.4 and get 90 results. If that
endpoint can't be read, the last good answer stands.

**Which games can still be locked.** Sleeper doesn't publish this: its endpoint has a `starters_by_date` field, but it
was empty for every team in weeks 9-11 of 2026-27. A game is lockable only if the player was in a starting slot at
tip-off and hasn't been benched since, so the app keeps its own record (`lineups.py`). It reads every linked league's
starters each minute from two hours before a tip until the games end, and every 15 minutes otherwise, into
`data/cache/lineups/`.

| What the record shows | Result |
|---|---|
| Starting before and after the tip, never benched since | lockable |
| On the bench 15 minutes or more after the tip, at any later time | not lockable |
| Anything else: swapped in around the tip, or no reading within 20 minutes of it | unsure |

The 15 minutes allow for games that tip later than scheduled. An unsure game of yours isn't offered as a lock, and its
player isn't benched by today's lineup, until you answer "Can lock" or "Can't lock" on the Today page or the game's
card. Your answer also overrides the record, until he is seen on the bench after it. Answers are kept in
`data/season_lock_marks.json` for 14 days. For other teams an unsure game counts as lockable, so their chances aren't
understated. A bench and return between two readings is missed: mark that game "Can't lock" on its card.

## Measured

The live finish estimate was backtested by replaying every finished game of the 2026-27 season so far (Oct 20 to
Nov 11: **2,843 player games, 11,296 checkpoints** at the end of Q1, halftime, end of Q3 and mid-Q4), for rotation
players projected for 15+ minutes. Error is in league fantasy points, where a typical starter's game is 8 to 15 FP.

| Estimate at                     | end of Q1 | halftime | end of Q3 | mid-Q4 |
|---------------------------------|----------:|---------:|----------:|-------:|
| naive: tonight's rate continues | 3.46      | 2.14     | 1.36      | 0.90   |
| **shipped: rate shrunk toward the projection** | **2.28** | **1.84** | **1.33** | **0.91** |
| pregame projection's rate alone | 2.27      | 1.84     | 1.34      | 0.92   |

Mean absolute error of the predicted final; bias is within 0.15 FP at every checkpoint, and the predicted minutes
left are within about a minute of the actual at each checkpoint. Two findings worth knowing: shrinking the live rate
cuts the first-quarter error by a third against naive extrapolation, and a player's live rate adds almost nothing
over his projection on average, so the engine leans on the projection and lets the actual score, not the rate, move
the keep-or-swap call. The miss shrinks with the square root of the share of the game left (0.87 / 0.70 / 0.51 /
0.36 of the pregame miss at those four checkpoints, against √share = 0.87 / 0.71 / 0.50 / 0.35), which is how a live
game's spread is modelled. Reproduce with `python -m app.lockin.backtest_live` from `backend`.

The week plan's inputs were fit on the first three weeks (**2,048 played games, 882 player weeks, 18 matchups**),
replayed from Sleeper's own history. Reproduce with `python -m app.lockin.backtest_week` from `backend`.

| Check                                                        | before | now  | calibrated |
|--------------------------------------------------------------|-------:|-----:|-----------:|
| actual FP ÷ the plan's mean for a game                       | 0.926  | 1.00 | 1.00       |
| actual one-game spread ÷ the plan's                          | 2.13   | 1.02 | 1.00       |
| lock rule replayed: FP banked vs the wait value promised     | 8.58 vs 8.55 | 8.57 vs 8.71 | equal |
| lock rule replayed: miss ÷ the plan's spread for the slot    | n/a    | 1.07 | 1.00       |
| Monday win chance, Brier score (0.25 = coin flip)            | 0.246  | 0.247 | lower     |
| real matchup margin ÷ the plan's spread for it               | 1.39   | 1.25 | 1.00       |

The game-level numbers are solid; 18 matchups are too few to judge the win chance itself (its Brier score moves by
about 0.03 from sample noise alone), and real margins still run wider than the plan expects.
