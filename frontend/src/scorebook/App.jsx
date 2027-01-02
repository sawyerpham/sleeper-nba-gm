import React, { useEffect, useRef, useState } from "react";
import { Title } from "../core/Title.jsx";
import GameStatus from "../core/GameStatus.jsx";
import Dialog from "../core/Dialog.jsx";
import useGet from "../core/useGet.js";
import ErrorBoundary from "../core/ErrorBoundary.jsx";
import useBackClose from "../core/useBackClose.js";
import Skeleton from "../core/Skeleton.jsx";
import { api, getKeep, peek, qs } from "../api.js";
import HomePage from "../core/HomePage.jsx";
import AdminPage from "../core/AdminPage.jsx";
import DraftPage from "../draft/DraftPage.jsx";
import PlayersView from "../lockin/PlayersView.jsx";
import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import Logo from "../core/Logo.jsx";
import { mascot } from "../core/PlayerSearch.jsx";
import { Err, Num, Swap } from "../core/motion.jsx";
import { TipLayer } from "../core/Terms.jsx";
import useBackdrop from "../core/useBackdrop.js";
import TeamLink, { NBA_LOGO, TeamLinkContext, teamLogo } from "../core/TeamLink.jsx";
import Settings from "../core/Settings.jsx";
import { SEASON_VIEWS } from "../core/Shell.jsx";
import { SkipLink } from "../core/Policies.jsx";
import { signOut } from "../core/Auth.jsx";
import { watchUrl } from "../lockin/streams.jsx";
import useSeason from "../lockin/useSeason.js";
import { CardNav, CurrentCard, SeasonTools, WeekNav, callsOf, nextCheckIns, nowOf, slate } from "../lockin/seasonBits.jsx";
import { LeagueView, NewsView, TeamName, useMedia, useMobile, WaiversView, WeekView, dayDate, decided, fp, lockEdge, lockFp, lockableOf, pct, untilText } from "../lockin/SeasonPage.jsx";
import { PosTag } from "../core/Pos.jsx";
import { useTimeZone } from "../core/TimeZone.jsx";
import { setUiPref, useUiPref } from "../core/uiPrefs.js";
import { endGlide, startGlide } from "../core/glide.js";
import { watchTopEdges } from "../core/topEdge.js";
import { fmt, timeOf } from "../lockin/tz.js";


export const SIDE = [["season", "calendar", "Today"], ["standings", "trophy", "League"], ["news", "news", "News"], ["waivers", "user-plus", "Waivers"], ["draft", "gavel", "Draft"]];
export const NEWS_MS = 5 * 60000;
const TITLES = { week: "Today", league: "League", news: "News", waivers: "Waivers", players: "Research" };
export const PLAYERS_TAB = ["players", "users", "Research"];

