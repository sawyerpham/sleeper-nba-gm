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

## Features

### Weekly Overview

Today has your win chance, every matchup in the league, and the next times you need to open Sleeper. Each finished game
gets a lock or wait call that shows both win chances, so you can see what the choice costs.

### Daily Lineup

![The lineup: a column per day for both teams, locked scores circled, and an estimate under every score](docs/lineup.png)

Both teams side by side, with every game's score and estimated fantasy points. During a game the estimate follows it
live, green when he is on pace to reach his projection and red when he isn't. Locks are read from Sleeper for every
manager.

### League and Player Data

| League | Player |
|---|---|
| ![Standings with points for and against, and each matchup's score and win chance](docs/league.png) | ![A player's card: ranks, next game, and a bar for each game this season](docs/player.png) |

- **League:** standings with the playoff line, matchups with live win chances, the week's best games, and how well each
  manager used their lineup.
- **Players, teams and games:** box scores in your league's scoring, depth charts, game logs back to 1996-97, NBA team
  ranks and schedules.
- **Waivers:** the best free agents left in your league by forecast, what each would gain you over your weakest player,
  which injured teammates affect him, and every pickup your league made with how the player did at the waiver and after it.
- **News:** injuries and notes for your players, your league and free agents, and which NBA teams are missing the most
  starters.
- **Research:** every player, NBA team and NBA draft since 1966, sortable and filterable.

### Notifications and Mobile

<p>
  <img src="docs/phone-today.png" width="32%" alt="Today on a phone" />
  <img src="docs/phone-lineup.png" width="32%" alt="The lineup on a phone" />
  <img src="docs/phone-player.png" width="32%" alt="A player's card on a phone" />
</p>

Every page has a phone layout. Telegram sends each injury, swap and lock call once, when it is time to act, and an
iPhone widget, shown through the Claude app, keeps the score and calls on the Home Screen.

### Auction Draft Advisor

