import { useState } from "react";
import { signOut } from "./Auth.jsx";
import Dialog from "./Dialog.jsx";
import Icon from "./Icon.jsx";
import LeaguePage from "./LeaguePage.jsx";
import NotifyPage from "./NotifyPage.jsx";
import { About } from "./Policies.jsx";
import { deleteAccount } from "./Shell.jsx";
import { SettingsSearchBox, useSettingsSearch } from "./SettingsSearch.jsx";
import ThemePicker from "./ThemePicker.jsx";
import TimeZonePicker from "./TimeZone.jsx";
import WidgetLink from "./WidgetLink.jsx";
import { setUiPref, useUiPref } from "./uiPrefs.js";
import useBackdrop from "./useBackdrop.js";

export default function Settings({ app, user }) {
  const close = () => app.setSettingsOpen(false), backdrop = useBackdrop(close);
  const nicks = useUiPref("nicknames");
  const [at, setAt] = useState("appearance");
  const parts = [
    ["appearance", "Appearance", <><ThemePicker />
      <label className="sb-check" data-setting="nicknames"><input type="checkbox" checked={nicks} onChange={(e) => setUiPref("nicknames", e.target.checked)} data-testid="nicks" />Show player nicknames</label></>],
    ["timezone", "Time zone", <TimeZonePicker />],
    user.telegram && ["notify", "Notifications", <NotifyPage />],
    !user.demo && ["league", "Leagues", <LeaguePage leagueId={app.leagueId} setLeagueId={app.setLeagueId} />],
    !user.demo && app.leagueId && ["widget", "Phone widget", <WidgetLink leagueId={app.leagueId} />],
    ["account", "Account", <><p>{user.demo ? "You're in the demo." : <>Signed in as <strong>{user.email}</strong></>}</p>
      <button type="button" onClick={signOut} data-setting="sign-out" data-testid="sign-out">{user.demo ? "Exit demo" : "Sign out"}</button>
      {user.kind !== "owner" && !user.demo && <div className="sb-danger"><p>Deleting your account removes your leagues, settings and sign-in history for good. Backups are gone 14 days later.</p><button type="button" className="danger" onClick={deleteAccount} data-setting="delete-account" data-testid="delete-account">Delete account</button></div>}<About /></>],
  ].filter(Boolean);
  const search = useSettingsSearch({ sections: Object.fromEntries(parts), user, leagueId: app.leagueId, open: app.settingsOpen, openSection: setAt });
  if (!app.settingsOpen) return null;
  const [id, title, body] = parts.find(([k]) => k === at) || parts[0];
  return (
    <div className="settings-veil" {...backdrop} data-testid="settings-modal">
      <Dialog className="sb-settings" label="Settings">
        <nav aria-label="Settings"><h2>Settings</h2>{parts.map(([k, l]) => <button key={k} type="button" aria-current={k === id || undefined} onClick={() => setAt(k)} data-testid={`settings-${k}`}>{l}</button>)}</nav>
        <section data-setting={id} data-testid={`section-${id}`}><header><h3>{title}</h3><SettingsSearchBox search={search} /><button type="button" className="sb-icon-btn" onClick={close} aria-label="Close settings" data-testid="settings-close"><Icon name="x" /></button></header><div className="sb-old">{body}</div></section>
      </Dialog>
    </div>
  );
}
