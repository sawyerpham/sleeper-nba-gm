import React, { useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Title, Label, SubLabel } from "../core/Title.jsx";
import GameStatus from "../core/GameStatus.jsx";
import { GLIDE_END, gliding } from "../core/glide.js";
import Dialog from "../core/Dialog.jsx";
import useBackClose from "../core/useBackClose.js";
import { FORECAST_TIP, LOCKED_TIP, PICKUP_COLS, PICKUPS_NOTE, PICKUPS_SHOWN, gainTip, pickupDetail, pickupNotes, pickupText, pickupValue, pickupWhen, signedText, teammateNotes } from "../core/pickups.js";
import Skeleton from "../core/Skeleton.jsx";
import { usePremium } from "../core/skel.jsx";
import { createPortal } from "react-dom";
import { api, getKeep, peek, qs } from "../api.js";
import useGet from "../core/useGet.js";
import Headshot from "../core/Headshot.jsx";
import { PosList, PosTag } from "../core/Pos.jsx";
import { DepthGrid, RosterStatus, TeamRanks, TeamSummary } from "../core/PlayerSidebar.jsx";
import TeamLink, { AbbrTag, TeamLinkContext, TeamTag, teamLogo } from "../core/TeamLink.jsx";
import DragScroll from "../core/DragScroll.jsx";
import { useWatch } from "../core/watch.js";
import InjuryTag, { injuryTip, isDoubt, isOut } from "../core/InjuryTag.jsx";
import { ResearchLink } from "./DraftLook.jsx";
import { fmt, timeOf, tipInfo, todayIso } from "./tz.js";
import { canStart, isLocked, reseat, swapSteps } from "./swaps.js";
import Icon from "../core/Icon.jsx";
import { hang } from "../core/hang.js";
import StatTable, { useSort } from "../core/StatTable.jsx";
import { Num } from "../core/motion.jsx";
import SearchInput from "../core/SearchInput.jsx";
import { useUiPref } from "../core/uiPrefs.js";
import useBackdrop from "../core/useBackdrop.js";


export const untilText = (mins) => {
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60), m = mins % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};
export const dayName = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short" });
export const dayDate = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
const md = (d) => d.slice(5).replace("-", "/");
export const fp = (x) => (x == null ? "" : x.toFixed(2));
const SPACER = 16;
export const NARROW = "(max-width: 1279px)";
export const useMedia = (q) => useSyncExternalStore(
  (cb) => { const m = window.matchMedia(q); m.addEventListener("change", cb); return () => m.removeEventListener("change", cb); },
  () => window.matchMedia(q).matches);
const useNarrow = () => useMedia(NARROW);
export const useThin = () => useMedia("(max-width: 1199px)");
/** Phone width: matches the 699px breakpoint in scorebook/layout.css. */
export const useMobile = () => useMedia("(max-width: 699px)");

export function TeamName({ t, cls = "", record = true, rank = true, trend = true, mine = false, streak = false }) {
  const rec = record && t.wins != null;
  const run = streak && t.results ? t.results.match(/(.)\1*$/)?.[0] : null;   // "LWWWW" -> "WWWW", shown as 4W
  return (
    <span className={`team-name-tag ${mine ? "is-me" : ""}`}>
      <Headshot src={t.avatar} name={t.name} size="team-avatar" />
      <span className="team-name-lines">
        <span className={cls}>{t.name}</span>
        {(rec || (t.user && t.user !== t.name)) && <span className="small muted team-sub">
          {t.user && t.user !== t.name && <span className="team-user">{t.user}</span>}
          {rec && <span className="team-rec" data-testid="team-record">{t.wins}-{t.losses}{t.ties ? `-${t.ties}` : ""}{trend && t.last === "W" && <span className="good-text"> ▲</span>}{trend && t.last === "L" && <span className="warn-text"> ▼</span>}{run && ` ${run.length}${run[0]}`}{rank && t.rank != null && ` (#${t.rank})`}</span>}
        </span>}
      </span>
    </span>
  );
}



