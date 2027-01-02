import { useEffect, useState } from "react";
import { PosTag } from "../core/Pos.jsx";
import { TEAMS } from "../core/PlayerSearch.jsx";
import SearchInput from "../core/SearchInput.jsx";
import Skeleton from "../core/Skeleton.jsx";
import TeamLink, { teamLogo } from "../core/TeamLink.jsx";
import { CONF_OF, DIVISIONS, divOf, inDiv } from "../core/divisions.js";
import useGet from "../core/useGet.js";
import Drafts from "./Drafts.jsx";
import { Manager, More, Tabs, Who, signed, useOrder } from "./parts.jsx";

export const VIEWS = [["players", "Players"], ["teams", "NBA teams"], ["drafts", "NBA drafts"]];
export const STATS = [["fp", "FP/G"], ["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["to", "TO"]];
export const TEAM_STATS = [["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["to", "TO"]];
const POS = ["PG", "SG", "SF", "PF", "C"], PAGE = 100;
const NAME = Object.fromEntries(TEAMS.map((t) => [t.abbr, t.name]));
const winPct = (r) => r.wins / Math.max(r.wins + r.losses, 1);
const fold = (x) => x.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const saved = () => { try { return VIEWS.find(([k]) => k === localStorage.getItem("da.playersView"))?.[0] || "players"; } catch { return "players"; } };

export default function Research({ leagueId, data, openPid, start, onStartUsed }) {
  const [startYear] = useState(start.year);
  useEffect(() => onStartUsed(), []);
  const res = useGet(`/leagues/${leagueId}/season/players`, { fallback: { error: "Couldn't load the players." } });
  const [view, setView] = useState(saved), [draftsOpened, setDraftsOpened] = useState(false);
  if (view === "drafts" && !draftsOpened) setDraftsOpened(true);
  const [q, setQ] = useState(""), [pos, setPos] = useState([]), [area, setArea] = useState([]), [owner, setOwner] = useState(start.free ? ["free"] : []);
  const [open, setOpen] = useState(false);
  const pick = (v) => { setView(v); setOpen(false); try { localStorage.setItem("da.playersView", v); } catch { return; } };
  if (!res) return <Skeleton kind="players" label="Loading players" />;
  if (res.error) return <div className="sb-empty"><h1>Players didn't load</h1><p>{res.error}</p></div>;
  const teamOf = Object.fromEntries(data.teams.map((t) => [t.roster_id, t]));
  const words = fold(q.trim());
  const flip = (list, set) => (v) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const inArea = (abbr) => !area.length || area.some((v) => (v in DIVISIONS ? CONF_OF[abbr] === v : inDiv(abbr, v)));
  const standing = [...data.teams].sort((a, b) => b.wins - a.wins || b.fpts - a.fpts);
  const filtered = pos.length + area.length + owner.length > 0 || q;
  const count = pos.length + area.length + owner.length;
  const tag = (list, set, v, label, testid) => <button key={v} type="button" aria-pressed={list.includes(v)} onClick={() => flip(list, set)(v)} data-testid={testid}>{label ?? v}</button>;
  const owners = {
    pick: ["owner", "Fantasy team", ["free", "taken", ...standing.map((t) => String(t.roster_id))]],
    label: ({ value }) => ({ free: "Free agents", taken: "On a team" })[value] || teamOf[value]?.name || value,
    fits: (p, v) => (v === "free" ? p.owner == null : v === "taken" ? p.owner != null : String(p.owner) === v),
  };
  return (
    <div data-testid="players-tab">
      <Tabs prefix="players-view-" label="Research" value={view} onPick={pick} items={VIEWS} />
      {draftsOpened && <div hidden={view !== "drafts"}><Drafts startYear={startYear} leagueId={leagueId} openPid={openPid} players={res.players} teamOf={teamOf} owners={owners} /></div>}
      {view !== "drafts" && (
        <div className="sb-research">
          <aside className={open ? "open" : ""}>
            <SearchInput aria-label={`Search ${view}`} value={q} onChange={setQ} data-testid="players-search" />
            <button type="button" className="sb-filter-open" aria-expanded={open} onClick={() => setOpen(!open)}>Filters{count > 0 && <span className="sb-count">{count}</span>}</button>
            <div className="sb-facets">
              {view === "players" && <fieldset><legend>Position</legend><div className="sb-chips">{POS.map((v) => tag(pos, setPos, v, <PosTag text={v} />, `players-pos-${v}`))}</div></fieldset>}
              {Object.entries(DIVISIONS).map(([conf, divs]) => <fieldset key={conf}><legend>{conf}</legend><div className="sb-chips">{tag(area, setArea, conf, `All ${conf}`)}{Object.keys(divs).map((d) => tag(area, setArea, d))}</div></fieldset>)}
              {view === "players" && <fieldset><legend>Fantasy team</legend><div className="sb-options">{owners.pick[2].map((v) => (
                <label key={v}><input type="checkbox" checked={owner.includes(v)} onChange={() => flip(owner, setOwner)(v)} /><span className={teamOf[v]?.is_user ? "is-mine" : ""}>{owners.label({ value: v })}</span></label>))}</div></fieldset>}
              {filtered && <button type="button" className="sb-text-btn" onClick={() => { setQ(""); setPos([]); setArea([]); setOwner([]); }} data-testid="players-clear">Clear filters</button>}
            </div>
          </aside>
          {view === "players"
            ? <Players key={[words, pos, area, owner].join("|")} all={res.players} teamOf={teamOf} openPid={openPid} keep={(p) => (!words || fold(p.name).includes(words)) && (!pos.length || pos.some((v) => p.pos.includes(v))) && inArea(p.team) && (!owner.length || owner.some((v) => owners.fits(p, v)))} />
            : <Teams all={res.nba_teams || []} keep={(r) => inArea(r.abbr) && (!words || fold(`${r.abbr} ${NAME[r.abbr]}`).includes(words))} />}
        </div>
      )}
    </div>
  );
}

function Players({ all, teamOf, openPid, keep }) {
  const { th, order, sort } = useOrder(null);
  const [limit, setLimit] = useState(PAGE);
  const ranked = [...all].sort((a, b) => (b.season?.fp ?? -1) - (a.season?.fp ?? -1)), rank = new Map(ranked.map((p, i) => [p.sleeper_id, i + 1]));
  const rows = order(ranked.filter(keep), (p, k) => (k === "name" ? p.name : k === "age" ? p.age : k === "owner" ? teamOf[p.owner]?.name ?? null : p.season?.[k]));
  return (
    <div className="sb-results">
      <p className="sb-foot">{rows.length} players{!sort && ", ranked by FP/G"}</p>
      <div className="sb-scroll"><table className="sb-table">
        <thead><tr><th className="num">#</th>{th("name", "Player", { left: true, first: "asc" })}{th("owner", "Fantasy team", { left: true, first: "asc" })}{STATS.map(([k, l]) => th(k, l, { tip: "Per game this season" }))}{th("gp", "GP", { tip: "Games played" })}{th("age", "Age")}</tr></thead>
        <tbody>{rows.slice(0, limit).map((p) => {
          const t = teamOf[p.owner];
          return (
            <tr key={p.sleeper_id} className={t?.is_user ? "mine" : ""}><td className="num rank">{rank.get(p.sleeper_id)}</td>
              <td><Who sid={p.sleeper_id} name={p.name} team={p.team} pos={p.pos} tag={p.injury_tag} onClick={p.player_id ? () => openPid(p.player_id) : undefined} /></td>
              <td>{t ? <Manager t={t} mine={t.is_user} /> : <span className="sb-dim">Free agent</span>}</td>
              {STATS.map(([k]) => <td key={k} className={`num ${k === "fp" ? "strong" : ""}`}>{p.season ? p.season[k].toFixed(1) : "-"}</td>)}
              <td className="num">{p.season?.gp ?? 0}</td><td className="num">{p.age ?? "-"}</td></tr>
          );
        })}</tbody>
      </table></div>
      {!rows.length && <p className="sb-quiet">No players match.</p>}
      <More all={rows.length} shown={limit} open={false} onToggle={() => setLimit(limit + 200)} noun="players" />
    </div>
  );
}

function Teams({ all, keep }) {
  const { th, order, sort } = useOrder(null);
  const ranked = [...all].sort((a, b) => winPct(b) - winPct(a) || b.diff - a.diff), rank = new Map(ranked.map((r, i) => [r.abbr, i + 1]));
  const rows = order(ranked.filter(keep), (r, k) => (k === "name" ? NAME[r.abbr] : k === "wins" ? winPct(r) : r[k]));
  return (
    <div className="sb-results">
      <p className="sb-foot">{rows.length} teams{!sort && ", ranked by record"}</p>
      <div className="sb-scroll"><table className="sb-table">
        <thead><tr><th className="num">#</th>{th("name", "Team", { left: true, first: "asc" })}{th("wins", "W-L")}{th("pts", "PPG", { tip: "Points per game" })}{th("pts_allowed", "Opp PPG", { tip: "Points allowed per game" })}{th("diff", "Diff", { tip: "Point differential per game" })}
          {th("fp", "FP/G", { tip: "Fantasy points its players score per game, your league's scoring" })}{th("fp_allowed", "FP allowed", { tip: "Fantasy points its opponents' players score against it per game: high is a good matchup" })}{TEAM_STATS.map(([k, l]) => th(k, l, { tip: "Per game this season" }))}{th("games_week", "Games", { tip: "Games this fantasy week" })}</tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.abbr}><td className="num rank">{rank.get(r.abbr)}</td>
            <td><span className="sb-who"><img className="pic" src={teamLogo(r.abbr)} alt="" /><span className="sb-who-text"><span className="sb-who-name"><b><TeamLink abbr={r.abbr}>{NAME[r.abbr] || r.abbr}</TeamLink></b></span><span className="sb-who-sub"><span>{CONF_OF[r.abbr]}</span><span>{divOf(r.abbr)}</span></span></span></span></td>
            <td className="num">{r.wins}-{r.losses}</td><td className="num strong">{r.pts.toFixed(1)}</td><td className="num">{r.pts_allowed.toFixed(1)}</td><td className={`num ${r.diff >= 0 ? "sb-good" : "sb-bad"}`}>{signed(r.diff)}</td>
            <td className="num strong">{r.fp.toFixed(1)}</td><td className="num">{r.fp_allowed.toFixed(1)}</td>{TEAM_STATS.map(([k]) => <td key={k} className="num">{r[k].toFixed(1)}</td>)}<td className="num">{r.games_week}</td></tr>
        ))}</tbody>
      </table></div>
      {!rows.length && <p className="sb-quiet">{all.length ? "No teams match." : "No games played yet."}</p>}
    </div>
  );
}
