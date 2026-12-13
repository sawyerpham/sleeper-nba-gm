import React, { useRef, useState } from "react";
import { api } from "../api.js";
import TeamMap from "./TeamMap.jsx";
import { Err, Swap, shake } from "./motion.jsx";

const APPLY = ["name", "scoring", "roster_slots", "budget", "num_managers", "keepers", "waivers"];   // budget before num_managers: new managers get it
const sleeperId = (text) => (String(text).match(/\d{12,}/) || [])[0] || null;
// Sleeper scoring the app can't count, in words (anything else unknown is listed by its Sleeper key).
const UNSCORED = { dd: "double-doubles", qd: "quadruple-doubles", min: "minutes", tech: "technical fouls", tf: "technical fouls",
  flagrant: "flagrant fouls", ff: "flagrant fouls", ejection: "ejections" };
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

/** Home: the team map; plus, until a league is connected, the import: a Sleeper username finds that user's NBA leagues
 *  this season to pick from (or a pasted league ID / link). */
export default function HomePage({ leagueId, setLeagueId, setTab }) {
  const [username, setUsername] = useState("");
  const [league, setLeague] = useState("");
  const [found, setFound] = useState(null);   // {user_id, leagues}: the username's leagues
  const [paste, setPaste] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const userRef = useRef(null), leagueRef = useRef(null);
  const [warn, setWarn] = useState(null);   // {id, list}: scoring the app can't count, shown before opening the league

  const find = async () => {
    const name = username.trim();
    if (!name) return;
    setBusy(true); setError(""); setFound(null);
    try {
      const r = await api.get(`/leagues/sleeper/find?username=${encodeURIComponent(name)}`);
      setFound(r);
      if (!r.leagues.length) setPaste(true);
    } catch (e) {
      setError(/not found|No Sleeper user|422/i.test(e.message) ? `No Sleeper user named "${name}". Check the spelling, or paste your league link.` : e.message);
    } finally {
      setBusy(false);
    }
  };

  const connect = async (sid = sleeperId(league), userId = found?.user_id) => {
    if (!sid) shake(leagueRef.current);   // the same message twice in a row wouldn't shake it again
    if (!sid) return setError("Paste your Sleeper league ID or its link (the long number in sleeper.com/leagues/…).");
    setBusy(true); setError("");
    const want = `sleeper-${sid}`;
    try {
      let fresh = true, id;
      try {
        id = (await api.post("/leagues", { league_id: want, name: `Sleeper ${sid}`, timezone: browserZone() })).league.league_id;
      } catch (e) {
        if (!/already exists/.test(e.message)) throw e;
        fresh = false;
        // Already added: the server may have suffixed the id (-u<user id>) when someone else had it first.
        id = (await api.get("/leagues")).find((l) => l.league_id === want || l.league_id.startsWith(`${want}-u`))?.league_id || want;
      }
      const map = (await api.post(`/leagues/${id}/sleeper/preview`, { sleeper_league_id: sid })).scoring_map;
      const unscored = [...new Set([...Object.keys(map.unsupported_nonzero || {}), ...(map.unknown_keys || [])].map((k) => UNSCORED[k] || k))];
      await api.post(`/leagues/${id}/sleeper/apply`, { sleeper_league_id: sid, apply: fresh ? APPLY : APPLY.filter((f) => f !== "num_managers") });
      try { await api.post(`/leagues/${id}/sleeper/sync`); } catch { /* managers load on the next sync */ }
      // The name is a display name (what the league's users list has) or a username (looked up on Sleeper).
      const managers = await api.get(`/leagues/${id}/managers`), name = username.trim();
      let me = (userId && managers.find((m) => m.sleeper_user_id === userId)) || managers.find((m) => m.name.toLowerCase() === name.toLowerCase());
      if (!me && /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,39}$/.test(name)) {
        const hit = (await api.get(`/leagues/${id}/sleeper/user?name=${encodeURIComponent(name)}`)).manager_id;
        me = managers.find((m) => m.manager_id === hit);
      }
      if (!me) return setError(`No manager "${name}" in that league. Use your Sleeper username or display name.`);
      if (!me.is_user) await api.patch(`/leagues/${id}/managers/${me.manager_id}`, { is_user: true });
      if (unscored.length) return setWarn({ id, list: unscored });
      setLeagueId(id);
      setTab("standings");
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const go = (e) => e.key === "Enter" && !busy && username.trim() && (paste ? league.trim() && connect() : find());
  return (
    <div className="home" data-testid="home-page">
      {!leagueId && (
        <div className="home-import" data-testid="home-import-form">
          <input ref={userRef} type="text" value={username} onChange={(e) => { setUsername(e.target.value); setFound(null); }} onKeyDown={go}
            placeholder="Sleeper username" aria-label="Sleeper username" autoComplete="username" data-testid="home-username" />
          {paste && <input ref={leagueRef} type="text" value={league} onChange={(e) => setLeague(e.target.value)} onKeyDown={go}
            placeholder="Sleeper league ID or link" aria-label="Sleeper league ID or link" data-testid="home-league" />}
          {paste
            ? <button className="primary" onClick={() => connect()} disabled={busy || !username.trim() || !league.trim()} data-testid="home-import"><Swap>{busy ? "Importing…" : "Connect"}</Swap></button>
            : <button className="primary" onClick={find} disabled={busy || !username.trim()} data-testid="home-find"><Swap>{busy ? "Looking…" : "Find my leagues"}</Swap></button>}
          {found?.leagues.length > 0 && (
            <div className="home-leagues" data-testid="home-leagues">
              <span className="small muted">Pick your league</span>
              {found.leagues.map((l) => (
                <button key={l.league_id} disabled={busy} onClick={() => connect(l.league_id, found.user_id)} data-testid={`home-league-${l.league_id}`}>
                  <strong>{l.name || `League ${l.league_id}`}</strong><span className="small muted">{l.teams} teams{l.status === "in_season" ? ", in season" : ""}</span>
                </button>
              ))}
            </div>
          )}
          {found && !found.leagues.length && <div className="small muted home-note">No NBA leagues this season for {username.trim()}. Paste your league link instead.</div>}
          <button className="link small home-paste" onClick={() => setPaste(!paste)} data-testid="home-paste-toggle">
            {paste ? "Find my leagues by username instead" : "Or paste a league ID or link"}</button>
          <Err field={paste && !/^No (manager|Sleeper user)/.test(error) ? leagueRef : userRef}>{error}</Err>
          {warn && (
            <div className="home-warn" role="alert" data-testid="home-scoring-warn">
              <span>Your league also scores <strong>{warn.list.join(", ")}</strong>, which this app can't count yet, so its fantasy points will be a little off.</span>
              <button className="primary" onClick={() => { setLeagueId(warn.id); setTab("standings"); }} data-testid="home-open-anyway">Open league</button>
            </div>
          )}
        </div>
      )}
      <TeamMap />
    </div>
  );
}
