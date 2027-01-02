import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, getKeep } from "../api.js";
import ErrorBoundary from "../core/ErrorBoundary.jsx";
import Icon from "../core/Icon.jsx";
import Logo from "../core/Logo.jsx";
import PlayerSearch from "../core/PlayerSearch.jsx";
import { SkipLink } from "../core/Policies.jsx";
import Settings from "../core/Settings.jsx";
import { SEASON_VIEWS } from "../core/Shell.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { T } from "../core/skel.jsx";
import { TeamLinkContext } from "../core/TeamLink.jsx";
import { TipLayer } from "../core/Terms.jsx";
import { useTimeZone } from "../core/TimeZone.jsx";
import { signOut } from "../core/Auth.jsx";
import { Err } from "../core/motion.jsx";
import { fmt } from "../lockin/tz.js";
import { nowOf } from "../lockin/seasonBits.jsx";
import useSeason from "../lockin/useSeason.js";
import { NEWS_MS, PLAYERS_TAB, SIDE, SiteBanner, useDrafted, useShownPlan } from "../scorebook/App.jsx";
import Admin from "./Admin.jsx";
import CardDrawer from "./Cards.jsx";
import Draft from "./Draft.jsx";
import { Home } from "./Entry.jsx";
import League from "./League.jsx";
import News from "./News.jsx";
import { PageHead } from "./parts.jsx";
import Research from "./Research.jsx";
import Today from "./Today.jsx";
import useRedraw, { enter } from "./useRedraw.js";
import Waivers from "./Waivers.jsx";

const WEEKLY = ["week", "league"];
const TITLES = { league: "League", news: "News", waivers: "Waivers", players: "Research" };

function LeagueSwitch({ app }) {
  const [open, setOpen] = useState(false);
  const [leagues, setLeagues] = useState([]);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    api.get("/leagues").then(setLeagues).catch(() => {});
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  const pick = (id) => {
    setOpen(false);
    if (id === app.leagueId) return;
    app.setLeagueId(id);
    if (app.tab === "home") app.setTab("standings");
  };
  return (
    <div className="sb-league" ref={box}>
      <button type="button" className="sb-league-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} title="Switch league" data-testid="league-switch">
        <span>{app.leagueName || "Choose a league"}</span><Icon name="chevron-down" />
      </button>
      {open && (
        <ul className="sb-menu" role="listbox" data-testid="league-menu">
          {leagues.map((l) => (
            <li key={l.league_id}><button type="button" role="option" aria-selected={l.league_id === app.leagueId} onClick={() => pick(l.league_id)} data-testid={`switch-${l.league_id}`}><span>{l.name}</span>{l.league_id === app.leagueId && <Icon name="check" />}</button></li>
          ))}
          {!leagues.length && <li className="sb-menu-none">No leagues yet</li>}
        </ul>
      )}
    </div>
  );
}

function Bar({ app, side }) {
  const pages = useRedraw(app.tab, () => enter(document.getElementById("main")));
  return (
    <header className="sb-bar">
      <button type="button" className="sb-logo" onClick={() => app.setTab("home")} aria-label="NBA Fantasy, home" aria-current={app.tab === "home" || undefined} data-testid="home"><Logo size={24} /><span>NBA Fantasy</span></button>
      <LeagueSwitch app={app} />
      <nav className="sb-nav" aria-label="Pages" ref={pages}>
        {side.map(([id, icon, label]) => (
          <button key={id} type="button" aria-current={app.tab === id ? "page" : undefined} onClick={() => app.setTab(id)} data-testid={`tab-${id}`}><Icon name={icon} size={20} /><span>{label}</span>{app.tab === id && <i data-mark="" aria-hidden="true" />}</button>
        ))}
      </nav>
      {app.health && !app.health.ok && <span className="sb-offline" data-testid="health"><Icon name="alert" /><span> Can't connect</span></span>}
      <div className="sb-tools" id="sb-tools" />
      <button type="button" className="sb-icon-btn" onClick={() => app.setSettingsOpen(true)} aria-label="Settings" aria-expanded={app.settingsOpen} data-testid="tab-settings"><Icon name="settings" size={18} /></button>
    </header>
  );
}

export default function CourtsideApp({ app, user }) {
  const { tab, setTab, leagueId } = app;
  const zoneKey = useTimeZone(user.demo);
  const drafted = useDrafted(leagueId);
  useEffect(() => { if (drafted && tab === "draft") setTab("players"); }, [drafted, tab]);
  const tabs = drafted ? SIDE.map((e) => (e[0] === "draft" ? PLAYERS_TAB : e)) : SIDE;
  const side = user.admin ? [...tabs, ["admin", "shield", "Admin"]] : tabs;
  useEffect(() => {
    if (!leagueId) return undefined;
    const t = setTimeout(() => ["news", "injuries", "waivers"].forEach((p) => getKeep(`/leagues/${leagueId}/season/${p}`).catch(() => {})), 1500);
    return () => clearTimeout(t);
  }, [leagueId]);
  const label = side.find(([id]) => id === tab)?.[2] || "Home";
  useEffect(() => { document.title = [label, app.leagueName].filter(Boolean).join(" · "); }, [label, app.leagueName]);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);
  return (
    <div className="sb">
      <SkipLink />
      <Bar app={app} side={side} />
      {user.demo ? (
        <div className="ap-banner" role="status" data-testid="demo-banner">
          <span>You're in the demo. Sign in to see your own league.</span>
          <button type="button" className="small" onClick={signOut} data-testid="demo-exit">Exit demo</button>
        </div>
      ) : <SiteBanner />}
      <main id="main" tabIndex={-1} className={`sb-main is-${tab}`}>
        <ErrorBoundary at={tab}>
          {tab === "home" && <Home app={app} />}
          {tab === "draft" && <Draft leagueId={leagueId} leagueName={app.leagueName} />}
          {tab === "admin" && user.admin && <Admin onPoolChanged={app.refreshHealth} />}
          {SEASON_VIEWS[tab] && <Season key={zoneKey} leagueId={leagueId} view={SEASON_VIEWS[tab]} ready={app.leaguesReady} onWeek={() => setTab("season")} onResearch={() => setTab("players")} drafted={drafted} onSettings={() => app.setSettingsOpen(true)} />}
        </ErrorBoundary>
      </main>
      <Settings app={app} user={user} />
      <TipLayer />
    </div>
  );
}

