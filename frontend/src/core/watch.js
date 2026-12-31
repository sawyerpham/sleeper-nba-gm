import { useEffect, useSyncExternalStore } from "react";
import { api } from "../api.js";

const listeners = new Set();
const cache = {};
const loading = new Set();
const NONE = [];
let latest = 0;
const set = (leagueId, ids) => { cache[leagueId] = ids; listeners.forEach((cb) => cb()); };

export function useWatch(leagueId) {
  const watched = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => cache[leagueId] || NONE);
  useEffect(() => {
    if (!leagueId || cache[leagueId] || loading.has(leagueId)) return;
    loading.add(leagueId);
    api.get(`/leagues/${leagueId}/season/watch`).then((r) => set(leagueId, r.watched)).catch(() => {}).finally(() => loading.delete(leagueId));
  }, [leagueId]);
  const toggle = (pid) => {
    const before = watched, on = !before.includes(pid), turn = (latest += 1);
    const settle = (ids) => { if (turn === latest) set(leagueId, ids); };
    set(leagueId, on ? [...before, pid] : before.filter((id) => id !== pid));
    return api.post(`/leagues/${leagueId}/season/watch`, { player_id: pid, watched: on }).then((r) => settle(r.watched)).catch(() => settle(before));
  };
  return [watched, toggle];
}
