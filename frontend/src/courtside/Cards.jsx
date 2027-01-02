import { useEffect, useState } from "react";
import { api, getKeep, peek, qs } from "../api.js";
import Dialog from "../core/Dialog.jsx";
import ErrorBoundary from "../core/ErrorBoundary.jsx";
import GameStatus from "../core/GameStatus.jsx";
import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { Num } from "../core/motion.jsx";
import { DepthGrid, RANK_STATS, STATUS, TABS } from "../core/PlayerSidebar.jsx";
import { PosList } from "../core/Pos.jsx";
import { useUiPref } from "../core/uiPrefs.js";
import Skeleton from "../core/Skeleton.jsx";
import TeamLink, { teamLogo } from "../core/TeamLink.jsx";
import useBackClose from "../core/useBackClose.js";
import useBackdrop from "../core/useBackdrop.js";
import { useWatch } from "../core/watch.js";
import { ordinal } from "../draft/SpendingGuide.jsx";
import { BOX_COLS, TEAM_TABS, dayName, fp, normName } from "../lockin/SeasonPage.jsx";
import DraftLink from "../core/DraftLink.jsx";
import { BEST_TIP, LOOK_STATS, DraftedBy, photoOf, statText, statTip, useDraftLook } from "../lockin/draftClass.jsx";
import { BestPicks, DraftYears, ResearchLink } from "../lockin/DraftLook.jsx";
import { PlayerOrigin } from "../core/OriginLogo.jsx";
import { SeasonCareer, SeasonHistory, SeasonLog } from "../lockin/SeasonProfile.jsx";
import { fmt, tipInfo, todayIso } from "../lockin/tz.js";
import LockAnswer from "./LockAnswer.jsx";
import { Note } from "./News.jsx";
import { Section, Tabs, Who } from "./parts.jsx";

export default function CardDrawer({ s, leagueId }) {
  const c = s.cur, backdrop = useBackdrop(s.close);
  useBackClose(!!c, s.close, s.back);
  useEffect(() => {
    if (!c) return undefined;
    const esc = (e) => e.key === "Escape" && s.close();
    window.addEventListener("keydown", esc);
    document.documentElement.classList.add("sb-held");
    return () => { window.removeEventListener("keydown", esc); document.documentElement.classList.remove("sb-held"); };
  });
  if (!c) return null;
  const key = c.pid || c.team || (c.draft && `${c.draft.year}-${c.draft.pid}`) || c.game?.game.event || `${c.game?.game.date}-${c.game?.team}`;
  return (
    <div className="sb-veil" {...backdrop}>
      <Dialog className="sb-drawer" label={c.pid ? "Player" : c.game ? "Game" : c.draft ? "Draft class" : "Team"} data-testid="card-sheet">
        <nav className="sb-drawer-nav">
          <button type="button" className="sb-icon-btn" onClick={s.back} disabled={!s.back} aria-label="Back" data-testid="side-back"><Icon name="chevron-left" /></button>
          <button type="button" className="sb-icon-btn" onClick={s.forward} disabled={!s.forward} aria-label="Forward" data-testid="side-forward"><Icon name="chevron-right" /></button>
          <button type="button" className="sb-icon-btn" onClick={s.close} aria-label="Close" data-testid="sidebar-close"><Icon name="x" /></button>
        </nav>
        <div className="sb-drawer-body" key={key}>
          <ErrorBoundary at={String(key)}>
            {c.pid ? <Player key={c.pid} pid={c.pid} s={s} leagueId={leagueId} /> : c.game ? <Game sel={c.game} s={s} leagueId={leagueId} /> : c.draft ? <DraftClass s={s} leagueId={leagueId} /> : <Team abbr={c.team} s={s} leagueId={leagueId} />}
          </ErrorBoundary>
        </div>
      </Dialog>
    </div>
  );
}