![The draft room: the money left, a ranked player list with what each is worth, and one player's fit](docs/draft.png)

- What each player is worth under your league's own scoring, how well he fits your roster, and the most you should pay.
- Rival managers' money, needs and bidding habits from past Sleeper leagues, plus keep-or-cut advice for keepers.
- It can follow the Sleeper draft room live and give a bid call on each player as he comes up.

The app has two separate layouts, **Courtside** (shown here) and **Scorebook**, each in dark and light colors. See
[docs/design.md](docs/design.md).

## Technical Challenges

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

## Model Evaluation

**In a simulated replay of seven weeks, following the app would have scored 10% more fantasy points than the league's other
11 managers actually did, and raised their win rate from 47% to 62%.** It set each team's lineup and locks day by day, without
seeing later scores, using only players the team already had when the week began.

The week plan was tuned on the first three weeks of the 2026-27 season, then tested on the next seven, which it had never
seen: **4,406 player games and 42 matchups**.

| On the seven new weeks                       | Result |
|----------------------------------------------|--------|
| Matchup winners picked                       | **30 of 42 (71%)** |
| Teams given an 80% or better chance          | **won 9 of 9** |
| Points per player from following the lock rule | **8.56, against 8.54 promised** (projections refit each week on the three before) |

During games, leaning on the pregame projection instead of tonight's pace **cuts the first-quarter miss by a third**, from
3.43 to 2.22 fantasy points, over **5,447 player games it wasn't tuned on**. A hot start turns out to say little about the
rest of the game.

This is one league and 42 matchups, a small sample, and the replays use Sleeper's final saved projections. Full results, limitations and how to rerun
them are in [docs/engine.md](docs/engine.md#model-evaluation).

## System Architecture

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 30, "rankSpacing": 35}}}%%
flowchart TB
    subgraph outside["Outside sources"]
        sleeper["<b>Sleeper</b><br/>rosters, projections, box scores,<br/>injuries, locks, player news"]
        espn["<b>ESPN</b><br/>tip times, live games, return dates"]
        nba["<b>stats.nba.com</b><br/>game logs"]
    end

    subgraph server["One container: FastAPI, Python 3.13 (backend/app)"]
        cache["<b>Shared request cache</b><br/>live Sleeper data: every 5 s, slower when busy<br/>live ESPN data: every 15 s or slower"]
        pull["<b>Data pulls, run by hand</b><br/>core/, history.py"]
        engine["<b>Week engine: lockin/</b><br/>week_view, then team_plan"]
        draft["<b>Auction room: draft/</b><br/>core/engine"]
        recorder["<b>Lineup recorder: lineups.py</b><br/>every minute near games, else 15 min"]
        reader["<b>News reader: ai.py</b><br/>every 10 min, premium leagues"]
        warm["<b>Cache warmer: warm.py</b><br/>every 10 min, premium leagues"]
        watcher["<b>Telegram watcher: notify.py</b><br/>every minute near games, else 15 min"]
    end

    subgraph disk["Data folder"]
        json[("<b>JSON files</b><br/>leagues, pulled stats, lineup record,<br/>your lock answers, news facts")]
        sqlite[("<b>SQLite</b><br/>accounts, past seasons")]
    end

    app["<b>Web app: React 19 + Vite</b><br/>Scorebook and Courtside"]
    widget["iPhone widget"]
    telegram["Telegram"]
    deepseek["DeepSeek"]

    sleeper --> cache
    espn --> cache
    nba --> pull
    sleeper -->|"player file, once a day at most"| pull
    pull --> json
    pull --> sqlite
    cache --> engine
    cache --> recorder --> json
    cache --> reader --> json
    reader <-->|"stories in, facts out"| deepseek
    warm -->|"fetches News and Waivers data early"| cache
    json --> engine
    json --> draft
    engine -->|"/api: reloads only when Sleeper changed"| app
    draft -->|"/api"| app
    sqlite -->|"sign-in, past seasons"| app
    engine --> widget
    engine --> watcher --> telegram
```

- **Backend:** FastAPI. Accounts and past seasons' game logs are in SQLite; leagues and cached pulls are JSON files. The
  same process serves the built frontend, so one container runs the whole app.
- **Frontend:** React 19 with Vite and plain CSS, no UI library.
- **Data:** Sleeper for rosters, projections, box scores and injuries; ESPN for tip times and live games; stats.nba.com
  for game logs. All live requests share one cache that stays under 80% of Sleeper's call limit, refreshing every 5
  seconds on a quiet site and slower as more people use it.

### Decision Pipeline

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 30, "rankSpacing": 35}}}%%
flowchart TD
    data["<b>Sleeper and ESPN</b><br/>projections, scores, tip times, injuries, locks"] --> players
    news["<b>News facts, premium only</b><br/>ruled out, cleared, minutes limit"] --> players
    record["<b>Lineup record and your answers</b><br/>which games can still be locked"] --> players
    players["<b>Each player's week, for you and your opponent</b><br/>chance to play, expected points and spread of every game"]
    players --> seat["<b>Seat both teams</b><br/>highest value first, players slide<br/>between positions they fit"]
    seat --> win["<b>Win chance</b><br/>your total and spread against theirs"]
    win --> adjust["<b>Re-decide each finished game by win chance</b><br/>also try sitting a starter, or holding<br/>a benched one's finished game"]
    adjust -->|"3 rounds, each team answering the other"| win
    adjust --> lock["<b>Lock or wait</b><br/>for every finished game"]
    lock --> today["<b>Today's lineup</b><br/>who starts, and the moves to make"]
    today <--> swap["<b>Keep or swap</b><br/>for each later-tipping bench player"]
    today --> checks["<b>Next check-ins, up to 3</b><br/>15 min before a tip where someone moves in"]
    lock --> out["Today page and Telegram"]
    swap --> out
    checks --> out
```

