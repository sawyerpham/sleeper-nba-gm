"""Past NBA seasons' game logs: every player's games since 1996-97 (regular season, play-in, playoffs), in one SQLite
file (data/history.db), for the player profile's season picker. A finished season never changes, so each is pulled once:

    python -m app.history          # every finished season not stored yet (1996-97 through DEFAULT_STATS_SEASON)

One stats.nba.com `leaguegamelog` call per season and type (regular season ~25k rows, ~1 s); the game id's first three
digits say which type a game is (002 / 005 / 004). The player card's Career tab also needs every player's name, position
and height (`playerindex`, one call) and his starts each season (`leaguedashplayerstats`, one call a season). Since 2026-11-25 stats.nba.com stalls Python's
HTTP client on big endpoints while curl with browser headers (Accept-Encoding with br included) answers at once, so the
pull shells out to curl. Run it on a PC and copy history.db to the server's data folder: stats.nba.com often blocks
cloud IPs. Every NBA draft since 1966 (`drafthistory`, one call) is stored with them, for Research's NBA Drafts tab."""

from __future__ import annotations

import argparse
import json
import sqlite3
import subprocess
import time
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlencode

from nba_fantasy_shared.models.players import GameLine
from nba_fantasy_shared.providers.nba_api_provider import game_line_from_row, season_label, season_start_year
from nba_fantasy_shared.scoring.formula import score_game

from . import config

FIRST_SEASON = "1996-97"
PLAYIN_FROM = "2019-20"  # the first season with a play-in game (2020's bubble)
FIRST_DRAFT = 1966   # earlier classes have picks without a number
SEASON_TYPES = (("Regular Season", "002"), ("PlayIn", "005"), ("Playoffs", "004"))  # stats.nba.com name, game id prefix
STAGES = {"005": "PI", "004": "PO"}
DB_NAME = "history.db"
FIELDS = tuple(GameLine.model_fields)
SPOTS = ("PG", "SG", "SF", "PF", "C")
CHART_SIZE = 15   # players on a past depth chart
# How far up the PG (0) to C (4) line each stats.nba.com position sits, before height, assists and rebounds (see spot_of).
BASE = {"G": -1.123, "G-F": -0.545, "F-G": -0.48, "F": -0.15, "F-C": 0.329, "C-F": 0.294, "C": 0.414}
HEADERS = ("User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
           "Referer: https://www.nba.com/", "Origin: https://www.nba.com", "Accept: application/json, text/plain, */*",
           "Accept-Language: en-US,en;q=0.9", "Accept-Encoding: gzip, deflate, br", "Connection: keep-alive")


def connect(path: Path) -> sqlite3.Connection:
    """Open (creating if needed) the history database: one row per player game, indexed by player and season, and by
    season and date (a season's opening night numbers its weeks), plus who the players are and their starts each season."""
    db = sqlite3.connect(path)
    db.execute(f"CREATE TABLE IF NOT EXISTS games ({', '.join(FIELDS)}, PRIMARY KEY (player_id, game_id))")
    db.execute("CREATE INDEX IF NOT EXISTS games_player ON games (player_id, season)")
    db.execute("CREATE INDEX IF NOT EXISTS games_season ON games (season, game_date)")
    db.execute("CREATE TABLE IF NOT EXISTS players (player_id INTEGER PRIMARY KEY, name, position, height)")
    db.execute("CREATE TABLE IF NOT EXISTS starts (season, player_id, starts, PRIMARY KEY (season, player_id))")
    db.execute("CREATE TABLE IF NOT EXISTS drafts (year INTEGER, pick INTEGER, round, player_id, name, team, team_id, team_name, school, PRIMARY KEY (year, pick))")
    return db


def _stats(endpoint: str, **params) -> list[dict]:
    """The rows of one stats.nba.com answer as dicts (via curl, see module doc)."""
    args = ["curl", "-s", "--compressed", "--max-time", "90", *(a for h in HEADERS for a in ("-H", h)),
            f"https://stats.nba.com/stats/{endpoint}?" + urlencode(params)]
    block = json.loads(subprocess.run(args, capture_output=True, check=True).stdout)["resultSets"][0]
    return [dict(zip(block["headers"], row)) for row in block["rowSet"]]


def fetch_season(season: str, season_type: str = "Regular Season") -> list[GameLine]:
    """Every player's game lines for one season and season type (SEASON_TYPES) from stats.nba.com."""
    return [game_line_from_row(r) for r in _stats("leaguegamelog", Counter=0, Direction="ASC", LeagueID="00", PlayerOrTeam="P",
                                                  Season=season, SeasonType=season_type, Sorter="DATE")]


