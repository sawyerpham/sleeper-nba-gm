"""Past NBA seasons' game logs: every player's games since 1996-97 (regular season, play-in, playoffs), in one SQLite
file (data/history.db), for the player profile's season picker. A finished season never changes, so each is pulled once:

    python -m app.history          # every finished season not stored yet (1996-97 through DEFAULT_STATS_SEASON)

One stats.nba.com `leaguegamelog` call per season and type (regular season ~25k rows, ~1 s); the game id's first three
digits say which type a game is (002 / 005 / 004). The player card's Career tab also needs every player's name, position
and height (`playerindex`, one call) and his starts each season (`leaguedashplayerstats`, one call a season). Since 2026-11-25 stats.nba.com stalls Python's
HTTP client on big endpoints while curl with browser headers (Accept-Encoding with br included) answers at once, so the
pull shells out to curl. Run it on a PC and copy history.db to the server's data folder: stats.nba.com often blocks
cloud IPs. Every NBA draft since 1966 (`drafthistory`, one call) is stored with them, for Research's NBA Drafts tab, with each
pick's NBA career averages and, from ESPN, his position, college averages and his college's conference that season."""

from __future__ import annotations

import argparse
import json
import re
import sqlite3
import subprocess
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlencode

from nba_fantasy_shared.models.players import GameLine
from nba_fantasy_shared.providers.nba_api_provider import game_line_from_row, season_label, season_start_year
from nba_fantasy_shared.reconcile.names import normalize_name
from nba_fantasy_shared.scoring.formula import score_game

from . import config

FIRST_SEASON = "1996-97"
PLAYIN_FROM = "2019-20"  # the first season with a play-in game (2020's bubble)
FIRST_DRAFT = 1966   # earlier classes have picks without a number
FIRST_ESPN = 2001   # ESPN's first draft
FIRST_COLLEGE = 2002   # its college seasons start at 2001-02; the 2001 class links to the wrong players
AVERAGES = ("gp", "min", "pts", "reb", "ast", "stl", "blk", "tpm", "tpa", "to")   # games, then per game (NbaDrafts.jsx's columns)
COUNTED_SINCE = {"stl": 1973, "blk": 1973, "to": 1977, "tpm": 1979, "tpa": 1979}   # the season the NBA started counting each
ESPN = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/seasons/{}/draft/rounds"
ESPN_COLLEGE = "https://site.web.api.espn.com/apis/common/v3/sports/basketball/mens-college-basketball/athletes/{}/stats"
ESPN_ACTIVE = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/athletes?limit=1000&active=true"
ESPN_CONFERENCES = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/mens-college-basketball/seasons/{}/types/2/groups/50/children?limit=100"   # 50 = Division I
# ESPN's short names that fans wouldn't know, or that are newer than the seasons stored.
CONFERENCE_NAMES = {"UAC": "WAC", "Metro": "MAAC", "A10": "Atlantic 10", "Am. East": "America East", "Indep.": "Independent"}
NO_EARLY_MEMBERS = ("Big South", "OVC", "Southland")   # conferences whose first seasons ESPN lists without members
SEASON_TYPES = (("Regular Season", "002"), ("PlayIn", "005"), ("Playoffs", "004"))  # stats.nba.com name, game id prefix
STAGES = {"005": "PI", "004": "PO"}
DB_NAME = "history.db"
FIELDS = tuple(GameLine.model_fields)
ORIGINS = json.loads((Path(__file__).parent / "schools.json").read_text(encoding="utf-8"))
SCHOOL_BY_LOGO = {logo: school for school, (_, logo, *_) in reversed(ORIGINS["schools"].items()) if logo}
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
    stats = ", ".join(f'"{k}"' for k in AVERAGES)
    db.execute(f"CREATE TABLE IF NOT EXISTS careers (player_id INTEGER PRIMARY KEY, {stats})")
    db.execute(f"CREATE TABLE IF NOT EXISTS college (year INTEGER, pick INTEGER, position, {stats}, PRIMARY KEY (year, pick))")
    db.execute(f"CREATE TABLE IF NOT EXISTS college_careers (player_id INTEGER PRIMARY KEY, year INTEGER, college TEXT, {stats})")
    db.execute("CREATE TABLE IF NOT EXISTS conferences (year INTEGER, college TEXT, conference, PRIMARY KEY (year, college))")
    return db


