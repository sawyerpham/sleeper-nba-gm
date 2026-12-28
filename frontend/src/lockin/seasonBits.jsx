import PlayerSidebar from "../core/PlayerSidebar.jsx";
import PlayerSearch from "../core/PlayerSearch.jsx";
import Icon from "../core/Icon.jsx";
import { GamePanel, TeamPanel, bestLineup, shortQuarter, untilText } from "./SeasonPage.jsx";
import { PosTag } from "../core/Pos.jsx";
import { timeOf } from "./tz.js";
import { swapText } from "./swaps.js";
import { slateDate } from "./slate.js";


export function CurrentCard({ s, leagueId }) {
  const c = s.cur;
  if (!c) return null;
  const beat = `${s.tick}|${s.data?.now}`;   // moves with every week reload: an open card refreshes live, like the game card
  if (c.pid) return <PlayerSidebar leagueId={leagueId} playerId={c.pid} season view={c.view} onView={s.setView} onSelectPlayer={s.openPid} refreshKey={beat} onClose={s.close} onOpenGame={s.openGame} onOpenMatchup={s.openMatchup} />;
  if (c.game) return <GamePanel key={c.game.game.event || `${c.game.game.date}-${c.game.team}`} sel={c.game} data={s.data} leagueId={leagueId} onOpenPid={s.openPid} onClose={s.close} />;
  return <TeamPanel key={c.team} abbr={c.team} leagueId={leagueId} refreshKey={beat} onOpenPid={s.openPid} onClose={s.close} />;
}

export function CardNav({ s }) {
  return (
    <span className="card-nav">
      <button className="small" onClick={s.back} disabled={!s.back} aria-label="Back" data-testid="side-back"><Icon name="chevron-left" /></button>
      <button className="small" onClick={s.forward} disabled={!s.forward} aria-label="Forward" data-testid="side-forward"><Icon name="chevron-right" /></button>
    </span>
  );
}

export function WeekNav({ s }) {
  const { data, week, setWeek } = s;
  return (
    <span className="week-nav">
      <button className="small" disabled={data.week <= 1} onClick={() => setWeek(data.week - 1)} aria-label="Previous week"><Icon name="chevron-left" /></button>
      <strong className={`week-nav-name ${week ? "clickable" : ""}`} onClick={week ? () => setWeek(null) : undefined} title={week ? "Back to this week" : undefined}>WEEK {data.week}</strong>
      <button className="small" disabled={data.week >= Math.max(...data.weeks)} onClick={() => setWeek(data.week + 1)} aria-label="Next week"><Icon name="chevron-right" /></button>
    </span>
  );
}

export function SeasonTools({ s, leagueId }) {
  return (
    <span className="season-tools-x">
      <span className="season-search"><PlayerSearch leagueId={leagueId} onSelect={(p) => s.openPid(p.player_id)} onSelectTeam={s.openTeam} managers={s.data?.teams} onSelectManager={s.openMatchup} recent testId="season-search" /></span>
      <button className="small primary icon-btn" onClick={s.sync} disabled={s.syncing} data-testid="sync" aria-label="Sync with Sleeper"><Icon name="refresh" className={s.syncing ? "spin" : ""} /></button>
    </span>
  );
}

export const nowOf = (data) => (data.now ? Date.parse(data.now) : Date.now());

/** The next time to open Sleeper (ms; null: none): the timeline's next lineup change or the next timed call, whichever comes first. */
export function nextCheckIn(data, plan) {
  const nowMs = nowOf(data);
  const times = [...(plan.timeline?.segments || []).slice(0, -1).map((x) => x.to), ...callsOf(data, plan).map((c) => c.when)].map((t) => Date.parse(t)).filter((ms) => ms > nowMs);
  return times.length ? Math.min(...times) : null;
}

export function gamesOn(data, date, rid) {
  const mine = new Set(data.teams.find((t) => (rid != null ? t.roster_id === rid : t.is_user))?.players || []);
  const out = new Map();
  for (const [sid, p] of Object.entries(data.players)) for (const g of p.games || []) {
    if (g.date !== date || !g.event || !p.team) continue;
    const e = out.get(g.event) || {
      event: g.event, state: g.state, detail: g.detail, tip: g.tip, mine: 0, sel: { game: g, team: p.team, sid, name: p.name },
      favorite: !g.spread ? null : g.spread < 0 ? p.team : g.opp, spread: g.spread ? -Math.abs(g.spread) : null,
      ...(g.home ? { home: p.team, away: g.opp, homeScore: g.score, awayScore: g.opp_score, homeRecord: g.record, awayRecord: g.opp_record } : { away: p.team, home: g.opp, awayScore: g.score, homeScore: g.opp_score, awayRecord: g.record, homeRecord: g.opp_record }),
    };
    if (mine.has(sid)) { e.mine += 1; (e.mineSids ||= []).push(sid); }
    out.set(g.event, e);
  }
  const rank = { in: 0, pre: 1, post: 2 };
  return [...out.values()].sort((a, b) => (rank[a.state] ?? 1) - (rank[b.state] ?? 1) || Date.parse(a.tip) - Date.parse(b.tip));
}