def fetch_players() -> list[tuple]:
    """(id, name, position, height in inches) of every player in NBA history."""
    blank = dict.fromkeys(("College", "Country", "DraftPick", "DraftRound", "DraftYear", "Height", "Weight"), "")
    rows = _stats("playerindex", Historical=1, LeagueID="00", Season=config.DEFAULT_STATS_SEASON, SeasonType="Regular Season", TeamID=0, **blank)
    inches = lambda h: int(h.split("-")[0]) * 12 + int(h.split("-")[1]) if h and "-" in h else None
    return [(r["PERSON_ID"], f"{r['PLAYER_FIRST_NAME'] or ''} {r['PLAYER_LAST_NAME']}".strip(), r["POSITION"] or None, inches(r["HEIGHT"])) for r in rows]


def fetch_starts(season: str) -> list[tuple]:
    """(season, player id, games started) for everyone who started a regular-season game."""
    blank = dict.fromkeys(("College", "Conference", "Country", "DateFrom", "DateTo", "Division", "DraftPick", "DraftYear", "GameScope",
                           "GameSegment", "Height", "Location", "Outcome", "PlayerExperience", "PlayerPosition", "SeasonSegment",
                           "ShotClockRange", "VsConference", "VsDivision", "Weight"), "")
    rows = _stats("leaguedashplayerstats", LastNGames=0, LeagueID="00", MeasureType="Base", Month=0, OpponentTeamID=0, PORound=0,
                  PaceAdjust="N", PerMode="Totals", Period=0, PlusMinus="N", Rank="N", Season=season, SeasonType="Regular Season",
                  StarterBench="Starters", TeamID=0, TwoWay=0, **blank)
    return [(season, r["PLAYER_ID"], r["GP"]) for r in rows]


def fetch_drafts() -> list[tuple]:
    """Every pick since FIRST_DRAFT, as a row of `drafts`. The team is the one that made the pick, under its name then."""
    blank = dict.fromkeys(("College", "OverallPick", "RoundNum", "RoundPick", "Season", "TopX"), "")
    return [(int(r["SEASON"]), r["OVERALL_PICK"], r["ROUND_NUMBER"], r["PERSON_ID"], r["PLAYER_NAME"], r["TEAM_ABBREVIATION"], r["TEAM_ID"],
             f"{r['TEAM_CITY']} {r['TEAM_NAME']}", r["ORGANIZATION"])
            for r in _stats("drafthistory", LeagueID="00", TeamID=0, **blank) if int(r["SEASON"]) >= FIRST_DRAFT]


def store(db: sqlite3.Connection, lines: list[GameLine]) -> None:
    """Write game lines (a re-pulled season replaces its rows)."""
    db.executemany(f"INSERT OR REPLACE INTO games VALUES ({', '.join('?' * len(FIELDS))})",
                   [tuple(getattr(g, f) if f != "game_date" else g.game_date.isoformat() for f in FIELDS) for g in lines])
    db.commit()


def player_seasons(path: Path, player_id: int) -> list[str]:
    """The seasons a player has games in, newest first ([] when there is no history file)."""
    if not path.exists():
        return []
    with sqlite3.connect(path) as db:
        return [s for (s,) in db.execute("SELECT DISTINCT season FROM games WHERE player_id = ? ORDER BY season DESC", (player_id,))]


def career_id(path: Path, ids: list[int], birth_year: int) -> int | None:
    """Which of these NBA.com ids (players sharing a name) is the one born in `birth_year`: the only one whose first game
    in the history file came at 18 to 30, so a son is never given his father's career. None when unsure."""
    if not path.exists():
        return None
    with sqlite3.connect(path) as db:
        first = {i: db.execute("SELECT MIN(season) FROM games WHERE player_id = ?", (i,)).fetchone()[0] for i in ids}
    hits = [i for i, season in first.items() if season and 18 <= int(season[:4]) - birth_year <= 30]
    return hits[0] if len(hits) == 1 else None


