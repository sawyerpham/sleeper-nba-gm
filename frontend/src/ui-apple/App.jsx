import React, { useEffect, useRef, useState } from "react";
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
import { Err, Num, Swap } from "../core/motion.jsx";
import { TipLayer } from "../core/Terms.jsx";
import useBackdrop from "../core/useBackdrop.js";
import TeamLink, { TeamLinkContext, teamLogo } from "../core/TeamLink.jsx";
import { SEASON_VIEWS, SettingsModal, useAppState } from "../core/Shell.jsx";
import { signOut } from "../core/Auth.jsx";
import { useNBAMatches, findMatch, watchUrl } from "../lockin/streams.jsx";
import useSeason from "../lockin/useSeason.js";
import { CardNav, CurrentCard, SeasonTools, WeekNav, callsOf, nextCheckIn, nowOf, slate } from "../lockin/seasonBits.jsx";
import { LeagueView, NewsView, TeamName, flashEl, useMobile, WaiversView, WeekView, dayName, decided, fp, lockEdge, lockFp, lockableOf, pct, quarters, untilText } from "../lockin/SeasonPage.jsx";
import { PosTag } from "../core/Pos.jsx";
import { fmt, timeOf } from "../lockin/tz.js";
import { markLock } from "../lockin/markLock.js";


const SIDE = [["season", "calendar", "Today", "var(--nav-today)"], ["standings", "trophy", "League", "var(--nav-league)"], ["news", "news", "News", "var(--nav-news)"], ["waivers", "user-plus", "Waivers", "var(--nav-waivers)"], ["draft", "gavel", "Draft", "var(--nav-research)"]];
const TITLES = { week: "Today", league: "League", news: "News", waivers: "Waivers", players: "Research" };
const PLAYERS_TAB = ["players", "users", "Research", "var(--nav-research)"];

