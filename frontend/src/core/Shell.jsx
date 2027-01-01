import React, { useCallback, useEffect, useState } from "react";
import useBackClose from "./useBackClose.js";
import { api } from "../api.js";


export const SEASON_VIEWS = { season: "week", news: "news", standings: "league", waivers: "waivers", players: "players" };
/** Each tab's address (the server serves the app at these: backend app/main.py TAB_PATHS). Settings is a popup, no address. */
const PATHS = { home: "/home", season: "/today", standings: "/league", news: "/news", waivers: "/waivers", draft: "/draft", players: "/research", admin: "/admin" };
const tabAt = (path) => Object.keys(PATHS).find((t) => PATHS[t] === path.replace(/\/+$/, ""));

/** The tab the page opens on: the one in the address, else the last one used. */
export function startingTab() {
  const at = tabAt(window.location.pathname);
  if (at) return at;
  const t = localStorage.getItem("da.tab");
  const connected = !!localStorage.getItem("da.league");
  if (!t || t === "home") return connected ? "standings" : "home";
  return ["settings", "data", "league"].includes(t) ? "home" : t;
}

export function useAppState() {
  const [tab, setTab] = useState(startingTab);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const goTab = (t) => (t === "settings" ? setSettingsOpen(true) : setTab(t));
  useEffect(() => {
    if (!settingsOpen) return undefined;
    const k = (e) => e.key === "Escape" && setSettingsOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [settingsOpen]);
  useBackClose(settingsOpen, () => setSettingsOpen(false));
  const [leagueId, setLeagueIdState] = useState(() => localStorage.getItem("da.league") || "");
  const [health, setHealth] = useState(null);

  const setLeagueId = useCallback((id) => {
    setLeagueIdState(id || "");
    if (id) localStorage.setItem("da.league", id);
    else localStorage.removeItem("da.league");
  }, []);

  // The tab lives in the address: a tab change is a history entry (Back goes to the previous tab), the first one at "/"
  // just rewrites the address; Back / Forward set the tab from it.
  const first = React.useRef(true);
  useEffect(() => {
    localStorage.setItem("da.tab", tab);
    const path = PATHS[tab];
    if (path && window.location.pathname !== path) window.history[first.current ? "replaceState" : "pushState"](null, "", path + window.location.search + window.location.hash);
    first.current = false;
  }, [tab]);
  useEffect(() => {
    const back = () => { const t = tabAt(window.location.pathname); if (t) setTab(t); };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const [leagueName, setLeagueName] = useState("");
  const [leaguesReady, setLeaguesReady] = useState(false);
  // The chosen league is per browser (localStorage), the leagues are per account: on a new device (or after
  // switching accounts) pick one of the account's own leagues, a Sleeper one first, instead of the import form.
  useEffect(() => {
    api.get("/leagues").then((ls) => {
      const cur = ls.find((l) => l.league_id === leagueId);
      if (!cur && ls.length) {
        setLeagueId((ls.find((l) => l.league_id.startsWith("sleeper-")) || ls[0]).league_id);
        if (tab === "home") setTab("standings");
        return;
      }
      if (!cur && leagueId) setLeagueId("");
      setLeagueName(cur?.name || "");
      setLeaguesReady(true);
    }).catch(() => setLeaguesReady(true));
  }, [leagueId, tab]);



  const refreshHealth = useCallback(() => {
    api.get("/health").then(setHealth).catch(() => setHealth({ ok: false }));
  }, []);

  useEffect(() => {
    refreshHealth();
    const t = setInterval(refreshHealth, 15000);
    return () => clearInterval(t);
  }, [refreshHealth]);

  return { tab, setTab, goTab, settingsOpen, setSettingsOpen, leagueId, setLeagueId, leagueName, leaguesReady, health, refreshHealth };
}

/** Ask for the account's email again, then delete the account and everything kept for it, and go back to sign-in. */
export async function deleteAccount() {
  const typed = window.prompt("This deletes your account, your leagues and their saved data for good. Type your email to confirm:");
  if (!typed) return;
  try {
    await api.post("/auth/delete", { email: typed });
    try { localStorage.removeItem("da.league"); localStorage.removeItem("da.recent"); } catch { /* storage blocked */ }
    window.location.reload();
  } catch (e) {
    window.alert(e.message);
  }
}