def player_log(path: Path, player_id: int, season: str, scoring) -> list[dict]:
    """A player's games in one past season (regular season, play-in, playoffs), oldest first, shaped like the current
    season's log rows, with fantasy points in the league's scoring. week: Monday-to-Sunday weeks from the season's
    opening night, as Sleeper numbers them (week 1 is opening night's week), running on through the playoffs;
    stage: "PI" / "PO" for play-in and playoff games."""
    if not path.exists():
        return []
    with sqlite3.connect(path) as db:
        rows = db.execute(f"SELECT {', '.join(FIELDS)} FROM games WHERE player_id = ? AND season = ? ORDER BY game_date",
                          (player_id, season)).fetchall()
        opener = db.execute("SELECT MIN(game_date) FROM games WHERE season = ? AND game_id LIKE '002%'", (season,)).fetchone()[0]
    if not rows:
        return []
    start = date.fromisoformat(opener or rows[0][FIELDS.index("game_date")])
    monday = start - timedelta(days=start.weekday())
    out = []
    for row in rows:
        g = GameLine(**dict(zip(FIELDS, row)))
        out.append({"week": (g.game_date - monday).days // 7 + 1, "stage": STAGES.get(g.game_id[:3]),
                    "date": g.game_date.isoformat(), "team": g.team_abbr, "opp": g.opponent_abbr, "home": g.home, "win": g.win,
                    "fp": round(score_game(g, scoring).fpts, 2), "min": round(g.minutes, 1), "pts": g.pts, "reb": g.reb,
                    "ast": g.ast, "stl": g.stl, "blk": g.blk, "to": g.tov, "pf": g.pf, "fgm": g.fgm, "fga": g.fga,
                    "tpm": g.fg3m, "tpa": g.fg3a,
                    "ftm": g.ftm, "fta": g.fta, "pm": g.plus_minus})
    return out


def log_averages(rows: list[dict]) -> dict | None:
    """Per-game averages and shooting percentages of game-log rows (None for no games)."""
    if not rows:
        return None
    out = {k: round(sum(r[k] for r in rows) / len(rows), 2 if k == "fp" else 1)
           for k in ("min", "pts", "reb", "ast", "stl", "blk", "to", "pf", "tpm", "tpa", "fp")}
    for made, tried in (("fgm", "fga"), ("tpm", "tpa"), ("ftm", "fta")):
        shots = sum(r[tried] for r in rows)
        out[f"{made[:2]}_pct"] = round(100 * sum(r[made] for r in rows) / shots) if shots else None
    return out


def career(path: Path, player_id: int, scoring) -> list[dict]:
    """Every past season he played, newest first: his teams in the order he played for them, and his regular-season games
    and averages (a season with only playoff games counts those)."""
    out = []
    for season in player_seasons(path, player_id):
        log = player_log(path, player_id, season, scoring)
        games = [r for r in log if not r["stage"]] or log
        out.append({"season": season, "teams": list(dict.fromkeys(r["team"] for r in log)), "gp": len(games), "averages": log_averages(games)})
    return out


def draft_class(path: Path, year: int | None = None, teams_now: dict[int, str | None] | None = None) -> dict:
    """One NBA draft (the newest by default) in pick order, and the years there are. first_team: the team he first played for
    when that isn't the one that picked him (a move or a new name is the same team); before his first stored game it is his
    team now (teams_now). Known from the 1996 draft on, where the stored games start."""
    if not path.exists():
        return {"years": [], "year": year, "picks": []}
    with closing(connect(path)) as db:
        years = [y for (y,) in db.execute("SELECT DISTINCT year FROM drafts ORDER BY year DESC")]
        year = year or next(iter(years), None)
        franchise = dict(db.execute("SELECT DISTINCT team, team_id FROM drafts"))
        rows = db.execute("SELECT pick, round, player_id, name, team, team_name, school FROM drafts WHERE year = ? ORDER BY pick", (year,)).fetchall()
        picks = [dict(zip(("pick", "round", "player_id", "name", "team", "team_name", "school"), row)) for row in rows]
        for p in picks:
            first = None
            if year >= season_start_year(FIRST_SEASON):
                debut = db.execute("SELECT team_abbr FROM games WHERE player_id = ? ORDER BY game_date LIMIT 1", (p["player_id"],)).fetchone()
                first = debut[0] if debut else (teams_now or {}).get(p["player_id"])
            p["first_team"] = first if first and franchise.get(first) != franchise[p["team"]] else None
    return {"years": years, "year": year, "picks": picks}


