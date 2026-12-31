import { useEffect, useState } from "react";
import { getKeep, peek, qs } from "../api.js";
import GameStatus from "../core/GameStatus.jsx";
import { hang } from "../core/hang.js";
import { Num } from "../core/motion.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { usePremium } from "../core/skel.jsx";
import useGet from "../core/useGet.js";
import { dayName, fp, pct, reportWeek } from "../lockin/SeasonPage.jsx";
import { Manager, Section, Who, recordOf, signed, useOrder } from "./parts.jsx";

export default function League({ leagueId, s }) {
  const { data, openPid, openGame, openMatchup } = s;
  return (
    <>
      <Brief leagueId={leagueId} />
      <div className="sb-league-top">
        <Standings data={data} onPick={openMatchup} />
        <Matchups data={data} leagueId={leagueId} onPick={openMatchup} />
      </div>
      <BestGames leagueId={leagueId} week={data.week} openPid={openPid} openGame={openGame} />
      <Report data={data} leagueId={leagueId} onPick={openMatchup} />
    </>
  );
}

function Brief({ leagueId }) {
  const b = useGet(`/leagues/${leagueId}/season/brief`, { fallback: {} }), premium = usePremium();
  if (!b) return premium && <Skeleton kind="brief" label="Loading the daily report" />;
  if (!b.team && !b.nba) return null;
  return (
    <Section title="Daily report" className="sb-brief" data-testid="ai-brief">
      {b.team && <article><h3>Your team</h3><p className={hang(b.team)}>{b.team}</p></article>}
      {b.nba && <article><h3>Around the NBA</h3><p className={hang(b.nba)}>{b.nba}</p></article>}
    </Section>
  );
}

const streak = (t) => { const run = t.results?.match(/(.)\1*$/)?.[0]; return run ? `${run[0]}${run.length}` : ""; };

function Standings({ data, onPick }) {
  const { th, order, sort } = useOrder(null);
  const standing = [...data.teams].sort((a, b) => b.wins - a.wins || b.fpts - a.fpts), place = new Map(standing.map((t, i) => [t.roster_id, i + 1]));
  const diff = (t) => (t.fpts_against != null ? t.fpts - t.fpts_against : null), left = (t) => (data.waiver ? (data.faab_budget ?? 100) - (t.faab_used || 0) : null);
  const reach = Math.max(1, ...standing.map((t) => Math.abs(diff(t) ?? 0))), cut = data.playoff_teams || 0;
  const rows = order(standing, (t, k) => ({ rank: -place.get(t.roster_id), pf: t.fpts, pa: t.fpts_against, diff: diff(t), faab: left(t) })[k]);
  return (
    <Section title="Standings" data-testid="standings">
      <table className="sb-table sb-standings">
        <thead><tr>{th("rank", "#", { testid: "sort-rank" })}<th>Team</th><th>Record</th><th className="hide-s">Streak</th>{th("pf", "PF", { tip: "Points for", testid: "sort-pf" })}{th("pa", "PA", { tip: "Points against", testid: "sort-pa" })}{th("diff", "Diff", { tip: "Points for minus points against", testid: "sort-diff" })}{th("faab", "FAAB", { tip: "FAAB left this season", testid: "sort-faab" })}</tr></thead>
        <tbody>{rows.map((t) => {
          const d = diff(t), n = place.get(t.roster_id);
          return (
            <tr key={t.roster_id} className={`${t.is_user ? "mine" : ""} ${!sort && cut && n === cut ? "cut" : ""}`}>
              <td className="num rank">{n}</td>
              <td><Manager t={t} mine={t.is_user} size="" record={false} onClick={() => onPick(t.roster_id)} /></td>
              <td>{recordOf(t)}</td><td className="hide-s">{streak(t)}</td>
              <td className="num strong"><Num>{fp(t.fpts)}</Num></td>
              <td className="num">{d != null && <Num>{fp(t.fpts_against)}</Num>}</td>
              <td className="num"><span className="sb-diff"><i><i className={d >= 0 ? "up" : "down"} style={{ width: `${(50 * Math.abs(d ?? 0)) / reach}%` }} /></i>{d != null && <Num>{signed(d)}</Num>}</span></td>
              <td className="num">{left(t) == null ? "?" : `$${left(t)}`}</td>
            </tr>
          );
        })}</tbody>
      </table>
      {cut > 0 && !sort && <p className="sb-foot">Top {cut} make the playoffs</p>}
    </Section>
  );
}

