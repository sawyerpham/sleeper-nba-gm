import { useEffect, useMemo, useRef, useState } from "react";
import { qs } from "../api.js";
import GameStatus from "../core/GameStatus.jsx";
import Icon from "../core/Icon.jsx";
import { injuryTip, isOut } from "../core/InjuryTag.jsx";
import { Num } from "../core/motion.jsx";
import Headshot from "../core/Headshot.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosTag } from "../core/Pos.jsx";
import TeamLink, { teamLogo } from "../core/TeamLink.jsx";
import useGet from "../core/useGet.js";
import { useUiPref } from "../core/uiPrefs.js";
import { bestLineup, bySlot, dayDate, dayName, decided, flashEl, fp, EstMark, gameFacts, hasMax, lockEdge, lockFp, lockableOf, pct, untilText, useMedia, useMobile } from "../lockin/SeasonPage.jsx";
import { callsOf, nextCheckIns, nowOf, slate } from "../lockin/seasonBits.jsx";
import { watchUrl } from "../lockin/streams.jsx";
import { canStart, isLocked } from "../lockin/swaps.js";
import { fmt, timeOf } from "../lockin/tz.js";
import { liveWords } from "../scorebook/App.jsx";
import LockAnswer from "./LockAnswer.jsx";
import { More, Section, ShotClock, initialed, recordOf, signed } from "./parts.jsx";

const LOCKS = 6;
export const LEGEND = <span className="sb-legend"><span><i className="ring" />Locked</span><span><i className="due" />Plays next</span><span><i className="gone" />Can't be locked</span><span><i className="ask">?</i>Check Sleeper</span><span>Grey: estimated FP</span><span><b className="sb-good">▲</b> <b className="sb-bad">▼</b> Live vs projection</span></span>;

export default function Today({ leagueId, s, shown, rid, onPick }) {
  const { data, plan } = s;
  return (
    <>
      <Ticker leagueId={leagueId} data={data} mine={plan.roster_id} rid={rid} onPick={onPick} />
      <Board data={data} plan={shown} mine={plan.roster_id} />
      <div className="sb-decide">
        <LockOrWait data={data} plan={shown} open={s.open} leagueId={leagueId} reload={s.reload} />
        <UpNext data={data} plan={shown} />
        <Slate data={data} s={s} />
      </div>
      <Book data={data} plan={shown} mine={plan.roster_id} focus={s.matchup} s={s} />
    </>
  );
}

