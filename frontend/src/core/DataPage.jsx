import { useCallback, useEffect, useRef, useState } from "react";
import { Title } from "./Title.jsx";
import { api } from "../api.js";
import Facts from "./Facts.jsx";
import { Err } from "./motion.jsx";

function Reports({ reports }) {
  if (!reports || !reports.length) return null;
  return (
    <table>
      <thead>
        <tr><th>source</th><th>operation</th><th>calls</th><th>from cache</th><th>requested</th><th>succeeded</th><th>failed</th></tr>
      </thead>
      <tbody>
        {reports.map((r, i) => (
          <tr key={i}>
            <td>{r.source}</td><td>{r.operation}</td><td>{r.endpoint_calls}</td>
            <td>{r.served_from_cache ? "yes" : "no"}</td><td>{r.requested}</td><td>{r.succeeded}</td>
            <td>{Object.keys(r.failed || {}).length ? <details><summary>{Object.keys(r.failed).length}</summary><pre>{JSON.stringify(r.failed, null, 1)}</pre></details> : 0}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NameList({ title, rows, fmt }) {
  if (!rows || !rows.length) return <p className="muted">{title}: none</p>;
  return (
    <details open={rows.length <= 12}>
      <summary>{title}: {rows.length}</summary>
      <ul className="small">{rows.map((r, i) => <li key={i}>{fmt(r)}</li>)}</ul>
    </details>
  );
}

export default function DataPage({ onPoolChanged }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState("");
  const [sources, setSources] = useState({ nba_api: true, sleeper: true });
  const [forceSleeper, setForceSleeper] = useState(false);
  const [skipLogs, setSkipLogs] = useState(false);

  const refresh = useCallback(() => api.get("/data/status").then(setStatus).catch((e) => setError(e.message)), []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const running = status?.pull?.state === "running";
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(refresh, 1000);
    return () => clearInterval(t);
  }, [running, refresh]);

  useEffect(() => {
    if (status?.pull?.state === "done") onPoolChanged?.();
  }, [status?.pull?.state, onPoolChanged]);

  const button = useRef(null);
  const startPull = async () => {
    setError("");
    try {
      await api.post("/data/pull", {
        sources: Object.keys(sources).filter((k) => sources[k]),
        force_sleeper: forceSleeper,
        skip_game_logs: skipLogs,
      });
      refresh();
    } catch (e) {
      setError(e.message);
    }
  };

  const pull = status?.pull || {};
  const prog = pull.progress;
  const rep = status?.reconcile;
  const caches = status?.caches || {};

  return (
    <div>
      <Title>Update player data</Title>
      <div className="panel">
        <div className="row">
          <label className="inline"><input type="checkbox" checked={sources.nba_api} onChange={(e) => setSources({ ...sources, nba_api: e.target.checked })} /> NBA.com: players, stats and game logs</label>
          <label className="inline"><input type="checkbox" checked={sources.sleeper} onChange={(e) => setSources({ ...sources, sleeper: e.target.checked })} /> Sleeper: positions, injuries and projections</label>
          <label className="inline"><input type="checkbox" checked={forceSleeper} onChange={(e) => setForceSleeper(e.target.checked)} /> download Sleeper's player list again (it allows once a day)</label>
          <label className="inline"><input type="checkbox" checked={skipLogs} onChange={(e) => setSkipLogs(e.target.checked)} /> skip game logs</label>
          <button ref={button} className="primary" onClick={startPull} disabled={running} data-testid="pull-button">Update now</button>
          <button onClick={refresh}>Refresh</button>
        </div>
        <Err field={button}>{error}</Err>
        <p>
          State: <strong data-testid="pull-state">{pull.state || "idle"}</strong>
          {pull.phase && <>, {pull.phase.replace(/_/g, " ")}</>}
          {pull.error && <span className="error">, {pull.error}</span>}
        </p>
        {prog && (
          <div className="row">
            <div className="progress"><div style={{ width: `${prog.total ? Math.round((100 * prog.done) / prog.total) : 0}%` }} /></div>
            <span className="small">{prog.done} / {prog.total} {prog.current_label} {prog.failed ? `(${prog.failed} failed)` : ""}</span>
          </div>
        )}
        <Reports reports={pull.reports} />
        {pull.state === "done" && (
          <p className="ok">Done: {pull.records} players, {pull.game_log_players} with game logs.</p>
        )}
      </div>

      <Title>How old the data is</Title>
      <div className="panel small">
        <Facts rows={[["Players", status?.players ?? 0], ["Season", status?.roster_season], ["Last season's stats", status?.stats_season]]} />
        <div className="bid-label" style={{ margin: "12px 0 6px" }}>Hours since the last update</div>
        <Facts cols={2} rows={[["NBA.com players", caches.nba_player_pool_hours], ["Game logs", caches.game_logs_hours], ["Sleeper players", caches.sleeper_players_hours], ["Matching", caches.reconcile_hours]]} />
      </div>

      <Title>Players matched between NBA.com and Sleeper</Title>
      <div className="panel">
        {!rep && <p className="muted">No update yet.</p>}
        {rep && (
          <>
            <Facts rows={[["Last matched", new Date(rep.run_at).toLocaleString()], ["On NBA.com", rep.nba_pool_size], ["On NBA teams in Sleeper", rep.sleeper_rostered_size]]} />
            <NameList title="Different team on each site (Sleeper's is used)" rows={rep.team_conflicts} fmt={(r) => `${r.name}: NBA.com ${r.nba_api} vs Sleeper ${r.sleeper}`} />
            <NameList title="Unsigned in Sleeper, on a team on NBA.com" rows={rep.unsigned_per_sleeper} fmt={(r) => `${r.name} (${r.nba_team}, Sleeper ${r.sleeper_status})`} />
            <NameList title="Players with the same name" rows={rep.collisions} fmt={(r) => `${r.name}: ${r.resolved ? "told apart by birthday" : "NOT told apart"} (${r.candidates.length} players)`} />
            <NameList title="On NBA.com but not in Sleeper (no position)" rows={rep.unmatched_nba} fmt={(r) => `${r.name} (${r.team}) — ${r.reason}`} />
            <NameList title="In Sleeper but with no NBA.com stats" rows={rep.unmatched_sleeper} fmt={(r) => `${r.name} (${r.team}, ${r.status}) — ${r.reason}`} />
          </>
        )}
      </div>
    </div>
  );
}
