# NBA Fantasy Tool

[![CI](https://github.com/sawyerpham/sleeper-nba-gm/actions/workflows/ci.yml/badge.svg)](https://github.com/sawyerpham/sleeper-nba-gm/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Python 3.13](https://img.shields.io/badge/python-3.13-3776ab.svg)
![React 19](https://img.shields.io/badge/react-19-61dafb.svg)

**Live at [fantasy.sawyerpham.dev](https://fantasy.sawyerpham.dev).** Sign in with your email (a one-time link, no
password), connect your Sleeper league, and pick which manager you are.

In Sleeper's **Lock-In** format, each starting slot counts one game a week: the one you lock, or the slot's last one if
you never do. Lock a good game too early and you miss a better one; wait too long and you're stuck with a bad one.
This app works out that choice for every player. At any minute of the week it shows the best lineup, which finished
games to lock, who to swap in before the next tip, and how much each move changes your chance of winning.

Before the season it also runs an auction draft advisor. A 12-team league uses it every week.

![Today: both scores around a 69.9% win chance, the lock or wait calls, and the next times to check the lineup](docs/today.png)

<sub>Real data from week 11. The other managers' names and pictures are replaced.</sub>

## What it does

### The week at a glance

Today has your win chance, every matchup in the league, and the next times you need to open Sleeper. Each finished game
gets a lock or wait call that shows both win chances, so you can see what the choice costs.

### The lineup, day by day

![The lineup: a column per day for both teams, locked scores circled, and an estimate under every score](docs/lineup.png)

Both teams side by side, with every game's score and estimated fantasy points. During a game the estimate follows it
live, green when he is on pace to reach his projection and red when he isn't. Locks are read from Sleeper for every
manager.

### The league and every player

| League | Player |
|---|---|
| ![Standings with points for and against, and each matchup's score and win chance](docs/league.png) | ![A player's card: ranks, next game, and a bar for each game this season](docs/player.png) |

- **League:** standings with the playoff line, matchups with live win chances, the week's best games, and how well each
  manager used their lineup.
- **Players, teams and games:** box scores in your league's scoring, depth charts, game logs back to 1996-97, NBA team
  ranks and schedules.
- **Waivers:** the best free agents left in your league, who is on the rise, how many games each would still play,
  and every pickup your league made with how the player did at the waiver and after it.
- **News:** injuries and notes for your players, your league and free agents, and which NBA teams are missing the most
  starters.
- **Research:** every player, NBA team and NBA draft since 1966, sortable and filterable.

### Alerts and your phone

<p>
  <img src="docs/phone-today.png" width="32%" alt="Today on a phone" />
  <img src="docs/phone-lineup.png" width="32%" alt="The lineup on a phone" />
  <img src="docs/phone-player.png" width="32%" alt="A player's card on a phone" />
</p>

Every page has a phone layout. Telegram sends each injury, swap and lock call once, when it is time to act, and an
[iPhone widget](#iphone-widget) keeps the score and calls on the Home Screen.

### The auction draft

![The draft room: the money left, a ranked player list with what each is worth, and one player's fit](docs/draft.png)

- What each player is worth under your league's own scoring, how well he fits your roster, and the most you should pay.
- Rival managers' money, needs and bidding habits from past Sleeper leagues, plus keep-or-cut advice for keepers.
- It can follow the Sleeper draft room live and give a bid call on each player as he comes up.

### Two looks

![The lineup in the Scorebook theme, in light mode](docs/scorebook.png)

**Courtside** (above) and **Scorebook** (here) are two separate layouts, not just colors. Both come in the
same dark and light colors. See [docs/design.md](docs/design.md).

## How it works

```
  React 19 + Vite  (frontend/src)             FastAPI, Python 3.13  (backend/app)          Outside
 ┌───────────────────────────────┐   /api   ┌───────────────────────────────────┐    ┌───────────────────┐
 │ Today · League · News         │ ───────▶ │ lockin/   week_view, team_plan    │ ─▶ │ Sleeper API       │
 │ Waivers · Research · Draft    │ ◀─────── │           weekplan  (the engine)  │ ─▶ │ ESPN              │
 │ Scorebook and Courtside       │          │ draft/    auction room, bid calls │ ─▶ │ stats.nba.com     │
 └───────────────────────────────┘          │ core/     league session, pull    │    └───────────────────┘
                                            │ notify    Telegram watcher thread │ ─▶   Telegram
                                            └─────────────────┬─────────────────┘
                                                              │
                                            ┌─────────────────▼─────────────────┐
                                            │ shared/nba_fantasy_shared         │
                                            │ models · providers · reconcile    │
                                            │ scoring · JSON store              │
                                            └───────────────────────────────────┘
```

- **Backend:** FastAPI. Accounts and past seasons' game logs are in SQLite; leagues and cached pulls are JSON files. The
  same process serves the built frontend, so one container runs the whole app.
- **Frontend:** React 19 with Vite and plain CSS, no UI library. The palettes are a plain list in `palettes.json`; every other color is in `colors.js`.
- **Data:** Sleeper for rosters, projections, box scores and injuries; ESPN for tip times and live games; stats.nba.com
  for game logs. All live requests share one cache that stays under 80% of Sleeper's call limit, refreshing every 5
  seconds on a quiet site and slower as more people use it.

## The interesting problems

**Lock or wait is decided by win chance, not by points.** The engine values a player's remaining games backwards from
his last one, counting injury risk and how much his scores swing. It then locks a game only if that raises the chance of
winning the matchup, which can differ from what scores more on average.

**Seating players who fit several positions.** Most players fit two or three slots. The best seating is found with
augmenting paths, which is optimal here because the slots form a transversal matroid.

**As few check-ins as possible.** Sleeper lineups can only be changed by hand, so the app replans at every coming tip and
keeps only the times when someone should move in, then lists the swaps in an order Sleeper allows.

**Estimating a live game's finish.** Points so far, plus a rate for the minutes left that leans on the pregame projection
so a hot first quarter doesn't fool it.

**One player, three sources.** Sleeper, ESPN and the NBA each use their own ids and spellings. A five-stage match links
them, and anything it can't match cleanly goes into a report.

[docs/engine.md](docs/engine.md) has the formulas and details.

## Measured

The live estimate was replayed over **2,843 player games** from the first three weeks of the 2026-27 season. This is the
average miss in fantasy points, where a typical starter's game is 8 to 15:

| Estimate at                         | end of Q1 | halftime | end of Q3 | mid-Q4 |
|-------------------------------------|----------:|---------:|----------:|-------:|
| Tonight's rate continues            | 3.46      | 2.14     | 1.36      | 0.90   |
| **This app**                        | **2.28**  | **1.84** | **1.33**  | **0.91** |
| Pregame projection's rate alone     | 2.27      | 1.84     | 1.34      | 0.92   |

It cuts the first-quarter miss by a third against assuming tonight's pace holds. It barely differs from the pregame
rate, which was a finding in itself: a hot start says little about the rest of the game.

The full results and how to rerun them are in [docs/engine.md](docs/engine.md#measured).

## Testing and CI

- 460 backend tests run offline against captured API responses.
- Script checks replay every lineup swap the app can suggest to confirm each step is legal, and fail if a color is
  defined outside `colors.js` and `palettes.json` or text is too faint to read.
- A Playwright script runs a full mock auction draft in the browser (`npm run e2e`, run by hand).
- GitHub Actions runs `ruff`, the tests, the checks and both builds on every push, then deploys `main` if they pass.

## Production

- **Accounts:** email sign-in with one-time links and 30-day sessions, a set of leagues per account, account tiers, and
  an admin dashboard with activity, users and the DeepSeek balance, requests and cost. People can delete their own account.
- **Privacy:** [privacy policy](https://fantasy.sawyerpham.dev/privacy) and [terms](https://fantasy.sawyerpham.dev/terms), an age and
  terms box at sign-in (the version agreed to is saved), one sign-in cookie, and no ads, analytics or tracking. When the policy or
  terms change, edit `frontend/src/core/Legal.jsx` and update `TERMS_DATE` in `core/site.js` and `TERMS_VERSION` in `backend/app/accounts.py`.
- **Accessibility:** keyboard use throughout, a skip link, labeled controls and text contrast of at least 4.5 to 1 for body text.
- **Security:** Origin checks on top of SameSite cookies, a strict Content-Security-Policy, parameterized queries, and
  rate limits per account. Usage data is deleted after 90 days and IP addresses within 2 days; the access log and the
  backups hold no IP addresses.
- **Delivery:** one Docker container behind Caddy on an ARM server. The deploy key can only run the deploy script, and
  each deploy ends by checking that the site answers. Data is backed up daily.

## Calculations API

The math is also a small public JSON API. `GET /api/calculations` lists each calculation with its formula, inputs and an
example, and `POST /api/calculations/<id>` runs it on your own numbers: win chance, lock or wait, live finish estimate,
game swing, lineup seating and fantasy points. The code is in `backend/app/calculations.py`, and
[docs/calculations.tex](docs/calculations.tex) writes the formulas out.

## iPhone widget

The widget shows the matchup score, win chance and calls on the Home Screen. It runs through the Claude iOS app's widget,
not a native app of this project.

Settings > Phone widget makes a private, read-only link, `GET /api/widget/<secret>`, that needs no sign-in. Only the
link's hash is stored, a new link stops the old one, and the access log hides the secret. The code is in
`backend/app/widget.py`.

## Run it locally

You need Python 3.13 and Node 20 or newer.

```sh
cd backend
python -m venv venv
./venv/bin/python -m pip install -r requirements.txt     # Windows: .\venv\Scripts\python.exe
./venv/bin/python -m app.pull                            # first time: NBA game logs and the Sleeper player file
./venv/bin/python -m app.history                         # optional, once: past seasons' game logs, names, starts and NBA drafts (data/history.db, ~125 MB)
./venv/bin/python -m app.serve --port 8000
```

In another terminal:

```sh
cd frontend
npm install
npm run dev          # http://localhost:5173, proxies /api to the backend
```

Sign in with any email: without a mail key, the sign-in link is printed in the backend log.

To run it in Docker instead: `docker compose up --build`, then open http://localhost:8000.

Checks: `ruff check` from the repo root, `python -m pytest -q tests` from `backend`, and `npm run build` from `frontend`.

## Repository layout

```
backend/app/
  core/      leagues, players, the data pull, ranking, bidding, budget, rosters, keepers
  draft/     the auction room, fit and market
  lockin/    the season: week view, plans, weekplan (the engine), backtests
  main.py    notify.py (Telegram)   calculations.py (the calculations API)   ai.py (news summaries)
backend/tests/      pytest suite; fixtures/ holds captured API responses
frontend/src/
  core/      sign-in, settings, search, player card, shared parts
  draft/     the Draft tab          lockin/     the season views and lineup swaps
  scorebook/ the Scorebook theme    courtside/  the Courtside theme
  palettes.json  the colors people can pick    colors.js  every other color, mostly mixed from those
shared/nba_fantasy_shared/   models, providers, name matching, scoring, storage
docs/        engine.md (the math)   design.md (the themes)   calculations.tex   screenshots
```

## Scope

Sleeper leagues only. The season pages are for the Lock-In format, and the Draft tab is for auction drafts.

## License

[MIT](LICENSE)