const useCard = (url, beat) => {
  const [data, setData] = useState(() => peek(url)), [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    if (peek(url)) setData(peek(url));
    getKeep(url).then((d) => { if (live) { setData(d); setError(""); } }).catch((e) => live && setError(e.message || "This card didn't load."));
    return () => { live = false; };
  }, [url, beat]);
  return [data, error];
};

const one = (x) => (x == null ? "-" : Number(x).toFixed(1));
const percent = (x) => (x == null ? "-" : `${x}%`);

function Player({ pid, s, leagueId }) {
  const beat = s.data?.now, view = s.cur.view, tab = view?.tab || "summary";
  const [data, error] = useCard(`/players/${pid}` + qs({ league_id: leagueId, include_history: false }), beat);
  const [sea] = useCard(`/leagues/${leagueId}/season/player/${pid}`, beat);
  const [watched, toggle] = useWatch(leagueId);
  const nicks = useUiPref("nicknames");
  if (!data) return error ? <p className="sb-quiet">{error}</p> : <Skeleton kind="player" tab={tab} />;
  const rec = data.record, bio = rec.bio, id = rec.player_id, ready = sea?.player_id === id, role = data.team?.role, nick = nicks && s.data?.players?.[rec.sleeper_id]?.nick, on = watched.includes(id);
  const status = [STATUS[rec.sleeper_status], (rec.unsigned_per_sleeper || rec.sleeper_status === "FA") && "unsigned", !rec.has_stats && "no stats"].filter(Boolean);
  const facts = [["Position rank", ready && sea.pos_rank], ["Overall", ready && sea.overall_rank && `#${sea.overall_rank}`], ["Rostered", ready && sea.owned != null && `${Math.round(sea.owned)}%`], ["Started", ready && sea.started != null && `${Math.round(sea.started)}%`],
    ["Height", bio.height_in && `${Math.floor(bio.height_in / 12)}'${bio.height_in % 12}"`], ["Weight", bio.weight_lbs && `${bio.weight_lbs} lb`], ["Age", bio.age], ["Experience", bio.years_exp != null && (bio.years_exp ? `${bio.years_exp} yr` : "Rookie")]];
  return (
    <div data-testid="player-sidebar">
      <header className="sb-card-head">
        <Headshot sleeperId={rec.sleeper_id} name={rec.full_name} size="lg" />
        <div>
          <h2>{rec.full_name}{ready && <InjuryTag tag={sea.injury_tag} note={sea.injury_note} />}</h2>
          <p>{rec.team_abbr ? <TeamLink abbr={rec.team_abbr} /> : "FA"}{rec.fantasy?.number != null && ` #${rec.fantasy.number}`}, <PosList list={data.overrides?.eligibility} />{role && <span data-testid="team-role" data-tip={role.shared_with ? `Shares the #1 option with ${role.shared_with.name} (${role.shared_with.fpg} projected FP/G)` : undefined}>, {role.label}</span>}{status.length > 0 && `, ${status.join(", ")}`}</p>
          {nick && <p>“{nick}”</p>}
          {bio.draft_year && <p className="sb-dim"><DraftLink year={bio.draft_year} onOpen={() => s.openDraft(bio.draft_year, id)}>Drafted {bio.draft_year}, round {bio.draft_round}, pick {bio.draft_number}</DraftLink></p>}
          {data.origin && <p className="sb-dim"><PlayerOrigin origin={data.origin} /></p>}
        </div>
        <button type="button" className="sb-watch-btn" aria-pressed={on} onClick={() => toggle(id)} data-testid="watch-btn">{on ? "Watching" : "Watch"}</button>
      </header>
      <dl className="sb-facts" data-testid="profile-bio">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "-"}</dd></div>)}</dl>
      <Tabs prefix="profile-" label="Player" value={tab} onPick={(t) => s.setView({ tab: t })} items={TABS.map(([k, l]) => [k, l === "Game Log" ? "Game log" : l])} />
      {!ready ? <Skeleton kind="tab" tab={tab} />
        : tab === "summary" ? <Summary sea={sea} s={s} />
        : tab === "log" ? <div className="sb-old"><SeasonLog sea={sea} leagueId={leagueId} onOpenGame={s.openGame} view={view} onView={s.setView} /></div>
        : tab === "team" ? (data.team ? <TeamDepth t={data.team} ranks={sea.team_ranks} s={s} /> : <p className="sb-quiet">No NBA team.</p>)
        : tab === "career" ? <div className="sb-old"><SeasonCareer sea={sea} origin={data.origin} leagueId={leagueId} grid={data.team?.depth_grid} Grid={DepthGrid} onSelectPlayer={s.openPid} onOpenLog={(season) => s.setView({ tab: "log", season })} /></div>
        : <div className="sb-old"><SeasonHistory sea={sea} /></div>}
    </div>
  );
}

