import { Fragment, useContext, useEffect, useState } from "react";
import { getKeep, peek } from "../api.js";
import Headshot from "../core/Headshot.jsx";
import { hang } from "../core/hang.js";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosList } from "../core/Pos.jsx";
import SearchInput from "../core/SearchInput.jsx";
import Skeleton from "../core/Skeleton.jsx";
import TeamLink, { TeamLinkContext, teamLogo } from "../core/TeamLink.jsx";
import useGet from "../core/useGet.js";
import { useWatch } from "../core/watch.js";
import { LEAGUE_NEWS } from "../lockin/SeasonPage.jsx";
import { fmt, timeOf } from "../lockin/tz.js";
import { Section, Tabs } from "./parts.jsx";

const dayOf = (iso) => (iso ? fmt(iso, { weekday: "long", month: "short", day: "numeric" }) : "Earlier");

export default function News({ leagueId, open, refreshKey }) {
  const url = `/leagues/${leagueId}/season/news`;
  const [news, setNews] = useState(() => peek(url));
  const [error, setError] = useState("");
  const [q, setQ] = useState(""), [nba, setNba] = useState(""), [mgr, setMgr] = useState(""), [inj, setInj] = useState(false), [tab, setTab] = useState("mine");
  const [watched] = useWatch(leagueId);
  const watchKey = watched.join(",");
  useEffect(() => { getKeep(url).then((n) => { setNews(n); setError(""); }).catch((e) => setError(e.message)); }, [leagueId, refreshKey, watchKey]);
  if (error && !news) return <div className="sb-empty"><h1>News didn't load</h1><p>{error}</p></div>;
  if (!news) return <Skeleton kind="news" label="Loading news" />;
  const words = q.toLowerCase().trim();
  const keep = (n) => (!nba || n.team === nba) && (!inj || n.injury) && (!words || [n.name, n.team, n.user, n.headline, n.story].join(" ").toLowerCase().includes(words));
  const all = [...news.mine, ...news.league, ...news.free];
  const lists = {
    mine: news.mine,
    watched: all.filter((n) => watched.includes(n.player_id)).sort((a, b) => (b.published || "").localeCompare(a.published || "")),
    league: news.league.filter((n) => !mgr || n.user === mgr),
  };
  const rows = lists[tab].filter(keep).slice(0, tab === "league" ? LEAGUE_NEWS : undefined);
  const teams = [...new Set(all.map((n) => n.team).filter(Boolean))].sort(), managers = [...new Set(news.league.map((n) => n.user))].sort((a, b) => a.localeCompare(b));
  const none = { mine: "No recent notes on your players.", watched: watched.length ? "No recent notes on your watched players." : "Open a player and press Watch to follow him here.", league: "No notes yet." }[tab];
  const days = [];
  for (const n of rows) { const day = dayOf(n.published), last = days.at(-1); if (last?.day === day) last.notes.push(n); else days.push({ day, notes: [n] }); }
  return (
    <div className="sb-news">
      <div className="sb-feed">
        <div className="sb-filters" data-testid="news-filters">
          <Tabs prefix="news-tab-" label="Whose news" value={tab} onPick={setTab} items={[["mine", "My team"], ["watched", "Watched"], ["league", "League"]]} />
          <div className="sb-filter-row">
            <SearchInput aria-label="Search player, team, manager or note" value={q} onChange={setQ} data-testid="news-search" />
            <select value={nba} onChange={(e) => setNba(e.target.value)} aria-label="NBA team" data-testid="news-nba"><option value="">All NBA teams</option>{teams.map((t) => <option key={t}>{t}</option>)}</select>
            {tab === "league" && <select value={mgr} onChange={(e) => setMgr(e.target.value)} aria-label="Manager" data-testid="news-manager"><option value="">All managers</option>{managers.map((m) => <option key={m}>{m}</option>)}</select>}
            <label className="sb-check"><input type="checkbox" checked={inj} onChange={(e) => setInj(e.target.checked)} data-testid="news-injuries" />Injuries only</label>
          </div>
        </div>
        <div data-testid={`news-${tab}`}>
          {days.map(({ day, notes }) => (
            <section key={day} className="sb-newsday"><h2>{day}</h2>{notes.map((n, i) => <Note key={i} n={n} open={open} owner={tab !== "mine"} />)}</section>
          ))}
          {!rows.length && <p className="sb-quiet">{q || nba || inj ? "No notes match." : none}</p>}
        </div>
      </div>
      <Injuries leagueId={leagueId} open={open} refreshKey={refreshKey} />
    </div>
  );
}

