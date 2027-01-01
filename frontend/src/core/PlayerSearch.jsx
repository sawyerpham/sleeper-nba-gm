import { useEffect, useRef, useState } from "react";
import Headshot from "./Headshot.jsx";
import { PosList } from "./Pos.jsx";
import { AbbrTag, teamLogo } from "./TeamLink.jsx";
import { api, qs } from "../api.js";
import Icon from "./Icon.jsx";
import { ClearSearch } from "./SearchInput.jsx";

export const TEAMS = ("ATL Atlanta Hawks,BOS Boston Celtics,BKN Brooklyn Nets,CHA Charlotte Hornets,CHI Chicago Bulls,CLE Cleveland Cavaliers," +
  "DAL Dallas Mavericks,DEN Denver Nuggets,DET Detroit Pistons,GSW Golden State Warriors,HOU Houston Rockets,IND Indiana Pacers," +
  "LAC LA Clippers,LAL Los Angeles Lakers,MEM Memphis Grizzlies,MIA Miami Heat,MIL Milwaukee Bucks,MIN Minnesota Timberwolves," +
  "NOP New Orleans Pelicans,NYK New York Knicks,OKC Oklahoma City Thunder,ORL Orlando Magic,PHI Philadelphia 76ers,PHX Phoenix Suns," +
  "POR Portland Trail Blazers,SAC Sacramento Kings,SAS San Antonio Spurs,TOR Toronto Raptors,UTA Utah Jazz,WAS Washington Wizards")
  .split(",").map((t) => ({ abbr: t.slice(0, 3), name: t.slice(4) }));
/** A team's name without its city: "Warriors" for GSW (the code itself when unknown). */
export const mascot = (abbr) => TEAMS.find((t) => t.abbr === abbr)?.name.match(/Trail Blazers|\S+$/)[0] || abbr;

/** An NBA team's full name, old franchises included (stats.nba.com's codes in past seasons); the code itself when unknown. */
const PAST_TEAMS = { CHH: "Charlotte Hornets", NJN: "New Jersey Nets", NOH: "New Orleans Hornets", NOK: "New Orleans/Oklahoma City Hornets", SEA: "Seattle SuperSonics", VAN: "Vancouver Grizzlies" };
export const teamName = (abbr) => PAST_TEAMS[abbr] || TEAMS.find((t) => t.abbr === abbr)?.name || abbr;

const RECENT_KEY = "da.recent", RECENT_MAX = 8;
const idOf = (r) => (r.roster_id != null ? `m${r.roster_id}` : r.abbr || r.player_id);
const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || {}; } catch { return {}; } };
/** What a recent search keeps: enough to draw its row and open it again (no "drafted by", which would go stale). */
const slim = ({ roster_id, user, name, abbr, player_id, sleeper_id, full_name, team_abbr, eligibility, has_stats }) =>
  ({ roster_id, user, name, abbr, player_id, sleeper_id, full_name, team_abbr, eligibility, has_stats });

/** Search box over players, plus NBA teams (with onSelectTeam) and the league's managers (managers = data.teams, with onSelectManager).
    recent: a magnifying glass in the box, and while nothing is typed the last RECENT_MAX results opened (per league, in this browser). */