function DraftPicks({ rows, look, s }) {
  return (
    <table className="sb-table sb-picks sb-look">
      <thead><tr><th className="num">#</th><th>Player</th><th>Drafted by</th>{LOOK_STATS.map(([k, l]) => <th key={k} className="num" data-tip={statTip("career", k)}>{l}</th>)}</tr></thead>
      <tbody>{rows.map((p) => (
        <tr key={p.pick} className={p.player_id === look.pid ? "from-card" : ""}><td className="num rank">{p.pick}</td>
          <td><Who src={photoOf(p)} name={p.name} size="sm" sub={p.school_name && <span>{p.school_name}</span>} onClick={p.card ? () => s.openPid(p.player_id) : undefined} /></td>
          <td><DraftedBy p={p} /></td>
          {LOOK_STATS.map(([k]) => <td key={k} className={`num ${k === "pts" ? "strong" : ""}`}>{statText(p.career, k)}</td>)}</tr>
      ))}</tbody>
    </table>
  );
}

function DraftClass({ s, leagueId }) {
  const look = useDraftLook({ s, leagueId });
  return (
    <div data-testid="draft-panel">
      <header className="sb-card-head"><div><h2>{look.year} draft class</h2><ResearchLink onOpen={() => s.openResearchDraft(look.year)} /></div><DraftYears look={look} onYear={(year) => s.setView({ year })} /></header>
      {look.loading ? <Skeleton kind="draftLook" label="Loading the draft class" /> : look.error ? <p className="sb-quiet">{look.error}</p> : <>
        {look.best.length > 0 && <Section title={<span data-tip={BEST_TIP}>Best so far</span>} data-testid="draft-best"><BestPicks look={look} onOpenPid={s.openPid} /></Section>}
        <Section title={`First ${look.firstCount} picks`} data-testid="draft-first"><DraftPicks rows={look.first} look={look} s={s} /></Section>
      </>}
    </div>
  );
}

function Form({ sea, s }) {
  const games = (sea.season_log || []).filter((r) => r.fp != null).sort((a, b) => a.date.localeCompare(b.date));
  if (games.length < 2) return null;
  const top = Math.max(...games.map((r) => r.fp), 1), avg = sea.averages?.fp ?? games.reduce((t, r) => t + r.fp, 0) / games.length;
  const best = games.reduce((a, b) => (b.fp > a.fp ? b : a));
  const open = (r) => s.openGame({ game: { date: r.date, team: r.team || sea.team, opp: r.opp, state: r.status === "complete" ? "post" : "in" }, team: r.team || sea.team, sid: sea.sleeper_id });
  return (
    <figure className="sb-form">
      <figcaption><b>{avg.toFixed(2)}</b> FP a game<span>Best {fp(best.fp)}, {best.home ? "vs" : "at"} {best.opp} {fmt(`${best.date}T18:00:00Z`, { month: "short", day: "numeric" })}</span></figcaption>
      <div className="sb-form-plot">
        <i className="avg" style={{ bottom: `${(100 * avg) / top}%` }} />
        {games.map((r) => <button key={r.date} type="button" aria-label={`${r.date} ${r.home ? "vs" : "at"} ${r.opp}: ${fp(r.fp)} FP`} data-tip={`${fmt(`${r.date}T18:00:00Z`, { month: "short", day: "numeric" })} ${r.home ? "vs" : "@"} ${r.opp}\n${fp(r.fp)} FP`} onClick={() => open(r)}><i className={r.week === sea.week ? "now" : ""} style={{ height: `${Math.max(1, (100 * Math.max(0, r.fp)) / top)}%` }} /></button>)}
      </div>
      <div className="sb-form-axis"><span>{fmt(`${games[0].date}T18:00:00Z`, { month: "short", day: "numeric" })}</span><span>{games.length} games, this week in blue</span><span>{fmt(`${games.at(-1).date}T18:00:00Z`, { month: "short", day: "numeric" })}</span></div>
    </figure>
  );
}

