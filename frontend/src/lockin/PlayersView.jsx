import { useEffect, useState } from "react";
import useGet from "../core/useGet.js";
import Skeleton from "../core/Skeleton.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosList, PosTag } from "../core/Pos.jsx";
import StatTable, { useSort } from "../core/StatTable.jsx";
import TeamLink, { AbbrTag, teamLogo } from "../core/TeamLink.jsx";
import { TeamHeadshot, TeamName } from "./SeasonPage.jsx";
import { TEAMS } from "../core/PlayerSearch.jsx";
import { CONF_OF, DIV, DIVISIONS, divOf, inDiv } from "../core/divisions.js";
import TagBar, { useTags } from "./TagBar.jsx";
import NbaDrafts from "./NbaDrafts.jsx";

export const STATS = [["fp", "FP/G"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["to", "TO"]];
const POS = ["PG", "SG", "SF", "PF", "C"];
export const VIEWS = [["players", "Players"], ["teams", "Teams"], ["drafts", "NBA Drafts"]];
const KINDS = ["name", "pos", "conf", "div", "owner"];   // tag groups, shown in this order
const FREE = "free", TAKEN = "taken";
const TEAM_NAME = Object.fromEntries(TEAMS.map((t) => [t.abbr, t.name]));
const winPct = (r) => r.wins / Math.max(r.wins + r.losses, 1);

/** After the draft: every player and every NBA team, sortable by their season numbers, and past NBA draft classes; a player opens his card. */
export default function PlayersView({ leagueId, data, openPid, start, onStartUsed }) {
  const [startYear] = useState(start.year);
  useEffect(() => onStartUsed(), []);
  const res = useGet(`/leagues/${leagueId}/season/players`, { fallback: { error: "Couldn't load the players." } });
  // The open tab (VIEWS), remembered across reloads.
  const [view, setViewState] = useState(() => { try { return VIEWS.find(([k]) => k === localStorage.getItem("da.playersView"))?.[0] || "players"; } catch { return "players"; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem("da.playersView", v); } catch { /* storage blocked */ } };
  const [draftsOpened, setDraftsOpened] = useState(false);
  if (view === "drafts" && !draftsOpened) setDraftsOpened(true);
  const filter = useTags(KINDS, start.free ? [{ kind: "owner", value: FREE }] : []), { q, of } = filter;
  const ps = useSort(), ts = useSort();
  if (!res) return <Skeleton kind="players" label="Loading players" />;
  if (res.error) return <div className="panel waivers warn-text">{res.error}</div>;

  const teamOf = Object.fromEntries(data.teams.map((t) => [t.roster_id, t]));
  const test = {
    name: (p, v) => p.name.toLowerCase().includes(v.toLowerCase()),
    pos: (p, v) => p.pos.includes(v),
    conf: (p, v) => CONF_OF[p.team] === v,
    div: (p, v) => inDiv(p.team, v),
    owner: (p, v) => (v === FREE ? p.owner == null : v === TAKEN ? p.owner != null : String(p.owner) === v),
  };
  const shown = res.players.filter((p) => filter.fits(p, test));
  const byFp = (rows) => [...rows].sort((a, b) => (b.season?.fp ?? -1) - (a.season?.fp ?? -1));
  // Rank: 1 = most FP/G among every player, whatever the filters or the sort.
  const rank = new Map(byFp(res.players).map((p, i) => [p.sleeper_id, i + 1]));
  const players = ps.order(byFp(shown), (p, k) => (k === "name" ? p.name : k === "age" ? p.age : k === "owner" ? teamOf[p.owner]?.name ?? null : p.season?.[k]));

  // Fantasy teams in standings order, for the Fantasy team menu.
  const standing = [...data.teams].sort((x, y) => y.wins - x.wins || y.fpts - x.fpts);
  // NBA teams, best record first; a row shows that team's players.
  const teamName = (abbr) => TEAM_NAME[abbr] || abbr;
  const confTags = of("conf"), divTags = of("div"), nameTags = of("name");
  const named = (r, w) => `${r.abbr} ${teamName(r.abbr)}`.toLowerCase().includes(w.toLowerCase());
  const teamFits = (r) => (!confTags.length || confTags.some((t) => CONF_OF[r.abbr] === t.value)) && (!divTags.length || divTags.some((t) => inDiv(r.abbr, t.value)))
    && (!nameTags.length || nameTags.some((t) => named(r, t.value))) && (!q || named(r, q));
  const byRecord = (rows) => [...rows].sort((x, y) => winPct(y) - winPct(x) || y.diff - x.diff);
  // Rank: 1 = best record (point differential breaks ties) among all 30 teams, whatever the filters or the sort.
  const teamRank = new Map(byRecord(res.nba_teams || []).map((r, i) => [r.abbr, i + 1]));
  const nbaRows = ts.order(byRecord((res.nba_teams || []).filter(teamFits)),
    (r, k) => (k === "name" ? teamName(r.abbr) : k === "wins" ? winPct(r) : r[k]));
  const tagLabel = ({ kind, value }) => {
    if (kind === "pos") return <PosTag text={value} />;
    if (kind === "conf") return <span className={`conf conf-${value}`}>{value}</span>;
    if (kind === "div") return <><span className="pl-logos">{DIV[value].map((a) => <img key={a} className="pic sm" src={teamLogo(a)} alt="" />)}</span><span className={`abbr-tag div-${value}`}>{value}</span></>;
    if (value === FREE) return "Free agents";
    if (value === TAKEN) return "On a team";
    const t = teamOf[value];
    return <>{t?.avatar && <img className="pic sm" src={t.avatar} alt="" />} {t?.name ?? value}</>;
  };
  const isPlayers = view === "players", ownerPick = ["owner", "Fantasy team", [FREE, TAKEN, ...standing.map((t) => String(t.roster_id))]];
  const pickers = [isPlayers && ["pos", "Position", POS], ["conf", "Conference", Object.keys(DIVISIONS)],
    ["div", "Division", Object.entries(DIVISIONS).flatMap(([c, ds]) => [{ head: c, group: Object.keys(ds) }, ...Object.keys(ds)])],
    isPlayers && ownerPick].filter(Boolean);

  return (
    <div className="panel waivers players-tab" data-testid="players-tab">
      <div className="profile-tabs players-tabs" role="tablist">
        {VIEWS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? "active" : ""} onClick={() => setView(k)} data-testid={`players-view-${k}`}>{l}</button>
        ))}
      </div>
      {draftsOpened && <div hidden={view !== "drafts"}><NbaDrafts startYear={startYear} leagueId={leagueId} openPid={openPid} players={res.players} teamOf={teamOf} owners={{ pick: ownerPick, label: tagLabel, fits: test.owner }} /></div>}
      {view !== "drafts" && <>
      <TagBar filter={filter} searches={`Search ${isPlayers ? "players" : "teams"}, Enter to tag`} pickers={pickers} label={tagLabel} />
      {isPlayers ? (
          <div className="players-scroll">
            <StatTable className="wv-table players-list">
              <thead><tr>{ps.th("name", "Player")}{ps.th("owner", "Team", "The fantasy team that has him")}{STATS.map(([k, l]) => ps.th(k, l, "Per game this season"))}{ps.th("gp", "GP", "Games played")}{ps.th("age", "Age")}</tr></thead>
              <tbody>{players.map((p) => {
                const t = teamOf[p.owner];
                return (
                  <tr key={p.sleeper_id} className={`clickable ${t?.is_user ? "selected yours" : ""}`} onClick={() => p.player_id && openPid(p.player_id)}>
                    <td><div className="wv-player" data-rank={rank.get(p.sleeper_id)}><TeamHeadshot sid={p.sleeper_id} name={p.name} team={p.team} />
                      <div><strong>{p.name}</strong><InjuryTag tag={p.injury_tag} /><div className="small muted"><AbbrTag abbr={p.team} link /> <PosList list={p.pos} /></div></div></div></td>
                    <td className="players-owner">{t ? <TeamName t={t} mine={t.is_user} /> : <span className="muted">Free agent</span>}</td>
                    {STATS.map(([k]) => <td key={k} className="num">{p.season ? (k === "fp" ? <strong>{p.season.fp.toFixed(1)}</strong> : p.season[k].toFixed(1)) : <span className="muted">-</span>}</td>)}
                    <td className="num">{p.season?.gp ?? 0}</td><td className="num">{p.age ?? "-"}</td>
                  </tr>
                );
              })}</tbody>
            </StatTable>
            {!players.length && <div className="muted" style={{ padding: 24, textAlign: "center" }}>No players match.</div>}
          </div>
      ) : (
        <div className="players-scroll">
          <StatTable className="wv-table players-teams">
            <thead><tr>{ts.th("name", "Team")}{ts.th("wins", "W-L")}{ts.th("pts", "PPG", "Points per game")}{ts.th("pts_allowed", "Opp PPG", "Points allowed per game")}
              {ts.th("diff", "Diff", "Point differential per game")}{ts.th("fp", "FP/G", "Fantasy points its players score per game, your league's scoring")}
              {ts.th("fp_allowed", "FP allowed", "Fantasy points its opponents' players score against it per game: high is a good matchup")}
              {[["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["to", "TO"]].map(([k, l]) => ts.th(k, l, "Per game this season"))}
              {ts.th("games_week", "Games", "Games this fantasy week")}</tr></thead>
            <tbody>{nbaRows.map((r) => (
              <tr key={r.abbr}>
                <td><TeamLink abbr={r.abbr}><span className="wv-player nba-team-cell" data-rank={teamRank.get(r.abbr)}><img className="pic" src={teamLogo(r.abbr)} alt="" />
                  <div><strong>{teamName(r.abbr)}</strong><div className="nba-tags"><span className="abbr-tag">{r.abbr}</span><span className={`conf conf-${CONF_OF[r.abbr]}`}>{CONF_OF[r.abbr]}</span><span className={`abbr-tag div-${divOf(r.abbr)}`}>{divOf(r.abbr)}</span></div></div></span></TeamLink></td>
                <td className="num">{r.wins}-{r.losses}</td>
                <td className="num"><strong>{r.pts.toFixed(1)}</strong></td><td className="num">{r.pts_allowed.toFixed(1)}</td>
                <td className={`num ${r.diff >= 0 ? "good-text" : "warn-text"}`}>{r.diff >= 0 ? "+" : "−"}{Math.abs(r.diff).toFixed(1)}</td>
                <td className="num"><strong>{r.fp.toFixed(1)}</strong></td><td className="num">{r.fp_allowed.toFixed(1)}</td>
                {["reb", "ast", "stl", "blk", "tpm", "tpa", "to"].map((k) => <td key={k} className="num">{r[k].toFixed(1)}</td>)}
                <td className="num">{r.games_week}</td>
              </tr>
            ))}</tbody>
          </StatTable>
          {!nbaRows.length && <div className="muted" style={{ padding: 24, textAlign: "center" }}>{res.nba_teams?.length ? "No teams match." : "No games played yet."}</div>}
        </div>
      )}
      </>}
    </div>
  );
}