function WeekPick({ s }) {
  const { data, week, setWeek } = s;
  return (
    <span className="sb-week">
      <span className="sb-arrows">
      <button type="button" className="sb-icon-btn" disabled={!data || data.week <= 1} onClick={() => setWeek(data.week - 1)} aria-label="Previous week"><Icon name="chevron-left" /></button>
      <button type="button" className="sb-icon-btn" disabled={!data || data.week >= Math.max(...data.weeks)} onClick={() => setWeek(data.week + 1)} aria-label="Next week"><Icon name="chevron-right" /></button>
      </span>
      {week && <button type="button" className="sb-text-btn" onClick={() => setWeek(null)}>Back to this week</button>}
    </span>
  );
}

const span = (dates) => (dates?.length ? [dates[0], dates.at(-1)].map((d) => fmt(`${d}T18:00:00Z`, { month: "short", day: "numeric" })).join(" to ") : "");

function Search({ s, leagueId }) {
  const [slot, setSlot] = useState(null);
  useEffect(() => setSlot(document.getElementById("sb-tools")), []);
  return slot && createPortal(<PlayerSearch leagueId={leagueId} onSelect={(p) => s.openPid(p.player_id)} onSelectTeam={s.openTeam} managers={s.data?.teams} onSelectManager={s.openMatchup} recent testId="season-search" />, slot);
}

function Season({ leagueId, view, onWeek, onResearch, drafted, onSettings, ready }) {
  const s = useSeason(leagueId, onWeek, onResearch);
  const [picked, setPicked] = useState(null);
  const shown = useShownPlan(leagueId, s, picked, view === "week");
  useEffect(() => { if (view !== "week") { s.clearMatchup(); setPicked(null); } }, [view]);
  useEffect(() => { if (s.matchup) setPicked(s.matchup.rid); }, [s.matchup]);
  const { data, plan } = s;
  if (!leagueId && ready) return <div className="sb-empty" data-testid="no-league"><h1>No league chosen</h1><p>Pick a Sleeper league to see your week.</p><button type="button" className="primary" onClick={onSettings}>Open settings</button></div>;
  if (s.error && !data) return <div className="sb-empty"><h1>This week didn't load</h1><p>{s.error}</p></div>;
  if (!data || !plan) return (
    <>
      <Search s={s} leagueId={leagueId} />
      {WEEKLY.includes(view) ? <PageHead title={<>Week <T>00</T></>} note={<T w={7.5} />}><WeekPick s={s} /></PageHead> : <PageHead title={TITLES[view]} />}
      <Skeleton kind={view} />
    </>
  );
  const weekly = WEEKLY.includes(view);
  return (
    <TeamLinkContext.Provider value={s.openTeam}>
      <Search s={s} leagueId={leagueId} />
      <PageHead title={weekly ? `Week ${data.week}` : TITLES[view]} note={weekly ? span(data.dates) : null}>
        {weekly && <WeekPick s={s} />}
        <Err as="span" className="sb-bad">{s.error}</Err>
      </PageHead>
      {view === "week" && <Today key={data.week} leagueId={leagueId} s={s} shown={shown} rid={picked ?? plan.roster_id} onPick={setPicked} />}
      {view === "league" && <League leagueId={leagueId} s={s} />}
      {view === "news" && <News leagueId={leagueId} open={s.openPid} refreshKey={Math.floor(nowOf(data) / NEWS_MS)} />}
      {view === "waivers" && <Waivers leagueId={leagueId} onSelect={s.openPid} onAll={drafted ? s.openFreeAgents : null} />}
      {view === "players" && <Research key={s.research.asked} start={s.research} onStartUsed={s.forgetResearch} leagueId={leagueId} data={data} openPid={s.openPid} />}
      <CardDrawer s={s} leagueId={leagueId} />
    </TeamLinkContext.Provider>
  );
}