function Ticker({ leagueId, data, mine, rid, onPick }) {
  const odds = useGet(`/leagues/${leagueId}/season/odds` + qs({ week: data.week }), { refresh: data, fallback: {} });
  const over = data.dates?.length > 0 && data.today > data.dates.at(-1);
  return (
    <nav className="sb-ticker" aria-label="Matchups this week" data-testid="matchup-strip">
      {data.matchups.map((pair) => (
        <div key={pair.map((m) => m.roster_id).join()} className={pair.some((m) => m.roster_id === rid) ? "on" : ""}>
          {pair.map((m) => {
            const t = data.teams.find((x) => x.roster_id === m.roster_id), w = odds?.[m.roster_id], other = pair.find((x) => x !== m);
            const lost = over && other && (m.points || 0) < (other.points || 0);
            return t && (
              <button key={m.roster_id} type="button" aria-pressed={m.roster_id === rid} className={lost ? "lost" : ""} onClick={() => onPick(m.roster_id)}
                data-tip={w ? `${pct(w.win_chance)} to win, ${fp(w.expected)} FP expected` : undefined}>
                <Headshot src={t.avatar} name={t.name} size="sm" />
                <span className={m.roster_id === mine ? "is-mine" : ""}>{t.name}</span>
                {!over && w?.win_chance != null && <small><Num>{`${Math.round(w.win_chance * 100)}%`}</Num></small>}
                <b><Num>{fp(w?.points ?? m.points ?? 0)}</Num></b>
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function Side({ t, team, mine, right }) {
  if (!t || !team) return <div className="sb-side right"><div className="sb-side-team"><h2>No opponent</h2></div></div>;
  const locked = (t.players || []).filter(isLocked).length;
  return (
    <div className={`sb-side ${right ? "right" : ""}`}>
      <div className="sb-side-team">
        <Headshot src={team.avatar} name={team.name} />
        <div><h2>{mine && <i className="sb-poss" aria-label="Your team" role="img" />}{team.name}</h2>
          <p>{team.user !== team.name && <span>{team.user}</span>}<span>{[recordOf(team), team.rank != null && `${ordinal(team.rank)} place`].filter(Boolean).join(", ")}</span></p></div>
      </div>
      <div className="sb-score"><Num key={t.roster_id}>{fp(t.points)}</Num></div>
      <dl>
        {hasMax(t) && <div><dt>Expected</dt><dd><Num key={t.roster_id}>{t.expected}</Num></dd></div>}
        <div><dt>Locked</dt><dd><Num>{locked}</Num></dd></div>
        <div><dt>Games left</dt><dd><Num>{t.games_left}</Num></dd></div>
      </dl>
    </div>
  );
}

const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] || "th"}`;

function Board({ data, plan, mine }) {
  const teamOf = (rid) => data.teams.find((t) => t.roster_id === rid), o = plan.opponent;
  return (
    <section className="sb-board" aria-label="Scoreboard" data-testid="status-tiles">
      <Side t={plan} team={teamOf(plan.roster_id)} mine={plan.roster_id === mine} />
      <ShotClock value={plan.win_chance ?? 0} mine={plan.roster_id === mine}>
        <strong><Num key={plan.roster_id}>{pct(plan.win_chance)}</Num></strong><span>to win</span>
      </ShotClock>
      <Side t={o} team={o && teamOf(o.roster_id)} mine={o?.roster_id === mine} right />
    </section>
  );
}

function LockOrWait({ data, plan, open, leagueId, reload }) {
  const [all, setAll] = useState(false);
  const byPoints = decided(plan), rows = lockableOf(plan), shown = all ? rows : rows.slice(0, LOCKS);
  const asks = plan.players.filter((r) => r.lock_check?.final && r.lock_check.state === "unsure");
  const ends = rows.flatMap((r) => (byPoints ? [r.x, r.slot_w ?? r.w] : [r.win_lock, r.win_wait])).filter((x) => x != null);
  const low = Math.min(...ends), high = Math.max(...ends), pad = Math.max((high - low) * 0.12, byPoints ? 0.5 : 0.01);
  const at = (x) => `${(100 * (x - low + pad)) / (high - low + 2 * pad)}%`;
  return (
    <Section title="Lock or wait" className="sb-locks" data-testid="lockable"
      note={byPoints ? "The week is decided, so this compares points" : "Your win chance if you lock the score, against waiting"}>
      {!rows.length ? <p className="sb-quiet">No lock is worth making right now.</p> : (
        <div className="sb-lock-list">
          <div className="sb-lock-head" aria-hidden="true"><span>Finished game</span><span className="sb-key"><i className="lock" />Lock<i className="wait" />Wait</span><span>Lock gains</span></div>
          {shown.map((r) => {
            const lock = byPoints ? r.x : r.win_lock, wait = byPoints ? r.slot_w ?? r.w : r.win_wait;
            const gain = byPoints ? lockFp(r) : lockEdge(r) * 100, even = Math.abs(gain) < (byPoints ? 0.5 : 1.5);
            const say = (x) => (byPoints ? fp(x) : pct(x));
            return (
              <button key={r.sid} type="button" className="sb-lock" onClick={() => open(r.sid)}>
                <span className="sb-lock-who"><Headshot sleeperId={r.sid} name={r.name} /><span><b>{r.name}</b><small>{fp(r.x)} FP{r.lock_at?.[0] && <> at <PosTag text={r.lock_at[0].slot} /></>}</small></span></span>
                {lock != null && wait != null ? (
                  <span className="sb-track">
                    <i className="line" />
                    <i className="gap" style={{ left: at(Math.min(lock, wait)), right: `calc(100% - ${at(Math.max(lock, wait))})` }} />
                    <i className="wait" style={{ left: at(wait) }} /><i className="lock" style={{ left: at(lock) }} />
                    <small style={{ left: at(lock) }} className={lock < wait ? "before" : "after"}><Num>{say(lock)}</Num><span className="sr-only"> if you lock, </span></small>
                    <small style={{ left: at(wait) }} className={lock < wait ? "after" : "before"}><Num>{say(wait)}</Num><span className="sr-only"> if you wait, </span></small>
                  </span>
                ) : <span />}
                <span className={`sb-gain ${even ? "" : gain > 0 ? "sb-good" : "sb-bad"}`}><Num>{byPoints ? `${signed(gain)} FP` : `${signed(gain)}%`}</Num></span>
              </button>
            );
          })}
          <More all={rows.length} shown={LOCKS} open={all} onToggle={() => setAll(!all)} noun="games" />
        </div>
      )}
      {asks.length > 0 && (
        <div className="sb-asks" data-testid="lock-asks">
          <h3>Can you still lock these?</h3>
          <p>The app only recently started recording lineups, so it missed who was starting in these games. Check in Sleeper and answer once for each. You shouldn't have to do this again once a new week starts. Until you answer, the app won't suggest locking or benching them.</p>
          <ul>{asks.map((r) => (
            <li key={r.sid}>
              <button type="button" className="sb-lock-who" onClick={() => open(r.sid)}><Headshot sleeperId={r.sid} name={r.name} /><span><b>{r.name}</b><small>{fp(r.lock_check.fp)} FP, {dayName(r.lock_check.date)}</small></span></button>
              <LockAnswer leagueId={leagueId} sid={r.sid} name={r.name} check={r.lock_check} reload={reload} />
            </li>
          ))}</ul>
        </div>
      )}
    </Section>
  );
}

function UpNext({ data, plan }) {
  const nowMs = nowOf(data), calls = callsOf(data, plan);
  const later = (c) => { const ms = c.game || !c.when || c.when === "now" ? NaN : Date.parse(c.when); return ms > nowMs ? ms : null; };
  const now = calls.filter((c) => later(c) == null);
  const times = [...new Set([...nextCheckIns(data, plan), ...calls.map(later).filter(Boolean)])].sort((a, b) => a - b);
  const line = (c) => (
    <li key={c.key} data-testid="watch-line">
      <span className="sb-call">{liveWords(c.title)}</span>
      {c.line && <span className="sb-call">{liveWords(c.line)}</span>}
      {c.sub?.map((x, i) => <small key={i}>{liveWords(x)}</small>)}
      {c.game && <GameStatus state={c.game.state} detail={c.game.detail} />}
    </li>
  );
  return (
    <Section title="Up next" className="sb-next" data-testid="calls">
      <ol data-testid="check-ins">
        <li className={`sb-stop ${now.length ? "due" : ""}`}><header><b>Now</b></header>{now.length ? <ul>{now.map(line)}</ul> : <p>Nothing to do</p>}</li>
        {times.map((ms) => {
          const at = calls.filter((c) => later(c) === ms);
          return (
            <li key={ms} className="sb-stop">
              <header><b>{fmt(ms, { weekday: "short", hour: "numeric", minute: "2-digit" })}</b><span>in {untilText(Math.ceil((ms - nowMs) / 60000))}</span></header>
              {at.length ? <ul>{at.map(line)}</ul> : <p>Check your lineup</p>}
            </li>
          );
        })}
      </ol>
      {!times.length && <p className="sb-quiet">No check-ins left this week.</p>}
    </Section>
  );
}

function Slate({ data, s }) {
  const { date, list } = slate(data), mobile = useMobile();
  const [open, setOpen] = useState(false);
  const groups = [];
  for (const g of list) {
    const key = g.state === "in" ? "Live" : g.state === "post" ? "Final" : timeOf(g.tip), last = groups.at(-1);
    if (last?.key === key) last.games.push(g); else groups.push({ key, games: [g] });
  }
  const side = (abbr, score, other, record, g) => (
    <span className={g.state === "post" && +score < +other ? "lost" : ""}>
      <TeamLink abbr={abbr}><img className="pic sm" src={teamLogo(abbr)} alt="" /></TeamLink>{abbr}
      {g.state === "pre" ? <small>{record}</small> : <b><Num>{score ?? "-"}</Num></b>}
    </span>
  );
  const title = date ? `NBA games, ${dayDate(date)}` : "NBA games";
  return (
    <Section title={title} className="sb-slate" data-testid="slate"
      tools={mobile && list.length > 0 && <button type="button" className="sb-text-btn" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="slate-fold">{open ? "Hide" : `Show ${list.length}`}</button>}>
      {(!mobile || open) && groups.map((group) => (
        <div key={group.key} className="sb-tip">
          <h3>{group.key}</h3>
          {group.games.map((g) => (
            <div key={g.event} role="group" aria-label={`Open ${g.away} at ${g.home}`} data-press className={`sb-game ${g.state}`} onClick={() => s.openGame(g.sel)}>
              {side(g.away, g.awayScore, g.homeScore, g.awayRecord, g)}{side(g.home, g.homeScore, g.awayScore, g.homeRecord, g)}
              {g.state === "in" && <GameStatus state="in" detail={g.detail} />}
              {g.state !== "post" && <a href={watchUrl(g.away, g.home)} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${g.away} at ${g.home} (opens another site)`} data-tip="Watch" onClick={(e) => e.stopPropagation()}><Icon name="external" /></a>}
            </div>
          ))}
        </div>
      ))}
      {!list.length && <p className="sb-quiet">No games left this week.</p>}
    </Section>
  );
}