/** Whether the league's Sleeper draft is over (Sleeper's league status), remembered per league so the menu doesn't flicker. */
function useDrafted(leagueId) {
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

/** An admin's banner (Admin > Site banner) across the top until this user dismisses it; checked every 5 minutes. */
function SiteBanner() {
  const [b, setB] = useState(null);
  useEffect(() => {
    const load = () => api.get("/auth/banner").then((r) => setB(r.banner)).catch(() => {});
    load();
    const t = setInterval(load, 5 * 60000);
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
function LeagueSwitch({ app }) {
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
      <button className="ap-league-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} title="Switch league" data-testid="league-switch">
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

export default function App({ user }) {
  const app = useAppState();
  const { tab, setTab, leagueId, health } = app;
  // Once the draft is over the Draft tab becomes Research (players and NBA teams, PlayersView).
  const drafted = useDrafted(leagueId);
  useEffect(() => { if (drafted && tab === "draft") setTab("players"); }, [drafted, tab]);
  const tabs = drafted ? SIDE.map((e) => (e[0] === "draft" ? PLAYERS_TAB : e)) : SIDE;
  const side = user.admin ? [...tabs, ["admin", "shield", "Admin", "var(--nav-admin)"]] : tabs;
  // Fetched ahead once the first screen is up, so these tabs open with their data already there (useGet / peek).
  useEffect(() => {
    if (!leagueId) return undefined;
    const t = setTimeout(() => ["news", "injuries", "waivers"].forEach((p) => getKeep(`/leagues/${leagueId}/season/${p}`).catch(() => {})), 1500);
    return () => clearTimeout(t);
  }, [leagueId]);
  const label = side.find(([id]) => id === tab)?.[2] || "Home";
  useEffect(() => { document.title = [label, app.leagueName].filter(Boolean).join(" · ") || "NBA Fantasy Tool"; }, [label, app.leagueName]);
  return (
    <div className="ap">
      <aside className="ap-side">
        <div className="ap-brand">
          <button className="ap-brand-icon" onClick={() => setTab("home")} aria-label="Home" title="Home" data-testid="home"><Icon name="ball" /></button>
          <LeagueSwitch app={app} />
        </div>
        <nav className="ap-nav">
          {side.map(([id, icon, label, c]) => (
            <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)} data-testid={`tab-${id}`} style={{ "--c": c }}>
              <span className="ap-tile"><Icon name={icon} /></span>{label}
            </button>
          ))}
        </nav>
        <span className="ap-gap" />
        {health && !health.ok && <span className="ap-health" data-testid="health"><Icon name="alert" /> Can't connect</span>}
        <nav className="ap-nav">
          <button className={app.settingsOpen ? "active" : ""} onClick={() => app.setSettingsOpen(true)} data-testid="tab-settings" style={{ "--c": "var(--nav-settings)" }}>
            <span className="ap-tile"><Icon name="settings" /></span>Settings
          </button>
        </nav>
      </aside>
      <main className="ap-main">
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
        {SEASON_VIEWS[tab] && <AppleSeason leagueId={leagueId} leagueName={app.leagueName} view={SEASON_VIEWS[tab]} demo={user.demo} onWeek={() => setTab("season")} />}
        </ErrorBoundary>
      </main>
      <SettingsModal app={app} user={user} />
      <TipLayer />
    </div>
  );
}

const SEEN_MS = 15000;
const SETTLE_MS = 800;   // no new matchup pick for this long: load it

function AppleSeason({ leagueId, leagueName, view, demo, onWeek }) {
  const s = useSeason(leagueId, onWeek);
  // A jump to a manager's matchup is one-off: leaving Today forgets it, so coming back shows your own, without the flash.
  useEffect(() => { if (view !== "week") { s.clearMatchup(); setOther(null); } }, [view]);
  const [focusRid, setFocusRid] = useState(null);
  const [pill, setPill] = useState(null);
  const mobile = useMobile();
  useEffect(() => {
    if (!s.cur) return undefined;
    const k = (e) => e.key === "Escape" && s.close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const [other, setOther] = useState(null);
  const backdrop = useBackdrop(s.close);
  useBackClose(!!s.cur, s.close, s.back);
  const week = s.data?.week, myRid = s.plan?.roster_id;
  // The other side on screen changes only once the pick has settled (stepping through matchups asks for nothing) and its
  // plan has arrived, so everything switches together; until then the last one stays up.
  const asked = useRef(0);   // the newest pick or lock tap: an older answer is dropped (useSeason does the same)
  useEffect(() => {
    const n = ++asked.current, rid = focusRid ?? myRid;
    if (rid == null || week == null) return undefined;
    const t = setTimeout(() => {
      if (rid === myRid) setOther(null);
      else api.get(`/leagues/${leagueId}/season/plan` + qs({ week, roster_id: rid })).then((p) => { if (n === asked.current) setOther({ week, plan: p }); }).catch(() => {});   // the next refresh asks again
    }, SETTLE_MS);
    return () => clearTimeout(t);
  }, [focusRid, myRid, week, leagueId, s.data]);
  const setLock = (sid, date, mark) => { asked.current += 1; setOther((o) => o && { ...o, plan: markLock(o.plan, sid, date, mark) }); s.setLock(sid, date, mark); };
  // Predicted locks on your own lineup that you looked at for SEEN_MS and left alone count as right: saved like your own.
  const guesses = view === "week" && s.week === null && !demo && (focusRid == null || focusRid === myRid)
    ? (s.plan?.players || []).filter((r) => r.lock_status === "guess").map((r) => `${r.sid} ${r.lock_date}`).join() : "";
  useEffect(() => {
    if (!guesses) return undefined;
    let seen = 0;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible" || (seen += 1000) < SEEN_MS) return;
      clearInterval(t);
      guesses.split(",").forEach((g) => s.setLock(...g.split(" "), "locked", true));
    }, 1000);
    return () => clearInterval(t);
  }, [guesses]);
  if (!leagueId) return <div className="panel muted" data-testid="no-league">No Sleeper league selected! Pick one in Settings.</div>;
  if (s.error && !s.data) return <div className="panel error">{s.error}</div>;
  if (!s.data || !s.plan) return (
    <div className={`ap-page ap-view-${view}`}>
      <div className="ap-top"><h1 className="ap-title">{TITLES[view]}<span>{leagueName}</span></h1></div>
      {view === "week" && <Skeleton kind="week" label="Loading your week" />}
      {view === "news" && <div className="ap-fill"><Skeleton kind="news" /></div>}
      {view === "league" && <div className="ap-scroll"><Skeleton kind="league" /></div>}
      {(view === "waivers" || view === "players") && <div className="ap-scroll"><div className="panel waivers"><Skeleton kind="waivers" /></div></div>}
    </div>
  );
  const { data, plan } = s;
  const away = focusRid != null && focusRid !== plan.roster_id;
  const shown = other && other.week === data.week ? other.plan : plan;
  const strip = <MatchupStrip leagueId={leagueId} data={data} mine={plan.roster_id} rid={focusRid ?? plan.roster_id} onPick={(rid) => { setFocusRid(rid); setPill({ rid }); }} />;
  // The strip sits in the lineup panel above the two teams. On a phone the pill joins it, above the manager's name (WeekView), instead of in the top bar.
  const managerPill = <ManagerPill data={data} rid={away ? focusRid : plan.roster_id} onPick={(rid) => { setFocusRid(rid); setPill({ rid }); }} />;
  return (
    <TeamLinkContext.Provider value={s.openTeam}>
      <div className={`ap-page ap-view-${view}`}>
        <div className="ap-top">
          <h1 className="ap-title">{TITLES[view]}<span>{leagueName}</span></h1>
          {(view === "week" || view === "league") && <WeekNav s={s} />}
          {view === "week" && managerPill}
          <Err as="span" className="small warn-text">{s.error}</Err>
          <SeasonTools s={s} leagueId={leagueId} />
        </div>
        {view === "week" && (
          <div className="ap-week">
            <section className="ap-center">
              <Widgets data={data} plan={plan} shown={shown} open={s.open} />
              <div className="ap-pair">
                <Slate data={data} s={s} rid={shown.roster_id} />
                <Calls data={data} plan={shown} />
              </div>
              <WeekView key={data.week} data={data} plan={plan} shown={shown} open={s.open} openGame={s.openGame} setLock={setLock} onShow={setFocusRid} focus={s.matchup} pill={pill} managerPill={managerPill} strip={strip} />
            </section>
          </div>
        )}
        {view === "news" && <div className="ap-fill"><NewsView leagueId={leagueId} open={s.openPid} refreshKey={s.tick} /></div>}
        {view === "league" && <div className="ap-scroll"><LeagueView data={data} leagueId={leagueId} openPid={s.openPid} openGame={s.openGame} openMatchup={s.openMatchup} Standings={AppleStandings} /></div>}
        {view === "waivers" && <div className="ap-scroll"><WaiversView leagueId={leagueId} onSelect={s.openPid} /></div>}
        {view === "players" && <div className="ap-scroll"><PlayersView leagueId={leagueId} data={data} openPid={s.openPid} /></div>}
      </div>
      {s.cur && (
        <div className="ap-sheet-wrap" {...backdrop}>
          <Dialog className="ap-sheet" label="Card" data-testid="card-sheet">
            <CardNav s={s} />
            <ErrorBoundary at={JSON.stringify([s.cur.pid, s.cur.team, s.cur.game?.game.event])}><CurrentCard s={s} leagueId={leagueId} /></ErrorBoundary>
          </Dialog>
        </div>
      )}
    </TeamLinkContext.Provider>
  );
}

/** Every matchup of the week, yours starred: one click shows it (WeekView holds the bar in place while the sections
 *  higher up change height). Each team: picture, name, manager, record, rank, score, expected FP and win chance; on a
 *  phone, the manager names only. */
function MatchupStrip({ leagueId, data, mine, rid, onPick }) {
  const mobile = useMobile();
  const odds = useGet(mobile ? null : `/leagues/${leagueId}/season/odds` + qs({ week: data.week }), { refresh: data, fallback: {} });
  const team = (id) => data.teams.find((t) => t.roster_id === id);
  const over = data.dates?.length > 0 && data.today > data.dates[data.dates.length - 1];   // as on the League tab
  return (
    <nav className="ap-matchups" aria-label="Matchups this week" data-testid="matchup-strip">
      {data.matchups.map((pair) => {
        const ids = pair.map((m) => m.roster_id), own = ids.includes(mine), on = ids.includes(rid);
        return (
          <button key={ids.join()} className={`${mobile ? "" : "lm-card"} ${on ? "on" : ""}`} aria-pressed={on} onClick={() => onPick(own ? mine : ids[0])}>
            {pair.map((m) => {
              const id = m.roster_id, t = team(id), w = odds?.[id], other = pair.find((x) => x !== m);
              if (mobile) return <span key={id} className="ap-mu-name">{id === mine && "★ "}{t?.user || t?.name || "?"}</span>;
              const result = !over || !other ? "" : (m.points || 0) > (other.points || 0) ? "won" : (m.points || 0) < (other.points || 0) ? "lost" : "";
              // The League tab's matchup row, the win chance under the score to fit six cards across.
              return t && (
                <span key={id} className={`lm-row ${result}`}>
                  <TeamName t={t} size={28} mine={id === mine} />
                  <span className="lm-score">
                    {w && Math.abs(w.expected - w.points) >= 0.005 && <span className="mu-exp-total"><Num>{fp(w.expected)}</Num></span>}
                    <strong><Num>{fp(w?.points ?? m.points ?? 0)}</Num></strong>
                    {!over && w?.win_chance != null && <span className="small muted lm-wp"><Num>{pct(w.win_chance)}</Num></span>}
                  </span>
                </span>
              );
            })}
          </button>
        );
      })}
    </nav>
  );
}

/** The two managers of the shown matchup: tap one to show their side (screens with room for one lineup only). */
function ManagerPill({ data, rid, onPick }) {
  const pair = data.matchups.find((p) => p.some((m) => m.roster_id === rid)) || [];
  const name = (id) => { const t = data.teams.find((x) => x.roster_id === id); return t ? t.user || t.name : "?"; };
  if (pair.length < 2) return null;
  return (
    <span className="ap-who" role="group" aria-label="Show this manager's side" data-testid="manager-pill">
      {pair.map((m) => <button key={m.roster_id} className={m.roster_id === rid ? "on" : ""} aria-pressed={m.roster_id === rid} onClick={() => onPick(m.roster_id)}>{name(m.roster_id)}</button>)}
    </span>
  );
}

function Widgets({ data, plan, shown, open }) {
  const nowMs = nowOf(data), next = nextCheckIn(shown || plan, nowMs);
  const p = shown || plan, wait = shown === null;
  const lockable = wait ? [] : lockableOf(p);
  const R = 34, C = 2 * Math.PI * R;
  return (
    <div className="ap-widgets" data-testid="status-tiles">
      <div className="ap-widget ap-ring-widget">
        <svg viewBox="0 0 80 80" className="ap-ring" aria-hidden="true">
          <circle cx="40" cy="40" r={R} className="trk" />
          <circle cx="40" cy="40" r={R} className="val" strokeDasharray={`${wait ? 0 : C * p.win_chance} ${C}`} transform="rotate(-90 40 40)" />
        </svg>
        <div><span className="ap-label">Win chance</span><strong className="ap-num">{wait ? <Skeleton kind="inline" /> : <Num key={p.roster_id}>{pct(p.win_chance)}</Num>}</strong></div>
      </div>
      <div className="ap-widget">
        <span className="ap-label">Next check-in</span>
        <strong className="ap-num sm"><Swap>{next ? fmt(next, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "None"}</Swap></strong>
        {next && <span className="ap-foot">in {untilText(Math.ceil((next - nowMs) / 60000))}</span>}
      </div>
      <div className="ap-widget ap-lock-widget" data-testid="lockable">
        <span className="ap-label">Lockable games{!wait && decided(p) && <span className="ap-label-note">Week is decided, sorted by points gained</span>}</span>
        {wait ? <Skeleton kind="inline" /> : !lockable.length ? <span className="ap-foot">No lock is worth making right now.</span> : (
          <Swap as="div" className="ap-locks" id={decided(p)}>
            {lockable.slice(0, 6).map((r) => {
              const e = lockEdge(r), best = r.lock_at?.[0], fpOnly = decided(p), g = lockFp(r);
              return (
                <button key={r.sid} className="ap-lock" onClick={() => open(r.sid)}>
                  <Headshot sleeperId={r.sid} name={r.name} size={30} />
                  <span className="ap-lock-main"><strong>{r.name}</strong>
                    <span>Lock {best && <><PosTag text={best.slot} /> </>}for <Num>{fp(r.x)}</Num> FP</span>
                    {fpOnly ? <span><Num>{fp(r.slot_w ?? r.w)}</Num> FP expected if you wait</span>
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
const liveWords = (x) => [x].flat().map((w, i) => (typeof w === "string" ? <Num key={i}>{w}</Num> : w));

/** The Calls list: each call says what to do in white (title, maybe a second line); grey lines under it give the numbers. */
function Calls({ data, plan }) {
  const calls = plan ? callsOf(data, plan) : [];
  return (
    <section className="panel ap-group" data-testid="calls">
      <h3>Calls</h3>
      {!plan && <div className="ap-row"><Skeleton kind="inline" /></div>}
      {plan && !calls.length && <div className="ap-row ap-empty ap-mascot-row"><pre className="ap-mascot" role="img" aria-label="Nothing to do right now">{MASCOT}</pre></div>}
      {calls.map((c) => (
        <div key={c.key} className={`ap-row ap-call ${c.tone}`} data-testid="watch-line">
          <span className="ap-call-icon"><Icon name={CALL_ICON[c.kind] || "alert"} /></span>
          <span className="ap-call-body"><strong>{liveWords(c.title)}</strong>{c.line && <strong>{liveWords(c.line)}</strong>}
            {c.sub?.map((x, i) => <span key={i} className="small muted">{liveWords(x)}</span>)}</span>
          <Swap as="span" className="ap-call-when">{c.clock ?? (!c.when || c.when === "now" ? "Now" : timeOf(c.when))}</Swap>
        </div>
      ))}
    </section>
  );
}

function flashCard(sid) {
  const el = document.querySelector(`[data-testid="mu-${sid}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  flashEl(el);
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
      <h3>Standings</h3>
      <div className="ap-st-head">{th("rank", "#")}<span>Team</span>{th("pf", "PF")}{th("pa", "PA")}{th("diff", "Diff")}{th("faab", "FAAB")}</div>
      {teams.map((t, i) => {
        const diff = t.fpts_against != null ? t.fpts - t.fpts_against : null;
        return (
          <React.Fragment key={t.roster_id}>
            <div className={`ap-st-row ${t.is_user ? "me" : ""} ${cut && standing.indexOf(t) < cut ? "in" : ""}`}>
              <b className="ap-st-rank">{standing.indexOf(t) + 1}</b>
              <button type="button" className="ap-st-team" onClick={() => onPick(t.roster_id)} title="Open this team"><TeamName t={t} size={32} rank={false} mine={t.is_user} streak /></button>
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

/** My players in a game, stacked; hovering (or tabbing to one) fans them out with their names. Clicking one jumps to his card. */
function Mine({ sids, players }) {
  const n = sids.length;
  return (
    <span className="ap-mine" style={{ "--n": n, "--ov": `min(-4px, (var(--mine-w) - ${(n * 39) / 16}rem) / ${Math.max(1, n - 1)})` }}>{sids.map((sid, i) => {
      const name = players[sid]?.name || "", go = (e) => { e.stopPropagation(); flashCard(sid); };
      return (
        <span key={sid} className="ap-face" role="button" tabIndex={0} aria-label={name} style={{ "--k": n - 1 - i }} onClick={go} onKeyDown={(e) => { if (e.key === "Enter") go(e); }}>
          <span className="ap-face-pic"><Headshot sleeperId={sid} name={name} size={39} /></span>
          <span className="ap-face-name" aria-hidden="true">{name.split(" ").slice(1).join(" ") || name}</span>
        </span>
      );
    })}</span>
  );
}

/** The day's NBA games; on a phone folded shut under its heading until tapped open. */
function Slate({ data, s, rid }) {
  const { list: matches } = useNBAMatches();
  const { date, list } = slate(data, rid);
  const mobile = useMobile();
  const [open, setOpen] = useState(false);
  const shut = mobile && !open;
  const head = <>NBA Games <span className="small muted">{list.length} games{date > data.today ? ` ${dayName(date)}` : ""}</span></>;
  return (
    <section className="panel ap-group" data-testid="slate">
      <h3>{mobile ? <button type="button" className="ap-fold" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="slate-fold">{head}<Icon name="chevron-down" className={`ap-call-more ${open ? "open" : ""}`} /></button> : head}</h3>
      {!shut && <div className="ap-games">
      {list.map((g) => (
        <div key={g.event} role="button" tabIndex={0} className={`ap-row ap-game ${g.state}`} onClick={() => s.openGame(g.sel)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) s.openGame(g.sel); }}>
          <span className="ap-teams">
            {[[g.away, g.awayScore, g.homeScore, g.awayRecord], [g.home, g.homeScore, g.awayScore, g.homeRecord]].map(([t, sc, opp, rec]) => (
              <span key={t} className={`ap-team${g.state === "post" && +sc < +opp ? " lost" : ""}`}><TeamLink abbr={t}><img src={teamLogo(t)} alt="" width={26} height={26} /></TeamLink><strong>{t}</strong>{rec && <small className="ap-rec">{rec}</small>}{g.state !== "pre" && <b><Num>{sc ?? ""}</Num></b>}{g.state === "post" && <i className="ap-win" aria-hidden="true">{+sc > +opp ? "◂" : ""}</i>}</span>
            ))}
            {g.state === "pre" && <b className="ap-vs">-</b>}
          </span>
          <Mine sids={g.mineSids || []} players={data.players} />
          <span className="ap-meta">
            <Swap as="span" className="ap-game-status" id={g.state}>{g.state === "in" ? <><i className="live-dot" />{quarters(g.detail)}</> : g.state === "post" ? "Final" : timeOf(g.tip)}</Swap>
            {g.state !== "post" && <a className="gp-watch" href={watchUrl(findMatch(matches, g.sel.game, g.sel.team))} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>▶ Watch</a>}
          </span>
        </div>
      ))}
      </div>}
      {!shut && !list.length && <div className="ap-row ap-empty small muted">No games left this week.</div>}
    </section>
  );
}
