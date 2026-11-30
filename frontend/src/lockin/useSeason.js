import { useCallback, useEffect, useState } from "react";
import { api, qs } from "../api.js";
import { setZone } from "./tz.js";

const REFRESH_MS = 60000;

export default function useSeason(leagueId, onWeek) {
  const [week, setWeek] = useState(null);
  const [matchup, setMatchup] = useState(null);
  const [data, setData] = useState(null);
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [nav, setNav] = useState({ stack: [], i: -1 });

  const load = useCallback(() => {
    if (!leagueId) return;
    Promise.all([api.get(`/leagues/${leagueId}/season/week` + qs({ week })), api.get(`/leagues/${leagueId}/season/plan` + qs({ week }))])
      .then(([w, p]) => { setZone(w.tz); setData(w); setPlan(p); setError(""); })
      .catch((e) => setError(e.message));
  }, [leagueId, week]);
  useEffect(() => {
    load();
    const t = setInterval(load, REFRESH_MS);
    const back = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", back);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", back); };
  }, [load, tick]);

  const sync = () => {
    setSyncing(true);
    api.post(`/leagues/${leagueId}/season/sync`, {}).then(() => setTick((t) => t + 1)).catch((e) => setError(e.message)).finally(() => setSyncing(false));
  };
  const setLock = (sid, gameDate) => api.post(`/leagues/${leagueId}/season/locks`, { week: data.week, sleeper_id: sid, game_date: gameDate })
    .then(() => setTick((t) => t + 1)).catch((e) => setError(e.message));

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

  const openMatchup = (rid) => { setWeek(null); setMatchup({ rid }); close(); onWeek?.(); };

  return {
    week, setWeek, data, plan, error, tick, syncing, sync, setLock, matchup, openMatchup, clearMatchup: () => setMatchup(null),
    cur, go, close, openPid, open, setView, openTeam: (abbr) => go({ team: abbr }), openGame: (g) => go({ game: g }),
    back: nav.i > 0 ? () => setNav((n) => ({ ...n, i: n.i - 1 })) : null,
    forward: nav.i < nav.stack.length - 1 ? () => setNav((n) => ({ ...n, i: n.i + 1 })) : null,
  };
}