const hour = (tip) => timeOf(tip).replace(":00", "").replace(/\sPM/, "p").replace(/\sAM/, "a");

function Cell({ g, i, r, p, data, starter, stuck, openGame }) {
  const locked = isLocked(r);
  const f = gameFacts(g, i, { games: p.games, today: data.today, day: data.day, team: p.team, lockDate: locked ? r.lock_date : null, lockable: r.x != null, check: r.lock_check, benched: !starter, stuck, hurt: isOut(p.injury_tag), full: true });
  const circled = locked && r.lock_date === g.date;
  const cls = [circled && "locked", f.live && "live", f.dead && !circled && "dead", f.unsure && "unsure", f.out && "out", f.sits && "sits", f.upcoming && !f.out && !f.sits && g.date === data.day && "next", f.played ? "played" : "ahead"].filter(Boolean).join(" ");
  const body = (
    <>
      <b><Num>{fp(f.played ? g.fp : f.exp) || "-"}</Num></b>
      {f.played && f.exp != null && <small className={`sb-est ${f.pace === "up" ? "sb-good" : f.pace === "down" ? "sb-bad" : ""}`}><EstMark pace={f.pace} /><Num>{fp(f.exp)}</Num></small>}
      <small>{g.home ? "" : "@"}{g.opp}</small>
      {f.live && <small><GameStatus state="in" detail={g.detail} /></small>}
      {f.upcoming && <small>{hour(g.tip)}</small>}
      {circled && <span className="sr-only" data-testid="lock-badge">Locked</span>}
      {f.unsure && <span className="sr-only">Check Sleeper: this may not be lockable</span>}
    </>
  );
  return g.event && openGame ? <button type="button" className={`sb-cell ${cls}`} data-tip={f.tip} onClick={() => openGame({ game: g, team: p.team, sid: r.sid, name: r.name })}>{body}</button>
    : <span className={`sb-cell ${cls}`} data-tip={f.tip}>{body}</span>;
}

