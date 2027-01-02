import { useState } from "react";
import { qs } from "../api.js";
import { initialsOf } from "../core/Headshot.jsx";
import { TEAMS } from "../core/PlayerSearch.jsx";
import TeamLink, { teamLogo } from "../core/TeamLink.jsx";
import useGet from "../core/useGet.js";

export const STATS = [["gp", "GP"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["to", "TO"]];
export const LOOK_STATS = STATS.filter(([k]) => !["min", "to"].includes(k));
export const BEST_STATS = LOOK_STATS.filter(([k]) => k !== "gp");
export const FIRST_PICKS = 10, BEST_PICKS = 5;
export const BEST_TIP = "Most points, rebounds, assists, steals and blocks a game, minus turnovers, among players with at least a quarter of the games of the class's most used player";
export const STAR_STATS = [["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"]];
export const LINES = [["career", "NBA stats"], ["college", "College stats"]];
export const POS = ["PG", "SG", "SF", "PF", "C"];
const LONGEST_CAREER = 23, FIRST_COLLEGE_STATS = 2002, FULL_COLLEGE_STATS = 2005;
const TEAM_NAME = Object.fromEntries(TEAMS.map((t) => [t.abbr, t.name]));

const OLD_TEAM = { CHH: "Charlotte Hornets", NJN: "New Jersey Nets", NOH: "New Orleans Hornets", NOK: "New Orleans/Oklahoma City Hornets", SEA: "Seattle SuperSonics", VAN: "Vancouver Grizzlies" };

const codeNow = (abbr, name) => TEAMS.find((t) => t.name === name || t.abbr === abbr)?.abbr;
const fold = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const firstTeam = (p) => p.first_team && (codeNow(p.first_team, OLD_TEAM[p.first_team]) || p.first_team);
const teamsOf = (p) => [codeNow(p.team, p.team_name) || p.team_name, OLD_TEAM[firstTeam(p)] || firstTeam(p)].filter(Boolean);

export const isNbaTeam = (v) => v in TEAM_NAME;
export const teamName = (v) => TEAM_NAME[v] || v;
export const photoOf = (p, size = "260x190") => `https://cdn.nba.com/headshots/nba/latest/${size}/${p.player_id}.png`;
export const conferenceName = (conf, year) => (conf !== "other" ? conf : year < FIRST_COLLEGE_STATS ? "Other colleges" : "Below Division I");
export const statText = (row, k) => (row?.[k] == null ? "-" : k === "gp" ? row.gp : row[k].toFixed(1));
export const statTip = (line, k) => `${line === "career" ? "NBA career" : "College"}${k === "gp" ? " games" : ", per game"}`;

function noteFor(year) {
  if (year < FIRST_COLLEGE_STATS) return "No college stats this far back. Conferences are the colleges' 2001-02 ones.";
  return year < FULL_COLLEGE_STATS ? "College stats start with the 2001-02 season." : "";
}

export function withSeason(career, season) {
  if (!career || !season?.gp) return career || (season?.gp ? season : null);
  const gp = career.gp + season.gp;
  return Object.fromEntries(STATS.map(([k]) => [k, k === "gp" ? gp : (career[k] * career.gp + season[k] * season.gp) / gp]));
}

function originsOf(picks) {
  const found = new Map();
  picks.filter((p) => p.school).forEach((p) => found.set(p.school, { school: p.school, name: p.school_name, logo: p.logo, picks: (found.get(p.school)?.picks || 0) + 1 }));
  return [...found.values()].sort((a, b) => b.picks - a.picks || a.name.localeCompare(b.name));
}

export function useDraftClass({ leagueId, players, teamOf, fitsOwner, startYear, fixedYear }) {
  const [chosen, setPicked] = useState(startYear ? String(startYear) : "");
  const picked = fixedYear ? String(fixedYear) : chosen;
  const [line, setLine] = useState("career");
  const [years, setYears] = useState([]);
  const d = useGet(`/leagues/${leagueId}/season/nba-draft` + (picked ? qs({ year: picked }) : ""), { fallback: { error: "Couldn't load the draft." } });
  if (d?.years && d.years.length !== years.length) setYears(d.years);

  const playerOf = Object.fromEntries(players.map((p) => [p.player_id, p]));
  const picks = (d?.picks || []).map((p) => {
    const now = playerOf[p.player_id];
    return { ...p, career: withSeason(p.career, d.add_season ? now?.season : null), owner: teamOf[now?.owner], injury_tag: now?.injury_tag };
  });
  const [settled, setSettled] = useState(null);
  if (d?.picks && settled !== d) setSettled(d);
  const filterPicks = d ? picks : (settled?.picks || []).map((p) => ({ ...p, owner: teamOf[playerOf[p.player_id]?.owner] }));
  const year = Number(picked) || years[0], at = years.indexOf(year);
  const hasCollege = filterPicks.some((p) => p.college), shown = hasCollege ? line : "career";
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => teamName(a).localeCompare(teamName(b)));
  const conferences = uniq(filterPicks.map((p) => p.conference));
  return {
    picks, year, years, lineOffered: d ? hasCollege : year >= FIRST_COLLEGE_STATS, shown, line, setLine,
    opening: !d && !settled, likelyPlaying: year >= years[0] - LONGEST_CAREER, loading: !d, error: d?.error, empty: !!d && !d.error && !d.years.length,
    setYear: (y) => setPicked(String(y)), before: years[at + 1], after: at > 0 ? years[at - 1] : undefined,
    note: year ? noteFor(year) : "",
    stillPlaying: filterPicks.some((p) => p.owner || p.team_now),
    origins: originsOf(filterPicks), teams: uniq(filterPicks.flatMap(teamsOf)),
    best: bestOf(picks), unplaced: picks.filter((p) => !p.pos.length).length,
    conferences: [...conferences.filter((c) => c !== "other"), ...conferences.filter((c) => c === "other")],
    test: {
      name: (p, v) => fold(`${p.name} ${p.school || ""} ${p.school_name || ""} ${p.school_short || ""}`).includes(fold(v.trim())),
      pos: (p, v) => p.pos.some((x) => x === v || (x.length === 1 && v.endsWith(x))),
      team: (p, v) => teamsOf(p).includes(v),
      from: (p, v) => p.school === v,
      conf: (p, v) => p.conference === v,
      owner: (p, v) => !!(p.owner || p.team_now) && fitsOwner({ owner: p.owner?.roster_id }, v),
    },
    sortValue: (p, k) => ({ pick: p.pick, name: p.name, team: codeNow(p.team, p.team_name) || p.team, from: p.school_name || null, owner: p.owner?.name ?? null })[k] ?? p[shown]?.[k],
  };
}