def spot_of(position: str | None, height: int | None, minutes: float, ast: float, reb: float) -> float:
    """Where a player sits from PG (0) to C (4), from his stats.nba.com position (only guard / forward / center), height
    and assists and rebounds per 36 minutes. Fitted to Sleeper's positions of 377 players (2025-26); on players left out
    of the fit, 90% rounded to a position Sleeper lists for them and 99% were within one spot. 100 average minutes are
    mixed in so a few minutes of play can't move him far, and rebounds stop counting at 12 (Rodman was no center)."""
    per36 = (minutes + 100) / 36
    return -1.261 + 0.045 * (height or 79) + BASE.get(position, BASE["F"]) - 0.148 * (ast + 9) / per36 + 0.124 * min((reb + 17) / per36, 12)


def depth_chart(path: Path, season: str, team: str, player_id: int | None = None) -> dict[str, list[dict]]:
    """A past team's depth chart, PG to C, worked out from the regular season, since no source keeps the old ones: the five
    with the most starts are the starters, lined up smallest to biggest (spot_of); the rest follow by minutes, each at
    the spot nearest his own that isn't already deep. CHART_SIZE players, always including player_id. {} when unknown."""
    if not path.exists():
        return {}
    with closing(connect(path)) as db:
        # ponytail: starts are known per season, not per team, so a traded player's are split by games played for each;
        # one call per team and season would give the exact number.
        rows = db.execute("""SELECT g.player_id, p.name, p.position, p.height, SUM(g.team_abbr = :team) gp, COUNT(*) games,
                SUM(g.minutes * (g.team_abbr = :team)) here, SUM(g.minutes), SUM(g.ast), SUM(g.reb), COALESCE(s.starts, 0)
            FROM games g JOIN players p ON p.player_id = g.player_id LEFT JOIN starts s ON s.player_id = g.player_id AND s.season = g.season
            WHERE g.season = :season AND g.game_id LIKE '002%' GROUP BY g.player_id HAVING gp > 0 AND here > 0""",
                          {"season": season, "team": team}).fetchall()
    people = [{"player_id": pid, "name": name, "gp": gp, "min": round(here / gp, 1), "starts": round(starts * gp / games), "total": here,
               "spot": spot_of(position, height, minutes, ast, reb)}
              for pid, name, position, height, gp, games, here, minutes, ast, reb, starts in rows]
    people.sort(key=lambda p: (-p["starts"], -p["total"]))
    five, bench = people[:5], sorted(people[5:], key=lambda p: -p["total"])
    size = CHART_SIZE - len(five)
    bench = bench[:size - 1] + (next(([p] for p in bench[size - 1:] if p["player_id"] == player_id), None) or bench[size - 1:size])
    chart = [[p] for p in sorted(five, key=lambda p: p["spot"])] + [[] for _ in range(5 - len(five))]
    for p in bench:
        min(chart, key=lambda at: abs(p["spot"] - chart.index(at)) + 0.6 * len(at)).append(p)
    return {pos: [{k: p[k] for k in ("player_id", "name", "gp", "min", "starts")} for p in at] for pos, at in zip(SPOTS, chart)} if people else {}


def main() -> None:
    """Pull every finished season in the range that isn't stored yet (or all of them with --force), who the players are and every draft."""
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--from", dest="first", default=FIRST_SEASON)
    ap.add_argument("--to", dest="last", default=config.DEFAULT_STATS_SEASON)
    ap.add_argument("--force", action="store_true", help="re-pull seasons already stored")
    ap.add_argument("--db", type=Path, default=config.DEFAULT_DATA_DIR / DB_NAME)
    a = ap.parse_args()
    db = connect(a.db)
    have = set(db.execute("SELECT DISTINCT season, substr(game_id, 1, 3) FROM games"))
    for y in range(season_start_year(a.first), season_start_year(a.last) + 1):
        season = season_label(y)
        for kind, prefix in SEASON_TYPES:
            if (season, prefix) in have and not a.force or kind == "PlayIn" and season < PLAYIN_FROM:
                continue
            lines = fetch_season(season, kind)
            store(db, lines)
            print(f"{season} {kind}: {len(lines)} games", flush=True)
            time.sleep(1)
        if a.force or not db.execute("SELECT 1 FROM starts WHERE season = ?", (season,)).fetchone():
            db.executemany("INSERT OR REPLACE INTO starts VALUES (?, ?, ?)", fetch_starts(season))
            db.commit()
            print(f"{season} starts", flush=True)
            time.sleep(1)
    db.executemany("INSERT OR REPLACE INTO players VALUES (?, ?, ?, ?)", fetch_players())
    db.executemany("INSERT OR REPLACE INTO drafts VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", fetch_drafts())
    db.commit()
    print(f"{a.db}: {db.execute('SELECT COUNT(*) FROM games').fetchone()[0]} games, {a.db.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
