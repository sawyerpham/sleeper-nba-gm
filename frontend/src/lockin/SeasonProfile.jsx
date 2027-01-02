import React, { useEffect, useState } from "react";
import { Title } from "../core/Title.jsx";
import GameStatus from "../core/GameStatus.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { api, getKeep, peek, qs } from "../api.js";
import { PosTag } from "../core/Pos.jsx";
import TeamLink, { TeamTag, teamLogo } from "../core/TeamLink.jsx";
import { fmt, tipInfo, todayIso } from "./tz.js";
import InjuryTag from "../core/InjuryTag.jsx";
import { PlayerOrigin } from "../core/OriginLogo.jsx";
import StatTable from "../core/StatTable.jsx";
import { hang } from "../core/hang.js";
import { teamName } from "../core/PlayerSearch.jsx";
import { Num } from "../core/motion.jsx";


const f1 = (x) => (x == null ? "—" : Number(x).toFixed(1));
const f2 = (x) => (x == null ? "—" : Number(x).toFixed(2));
const mmdd = (d) => d.slice(5).replace("-", "/");
const longDate = (ms) => fmt(ms, { month: "short", day: "numeric", year: "numeric" }).replace(",", "");

/** One team of a game header, as the game popup draws it: logo and abbreviation with a big line under it (record or score). */
function TeamSide({ abbr, line, cls, right }) {
  return (
    <div className={`gp-team ${right ? "gp-home" : ""}`}>
      <TeamLink abbr={abbr}><img className="pic" src={teamLogo(abbr)} alt="" /></TeamLink>
      <div><div className="gp-abbr"><TeamLink abbr={abbr} /></div><div className={cls}>{line}</div></div>
    </div>
  );
}

const stat = (label, value, tone) => <div className="sp-stat"><span>{label}</span><strong className={tone ? `pm-${tone}` : undefined}><Num>{value}</Num></strong></div>;

/** His 13 per-game averages as tiles (the Summary, and over a season's game log). */
function Averages({ a }) {
  const pct = (x) => (x != null ? `${x}%` : "—");
  return <div className="sp-grid sp-fourteen" data-testid="averages">{stat("FP/G", f2(a.fp))}{stat("MPG", f1(a.min))}{stat("PTS", f1(a.pts))}{stat("REB", f1(a.reb))}{stat("AST", f1(a.ast))}
    {stat("STL", f1(a.stl))}{stat("BLK", f1(a.blk))}{stat("TO", f1(a.to))}{stat("FG%", pct(a.fg_pct))}{stat("3PM", f1(a.tpm))}{stat("3P%", pct(a.tp_pct))}
    {stat("FT%", pct(a.ft_pct))}{stat("PF", f1(a.pf))}</div>;
}

/** The team or teams of a season: logo and full name, in the order he played for them. */
export const Teams = ({ list }) => list.map((t) => <span key={t} className="team-tag season-team">
  <img className="pic sm" src={teamLogo(t)} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} />{teamName(t)}</span>);