const worth = ({ career: c }) => ["pts", "reb", "ast", "stl", "blk"].reduce((sum, k) => sum + (c[k] || 0), 0) - (c.to || 0);

function bestOf(picks) {
  const played = picks.filter((p) => p.career?.gp);
  const enough = Math.max(0, ...played.map((p) => p.career.gp)) / 4;
  return played.filter((p) => p.career.gp >= enough).sort((a, b) => worth(b) - worth(a)).slice(0, BEST_PICKS);
}

export function useDraftLook({ s, leagueId }) {
  const { year: opened, pid } = s.cur.draft;
  const season = useGet(`/leagues/${leagueId}/season/players`, { fallback: { players: [] } });
  const draft = useDraftClass({ leagueId, players: season?.players || [], teamOf: {}, fixedYear: s.cur.view?.year || opened });
  const { picks } = draft;
  return {
    ...draft, pid, loading: draft.loading || !season, firstCount: Math.min(FIRST_PICKS, picks.length),
    error: draft.error || (!draft.loading && !picks.length ? "This draft isn't stored yet." : undefined),
    first: picks.filter((p, i) => i < FIRST_PICKS || p.player_id === pid),
  };
}

export const unplacedNote = (n) => `${n} ${n === 1 ? "pick has" : "picks have"} no position listed.`;

export function DraftedBy({ p }) {
  const code = codeNow(p.team, p.team_name), playedFor = firstTeam(p);
  return (
    <span className="nd-by">
      {code ? <TeamLink abbr={code}><img className="pic" src={teamLogo(code)} alt="" /></TeamLink> : <span className="pic nd-initials" aria-hidden="true">{initialsOf(p.team_name)}</span>}
      <span>{code ? <TeamLink abbr={code} /> : <span data-tip={p.team_name}>{p.team}</span>}
        {playedFor && <small className="muted" data-tip="Traded before his first game">to <TeamLink abbr={isNbaTeam(playedFor) ? playedFor : null}>{playedFor}</TeamLink></small>}</span>
    </span>
  );
}