export const BOX = [["FP", (g) => fp(g.fp), (a) => a.fp.toFixed(2)], ["MIN", (g) => g.min, (a) => one(a.min)], ["PTS", (g) => g.pts, (a) => one(a.pts)], ["REB", (g) => g.reb, (a) => one(a.reb)], ["AST", (g) => g.ast, (a) => one(a.ast)], ["STL", (g) => g.stl, (a) => one(a.stl)], ["BLK", (g) => g.blk, (a) => one(a.blk)],
  ["TO", (g) => g.to, (a) => one(a.to)], ["FG", (g) => `${g.fgm}-${g.fga}`, (a) => percent(a.fg_pct)], ["3PM", (g) => g.tpm, (a) => one(a.tpm)], ["3P%", (g) => (g.tpa ? percent(Math.round((100 * g.tpm) / g.tpa)) : "-"), (a) => percent(a.tp_pct)], ["FT", (g) => `${g.ftm}-${g.fta}`, (a) => percent(a.ft_pct)], ["PF", (g) => g.pf, (a) => one(a.pf)], ["+/-", (g) => (g.pm > 0 ? `+${g.pm}` : g.pm), () => ""]];

function Summary({ sea, s }) {
  const g = sea.last_game, a = sea.averages, next = sea.next_game, live = g?.state === "in", { countdown, when } = tipInfo(next?.tip);
  const open = (game, team) => (game?.event ? () => s.openGame({ game, team, sid: sea.sleeper_id }) : undefined);
  return (
    <div data-testid="season-summary">
      <dl className="sb-state">
        <div><dt>Owner</dt><dd data-testid="owner">{sea.owner ? <button type="button" className={sea.owner.is_user ? "is-mine" : ""} onClick={() => s.openMatchup(sea.owner.roster_id, sea.sleeper_id)}>{sea.owner.is_user ? "You" : sea.owner.name}</button> : "Free agent"}</dd></div>
        {sea.owner && <div><dt>Slot</dt><dd>{sea.owner.slot}</dd></div>}
        <div><dt>Status</dt><dd>{sea.retired ? "Retired" : sea.injury_tag ? sea.injury_note || sea.injury_tag : "Healthy"}</dd></div>
        {next && sea.team && <div><dt>Next game</dt><dd data-testid="next-game"><button type="button" disabled={!next.event} onClick={open(next, sea.team)}>{next.home ? "vs" : "at"} {next.opp}, {when || fmt(`${next.date}T18:00:00Z`, { weekday: "short", month: "short", day: "numeric" })}</button><small>{[next.tip && `in ${countdown}`.replace("in Tips soon", "tips soon"), next.proj != null && `${one(next.proj)} FP projected`].filter(Boolean).join(", ")}</small></dd></div>}
      </dl>
      <Form sea={sea} s={s} />
      {(g || a) && <div className="sb-scroll"><table className="sb-table sb-box" data-testid="averages">
        <thead><tr><th />{BOX.map(([k]) => <th key={k} className="num">{k}</th>)}</tr></thead>
        <tbody>
          {g && <tr data-testid="last-game"><th><button type="button" disabled={!g.event} onClick={open(g, g.team)}>{live ? "Now" : "Last game"}<small>{live ? <GameStatus state="in" detail={g.detail} /> : `${g.home ? "vs" : "at"} ${g.opp}, ${g.team_pts ?? "-"}-${g.opp_pts ?? "-"}`}</small></button></th>{BOX.map(([k, f]) => <td key={k} className="num"><Num>{f(g) ?? "-"}</Num></td>)}</tr>}
          {a && <tr><th>Season average</th>{BOX.map(([k, , f]) => <td key={k} className="num">{f(a)}</td>)}</tr>}
        </tbody>
      </table></div>}
      {sea.news.length > 0 && <Section title="Latest news">{sea.news.map((n, i) => <Note key={i} n={n} plain />)}</Section>}
    </div>
  );
}