def _stats(endpoint: str, **params) -> list[dict]:
    """The rows of one stats.nba.com answer as dicts (via curl, see module doc)."""
    args = ["curl", "-s", "--compressed", "--max-time", "90", *(a for h in HEADERS for a in ("-H", h)),
            f"https://stats.nba.com/stats/{endpoint}?" + urlencode(params)]
    answer = json.loads(subprocess.run(args, capture_output=True, check=True).stdout)
    block = answer["resultSets"][0] if "resultSets" in answer else answer["resultSet"]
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
    """Every pick since FIRST_DRAFT, as a row of `drafts`. The team is the one that made the pick, under its name then.
    A high school is told apart from the college of the same name (Princeton, Oakland)."""
    blank = dict.fromkeys(("College", "OverallPick", "RoundNum", "RoundPick", "Season", "TopX"), "")
    school = lambda r: r["ORGANIZATION"] + (" High School" if r["ORGANIZATION_TYPE"] == "High School" and not re.search("Academy|School|Institute", r["ORGANIZATION"]) else "")
    return [(int(r["SEASON"]), r["OVERALL_PICK"], r["ROUND_NUMBER"], r["PERSON_ID"], r["PLAYER_NAME"], r["TEAM_ABBREVIATION"], r["TEAM_ID"],
             f"{r['TEAM_CITY']} {r['TEAM_NAME']}", school(r))
            for r in _stats("drafthistory", LeagueID="00", TeamID=0, **blank) if int(r["SEASON"]) >= FIRST_DRAFT]


def store_careers(db: sqlite3.Connection) -> None:
    """Every drafted player's regular-season averages through the last stored season: from his stored games when drafted since
    they start, else from the NBA's all-time lists. Those divide steals, blocks, turnovers and threes by the games that
    counted them only for the players with the longest careers; for the rest drafted before a stat was counted it stays empty."""
    first = season_start_year(FIRST_SEASON)
    db.execute("""INSERT OR REPLACE INTO careers SELECT player_id, COUNT(*), AVG(minutes), AVG(pts), AVG(reb), AVG(ast), AVG(stl), AVG(blk),
        AVG(fg3m), AVG(fg3a), AVG(tov) FROM games WHERE game_id LIKE '002%' AND player_id IN (SELECT player_id FROM drafts WHERE year >= ?)
        GROUP BY player_id""", (first,))
    cols = dict(zip(AVERAGES, ("GP", "MIN", "PTS", "REB", "AST", "STL", "BLK", "FG3M", "FG3A", "TOV")))
    lists = {mode: {r["PLAYER_ID"]: r for r in _stats("leagueleaders", LeagueID="00", PerMode=mode, Scope="S", Season="All Time",
                                                      SeasonType="Regular Season", StatCategory="PTS")} for mode in ("PerGame", "Totals")}
    for pid, year in db.execute("SELECT player_id, MAX(year) FROM drafts GROUP BY player_id HAVING MAX(year) < ?", (first,)).fetchall():
        if exact := lists["PerGame"].get(pid):
            row = [exact[c] for c in cols.values()]
        elif total := lists["Totals"].get(pid):
            row = [total["GP"], *(None if total[c] is None or year < COUNTED_SINCE.get(k, 0) else total[c] / total["GP"]
                                  for k, c in list(cols.items())[1:])]
        else:
            continue
        db.execute(f"INSERT OR REPLACE INTO careers VALUES ({', '.join('?' * (len(AVERAGES) + 1))})", (pid, *row))
    db.commit()


def _espn(url: str) -> dict:
    """One ESPN answer, tried three times; {} for a page it doesn't have."""
    for wait in (2, 10, None):
        try:
            request = urllib.request.Request(url.replace("http://", "https://"), headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=30) as answer:
                return json.load(answer)
        except OSError as exc:
            if getattr(exc, "code", None) == 404:
                return {}
            if wait is None:
                raise
            time.sleep(wait)
    return {}


def college_averages(stats: dict) -> list | None:
    """AVERAGES over a college career from ESPN's season rows (its own career line counts every season twice). None without games."""
    tables = {c["name"]: c for c in stats.get("categories") or []}
    if not {"averages", "totals"} <= tables.keys():
        return None
    total = dict.fromkeys(AVERAGES, 0.0)
    for per_game, sums in zip(tables["averages"]["statistics"], tables["totals"]["statistics"]):
        a, t = dict(zip(tables["averages"]["names"], per_game["stats"])), dict(zip(tables["totals"]["names"], sums["stats"]))
        made, tried = t["threePointFieldGoalsMade-threePointFieldGoalsAttempted"].split("-")
        games = float(a["gamesPlayed"])
        for k, v in zip(AVERAGES, (games, games * float(a["avgMinutes"]), t["points"], t["totalRebounds"], t["assists"], t["steals"], t["blocks"], made, tried, t["turnovers"])):
            total[k] += float(str(v).replace(",", ""))
    games = total.pop("gp")
    return [int(games), *(v / games for v in total.values())] if games else None