function Matchups({ data, leagueId, onPick }) {
  const team = Object.fromEntries(data.teams.map((t) => [t.roster_id, t]));
  const over = data.dates?.length > 0 && data.today > data.dates.at(-1);
  const [plans, setPlans] = useState({});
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
    <Section title="Matchups" note={over ? "Final" : "Score, and expected final"} className="sb-games" data-testid="league-matchups">
      {data.matchups.map((pair) => {
        const ask = askOf(pair), p = ask && (plans[ask.url] ?? peek(ask.url));
        const win = (m) => (p?.win_chance == null ? null : m.roster_id === ask.rid ? p.win_chance : 1 - p.win_chance);
        return (
          <div key={pair.map((m) => m.roster_id).join()} className={`sb-pair ${over ? "over" : ""}`}>
            {pair.map((m) => {
              const t = team[m.roster_id] || {}, other = pair.find((x) => x !== m), w = win(m), exp = p && (m.roster_id === ask.rid ? p.expected : p.opponent?.expected);
              return (
                <button key={m.roster_id} type="button" className={over && other && (m.points || 0) < (other.points || 0) ? "lost" : ""} onClick={() => onPick(m.roster_id)}>
                  <Manager t={t} mine={!!t.is_user} />
                  {!over && <span className="exp">{exp != null && Math.abs(exp - (m.points || 0)) >= 0.005 && <Num>{fp(exp)}</Num>}</span>}
                  <b><Num>{fp(m.points || 0)}</Num></b>
                  {!over && <small>{w != null && <Num>{pct(w)}</Num>}</small>}
                </button>
              );
            })}
            {!over && pair.length === 2 && <i className="sb-share" aria-hidden="true"><i style={{ width: `${100 * (win(pair[0]) ?? 0.5)}%` }} /></i>}
          </div>
        );
      })}
    </Section>
  );
}

const LINE = ["PTS", "REB", "AST", "STL", "BLK"];

function BestGames({ leagueId, week, openPid, openGame }) {
  const games = useGet(`/leagues/${leagueId}/season/best` + qs({ week }), { fallback: { games: [] } })?.games;
  return (
    <Section title="Best games this week" data-testid="best-games">
      {!games ? <Skeleton kind="best" /> : !games.length ? <p className="sb-quiet">No games played yet.</p> : (
        <div className="sb-scroll"><table className="sb-table sb-best">
          <thead><tr><th className="num">#</th><th>Player</th><th className="num">FP</th>{LINE.map((k) => <th key={k} className="num">{k}</th>)}{["FG", "3PT", "FT", "MIN"].map((k) => <th key={k} className="num hide-m">{k}</th>)}<th>Game</th></tr></thead>
          <tbody>{games.map((b, i) => {
            const g = b.game, stat = Object.fromEntries(b.lead);
            return (
              <tr key={`${b.sid}-${g.date}`}>
                <td className="num rank">{i + 1}</td>
                <td><Who sid={b.sid} name={b.name} team={b.team} pos={b.pos} onClick={b.player_id ? () => openPid(b.player_id) : undefined} /></td>
                <td className="num big"><Num>{fp(b.fp)}</Num></td>
                {LINE.map((k) => <td key={k} className="num"><Num>{stat[k] ?? 0}</Num></td>)}
                {[b.fg, b.tp, b.ft].map((x, n) => <td key={n} className="num hide-m">{x[0]}-{x[1]}</td>)}<td className="num hide-m">{b.min}</td>
                <td><button type="button" className="sb-gameline" disabled={!g.event} onClick={() => openGame({ game: g, team: b.team, sid: b.sid, name: b.name })}>
                  <span>{b.team} <Num>{g.score ?? "-"}</Num>, {g.opp} <Num>{g.opp_score ?? "-"}</Num></span><small><GameStatus state={g.state} detail={g.detail} /> {dayName(g.date)}</small></button></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </Section>
  );
}

function Report({ data, leagueId, onPick }) {
  const week = reportWeek(data), r = useGet(week >= 1 ? `/leagues/${leagueId}/season/report` + qs({ week }) : null, { fallback: {} }), rep = r?.report;
  if (week >= 1 && !r) return <Skeleton kind="report" label="Loading the weekly report" />;
  if (!rep) return null;
  const most = rep.teams[0], least = rep.teams.at(-1), whole = (t) => `${Math.round(t.share * 100)}%`;
  const reach = Math.max(...rep.teams.map((t) => t.perfect), 1);
  const awards = [["Best team", rep.best], ["Worst team", rep.worst], ["Most efficient", most, whole(most)], ["Least efficient", least, whole(least)], ["Highest points in a loss", rep.high_loss], ["Lowest points in a win", rep.low_win]].filter(([, t]) => t);
  return (
    <div className="sb-report" data-testid="week-report">
      <Section title={`Week ${rep.week} efficiency`} note={<span className="sb-legend"><span><i className="bar" />Points locked</span><span><i className="bar rest" />Left on the bench</span></span>} data-testid="peak-performance">
        <ol className="sb-eff">
          {rep.teams.map((t) => (
            <li key={t.roster_id}><button type="button" onClick={() => onPick(t.roster_id)}>
              <Manager t={t} mine={t.roster_id === data.teams.find((x) => x.is_user)?.roster_id} />
              <span className="sb-eff-bar" style={{ width: `${(100 * t.perfect) / reach}%` }}><i style={{ width: `${Math.min(100, t.share * 100)}%` }} /></span>
              <span className="sb-eff-num"><b>{whole(t)}</b><small>{fp(t.points)} of {fp(t.perfect)}</small></span>
            </button></li>
          ))}
        </ol>
      </Section>
      <Section title="Awards" data-testid="league-awards">
        <dl className="sb-awards">{awards.map(([label, t, value]) => (
          <div key={label}><dt>{label}</dt><dd><Manager t={t} onClick={() => onPick(t.roster_id)} /><b>{value || fp(t.points)}</b></dd></div>
        ))}</dl>
      </Section>
    </div>
  );
}
