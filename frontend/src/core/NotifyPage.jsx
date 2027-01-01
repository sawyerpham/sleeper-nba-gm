import { useEffect, useRef, useState } from "react";
import { Title } from "./Title.jsx";
import Icon from "./Icon.jsx";
import Skeleton from "./Skeleton.jsx";
import { api } from "../api.js";
import { Err, Swap } from "./motion.jsx";

const MAX_LEAD = 240, SAVED_MS = 2000;
const GROUPS = [
  ["Calls", [
    ["lock", "Lock calls", "When a score is worth locking", "lock_lead", "before the lock closes"],
    ["swap", "Keep / swap calls", "When to keep a player or swap in a later one", "swap_lead", "before the later player's tip"],
    ["moves", "Lineup moves", "Swaps to make in Sleeper", "moves_lead", "before tip"],
  ]],
  ["Player news", [
    ["out", "Player ruled OUT", "Anyone on your roster, or a starter before his tip"],
    ["dtd", "Player GTD / DTD", "Anyone newly listed, and starters still in doubt", "dtd_lead", "before a starter's tip"],
    ["cleared", "Player cleared to play", "His injury tag is gone, or now Probable"],
  ]],
  ["League", [
    ["league", "League activity", "Waiver claims, pickups, trades and team names"],
  ]],
];

export function useNotify() {
  const [st, setSt] = useState(null);
  const load = () => api.get("/notify").then(setSt).catch((e) => setSt({ configured: false, error: e.message }));
  useEffect(() => { load(); }, []);
  return [st, setSt, load];
}

/** Link Telegram: a one-time t.me link (10 minutes) that the user opens and taps Start in; the bot links the chat that
 *  taps it, then this polls until the link shows up. */
export function TelegramLink({ st, reload }) {
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState("");
  const button = useRef(null);
  useEffect(() => {
    if (!waiting || st?.linked) return setWaiting(false);
    const t = setInterval(reload, 3000), stop = setTimeout(() => setWaiting(false), 10 * 60000);
    return () => { clearInterval(t); clearTimeout(stop); };
  }, [waiting, st?.linked]);
  const link = async () => {
    setError("");
    const tab = window.open("", "_blank");
    try {
      const { url } = await api.post("/notify/link");
      if (tab) tab.location.href = url; else window.location.href = url;
      setWaiting(true);
    } catch (e) {
      tab?.close();
      setError(e.message);
    }
  };
  const unlink = async () => { await api.del("/notify/link"); reload(); };
  if (!st) return <Skeleton kind="inline" label="Checking Telegram" />;
  if (!st.configured) return <span data-testid="telegram-off">Telegram alerts are off right now.</span>;
  if (st.linked) {
    return (
      <div className="notify-chat" data-testid="telegram-on">
        <span>Sent to <strong>{st.chat || "your Telegram"}</strong></span>
        {st.bot && <a href={`https://t.me/${st.bot}`} target="_blank" rel="noopener noreferrer" data-testid="telegram-chat">Open chat</a>}
        <button type="button" onClick={unlink} data-testid="telegram-unlink">Unlink</button>
      </div>
    );
  }
  return (
    <span data-testid="telegram-unlinked">
      <button ref={button} className="primary" onClick={link} disabled={!st.bot} data-testid="telegram-link">Link Telegram</button>
      <span className="small muted"> <Swap>{waiting ? "Tap Start in Telegram, this updates by itself…" : "Opens Telegram: tap Start and you're set."}</Swap></span>
      {!st.bot && <span className="warn-text small"> Couldn't reach Telegram, try again later.</span>}
      {" "}<Err as="span" className="warn-text small" field={button}>{error}</Err>
    </span>
  );
}

function Stepper({ value, unit, step, max, disabled, label, testid, onChange }) {
  const [typed, setTyped] = useState(null);
  const save = (n) => {
    setTyped(null);
    const next = Math.max(0, Math.min(max, Math.round(n)));
    if (next !== value) onChange(next);
  };
  const finish = () => { if (typed !== null) save(typed.trim() === "" ? value : Number(typed)); };
  return (
    <span className="notify-step">
      <button type="button" disabled={disabled || value <= 0} onClick={() => save(value - step)} aria-label={`${label}: less`}><Icon name="minus" /></button>
      <label><input type="number" min={0} max={max} step="any" value={typed ?? value ?? ""} disabled={disabled} aria-label={label} data-testid={testid}
        onChange={(e) => setTyped(e.target.value)} onBlur={finish} onKeyDown={(e) => { if (e.key === "Enter") finish(); }} />{unit}</label>
      <button type="button" disabled={disabled || value >= max} onClick={() => save(value + step)} aria-label={`${label}: more`}><Icon name="plus" /></button>
    </span>
  );
}

export function NotifySettings({ prefs, set }) {
  return GROUPS.map(([group, kinds]) => (
    <section key={group} className="notify-group">
      <Title>{group}</Title>
      {kinds.map(([k, label, about, lead, when]) => (
        <div key={k} className="notify-row" data-setting={`notify-${k}`}>
          <label className="notify-main">
            <span><strong>{label}</strong><small>{about}</small></span>
            <input type="checkbox" role="switch" className="notify-switch" checked={!!prefs[k]} onChange={(e) => set({ [k]: e.target.checked })} aria-label={label} data-testid={`notify-${k}`} />
          </label>
          {lead && (
            <div className="notify-option">
              <span>Send</span>
              <Stepper value={prefs[lead]} unit="min" step={5} max={MAX_LEAD} disabled={!prefs[k]} label={`${label}: minutes ${when}`} testid={`notify-${lead}`} onChange={(n) => set({ [lead]: n })} />
              <span>{when}</span>
            </div>
          )}
          {k === "lock" && (
            <div className="notify-option" data-setting="notify-wpa">
              <span>Only if it adds</span>
              <Stepper value={prefs.lock_min_wpa} unit="%" step={1} max={100} disabled={!prefs.lock} label="Minimum win chance added" testid="notify-lock-wpa" onChange={(n) => set({ lock_min_wpa: n })} />
              <span>or more win chance</span>
            </div>
          )}
        </div>
      ))}
    </section>
  ));
}

export default function NotifyPage() {
  const [st, setSt, reload] = useNotify();
  const [msg, setMsg] = useState("");
  const latest = useRef(0);
  useEffect(() => {
    if (msg !== "Saved") return undefined;
    const t = setTimeout(() => setMsg(""), SAVED_MS);
    return () => clearTimeout(t);
  }, [msg]);
  const set = (patch) => {
    const prefs = { ...st.prefs, ...patch }, mine = ++latest.current;
    setSt({ ...st, prefs }); setMsg("");
    api.put("/notify/prefs", prefs)
      .then((p) => { if (mine === latest.current) { setSt((s) => ({ ...s, prefs: p })); setMsg("Saved"); } })
      .catch((e) => { if (mine === latest.current) { setMsg(e.message); reload(); } });
  };
  return (
    <div className="notify" data-testid="notify-settings">
      <section className="notify-group">
        <Title>Telegram</Title>
        <div className="notify-row" data-setting="telegram"><TelegramLink st={st} reload={reload} /></div>
      </section>
      {st?.prefs ? <NotifySettings prefs={st.prefs} set={set} /> : st?.error ? <div className="small muted loading">{st.error}</div> : <Skeleton kind="notify" />}
      <div className="notify-saved" role="status">{msg === "Saved" && <span data-testid="notify-msg">Saved</span>}</div>
      {msg !== "Saved" && <Err className="small warn-text" data-testid="notify-msg">{msg}</Err>}
    </div>
  );
}