Expand a decision to see its full logic. The functions named are in `backend/app/lockin/`.

<details>
<summary><b>Lock Decision</b></summary>

First whether the game can still be locked (`lock_state`), then whether it should be
(`best_plan`, `decide_by_win_chance`, `lock_slots`).

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 30, "rankSpacing": 35}}}%%
flowchart TD
    start(["A starter's latest game is final and he isn't locked"]) --> cant{{"Did you answer<br/>Can't lock?"}}
    cant -->|yes| no["<b>NOT LOCKABLE</b><br/>this game can't count"]
    cant -->|no| benched{{"Seen on the bench 15+ min after tip,<br/>and after any Can lock answer?"}}
    benched -->|yes| no
    benched -->|no| can{{"Did you answer<br/>Can lock?"}}
    can -->|yes| next
    can -->|no| seen{{"Recorded as starting before and after tip,<br/>with readings 20 min apart at most,<br/>and never benched since?"}}
    seen -->|yes| next
    seen -->|"no: unsure"| whose{{"Whose player?"}}
    whose -->|yours| ask["<b>ASK YOU</b><br/>Can lock or Can't lock, on Today<br/>he keeps his slot until you answer"]
    whose -->|"another team's"| next
    next{{"Has his next game started?"}} -->|yes| gone["<b>TOO LATE</b><br/>the newer game replaces it"]
    next -->|no| seated{{"Does the best plan for the week<br/>give him a slot?"}}
    seated -->|no| bench["<b>BENCH</b><br/>the card still shows both chances"]
    seated -->|yes| work["<b>Work out the chance to win two ways</b><br/>Lock: his score is banked<br/>Wait: the slot's remaining games, played optimally"]
    work --> decided{{"Are both chances 98%+<br/>or both 2% or less?"}}
    decided -->|"no: the week is open"| chance{{"Lock chance at least<br/>the wait chance?"}}
    decided -->|"yes: already decided"| points{{"His score at least the slot's<br/>expected points from waiting?"}}
    chance -->|yes| lock["<b>LOCK</b><br/>in the slot that leaves the rest<br/>of the lineup worth the most"]
    points -->|yes| lock
    chance -->|no| wait["<b>WAIT</b><br/>keep the slot open"]
    points -->|no| wait
```

</details>

<details>
<summary><b>Daily Lineup Selection</b></summary>

Players line up for slots in this order (`plan_today`, `seat_players`).

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 30, "rankSpacing": 35}}}%%
flowchart TD
    start(["Every player on your roster, except IR"]) --> fixed{{"In a starting slot, and locked,<br/>already tipped today,<br/>or waiting for your lock answer?"}}
    fixed -->|yes| stay["<b>STAYS</b><br/>in his slot"]
    fixed -->|no| tolock{{"Has a finished game<br/>the plan says to lock?"}}
    tolock -->|yes| first["<b>1st in line</b>"]
    tolock -->|no| plays{{"Plays later today<br/>and isn't out?"}}
    plays -->|yes| second["<b>2nd in line, earliest tip first</b><br/>tips within 15 min: bigger projection first,<br/>within 1 point: earlier tip"]
    plays -->|no| held{{"Starting now, already played<br/>this week and isn't out?"}}
    held -->|yes| third["<b>3rd in line</b><br/>most points lost by benching him first"]
    held -->|no| later{{"Has a later game this week<br/>and isn't out?"}}
    later -->|yes| fourth["<b>4th in line</b><br/>next tip first, same tie rules"]
    later -->|no| last["<b>Last in line, only if starting now</b><br/>highest value first"]
    stay --> seat
    first --> seat
    second --> seat
    third --> seat
    fourth --> seat
    last --> seat
    seat["<b>Seat them in that order</b><br/>if his slots are full, unfixed starters slide<br/>to other positions they fit to make room"] --> room{{"Found a slot?"}}
    room -->|no| bench["<b>BENCH</b>"]
    room -->|yes| starts["<b>STARTS</b>"]
    starts --> due{{"Is a SWAP call on him due?<br/>15 min before the bench player's tip,<br/>or as soon as the starter's game is final"}}
    due -->|yes| swap["<b>Bench player goes in</b><br/>and the lineup is seated again"]
    due -->|no| moves["<b>List the moves</b><br/>from your current Sleeper lineup"]
    swap --> moves
```