function Line({ r, data, days, rows, s }) {
  const nicks = useUiPref("nicknames");
  if (!r) return <><div className="sb-line-who empty">Empty</div>{days.map((d) => <div key={d} className={`sb-day ${d === data.day ? "now" : ""}`} />)}</>;
  const p = data.players[r.sid] || { games: [] }, starter = r.slot !== "BN" && r.slot !== "IR";
  const stuck = canStart(r, rows, data.roster_positions) ? "" : "every slot he fits is locked";
  return (
    <>
      <button type="button" className={`sb-line-who ${starter ? "" : "sits"}`} onClick={() => s.open(r.sid)} data-testid={`mu-${r.sid}`}>
        <span data-tip={injuryTip(p.injury_tag, p.injury_note)}><Headshot sleeperId={r.sid} name={r.name} /></span>
        <span><b data-tip={p.nick && nicks ? `${r.name}, “${p.nick}”` : r.name}>{initialed(r.name)}</b>
          <small>{p.injury_tag && <><InjuryTag tag={p.injury_tag} note={p.injury_note} /> </>}{p.team || (p.retired ? "Retired" : "FA")} {(r.pos || []).join(" ")}</small></span>
      </button>
      {days.map((d) => {
        const i = p.games.findIndex((g) => g.date === d);
        return <div key={d} className={`sb-day ${d === data.day ? "now" : ""}`}>{i >= 0 && <Cell g={p.games[i]} i={i} r={r} p={p} data={data} starter={starter} stuck={stuck} openGame={s.openGame} />}</div>;
      })}
    </>
  );
}