function Ranks({ r }) {
  const step = (rank) => `var(--rank-${Math.min(6, Math.floor(((rank - 1) / r.teams) * 7))})`;
  const cell = (x) => <td className="num"><span className="sb-rank"><i><i style={{ width: `${(100 * (r.teams - x.rank + 1)) / r.teams}%`, background: step(x.rank) }} /></i>{ordinal(x.rank)}</span></td>;
  return (
    <table className="sb-table sb-ranks" data-testid="team-ranks">
      <thead><tr><th>League rank</th><th className="num">Offense</th><th className="num">Defense</th></tr></thead>
      <tbody>{[["pts", "Points"], ...RANK_STATS].map(([k, label]) => <tr key={k}><td>{label}</td>{cell(r.offense[k])}{cell(r.defense[k])}</tr>)}</tbody>
    </table>
  );
}

function TeamHead({ t, link }) {
  return (
    <header className="sb-card-head" data-testid="team-summary">
      <img className="pic lg" src={t.logo} alt="" />
      <div><h2>{link ? <TeamLink abbr={t.abbr}>{t.name}</TeamLink> : t.name}</h2><p data-testid="team-nba-record">{t.record}</p></div>
      <dl className="sb-places" data-testid="team-places">
        {t.conf_rank && <div><dd>{ordinal(t.overall_rank)}</dd><dt>Overall</dt></div>}{t.conf_rank && <div><dd>{ordinal(t.conf_rank)}</dd><dt>{t.conference}</dt></div>}
        <div data-tip={`${t.fp_projected ? "Its top 8 players' projected FP/G added up" : "Fantasy points its players score per game this season"} (${t.fpg.toFixed(1)}), ranked among ${t.teams} teams`}><dd>{ordinal(t.fp_rank)}</dd><dt>Fantasy points</dt></div>
      </dl>
    </header>
  );
}

function Hurt({ list, s }) {
  if (!list?.length) return null;
  return (
    <Section title="Injuries" data-testid="team-injuries"><ul className="sb-hurt">{[...list].sort((a, b) => (a.group === "out" ? 0 : 1) - (b.group === "out" ? 0 : 1)).map((h) => (
      <li key={h.sid}><Who sid={h.sid} name={h.name} pos={h.pos} tag={h.status} size="sm" onClick={h.player_id ? () => s.openPid(h.player_id) : undefined} /><span>{[h.body, h.note].filter(Boolean).join(" ")}</span></li>
    ))}</ul></Section>
  );
}

function TeamDepth({ t, ranks, s, head = true }) {
  return (
    <div data-testid="team-card">
      {head && <TeamHead t={t} link />}
      <Section title="Depth chart"><div className="sb-old"><DepthGrid grid={t.depth_grid} onSelectPlayer={s.openPid} /></div></Section>
      <Hurt list={t.injuries} s={s} />
      {ranks && <Section title="How they rank"><Ranks r={ranks} /></Section>}
    </div>
  );
}

