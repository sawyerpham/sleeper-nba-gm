import React, { useEffect, useRef, useState } from "react";
import useGet from "../core/useGet.js";
import Skeleton from "../core/Skeleton.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosList, PosTag } from "../core/Pos.jsx";
import Icon from "../core/Icon.jsx";
import StatTable from "../core/StatTable.jsx";
import TeamLink from "../core/TeamLink.jsx";
import { TeamHeadshot, TeamName, teamLogo } from "./SeasonPage.jsx";
import { TEAMS } from "../core/PlayerSearch.jsx";
import SearchInput from "../core/SearchInput.jsx";
import NbaDrafts from "./NbaDrafts.jsx";

const STATS = [["fp", "FP/G"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["to", "TO"]];
const POS = ["PG", "SG", "SF", "PF", "C"];
const VIEWS = [["players", "Players"], ["teams", "Teams"], ["drafts", "NBA Drafts"]];
const KINDS = ["name", "pos", "conf", "div", "owner"];   // tag groups, shown in this order
const FREE = "free", TAKEN = "taken";
const TEAM_NAME = Object.fromEntries(TEAMS.map((t) => [t.abbr, t.name]));
// Conferences and their divisions (2025-26), for the Conference and Division tags.
const DIVISIONS = {
  East: { Atlantic: ["BOS", "BKN", "NYK", "PHI", "TOR"], Central: ["CHI", "CLE", "DET", "IND", "MIL"], Southeast: ["ATL", "CHA", "MIA", "ORL", "WAS"] },
  West: { Northwest: ["DEN", "MIN", "OKC", "POR", "UTA"], Pacific: ["GSW", "LAC", "LAL", "PHX", "SAC"], Southwest: ["DAL", "HOU", "MEM", "NOP", "SAS"] },
};
const DIV = Object.assign({}, ...Object.values(DIVISIONS));
const CONF_OF = Object.fromEntries(Object.entries(DIVISIONS).flatMap(([c, ds]) => Object.values(ds).flat().map((a) => [a, c])));
const inDiv = (abbr, div) => DIV[div].includes(abbr);

/** A dropdown of tag choices that stays open while you tick them (a native select closes on every pick); a ticked row has
 *  a check and a highlight, and a tap unticks it. Closes on a click outside or Escape. A {head, group} entry in `values`
 *  is a section title whose checkbox ticks or unticks every value in `group` (a dash when only some are). */
function Picker({ title, values, label, has, toggle, setAll, testid }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const n = values.filter((v) => typeof v === "string" && has(v)).length;
  return (
    <div className="pl-pick" ref={box}>
      <button type="button" className={`pl-pick-btn ${n ? "on" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={testid}>
        {title}{n > 0 && <span className="pl-pick-n">{n}</span>}<Icon name="chevron-down" />
      </button>
      {open && (
        <ul className="pl-menu" role="listbox" aria-multiselectable="true" aria-label={title}>
          {values.map((v) => {
            if (v.head) {
              const on = v.group.filter(has).length, all = on === v.group.length;
              return (
                <li key={`h-${v.head}`} className="pl-menu-head">
                  <button type="button" role="option" aria-selected={all} className={all ? "on" : on ? "some" : ""} onClick={() => setAll(v.group, !all)} data-testid={`pick-all-${v.head}`}>
                    <span className="pl-check">{all ? <Icon name="check" /> : on ? <Icon name="minus" /> : null}</span>{v.head}
                  </button>
                </li>
              );
            }
            return (
              <li key={v}>
                <button type="button" role="option" aria-selected={has(v)} className={has(v) ? "on" : ""} onClick={() => toggle(v)}>
                  <span className="pl-check">{has(v) && <Icon name="check" />}</span>{label(v)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** A header that sorts its table: highest first, tap again for lowest, a third time back to the default order. */
function useSort() {
  const [sort, setSort] = useState(null);
  const th = (k, label, tip) => (
    <th key={k} className={`${["name", "owner"].includes(k) ? "" : "num"} clickable`} data-tip={tip} aria-sort={sort?.k === k ? (sort.dir === 1 ? "descending" : "ascending") : undefined}
      onClick={() => setSort(sort?.k !== k ? { k, dir: 1 } : sort.dir === 1 ? { k, dir: -1 } : null)}>
      {label}{sort?.k === k && (sort.dir === 1 ? " ▼" : " ▲")}</th>);
  const order = (rows, val) => (!sort ? rows : [...rows].sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    if (x == null || y == null) return (x == null) - (y == null);
    return typeof x === "string" ? sort.dir * x.localeCompare(y) : sort.dir * (y - x);
  }));
  return { th, order };
}

/** After the draft: every player and every NBA team, sortable by their season numbers, and past NBA draft classes; a player opens his card. */
export default function PlayersView({ leagueId, data, openPid }) {
  const res = useGet(`/leagues/${leagueId}/season/players`, { fallback: { error: "Couldn't load the players." } });
  // The open tab (VIEWS), remembered across reloads.
  const [view, setViewState] = useState(() => { try { return VIEWS.find(([k]) => k === localStorage.getItem("da.playersView"))?.[0] || "players"; } catch { return "players"; } });
  const setView = (v) => { setViewState(v); try { localStorage.setItem("da.playersView", v); } catch { /* storage blocked */ } };
  const [q, setQ] = useState("");
  // Filter tags: {kind, value}. Different kinds must all match, within a kind any one may: PG + SG + NYK is the Knicks' guards.
  const [tags, setTags] = useState([]);
  const ps = useSort(), ts = useSort();
  if (!res) return <div className="panel waivers"><Skeleton kind="waivers" label="Loading players" /></div>;
  if (res.error) return <div className="panel waivers warn-text">{res.error}</div>;

  const teamOf = Object.fromEntries(data.teams.map((t) => [t.roster_id, t]));
  const has = (kind, value) => tags.some((t) => t.kind === kind && t.value === value);
  const add = (kind, value) => { if (value && !has(kind, value)) setTags([...tags, { kind, value }]); };
  const drop = (tag) => setTags(tags.filter((t) => t !== tag));
  const grouped = KINDS.map((k) => tags.filter((t) => t.kind === k)).filter((g) => g.length);
  const test = {
    name: (p, v) => p.name.toLowerCase().includes(v.toLowerCase()),
    pos: (p, v) => p.pos.includes(v),
    conf: (p, v) => CONF_OF[p.team] === v,
    div: (p, v) => inDiv(p.team, v),
    owner: (p, v) => (v === FREE ? p.owner == null : v === TAKEN ? p.owner != null : String(p.owner) === v),
  };
  const fits = (p) => grouped.every((g) => g.some((t) => test[t.kind](p, t.value)));
  const shown = res.players.filter((p) => fits(p) && (!q || test.name(p, q)));
  const byFp = (rows) => [...rows].sort((a, b) => (b.season?.fp ?? -1) - (a.season?.fp ?? -1));
  const players = ps.order(byFp(shown), (p, k) => (k === "name" ? p.name : k === "age" ? p.age : k === "owner" ? teamOf[p.owner]?.name ?? null : p.season?.[k]));

  // Fantasy teams in standings order, for the Fantasy team menu.
  const standing = [...data.teams].sort((x, y) => y.wins - x.wins || y.fpts - x.fpts);
  // NBA teams, best record first; a row shows that team's players.
  const teamName = (abbr) => TEAM_NAME[abbr] || abbr;
  const of = (kind) => tags.filter((t) => t.kind === kind);
  const confTags = of("conf"), divTags = of("div"), nameTags = of("name");
  const named = (r, w) => `${r.abbr} ${teamName(r.abbr)}`.toLowerCase().includes(w.toLowerCase());
  const teamFits = (r) => (!confTags.length || confTags.some((t) => CONF_OF[r.abbr] === t.value)) && (!divTags.length || divTags.some((t) => inDiv(r.abbr, t.value)))
    && (!nameTags.length || nameTags.some((t) => named(r, t.value))) && (!q || named(r, q));
  const nbaRows = ts.order([...(res.nba_teams || [])].filter(teamFits).sort((x, y) => y.wins - x.wins || y.diff - x.diff),
    (r, k) => (k === "name" ? teamName(r.abbr) : k === "wins" ? r.wins - r.losses : r[k]));
  const tagLabel = ({ kind, value }) => {
    if (kind === "name") return <><Icon name="search" /> “{value}”</>;
    if (kind === "pos") return <PosTag text={value} />;
    if (kind === "conf") return <><span className={`conf conf-${value}`}>{value[0]}</span>{value}</>;
    if (kind === "div") return <><span className="pl-logos">{DIV[value].map((a) => <img key={a} src={teamLogo(a)} alt="" width={18} height={18} />)}</span>{value}</>;
    if (value === FREE) return "Free agents";
    if (value === TAKEN) return "On a team";
    const t = teamOf[value];
    return <>{t?.avatar && <img src={t.avatar} alt="" width={18} height={18} />} {t?.name ?? value}</>;
  };
  const picker = (kind, title, values) => (
    <Picker title={title} values={values} label={(value) => tagLabel({ kind, value })} has={(v) => has(kind, v)} testid={`players-add-${kind}`}
      toggle={(v) => (has(kind, v) ? setTags(tags.filter((t) => !(t.kind === kind && t.value === v))) : add(kind, v))}
      setAll={(vals, on) => setTags([...tags.filter((t) => !(t.kind === kind && vals.includes(t.value))), ...(on ? vals.map((value) => ({ kind, value })) : [])])} />
  );

  return (
    <div className="panel waivers players-tab" data-testid="players-tab">
      <div className="profile-tabs players-tabs" role="tablist">
        {VIEWS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? "active" : ""} onClick={() => setView(k)} data-testid={`players-view-${k}`}>{l}</button>
        ))}
      </div>
      {view === "drafts" ? <NbaDrafts leagueId={leagueId} openPid={openPid} /> : <>
      <div className="wv-head players-filters">
            <SearchInput placeholder={view === "players" ? "Search players, Enter to tag" : "Search teams, Enter to tag"} value={q} onChange={setQ} aria-label="Search players"
              onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) { add("name", q.trim()); setQ(""); } }} data-testid="players-search" />
            {view === "players" && picker("pos", "Position", POS)}
            {picker("conf", "Conference", Object.keys(DIVISIONS))}
            {picker("div", "Division", Object.entries(DIVISIONS).flatMap(([c, ds]) => [{ head: c, group: Object.keys(ds) }, ...Object.keys(ds)]))}
            {view === "players" && picker("owner", "Fantasy team", [FREE, TAKEN, ...standing.map((t) => String(t.roster_id))])}
            {tags.length > 0 && (
              <span className="pl-tags" data-testid="players-tags">
                {grouped.flat().map((t) => (
                  <button key={`${t.kind}-${t.value}`} type="button" className="pl-tag" onClick={() => drop(t)} title="Remove this tag">{tagLabel(t)}</button>
                ))}
                <button type="button" className="pl-tag pl-clear" onClick={() => setTags([])} aria-label="Remove every tag" data-testid="players-clear"><Icon name="x" /></button>
              </span>
            )}
          </div>
      {view === "players" ? (
          <div className="players-scroll">
            <StatTable className="wv-table">
              <thead><tr>{ps.th("name", "Player")}{ps.th("owner", "Team", "The fantasy team that has him")}{STATS.map(([k, l]) => ps.th(k, l, "Per game this season"))}{ps.th("gp", "GP", "Games played")}{ps.th("age", "Age")}</tr></thead>
              <tbody>{players.map((p) => {
                const t = teamOf[p.owner];
                return (
                  <tr key={p.sleeper_id} className={`clickable ${t?.is_user ? "selected" : ""}`} onClick={() => p.player_id && openPid(p.player_id)}>
                    <td><div className="wv-player"><TeamHeadshot sid={p.sleeper_id} name={p.name} team={p.team} size={58} />
                      <div><strong>{p.name}</strong><InjuryTag tag={p.injury_tag} /><div className="small muted"><TeamLink abbr={p.team} /> <PosList list={p.pos} /></div></div></div></td>
                    <td className="players-owner">{t ? <TeamName t={t} size={40} record={false} mine={t.is_user} /> : <span className="muted">Free agent</span>}</td>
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
            <thead><tr><th className="num">#</th>{ts.th("name", "Team")}{ts.th("wins", "W-L")}{ts.th("pts", "PPG", "Points per game")}{ts.th("pts_allowed", "Opp PPG", "Points allowed per game")}
              {ts.th("diff", "Diff", "Point differential per game")}{ts.th("fp", "FP/G", "Fantasy points its players score per game, your league's scoring")}
              {ts.th("fp_allowed", "FP allowed", "Fantasy points its opponents' players score against it per game: high is a good matchup")}
              {[["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["to", "TO"]].map(([k, l]) => ts.th(k, l, "Per game this season"))}
              {ts.th("games_week", "Games", "Games this fantasy week")}</tr></thead>
            <tbody>{nbaRows.map((r, i) => (
              <tr key={r.abbr}>
                <td className="num muted">{i + 1}</td>
                <td><TeamLink abbr={r.abbr}><span className="wv-player nba-team-cell"><img src={teamLogo(r.abbr)} alt="" width={40} height={40} /><strong>{teamName(r.abbr)}</strong></span></TeamLink></td>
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