export function slate(data, rid) {
  const date = slateDate(data.dates, data.today, (d) => gamesOn(data, d, rid));
  return date ? { date, list: gamesOn(data, date, rid) } : { date: data.today, list: [] };
}

export function callsOf(data, plan) {
  const nowMs = nowOf(data);
  const games = Object.fromEntries(Object.entries(data.players).map(([sid, p]) => [sid, p.games]));
  const name = (sid) => data.players[sid]?.name || sid;
  // A SWAP call the lineup already makes is one line, due now, with its win chances: the plain "Swap A for B" is dropped.
  const { pairs, rows } = bestLineup(plan, nowMs, data.roster_positions, false, games);
  const made = (w) => w.kind === "swap" && w.decision === "SWAP" && pairs.some((p) => p.in === w.backup_sid || p.out === w.backup_sid);
  const same = (p, w) => made(w) && [w.sid, w.backup_sid].every((x) => x === p.in || x === p.out);
  const swaps = pairs.filter((p) => !(plan.today?.watch || []).some((w) => same(p, w))).map((p) => ({
    key: `now-${p.n}`, kind: "swap", when: "now", title: swapText(p, name), sub: swapOdds(p, pairs, rows, plan.today?.odds, name), sid: p.in, sid2: p.out, tone: "even",
  }));
  // Beside a check on a game being played: its quarter and clock. A swap or keep that rests on a finished game is for now.
  const clock = (w) => w.kind === "swap" && w.decision === "PENDING" && games[w.sid]?.find((g) => g.state === "in");
  const due = (w) => (made(w) || (w.decision === "KEEP" && w.final) ? "now" : w.alarm);
  // A title that names the time already ("Check X @ 5:45 PM") has how long until then beside it, not the time again.
  const until = (w) => {
    if (!w.words?.title.some((x) => x.time)) return undefined;
    const mins = Math.ceil((Date.parse(w.alarm) - nowMs) / 60000);
    return mins > 0 ? `in ${untilText(mins)}` : "Now";
  };
  const watch = [...(plan.today?.watch || [])].sort((x, y) => (x.alarm === "now" ? "" : x.alarm || "~").localeCompare(y.alarm === "now" ? "" : y.alarm || "~"))
    .map((w) => ({
      key: `${w.kind}-${w.sid}-${w.backup_sid || ""}`, kind: w.kind, when: due(w), clock: clock(w) ? shortQuarter(clock(w).detail) : undefined, until: until(w), sid: w.sid, sid2: w.backup_sid,
      tone: ["gtd", "out"].includes(w.kind) || w.decision === "SWAP" ? "bad" : "even", ...(w.words && { title: segs(w.words.title), line: w.words.line && segs(w.words.line), sub: w.words.sub.map(segs) }),
    }));
  const r = plan.roster;
  const roster = [
    ...(r?.illegal.length ? [{ key: "illegal", kind: "alert", when: "now", title: `Roster illegal: ${r.illegal.join(", ")} healthy on IR`, sub: ["Sleeper blocks adds, claims and trades until he's off IR; you can still change your lineup"], tone: "bad" }] : []),
    ...(r?.ir_candidates || []).map((c) => ({ key: `ir-${c[0].name}`, kind: "alert", when: "now", title: segs(c), tone: "even" })),
  ];
  return [...swaps, ...watch, ...roster];
}

/** The grey line under a lineup swap: the chance the player coming in beats the finished score given up, alone and with the
 *  benched starter's later games. A starter who only changes slots gives up nothing: the steps are followed to who sits. */
function swapOdds(step, pairs, rows, odds, name) {
  const sides = (p) => (p.from === "BN" ? [p.in, p.out] : p.to === "BN" ? [p.out, p.in] : []);
  const sits = new Set(rows.filter((r) => r.slot === "BN").map((r) => r.sid));
  let [comes, out] = sides(step);
  if (!comes || sits.has(comes)) return undefined;
  for (const p of pairs) if (p.n > step.n && !sits.has(out) && sides(p)[0] === out) out = sides(p)[1];
  const o = sits.has(out) && odds?.[comes]?.[out];
  if (!o) return undefined;
  const pc = (x) => `${Math.round(x * 100)}%`;
  return [`${name(comes)}: ${pc(o.beat)} chance to beat ${name(out)}'s ${o.score} FP${o.beat_later != null ? `, ${pc(o.beat_later)} with his games still to come` : ""}`];
}

/** A call's words from the backend (lockin/calls.py, the same Telegram sends): names white, slots and injury words coloured. */
function segs(xs) {
  return xs.map((x, i) => typeof x === "string" ? x
    : x.name != null ? <span key={i} className="ap-pl">{x.name}</span>
    : x.pos ? <PosTag key={i} text={x.pos} />
    : x.status ? <span key={i} className={`ap-st-word ${x.out ? "out" : ""}`}>{x.status}</span>
    : x.time ? timeOf(x.time) : null);
}