/** Whether the league's Sleeper draft is over (Sleeper's league status), remembered per league so the menu doesn't flicker. */
export function useDrafted(leagueId) {
  const key = `da.drafted.${leagueId}`;
  const [done, setDone] = useState(() => localStorage.getItem(key) === "1");
  useEffect(() => {
    setDone(localStorage.getItem(key) === "1");
    if (!leagueId) return undefined;
    const path = `/leagues/${leagueId}/season/week`;
    const t = setTimeout(() => (peek(path) ? Promise.resolve(peek(path)) : getKeep(path)).then((w) => {
      const d = !!w.league_status && !["pre_draft", "drafting"].includes(w.league_status);
      try { localStorage.setItem(key, d ? "1" : "0"); } catch { /* storage blocked */ }
      setDone(d);
    }).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [leagueId]);
  return done;
}
const CALL_ICON = { swap: "swap", gtd: "alert", out: "alert", lock: "lock", alert: "alert" };

/** An admin's banner (Admin > Site banner) across the top until this user dismisses it; checked every minute, so a scheduled one shows on time. */
export function SiteBanner() {
  const [b, setB] = useState(null);
  useEffect(() => {
    const load = () => api.get("/auth/banner").then((r) => setB(r.banner)).catch(() => {});
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  if (!b) return null;
  const close = () => { setB(null); api.post(`/auth/banner/${b.id}/dismiss`, {}).catch(() => {}); };
  return (
    <div className="ap-banner" role="status" data-testid="site-banner">
      <Icon name="alert" /><span>{b.text}</span>
      <button className="ap-banner-x" onClick={close} aria-label="Dismiss" data-testid="site-banner-x"><Icon name="x" /></button>
    </div>
  );
}

/** The league picker beside the logo: the account's leagues in a menu (loaded when opened); picking one makes it the active league. */
function LeagueSwitch({ app, mini }) {
  const [open, setOpen] = useState(false);
  const [leagues, setLeagues] = useState([]);
  const box = React.useRef(null);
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
    <div className="ap-brand-text" ref={box}>
      <button className="ap-league-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label={mini ? `Switch league: ${app.leagueName || "none chosen"}` : undefined}
        title={mini ? undefined : "Switch league"} {...sideTip(mini && !open, app.leagueName ? `Switch league (${app.leagueName})` : "Choose a league")} data-testid="league-switch">
        <span className="ap-league-name"><strong>NBA Fantasy</strong><small>{app.leagueName || "Choose a league"}</small></span>
        <Icon name="chevron-down" />
      </button>
      {open && (
        <ul className="ap-league-menu" role="listbox" data-testid="league-menu">
          {leagues.map((l) => (
            <li key={l.league_id}>
              <button role="option" aria-selected={l.league_id === app.leagueId} className={l.league_id === app.leagueId ? "active" : ""} onClick={() => pick(l.league_id)} data-testid={`switch-${l.league_id}`}><span>{l.name}</span>{l.league_id === app.leagueId && <Icon name="check" />}</button>
            </li>
          ))}
          {!leagues.length && <li className="small muted">No leagues yet</li>}
        </ul>
      )}
    </div>
  );
}

const sideTip = (on, text) => (on ? { "data-tip": text, "data-tip-side": "right" } : {});

function Frame({ app, side, children }) {
  const small = useMedia("(max-width: 1199px)"), collapsed = useUiPref("side_collapsed"), mini = small || collapsed;
  const box = useRef(null);
  const toggle = () => { startGlide(box.current); setUiPref("side_collapsed", !collapsed); };
  const settle = (e) => { if (e.target === box.current && e.propertyName === "grid-template-columns") endGlide(box.current); };
  const item = (id, icon, label, active, onClick) => (
    <button key={id} className={active ? "active" : ""} aria-current={active || undefined} onClick={onClick} aria-label={label} data-testid={`tab-${id}`} {...sideTip(mini, label)}>
      <span className="ap-tile"><Icon name={icon} filled={active} /></span><span className="ap-side-label">{label}</span>
    </button>
  );
  const verb = collapsed ? "Expand" : "Collapse";
  return (
    <div className={`ap ${mini ? "mini" : ""}`} ref={box} onTransitionEnd={settle}>
      <SkipLink />
      <aside className="ap-side">
        <div className="ap-brand">
          <button className="ap-brand-icon" onClick={() => app.setTab("home")} aria-label="Home" title="Home" data-testid="home" aria-current={app.tab === "home" || undefined}><Logo /></button>
          <LeagueSwitch app={app} mini={mini} />
        </div>
        <nav className="ap-nav" aria-label="Pages">{side.map(([id, icon, label]) => item(id, icon, label, app.tab === id, () => app.setTab(id)))}</nav>
        <span className="ap-gap" />
        {app.health && !app.health.ok && <span className="ap-health" data-testid="health"><Icon name="alert" /><span> Can't connect</span></span>}
        <nav className="ap-nav ap-side-foot" aria-label="Sidebar and settings">
          {!small && (
            <button className="ap-side-toggle" onClick={toggle} aria-expanded={!collapsed} aria-label={`${verb} sidebar`} data-testid="side-toggle" {...sideTip(true, verb)}><Icon name="sidebar" /></button>
          )}
          {item("settings", "settings", "Settings", app.settingsOpen, () => app.setSettingsOpen(true))}
        </nav>
      </aside>
      {children}
    </div>
  );
}

export default function App({ app, user }) {
  const { tab, setTab, leagueId } = app;
  useEffect(watchTopEdges, []);
  const zoneKey = useTimeZone(user.demo);
  // Once the draft is over the Draft tab becomes Research (players and NBA teams, PlayersView).
  const drafted = useDrafted(leagueId);
  useEffect(() => { if (drafted && tab === "draft") setTab("players"); }, [drafted, tab]);
  const tabs = drafted ? SIDE.map((e) => (e[0] === "draft" ? PLAYERS_TAB : e)) : SIDE;
  const side = user.admin ? [...tabs, ["admin", "shield", "Admin"]] : tabs;
  // Fetched ahead once the first screen is up, so these tabs open with their data already there (useGet / peek).
  useEffect(() => {
    if (!leagueId) return undefined;
    const t = setTimeout(() => ["news", "injuries", "waivers"].forEach((p) => getKeep(`/leagues/${leagueId}/season/${p}`).catch(() => {})), 1500);
    return () => clearTimeout(t);
  }, [leagueId]);
  const label = side.find(([id]) => id === tab)?.[2] || "Home";
  useEffect(() => { document.title = [label, app.leagueName].filter(Boolean).join(" · ") || "NBA Fantasy Tool"; }, [label, app.leagueName]);
  return (
    <Frame app={app} side={side}>
      <main id="main" tabIndex={-1} className="ap-main">
        {user.demo ? (
          <div className="ap-banner" role="status" data-testid="demo-banner">
            <Icon name="alert" /><span>You're in the demo. Sign in to see your own league.</span>
            <button className="small" onClick={signOut} data-testid="demo-exit">Exit demo</button>
          </div>
        ) : <SiteBanner />}
        <ErrorBoundary at={tab}>
        {tab === "home" && <HomePage leagueId={leagueId} setLeagueId={app.setLeagueId} setTab={app.goTab} />}
        {tab === "draft" && <DraftPage leagueId={leagueId} leagueName={app.leagueName} />}
        {tab === "admin" && user.admin && <AdminPage onPoolChanged={app.refreshHealth} />}
        {SEASON_VIEWS[tab] && <AppleSeason key={zoneKey} leagueId={leagueId} leagueName={app.leagueName} view={SEASON_VIEWS[tab]} demo={user.demo} ready={app.leaguesReady} onWeek={() => setTab("season")} onResearch={() => setTab("players")} drafted={drafted} onSettings={() => app.setSettingsOpen(true)} />}
        </ErrorBoundary>
      </main>
      <Settings app={app} user={user} />
      <TipLayer />
    </Frame>
  );
}

const WARM_MS = 5 * 60000;

export function useShownPlan(leagueId, s, focusRid, active) {
  const [other, setOther] = useState(null);
  const last = useRef(null);
  const { data, plan } = s, week = data?.week, myRid = plan?.roster_id, rid = focusRid ?? myRid;
  const urlOf = (r) => `/leagues/${leagueId}/season/plan` + qs({ week, roster_id: r });
  const url = week == null || rid === myRid ? null : urlOf(rid);
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    getKeep(url).then((p) => { if (live) setOther({ url, plan: p }); }).catch(() => {});
    return () => { live = false; };
  }, [url, data]);
  useEffect(() => {
    if (!active || week == null || myRid == null) return undefined;
    let live = true;
    const pairs = [...data.matchups].sort((a, b) => b.some((m) => m.roster_id === myRid) - a.some((m) => m.roster_id === myRid));
    const warm = async () => {
      for (const m of pairs.flat()) {
        if (!live) return;
        if (m.roster_id !== myRid) await getKeep(urlOf(m.roster_id)).catch(() => {});
      }
    };
    warm();
    return () => { live = false; };
  }, [active, leagueId, week, myRid, data && Math.floor(nowOf(data) / WARM_MS)]);
  const ready = !url ? plan : other?.url === url ? other.plan : peek(url);
  useEffect(() => { if (ready) last.current = { leagueId, week, plan: ready }; });
  const before = last.current;
  return ready || (before?.leagueId === leagueId && before.week === week ? before.plan : plan);
}

function AppleSeason({ leagueId, leagueName, view, demo, ready, onWeek, onResearch, drafted, onSettings }) {
  const s = useSeason(leagueId, onWeek, onResearch);
  const [focusRid, setFocusRid] = useState(null);
  const shown = useShownPlan(leagueId, s, focusRid, view === "week");
  // A jump to a manager's matchup is one-off: leaving Today forgets it, so coming back shows your own, without the flash.
  useEffect(() => { if (view !== "week") { s.clearMatchup(); setFocusRid(null); setPill(null); } }, [view]);
  const [pill, setPill] = useState(null);
  const mobile = useMobile();
  useEffect(() => {
    if (!s.cur) return undefined;
    const k = (e) => e.key === "Escape" && s.close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const backdrop = useBackdrop(s.close);
  useBackClose(!!s.cur, s.close, s.back);
  if (!leagueId && ready) return <div className="ap-empty" data-testid="no-league"><h1>No league chosen</h1><p>Pick a Sleeper league to see your week.</p><button type="button" className="primary" onClick={onSettings}>Open settings</button></div>;
  if (s.error && !s.data) return <div className="ap-empty"><h1>This week didn't load</h1><p>{s.error}</p></div>;
  if (!s.data || !s.plan) return (
    <div className={`ap-page ap-view-${view}`}>
      <div className="ap-top">
        <h1 className="ap-title">{TITLES[view]}<span className="ap-title-league">{leagueName}</span></h1>
        {(view === "week" || view === "league") && <WeekNav s={s} />}
        <SeasonTools s={s} leagueId={leagueId} />
      </div>
      {view === "week" ? <Skeleton kind="week" label="Loading your week" /> : <div className={view === "news" ? "ap-fill" : "ap-scroll"}><Skeleton kind={view} /></div>}
    </div>
  );
  const { data, plan } = s;
  const strip = <MatchupStrip leagueId={leagueId} data={data} mine={plan.roster_id} rid={focusRid ?? plan.roster_id} onPick={(rid) => { setFocusRid(rid); setPill({ rid }); }} />;
  return (
    <TeamLinkContext.Provider value={s.openTeam}>
      <div className={`ap-page ap-view-${view}`}>
        <div className="ap-top">
          <h1 className="ap-title">{TITLES[view]}<span className="ap-title-league">{leagueName}</span></h1>
          {(view === "week" || view === "league") && <WeekNav s={s} />}
          <Err as="span" className="small warn-text">{s.error}</Err>
          <SeasonTools s={s} leagueId={leagueId} />
        </div>
        {view === "week" && (
          <div className="ap-week">
            <section className="ap-center">
              <Widgets data={data} plan={plan} shown={shown} open={s.open} />
              <div className="ap-pair">
                <Slate data={data} s={s} />
                <Calls data={data} plan={shown} />
              </div>
              <WeekView key={data.week} data={data} plan={plan} shown={shown} open={s.open} openGame={s.openGame} onShow={setFocusRid} focus={s.matchup} pill={pill} strip={strip} />
            </section>
          </div>
        )}
        {view === "news" && <div className="ap-fill"><NewsView leagueId={leagueId} open={s.openPid} refreshKey={Math.floor(nowOf(data) / NEWS_MS)} /></div>}
        {view === "league" && <div className="ap-scroll"><LeagueView data={data} leagueId={leagueId} openPid={s.openPid} openGame={s.openGame} openMatchup={s.openMatchup} Standings={AppleStandings} /></div>}
        {view === "waivers" && <div className="ap-scroll"><WaiversView leagueId={leagueId} onSelect={s.openPid} onAll={drafted ? s.openFreeAgents : null} /></div>}
        {view === "players" && <div className="ap-scroll"><PlayersView key={s.research.asked} start={s.research} onStartUsed={s.forgetResearch} leagueId={leagueId} data={data} openPid={s.openPid} /></div>}
      </div>
      {s.cur && (
        <div className="ap-sheet-wrap" {...backdrop}>
          <Dialog className="ap-sheet" label="Card" data-testid="card-sheet">
            <CardNav s={s} />
            <ErrorBoundary at={JSON.stringify([s.cur.pid, s.cur.team, s.cur.game?.game.event, s.cur.draft])}><CurrentCard s={s} leagueId={leagueId} /></ErrorBoundary>
          </Dialog>
        </div>
      )}
    </TeamLinkContext.Provider>
  );
}

/** Every matchup of the week, yours starred: a click on a team shows its matchup, lineup and calls (WeekView holds the
 *  bar in place while the sections higher up change height). Each team: picture, name, manager, record, rank, score, expected FP and win chance; on a
 *  phone, the manager names only. */
function MatchupStrip({ leagueId, data, mine, rid, onPick }) {
  const mobile = useMobile();
  const odds = useGet(mobile ? null : `/leagues/${leagueId}/season/odds` + qs({ week: data.week }), { refresh: data, fallback: {} });
  const team = (id) => data.teams.find((t) => t.roster_id === id);
  const over = data.dates?.length > 0 && data.today > data.dates[data.dates.length - 1];   // as on the League tab
  return (
    <nav className="ap-matchups" aria-label="Matchups this week" data-testid="matchup-strip">
      {data.matchups.map((pair) => {
        const ids = pair.map((m) => m.roster_id);
        return (
          <div key={ids.join()} className={ids.includes(rid) ? "on" : ""}>
            {pair.map((m) => {
              const id = m.roster_id, t = team(id), w = odds?.[id], other = pair.find((x) => x !== m);
              const side = { type: "button", className: id === rid ? "on" : "", "aria-pressed": id === rid, onClick: () => onPick(id) };
              if (mobile) return <button key={id} {...side}><span className={`ap-mu-name ${id === mine ? "yours" : ""}`}>{id === mine && "★ "}{t?.user || t?.name || "?"}</span></button>;
              const result = !over || !other ? "" : (m.points || 0) > (other.points || 0) ? "won" : (m.points || 0) < (other.points || 0) ? "lost" : "";
              // The League tab's matchup row, the win chance under the score to fit six cards across.
              return t && (
                <button key={id} {...side} className={`lm-row ${result} ${side.className}`}>
                  <TeamName t={t} rank={false} trend={false} mine={id === mine} />
                  <span className="lm-score">
                    {w && Math.abs(w.expected - w.points) >= 0.005 && <span className="mu-exp-total"><Num>{fp(w.expected)}</Num></span>}
                    <strong><Num>{fp(w?.points ?? m.points ?? 0)}</Num></strong>
                    {!over && w?.win_chance != null && <span className={`small lm-wp ${w.win_chance >= 0.5 ? "good-text" : "warn-text"}`}><Num>{pct(w.win_chance)}</Num></span>}
                  </span>
                </button>
              );
            })}
          </div>
        );
      })}
    </nav>
  );
}

function Widgets({ data, plan, shown, open }) {
  const nowMs = nowOf(data), checkIns = nextCheckIns(data, shown || plan);
  const p = shown || plan, wait = shown === null;
  const lockable = wait ? [] : lockableOf(p);
  const R = 34, C = 2 * Math.PI * R;
  return (
    <div className="ap-widgets" data-testid="status-tiles">
      <div className="ap-widget">
        <Title>Win chance</Title>
        <div className="ap-widget-body ap-win-chance">
        <svg viewBox="0 0 80 80" className={`ap-ring ${p.roster_id === plan.roster_id ? "yours" : ""}`} aria-hidden="true">
          <circle cx="40" cy="40" r={R} className="trk" />
          <circle cx="40" cy="40" r={R} className="val" strokeDasharray={`${wait ? 0 : C * p.win_chance} ${C}`} transform="rotate(-90 40 40)" />
        </svg>
        <strong className="ap-num">{wait ? <Skeleton kind="pct" label="Working out the win chance" /> : <Num key={p.roster_id}>{pct(p.win_chance)}</Num>}</strong>
        </div>
      </div>
      <div className="ap-widget" data-testid="check-ins">
        <Title>Check-ins</Title>
        <ul className="ap-widget-body ap-check-ins">
          {checkIns.map((ms) => (
            <li key={ms}><strong>{fmt(ms, { weekday: "short", hour: "numeric", minute: "2-digit" })}</strong><span>{untilText(Math.ceil((ms - nowMs) / 60000))}</span></li>
          ))}
          {!checkIns.length && <li className="ap-foot">None left this week.</li>}
        </ul>
      </div>
      <div className="ap-widget ap-lock-widget" data-testid="lockable">
        <Title>Lockable games{!wait && decided(p) && <span className="small muted">Week is decided, sorted by points gained</span>}</Title>
        {wait ? <Skeleton kind="locks" label="Loading lockable games" /> : !lockable.length ? <span className="ap-foot">No lock is worth making right now.</span> : (
          <Swap as="div" className="ap-locks" id={decided(p)}>
            {lockable.slice(0, 6).map((r) => {
              const e = lockEdge(r), best = r.lock_at?.[0], fpOnly = decided(p), g = lockFp(r);
              return (
                <button key={r.sid} className="ap-lock" onClick={() => open(r.sid)}>
                  <Headshot sleeperId={r.sid} name={r.name} />
                  <span className="ap-lock-main"><strong>{r.name}</strong>
                    <span>Lock {best && <><PosTag text={best.slot} /> </>}for <Num>{fp(r.x)}</Num> FP</span>
                    {fpOnly ? <span><Num>{fp(r.slot_w ?? r.w)}</Num> FP if you wait</span>
                      : r.win_lock != null && <span><Num>{pct(r.win_lock)}</Num> locked, <Num>{pct(r.win_wait)}</Num> open</span>}</span>
                  {fpOnly ? <span className={`hub-edge ${Math.abs(g) < 0.5 ? "even" : g > 0 ? "up" : "down"}`}><Num>{`${g >= 0 ? "+" : "−"}${Math.abs(g).toFixed(1)} FP`}</Num></span>
                    : r.win_lock != null && <span className={`hub-edge ${Math.abs(e) < 0.015 ? "even" : e > 0 ? "up" : "down"}`} data-tip="Win probability added: win % locked minus win % open"><Num>{`${e >= 0 ? "+" : "−"}${Math.abs(e * 100).toFixed(1)}%`}</Num></span>}
                </button>
              );
            })}
          </Swap>
        )}
        {lockable.length > 6 && <span className="ap-foot">+{lockable.length - 6} more</span>}
      </div>
    </div>
  );
}

const MASCOT = String.raw`    /\_/\
   ( -.- )  z
    > ^ <  Z
   .-'''-.
 .'   |   '.
/ (   |   ) \
(-----+-----)
\ (   |   ) /
 '.   |   .'
   '-...-'`;

/** A call's words (text, or text mixed with tags) with its numbers live. */
const keepTimes = (x) => x.replace(/(\d)\s(?=[AP]M\b)/g, "$1\u00a0");
export const liveWords = (x) => [x].flat().map((w, i) => (typeof w === "string" ? <Num key={i}>{keepTimes(w)}</Num> : w));

/** The Calls list: each call says what to do in white (title, maybe a second line); grey lines under it give the numbers. */
function Calls({ data, plan }) {
  const calls = plan ? callsOf(data, plan) : [];
  return (
    <section className="panel ap-group" data-testid="calls">
      <Title>Calls</Title>
      {!plan && <Skeleton kind="calls" label="Loading calls" />}
      {plan && !calls.length && <div className="ap-row ap-empty ap-mascot-row"><pre className="ap-mascot" role="img" aria-label="Nothing to do right now">{MASCOT}</pre></div>}
      {calls.map((c) => (
        <div key={c.key} className="ap-row" data-testid="watch-line">
          <span className="ap-call-icon"><Icon name={CALL_ICON[c.kind] || "alert"} /></span>
          <span className="ap-call-body"><strong>{liveWords(c.title)}</strong>{c.line && <strong>{liveWords(c.line)}</strong>}
            {c.sub?.map((x, i) => <span key={i} className="small muted">{liveWords(x)}</span>)}</span>
          {c.game ? <GameStatus className="ap-call-when" state={c.game.state} detail={c.game.detail} /> : <Swap as="span" className={`ap-call-when ${c.until ? "wait" : ""}`}>{c.until || (c.until === "" || !c.when || c.when === "now" ? "Now" : timeOf(c.when))}</Swap>}
        </div>
      ))}
    </section>
  );
}

function AppleStandings({ data, onPick }) {
  const standing = [...data.teams].sort((a, b) => b.wins - a.wins || b.fpts - a.fpts);
  // Column-header sorting as Apple's tables do it: tap a column to sort by it (highest first), again to reverse, a third time to reset to
  // the standings order, which is also what "#" shows.
  const [sort, setSort] = useState({ key: "rank", dir: 1 });
  const val = { rank: (t) => -standing.indexOf(t), pf: (t) => t.fpts, pa: (t) => t.fpts_against ?? 0, diff: (t) => t.fpts - (t.fpts_against ?? 0), faab: (t) => -(t.faab_used || 0) };
  const teams = [...standing].sort((a, b) => sort.dir * (val[sort.key](b) - val[sort.key](a)));
  const cut = data.playoff_teams || 0;
  const th = (key, label) => {
    const on = sort.key === key, down = (sort.dir === 1) === (key !== "rank");   // rank's default is 1 at the top: ascending
    return (
      <button type="button" className={on ? "on" : ""} aria-pressed={on} data-testid={`sort-${key}`}
        aria-label={`Sort by ${key === "rank" ? "standing" : label}${on ? `, ${down ? "descending" : "ascending"}` : ""}`}
        onClick={() => setSort(!on ? { key, dir: 1 } : sort.dir === 1 ? { key, dir: -1 } : { key: "rank", dir: 1 })}>
        {label}<i aria-hidden="true">{on ? (down ? "▼" : "▲") : ""}</i></button>
    );
  };
  return (
    <div className="panel ap-st" data-testid="standings">
      <Title>Standings</Title>
      <div className="ap-st-head">{th("rank", "#")}<span>Team</span>{th("pf", "PF")}{th("pa", "PA")}{th("diff", "Diff")}{th("faab", "FAAB")}</div>
      {teams.map((t, i) => {
        const diff = t.fpts_against != null ? t.fpts - t.fpts_against : null;
        return (
          <React.Fragment key={t.roster_id}>
            <div className={`ap-st-row ${t.is_user ? "me" : ""} ${cut && standing.indexOf(t) < cut ? "in" : ""}`}>
              <b className="ap-st-rank">{standing.indexOf(t) + 1}</b>
              <button type="button" className="ap-st-team" onClick={() => onPick(t.roster_id)} title="Open this team"><TeamName t={t} rank={false} mine={t.is_user} streak /></button>
              <strong className="ap-st-num ap-st-pf"><Num>{fp(t.fpts)}</Num></strong>
              <span className="ap-st-num ap-st-pa">{diff != null && <Num>{fp(t.fpts_against)}</Num>}</span>
              <b className={`ap-st-num ap-st-diff ${diff >= 0 ? "good-text" : "warn-text"}`}>{diff != null && <Num>{`${diff >= 0 ? "+" : "−"}${fp(Math.abs(diff))}`}</Num>}</b>
              <span className="ap-st-faab">{data.waiver ? `$${(data.faab_budget ?? 100) - (t.faab_used || 0)}` : "?"}</span>
            </div>
            {sort.key === "rank" && sort.dir === 1 && cut > 0 && i === cut - 1 && i < teams.length - 1 && <div className="ap-st-cut"><span>Playoff line</span></div>}
          </React.Fragment>
        );
      })}
    </div>
  );
}

/** The day's NBA games; on a phone folded shut under its heading until tapped open. */
function Slate({ data, s }) {
  const { date, list } = slate(data);
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  const shut = mobile && !open;
  const head = <><img className="ap-nba" src={NBA_LOGO} alt="" />NBA games{date && <span className="small muted"> {dayDate(date)}</span>}</>;
  return (
    <section className="panel ap-group" data-testid="slate">
      <Title>{mobile ? <button type="button" className="ap-fold" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="slate-fold">{head}<Icon name="chevron-down" className={`ap-call-more ${open ? "open" : ""}`} /></button> : head}</Title>
      {!shut && <div className="ap-games">
      {list.map((g) => (
        <div key={g.event} role="group" aria-label={`Open ${g.away} at ${g.home}`} data-press className={`ap-row ap-game ${g.state}`} onClick={() => s.openGame(g.sel)}>
          <span className="ap-teams">
            {[[g.away, g.awayScore, g.homeScore, g.awayRecord], [g.home, g.homeScore, g.awayScore, g.homeRecord]].map(([t, sc, opp, rec]) => (
              <span key={t} className={`ap-team${g.state === "post" && +sc < +opp ? " lost" : ""}`}><TeamLink abbr={t}><img className="pic" src={teamLogo(t)} alt="" /></TeamLink><strong>{mascot(t)}</strong>{rec && <small className="ap-rec">{rec}</small>}{g.state !== "pre" && sc != null && <b><Num>{sc}</Num></b>}{g.state === "post" && +sc > +opp && <i className="ap-win" aria-hidden="true" />}</span>
            ))}
          </span>
          <span className="ap-meta">
            <GameStatus className="ap-game-status" state={g.state} detail={g.detail}>{timeOf(g.tip)}</GameStatus>
            {g.state !== "post" && <a className={`gp-watch ${g.state === "in" ? "live" : ""}`} href={watchUrl(g.away, g.home)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} aria-label={`Watch ${g.away} at ${g.home} (opens another site)`}>Watch<Icon name="external" /></a>}
          </span>
        </div>
      ))}
      </div>}
      {!shut && !list.length && <div className="ap-row ap-empty small muted">No games left this week.</div>}
    </section>
  );
}