def fetch_college(year: int, names: dict[str, int]) -> list[tuple]:
    """One draft's rows of `college` from ESPN: position and college averages (empty for a player who didn't go). names: the
    class's normalized names and picks; a name ESPN spells differently takes the nearest pick left (it still counts forfeited
    ones, so its numbers can be off)."""
    picks = [(p["overall"], p["athlete"]["$ref"]) for r in _espn(ESPN.format(year)).get("items") or [] for p in r["picks"] if "athlete" in p]

    def one(ref: str) -> tuple:
        """One player's name and his row from the position on."""
        who = _espn(ref)
        link = re.search(r"college-basketball/athletes/(\d+)", (who.get("athlete") or {}).get("$ref", ""))
        stats = college_averages(_espn(ESPN_COLLEGE.format(link[1]))) if link and who.get("college") and year >= FIRST_COLLEGE else None
        return normalize_name(who.get("displayName")), ((who.get("position") or {}).get("abbreviation"), *(stats or [None] * len(AVERAGES)))

    with ThreadPoolExecutor(4) as pool:
        found = list(zip((overall for overall, _ in picks), pool.map(one, (ref for _, ref in picks))))
    left = set(names.values()) - {names.get(name) for _, (name, _) in found}
    out = []
    for overall, (name, row) in found:
        pick = names.get(name) or min(left, key=lambda p: (abs(p - overall), p), default=None)
        left.discard(pick)
        if pick:
            out.append((year, pick, *row))
    return out


def rostered(pool: Path) -> dict[str, int]:
    bios = json.loads(pool.read_text(encoding="utf-8"))["bios"] if pool.exists() else []
    return {normalize_name(b["full_name"]): int(b["source_id"]) for b in bios}


def last_college(stats: dict) -> tuple[int | None, str | None]:
    seasons = next((c["statistics"] for c in stats.get("categories") or [] if c["name"] == "averages"), [])
    last = max(seasons, key=lambda s: s["season"]["year"], default=None)
    return (last["season"]["year"], last["teamId"]) if last else (None, None)


def fetch_college_careers(wanted: dict[str, int]) -> list[tuple]:
    def one(ref: str) -> tuple | None:
        who = _espn(ref)
        player_id = wanted.get(normalize_name(who.get("displayName") or ""))
        link = re.search(r"/athletes/(\d+)", (who.get("collegeAthlete") or {}).get("$ref", ""))
        if not player_id or not link:
            return None
        try:
            stats = _espn(ESPN_COLLEGE.format(link[1]))
        except OSError as exc:
            print(f"{who['displayName']}: no answer from ESPN ({exc}), tried again next time", flush=True)
            return None
        return player_id, *last_college(stats), *(college_averages(stats) or [None] * len(AVERAGES))

    with ThreadPoolExecutor(4) as pool:
        found = {row[0]: row for row in pool.map(one, (p["$ref"] for p in _espn(ESPN_ACTIVE).get("items") or [])) if row}
    return list(found.values())


def store_college_careers(db: sqlite3.Connection, pool: Path, force: bool = False) -> None:
    have = {pid for (pid,) in db.execute("SELECT d.player_id FROM drafts d JOIN college c ON c.year = d.year AND c.pick = d.pick WHERE c.gp IS NOT NULL")}
    if not force:
        have |= {pid for (pid,) in db.execute("SELECT player_id FROM college_careers")}
    wanted = {name: pid for name, pid in rostered(pool).items() if pid not in have}
    if not wanted:
        return
    rows = fetch_college_careers(wanted)
    db.executemany(f"INSERT OR REPLACE INTO college_careers VALUES ({', '.join('?' * (len(AVERAGES) + 3))})", rows)
    db.commit()
    print(f"college stats of {sum(r[3] is not None for r in rows)} of {len(wanted)} players the draft pages don't cover", flush=True)


def fetch_conferences(year: int) -> list[tuple]:
    """(year, ESPN college id, conference) of every Division I college in the season that ended in `year`."""
    def one(ref: str) -> list[tuple]:
        """One conference's colleges."""
        conference = _espn(ref)
        teams = _espn(conference["teams"]["$ref"] + "&limit=100").get("items") or []
        return [(year, re.search(r"/teams/(\d+)", t["$ref"])[1], CONFERENCE_NAMES.get(conference["shortName"], conference["shortName"])) for t in teams]

    with ThreadPoolExecutor(4) as pool:
        return [row for rows in pool.map(one, (r["$ref"] for r in _espn(ESPN_CONFERENCES.format(year)).get("items") or [])) for row in rows]


