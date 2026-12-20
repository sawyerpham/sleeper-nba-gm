import { useCallback, useEffect, useRef, useState } from "react";
import { api, getKeep, peek, qs } from "../api.js";
import { markLock } from "./markLock.js";
import { setZone } from "./tz.js";

const REFRESH_MS = 60000, FIRST_PULSE_MS = 5000;

const weekUrl = (id, week) => `/leagues/${id}/season/week` + qs({ week });
const planUrl = (id, week) => `/leagues/${id}/season/plan` + qs({ week });

export default function useSeason(leagueId, onWeek) {
  const [week, setWeek] = useState(null);
  const [matchup, setMatchup] = useState(null);
  // The last week and lineup of this visit show at once while fresh ones load; or the ones asked for before the app was up.
  const [data, setData] = useState(() => { const d = leagueId && peek(weekUrl(leagueId, null)); if (d) setZone(d.tz); return d || null; });
  const [plan, setPlan] = useState(() => (leagueId && peek(planUrl(leagueId, null))) || null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [nav, setNav] = useState({ stack: [], i: -1 });

  // asked: the newest load or lock tap; saving: lock taps not saved yet. An answer asked for before either is dropped, so
  // a refresh already under way can't flip a padlock back.
  const asked = useRef(0), saving = useRef(0), queue = useRef(Promise.resolve()), loadedAt = useRef(0);

  const first = useRef(true);
  const load = useCallback(() => {
    if (!leagueId) return undefined;
    loadedAt.current = Date.now();
    const n = ++asked.current, stale = () => n !== asked.current || saving.current > 0, early = first.current && week === null;
    first.current = false;
    return Promise.all([getKeep(weekUrl(leagueId, week), early), getKeep(planUrl(leagueId, week), early)])
      .then(([w, p]) => { if (stale()) return; setZone(w.tz); setData(w); setPlan(p); setError(""); })
      .catch((e) => { if (!stale()) setError(e.message); });
  }, [leagueId, week]);
  useEffect(() => {
    load();
    if (!leagueId) return undefined;
    // While the page is on screen: a tiny "anything new on Sleeper?" as often as the server allows (next_s), and the week
    // itself when something changed, or after a minute anyway (game clocks, injuries). One at a time, however slow.
    let t, version, over = false;
    const pulse = async () => {
      let wait = FIRST_PULSE_MS;
      if (document.visibilityState === "visible") {
        try {
          const p = await api.get(`/leagues/${leagueId}/season/pulse`);
          if (over) return;
          wait = p.next_s * 1000;
          const changed = p.version !== version;
          version = p.version;
          if (changed || Date.now() - loadedAt.current >= REFRESH_MS) await load();
        } catch { wait = 15000; if (!over && Date.now() - loadedAt.current >= REFRESH_MS) await load(); }
      }
      if (!over) t = setTimeout(pulse, wait);
    };
    t = setTimeout(pulse, FIRST_PULSE_MS);
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    return () => { over = true; clearTimeout(t); document.removeEventListener("visibilitychange", back); };
  }, [load, tick, leagueId]);

  const sync = () => {
    setSyncing(true);
    api.post(`/leagues/${leagueId}/season/sync`, {}).then(() => setTick((t) => t + 1)).catch((e) => setError(e.message)).finally(() => setSyncing(false));
  };
  // Shown at once, saved one at a time in tap order, then the numbers reload (after a failed save too: the padlock goes back).
  // auto: a predicted lock seen and left alone; the server keeps any answer already there.
  const setLock = (sid, gameDate, mark, auto = false) => {
    asked.current += 1;
    saving.current += 1;
    if (!auto) setPlan((p) => markLock(p, sid, gameDate, mark));
    queue.current = queue.current.then(() => api.post(`/leagues/${leagueId}/season/locks`, { week: data.week, sleeper_id: sid, game_date: gameDate, mark, auto }))
      .catch((e) => setError(e.message)).finally(() => { saving.current -= 1; if (!saving.current) setTick((t) => t + 1); });
  };

  const gameKey = (g) => g && (g.game.event || `${g.game.date}-${g.team}`);
  const go = (entry) => setNav(({ stack, i }) => {
    const same = (a, b) => (a?.pid && a.pid === b.pid) || (a?.game && gameKey(a.game) === gameKey(b.game)) || (a?.team && a.team === b.team);
    return same(stack[i], entry) ? { stack, i } : { stack: [...stack.slice(0, i + 1), entry], i: i + 1 };
  });
  // The open card's view (a profile's tab, its game log's season), kept in its history entry so Back returns to it.
  const setView = (patch) => setNav(({ stack, i }) => ({ stack: stack.map((e, k) => (k === i ? { ...e, view: { ...e.view, ...patch } } : e)), i }));
  const close = () => setNav({ stack: [], i: -1 });
  const cur = nav.stack[nav.i] || null;
  const openPid = (pid) => (pid ? go({ pid }) : close());
  const open = (sid) => { const pid = data?.players[sid]?.player_id; if (pid) go({ pid }); };

  const openMatchup = (rid, sid) => { setWeek(null); setMatchup({ rid, sid }); close(); onWeek?.(); };   // sid: highlight that player, else the whole side

  return {
    // Another week forgets a jump to a manager's matchup, or that week's Today flashes their side again.
    week, setWeek: (w) => { setMatchup(null); setWeek(w); }, data, plan, error, tick, syncing, sync, setLock, matchup, openMatchup, clearMatchup: () => setMatchup(null),
    cur, go, close, openPid, open, setView, openTeam: (abbr) => go({ team: abbr }), openGame: (g) => go({ game: g }),
    back: nav.i > 0 ? () => setNav((n) => ({ ...n, i: n.i - 1 })) : null,
    forward: nav.i < nav.stack.length - 1 ? () => setNav((n) => ({ ...n, i: n.i + 1 })) : null,
  };
}