export function SeasonSummary({ sea, onOpenGame, onOpenMatchup }) {
  const g = sea.last_game, a = sea.averages, live = g?.state === "in";
  const openable = g?.event && onOpenGame;
  const next = sea.next_game;
  const nextOpenable = next?.event && onOpenGame;
  const { mins, countdown, when } = tipInfo(next?.tip);
  return (
    <div data-testid="season-summary">
      {g && (
        <div className={`sp-game sp-last ${live ? "live" : ""} ${openable ? "clickable" : ""}`} data-testid="last-game"
          onClick={openable ? () => onOpenGame({ game: g, team: g.team, sid: sea.sleeper_id }) : undefined}
          data-tip={openable ? "Open the game" : undefined}>
          <div className="gp-score">
            {(g.home ? [[g.opp, g.opp_pts], [g.team, g.team_pts]] : [[g.team, g.team_pts], [g.opp, g.opp_pts]]).map(([abbr, pts], i) => (
              <React.Fragment key={abbr}>
                {i === 1 && (
                  <div className="gp-status">
                    <GameStatus state={live ? "in" : "post"} detail={g.detail} />
                    <span className="small muted">{fmt(`${g.date}T12:00:00Z`, { weekday: "short", month: "short", day: "numeric" })}</span>
                  </div>
                )}
                <TeamSide abbr={abbr} line={<Num>{pts ?? "—"}</Num>} cls="gp-pts" right={i === 1} />
              </React.Fragment>
            ))}
          </div>
          <div className="sp-grid sp-fourteen sp-last-row">{[["FP", f2(g.fp)], ["MIN", g.min], ["PTS", g.pts], ["REB", g.reb], ["AST", g.ast], ["STL", g.stl], ["BLK", g.blk],
            ["TO", g.to], ["FG", `${g.fgm}/${g.fga}`], ["3PM", g.tpm], ["FT", `${g.ftm}/${g.fta}`], ["PF", g.pf], ["+/-", g.pm > 0 ? `+${g.pm}` : g.pm, logTone("pm", g.pm)]]
            .map(([k, v, tone]) => <React.Fragment key={k}>{stat(k, v, tone)}</React.Fragment>)}</div>
        </div>
      )}
      {next && sea.team && (
        <div className={`sp-game sp-next ${nextOpenable ? "clickable" : ""}`} data-testid="next-game"
          onClick={nextOpenable ? () => onOpenGame({ game: next, team: sea.team, sid: sea.sleeper_id }) : undefined}
          data-tip={nextOpenable ? "Open the game" : undefined}>
          <div className="gp-score">
            {(next.home ? [[next.opp, next.opp_record], [sea.team, next.record]] : [[sea.team, next.record], [next.opp, next.opp_record]]).map(([abbr, rec], i) => (
              <React.Fragment key={abbr}>
                {i === 1 && (
                  <div className="gp-status">
                    {mins > 0 && <span className="small muted">TIPS IN</span>}
                    <span>{next.tip ? countdown : fmt(`${next.date}T12:00:00Z`, { weekday: "short", month: "short", day: "numeric" })}</span>
                    {when && <span className="small muted">{when}</span>}
                  </div>
                )}
                <TeamSide abbr={abbr} line={rec || "—"} cls="gp-record" right={i === 1} />
              </React.Fragment>
            ))}
          </div>
          {next.proj != null && <div className="small muted sp-next-proj">Projected <Num>{f1(next.proj)}</Num> FP</div>}
        </div>
      )}
      <div className="sec">
      {a ? <Averages a={a} /> : <div className="small muted">No finished games yet.</div>}
      </div>
      <div className="sec sp-meta">
        <div className={`sp-grid sp-grid-${sea.owner ? 3 : 2}`}>
          <div className="sp-stat"><span>Owner</span>{sea.owner
            ? <strong className={`${sea.owner.is_user ? "sp-yours" : ""} ${onOpenMatchup ? "clickable" : ""}`} data-testid="owner"
              {...(onOpenMatchup && { role: "button", tabIndex: 0, "data-tip": "Show this week's matchup",
                onClick: () => onOpenMatchup(sea.owner.roster_id, sea.sleeper_id), onKeyDown: (e) => e.key === "Enter" && onOpenMatchup(sea.owner.roster_id, sea.sleeper_id) })}>
              {sea.owner.is_user ? "You" : sea.owner.name}</strong>
            : <strong>Free agent</strong>}</div>
          {sea.owner && <div className="sp-stat"><span>Slot</span><strong><PosTag text={sea.owner.slot} /></strong></div>}
          <div className="sp-stat"><span>Status</span>{sea.retired ? <strong className="warn-text">retired</strong>
            : sea.injury_tag ? <><InjuryTag tag={sea.injury_tag} />{sea.injury_note && <small className="muted">{sea.injury_note.replace(`${sea.injury_tag}: `, "")}</small>}</> : <strong className="sp-good">healthy</strong>}</div>
        </div>
      </div>
      {sea.news.length > 0 && (
        <div className="sec">
          <Title className="sp-head">Latest news</Title>
          {sea.news.map((n, i) => (
            <div key={i} className="news-item small">
              <div className="news-top"><strong>{n.headline}</strong><span className="news-date">{n.published ? fmt(n.published, { month: "short", day: "numeric" }) : ""}</span></div>
              {n.story && n.story !== n.headline && <div className={`muted ${hang(n.story)}`}>{n.story}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export const LOG_COLS = [["FPTS", (r) => f2(r.fp), "fp"], ["MIN", (r) => r.min, "min"], ["PTS", (r) => r.pts, "pts"], ["REB", (r) => r.reb, "reb"],
  ["AST", (r) => r.ast, "ast"], ["STL", (r) => r.stl, "stl"], ["BLK", (r) => r.blk, "blk"],
  ["3PM", (r) => r.tpm, "tpm"], ["TO", (r) => r.to, "to"], ["PF", (r) => r.pf, "pf"],
  ["+/-", (r) => (r.pm > 0 ? `+${r.pm}` : r.pm), "pm"]];
const LESS_IS_BETTER = new Set(["to", "pf"]);
export function logTone(k, v, avg) {
  if (v == null) return null;
  let rel = k === "pm" ? v / 10 : (v - avg) / Math.max(avg, 1);
  if (LESS_IS_BETTER.has(k)) rel = -rel;
  return rel >= 0.08 ? "up" : rel > -0.08 ? "even" : "down";
}
const STAGE_NAMES = { PO: "Playoffs", PI: "Play-in" };
/** The game log: this season's schedule (Sleeper) or, picked from the season menu, a past season's games (history.db),
 *  newest first with a blank row between the playoffs, the play-in and the regular season, and between two teams after
 *  a trade. Over it, the season's team and regular-season averages. A played row opens that game's card; the picked season is kept in the card's history entry (view / onView) so Back returns to it. */
export function SeasonLog({ sea, leagueId, onOpenGame, view, onView }) {
  const seasons = sea.seasons?.length ? sea.seasons : [null];
  const [season, setSeasonState] = useState(seasons.includes(view?.season) ? view.season : seasons[0]);
  const setSeason = (s) => { setSeasonState(s); onView?.({ season: s }); };
  const [past, setPast] = useState(null);
  const current = season === seasons[0];
  useEffect(() => {
    if (current) return;
    api.get(`/leagues/${leagueId}/season/player/${sea.player_id}/log` + qs({ season }))
      .then(setPast).catch((e) => setPast({ season, error: e.message }));
  }, [leagueId, sea.player_id, season, current]);
  const rows = current ? sea.season_log : past?.season === season ? [...past.log].reverse() : null;
  const played = (rows || []).filter((r) => r.fp != null);
  const avg = Object.fromEntries(LOG_COLS.map(([, , k]) => [k, played.reduce((t, r) => t + (r[k] || 0), 0) / (played.length || 1)]));
  const averages = current ? sea.averages : past?.averages, teams = current ? [sea.team].filter(Boolean) : [...new Set((rows || []).map((r) => r.team))].reverse();
  const part = (r) => [STAGE_NAMES[r.stage] || "Regular season", teams.length > 1 && teamName(r.team)].filter(Boolean).join(" · ");
  const open = (r) => onOpenGame({ game: { date: r.date, team: r.team || sea.team, opp: r.opp, state: !current || r.status === "complete" ? "post" : "in" },
    team: r.team || sea.team, sid: sea.sleeper_id });
  return (
    <>
      <div className="log-head">
      {seasons.length > 1 && (
        <select className="log-season" value={season} onChange={(e) => setSeason(e.target.value)} data-testid="log-season" aria-label="Season">
          {seasons.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      )}
      {rows && <span className="log-teams" data-testid="log-teams"><Teams list={teams} /></span>}
      </div>
      {rows && averages && <div className="sec log-averages"><Averages a={averages} /></div>}
      {!rows ? past?.error ? <div className="small muted loading">{past.error}</div> : <Skeleton kind="pastLog" label="Loading the game log" /> : (
        <StatTable className="sp-log" data-testid="season-log">
          <thead><tr><th>WK</th><th>OPP</th><th>DATE</th>{LOG_COLS.map(([h]) => <th key={h} className="log-cell">{h}</th>)}</tr></thead>
          <tbody>{rows.map((r, i) => (
            <React.Fragment key={r.date}>
              {i > 0 && part(r) !== part(rows[i - 1]) && (
                <tr className="log-break"><td colSpan={3 + LOG_COLS.length}><div className="log-break-line">{part(rows[i - 1])}</div></td></tr>
              )}
              <tr className={`${r.date === todayIso() ? "is-today" : ""} ${r.week % 2 ? "wk-alt" : ""} ${r.fp == null ? "muted" : onOpenGame ? "clickable" : ""}`}
                onClick={r.fp != null && onOpenGame ? () => open(r) : undefined}>
                <td>{r.week}</td><td><span className="log-opp">{r.home ? "" : "@"}<TeamTag abbr={r.opp} /></span></td><td>{mmdd(r.date)}</td>
                {LOG_COLS.map(([h, f, k]) => {
                  const tone = r.fp == null ? null : logTone(k, r[k], avg[k]);
                  return <td key={h} className="num log-cell">
                    {r.fp == null ? "" : <span className={`log-box ${tone || ""}`}>{r.date === todayIso() ? <Num>{f(r)}</Num> : f(r)}</span>}</td>;
                })}
              </tr>
            </React.Fragment>
          ))}</tbody>
        </StatTable>
      )}
    </>
  );
}

/** One team's depth chart in a past season, fetched the first time its year is opened. */
function PastDepth({ leagueId, playerId, season, team, Grid, onSelectPlayer }) {
  const [grid, setGrid] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api.get(`/leagues/${leagueId}/season/player/${playerId}/depth` + qs({ season, team })).then((d) => setGrid(d.grid)).catch((e) => setError(e.message));
  }, [leagueId, playerId, season, team]);
  if (error) return <div className="small muted">{error}</div>;
  if (!grid) return <Skeleton kind="depth" label="Loading the depth chart" />;
  return Object.keys(grid).length ? <Grid grid={grid} onSelectPlayer={onSelectPlayer} /> : <div className="small muted">No depth chart for this season.</div>;
}

const COLLEGE_STATS = [["GP", "gp"], ["MPG", "min"], ["PTS", "pts"], ["REB", "reb"], ["AST", "ast"], ["STL", "stl"], ["BLK", "blk"], ["TO", "to"], ["3PM", "tpm"], ["3PA", "tpa"]];

function CollegeStats({ origin }) {
  if (!origin?.college) return null;
  return (
    <section className="college-stats" data-testid="college-stats">
      <div className="college-head"><Title>College</Title><PlayerOrigin origin={origin} /></div>
      <div className="college-grid">{COLLEGE_STATS.map(([label, k]) => <React.Fragment key={k}>{stat(label, k === "gp" ? origin.college.gp : f1(origin.college[k]))}</React.Fragment>)}</div>
    </section>
  );
}

/** The Career tab: every season newest first, with his team and averages; a year opens to that team's depth chart (both
 *  teams' after a trade). grid: this season's chart, already on the card. Grid: how a chart is drawn.
 *  onOpenLog(season) goes to that year's game log. */
export function SeasonCareer({ sea, origin, leagueId, grid, Grid, onSelectPlayer, onOpenLog }) {
  const url = `/leagues/${leagueId}/season/player/${sea.player_id}/career`;
  const [past, setPast] = useState(() => peek(url)?.seasons || null);
  const [error, setError] = useState("");
  const [opened, setOpened] = useState({});
  useEffect(() => { getKeep(url).then((d) => setPast(d.seasons)).catch((e) => setError(e.message)); }, [url]);
  const now = sea.seasons?.[0];
  const seasons = [...(sea.team && now ? [{ season: now, teams: [sea.team], averages: sea.averages, now: true }] : []), ...(past || []).filter((s) => s.season !== now)];
  return (
    <div className="sec career" data-testid="career">
      {seasons.map(({ season, teams, averages: a, now: current }) => (
        <details key={season} onToggle={(e) => e.currentTarget.open && setOpened((o) => ({ ...o, [season]: true }))} data-testid={`career-${season}`}>
          <summary>
            <strong className="career-year">{season}</strong>
            <span className="career-teams"><Teams list={teams} /></span>
            <span className="career-line">{a ? [["FP", f1(a.fp)], ["PTS", f1(a.pts)], ["REB", f1(a.reb)], ["AST", f1(a.ast)], ["STL", f1(a.stl)], ["BLK", f1(a.blk)], ["3PM", f1(a.tpm)]]
              .map(([k, v]) => <span key={k}><b>{v}</b><small>{k}</small></span>) : <span className="muted small">No games yet</span>}</span>
          </summary>
          {a && <button className="small career-log" onClick={() => onOpenLog(season)} data-testid={`career-log-${season}`}>Go to {season} game log</button>}
          {opened[season] && teams.map((t) => (
            <div key={t}>
              {teams.length > 1 && <div className="bid-label">{teamName(t)}</div>}
              {!current ? <PastDepth leagueId={leagueId} playerId={sea.player_id} season={season} team={t} Grid={Grid} onSelectPlayer={onSelectPlayer} />
                : grid ? <Grid grid={grid} onSelectPlayer={onSelectPlayer} /> : <div className="small muted">No depth chart for this season.</div>}
            </div>
          ))}
        </details>
      ))}
      {error ? <div className="small muted">{error}</div> : !past && <Skeleton kind="careerRows" n={Math.max(1, (sea.seasons?.length || 5) - seasons.length)} />}
      <CollegeStats origin={origin} />
    </div>
  );
}

export const KIND = { drafted: "Drafted", keeper: "Keeper", claimed: "Claimed", "picked up": "Added", "traded to": "Trade", dropped: "Dropped", added: "Added" };
export function SeasonHistory({ sea }) {
  const what = (a) => {
    const by = a.team || "?", price = a.price != null ? ` for $${a.price}` : "";
    return a.kind === "keeper" ? `by ${by}${price}` : a.kind === "drafted" ? `by ${by}${price}${a.season ? ` (${a.season})` : ""}`
      : a.kind === "claimed" ? `by ${by}${price}` : a.kind === "traded to" ? `to ${by}` : `by ${by}`;
  };
  if (!sea.acquired?.length) return <div className="small muted sec">No transactions this season: he hasn't been drafted, kept or moved.</div>;
  return (
    <div className="sec">
    {sea.next_keeper_price != null && <div className="keep-next" data-testid="keep-next" data-tip="By your league's keeper price rule (Settings), from the last price paid for him">
      <span className="muted">Keep next year</span> <strong>${sea.next_keeper_price}</strong></div>}
    <table className="sp-history" data-testid="season-history">
      <tbody>{[...sea.acquired].reverse().map((a, i) => (
        <tr key={i}><td><strong>{KIND[a.kind] || a.kind}</strong></td><td>{what(a)}</td><td className="muted">{a.when ? longDate(a.when) : ""}</td></tr>
      ))}</tbody>
    </table></div>
  );
}