def fill_conferences(db: sqlite3.Connection) -> None:
    """Give the seasons ESPN has no members for (NO_EARLY_MEMBERS) the conference's first known ones, but for colleges that
    were in another conference then."""
    for name in NO_EARLY_MEMBERS:
        db.execute("""INSERT OR IGNORE INTO conferences SELECT y.year, c.college, c.conference FROM conferences c,
                        (SELECT DISTINCT year FROM conferences) y, (SELECT MIN(year) first FROM conferences WHERE conference = ?) k
                      WHERE c.conference = ? AND c.year = k.first AND y.year < k.first""", (name, name))
    db.commit()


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


def drafted_position(listed: str | None, espn: str | None, height: int | None, career: dict | None) -> str | None:
    """A drafted player's lineup position: ESPN's, else worked out from his size and career (spot_of; nobody but a point guard
    averaged 8 assists per 36 minutes), else whatever is listed (G, F, C)."""
    if espn in SPOTS or not listed or not career or not career["min"]:
        return espn or listed
    minutes, ast, reb = (career["gp"] * (career[k] or 0) for k in ("min", "ast", "reb"))
    return "PG" if ast * 36 / minutes >= 8 else SPOTS[min(4, max(0, round(spot_of(listed, height, minutes, ast, reb))))]


def origin(school: str | None) -> tuple[str | None, str | None]:
    """A drafted player's college, school or club by its official name, and its logo (ESPN image path): a college's own, a
    club's country's flag ("Real Madrid Baloncesto (Spain)"), None when there is none."""
    if school in ORIGINS["schools"]:
        return tuple(ORIGINS["schools"][school][:2])
    if school in ORIGINS["teams"]:
        return tuple(ORIGINS["teams"][school])
    club = re.fullmatch(r"(.+?) \(([^()]+)\)", school or "")
    flag = ORIGINS["countries"].get(club[2]) if club else ORIGINS["clubs"].get(school)
    return (club[1] if club and flag else school or None), flag and f"countries/500/{flag}"


def school_short(school: str | None) -> str | None:
    """The short form of origin's name: a college's ESPN code (UCLA), or the NBA's name for one without a code. Others keep theirs."""
    _, _, *code = ORIGINS["schools"].get(school) or (None, None, origin(school)[0])
    return code[0] if code else re.sub(r" \([^()]+\)$", "", school).replace("Community College", "CC")


def _averages(row) -> dict | None:
    """A stored row of AVERAGES, rounded for the screen; None without games."""
    return {k: v if v is None or k == "gp" else round(v, 1) for k, v in zip(AVERAGES, row)} if row and row[0] else None


def school_name(school: str | None) -> str | None:
    if school not in ORIGINS["schools"]:
        return origin(school)[0]
    short = school_short(school)
    return short if "-" in school and re.match(r"U..|CSU", short) else school.replace("Community College", "CC")


def conferences_in(db: sqlite3.Connection, year: int) -> dict[str, str]:
    season = db.execute("SELECT year FROM conferences ORDER BY ABS(year - ?) LIMIT 1", (year,)).fetchone()
    return dict(db.execute("SELECT college, conference FROM conferences WHERE year = ?", season or (0,)))


def conference_of(school: str | None, conferences: dict[str, str]) -> str | None:
    logo = origin(school)[1] or ""
    if school not in ORIGINS["schools"] or not conferences or logo.startswith("countries"):
        return None
    return conferences.get(logo.split("/")[-1], "other")


def player_origin(path: Path, player_id: int, listed: str | None = None) -> dict | None:
    year, school, averages = None, None, None
    conferences: dict[str, str] = {}
    if path.exists():
        with closing(connect(path)) as db:
            drafted = db.execute("SELECT year, pick, school FROM drafts WHERE player_id = ? ORDER BY year DESC LIMIT 1", (player_id,)).fetchone()
            if drafted:
                year, pick, school = drafted
                averages = _averages((db.execute("SELECT * FROM college WHERE year = ? AND pick = ?", (year, pick)).fetchone() or (None,) * 3)[3:])
            career = db.execute("SELECT * FROM college_careers WHERE player_id = ?", (player_id,)).fetchone()
            if career:
                year, averages = year or career[1], averages or _averages(career[3:])
                school = school or SCHOOL_BY_LOGO.get(f"ncaa/500/{career[2]}")
            conferences = conferences_in(db, year) if year else {}
    school = school or (listed or "").strip(" -")
    if not school:
        return None
    name, logo = origin(school)
    return {"name": school_name(school), "school": name, "logo": logo, "conference": conference_of(school, conferences), "college": averages}