const TEAM_STATS = [["min", "MIN"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["fg_pct", "FG%"], ["tpm", "3PM"], ["tpa", "3PA"], ["tp_pct", "3P%"], ["ft_pct", "FT%"], ["stl", "STL"], ["blk", "BLK"], ["to", "TO"], ["pf", "PF"]];

function Team({ abbr, s, leagueId }) {
  const [t, error] = useCard(`/leagues/${leagueId}/season/team` + qs({ abbr }), s.data?.now);
  const [news, setNews] = useState(null), tab = s.cur.view?.tab || "roster";
  useEffect(() => { if (tab === "news" && !news) api.get(`/leagues/${leagueId}/season/team/news` + qs({ abbr })).then((x) => setNews(x.news)).catch(() => setNews([])); }, [tab, news, leagueId, abbr]);
  if (!t) return error ? <p className="sb-quiet">{error}</p> : <Skeleton kind="team" label={`Loading ${abbr}`} />;
  const months = [];
  for (const g of t.schedule) { const m = fmt(`${g.date}T18:00:00Z`, { month: "long" }), last = months.at(-1); if (last?.m === m) last.games.push(g); else months.push({ m, games: [g] }); }
  return (
    <div data-testid="team-panel">
      <TeamHead t={t} />
      <Tabs prefix="team-tab-" label="Team" value={tab} onPick={(x) => s.setView({ tab: x })} items={TEAM_TABS} />
      {tab === "roster" && <TeamDepth t={t} ranks={t.ranks} s={s} head={false} />}
      {tab === "schedule" && <div data-testid="team-schedule">{months.map(({ m, games }) => (
        <Section key={m} title={m} note={`${games.filter((g) => g.result === "W").length}-${games.filter((g) => g.result === "L").length}`}><ol className="sb-sched">{games.map((g) => (
          <li key={g.date} className={g.date === todayIso() ? "now" : ""}><time>{dayName(g.date)} {Number(g.date.slice(8))}</time><span>{g.home ? "vs" : "at"}</span><TeamLink abbr={g.opp}><img className="pic sm" src={teamLogo(g.opp)} alt="" />{t.names[g.opp] || g.opp}</TeamLink>
            {g.result && <b className={g.result === "W" ? "sb-good" : "sb-bad"}>{g.result} {g.pts}-{g.opp_pts}</b>}
            {g.status === "in_game" && g.pts != null && <b data-testid="team-live-score"><GameStatus state="in" detail={g.detail} /> <Num>{g.pts}</Num>-<Num>{g.opp_pts}</Num></b>}</li>
        ))}</ol></Section>
      ))}</div>}
      {tab === "stats" && <div className="sb-scroll"><table className="sb-table" data-testid="team-stats">
        <thead><tr><th>Player</th>{TEAM_STATS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
        <tbody>{t.stats.map((r) => <tr key={r.sleeper_id}><td><Who sid={r.sleeper_id} name={r.name} pos={r.pos} size="sm" onClick={() => s.openPid(r.player_id)} /></td>{r.gp ? TEAM_STATS.map(([k]) => <td key={k} className="num">{one(r[k])}</td>) : <td className="sb-dim" colSpan={TEAM_STATS.length}>No games yet</td>}</tr>)}</tbody>
      </table></div>}
      {tab === "news" && (!news ? <Skeleton kind="notes" /> : news.length ? news.map((n, i) => <Note key={i} n={n} open={s.openPid} />) : <p className="sb-quiet">No recent notes on this team's players.</p>)}
    </div>
  );
}

const CAN_LOCK = {
  yes: "The app has this as lockable. Change it if Sleeper says otherwise.",
  no: "The app has this as not lockable. Change it if Sleeper says otherwise.",
  unsure: "The app isn't sure. Check in Sleeper.",
};

function Game({ sel, s, leagueId }) {
  const { event, date, team, opp, state } = sel.game, data = s.data;
  const [g, error] = useCard(`/leagues/${leagueId}/season/game` + qs(event ? { event } : { date, team, opp }), event || state !== "post" ? data.now : null);
  const [side, setSide] = useState(null);
  if (!g) return error ? <p className="sb-quiet">{error}</p> : <Skeleton kind="game" label="Loading the game" />;
  const owner = {};
  for (const t of data.teams) for (const sid of t.players) { const n = data.players[sid]?.name; if (n) owner[normName(n)] = { team: t.user || t.name, mine: t.is_user }; }
  const asked = s.plan?.players?.find((r) => r.sid === sel.sid && r.lock_check?.final && r.lock_check.date === date);
  const { countdown, when } = tipInfo(g.tip), pre = g.state !== "in" && g.state !== "post";
  const top = g.teams.flatMap((t) => t.players.map((r) => ({ ...r, abbr: t.abbr }))).sort((a, b) => b.fp - a.fp).slice(0, 6);
  const t = g.teams.find((x) => x.abbr === side) || g.teams.find((x) => x.abbr === team) || g.teams[0];
  const rows = [...t.players].sort((a, b) => b.starter - a.starter || b.min - a.min), out = t.dnp.filter((d) => d.reason);
  return (
    <div data-testid="game-panel">
      <div className="sb-final">
        {g.teams.map((x, i) => <div key={x.abbr} className={i ? "right" : ""}>{x.logo && <TeamLink abbr={x.abbr}><img className="pic" src={x.logo} alt="" /></TeamLink>}<span><TeamLink abbr={x.abbr}>{x.name}</TeamLink><small>{x.record}</small></span>{!pre && <strong><Num>{x.score ?? "-"}</Num></strong>}</div>)}
        <p>{pre ? <b>{countdown}</b> : <GameStatus state={g.state} detail={g.detail} />}<span>{when}</span></p>
      </div>
      {asked && <div className="sb-can-lock"><span><b>Can you still lock {asked.name}?</b><small>{CAN_LOCK[asked.lock_check.state]}</small></span><LockAnswer leagueId={leagueId} sid={asked.sid} name={asked.name} check={asked.lock_check} reload={s.reload} /></div>}
      {top.length > 0 && <Section title="Most fantasy points" data-testid="game-leaders"><ol className="sb-top">{top.map((r) => {
        const own = owner[normName(r.name)];
        return <li key={r.name}><Who src={r.head} name={r.name} team={r.abbr} sub={own && <span className={own.mine ? "is-mine" : ""}>{own.mine ? "Yours" : own.team}</span>} onClick={r.player_id ? () => s.openPid(r.player_id) : undefined} /><span>{r.lead.map(([k, v]) => `${v} ${k}`).join(", ")}</span><b><Num>{fp(r.fp)}</Num></b></li>;
      })}</ol></Section>}
      <Tabs prefix="game-side-" label="Team" value={t.abbr} onPick={setSide} items={g.teams.map((x) => [x.abbr, x.name])} />
      {!pre && (rows.length ? <div className="sb-scroll"><table className="sb-table sb-boxscore">
        <thead><tr><th>Player</th><th className="num">FP</th>{BOX_COLS.map(([h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => {
          const own = owner[normName(r.name)];
          return <tr key={r.name} className={`${own?.mine ? "mine" : ""} ${i && rows[i - 1].starter && !r.starter ? "bench-start" : ""}`}><td><Who src={r.head} name={r.name} size="sm" sub={own && <span className={own.mine ? "is-mine" : ""}>{own.mine ? "Yours" : own.team}</span>} onClick={r.player_id ? () => s.openPid(r.player_id) : undefined} /></td><td className="num strong"><Num>{fp(r.fp)}</Num></td>{BOX_COLS.map(([h, f]) => <td key={h} className="num"><Num>{f(r)}</Num></td>)}</tr>;
        })}</tbody>
      </table></div> : <p className="sb-quiet">No minutes yet.</p>)}
      {out.length > 0 && <p className="sb-foot">{g.state === "post" ? "Did not play" : "Not in yet"}: {out.map((d) => d.name).join(", ")}</p>}
      {t.depth_grid && <Section title="Depth chart"><div className="sb-old"><DepthGrid grid={t.depth_grid} onSelectPlayer={s.openPid} /></div></Section>}
      {t.ranks && <Section title="How they rank"><Ranks r={t.ranks} /></Section>}
    </div>
  );
}