export const TEAM_TABS = [["roster", "Roster"], ["schedule", "Schedule"], ["stats", "Stats"], ["news", "News"]];
const shortName = (n) => { const [first, ...rest] = (n || "").split(" "); return rest.length ? `${first[0]}. ${rest.join(" ")}` : n; };
export function TeamPanel({ abbr, leagueId, refreshKey, onOpenPid, onClose }) {
  const teamUrl = `/leagues/${leagueId}/season/team` + qs({ abbr });
  const [t, setT] = useState(() => peek(teamUrl));
  const [error, setError] = useState("");
  const [tab, setTab] = useState("roster");
  const [news, setNews] = useState(null);
  useEffect(() => { getKeep(teamUrl).then(setT).catch((e) => setError(e.message)); }, [leagueId, abbr, refreshKey]);
  useEffect(() => {
    if (tab === "news" && !news) api.get(`/leagues/${leagueId}/season/team/news` + qs({ abbr })).then((x) => setNews(x.news)).catch(() => setNews([]));
  }, [tab, news, leagueId, abbr]);
  return (
    <div className="panel scroll team-panel" data-testid="team-panel">
      <button className="sidebar-close" onClick={onClose} title="Close team" data-testid="team-close" aria-label="Close team"><Icon name="x" /></button>
      {!t ? error ? <div className="muted">{error}</div> : <Skeleton kind="team" label={`Loading ${abbr}`} /> : <>
        <TeamSummary t={t} link={false} />
        <nav className="profile-tabs" data-testid="team-tabs">
          {TEAM_TABS.map(([id, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)} data-testid={`team-tab-${id}`}>{label}</button>)}
        </nav>
        {tab === "schedule" && (
          <DragScroll className="tp-schedule sec news-scroll" data-testid="team-schedule">{t.schedule.map((g) => (
            <div key={g.date} className={`tp-game ${Math.floor((Date.parse(g.date) / 864e5 + 3) / 7) % 2 ? "wk-alt" : ""} ${g.date === todayIso() ? "is-today" : ""}`}>
              <span className="small muted tp-date">{dayName(g.date)} {md(g.date)}</span>
              <span className="muted tp-at">{g.home ? "vs" : "@"}</span>
              <TeamLink abbr={g.opp}><img className="pic sm" src={teamLogo(g.opp)} alt="" /></TeamLink>
              <TeamLink abbr={g.opp}>{t.names[g.opp] || g.opp}</TeamLink>
              {g.result && <><strong className={`tp-wl ${g.result === "W" ? "tp-w" : "warn-text"}`}>{g.result}</strong><span className="tp-result">{g.pts}-{g.opp_pts}</span></>}
              {g.status === "in_game" && g.pts != null && <span className="tp-result tp-live" data-testid="team-live-score"><GameStatus state="in" detail={g.detail} /> <Num>{g.pts}</Num>-<Num>{g.opp_pts}</Num></span>}
            </div>
          ))}</DragScroll>
        )}
        {tab === "roster" && (
          <div className="team-card">
            {t.ranks && <TeamRanks r={t.ranks} />}
            <DepthGrid grid={t.depth_grid} onSelectPlayer={onOpenPid} />
          </div>
        )}
        {tab === "stats" && (
          <div className="tp-stats-wrap sec"><StatTable className="tp-stats" data-testid="team-stats">
            <thead><tr><th>{t.name}</th>{["MIN", "PTS", "REB", "AST", "FG%", "3PM", "3PA", "3P%", "FT%", "STL", "BLK", "TO", "PF"].map((h) => <th key={h} className="num">{h}</th>)}</tr></thead>
            <tbody>{t.stats.map((r) => (
              <tr key={r.sleeper_id} className="clickable" onClick={() => onOpenPid(r.player_id)}>
                <td><span className="tp-player"><Headshot sleeperId={r.sleeper_id} name={r.name} size="sm" /><span>{shortName(r.name)}</span> <PosList list={r.pos} /></span></td>
                {r.gp ? ["min", "pts", "reb", "ast", "fg_pct", "tpm", "tpa", "tp_pct", "ft_pct", "stl", "blk", "to", "pf"].map((k) => <td key={k} className="num">{r[k] ?? "—"}</td>)
                  : <td className="num muted" colSpan={13}>no games yet</td>}
              </tr>
            ))}</tbody>
          </StatTable></div>
        )}
        {tab === "news" && <DragScroll className="sec news-scroll">{news ? (news.length ? news.map((n, i) => <NewsNote key={i} n={n} open={onOpenPid} />) : <div className="muted">No recent notes on this team's players.</div>)
          : <Skeleton kind="notes" />}</DragScroll>}
        {tab === "roster" && (
          <RosterStatus injuries={t.injuries} onOpenPid={onOpenPid} />
        )}
      </>}
    </div>
  );
}

export const BOX_COLS = [["MIN", (r) => r.min], ["PTS", (r) => r.stats.pts], ["REB", (r) => r.stats.reb], ["AST", (r) => r.stats.ast],
  ["STL", (r) => r.stats.stl], ["BLK", (r) => r.stats.blk], ["TO", (r) => r.stats.to], ["FG", (r) => `${r.stats.fgm}-${r.stats.fga}`],
  ["3PT", (r) => `${r.stats.tpm}-${r.stats.tpa}`], ["FT", (r) => `${r.stats.ftm}-${r.stats.fta}`], ["PF", (r) => r.stats.pf]];
const initialName = (n) => { const [first, ...rest] = (n || "").split(" "); return rest.length ? `${first[0]}. ${rest.join(" ")}` : n; };
export const normName = (n) => (n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "")
  .replace(/\b(jr|sr|ii|iii|iv)\b/g, "").replace(/\s+/g, " ").trim();
const GpHead = ({ src, size = "" }) => src
  ? <img className={`pic ${size} gp-head`} src={src} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
  : <span className={`pic ${size} gp-head`} />;
export function GamePanel({ sel, data, leagueId, onOpenPid, onClose }) {
  const { event, date, team, opp, state } = sel.game;
  const [g, setG] = useState(() => peek(`/leagues/${leagueId}/season/game` + qs(event ? { event } : { date, team, opp })));
  const [error, setError] = useState("");
  const beat = event || state !== "post" ? data.now : null; // reloads with the week; a finished game from a game log: never
  const gameUrl = `/leagues/${leagueId}/season/game` + qs(event ? { event } : { date, team, opp });
  useEffect(() => {
    if (peek(gameUrl)) setG(peek(gameUrl));
    getKeep(gameUrl).then((x) => { setG(x); setError(""); }).catch((e) => setError(e.message));
  }, [gameUrl, beat]);
  const owner = {};
  for (const t of data.teams) for (const sid of t.players) {
    const n = data.players[sid]?.name;
    if (n) owner[normName(n)] = { sid, team: t.user || t.name, mine: t.is_user };
  }
  const { mins, countdown, when } = tipInfo(g?.tip);
  return (
    <div className="panel scroll game-panel" data-testid="game-panel">
      <button className="sidebar-close" onClick={onClose} title="Close game" data-testid="game-close" aria-label="Close game"><Icon name="x" /></button>
      {!g ? error ? <div className="muted">{error}</div> : <Skeleton kind="game" label="Loading the game" /> : <>
        <div className="gp-score">
          {g.teams.map((t, i) => (
            <React.Fragment key={t.abbr}>
              {i === 1 && <div className="gp-status">{g.state !== "in" && g.state !== "post" && mins > 0 && <span className="small muted">TIPS IN</span>}<GameStatus state={g.state} detail={g.detail}>{countdown}</GameStatus><span className="small muted">{when}</span></div>}
              <div className={`gp-team ${i ? "gp-home" : ""}`}>
                {t.logo && <TeamLink abbr={t.abbr}><img className="pic" src={t.logo} alt="" /></TeamLink>}
                <div><div className="gp-abbr"><TeamLink abbr={t.abbr} />{g.state !== "pre" && t.record && <span className="gp-rec"> {t.record}</span>}</div>
                  {g.state === "pre" ? <div className="gp-record">{t.record || "—"}</div> : <div className="gp-pts"><Num>{t.score ?? "—"}</Num></div>}</div>
              </div>
            </React.Fragment>
          ))}
        </div>
        {g.teams.some((t) => t.players.length) && (
          <section className="gp-section" data-testid="game-leaders">
            <Title>Top performers</Title>
            <div className="gp-leaders">{g.teams.map((t) => (
              <div key={t.abbr}>
                <div className="gp-leaders-team">{t.logo && <TeamLink abbr={t.abbr}><img className="pic sm" src={t.logo} alt="" /></TeamLink>}<TeamLink abbr={t.abbr} /></div>
                {[...t.players].sort((a, b) => b.fp - a.fp).slice(0, 5).map((r) => {
                  const own = owner[normName(r.name)];
                  return (
                    <div key={r.name} className={`gp-leader ${r.player_id ? "clickable" : ""}`} onClick={r.player_id ? () => onOpenPid(r.player_id) : undefined}>
                      <GpHead src={r.head} />
                      <div>
                        <div className={`gp-name ${own?.mine ? "gp-mine-name" : ""}`}>{r.name}{r.jersey && <span className="gp-jersey">#{r.jersey}</span>}</div>
                        <div className="gp-line"><span className="gp-fp"><Num>{fp(r.fp)}</Num> FP</span>
                          {r.min != null && <span><strong><Num>{r.min}</Num></strong> MIN</span>}
                          {r.lead.map(([k, v]) => <span key={k}><strong><Num>{v}</Num></strong> {k}</span>)}
                          <span><strong><Num>{r.stats.tpm}</Num></strong> 3PM</span></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ))}</div>
          </section>
        )}
        {g.teams.map((t, i) => {
          const rows = [...t.players].sort((a, b) => b.starter - a.starter || b.min - a.min);
          return (
            <section key={t.abbr} className={`gp-section gp-tint-${i % 2}`}>
              <Title><TeamLink abbr={t.abbr}>{t.name}</TeamLink></Title>
              {g.state === "pre" ? null : rows.length ? (
                <StatTable className="gp-box"><thead><tr><th>Player</th><th className="num">FP</th>{BOX_COLS.map(([h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
                  <tbody>{rows.map((r) => {
                    const own = owner[normName(r.name)];
                    return (
                      <tr key={r.name} className={own?.mine ? "gp-mine" : ""}>
                        <td className={r.player_id ? "clickable" : ""} onClick={r.player_id ? () => onOpenPid(r.player_id) : undefined}>
                          <span className="gp-player">
                            <GpHead src={r.head} size="sm" />
                            <span className="gp-name">{initialName(r.name)}</span>
                          </span>
                        </td>
                        <td className="num"><strong><Num>{fp(r.fp)}</Num></strong></td>
                        {BOX_COLS.map(([h, f]) => <td key={h} className="num"><Num>{f(r)}</Num></td>)}
                      </tr>
                    );
                  })}</tbody></StatTable>
              ) : <div className="small muted">No minutes yet.</div>}
              {t.dnp.some((d) => d.reason) && <div className="small muted gp-dnp">{g.state === "post" ? "DNP" : "Not in yet"}: {t.dnp.filter((d) => d.reason).map((d) => d.name).join(", ")}</div>}
              {t.ranks && <TeamRanks r={t.ranks} />}
              {t.depth_grid && <DepthGrid grid={t.depth_grid} onSelectPlayer={onOpenPid} />}
            </section>
          );
        })}
      </>}
    </div>
  );
}

export const lockEdge = (r) => (r.win_lock ?? 0) - (r.win_wait ?? 0);
/** FP a lock gains over waiting: his locked score minus what his games still to come are worth (in the slot he'd wait in). */
export const lockFp = (r) => (r.x ?? 0) - (r.slot_w ?? r.w ?? 0);
/** Whether the week is already won or lost (98% or more one way): win chances barely move then, so FP ranks the locks. */
export const decided = (p) => p.win_chance != null && (p.win_chance >= 0.98 || p.win_chance <= 0.02);
export const lockableOf = (p) => {
  const fpOnly = decided(p), edge = fpOnly ? lockFp : lockEdge;
  return p.players.filter((r) => r.x != null && r.x_final && r.lock_status !== "locked" && (fpOnly || lockEdge(r) >= -0.05))
    .sort((a, b) => edge(b) - edge(a));
};
export const pct = (x) => `${((x ?? 0) * 100).toFixed(1)}%`;   // win chances: one decimal everywhere

export function gameFacts(g, i, { games, today, lockDate, lockable, check, benched, stuck, hurt, day, team, full }) {
  const played = g.fp != null, live = g.state === "in" || (played && g.state !== "post");
  const later = games.slice(i + 1).some((x) => x.state !== "pre" || x.fp != null);
  const known = !lockDate && check?.date === g.date ? check.state : null;
  const unsure = known === "unsure" && g.state === "post" && !later;
  const dead = lockDate ? g.date !== lockDate : known === "no" || (g.state === "post" && !unsure && (later || !lockable)) || (live && benched);
  const upcoming = g.state === "pre" && !played && !dead;
  const out = hurt && upcoming && (g.date === today || g.proj == null);
  const sits = !out && stuck && upcoming && (g.date === day || g.date === today);
  const exp = live && g.pace != null ? g.pace : g.proj;
  const tip = [
    full && [timeOf(g.tip), played && `${fp(g.fp)} FP`, exp != null && `proj ${fp(exp)}`].filter(Boolean).join("\n"),
    [team, g.score, g.home ? "vs" : "@", g.opp, g.opp_score].filter((x) => x != null && x !== "").join(" "),
    played && g.min != null && !g.box && `${Math.round(g.min)} MIN`,
    g.b2b && g.state === "pre" && "2nd night of a back-to-back",
    g.beat != null && `${Math.round(g.beat * 100)}% to score higher this week`,
    lockDate === g.date ? "locked" : out ? "he's out" : sits ? `can't be locked: ${stuck}` : dead ? "can't be locked" : unsure && "check Sleeper: this may not be lockable",
  ].filter(Boolean).join("\n") + (g.box ? `\n${boxLine(g.box, g.min)}` : "");
  const pace = live && g.pace != null && g.proj != null ? (g.pace >= g.proj ? "up" : "down") : "";
  return { played, live, dead, unsure, upcoming, out, sits, exp, tip, pace };
}

export const EstMark = ({ pace }) => (pace ? <span className="est-mark" role="img" aria-label={pace === "up" ? "Above projection" : "Below projection"}>{pace === "up" ? "▲" : "▼"} </span> : null);

function GameChips({ games, today, lockDate, lockable, check, benched, stuck, hurt, day, lane, team, onOpen }) {
  const graph = useNarrow();
  if (!games.length) return lane ? <span className="chips-lane"><span className="muted small">no games</span></span> : <span className="muted small">no games</span>;
  const chips = games.map((g, i) => {
        const { played, live, dead, upcoming, out, sits, exp, tip, pace } = gameFacts(g, i, { games, today, lockDate, lockable, check, benched, stuck, hurt, day, team, full: graph });
        const at = timeOf(g.tip).replace(":00", "").replace(/\sPM/, "p").replace(/\sAM/, "a");
        return (
          <span key={g.date} data-press={onOpen && g.event ? "" : undefined} onClick={onOpen && g.event ? (e) => { e.stopPropagation(); onOpen(g); } : undefined}
            style={lane?.xs ? { left: lane.left(lane.xs.get(tipMs(g)) ?? 0), ...(lane.scale < 1 && { width: `${(100 * lane.scale) / 16}rem` }) } : undefined}
            className={`game-chip ${graph ? "graph" : ""} ${played ? "played" : ""} ${live ? "live" : ""} ${out ? "dim" : sits ? "sits" : g.date === today && upcoming ? "today" : ""} ${lockDate === g.date ? "locked" : ""} ${day ? (out || sits ? "" : g.date === day && upcoming ? "pick" : lockDate === g.date || live || (g.state === "post" && !dead) ? "" : "dim") : ""} ${dead ? "dead" : ""} ${onOpen && g.event ? "openable" : ""}`}
            data-tip={tip}>
            <span className="gch-day">{live ? <GameStatus state="in" detail={g.detail} /> : <>{dayName(g.date)} <span className="gch-time">{played ? <GameStatus state="post" /> : at}</span></>}</span>
            {lockDate === g.date && <span className="gch-lockbadge" data-testid="lock-badge" role="img" aria-label="Locked"><LockIcon /></span>}
            <span className="gch-fp">{played || exp == null ? <Num>{played ? fp(g.fp) : "—"}</Num> : <span className="gch-ahead"><Num>{fp(exp)}</Num></span>}</span>
            {played && exp != null && <span className={`gch-exp ${pace}`}><EstMark pace={pace} /><Num>{fp(exp)}</Num></span>}
          </span>
        );
      });
  if (!lane) return <span className="chips-row">{chips}</span>;
  return <span className="chips-lane">{lane.xs ? chips : <span className="chips-row">{chips}</span>}</span>;
}

export const boxLine = (b, min) => `${min != null ? `${Math.round(min)} MIN, ` : ""}${b.pts} PTS, ${b.reb} REB, ${b.ast} AST, ${b.stl} STL, ${b.blk} BLK\n${b.fgm}/${b.fga} FG, ${b.tpm} 3PM, ${b.ftm}/${b.fta} FT, ${b.to} TO, ${b.pf} PF`;

const LockIcon = () => (
  <svg className="gch-lock" viewBox="0 0 10 12" aria-hidden="true">
    <path d="M3 5.2V3.6a2 2 0 0 1 4 0v1.6" fill="none" stroke="currentColor" strokeWidth="1.05" />
    <rect x="1" y="5" width="8" height="6.5" rx="1.6" fill="currentColor" />
  </svg>
);

export const tipMs = (g) => Date.parse(g.tip) || Date.parse(`${g.date}T12:00:00`);

/** Room left of a card's right edge after its last chip: the 9px the chips keep above and below. */
const CHIP_INSET = 9;
const CHIP_FULL = 100, CHIP_GAP = 6, HOUR_MIN = 4, HOUR_MAX = 12;
function laneXs(games, width) {
  const CHIP_W = (CHIP_FULL * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 16;   // the chip's size on this screen
  const day = new Map(games);
  const tips = [...day.keys()].sort((a, b) => a - b);
  if (!tips.length || !width) return { xs: new Map(), scale: 1 };
  const t0 = tips[0], span = Math.max(1, tips.at(-1) - t0);
  const place = (s, h, cw) => {
    const x = new Map();
    let prev = 0, start = 0, first = t0, last = t0;
    for (const t of tips) {
      const lin = (s * (t - t0) / span) * (width - cw);
      let v;
      if (day.get(t) !== day.get(last)) { v = Math.max(prev + cw + CHIP_GAP, lin); start = v; first = t; }
      else v = Math.max(prev, start + ((t - first) / 3600e3) * h, lin);
      x.set(t, v); prev = v; last = t;
    }
    return x;
  };
  const ok = (s, h, cw) => place(s, h, cw).get(tips.at(-1)) + cw <= width;
  const most = (lo, hi, f) => {
    if (f(hi)) return hi;
    if (!f(lo)) return null;
    for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (f(m)) lo = m; else hi = m; }
    return lo;
  };
  const h = most(HOUR_MIN, HOUR_MAX, (v) => ok(0, v, CHIP_W));
  if (h == null) {
    const cw = most(0.65 * CHIP_W, CHIP_W, (v) => ok(0, HOUR_MIN, v));
    return cw == null ? { xs: null } : { xs: place(0, HOUR_MIN, cw), scale: cw / CHIP_W };
  }
  const s = most(0, 1, (v) => ok(v, h, CHIP_W));
  return { xs: place(s, h, CHIP_W), scale: 1 };
}

const chipLeft = (width) => (x) => {
  const chip = (CHIP_FULL * parseFloat(getComputedStyle(document.documentElement).fontSize)) / 16 + CHIP_INSET;
  return width > chip ? `calc((100% - ${chip}px) * ${x / (width - chip)})` : x;
};

const sameFields = (a, b) => a === b || (!!a && !!b && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]));
const sameCard = (a, b) => Object.keys(a).every((k) => (k === "r" ? sameFields(a.r, b.r) : a[k] === b[k]));
/** A player's headshot with his team's logo in the bottom-left corner; clicking the logo opens the team. */
export function TeamHeadshot({ sid, src, name, team, tip }) {
  const openTeam = useContext(TeamLinkContext);
  return (
    <span className="mu-hs" data-tip={tip}><Headshot sleeperId={sid} src={src} name={name} />{team && (
      <span className="mu-hs-badge" data-tip="" role="link" onClick={openTeam ? (e) => { e.stopPropagation(); openTeam(team); } : undefined}>
        <img className="mu-hs-logo" src={teamLogo(team)} alt={team} /></span>)}</span>
  );
}

const PlayerCard = React.memo(function PlayerCard({ data, r, open, openGame, stuck, side, day, lane }) {
  const nicks = useUiPref("nicknames");
  if (!r) return <div className={`mu-card empty ${side}`}><span className="muted small">empty</span></div>;
  const p = data.players[r.sid] || { games: [] };
  const starter = r.slot !== "BN" && r.slot !== "IR";
  const locked = isLocked(r);
  return (
    <div className={`mu-card ${side} ${starter ? "" : "bench"} ${locked ? "done" : ""} ${isOut(p.injury_tag) ? "out" : isDoubt(p.injury_tag) ? "doubt" : ""}`} data-testid={`mu-${r.sid}`}>
      <div className="mu-top">
        <div className="mu-id clickable" onClick={() => open(r.sid)} data-testid={`open-${r.sid}`}>
        <TeamHeadshot sid={r.sid} name={r.name} team={p.team} tip={injuryTip(p.injury_tag, p.injury_note)} />
        <div className="mu-who">
          <div className="mu-name"><span className="mu-nm" data-clip={r.name}>{r.name}</span></div>
          <div className="small muted mu-sub" data-clip={p.nick && nicks ? `“${p.nick}”` : undefined}><InjuryTag tag={p.injury_tag} note={p.injury_note} />{!p.team && <>{p.retired ? "Retired" : "FA"} </>}<PosList list={r.pos} />
            {p.nick && nicks && <span className="nick"> “{p.nick}”</span>}</div>
        </div>
        </div>
        <GameChips key={r.sid} games={p.games} team={p.team} today={data.today} day={day} lockDate={locked ? r.lock_date : null} lockable={r.x != null} check={r.lock_check} benched={!starter} stuck={stuck} hurt={isOut(p.injury_tag)} lane={lane}
          onOpen={openGame ? (g) => openGame({ game: g, team: p.team, sid: r.sid, name: r.name }) : null} />
      </div>
    </div>
  );
}, sameCard);

export function bySlot(rows, positions, irSlots) {
  const pool = {};
  for (const r of [...rows].sort((a, b) => b.value - a.value)) (pool[r.slot] ||= []).push(r);
  const fill = (slot, n) => Array.from({ length: n }, () => ({ slot, r: (pool[slot] || []).shift() }));
  const lines = positions.filter((x) => x !== "BN" && x !== "IR").map((slot) => ({ slot, r: (pool[slot] || []).shift() }));
  const bench = fill("BN", Math.max(positions.filter((x) => x === "BN").length, (pool.BN || []).length));
  const ir = fill("IR", Math.max(irSlots || 0, (pool.IR || []).length));
  return { lines, bench, ir };
}

export function flashEl(el) {
  el.classList.remove("ap-flash");
  void el.offsetWidth;
  el.classList.add("ap-flash");
  el.addEventListener("animationend", () => el.classList.remove("ap-flash"), { once: true });
}

export function WeekView({ data, plan, shown, open, openGame, onShow, focus, pill, strip }) {
  const narrow = useNarrow(), thin = useThin(), mobile = useMobile();
  const idxOf = (rid) => data.matchups.findIndex((pair) => pair.some((m) => m.roster_id === rid));
  const mineIdx = Math.max(0, idxOf(plan.roster_id));
  const [idx, setIdx] = useState(() => (focus && idxOf(focus.rid) >= 0 ? idxOf(focus.rid) : mineIdx));
  // The picked roster (the matchup bar, a search or a League jump) is the left side, and the only one on a thin screen.
  // pill = {rid} per tap on the matchup bar (a new object each time); declared before the
  // focus effect so a jump wins on mount.
  const [pick, setPick] = useState(() => focus?.rid ?? pill?.rid ?? null);
  const pillSeen = useRef(pill); // a pill left over from before this mount is not a new tap
  useEffect(() => {
    if (!pill || pill === pillSeen.current) return;
    pillSeen.current = pill;
    if (idxOf(pill.rid) >= 0) setIdx(idxOf(pill.rid));
    setPick(pill.rid);
  }, [pill]);
  useEffect(() => { if (focus && idxOf(focus.rid) >= 0) { setIdx(idxOf(focus.rid)); setPick(focus.rid); } }, [focus]);
  const pair = data.matchups[idx] || [];
  const leftRid = pair.some((m) => m.roster_id === pick) ? pick : idx === mineIdx ? plan.roster_id : pair[0]?.roster_id;
  useEffect(() => { onShow?.(leftRid); }, [leftRid]);
  // The names follow the pick at once; `shown` (the lineup and numbers) stays on screen until the pick's plan has loaded.
  const teamOf = (rid) => data.teams.find((t) => t.roster_id === rid);
  const left = teamOf(leftRid), right = teamOf(pair.find((m) => m.roster_id !== leftRid)?.roster_id);
  // The sections above the lineup change height with the matchup: scroll by as much, so the strip stays under the pointer.
  // Where there's nothing left to scroll back (they shrank near the top of the page), a gap above the lineup holds its place.
  const held = useRef(null), heldTop = useRef(null);
  heldTop.current = held.current?.getBoundingClientRect().top;   // read while rendering: the screen still shows the last one
  React.useLayoutEffect(() => {
    const el = held.current, was = heldTop.current;
    if (!el || was == null) return;
    const panel = el.closest(".panel"), box = panel.closest(".ap-center");
    const scroller = box && getComputedStyle(box).overflowY === "auto" ? box : window;
    const moved = () => el.getBoundingClientRect().top - was;
    // Again for a moment: the sections above settle over a few frames. Any scroll or touch of yours ends it.
    let frame, until = performance.now() + 700;
    const stop = () => { until = 0; };
    const hold = () => {
      panel.style.marginTop = "";
      if (moved()) scroller.scrollBy({ top: moved(), behavior: "instant" });
      if (moved() < -1) panel.style.marginTop = `${-moved()}px`;
      if (performance.now() < until) frame = requestAnimationFrame(hold);
    };
    hold();
    const events = ["wheel", "touchstart", "pointerdown"];
    events.forEach((e) => window.addEventListener(e, stop, { passive: true }));
    return () => { cancelAnimationFrame(frame); events.forEach((e) => window.removeEventListener(e, stop)); };
  }, [shown.roster_id]);
  const nowMs = data.now ? Date.parse(data.now) : Date.now();
  const gamesOf = React.useMemo(() => Object.fromEntries(Object.entries(data.players).map(([sid, p]) => [sid, p.games])), [data.players]);
  const mine = bestLineup(shown, nowMs, data.roster_positions, gamesOf).rows, theirs = shown.opponent?.players || [];
  const gridRef = React.useRef(null);
  const flashed = React.useRef(null);
  useEffect(() => {
    if (!focus || flashed.current === focus || !shown || shown.roster_id !== leftRid || !gridRef.current) return;
    if (idxOf(focus.rid) !== idx || (thin && leftRid !== focus.rid)) return;   // still showing the matchup before the jump
    flashed.current = focus;
    const side = focus.rid === leftRid ? "left" : "right", panel = gridRef.current.closest(".matchup");
    const one = focus.sid && panel.querySelector(`[data-testid="mu-${focus.sid}"]`);
    if (one) { one.scrollIntoView({ behavior: "smooth", block: "center" }); flashEl(one); return; }
    panel.scrollIntoView({ behavior: "smooth", block: "start" });
    [...panel.querySelectorAll(`.mu-card.${side}`), panel.querySelector(side === "left" ? ".mu-head > .mu-team:not(.right)" : ".mu-head > .mu-team.right")].forEach((el) => el && flashEl(el));
  });
  const [laneW, setLaneW] = useState();
  React.useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;
    const measure = () => {
      if (gliding()) return;
      const lanes = [...grid.querySelectorAll(".mu-card .chips-lane")];
      if (lanes.length) setLaneW(Math.min(...lanes.map((e) => e.getBoundingClientRect().width)));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(grid);
    window.addEventListener(GLIDE_END, measure);
    return () => { ro.disconnect(); window.removeEventListener(GLIDE_END, measure); };
  });
  const games = (players) => players.flatMap((r) => (data.players[r.sid]?.games || []).map((g) => [tipMs(g), g.date]));
  const xs = React.useMemo(() => (narrow ? { xs: null } : { ...laneXs([...games(shown?.players || []), ...games(shown?.opponent?.players || [])], laneW - CHIP_INSET), left: chipLeft(laneW) }),
    [shown, data.players, laneW, narrow]);
  const o = shown.opponent;
  const L = bySlot(mine, data.roster_positions, data.reserve_slots);
  const R = o ? bySlot(theirs, data.roster_positions, data.reserve_slots) : { lines: [], bench: [], ir: [] };
  const irRows = Math.max(L.ir.length, R.ir.length);
  const allRows = L.lines.length + Math.max(L.bench.length, R.bench.length) + irRows;
  const nBench = Math.max(L.bench.length, R.bench.length);
  const rowT = `minmax(${ROW_MIN / 16}rem, 1fr)`;
  const tracks = [...Array(L.lines.length).fill(rowT), ...(nBench ? [`${SPACER}px`, ...Array(nBench).fill(rowT)] : []),
    ...(irRows ? [`${SPACER}px`, ...Array(irRows).fill(rowT)] : [])];
  const minH = allRows * ROW_MIN + (tracks.length - allRows) * SPACER + (tracks.length - 1) * 5;
  const stuck = (r, rows) => (r && !canStart(r, rows, data.roster_positions) ? "every slot he fits is locked" : "");
  const row = (l, r, key, slot, first, gr) => (
    <React.Fragment key={key}>
      <div className="mu-cell" style={{ gridRow: gr }}><PlayerCard data={data} r={l?.r} open={open} openGame={openGame} stuck={stuck(l?.r, mine)} side="left" day={data.day} lane={xs} /></div>
      <div className={`mu-slot ${first ? "first" : ""}`} style={{ gridRow: gr }}><PosTag text={slot} /></div>
      {!thin && <div className="mu-cell" style={{ gridRow: gr }}><PlayerCard data={data} r={r?.r} open={open} openGame={openGame} stuck={stuck(r?.r, theirs)} side="right" day={data.day} lane={xs} /></div>}
    </React.Fragment>
  );
  const benchAt = L.lines.length + 2, irAt = benchAt + nBench + (nBench ? 1 : 0);
  return (
    <>
    <section className="panel ap-strip">
      <Title>Matchups</Title>
      <div ref={held}>{strip}</div>
    </section>
    <div className={`panel matchup ${thin ? "thin" : ""} ${mobile ? "mobile" : ""}`} data-testid="my-week">
      <Title>Lineup</Title>
      <div className="mu-sides">
      <div className="mu-head">
        <div className="mu-team">
          <TeamName t={left} cls="mc-name" mine={leftRid === plan.roster_id} />
          <span className="mu-score">{hasMax(shown) && <span className="mu-exp-total"><Num key={shown.roster_id}>{fp(shown.expected)}</Num></span>}<span className="mc-points"><Num key={shown.roster_id}>{fp(shown.points)}</Num></span></span>
        </div>
        {!thin && <div className="mu-team right">
          {o && <span className="mu-score"><span className="mc-points"><Num key={shown.roster_id}>{fp(o.points)}</Num></span>{hasMax(o) && <span className="mu-exp-total"><Num key={shown.roster_id}>{fp(o.expected)}</Num></span>}</span>}
          {right ? <TeamName t={right} cls="mc-name" /> : <span className="mc-name">no opponent</span>}
        </div>}
      </div>
      <div className="mu-scroll">
      <div className="mu-grid" ref={gridRef} style={{ gridTemplateRows: tracks.join(" "), minHeight: minH }}>
        {L.lines.map((l, i) => row(l, R.lines[i], `s${i}`, l.slot, false, i + 1))}
        {nBench > 0 && <div className="mu-divider" style={{ gridRow: benchAt - 1 }} />}
        {Array.from({ length: nBench }, (_, i) => row(L.bench[i], R.bench[i], `b${i}`, "BN", false, benchAt + i))}
        {irRows > 0 && <div className="mu-divider" style={{ gridRow: irAt - 1 }} />}
        {Array.from({ length: irRows }, (_, i) => row(L.ir[i], R.ir[i], `i${i}`, "IR", false, irAt + i))}
      </div>
      </div>
      </div>
    </div>
    </>
  );
}

const GAME_MS = 135 * 60000;
export function bestLineup(team, atMs, positions, games = {}) {
  const players = team?.players || [], seats = team?.today?.seats;
  if (!seats) return { rows: players, pairs: [] };
  const best = {};
  for (const [slot, sids] of Object.entries(seats)) for (const sid of sids) best[sid] = slot;
  const now = Object.fromEntries(players.map((r) => [r.sid, r.slot]));
  const pos = Object.fromEntries(players.map((r) => [r.sid, r.pos || []]));
  const playing = (sid) => (games[sid] || []).some((g) => {
    const tip = Date.parse(g.tip);
    return tip <= atMs && g.state !== "post" && (g.state === "in" || atMs < tip + GAME_MS);
  });
  const fixed = new Set(players.filter((r) => isLocked(r)
    || (r.slot === "BN" && playing(r.sid))).map((r) => r.sid));
  const after = reseat(now, Object.fromEntries(players.map((r) => [r.sid, best[r.sid] || (r.slot === "IR" ? "IR" : "BN")])), pos, positions, fixed);
  const rows = players.map((r) => ({ ...r, slot: after[r.sid] }));
  return { rows, pairs: swapSteps(now, after, pos) };
}

/** Whether a team's expected total is worth showing beside its score: it differs, or games are still to come. */
export const hasMax = (t) => t.games_left > 0 || Math.abs(t.expected - t.points) >= 0.005;

const ROW_MIN = 54;

export const newsTime = (iso) => {
  if (!iso) return "";
  const t = new Date(iso), mins = Math.max(0, Math.floor((Date.now() - t) / 60000));
  const d = Math.floor(mins / 1440), h = Math.floor((mins % 1440) / 60);
  const ago = mins < 60 ? `${mins}m` : d ? `${d}d ${h}h` : `${h}h`;
  return `${ago} ago, ${fmt(t, { month: "2-digit", day: "2-digit", year: "2-digit" })}`;
};

function NewsNote({ n, open, owner }) {
  const title = n.headline.startsWith(`${n.name} - `) ? n.headline.slice(n.name.length + 3) : n.headline;
  return (
    <div className={`news-item ${n.injury ? "injury" : ""} ${isDoubt(n.injury_tag) ? "doubt" : ""}`}>
      <div className="news-head">
        <span className="clickable news-player" onClick={() => open(n.player_id)}>
          <Headshot sleeperId={n.sid} name={n.name} /> <strong>{n.name}</strong>
        </span>
        {n.pos?.length > 0 && <span className="small"><PosList list={n.pos} /></span>}
        {n.role && <span className={`role-tag ${n.role.star ? "star" : ""}`}>{n.role.label}</span>}
        {n.team && <span className="small muted"><TeamTag abbr={n.team} boxed /></span>}
        <InjuryTag tag={n.injury_tag} note={n.injury_note} />
        {owner && n.owner && <span className="badge">{n.owner}</span>}
        <span className="small muted news-time">{newsTime(n.published)}</span>
      </div>
      <div className={`news-title ${hang(n.headline)}`}>{title}</div>
      {n.story && <div className={`small news-story ${hang(n.story)}`}>{n.story}</div>}
      {n.ai && <div className="small news-ai" data-testid="news-ai"><b>Takeaway</b> {n.ai}</div>}
    </div>
  );
}

export const LEAGUE_NEWS = 80;

function TeamsReport({ leagueId, open, refreshKey }) {
  const r = useGet(`/leagues/${leagueId}/season/injuries`, { refresh: refreshKey, fallback: { teams: [], names: {} } });
  const openTeam = useContext(TeamLinkContext);
  const order = (ps) => [...ps].sort((a, b) => !!b.starter - !!a.starter || (a.role?.rank ?? 99) - (b.role?.rank ?? 99));
  return (
    <div className="panel news-teams" data-testid="teams-report">
      <Title>Teams report</Title>
      {!r ? <Skeleton kind="injuries" label="Loading injuries" /> : r.teams.map((t, i) => (
        <div key={t.abbr} className="tr-team clickable" onClick={() => openTeam?.(t.abbr)} data-testid={`report-${t.abbr}`}>
          <span className="muted tr-rank">{i + 1}</span>
          <img className="pic" src={teamLogo(t.abbr)} alt="" />
          <div className="tr-body">
            <div className="tr-top"><strong>{r.names[t.abbr] || t.abbr}</strong>
              <span className="tr-counts">
                {t.starters_out > 0 && <span className="health-out">{t.starters_out} starter{t.starters_out > 1 ? "s" : ""} out</span>}
                {t.starters_q > 0 && <span className="health-q">{t.starters_q} starter{t.starters_q > 1 ? "s" : ""} in doubt</span>}
              </span></div>
            <div className="tr-names">{order(t.players).map((h) => (
              <div key={h.sid} className={`tr-player ${h.player_id ? "clickable" : ""}`}
                onClick={h.player_id ? (e) => { e.stopPropagation(); open(h.player_id); } : undefined}>
                <Headshot sleeperId={h.sid} name={h.name} size="sm" />
                <span className={`health-${h.group} ${h.starter ? "tr-starter" : ""}`}>{h.name}</span>
                {h.role && <span className={`role-tag ${h.role.star ? "star" : ""}`}
                  data-tip={h.role.shared_with ? `Shares the #1 option with ${h.role.shared_with.name} (${h.role.shared_with.fpg} projected FP/G)` : undefined}>{h.role.label.replace(" option", "").replace("Role player", "RP")}</span>}
                <span className="muted small tr-why"><InjuryTag tag={h.status} />{[h.body, h.note].filter(Boolean).join(" ")}</span></div>))}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

function TeamPick({ value, onChange, teams }) {
  const ref = useRef(null);
  useEffect(() => {
    const away = (e) => { if (ref.current && !ref.current.contains(e.target)) ref.current.open = false; };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  const pick = (t) => { onChange(t); ref.current.open = false; };
  const row = (t) => <>{t ? <img className="pic sm" src={teamLogo(t)} alt="" /> : null}{t || "All NBA teams"}</>;
  return (
    <details className="team-pick" ref={ref} data-testid="news-nba">
      <summary>{row(value)}</summary>
      <div className="team-pick-list">
        {["", ...teams].map((t) => <button key={t} type="button" className={`ghost ${t === value ? "active" : ""}`} onClick={() => pick(t)}>{row(t)}</button>)}
      </div>
    </details>
  );
}

export function NewsView({ leagueId, open, refreshKey }) {
  const newsUrl = `/leagues/${leagueId}/season/news`;
  const [news, setNews] = useState(() => peek(newsUrl));
  const [error, setError] = useState("");
  const [q, setQ] = useState(""), [nba, setNba] = useState(""), [mgr, setMgr] = useState(""), [inj, setInj] = useState(false), [tab, setTab] = useState("mine");
  const [watched] = useWatch(leagueId);
  const watchKey = watched.join(",");
  const mobile = useMobile(), [teamsOpen, setTeamsOpen] = useState(false);
  const backdrop = useBackdrop(() => setTeamsOpen(false));
  useBackClose(teamsOpen, () => setTeamsOpen(false));
  useEffect(() => {
    getKeep(newsUrl).then((n) => { setNews(n); setError(""); }).catch((e) => setError(e.message));
  }, [leagueId, refreshKey, watchKey]);
  if (error && !news) return <div className="panel error">{error}</div>;
  if (!news) return <Skeleton kind="news" label="Loading news" />;
  const words = q.toLowerCase().trim();
  const keep = (n) => (!nba || n.team === nba) && (!inj || n.injury)
    && (!words || [n.name, n.team, n.user, n.headline, n.story].join(" ").toLowerCase().includes(words));
  const all = [...news.mine, ...news.league, ...news.free];
  const lists = {
    mine: news.mine,
    watched: all.filter((n) => watched.includes(n.player_id)).sort((a, b) => (b.published || "").localeCompare(a.published || "")),
    league: news.league.filter((n) => !mgr || n.user === mgr),
  };
  const shown = lists[tab].filter(keep);
  const nbaTeams = [...new Set(all.map((n) => n.team).filter(Boolean))].sort();
  const managers = [...new Set(news.league.map((n) => n.user))].sort((a, b) => a.localeCompare(b));
  const empty = { mine: "No recent notes on your players", watched: watched.length ? "No recent notes on your watched players" : "No watched players yet: open a player and press Watch", league: "No notes", free: "No notes" }[tab];
  return (
    <div className="news-wrap">
    {!mobile && <TeamsReport leagueId={leagueId} open={open} refreshKey={refreshKey} />}
    {mobile && teamsOpen && createPortal(
      <div className="ap-sheet-wrap teams-pop" {...backdrop}>
        <Dialog className="ap-sheet" label="Teams report" onEscape={() => setTeamsOpen(false)}>
          <button className="small teams-pop-x" onClick={() => setTeamsOpen(false)} aria-label="Close teams report"><Icon name="x" /></button>
          <TeamsReport leagueId={leagueId} open={open} refreshKey={refreshKey} />
        </Dialog>
      </div>, document.querySelector(".ap") || document.body)}
    <div className="news-col">
      <div className="panel news-filters" data-testid="news-filters">
        {mobile && <button type="button" onClick={() => setTeamsOpen(true)} data-testid="teams-report-open">Teams report</button>}
        <SearchInput aria-label="Search player, team, manager or note" value={q} onChange={setQ} data-testid="news-search" />
        <TeamPick value={nba} onChange={setNba} teams={nbaTeams} />
        {tab === "league" && <select value={mgr} onChange={(e) => setMgr(e.target.value)} data-testid="news-manager"><option value="">All managers</option>{managers.map((m) => <option key={m}>{m}</option>)}</select>}
        <label className="inline"><input type="checkbox" checked={inj} onChange={(e) => setInj(e.target.checked)} data-testid="news-injuries" /> Injuries only</label>
      </div>
      <div className="profile-tabs news-tabs" role="tablist">
        {[["mine", "My team"], ["watched", "Watched"], ["league", "League-wide"]].map(([id, label]) => (
          <button key={id} role="tab" className={tab === id ? "active" : ""} onClick={() => setTab(id)} data-testid={`news-tab-${id}`}>{label}</button>))}
      </div>
      <div className="news-list">
        <div className="panel news" data-testid={`news-${tab}`}>
          {shown.length ? shown.slice(0, tab === "league" ? LEAGUE_NEWS : undefined).map((n, i) => <NewsNote key={i} n={n} open={open} owner={tab === "league" || tab === "watched"} />)
            : <div className="muted">{shown.length === 0 && (q || nba || inj) ? "No notes match." : `${empty}.`}</div>}
        </div>
      </div>
    </div>
    </div>
  );
}

function BestGames({ leagueId, week, openPid, openGame }) {
  const games = useGet(`/leagues/${leagueId}/season/best` + qs({ week }), { fallback: { games: [] } })?.games;
  return (
    <div className="panel" data-testid="best-games">
      <Title>Best games</Title>
      {!games ? <Skeleton kind="best" label="Loading the best games" /> : !games.length ? <div className="muted small">No games played yet.</div> : (
        <div className="best-games">{games.map((b, i) => {
          const g = b.game, sides = [[b.team, g.score], [g.opp, g.opp_score]], [away, home] = g.home ? [sides[1], sides[0]] : sides;
          return (
            <div key={`${b.sid}-${g.date}`} className="best-game">
              <span className="best-rank">{i + 1}</span>
              <TeamHeadshot sid={b.sid} name={b.name} team={b.team} />
              <div className="best-main">
                <div><strong className={b.player_id && openPid ? "clickable" : ""} onClick={b.player_id && openPid ? () => openPid(b.player_id) : undefined}>{b.name}</strong>
                  {" "}<span className="small muted"><PosList list={b.pos} /></span></div>
                <div className="small muted best-line">{b.lead.map(([k, v]) => <span key={k}><strong><Num>{v}</Num></strong> {k}</span>)}
                  <span><Num>{`${b.fg[0]}/${b.fg[1]}`}</Num> FG</span><span><Num>{`${b.tp[0]}/${b.tp[1]}`}</Num> 3PT</span><span><Num>{`${b.ft[0]}/${b.ft[1]}`}</Num> FT</span><span><Num>{b.min}</Num> MIN</span></div>
              </div>
              <span className="best-fp"><Num>{fp(b.fp)}</Num><small>FP</small></span>
              <div className={`best-gamecard ${g.event && openGame ? "clickable" : ""}`}
                onClick={g.event && openGame ? () => openGame({ game: g, team: b.team, sid: b.sid, name: b.name }) : undefined}>
                {[away, home].map(([abbr, pts]) => (
                  <div key={abbr} className={`best-gc-team ${abbr === b.team ? "his" : ""}`}><TeamLink abbr={abbr}><img className="pic sm" src={teamLogo(abbr)} alt="" /></TeamLink> {abbr}<strong><Num>{pts ?? "—"}</Num></strong></div>))}
                <div className="best-gc-status"><GameStatus state={g.state} detail={g.detail} /> {dayName(g.date)}</div>
              </div>
            </div>
          );
        })}</div>
      )}
    </div>
  );
}

/** The week shown once it's over, else the week before. */
export const reportWeek = (data) => (data.dates?.length > 0 && data.today > data.dates[data.dates.length - 1] ? data.week : data.week - 1);

/** The report on the week shown once it's over, else the week before: best and worst team, league awards, and every
 *  manager's efficiency (points locked out of their best possible lineup). */
function WeekReport({ data, leagueId, onPick }) {
  const week = reportWeek(data);
  const r = useGet(week >= 1 ? `/leagues/${leagueId}/season/report` + qs({ week }) : null, { fallback: {} });
  const rep = r?.report;
  if (week >= 1 && !r) return <Skeleton kind="report" label="Loading the weekly report" />;
  if (!rep) return null;
  const percent = (t) => `${Math.round(t.share * 100)}%`;
  const ofMax = (t) => `${fp(t.points)} of ${fp(t.perfect)} FP`;
  const tile = (label, t, line) => t && (
    <div className="wr-tile"><Label>{label}</Label>{line && <span className="small muted">{line}</span>}
      <div className="wr-team clickable" onClick={() => onPick(t.roster_id)}><TeamName t={t} /><strong>{fp(t.points)}</strong></div></div>
  );
  const most = rep.teams[0], least = rep.teams[rep.teams.length - 1];
  return (
    <>
      <div className="panel" data-testid="week-report">
        <Title>Week {rep.week} report</Title>
        <div className="wr-grid">{tile("Best team", rep.best)}{tile("Worst team", rep.worst)}</div>
      </div>
      <div className="panel" data-testid="league-awards">
        <Title>League awards</Title>
        <div className="wr-grid">
          {tile("Most efficient manager", most, `${percent(most)} efficiency, ${ofMax(most)}`)}
          {tile("Least efficient manager", least, `${percent(least)} efficiency, ${ofMax(least)}`)}
          {tile("Highest points in a loss", rep.high_loss)}
          {tile("Lowest points in a win", rep.low_win)}
        </div>
      </div>
      <div className="panel" data-testid="peak-performance">
        <Title>Peak performance</Title>
        {rep.teams.map((t, i) => (
          <div key={t.roster_id} className="pp-row clickable" onClick={() => onPick(t.roster_id)}>
            <b className="pp-rank">{i + 1}</b>
            <TeamName t={t} record={false} />
            <span className="small muted pp-pts">{ofMax(t)}</span>
            <strong className="pp-pct">{percent(t)}</strong>
            <span className="pp-bar"><span style={{ width: `${Math.min(100, t.share * 100)}%` }} /></span>
          </div>
        ))}
      </div>
    </>
  );
}

/** A premium account's daily AI sections: Your team (things only research would turn up) and Around the NBA. */
function AiBrief({ leagueId }) {
  const b = useGet(`/leagues/${leagueId}/season/brief`, { fallback: {} }), premium = usePremium();
  if (!b) return premium && <Skeleton kind="brief" label="Loading the daily report" />;
  if (!b.team && !b.nba) return null;
  return (
    <div className="panel" data-testid="ai-brief">
      <Title>Daily report</Title>
      {b.team && <div className="wr-recap"><SubLabel>Your team</SubLabel><p className={hang(b.team)}>{b.team}</p></div>}
      {b.nba && <div className="wr-recap"><SubLabel>Around the NBA</SubLabel><p className={hang(b.nba)}>{b.nba}</p></div>}
    </div>
  );
}

export function LeagueView({ data, leagueId, openPid, openGame, openMatchup, Standings }) {
  const team = Object.fromEntries(data.teams.map((t) => [t.roster_id, t]));
  const over = data.dates?.length > 0 && data.today > data.dates[data.dates.length - 1];   // a finished week: winner bold white, loser grey
  // Each manager's chance to win this week and expected final FP: one plan per matchup (your own without roster_id, so it
  // matches Today's numbers), at most once a minute: that is 5 plans for the server.
  const [plans, setPlans] = useState({});   // plan url -> plan, or false if it couldn't be loaded
  /** The team a matchup's plan is for and the plan's url; null when there is nothing to work out (finished week, no opponent). */
  const askOf = (pair) => {
    if (over || pair.length !== 2) return null;
    const mine = pair.find((m) => team[m.roster_id]?.is_user), a = mine || pair[0];
    return { rid: a.roster_id, url: `/leagues/${leagueId}/season/plan` + qs({ week: data.week, roster_id: mine ? null : a.roster_id }) };
  };
  useEffect(() => {
    data.matchups.map(askOf).filter(Boolean).forEach(({ url }) => getKeep(url)
      .then((p) => setPlans((o) => ({ ...o, [url]: p }))).catch(() => setPlans((o) => ({ ...o, [url]: o[url] || peek(url) || false }))));
  }, [leagueId, data.week, data.now?.slice(0, 16), over]);
  return (
    <>
      <AiBrief leagueId={leagueId} />
      <div className="panel">
        <Title>Matchups</Title>
        <div className="league-matchups">
          {data.matchups.map((pair, i) => {
            const ask = askOf(pair), p = ask && (plans[ask.url] ?? peek(ask.url)), waiting = ask && p == null;
            return (
            <div key={i} className="lm-card">
              {pair.map((m) => {
                const t = team[m.roster_id] || {}, other = pair.find((x) => x !== m);
                const w = p?.win_chance == null ? null : m.roster_id === ask.rid ? { win: p.win_chance, exp: p.expected } : { win: 1 - p.win_chance, exp: p.opponent?.expected };
                return (
                  <div key={m.roster_id} className={`lm-row clickable ${t.is_user ? "me" : ""} ${!over || !other ? "" : (m.points || 0) > (other.points || 0) ? "won" : (m.points || 0) < (other.points || 0) ? "lost" : ""}`}
                    onClick={() => openMatchup(m.roster_id)} data-tip="Jump to this team's matchup">
                    <TeamName t={t} rank={false} trend={false} mine={!!t.is_user} />
                    <span className="lm-score">
                      {waiting && <span className="mu-exp-total sk" aria-hidden="true">000.00</span>}
                      {w?.exp != null && Math.abs(w.exp - (m.points || 0)) >= 0.005 && <span className="mu-exp-total" data-tip="Expected final FP this week (as on Today)"><Num>{fp(w.exp)}</Num></span>}
                      <strong><Num>{fp(m.points || 0)}</Num></strong>
                    </span>
                    {!over && <span className={`small lm-wp ${!w ? "muted" : w.win >= 0.5 ? "good-text" : "warn-text"}`} data-tip="Chance to win this week">{w ? <Num>{pct(w.win)}</Num> : waiting ? <span className="sk" aria-label="Working out the win chance">00%</span> : "-"}</span>}
                  </div>
                );
              })}
            </div>
            );
          })}
        </div>
      </div>
      <BestGames leagueId={leagueId} week={data.week} openPid={openPid} openGame={openGame} />
      <Standings data={data} onPick={openMatchup} />
      <WeekReport data={data} leagueId={leagueId} onPick={openMatchup} />
    </>
  );
}

const Mates = ({ lines }) => lines.map((line) => <span key={line} className="wv-mates">{line}</span>);

function FreeToWatch({ players, weakest, onSelect }) {
  const change = (label, was, now) => now != null && <span className="fw-stat"><small>{label}</small>{was != null && <><span className="muted">{was}</span><span className="muted" aria-label="to">→</span></>}<strong>{now}</strong></span>;
  return (
    <div className="panel waivers" data-testid="free-to-watch">
      <Title>Free agents to watch</Title>
      <div className="fw-grid">{players.map((p) => (
        <button type="button" key={p.sleeper_id} className="wr-tile fw-card" onClick={() => onSelect(p.player_id)}>
          <span className="fw-head">
            <TeamHeadshot sid={p.sleeper_id} name={p.name} team={p.team} />
            <span className="fw-who"><strong>{p.name}<InjuryTag tag={p.injury_tag} /></strong><span className="small muted"><AbbrTag abbr={p.team} /> <PosList list={p.pos} /></span></span>
          </span>
          <span className="fw-tags">
            {p.best && <span className="fact">Best <PosTag text={p.best} /></span>}
            {p.rising && <span className="fact">On the rise</span>}
          </span>
          <span className="fw-stats">{change("MIN", p.was?.min, p.min)}{change("FP/G", p.was?.fp?.toFixed(1), p.fp?.toFixed(1))}{change("Forecast", null, p.forecast?.toFixed(1))}</span>
          <Mates lines={teammateNotes(p)} />
          {p.why && <span className="fw-why">{p.why}</span>}
        </button>))}</div>
      {weakest?.length > 0 && <div className="small muted wv-weak">Your lowest forecasts: {weakest.map((c) => `${c.name} ${c.forecast.toFixed(1)}`).join(", ")}</div>}
    </div>
  );
}

function Pickups({ rows, onSelect }) {
  const [open, setOpen] = useState(false);
  const { th, order } = useSort();
  const sorted = order(rows, pickupValue), shown = open ? sorted : sorted.slice(0, PICKUPS_SHOWN);
  const tone = (p, k) => (k !== "change" || !p.change ? "" : p.change > 0 ? "good-text" : "warn-text");
  return (
    <div className="panel waivers" data-testid="pickups">
      <div className="wv-head"><Title>Recent pickups</Title><span className="small muted">{PICKUPS_NOTE}</span></div>
      {!rows.length ? <div className="muted">No one has picked up a player yet.</div> : <>
        <StatTable className="wv-table wv-pickups">
          <thead><tr>{th("name", "Player")}{th("owner", "Manager")}{PICKUP_COLS.map(([k, l]) => th(k, l))}</tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.id} className="clickable" onClick={() => onSelect(p.player_id)}>
              <td><div className="wv-player"><Headshot sleeperId={p.sleeper_id} name={p.name} />
                <div><strong>{p.name}</strong><InjuryTag tag={p.injury_tag} /><div className="small muted"><AbbrTag abbr={p.team} link /> <PosList list={p.pos} /></div><Mates lines={pickupNotes(p)} /></div></div></td>
              <td className="players-owner"><span className={`team-name-tag ${p.manager.is_user ? "is-me" : ""}`}><Headshot src={p.manager.avatar} name={p.manager.name} size="team-avatar" /><span className="team-name-lines"><span>{p.manager.name}</span><span className="small muted">{pickupWhen(p)}</span></span></span></td>
              {PICKUP_COLS.map(([k]) => <td key={k} className={`num ${tone(p, k)}`}>{k === "after" ? <strong>{pickupText(p, k)}</strong> : pickupText(p, k)}{pickupDetail(p, k) && <small>{pickupDetail(p, k)}</small>}</td>)}</tr>
          ))}</tbody>
        </StatTable>
        {rows.length > PICKUPS_SHOWN && <button type="button" className="small ghost activity-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show fewer" : `Show all ${rows.length}`}</button>}
      </>}
    </div>
  );
}

export function WaiversView({ leagueId, onSelect, onAll }) {
  const w = useGet(`/leagues/${leagueId}/season/waivers`, { fallback: { error: "Free agents didn't load. Try again in a minute." } });
  const [sort, setSort] = useState(null);
  if (!w) return <Skeleton kind="waivers" label="Loading free agents" />;
  if (w.error) return <div className="panel waivers warn-text" data-testid="waivers-error">{w.error}</div>;
  const faab = w.type === "FAAB";
  const STATS = [["fp", "FP/G"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["gp", "GP"]];
  const val = (c, k) => (["forecast", "gain", "owned", "started", "games_left", "games_next"].includes(k) ? c[k] : c.season?.[k]);
  const claims = !sort ? w.claims : [...w.claims].sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    return x == null || y == null ? (x == null) - (y == null) : sort.dir * (x - y);
  });
  const th = (k, label, tip, short) => (
    <th className="num clickable" data-tip={tip} data-short={short} aria-sort={sort?.k === k ? (sort.dir === 1 ? "descending" : "ascending") : undefined} onClick={() => setSort(sort?.k !== k ? { k, dir: 1 } : sort.dir === 1 ? { k, dir: -1 } : null)} data-testid={`sort-${k}`}>
      {label}{sort?.k === k && (sort.dir === 1 ? " ▲" : " ▼")}</th>);
  const until = untilText(Math.max(0, Math.round((Date.parse(w.next_run) - Date.now()) / 60000)));
  const runDay = fmt(w.next_run, { weekday: "short" });
  return (
    <>
    <div className="panel waivers wv-run" data-testid="waiver-run">
      <div className="wv-head">
        <span className="wv-next" data-testid="waiver-next">Next run <strong>{runDay} {timeOf(w.next_run)}</strong> <span className="muted">in {until}</span></span>
        <span className="wv-chip">{faab ? "Blind FAAB" : `${w.type} priority`}</span>
        <span className="wv-chip">Runs {w.runs.map((r) => fmt(r, { weekday: "short" })).join(" & ")} at {timeOf(w.next_run)}</span>
        {faab && (
          <span className="wv-faab" data-tip="FAAB left this season">
            <span className="wv-meter"><span style={{ width: `${(w.faab_left / w.budget) * 100}%` }} /></span>
            <strong>${w.faab_left}</strong><span className="muted"> / ${w.budget}</span>
          </span>
        )}
        {w.bids && <span className="wv-chip">Winning bids: half ${w.bids.typical} or less, a quarter ${w.bids.high} or more</span>}
      </div>
    </div>
    {w.watch?.length > 0 && <FreeToWatch players={w.watch} weakest={w.weakest} onSelect={onSelect} />}
    <div className="panel waivers" data-testid="waivers">
      <div className="wv-head">
        <Title>Best available</Title>
        {onAll && <ResearchLink onOpen={onAll} testid="all-free-agents">See all free agents</ResearchLink>}
      </div>
      {w.claims.length ? (
        <StatTable className="wv-table wv-claims">
          <thead><tr><th>Player</th>
            {th("forecast", "Forecast", FORECAST_TIP)}
            {th("gain", "Gain", gainTip(w.weakest))}
            {STATS.map(([k, l]) => th(k, l))}
            {th("owned", "Rostered", "The share of all Sleeper leagues that have him on a roster.", "Rost.")}
            {th("started", "Started", "The share of all Sleeper leagues that started him this week.", "Start")}
            {th("games_left", "Games this week", `His games this week after a claim lands (${runDay} ${timeOf(w.next_run)}).`, "This wk")}
            {th("games_next", "Games next week", LOCKED_TIP, "Next wk")}
</tr></thead>
          <tbody>{claims.map((c) => (
            <tr key={c.player_id} className="clickable" onClick={() => onSelect(c.player_id)}>
              <td><div className="wv-player"><Headshot sleeperId={c.sleeper_id} name={c.name} />
                <div><strong>{c.name}</strong><InjuryTag tag={c.injury_tag} /><div className="small muted"><AbbrTag abbr={c.team} link /> <PosList list={c.pos} /></div><Mates lines={teammateNotes(c, 1)} />
                </div></div></td>
              <td className="num" data-testid="waiver-forecast"><strong>{c.forecast?.toFixed(1) ?? "-"}</strong></td>
              <td className={`num ${c.gain > 0 ? "good-text" : c.gain < 0 ? "warn-text" : ""}`}>{signedText(c.gain)}</td>
              {STATS.map(([k]) => <td key={k} className="num" data-testid={k === "fp" ? "waiver-stats" : undefined}>{c.season ? (k === "fp" ? c.season.fp.toFixed(2) : k === "gp" ? c.season.gp : c.season[k]?.toFixed(1) ?? "-") : <span className="muted">-</span>}</td>)}
              <td className="num"><strong>{c.owned != null ? `${c.owned.toFixed(1)}%` : "-"}</strong></td>
              <td className="num">{c.started != null ? `${c.started.toFixed(1)}%` : "-"}</td>
              <td className="num"><strong>{c.games_left}</strong></td><td className="num"><strong>{c.games_next}</strong>{c.locked_next != null && <small>{c.locked_next.toFixed(1)} FP</small>}</td></tr>))}</tbody>
        </StatTable>
      ) : <div className="muted">No free agents found.</div>}
    </div>
    <Pickups rows={w.pickups || []} onSelect={onSelect} />
    </>
  );
}