const plainName = (name = "") => name.normalize("NFD").replace(/\p{M}/gu, "").replace(/[.']/g, "").replace(/ (Jr|Sr|II|III|IV)$/, "").toLowerCase();

export function Note({ n, open, owner, plain }) {
  const [lead, ...rest] = n.headline.split(" - "), title = rest.length && plainName(lead) === plainName(n.name) ? rest.join(" - ") : n.headline;
  return (
    <article className={`sb-note-item ${plain ? "plain" : ""}`}>
      <time dateTime={n.published || undefined}>{plain ? n.published && fmt(n.published, { month: "short", day: "numeric" }) : timeOf(n.published)}</time>
      <div>
        <h3 className={hang(title)}>{title}</h3>
        {n.story && n.story !== n.headline && <p className={hang(n.story)}>{n.story}</p>}
        {n.ai && <p className="sb-take" data-testid="news-ai"><b>Takeaway</b> {n.ai}</p>}
        {n.name && !plain && (
          <div className="sb-byline">
            <button type="button" onClick={() => open(n.player_id)}><Headshot sleeperId={n.sid} name={n.name} size="sm" /><b>{n.name}</b></button>
            <InjuryTag tag={n.injury_tag} note={n.injury_note} />
            {n.team && <span><TeamLink abbr={n.team} /></span>}
            {n.pos?.length > 0 && <span><PosList list={n.pos} /></span>}
            {n.role && <span className="hide-s">{n.role.label}</span>}
            {owner && n.owner && <span>{n.owner}</span>}
          </div>
        )}
      </div>
    </article>
  );
}

function Injuries({ leagueId, open, refreshKey }) {
  const r = useGet(`/leagues/${leagueId}/season/injuries`, { refresh: refreshKey, fallback: { teams: [], names: {} } });
  const openTeam = useContext(TeamLinkContext), [all, setAll] = useState(false);
  const order = (ps) => [...ps].sort((a, b) => !!b.starter - !!a.starter || (a.role?.rank ?? 99) - (b.role?.rank ?? 99));
  const count = (t) => {
    const parts = [[t.starters_out, "out"], [t.starters_q, "in doubt"]].filter(([n]) => n > 0);
    return parts.map(([n, word], i) => `${n} ${i ? "" : n === 1 ? "usual starter " : "usual starters "}${word}`).join(", ");
  };
  const groups = (ps) => [["starters", ps.filter((h) => h.starter)], ["bench", ps.filter((h) => !h.starter)]].filter(([, list]) => list.length);
  return (
    <Section title="Injuries by team" note="Most starters out first" className="sb-injuries" data-testid="teams-report">
      {!r ? <Skeleton kind="injuries" label="Loading injuries" /> : (all ? r.teams : r.teams.slice(0, 8)).map((t) => (
        <section key={t.abbr} data-testid={`report-${t.abbr}`}>
          <button type="button" className="sb-inj-team" onClick={() => openTeam?.(t.abbr)}><img className="pic sm" src={teamLogo(t.abbr)} alt="" /><b>{r.names[t.abbr] || t.abbr}</b><span>{count(t)}</span></button>
          {groups(order(t.players)).map(([group, list]) => (
            <Fragment key={group}>
              {group === "bench" && <h3 className="sb-inj-bench">Bench</h3>}
              <ul aria-label={group === "bench" ? "Bench" : "Starters"}>{list.map((h) => (
                <li key={h.sid} className={group === "bench" ? "bench" : ""}>
                  <button type="button" disabled={!h.player_id} onClick={() => open(h.player_id)} data-tip={h.role?.label}>{h.name}</button>
                  <InjuryTag tag={h.status} /><span>{[h.body, h.note].filter(Boolean).join(" ")}</span>
                </li>
              ))}</ul>
            </Fragment>
          ))}
        </section>
      ))}
      {r?.teams.length > 8 && <button type="button" className="sb-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show ${r.teams.length - 8} more teams`}</button>}
    </Section>
  );
}
