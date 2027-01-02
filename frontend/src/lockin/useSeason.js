import { useCallback, useEffect, useRef, useState } from "react";
import { api, getKeep, peek, qs } from "../api.js";

const REFRESH_MS = 60000, FIRST_PULSE_MS = 5000;

const weekUrl = (id, week) => `/leagues/${id}/season/week` + qs({ week });
const planUrl = (id, week) => `/leagues/${id}/season/plan` + qs({ week });

export default function useSeason(leagueId, onWeek, onResearch) {
  const [week, setWeek] = useState(null);
  const [matchup, setMatchup] = useState(null);
  // The last week and lineup of this visit show at once while fresh ones load; or the ones asked for before the app was up.
  const [data, setData] = useState(() => (leagueId && peek(weekUrl(leagueId, null))) || null);
  const [plan, setPlan] = useState(() => (leagueId && peek(planUrl(leagueId, null))) || null);
  const [error, setError] = useState("");
  const [research, setResearch] = useState({ year: null, free: false, asked: 0 });
  const [nav, setNav] = useState({ stack: [], i: -1 });

  // asked: the newest load; the answer to an older one is dropped.
  const asked = useRef(0), loadedAt = useRef(0);

  const first = useRef(true);
  const load = useCallback(() => {
    if (!leagueId) return undefined;
    loadedAt.current = Date.now();
    const n = ++asked.current, stale = () => n !== asked.current, early = first.current && week === null;
    first.current = false;
    return Promise.all([getKeep(weekUrl(leagueId, week), early), getKeep(planUrl(leagueId, week), early)])
      .then(([w, p]) => { if (stale()) return; setData(w); setPlan(p); setError(""); })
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
  }, [load, leagueId]);

  const gameKey = (g) => g && (g.game.event || `${g.game.date}-${g.team}`);
  const go = (entry) => setNav(({ stack, i }) => {
    const same = (a, b) => (a?.pid && a.pid === b.pid) || (a?.game && gameKey(a.game) === gameKey(b.game)) || (a?.team && a.team === b.team)
      || (a?.draft && a.draft.year === b.draft?.year && a.draft.pid === b.draft?.pid);
    return same(stack[i], entry) ? { stack, i } : { stack: [...stack.slice(0, i + 1), entry], i: i + 1 };
  });
  // The open card's view (a profile's tab, its game log's season), kept in its history entry so Back returns to it.
  const setView = (patch) => setNav(({ stack, i }) => ({ stack: stack.map((e, k) => (k === i ? { ...e, view: { ...e.view, ...patch } } : e)), i }));
  const close = () => setNav({ stack: [], i: -1 });
  const cur = nav.stack[nav.i] || null;
  const openPid = (pid) => (pid ? go({ pid }) : close());
  const open = (sid) => { const pid = data?.players[sid]?.player_id; if (pid) go({ pid }); };

  const openMatchup = (rid, sid) => { setWeek(null); setMatchup({ rid, sid }); close(); onWeek?.(); };   // sid: highlight that player, else the whole side

  const forgetResearch = () => setResearch((r) => ({ ...r, year: null, free: false }));
  const openResearch = (view, { year = null, free = false }) => {
    setResearch(({ asked: n }) => ({ year, free, asked: n + 1 }));
    close();
    onResearch?.();
    try { localStorage.setItem("da.playersView", view); } catch { return; }
  };

  return {
    // Another week forgets a jump to a manager's matchup, or that week's Today flashes their side again.
    week, setWeek: (w) => { setMatchup(null); setWeek(w); }, data, plan, error, matchup, openMatchup, clearMatchup: () => setMatchup(null),
    cur, go, close, openPid, open, setView, openTeam: (abbr) => go({ team: abbr }), openGame: (g) => go({ game: g }),
    openDraft: (year, pid) => go({ draft: { year: Number(year), pid } }), research, forgetResearch,
    openResearchDraft: (year) => openResearch("drafts", { year }), openFreeAgents: () => openResearch("players", { free: true }),
    back: nav.i > 0 ? () => setNav((n) => ({ ...n, i: n.i - 1 })) : null,
    forward: nav.i < nav.stack.length - 1 ? () => setNav((n) => ({ ...n, i: n.i + 1 })) : null,
  };
}
