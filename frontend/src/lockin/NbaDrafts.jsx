import React, { useState } from "react";
import { qs } from "../api.js";
import useGet from "../core/useGet.js";
import Icon from "../core/Icon.jsx";
import { useUiPref } from "../core/uiPrefs.js";
import { PosList, PosTag } from "../core/Pos.jsx";
import Skeleton from "../core/Skeleton.jsx";
import StatTable, { useSort } from "../core/StatTable.jsx";
import { AbbrTag, TeamTag, teamLogo } from "../core/TeamLink.jsx";
import { TEAMS } from "../core/PlayerSearch.jsx";
import { TeamHeadshot, TeamName } from "./SeasonPage.jsx";
import TagBar, { Picker, useTags } from "./TagBar.jsx";

/** Today's code for a team (the NBA's old lists say PHL, SAN); undefined when it has since moved or changed its name, so no logo or card. */
const codeNow = (abbr, name) => TEAMS.find((t) => t.name === name || t.abbr === abbr)?.abbr;

/** Logo and short code of a team, or only the code of one that is gone, with its name on hover. */
const Tag = ({ abbr, name }) => { const code = codeNow(abbr, name); return code ? <TeamTag abbr={code} /> : <span data-tip={name}>{abbr}</span>; };
export const STATS = [["gp", "GP"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["to", "TO"]];
// The classes whose college numbers are missing or cut short: ESPN's college seasons start at 2001-02.
const collegeNote = (year) => (year < 2002 ? "No college stats this far back. Conferences are the colleges' 2001-02 ones." : year < 2005 ? "College stats start with the 2001-02 season." : "");

/** The logo of a college (its dark-mode version on a dark page) or a country's flag, from ESPN's small-size image service. */
function OriginLogo({ path, size = "" }) {
  const url = (p) => `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${p}.png&h=88&w=88`, x = useUiPref("theme") === "x";   // the X theme is always dark
  return (
    <picture>
      {path.startsWith("ncaa") && <source media={x ? "all" : "(prefers-color-scheme: dark)"} srcSet={url(path.replace("/500/", "/500-dark/"))} />}
      <img className={`pic ${size}`} src={url(path)} alt="" loading="lazy" />
    </picture>
  );
}

const POS = ["PG", "SG", "SF", "PF", "C"];
const KINDS = ["name", "pos", "team", "from", "conf", "owner"];   // tag groups, shown in this order
const fold = (text) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();   // "doncic" finds Dončić
/** The teams of a pick as tag values, today's code or the name of one that is gone: who drafted him and who he first played for. */
const teamsOf = (p) => [codeNow(p.team, p.team_name) || p.team_name, p.first_team && (codeNow(p.first_team) || p.first_team)].filter(Boolean);
const TEAM_NAME = Object.fromEntries(TEAMS.map((t) => [t.abbr, t.name]));
const teamName = (v) => TEAM_NAME[v] || v;
// What each tag kind checks on a pick. A prospect listed only as G or F counts for both guard or both forward spots.
const TEST = {
  name: (p, v) => fold(`${p.name} ${p.school || ""} ${p.school_short || ""}`).includes(fold(v)),
  pos: (p, v) => p.pos.some((x) => x === v || (x.length === 1 && v.endsWith(x))),
  team: (p, v) => teamsOf(p).includes(v),
  from: (p, v) => p.school === v,
  conf: (p, v) => p.conference === v,   // "other": a college outside Division I; null for a player who skipped college
};

/** A career (games, then per-game averages) with this season's games added. Either may be missing. */
export function withSeason(career, season) {
  if (!career || !season?.gp) return career || (season?.gp ? season : null);
  const gp = career.gp + season.gp;
  return Object.fromEntries(STATS.map(([k]) => [k, k === "gp" ? gp : (career[k] * career.gp + season[k] * season.gp) / gp]));
}

/** Research's NBA Drafts tab: one draft class, picked by year, with a divider before each round. Rows are laid out like the
 *  Players tab's: photo with the logo of the team he plays for now, name, team and positions. Then the team that picked him,
 *  with an arrow to the one he first played for when it was another (a draft-night trade), the college or club he came from,
 *  who has him in this fantasy league (nothing once he is out of the NBA), and his averages: an NBA line, and a college line in its own color when there is one. The filter bar is the Players tab's; its
 *  tags stay when the year changes. Every column sorts; stat columns by the line chosen in the label column's header. players: the Players tab's rows, for this season's games and who has him; teamOf: the fantasy teams by roster id; owners: that tab's Fantasy team filter (its menu, tag label and test). A player in this season's pool opens his card. */
export default function NbaDrafts({ leagueId, openPid, players, teamOf, owners }) {
  const [year, setYear] = useState("");   // "" = the newest class
  const d = useGet(`/leagues/${leagueId}/season/nba-draft` + (year ? qs({ year }) : ""), { fallback: { error: "Couldn't load the draft." } });
  const filter = useTags(KINDS), { th, order, sort } = useSort();
  const [line, setLine] = useState("career");   // which line a stat column sorts by: "career" (NBA) or "college"
  const [years, setYears] = useState([]);
  if (d?.years && d.years.length !== years.length) setYears(d.years);   // kept, so the menu stays while a class loads
  if (d && !d.error && !d.years.length) return <div className="muted nd-none">No drafts stored yet.</div>;
  const seasonOf = d?.add_season ? Object.fromEntries(players.map((p) => [p.player_id, p.season])) : {};
  const ownerOf = Object.fromEntries(players.map((p) => [p.player_id, teamOf[p.owner]]));
  // A player out of the NBA is no free agent: he matches no Fantasy team tag.
  const test = { ...TEST, owner: (p, v) => !!(ownerOf[p.player_id] || p.team_now) && owners.fits({ owner: ownerOf[p.player_id]?.roster_id }, v) };
  const num = (row, k) => (row?.[k] == null ? "-" : k === "gp" ? row.gp : row[k].toFixed(1));
  const all = (d?.picks || []).map((p) => ({ ...p, career: withSeason(p.career, seasonOf[p.player_id]) })), note = collegeNote(Number(year || years[0]));
  const picks = order(all.filter((p) => filter.fits(p, test)), (p, k) => ({ pick: p.pick, name: p.name, team: codeNow(p.team, p.team_name) || p.team, from: p.school_short || null, owner: ownerOf[p.player_id]?.name ?? null })[k] ?? p[line]?.[k]);
  const rounds = !sort || sort.k === "pick";   // any other order mixes the rounds, so no dividers
  const uniq = (list) => [...new Set(list.filter(Boolean))].sort((a, b) => teamName(a).localeCompare(teamName(b)));
  const conferences = uniq(all.map((p) => p.conference)), divisionOne = conferences.filter((c) => c !== "other");
  const logos = Object.fromEntries(all.map((p) => [p.school, p.logo]));
  const tagLabel = ({ kind, value }) => {
    if (kind === "pos") return <PosTag text={value} />;
    if (kind === "owner") return owners.label({ kind, value });
    if (kind === "conf") return value !== "other" ? value : Number(year || years[0]) < 2002 ? "Other colleges" : "Below Division I";
    if (kind === "team") return <>{TEAM_NAME[value] && <img className="pic sm pl-logo" src={teamLogo(value)} alt="" />}{teamName(value)}</>;
    return <>{logos[value] && <OriginLogo path={logos[value]} size="sm" />}{value}</>;
  };
  return (
    <div data-testid="nba-drafts">
      <TagBar filter={filter} searches="Search players or colleges, Enter to tag" label={tagLabel}
        pickers={[["pos", "Position", POS], ["team", "Team", uniq(all.flatMap(teamsOf))], ["from", "From", uniq(all.map((p) => p.school))],
          ...(conferences.length ? [["conf", "College conference", [{ head: "Division I", group: divisionOne }, ...divisionOne, ...conferences.filter((c) => c === "other")]]] : []), owners.pick]}>
        <Picker single title={years.length ? `${year || years[0]} draft` : "Draft"} values={years.map(String)} label={(y) => `${y} draft`} has={(y) => y === String(year || years[0])} toggle={setYear} testid="draft-year" />
      </TagBar>
      {years.length > 0 && note && <div className="log-head small muted">{note}</div>}
      {!d ? <Skeleton kind="nbaDraft" label="Loading the draft" /> : d.error ? <div className="warn-text">{d.error}</div> : (
        <div className="players-scroll">
          <StatTable className="wv-table nd-table">
            <thead><tr>{th("pick", "#", "Pick")}{th("name", "Player")}{th("team", "Drafted by")}{th("from", "From")}{th("owner", "Fantasy owner", "The fantasy team that has him")}
              <th className="nd-level clickable" data-tip="The line the stat columns sort by. Click to switch." onClick={() => setLine(line === "career" ? "college" : "career")} data-testid="draft-line">
                <div className={line === "college" ? "nd-college" : ""}><span>{line === "career" ? "NBA" : "College"}</span></div></th>
              {STATS.map(([k, l]) => th(k, l, `${line === "career" ? "NBA career" : "College"}${k === "gp" ? " games" : ", per game"}`))}</tr></thead>
            <tbody>{picks.map((p, i) => {
              const { career } = p, owner = ownerOf[p.player_id];
              return (
                <React.Fragment key={p.pick}>
                  {rounds && p.round !== picks[i - 1]?.round && <tr className="log-break"><td colSpan={6 + STATS.length}><div className="log-break-line">Round {p.round}</div></td></tr>}
                  <tr className={p.card ? "clickable" : ""} onClick={p.card ? () => openPid(p.player_id) : undefined}>
                    <td className="num"><strong>{p.pick}</strong></td>
                    <td><div className="wv-player"><TeamHeadshot src={`https://cdn.nba.com/headshots/nba/latest/260x190/${p.player_id}.png`} name={p.name} team={p.team_now} />
                      <div><strong>{p.name}</strong><div className="small muted">{p.team_now && <AbbrTag abbr={p.team_now} link />} <PosList list={p.pos} /></div></div></div></td>
                    <td className="nd-by">{p.first_team
                      ? <span className="nd-move"><Tag abbr={p.team} name={p.team_name} /><Icon name="arrow-right" size={20} label="traded, first played for" /><Tag abbr={p.first_team} /></span>
                      : <Tag abbr={p.team} name={p.team_name} />}</td>
                    <td className="nd-from"><div>{p.logo ? <OriginLogo path={p.logo} /> : <span className="pic" />}<span data-tip={p.school_short === p.school ? undefined : p.school}>{p.school_short}</span></div></td>
                    <td className="players-owner">{owner ? <TeamName t={owner} mine={owner.is_user} /> : <span className={p.team_now ? "muted" : "muted nd-gone"}>{p.team_now ? "Free agent" : "-"}</span>}</td>
                    <td className="nd-level"><div><span>NBA</span></div>{p.college && <div className="nd-college"><span>Col<i>lege</i></span></div>}</td>
                    {STATS.map(([k]) => <td key={k} className="num"><div className={career ? "" : "muted"}>{num(career, k)}</div>{p.college && <div className="nd-college">{num(p.college, k)}</div>}</td>)}
                  </tr>
                </React.Fragment>
              );
            })}</tbody>
          </StatTable>
          {!picks.length && <div className="muted nd-none">No picks match.</div>}
        </div>
      )}
    </div>
  );
}
