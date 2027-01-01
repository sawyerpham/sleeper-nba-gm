import { useState } from "react";
import { api } from "../api.js";

const ANSWERS = [[true, "yes", "Can lock"], [false, "no", "Can't lock"]];

export default function LockAnswer({ leagueId, sid, name, check, reload }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const answer = async (lockable) => {
    setBusy(true);
    setError("");
    try {
      await api.post(`/leagues/${leagueId}/season/lockable`, { sid, date: check.date, lockable });
      await reload();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  };
  return (
    <span className="sb-answer">
      <span className="sb-seg" role="group" aria-label={`Can you still lock ${name}?`}>
        {ANSWERS.map(([value, state, label]) => <button key={state} type="button" aria-pressed={check.state === state} disabled={busy} onClick={() => answer(value)}>{label}</button>)}
      </span>
      {error && <small role="alert">{error}</small>}
    </span>
  );
}