function Book({ data, plan, mine, focus, s }) {
  const single = useMedia("(max-width: 1399px)");
  const [page, setPage] = useState("left");
  const box = useRef(null), flashed = useRef(null);
  const teamOf = (rid) => data.teams.find((t) => t.roster_id === rid), o = plan.opponent;
  const gamesOf = useMemo(() => Object.fromEntries(Object.entries(data.players).map(([sid, p]) => [sid, p.games])), [data.players]);
  const ours = bestLineup(plan, nowOf(data), data.roster_positions, gamesOf).rows, theirs = o?.players || [];
  const L = bySlot(ours, data.roster_positions, data.reserve_slots), R = o ? bySlot(theirs, data.roster_positions, data.reserve_slots) : { lines: [], bench: [], ir: [] };
  const played = new Set([...ours, ...theirs].flatMap((r) => (data.players[r.sid]?.games || []).map((g) => g.date)));
  const days = data.dates.length > 7 ? data.dates.filter((d) => played.has(d)) : data.dates;
  useEffect(() => setPage("left"), [plan.roster_id]);
  useEffect(() => {
    if (!focus || flashed.current === focus || plan.roster_id !== focus.rid || !box.current) return;
    flashed.current = focus;
    const one = focus.sid && box.current.querySelector(`[data-testid="mu-${focus.sid}"]`);
    (one || box.current).scrollIntoView({ behavior: "smooth", block: one ? "center" : "start" });
    if (one) flashEl(one);
  });
  const parts = [["", L.lines, R.lines], ["Bench", L.bench, R.bench], ["Injured reserve", L.ir, R.ir]];
  const pages = [["left", plan.roster_id, ours], ...(o ? [["right", o.roster_id, theirs]] : [])].filter(([id]) => !single || id === page);
  const columns = { "--days": days.length };
  const name = (rid) => <>{rid === mine && <i className="sb-poss" aria-hidden="true" />}{teamOf(rid)?.name}</>;
  return (
    <Section title="Lineup" className="sb-book-sec" data-testid="my-week"
      note={LEGEND}
      tools={single && o && <span className="sb-seg">{[["left", plan.roster_id], ["right", o.roster_id]].map(([id, rid]) => <button key={id} type="button" aria-pressed={page === id} onClick={() => setPage(id)}>{teamOf(rid)?.name}</button>)}</span>}>
      <div className={`sb-book ${pages.length > 1 ? "two" : ""}`} ref={box} style={columns}>
        {pages.map(([id, rid, rows]) => (
          <div key={id} className={`sb-leaf ${id}`}>
            <div className="sb-line sb-days"><span className="sb-slot" /><h3>{name(rid)}</h3>{days.map((d) => <span key={d} className={d === data.day ? "now" : ""}><b>{dayName(d)}</b><small>{Number(d.slice(8))}</small></span>)}</div>
            {parts.map(([label, left, right]) => {
              const list = id === "left" ? left : right, count = pages.length > 1 ? Math.max(left.length, right.length) : list.length;
              return count > 0 && (
                <div key={label} className="sb-part">
                  {label && <h4>{label}</h4>}
                  {Array.from({ length: count }, (_, i) => (
                    <div key={i} className="sb-line"><span className="sb-slot">{list[i]?.slot || (label ? "" : left[i]?.slot)}</span><Line r={list[i]?.r} data={data} days={days} rows={rows} s={s} /></div>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </Section>
  );
}