export default function PlayerSearch({ leagueId, onSelect, onSelectTeam, managers, onSelectManager, testId = "search-input", recent = false }) {
  const [past, setPast] = useState(() => (recent ? readRecent()[leagueId] || [] : []));
  useEffect(() => { if (recent) setPast(readRecent()[leagueId] || []); }, [recent, leagueId]);
  const savePast = (rows) => {
    setPast(rows);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify({ ...readRecent(), [leagueId]: rows })); } catch { /* storage blocked */ }
  };
  const [q, setQ] = useState("");
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false), [answered, setAnswered] = useState(""), [settled, setSettled] = useState("");
  const timer = useRef(null);
  const input = useRef(null);

  const needle = q.trim().toLowerCase();
  const teams = onSelectTeam && needle.length >= 2 ? TEAMS.filter((t) => t.abbr.toLowerCase() === needle || t.name.toLowerCase().includes(needle)) : [];
  const settledNeedle = settled.trim().toLowerCase();
  const mgrs = onSelectManager && managers && needle.length >= 2 && settledNeedle.length >= 2
    ? managers.filter((m) => [m.user, m.name].some((x) => x?.toLowerCase().includes(settledNeedle))) : [];

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      setSettled("");
      return undefined;
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      api.get("/players" + qs({ q, limit: 12, league_id: leagueId, everything: recent || undefined })).then((rows) => {
        setHits(rows);
        setAnswered(q);
        setSettled(q);
        if (document.activeElement === input.current) setOpen(true);
      }).catch(() => { setHits([]); setSettled(q); });
    }, 150);
    return () => clearTimeout(timer.current);
  }, [q, leagueId]);

  const choose = (p) => {
    setOpen(false);
    setQ("");
    input.current?.blur();
    if (recent) savePast([slim(p), ...past.filter((r) => idOf(r) !== idOf(p))].slice(0, RECENT_MAX));
    p.roster_id != null ? onSelectManager(p.roster_id) : p.abbr ? onSelectTeam(p.abbr) : onSelect(p);
  };
  // A misspelling comes back as the closest players, teams and managers (close): only shown when nothing here matches as typed.
  const found = hits.filter((r) => !r.close || !(mgrs.length || teams.length))
    .map((r) => (r.roster_id != null ? managers?.find((m) => m.roster_id === r.roster_id) : r.abbr ? TEAMS.find((t) => t.abbr === r.abbr) : r)).filter(Boolean);
  const rows = needle ? [...teams, ...found, ...mgrs] : [];
  const showPast = !needle && past.length > 0;

  /** One result: a manager, an NBA team or a player. `extra`: what goes at its right end. */
  const row = (r, extra) => r.roster_id != null ? (
    <div key={idOf(r)} onClick={() => choose(r)} data-testid={`search-manager-${r.roster_id}`}>
      <Headshot src={managers?.find((m) => m.roster_id === r.roster_id)?.avatar} name={r.user || r.name} size="sm" />
      <span className="search-name" data-press>{r.user || r.name} {r.user && r.name !== r.user && <span className="muted">{r.name}</span>}</span>{extra}
    </div>
  ) : r.abbr ? (
    <div key={idOf(r)} onClick={() => choose(r)} data-testid={`search-team-${r.abbr}`}>
      <img className="pic sm search-logo" src={teamLogo(r.abbr)} alt="" />
      <span className="search-name" data-press>{r.name} <span className="abbr-tag">{r.abbr}</span></span>{extra}
    </div>
  ) : (
    <div key={idOf(r)} onClick={() => choose(r)} data-testid={`search-result-${r.player_id}`}>
      <Headshot sleeperId={r.sleeper_id} name={r.full_name} size="sm" />
      <span className="search-name" data-press>{r.full_name} <span className="muted"><AbbrTag abbr={r.team_abbr} /> {r.eligibility?.length ? <PosList list={r.eligibility} /> : "no position"}</span></span>
      {r.drafted_by && <span className="badge">drafted</span>}
      {!recent && !r.has_stats && <span className="badge warn">no stats</span>}{extra}
    </div>
  );

  const move = (e) => {
    if (e.key === "Escape") { input.current?.focus(); setOpen(false); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const stops = [input.current, ...e.currentTarget.querySelectorAll(".search-name")];
    const next = stops[stops.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1)];
    e.preventDefault();
    next?.focus();
  };

  return (
    <div className="search-wrap" onKeyDown={move} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <Icon name="search" className="search-glass" />
      <input
        ref={input}
        type="text"
        value={q}
        placeholder="Search"
        aria-label={recent ? "Search players, teams and managers" : "Search players"}
        autoComplete="off"
        data-testid={testId}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && rows.length) choose(rows[0]);
        }}
      />
      {open && (showPast || rows.length > 0) && (
        <div className="dropdown" onMouseDown={(e) => e.preventDefault() /* keeps the box focused, so a tap here doesn't close the list first */}>
          {showPast && <header className="search-recent"><strong>Recent</strong><button type="button" onClick={() => savePast([])} data-testid="recent-clear">Clear all</button></header>}
          {showPast ? past.map((r) => row(r, (
            <button type="button" className="search-x" aria-label={`Remove ${r.full_name || r.user || r.name}`} data-testid="recent-remove"
              onClick={(e) => { e.stopPropagation(); input.current?.focus(); savePast(past.filter((x) => x !== r)); }}><Icon name="x" /></button>
          ))) : rows.map((r) => row(r))}
        </div>
      )}
      {open && needle && answered === q && !rows.length && <div className="dropdown"><p className="search-none muted small" role="status">No matches</p></div>}
      {q && <ClearSearch input={input} onClear={() => setQ("")} />}
    </div>
  );
}