def draft_class(path: Path, year: int | None = None, teams_now: dict[int, str | None] | None = None) -> dict:
    """One NBA draft (the newest by default) in pick order, and the years there are. first_team: the team he first played for
    when that isn't the one that picked him (a move or a new name is the same team); before his first stored game it is his
    team now (teams_now). Known from the 1996 draft on, where the stored games start. career and college: AVERAGES, None
    without games; career runs through the season `through`. conference: his college's that season (before FIRST_COLLEGE its
    first known one), "other" for a college that wasn't in Division I, None for a player who didn't come from a college."""
    if not path.exists():
        return {"years": [], "year": year, "through": None, "picks": []}
    with closing(connect(path)) as db:
        years = [y for (y,) in db.execute("SELECT DISTINCT year FROM drafts ORDER BY year DESC")]
        year = year or next(iter(years), None)
        franchise = dict(db.execute("SELECT DISTINCT team, team_id FROM drafts"))
        rows = db.execute("SELECT pick, round, player_id, name, team, team_name, school FROM drafts WHERE year = ? ORDER BY pick", (year,)).fetchall()
        picks = [dict(zip(("pick", "round", "player_id", "name", "team", "team_name", "school"), row)) for row in rows]
        conferences = conferences_in(db, year) if year else {}
        for p in picks:
            first = None
            if year >= season_start_year(FIRST_SEASON):
                debut = db.execute("SELECT team_abbr FROM games WHERE player_id = ? ORDER BY game_date LIMIT 1", (p["player_id"],)).fetchone()
                first = debut[0] if debut else (teams_now or {}).get(p["player_id"])
            p["first_team"] = first if first and franchise.get(first) != franchise[p["team"]] else None
            espn, *college = (db.execute("SELECT * FROM college WHERE year = ? AND pick = ?", (year, p["pick"])).fetchone() or (None,) * 3)[2:]
            p["college"] = _averages(college)
            p["conference"] = conference_of(p["school"], conferences)
            p["school_name"], p["school_short"], (p["school"], p["logo"]) = school_name(p["school"]), school_short(p["school"]), origin(p["school"])
            p["career"] = _averages((db.execute("SELECT * FROM careers WHERE player_id = ?", (p["player_id"],)).fetchone() or (None,))[1:])
            listed, height = db.execute("SELECT position, height FROM players WHERE player_id = ?", (p["player_id"],)).fetchone() or (None, None)
            p["position"] = drafted_position(listed, espn, height, p["career"])
        through = db.execute("SELECT MAX(season) FROM games").fetchone()[0]
    return {"years": years, "year": year, "through": through, "picks": picks}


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
    store_careers(db)
    have = {y for (y,) in db.execute("SELECT DISTINCT year FROM college")}
    for (year,) in db.execute("SELECT DISTINCT year FROM drafts WHERE year >= ? ORDER BY year", (FIRST_ESPN,)).fetchall():
        if a.force or year not in have:
            rows = fetch_college(year, {normalize_name(n): p for n, p in db.execute("SELECT name, pick FROM drafts WHERE year = ?", (year,))})
            db.executemany(f"INSERT OR REPLACE INTO college VALUES ({', '.join('?' * (len(AVERAGES) + 3))})", rows)
            db.commit()
            print(f"{year} draft: {sum(r[3] is not None for r in rows)} of {len(rows)} with college stats", flush=True)
    have = {y for (y,) in db.execute("SELECT DISTINCT year FROM conferences")}
    for (year,) in db.execute("SELECT DISTINCT year FROM drafts WHERE year >= ? ORDER BY year", (FIRST_COLLEGE,)).fetchall():
        if a.force or year not in have:
            db.executemany("INSERT OR REPLACE INTO conferences VALUES (?, ?, ?)", fetch_conferences(year))
            db.commit()
            print(f"{year} conferences", flush=True)
    fill_conferences(db)
    store_college_careers(db, config.DEFAULT_DATA_DIR / config.nba_pool_rel(config.DEFAULT_ROSTER_SEASON), a.force)
    print(f"{a.db}: {db.execute('SELECT COUNT(*) FROM games').fetchone()[0]} games, {a.db.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
