import React, { useCallback, useEffect, useState } from "react";
import { Title } from "./Title.jsx";
import Dialog from "./Dialog.jsx";
import useBackClose from "./useBackClose.js";
import { api } from "../api.js";
import LeaguePage from "./LeaguePage.jsx";
import NotifyPage from "./NotifyPage.jsx";
import WidgetLink from "./WidgetLink.jsx";
import Icon from "./Icon.jsx";
import { SettingsSearchBox, useSettingsSearch } from "./SettingsSearch.jsx";
import { About } from "./Policies.jsx";
import { signOut } from "./Auth.jsx";
import ThemePicker from "./ThemePicker.jsx";
import { setUiPref, useUiPref } from "./uiPrefs.js";
import TimeZonePicker from "./TimeZone.jsx";
import useBackdrop from "./useBackdrop.js";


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

export function SettingsModal({ app, user }) {
  const close = () => app.setSettingsOpen(false);
  const backdrop = useBackdrop(close);
  useBackClose(app.settingsOpen, close);
  const nicks = useUiPref("nicknames");
  const sections = {
    account: "Account", appearance: "Appearance", timezone: "Time zone",
    ...(user.telegram && { notify: "Notifications" }),
    ...(!user.demo && app.leagueId && { widget: "Phone widget" }),
    ...(!user.demo && { league: "League" }),
  };
  const search = useSettingsSearch({ sections, user, leagueId: app.leagueId, open: app.settingsOpen });
  if (!app.settingsOpen) return null;
  return (
    <div className="modal-backdrop" {...backdrop} data-testid="settings-modal">
      <Dialog className="modal settings-modal" label="Settings">
        <header className="settings-head"><h2>Settings</h2><SettingsSearchBox search={search} /><button className="small settings-close" onClick={close} aria-label="Close settings" data-testid="settings-close"><Icon name="x" /></button></header>
      <div className="panel section-card" data-setting="account" data-testid="section-account"><Title>Account</Title>
        <p className="settings-account">{user.demo ? "You're in the demo" : <span>Signed in as <strong>{user.email}</strong></span>}
          <button className="small" onClick={signOut} data-setting="sign-out" data-testid="sign-out"><Icon name="log-out" /> {user.demo ? "Exit demo" : "Sign out"}</button></p>
        {user.kind !== "owner" && !user.demo && <p className="settings-account small muted">Deleting your account removes your leagues, settings and sign-in history for good. Backups are gone 14 days later.
          <button className="small danger" onClick={deleteAccount} data-setting="delete-account" data-testid="delete-account">Delete account</button></p>}
        <About />
      </div>
      <div className="panel section-card" data-setting="appearance" data-testid="section-appearance"><Title>Appearance</Title>
        <ThemePicker />
        <label className="inline" data-setting="nicknames"><input type="checkbox" checked={nicks} onChange={(e) => setUiPref("nicknames", e.target.checked)} data-testid="nicks" /> Player nicknames</label>
      </div>
      <div className="panel section-card" data-setting="timezone" data-testid="section-timezone"><Title>Time zone</Title>
        <TimeZonePicker />
      </div>
      {user.telegram && <div className="panel section-card" data-setting="notify" data-testid="section-notify"><Title>Notifications</Title>
        <NotifyPage />
      </div>}
      {!user.demo && app.leagueId && <div className="panel section-card" data-setting="widget" data-testid="section-widget"><Title>Phone widget</Title>
        <WidgetLink leagueId={app.leagueId} />
      </div>}
      {!user.demo && <div className="panel section-card" data-setting="league" data-testid="section-league"><Title>League</Title>
        <LeaguePage leagueId={app.leagueId} setLeagueId={app.setLeagueId} />
      </div>}
      </Dialog>
    </div>
  );
}
