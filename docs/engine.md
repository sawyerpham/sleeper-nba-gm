# Decision Engine

The math behind the lineup calls, and how it was measured. Function and file names refer to `backend/app/lockin/`.
The formulas are also written out in [calculations.tex](calculations.tex). Back to the [README](../README.md).

The README has a diagram of each decision, starting at [Decision Pipeline](../README.md#decision-pipeline).

## Technical Challenges

**Lock or wait, decided by win probability.** In Lock-In each starting slot scores exactly one game a week: the game
you lock, or else the slot's last game. Locking a finished game is final; waiting risks a worse last game. For each
starter the engine compares *X*, his finished game, with *W*, the value of his remaining games played optimally,
computed backwards from his last game:

    V_last = p · μ_last
    V_k    = p · E[max(X_k, V_k+1)] + (1 − p) · V_k+1,     X_k ~ Normal(μ_k, μ_k · swing)

where *p* is his chance to play (from his injury tag, back-to-backs and age), *μ* is Sleeper's projection scaled by
0.97 (it runs high) and *swing* is one game's spread as a share of its mean: his own game-to-game variation pulled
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
player isn't benched by today's lineup; the lineup marks the game with a "?". For other teams an unsure game counts as
lockable, so their chances aren't understated. A bench and return between two readings is missed.

## Injury Tag Refresh

Injury tags come from Sleeper's weekly projections, which its CDN keeps for 10 minutes, and the app keeps them for
another 10. From 90 minutes before a tip until 10 minutes after it, the app asks again every 2 minutes and skips the
CDN's copy, so a late scratch on Sleeper reaches the app in about 2 minutes. If Sleeper fails, the last
tags are used for up to 10 minutes.

## Model Evaluation

The live finish estimate was fit by replaying every finished game of the first weeks of the 2026-27 season (Oct 20 to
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

Tested unchanged on the games after that (Nov 12 to Dec 31: **5,447 player games, 21,656 checkpoints**), it held up:

| Estimate at, new games          | end of Q1 | halftime | end of Q3 | mid-Q4 |
|---------------------------------|----------:|---------:|----------:|-------:|
| naive: tonight's rate continues | 3.43      | 2.13     | 1.34      | 0.89   |
| **shipped: rate shrunk toward the projection** | **2.22** | **1.78** | **1.29** | **0.89** |
| pregame projection's rate alone | 2.21      | 1.78     | 1.29      | 0.90   |

It runs a little low early on these games: 0.38 FP at the end of Q1 and 0.23 at halftime, because players got about a
minute more than predicted. Refitting the shrink weight would change the overall miss by only 0.002 FP.

The week plan's original inputs, with projections scaled by 0.925, were fit on weeks 1-3 (**2,048 played games, 882 player weeks, 18 matchups**) and then tested,
unchanged, on weeks 4-10 (**4,406 played games, 2,055 player weeks, 42 matchups**), all replayed from Sleeper's own history.
Reproduce from `backend` with `python -m app.lockin.backtest_week <league_id> 1 3`, and `4 10` for the new weeks.

| Check                                                        | weeks 1-3 (fit) | weeks 4-10 (new) | calibrated |
|--------------------------------------------------------------|-------:|-----:|-----------:|
| actual FP ÷ the plan's mean for a game                       | 1.00   | 1.05 | 1.00       |
| actual one-game spread ÷ the plan's                          | 1.02   | 1.03 | 1.00       |
| lock rule replayed: FP banked vs the wait value promised     | 8.57 vs 8.71 | 8.55 vs 8.25 | equal |
| lock rule replayed: miss ÷ the plan's spread for the slot    | 1.07   | 1.10 | 1.00       |
| Monday win chance, Brier score (0.25 = coin flip)            | 0.206  | 0.191 | lower     |
| real matchup margin ÷ the plan's spread for it               | 1.54   | 1.32 | 1.00       |

Actual FP came to 0.926 of Sleeper's projections in weeks 1-3 and 0.970 in weeks 4-10, so the scale is now 0.97. To check
that refitting helps on games it hasn't seen, each of weeks 4-10 was also graded with a scale fit only on the three weeks
before it:

| Weeks 4-10                                 | scale kept at 0.925 | refit on the 3 weeks before |
|--------------------------------------------|-----:|-----:|
| average miss per game, actual − expected FP | +0.39 | +0.12 |
| lock rule: FP banked vs promised           | 8.55 vs 8.25 | 8.56 vs 8.54 |
| win chance, Brier score                    | 0.191 | 0.191 |
| real matchup margin ÷ the plan's spread    | 1.32 | 1.27 |

Widening the matchup spread to fit past margins was tried the same way and left out: it made the win chance worse (Brier
0.196). The first table was made with the scale at 0.925, so rerunning it now gives slightly different numbers.

Real margins run wider than the plan expects in both periods. On the new weeks the team
given the better chance won 30 of 42 matchups, and all 9 given 80% or more won, but 42 matchups are still few.

Matchups are scored from the games Sleeper has each starter locked on (`real_points`), not its public matchup points, which
name the wrong winner in 11 of these 60 matchups. Scored this way, every team's wins match the standings and its points come
within 0.5 FP over the ten weeks. Earlier versions of this table used the public points. The replay takes each week's final
rosters and Sleeper's saved projections, with no injury tags, so it knows a little more than anyone did on Monday.

### Waiver forecast

Each Monday of weeks 4-9, every free agent's next 14 days were forecast from what was known that morning. The settings were
picked on weeks 4-6 and tested on weeks 7-9. Numbers are the average miss in FP a game.

| Forecast from | weeks 4-6 (fit) | weeks 7-9 (new) | this league's 31 pickups |
|---|---:|---:|---:|
| last 7 days    | 1.79 | 1.83 | 1.73 |
| last 21 days   | 1.41 | 1.44 | 1.86 |
| season average | 1.39 | 1.36 | 1.69 |
| **shipped: season rate × recent minutes, with last season** | **1.35** | **1.33** | **1.24** |

The ten highest forecasts each Monday went on to average 6.87 FP a game, against 5.79 for the ten best of the last 7 days
(all six weeks). Players on the rise scored 1.45 FP a game less than in their hot week. Of this league's 31 pickups, 21 scored
less afterwards than in the 21 days before.

Teammates' absences are shown but don't change the forecast. Assuming a hurt teammate stays out made it worse, and even
knowing his return date in advance helped by about 1%. Only 8 pairs of a pickup and a returning teammate have games on both sides, too
few to fit.

Limits: one league, half a season, and injury tags aren't kept, so absences are read from box scores. Against the season average
the gain on new weeks is small (1.33 vs 1.36). Reproduce from `backend` with `python -m app.lockin.backtest_waivers <league_id>`.

### Blind test of injury and trade news

Could teammate injuries and trades improve the forecast? Weights were tuned on 2025-26 (50,183 player days) and tested on
2026-27 (15,053 player days, Nov 4 to Dec 17), using only games, NBA injury reports (the evening before) and NBA trades dated
before each day. Scrambling everything after the date left the inputs unchanged. Average miss over the next 14 days, FP a game:

| This season | player days | shipped | with news weights | weights refit as the season went on |
|---|---:|---:|---:|---:|
| random picks                     | 3,000 | **1.392** | 1.403 | 1.400 |
| star teammate newly out          | 490   | 1.236 | 1.227 | **1.225** |
| same-position teammate newly out | 2,813 | **1.433** | 1.441 | 1.441 |
| teammate returning               | 4,755 | **1.350** | 1.377 | 1.371 |
| his team made a trade            | 402   | **1.292** | 1.440 | 1.428 |
| traded himself (11 players)      | 68    | **1.365** | 1.431 | 1.404 |

The news weights were not shipped. The star row's gain is within chance (95% range -0.057 to +0.066). A simpler version with
only "teammate out" and "teammate returning" changed nothing (1.364 both ways). The effect is real but small: 35 minutes of
newly missing teammates were worth about 0.4 FP a game over the next week. Retuning the forecast's own two settings on all of
2025-26 gained 0.006 FP, so they stay. News articles weren't tested: no dated archive was found.

**Open prediction, made 2027-01-01:** Anthony Davis, traded from Washington to Golden State on 2026-12-31 and out at the time,
will average **14.0 FP a game** for Golden State this season, likely 12 to 16. He averaged 14.0 in 27 games for Washington.
The range is the usual spread for players forecast at 11 or more, not one fit to trades: only two such players were traded in 2025-26.

### AI forecast test

`ai_forecast.py` tests whether DeepSeek can improve the waiver forecast by reading news. Once a week, within a day of a waiver
run, it gets each listed free agent's forecast, recent games, team injuries and numbered news, and may change the forecast by up
to 3 FP (at most 40%). A change that doesn't cite one of the news items is dropped. Both versions are saved before the games and
graded after 14 days (2 or more games). Later requests include how its last changes turned out. Waivers keeps showing the plain
forecast. Admin > AI tools shows the score, and gives no verdict until 100 changed forecasts are graded. The news sent is saved
too, so a new prompt can be tried on it, though only on news from after the model's training.

### Tried and left out: blended projections and opponent defense

Both were tested on 2027-01-01 with one-off scripts that weren't kept.

**Blending Sleeper's projection with the app's own forecast** (about 60% / 40%), using only games played before each decision.
Each half of weeks 3-10 used weights fit on the other half. The simulated leagues were 200 random 12-team drafts for each week
(19,200 team weeks), replayed like `backtest_managers.py`.

| | current | blended | difference |
|---|---:|---:|---:|
| average miss per game, weeks 7-10 (FP)             | 2.614 | **2.593** | -0.8% |
| this league, FP a team week (96 team weeks)        | **119.2** | 118.7 | -0.5 (95% range -1.5 to +0.5) |
| this league, win rate against the real opponents   | 63.5% | 64.6% | one more win |
| simulated leagues, FP a team week                  | 120.90 | 120.84 | -0.06 (95% range -0.47 to +0.34) |
| simulated leagues, win rate against the current app | 50.0% | 49.9% | none |

Single games are predicted slightly better, but too few decisions change for it to add points. The ranges come from the eight weeks,
since every simulated league shares the same real games. The replay decides by expected FP and uses Sleeper's final projections,
so a gain over the earlier ones seen when deciding can't be ruled out.

**Adjusting for the opponent's defense** (fantasy points allowed before each game, 5,403 games). Sleeper's projections already do
it: they run 3.1% below a player's average against the toughest fifth of defenses and 3.6% above it against the weakest, and
actual FP ÷ projection is about the same for both (0.969 and 0.961). Applying the defense numbers in full on weeks 6-10 raised the
average miss from 2.595 to 2.609 FP and changed 37 of 1,488 lock calls for no gain (9.286 and 9.287 FP a player week). Defense by
position didn't help either.

### Against simply following Sleeper's projections

Run on 2027-01-02 on weeks 4-10, all 12 teams (84 team weeks), replayed like `backtest_managers.py` against the same opponents' real
scores. Every rule below uses the app's lineups, so only the lock decision differs. Ranges are 95%, resampling whole teams.

| Lock rule | FP a week | win rate | app's FP lead | app's win rate lead |
|---|---:|---:|---:|---:|
| **the app** | **118.7** | **64.3%** | | |
| lock if the score beats his best projection left | 115.0 | 58.3% | +3.7 (2.5 to 5.2) | +6.0 points (-3.6 to +14.3) |
| lock if the score beats his next projection | 113.5 | 54.8% | +5.2 (3.7 to 7.3) | +9.5 points (+3.6 to +14.3) |
| never lock | 95.4 | 27.4% | +23.3 (20.6 to 25.7) | +36.9 points (+25 to +50) |
| what managers really did | 108.6 | 50.0% | +10.1 (5.6 to 15.0) | +14.3 points (+4.8 to +25) |

Single-game projections are barely better than Sleeper's: scaling by 0.97 cuts the average miss from 2.550 to 2.537 FP (5,428 games).
The lead comes from the decisions. The 0.97 was fit on these weeks, and the limits of `backtest_managers.py` apply. The script was a one-off.

### Do the ideas overlap? All signals in one model

Tested on 2027-01-02: seven signals were added to Sleeper's projection in one linear (ridge) model, refit each week on earlier weeks
only and graded on weeks 4-10 (5,428 games projected for 15+ minutes). The refit projection alone misses by 2.535 FP a game. The
table shows how much each signal lowers that alone, and how much it adds once the other six are in. Ranges are 95%, resampling days.

| Signal | alone | on top of the other six |
|---|---:|---:|
| the app's own forecast vs the projection (season rate x recent minutes) | **0.022** (0.014 to 0.028) | **0.027** (0.019 to 0.035) |
| how far Sleeper has missed on him so far | -0.003 | 0.002 (0.000 to 0.005) |
| regular teammates out              | -0.001 | 0.002 (-0.004 to 0.007) |
| opponent's defense                 | 0.000 | 0.000 |
| home court                         | 0.000 | 0.000 |
| back-to-back                       | 0.000 | 0.000 |
| his record against this opponent last season | -0.001 | 0.000 |
| **all seven together**             | **0.023** (0.014 to 0.033) | |

All seven together gain 0.9%, about the same as the blend below (0.8%), because nearly all of it is the blend. The others don't stack.
The blend added no points or wins when replayed, so this model wasn't replayed or shipped. Limits: it is linear, so combinations of
signals aren't covered; Sleeper's saved projections are its final ones; teammates out are read from box scores. The script was a one-off.

### Do certain teams hold back certain players?

A team with the right defenders for one star should hold him below his usual every time they meet, whatever the reason. Tested on
2027-01-02 on 2025-26 games of 10 or more minutes (291 players with 40 or more, 15,155 pairs of games against the same opponent).
Each game's FP was measured against the player's average, after removing the opponent's effect on everyone and home court. The
repeat between meetings was compared with 400 shuffles of each player's opponents.

| Players | one game's spread (FP) | player-and-opponent effect (FP) | 95% upper limit | chance of a repeat this big from luck |
|---|---:|---:|---:|---:|
| all 291 | 3.27 | 0.35 | 0.52 | 9% |
| top 120 | 3.68 | 0.35 | 0.64 | 25% |
| top 30  | 4.45 | 0.58 | 1.08 | 26% |

No clear effect was found, and it is at most about 3% of the game-to-game variance for all players (6% for the top 30). The top 30 are too
few to rule out an effect near 1 FP. Limits: one season, and a defender who was hurt or traded between meetings blurs the effect. Who
guarded whom (NBA matchup data) wasn't tested. The script was a one-off.

### Design review: reasoning models, market signals and residual error

Reviewed on 2027-01-02, using the tests in the next four sections. The engine takes Sleeper's projections as input, so a new signal
helps only if it carries information they lack and changes enough decisions to raise win probability.

| Question | Finding | Status |
|---|---|---|
| **Selective inference.** Can a reasoning model improve high-leverage lock calls where the policy is nearly indifferent? | Not tested directly. Perfect foresight on those calls is worth about one matchup per 20 weeks, which caps the gain. | dropped |
| **Latent matchup effects.** Do player-specific opponent effects, such as elite perimeter defenders on a weak team, persist beyond team defense? | No clear effect: 0.35 FP against a 3.27 FP single-game spread. Who guarded whom wasn't tested. | dropped |
| **Signal redundancy.** Do weak signals add up, or share the same information? | Mostly redundant: seven together cut the average miss by 0.9%, nearly all from the blend, which added no meaningful wins. | dropped |
| **Market-implied projections.** Do player prop lines hold information Sleeper's projections lack? | Not tested. Past lines may cost money. | on hold |
| **Unstructured news.** Can a model with search find role, minutes or availability changes before the structured feeds do? | Not tested. Overlaps with injury tags, the notes DeepSeek already reads and prop lines. | on hold |

**Constraints for future work**

- **Irreversible decisions:** a lock is final, but a finished game stays lockable until the player's next tip-off. Use the last
  pre-game line before that deadline. Lines usually come out about a day ahead, so they cover his next game at most.
- **Order of tests:** check the AI forecast test's verdict first, then test prop lines, then news search. News search has to beat
  Sleeper plus prop lines, not Sleeper alone.
- **Routing:** pick players by whether realistic news could flip a start, swap or lock, not by how small the win chance gap is.
- **Model output:** dated, sourced facts only (out, limited minutes, new role), never a score or a lock call. Log whether each was
  found before the app's other sources had it.
- **Leakage:** search can't be tested on past games, because it can find the results. Prop lines can, if each is timestamped before tip-off.
- **Sources:** DeepSeek's API can search (`deepseek_web_search` with `deepseek-flash`, only tokens billed). The Odds API has player
  lines from May 2023 on paid plans; seven stats for the 478 games of weeks 1-10 would take about 33,000 credits, within its $59 a
  month plan. OddsPapi says its free plan includes past player lines; that wasn't checked.

### How much a better call on close locks could win

Measured on 2027-01-02, before building a reasoning model for close calls. Weeks 1-10 were replayed with both teams in each of
the 60 matchups following the app (120 team weeks), deciding by win chance. Each close lock-or-wait call was then flipped on its
own and the rest of the week replayed. "Close" means locking and waiting are within the given win chance of each other, and the
better one is between 20% and 80%, so the week is still open.

| Win chance gap | calls | per team week | flip turns a loss into a win | flip turns a win into a loss | result unchanged |
|---|---:|---:|---:|---:|---:|
| under 1% | 108 | 0.9 | 2 | 4 | 102 |
| 1-2%     | 107 | 0.9 | 5 | 0 | 102 |
| 2-3%     | 108 | 0.9 | 0 | 3 | 105 |
| 3-5%     | 166 | 1.4 | 3 | 5 | 158 |

Under 2%, only 11 of 215 calls decided a week. Fixing all 7 that the app got wrong, which needs perfect foresight, would win about one more
matchup per 20 weeks. The replay has the limits of `backtest_managers.py` and no injury tags, so it can't show what late news is
worth. The script was a one-off: it replays like `follow_app`, for both teams at once, with `decide_by_win_chance` making the calls.
No reasoning model has been tested yet.

### Against the managers' own choices

`backtest_managers.py` replays each team's week day by day with the app's lineup and lock calls, then compares the score with
what the manager really got and with the same opponent's real score. The app sees no later scores, gets no credit for a
game played on the bench, and may only use players who were on the team at the end of the week before and of that week. If
a player's projection is missing because he sat out, the app expects him to play until that day. Weeks 4-10, without the
app owner's own team (77 team weeks, 11 teams):

| | managers | app, scale 0.925 (fit on weeks 1-3) | app, scale 0.97 (fit on these weeks) |
|---|---:|---:|---:|
| FP a week | 107.1 | 118.1 (+10.3%) | 118.2 (+10.4%) |
| win rate  | 46.8% | 62.3% | 63.6% |

With the 0.925 scale, the 95% range from resampling whole teams is +6.9 to +15.1 FP a week and +6.5 to +26.0 points of win
rate. The app scored more in 83% of team weeks. The owner's own team, over 7 weeks, scored 1.6 FP a week more than the app.

Limits: it is one league and a simulation, it assumes every call is followed, and part of the gain is never forgetting a
lineup. Sleeper's saved projections are its final ones, which may be better than what managers saw. It makes no swaps
during a day's games and decides by expected FP rather than win chance, so those features aren't measured. Any manager
who already used the app has its help in their real score.

Reproduce from `backend` with `python -m app.lockin.backtest_managers <league_id> 4 10 <your_roster_id>`.