</details>

<details>
<summary><b>Substitution Decision</b></summary>

Asked for every starter and later-tipping bench player who could take his place (`today_watch`, `swap_call`).

```mermaid
%%{init: {"flowchart": {"wrappingWidth": 420, "nodeSpacing": 30, "rankSpacing": 35}}}%%
flowchart TD
    start(["A starter who plays today and a bench player who plays later today"]) --> fits{{"Bench player isn't out, can take the slot<br/>(directly or by others sliding),<br/>and tips more than 15 min later?"}}
    fits -->|no| none["<b>NO CALL</b>"]
    fits -->|yes| began{{"Does the starter's game<br/>have a score for him yet?"}}
    began -->|"no, and he can still play"| early["<b>TOO EARLY</b><br/>check again before the bench player's tip"]
    began -->|"yes, or he is out of it"| finish["<b>Estimate his finish</b><br/>final: his score<br/>live: points so far + minutes left at a rate<br/>that leans on his projection"]
    finish --> better{{"Finish above the bench player's<br/>expected points, and the starter<br/>has more games this week?"}}
    better -->|yes| keep["<b>KEEP</b>"]
    better -->|no| value["<b>Value both choices</b><br/>each with the starter's later games as the fallback<br/>Keep: tonight's finish<br/>Swap: the bench player's game"]
    value --> open{{"Does the choice change the win chance,<br/>with the week still open?<br/>(not both 98%+ or both 2% or less)"}}
    open -->|yes| chance{{"Higher win chance<br/>by swapping?"}}
    open -->|no| points{{"More expected points by swapping,<br/>and finish no better than the<br/>bench player's expected points?"}}
    chance -->|no| keep
    points -->|no| keep
    chance -->|yes| swap["<b>SWAP</b><br/>if several starters qualify, the one whose<br/>swap gives the best win chance"]
    points -->|yes| swap
    keep --> settled
    swap --> settled
    settled{{"Is the game it rests on final, or is it<br/>15 min before the bench player's tip?"}}
    settled -->|no| early
    settled -->|yes| show["Show the call"]
```

</details>

## Testing and Continuous Integration

- 486 backend tests run offline against captured API responses.
- Script checks replay every lineup swap the app can suggest to confirm each step is legal, and fail if a color is
  defined outside `colors.js` and `palettes.json` or text is too faint to read.
- A Playwright script runs a full mock auction draft in the browser (`npm run e2e`, run by hand).
- GitHub Actions runs `ruff`, the tests, the checks and both builds on every push, then deploys `main` if they pass.

## Production and Security

- **Accounts:** email sign-in with one-time links, a set of leagues per account, and an admin dashboard. People can
  delete their own account.
- **Privacy:** no ads, analytics or tracking, and one sign-in cookie. See the
  [privacy policy](https://fantasy.sawyerpham.dev/privacy) and [terms](https://fantasy.sawyerpham.dev/terms).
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

## Local Development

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

## Repository Structure

```
backend/app/    lockin/ (the week engine)   draft/ (the auction room)   core/ (leagues, players, data pulls)
backend/tests/  pytest suite, with captured API responses in fixtures/
frontend/src/   core/ (shared parts)   lockin/   draft/   scorebook/   courtside/
shared/         models, data providers, name matching, scoring, storage
docs/           engine.md (the math)   design.md (the themes)   calculations.tex   screenshots
```

## Scope

Sleeper leagues only. The season pages are for the Lock-In format, and the Draft tab is for auction drafts.

## License

[MIT](LICENSE)
