import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Title } from "./Title.jsx";
import Skeleton from "./Skeleton.jsx";
import { api } from "../api.js";
import SleeperSync from "./SleeperSync.jsx";
import SettingsPage from "./SettingsPage.jsx";
import PlayerSearch from "./PlayerSearch.jsx";
import useSaveShortcut from "../useSaveShortcut.js";
import { Err } from "./motion.jsx";

const PACES = ["early", "even", "late"];

function ManagersEditor({ leagueId, managers, draftStatus, reload }) {
  const [rows, setRows] = useState(managers);
  const [msg, setMsg] = useState("");
  const [names, setNames] = useState("");
  const [allBudget, setAllBudget] = useState("");
  const [allPace, setAllPace] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setRows(managers), [managers]);

  const dirty = useMemo(() => JSON.stringify(rows) !== JSON.stringify(managers), [rows, managers]);
  const update = (i, patch) => setRows((rs) => rs.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  const patchBody = (m) => ({ name: m.name, is_user: m.is_user, budget_total: Number(m.budget_total), behavior: m.behavior });

  const saveRow = async (m) => {
    setMsg("");
    try {
      await api.patch(`/leagues/${leagueId}/managers/${m.manager_id}`, patchBody(m));
      setMsg(`Saved ${m.name}`);
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };

  const saveAll = useCallback(async () => {
    if (!dirty || busy) return;
    setMsg(""); setBusy(true);
    try {
      if (draftStatus === "setup") {
        await api.put(`/leagues/${leagueId}/managers`, rows.map((m) => ({ ...m, budget_total: Number(m.budget_total) })));
      } else {
        for (const m of rows) await api.patch(`/leagues/${leagueId}/managers/${m.manager_id}`, patchBody(m));
      }
      setMsg(`Saved all ${rows.length} managers`);
      reload();
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  }, [dirty, busy, draftStatus, leagueId, rows, reload]);
  useSaveShortcut(saveAll);

  const applyNames = () => {
    const list = names.split(/\r?\n|,|;/).map((s) => s.trim()).filter(Boolean);
    if (!list.length) return;
    setRows((rs) => rs.map((m, i) => (list[i] ? { ...m, name: list[i] } : m)));
    setNames("");
  };
  const applyAll = () => {
    setRows((rs) => rs.map((m) => ({
      ...m,
      budget_total: allBudget !== "" ? Number(allBudget) : m.budget_total,
      behavior: allPace ? { ...m.behavior, spend_pace: allPace } : m.behavior,
    })));
  };

  const setCount = async (n) => {
    setMsg("");
    const budget = rows[0]?.budget_total ?? 200;
    const next = Array.from({ length: n }, (_, i) => rows[i] || {
      manager_id: `m${i + 1}`, name: `Manager ${i + 1}`, is_user: false, budget_total: budget,
      behavior: { spend_pace: "even", aggression: 1.0 },
    });
    if (!next.some((m) => m.is_user)) next[0].is_user = true;
    try {
      await api.put(`/leagues/${leagueId}/managers`, next);
      setMsg(`Now ${n} managers`);
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };

  return (
    <div className="panel" data-setting="managers" data-testid="managers-section">
      <Title>Managers ({rows.length})</Title>
      <div className="grid2" style={{ marginBottom: 8 }}>
        <div>
          <div className="small muted">Paste names, one per line (or comma-separated), in the order below:</div>
          <textarea rows="3" style={{ width: "100%" }} value={names} onChange={(e) => setNames(e.target.value)} placeholder={"Bob\nTimmy\nOwen\n…"} data-testid="bulk-names" />
          <button onClick={applyNames} disabled={!names.trim()} data-testid="bulk-names-apply">Apply names</button>
        </div>
        <div data-setting="managers-bulk">
          <div className="small muted">Set every manager at once:</div>
          <div className="row">
            <label className="inline">budget $<input type="number" value={allBudget} onChange={(e) => setAllBudget(e.target.value)} placeholder="200" data-testid="bulk-budget" /></label>
            <label className="inline">pace <select value={allPace} onChange={(e) => setAllPace(e.target.value)} data-testid="bulk-pace"><option value="">(keep)</option>{PACES.map((p) => <option key={p}>{p}</option>)}</select></label>
            <button onClick={applyAll} disabled={allBudget === "" && !allPace} data-testid="bulk-apply">Apply to all</button>
          </div>
          {draftStatus === "setup" && (
            <div className="row small" style={{ marginTop: 6 }}>
              Number of managers: <input type="number" min="2" max="30" defaultValue={rows.length} data-testid="manager-count"
                onBlur={(e) => Number(e.target.value) !== rows.length && setCount(Number(e.target.value))} />
              <span className="muted">(only before the draft starts)</span>
            </div>
          )}
        </div>
      </div>
      <table data-setting="managers-table">
        <thead><tr><th>Name</th><th>You</th><th>Budget</th><th>Spend pace</th><th>Aggression</th><th></th></tr></thead>
        <tbody>
          {rows.map((m, i) => (
            <tr key={m.manager_id} data-testid={`manager-row-${m.manager_id}`}>
              <td><input type="text" value={m.name} onChange={(e) => update(i, { name: e.target.value })} /></td>
              <td><input type="radio" name="is_user" checked={!!m.is_user} onChange={() => setRows(rows.map((x, j) => ({ ...x, is_user: j === i })))} /></td>
              <td><input type="number" value={m.budget_total} onChange={(e) => update(i, { budget_total: e.target.value })} /></td>
              <td>
                <select value={m.behavior?.spend_pace || "even"} onChange={(e) => update(i, { behavior: { ...m.behavior, spend_pace: e.target.value } })}>
                  {PACES.map((p) => <option key={p}>{p}</option>)}
                </select>
              </td>
              <td><input type="number" step="0.1" value={m.behavior?.aggression ?? 1} onChange={(e) => update(i, { behavior: { ...m.behavior, aggression: Number(e.target.value) } })} /></td>
              <td><button onClick={() => saveRow(m)}>Save</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row sticky-bar">
        <button className="primary" onClick={saveAll} disabled={!dirty || busy} data-testid="managers-save-all">Save all (Ctrl+S)</button>
        {dirty && <span className="badge dirty">unsaved changes</span>}
        {msg && <span className="small">{msg}</span>}
      </div>
    </div>
  );
}

function KeeperHistoryEditor({ leagueId, history, managers, reload }) {
  const [rows, setRows] = useState(history);
  const [msg, setMsg] = useState("");
  const [season, setSeason] = useState("2025-26");
  useEffect(() => setRows(history), [history]);
  const dirty = JSON.stringify(rows) !== JSON.stringify(history);
  const update = (i, patch) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const blank = (managerId) => ({ season, manager_id: managerId, player_id: 0, player_name: "", cost: { type: "auction", amount: 1, round: null, pick: null } });
  const add = () => setRows([...rows, blank("m1")]);
  const addAllManagers = () => setRows([...rows, ...managers.filter((m) => !rows.some((r) => r.season === season && r.manager_id === m.manager_id)).map((m) => blank(m.manager_id))]);
  const save = async () => {
    setMsg("");
    try {
      await api.put(`/leagues/${leagueId}/keepers/history`, { records: rows.filter((r) => r.player_id) });
      setMsg("Keeper history saved (rows without a player were dropped)");
      reload();
    } catch (e) {
      setMsg(e.message);
    }
  };
  return (
    <div className="panel" data-setting="keeper-history" data-testid="keepers-section">
      <Title>Keeper history (prior seasons) <span className="muted small">— what each keeper cost in that season; this year's keepers and their prices are entered when you start the draft</span></Title>
      <div className="row small" style={{ marginBottom: 6 }}>
        season <input type="text" value={season} onChange={(e) => setSeason(e.target.value)} style={{ width: 100, minWidth: 0 }} />
        <button onClick={addAllManagers} data-testid="history-add-all">Add a row for every manager</button>
        <span className="muted">then just pick each player and the price; empty rows are ignored</span>
      </div>
      <table className="keeper-hist">
        <thead><tr><th>Season</th><th>Manager</th><th>Player</th><th>Cost type</th><th>Price or round</th><th>Pick</th><th></th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td data-l="Season"><input type="text" aria-label="Season" value={r.season} onChange={(e) => update(i, { season: e.target.value })} /></td>
              <td data-l="Manager">
                <select aria-label="Manager" value={r.manager_id} onChange={(e) => update(i, { manager_id: e.target.value })}>
                  {managers.map((m) => <option key={m.manager_id} value={m.manager_id}>{m.name}</option>)}
                  {!managers.some((m) => m.manager_id === r.manager_id) && <option value={r.manager_id}>{r.manager_id}</option>}
                </select>
              </td>
              <td className="keeper-who">
                <span>{r.player_name || <em className="muted">pick a player</em>} <span className="muted small">#{r.player_id || "?"}</span></span>
                <PlayerSearch onSelect={(p) => update(i, { player_id: p.player_id, player_name: p.full_name })} testId={`keeper-history-search-${i}`} />
              </td>
              <td data-l="Cost type">
                <select aria-label="Cost type" value={r.cost.type} onChange={(e) => update(i, { cost: { ...r.cost, type: e.target.value } })}>
                  <option value="auction">auction $</option><option value="draft">draft round/pick</option>
                </select>
              </td>
              <td data-l={r.cost.type === "auction" ? "Price, $" : "Round"}>
                {r.cost.type === "auction"
                  ? <input type="number" aria-label="Price" value={r.cost.amount ?? ""} onChange={(e) => update(i, { cost: { ...r.cost, amount: Number(e.target.value) } })} />
                  : <input type="number" aria-label="Round" value={r.cost.round ?? ""} onChange={(e) => update(i, { cost: { ...r.cost, round: Number(e.target.value) } })} />}
              </td>
              <td data-l={r.cost.type === "draft" ? "Pick" : undefined}>{r.cost.type === "draft" && <input type="number" aria-label="Pick" value={r.cost.pick ?? ""} onChange={(e) => update(i, { cost: { ...r.cost, pick: Number(e.target.value) } })} />}</td>
              <td><button className="danger" onClick={() => setRows(rows.filter((_, j) => j !== i))}>remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row"><button onClick={add}>Add row</button><button className="primary" onClick={save} disabled={!dirty}>Save history</button>{dirty && <span className="badge dirty">unsaved</span>}{msg && <span className="small">{msg}</span>}</div>
    </div>
  );
}

/** One linked league's whole settings, shown once its arrow is opened: the Sleeper sync, managers, keeper history, then League settings. */
function LeagueBody({ league, onDeleted }) {
  const leagueId = league.league_id;
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const loadDoc = useCallback(() => api.get(`/leagues/${leagueId}`).then(setDoc).catch((e) => setError(e.message)), [leagueId]);
  useEffect(() => { loadDoc(); }, [loadDoc]);
  const button = useRef(null);
  const remove = async () => {
    if (!window.confirm(`Delete ${league.name || leagueId} and everything saved for it?`)) return;
    setError("");
    try {
      await api.del(`/leagues/${leagueId}`);
      onDeleted(leagueId);
    } catch (e) {
      setError(e.message);
    }
  };
  if (!doc) return error ? <p className="error">{error}</p> : <Skeleton kind="leagueSettings" />;
  return (
    <>
      <SleeperSync leagueId={leagueId} sleeperLeagueId={doc.league.sleeper_league_id} onSynced={loadDoc} />
      <ManagersEditor leagueId={leagueId} managers={doc.managers} draftStatus={doc.draft.status} reload={loadDoc} />
      <KeeperHistoryEditor leagueId={leagueId} history={doc.keepers.history} managers={doc.managers} reload={loadDoc} />
      <SettingsPage leagueId={leagueId} />
      <div className="row" data-setting="delete-league"><button ref={button} className="danger" onClick={remove} data-testid={`delete-league-${leagueId}`}>Delete this league</button><Err as="span" field={button}>{error}</Err></div>
    </>
  );
}

/** One collapsed arrow per linked league (its name); the settings load only when it is opened. */
function LeagueSection({ league, onDeleted }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="panel panel-toggle" data-league={league.league_id} onToggle={(e) => setOpen(e.currentTarget.open)} data-testid={`league-section-${league.league_id}`}>
      <summary><Title>{league.name || league.league_id}</Title></summary>
      {open && <LeagueBody league={league} onDeleted={onDeleted} />}
    </details>
  );
}

/** Settings > League: one section per league the account has linked. */
export default function LeaguePage({ leagueId, setLeagueId }) {
  const [leagues, setLeagues] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => { api.get("/leagues").then(setLeagues).catch((e) => setError(e.message)); }, []);
  const deleted = (id) => {
    setLeagues((ls) => ls.filter((l) => l.league_id !== id));
    if (id === leagueId) setLeagueId("");
  };
  return (
    <div>
      <Err>{error}</Err>
      {leagues && !leagues.length && <p className="muted">No leagues yet. Import one from Sleeper on the Home tab.</p>}
      {(leagues || []).map((l) => <LeagueSection key={l.league_id} league={l} onDeleted={deleted} />)}
    </div>
  );
}
