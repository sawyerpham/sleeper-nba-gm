import { useEffect, useRef, useState } from "react";
import { Title, Label } from "./Title.jsx";
import Skeleton from "./Skeleton.jsx";
import { api } from "../api.js";
import DataPage from "./DataPage.jsx";
import Copy from "./Copy.jsx";
import Icon from "./Icon.jsx";
import { Err, Num, Swap, shake } from "./motion.jsx";
import SearchInput from "./SearchInput.jsx";

export const when = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

/** The Telegram bot every alert goes out from: which one, and a field to switch or remove it. Switching unlinks every
 *  chat, because a different bot can't message people who never pressed Start in it. */
export function BotSettings() {
  const [bot, setBot] = useState(null);
  const [token, setToken] = useState("");
  const field = useRef(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const load = () => api.get("/admin/telegram").then(setBot).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  const save = async (value) => {
    if (bot?.linked && !window.confirm(`Switching the bot unlinks all ${bot.linked} linked chats; everyone has to tap Link Telegram again. Continue?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.put("/admin/telegram", { token: value });
      setToken("");
      setMsg(r.bot ? `Now sending from @${r.bot}${r.unlinked ? `, ${r.unlinked} chats unlinked` : ""}.` : "Bot removed: alerts are off.");
      load();
    } catch (e) {
      setMsg(e.message);
      shake(field.current);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" data-testid="admin-bot">
      <Title>Telegram bot</Title>
      <p>{!bot ? <Skeleton kind="inline" /> : bot.configured
        ? <>Alerts go out from <strong>@{bot.bot || "?"}</strong> <span className="small muted">({bot.linked} chats linked)</span></>
        : "No bot set: Telegram alerts are off for everyone."}</p>
      <form className="ap-admin-bot" onSubmit={(e) => { e.preventDefault(); save(token.trim()); }}>
        <input type="password" autoComplete="off" ref={field} placeholder="New bot token from @BotFather" aria-label="Bot token" value={token}
          onChange={(e) => setToken(e.target.value)} data-testid="admin-bot-token" />
        <button type="submit" className="primary" disabled={busy || !token.trim()} data-testid="admin-bot-save">{bot?.configured ? "Switch bot" : "Set bot"}</button>
        {bot?.configured && <button type="button" disabled={busy} onClick={() => save("")} data-testid="admin-bot-remove">Remove</button>}
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
    </section>
  );
}

/** Type to search accounts (email or Telegram name) and click one, or press Enter for the first. */
function UserSearch({ telegram, exclude = [], onPick, label, testid }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  useEffect(() => {
    if (!q.trim()) return undefined;
    let live = true;
    const t = setTimeout(() => api.get(`/admin/users?q=${encodeURIComponent(q.trim())}${telegram ? "&telegram=true" : ""}`)
      .then((r) => { if (live) setFound({ q, users: r.users }); }).catch(() => {}), 200);
    return () => { live = false; clearTimeout(t); };
  }, [q, telegram]);
  const hits = q.trim() && found?.q === q ? found.users.filter((u) => !exclude.includes(u.id)) : null;
  const pick = (u) => { onPick(u); setQ(""); };
  return (
    <div className="ap-admin-search">
      <SearchInput value={q} aria-label={label} maxLength={100} data-testid={testid}
        onChange={setQ} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (hits?.length) pick(hits[0]); } }} />
      {hits && (
        <ul>{hits.length ? hits.map((u) => (
          <li key={u.id}><button type="button" onClick={() => pick(u)}>{u.email}{u.tg_name && <span className="small muted"> {u.tg_name}</span>}</button></li>
        )) : <li className="small muted">No match</li>}</ul>
      )}
    </div>
  );
}

/** A chosen account as a tag; hovering strikes it through and shows an x, clicking removes it. */
function Tag({ user, onRemove }) {
  return (
    <button type="button" className="ap-admin-tag" onClick={onRemove} aria-label={`Remove ${user.email}`} title="Remove">
      <span>{user.email}</span><b aria-hidden="true">×</b>
    </button>
  );
}

/** Who gets a message: `value` null is everyone, else the chosen accounts (none chosen sends to nobody). */
function Recipients({ total, telegram, value, onChange, testid }) {
  const list = value || [];
  return (
    <div className="ap-admin-to" data-testid={testid}>
      <label><input type="checkbox" checked={value === null} onChange={(e) => onChange(e.target.checked ? null : [])} /> Everyone ({total})</label>
      <UserSearch telegram={telegram} exclude={list.map((u) => u.id)} onPick={(u) => onChange([...list, u])} label="Search to add people" testid={`${testid}-search`} />
      {list.length > 0 && (
        <div className="ap-admin-tags">{list.map((u) => <Tag key={u.id} user={u} onRemove={() => onChange(list.filter((x) => x.id !== u.id))} />)}</div>
      )}
    </div>
  );
}

/** Who a Recipients value means, for the confirm box. */
const chosen = (total, value) => (value === null ? `all ${total} users` : value.length > 5 ? `${value.length} users` : value.map((u) => u.email).join(", "));

/** The last 50 Telegram messages sent to a chosen manager. `refresh` changes when new ones may have gone out. */
export function SentMessages({ refresh }) {
  const [user, setUser] = useState(null);
  const [got, setGot] = useState(null);
  const [error, setError] = useState("");
  const id = user?.id;
  useEffect(() => {
    if (!id) return undefined;
    let live = true;
    api.get(`/admin/sent/${id}`).then((r) => { if (live) { setGot({ id, sent: r.sent }); setError(""); } })
      .catch((e) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, [id, refresh]);
  const sent = id && got?.id === id ? got.sent : null;
  return (
    <section className="panel" data-testid="admin-sent">
      <Title>Telegram messages sent</Title>
      <UserSearch onPick={setUser} label="Search for a manager" testid="admin-sent-search" />
      {user && <div className="ap-admin-tags"><Tag user={user} onRemove={() => setUser(null)} /></div>}
      {error && <p className="small error">{error}</p>}
      {sent && (!sent.length ? <p className="muted">Nothing sent to them yet.</p> : (
        <ul className="ap-admin-sent">{sent.map((m, i) => (
          <li key={i}><span className="small muted">{when(m.at)}</span>
            <span className={m.text ? undefined : "muted"}>{m.text || "Text not saved"}</span></li>
        ))}</ul>
      ))}
    </section>
  );
}

/** Send a Telegram message from the bot to every linked user (premium and up) or the chosen ones. */
export function SendTelegram({ total }) {
  const [to, setTo] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const send = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!window.confirm(`Send this to ${chosen(total, to)}?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post("/admin/telegram/send", { text, user_ids: to && to.map((u) => u.id) });
      setMsg(`Sent to ${r.sent} of ${r.of}.`);
      if (r.sent) setText("");
    } catch (err) {
      setMsg(err.message);
      shake(form.querySelector("[type=submit]"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" data-testid="admin-send">
      <Title>Send on Telegram</Title>
      {!total ? <p className="muted">Nobody has Telegram linked yet.</p> : (
        <form className="ap-admin-send" onSubmit={send}>
          <Recipients total={total} telegram value={to} onChange={setTo} testid="admin-send-to" />
          <textarea rows={3} maxLength={2000} placeholder="Message" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-send-text" />
          <button type="submit" className="primary" disabled={busy || !text.trim() || to?.length === 0} data-testid="admin-send-go"><Swap>{busy ? "Sending…" : "Send"}</Swap></button>
        </form>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </section>
  );
}

const NOW = { mode: "now", amount: "1", unit: "weeks", at: "" };
const UNITS = { minutes: 60e3, hours: 3600e3, days: 24 * 3600e3, weeks: 7 * 24 * 3600e3 };
const inputTime = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60e3).toISOString().slice(0, 16);

function showTime({ mode, amount, unit, at }) {
  if (mode === "now") return null;
  const ms = mode === "in" ? Date.now() + Number(amount) * UNITS[unit] : new Date(at).getTime();
  return ms > Date.now() && ms < 8.64e15 ? ms : undefined;
}

function ShowWhen({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="ap-banner-when">
      <label className="inline">Show <select value={value.mode} onChange={(e) => set({ mode: e.target.value, at: value.at || inputTime(Date.now() + UNITS.days) })} data-testid="admin-banner-when">
        <option value="now">now</option>
        <option value="in">in</option>
        <option value="on">on</option>
      </select></label>
      {value.mode === "in" && <>
        <input type="number" min="1" step="1" required aria-label="How long" value={value.amount} onChange={(e) => set({ amount: e.target.value })} data-testid="admin-banner-amount" />
        <select aria-label="Unit" value={value.unit} onChange={(e) => set({ unit: e.target.value })} data-testid="admin-banner-unit">
          {Object.keys(UNITS).map((u) => <option key={u} value={u}>{u}</option>)}
        </select>
      </>}
      {value.mode === "on" && <input type="datetime-local" required aria-label="Date and time" min={inputTime(Date.now())} value={value.at} onChange={(e) => set({ at: e.target.value })} data-testid="admin-banner-at" />}
    </div>
  );
}

const BannerTo = ({ b }) => <span className="small muted ap-ip">To {b.everyone ? "everyone" : b.recipients > 1 ? `${b.recipients} people` : b.to_email}</span>;

/** Post a banner across the top of the site for everyone or chosen users, now or at a set time (they see it until they dismiss it), and the
 *  latest banners with how many people dismissed each a button to take one down, and the
 *  history of ended ones (taken down, or dismissed by everyone). */
export function SiteBannerForm({ total, banners, history, onChange }) {
  const [to, setTo] = useState(null);
  const [text, setText] = useState("");
  const [timing, setTiming] = useState(NOW);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const post = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    const at = showTime(timing);
    if (at === undefined) { setMsg("Pick a time that hasn't passed."); return; }
    if (!window.confirm(`Show this banner to ${chosen(total, to)}${at ? ` from ${when(at / 1000)}` : ""}?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post("/admin/banner", { text, user_ids: to && to.map((u) => u.id), show_at: at && new Date(at).toISOString() });
      onChange({ banners: r.banners, banner_history: r.banner_history }); setText(""); setTiming(NOW); setMsg(at ? `Scheduled for ${when(at / 1000)}.` : "Posted.");
    } catch (err) {
      setMsg(err.message);
      shake(form.querySelector("[type=submit]"));
    } finally {
      setBusy(false);
    }
  };
  const remove = (b) => api.del(`/admin/banner/${b.id}`).then((r) => onChange({ banners: r.banners, banner_history: r.banner_history })).catch((e) => setMsg(e.message));
  return (
    <section className="panel" data-testid="admin-banner">
      <Title>Site banner</Title>
      <form className="ap-admin-send" onSubmit={post}>
        <Recipients total={total} value={to} onChange={setTo} testid="admin-banner-to" />
        <textarea rows={2} maxLength={500} placeholder="Message" aria-label="Banner message" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-banner-text" />
        <ShowWhen value={timing} onChange={setTiming} />
        <button type="submit" className="primary" disabled={busy || !text.trim() || to?.length === 0} data-testid="admin-banner-go"><Swap>{busy ? "Posting…" : timing.mode === "now" ? "Post banner" : "Schedule banner"}</Swap></button>
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
      {banners?.length > 0 && (
        <ul className="ap-admin-banners">{banners.map((b) => (
          <li key={b.id}><span>{b.text} <BannerTo b={b} /><span className="small muted ap-ip">{b.scheduled ? `Shows ${when(b.at)}` : `Shown ${when(b.at)}, dismissed by ${b.dismissed}`}</span></span>
            <button className="small" onClick={() => remove(b)} data-testid={`admin-banner-del-${b.id}`}>{b.scheduled ? "Cancel" : "Take down"}</button></li>
        ))}</ul>
      )}
      {history?.length > 0 && (
        <details className="ap-banner-history" data-testid="admin-banner-history">
          <summary>Banner history ({history.length})</summary>
          <ul className="ap-admin-banners">{history.map((b) => (
            <li key={b.id}><span>{b.text} <BannerTo b={b} />
              <span className="small muted ap-ip">Shown {when(b.at)} to {when(b.ended_at)}</span>
              <span className="small muted ap-ip">{b.ended_by === "everyone" ? "Everyone dismissed it" : `Taken down by an admin, dismissed by ${b.dismissed}`}</span></span></li>
          ))}</ul>
        </details>
      )}
    </section>
  );
}

export const shortDay = (iso) => new Date(`${iso}T12:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** A circle filled by how many of all users `n` is, with the count in it. tone "now" is the green of someone being online. */
function UserRing({ n, of, label, tone = "" }) {
  return (
    <div className={`ap-admin-ring ${tone}`}>
      <div>
        <svg viewBox="0 0 80 80" className="ap-ring" aria-hidden="true">
          <circle cx="40" cy="40" r="34" className="trk" />
          {n > 0 && <circle cx="40" cy="40" r="34" pathLength="100" className="val" strokeDasharray={`${(100 * n) / Math.max(of, n)} 100`} transform="rotate(-90 40 40)" />}
        </svg>
        <strong className={`ap-num sm ${n > 999 ? "long" : ""}`}><Num>{n}</Num></strong>
      </div>
      <Label>{label}</Label>
      <span className="ap-foot">{of ? Math.round((100 * n) / of) : 0}% of users</span>
    </div>
  );
}

/** How many accounts there are of each type, as a ring of parts with the total inside and the counts beside it. */
function TypesRing({ st }) {
  const parts = [["User", st.users - st.premium - st.admins, "var(--role-user)"], ["Premium", st.premium, "var(--role-premium)"], ["Admin", st.admins, "var(--role-admin)"]];
  const shown = parts.filter(([, n]) => n > 0), gap = shown.length > 1 ? 1.5 : 0;
  let at = 0;
  return (
    <section className="panel ap-admin-types">
      <div className="ap-admin-ring"><div>
        <svg viewBox="0 0 80 80" className="ap-ring" aria-hidden="true">
          {shown.map(([label, n, color]) => {
            const size = (100 * n) / st.users, from = at;
            at += size;
            return <circle key={label} cx="40" cy="40" r="34" pathLength="100" className="part" style={{ stroke: color }} strokeDasharray={`${Math.max(size - gap, 0.5)} 100`} strokeDashoffset={-from} transform="rotate(-90 40 40)" />;
          })}
        </svg>
        <strong className={`ap-num sm ${st.users > 999 ? "long" : ""}`}><Num>{st.users}</Num></strong>
      </div></div>
      <div className="ap-admin-legend">
        <Title>Accounts</Title>
        <ul>{parts.map(([label, n, color]) => <li key={label}><i style={{ background: color }} />{label}<strong>{n}</strong></li>)}</ul>
      </div>
    </section>
  );
}

/** One count over the last 14 days: the total, a column per day (hover for the date and number; the highest is labelled) and a line of detail. */
function DayChart({ title, days, foot }) {
  const total = days.reduce((sum, d) => sum + d.n, 0), peak = Math.max(...days.map((d) => d.n)), top = days.findLastIndex((d) => d.n === peak);
  return (
    <section className="panel ap-admin-chart">
      <Title>{title}</Title>
      <div className="ap-admin-total"><strong className="ap-num sm"><Num>{total}</Num></strong><span className="ap-foot">in 14 days</span></div>
      <div className="ap-admin-bars" role="img" aria-label={days.map((d) => `${shortDay(d.day)}: ${d.n}`).join(", ")}>
        {days.map((d, i) => (
          <span key={d.day} data-tip={`${shortDay(d.day)}: ${d.n}`}>
            {peak > 0 && i === top && <small>{d.n}</small>}
            {d.n > 0 && <i style={{ height: `${(100 * d.n) / peak}%` }} />}
          </span>
        ))}
      </div>
      <div className="ap-admin-axis"><span>{shortDay(days[0].day)}</span><span>{shortDay(days[7].day)}</span><span>Today</span></div>
      <span className="ap-foot">{days.at(-1).n} today{foot && `, ${foot}`}</span>
    </section>
  );
}

/** Admin tab: how many users are active, the account types, sign-ins, sign-ups, demo visits and alerts by day, the most recently
 *  seen users with their username in each league, messages and banners, and the data pull. */
export const KIND = { owner: "Owner", admin: "Admin", premium: "Premium", user: "User" };
const GIVES = { admin: "the Admin tab, data updates, Telegram alerts, and can change other people's type", premium: "Telegram alerts", user: "their own leagues only" };

export function useAdmin() {
  const [st, setSt] = useState(null);
  const [error, setError] = useState("");
  const load = () => api.get("/admin/stats").then(setSt).catch((e) => setError(e.message));
  useEffect(() => {
    load();
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  const setRole = async (u, role) => {
    if (role === u.role || !window.confirm(`Make ${u.email} ${role === "admin" ? "an" : "a"} ${KIND[role]}? They get ${GIVES[role]}.`)) return load();
    setError("");
    try { await api.put(`/admin/users/${u.id}/role`, { role }); load(); } catch (e) { setError(e.message); }
  };
  const change = async (question, send) => {
    if (!window.confirm(question)) return load();
    setError("");
    try { await send(); } catch (e) { setError(e.message); }
    load();
  };
  const setYou = (u, l, id) => change(`Make ${u.email} ${l.people.find((p) => p.id === id).name} in ${l.name}? Their page will show that team as theirs.`,
    () => api.put(`/admin/leagues/${l.id}/you`, { manager_id: id }));
  const removeLeague = (u, l) => change(`Remove ${u.email} from ${l.name || l.id}? Their lock answers and watched players in it are deleted. Nothing changes in Sleeper, and they can add the league again.`,
    () => api.del(`/admin/leagues/${l.id}`));
  return { st, setSt, error, setRole, setYou, removeLeague };
}

export const AI_KIND = { news: "Player news", team: "Your team report", around: "Around the NBA", waivers: "Waiver reasons", forecast: "Forecast test", other: "Other" };
export const SPANS = [["today", "Today"], ["week", "7 days"], ["month", "30 days"], ["all", "All time"]];
export const money = (n, currency = "USD") => {
  const digits = n > 0 && n < 0.01 ? 4 : 2;
  return new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
};
export const tokens = (n) => new Intl.NumberFormat("en-US", { notation: n >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
export const balanceNote = (b) => b?.error || (b?.available === false ? "Too low: requests are being refused" : "Whole DeepSeek account");

export function useDeepSeek() {
  const [ds, setDs] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const load = () => api.get("/admin/deepseek").then((r) => { setDs(r); setError(""); }).catch((e) => setError(e.message));
    load();
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, []);
  return { ds, error };
}

export function UsageTable({ usage, className }) {
  return (
    <table className={className} tabIndex={0} aria-label="DeepSeek usage" data-testid="ai-usage">
      <thead><tr><th>Period</th><th className="num">Requests</th><th className="num">Failed</th><th className="num">Tokens in</th><th className="num">Cached</th><th className="num">Tokens out</th><th className="num">Est. cost</th></tr></thead>
      <tbody>{SPANS.map(([k, label]) => { const u = usage[k]; return (
        <tr key={k}><td>{label}</td><td className="num">{u.requests}</td><td className="num">{u.failed}</td><td className="num">{tokens(u.cached + u.fresh)}</td><td className="num">{tokens(u.cached)}</td><td className="num">{tokens(u.output)}</td><td className="num">{money(u.cost)}</td></tr>
      ); })}</tbody>
    </table>
  );
}

export function KindTable({ usage, className }) {
  return (
    <table className={className} data-testid="ai-kinds">
      <thead><tr><th>Used for</th><th className="num">Requests</th><th className="num">Est. cost</th></tr></thead>
      <tbody>{usage.by_kind.map((k) => <tr key={k.kind}><td>{AI_KIND[k.kind] || k.kind}</td><td className="num">{k.requests}</td><td className="num">{money(k.cost)}</td></tr>)}</tbody>
    </table>
  );
}

export function RecentTable({ usage, className }) {
  return (
    <table className={className} data-testid="ai-recent">
      <thead><tr><th>Time</th><th>Used for</th><th>Result</th><th className="num">Tokens in</th><th className="num">Tokens out</th><th className="num">Est. cost</th></tr></thead>
      <tbody>{usage.recent.map((r) => <tr key={r.at}><td>{when(r.at)}</td><td>{AI_KIND[r.kind] || r.kind}</td><td>{r.ok ? "Answered" : <span className="error">Failed</span>}</td><td className="num">{tokens(r.cached + r.fresh)}</td><td className="num">{tokens(r.output)}</td><td className="num">{r.cost == null ? "-" : money(r.cost)}</td></tr>)}</tbody>
    </table>
  );
}

const VERDICT = {
  better: "The AI forecast is better so far.",
  worse: "The AI forecast is worse so far.",
  even: "No clear difference so far.",
};
export const forecastNote = (f) => (f.verdict === "waiting" ? `${f.changed} of ${f.needed} changed forecasts graded` : VERDICT[f.verdict]);

export function ForecastTest({ f, className }) {
  if (!f.made) return <p className="small muted">The first forecasts are made the day before the next waiver run, and graded two weeks later.</p>;
  return (
    <>
      <p className="small">{f.changed ? `Average miss when the AI changed a forecast: ${f.miss_ai.toFixed(2)} FP/G, against ${f.miss_plain.toFixed(2)} without it.` : `${f.made} forecasts made. Each is graded two weeks after it was made.`}</p>
      {f.recent.length > 0 && (
        <table className={className} data-testid="ai-forecasts">
          <thead><tr><th>Player</th><th>Why</th><th className="num">Forecast</th><th className="num">With AI</th><th className="num">Result</th></tr></thead>
          <tbody>{f.recent.map((r) => (
            <tr key={`${r.day}-${r.name}`}><td>{r.name}</td><td style={{ whiteSpace: "normal", minWidth: "16rem" }} title={r.source}>{r.reason}</td><td className="num">{r.forecast.toFixed(1)}</td><td className="num">{(r.forecast + r.change).toFixed(1)}</td><td className="num">{r.got == null ? "-" : r.got.toFixed(1)}</td></tr>
          ))}</tbody>
        </table>
      )}
    </>
  );
}

export const sinceText = (usage) => (usage.since ? `Counted since ${when(usage.since)}` : "No requests counted yet");

function DeepSeekPanel() {
  const { ds, error } = useDeepSeek();
  if (!ds) return <section className="panel ap-admin-ai"><Title>AI tools</Title>{error ? <p className="small error">{error}</p> : <Skeleton kind="adminAi" />}</section>;
  const { usage, balance } = ds;
  return (
    <section className="panel ap-admin-ai" data-testid="admin-deepseek">
      <Title>AI tools <span className="small muted">DeepSeek, {ds.configured ? ds.model : "no key set"}</span></Title>
      <div className="ap-admin-ai-top">
        <div><Label>Balance left</Label><strong className="ap-num sm" data-testid="ai-balance">{balance?.amounts.length ? balance.amounts.map((a) => <span key={a.currency}>{money(a.total, a.currency)}</span>) : "-"}</strong><span className="ap-foot">{ds.configured ? balanceNote(balance) : "Add DEEPSEEK_API_KEY to turn it on"}</span></div>
        <DayChart title="Requests" days={usage.by_day} foot={sinceText(usage).replace(/^./, (c) => c.toLowerCase())} />
      </div>
      <UsageTable usage={usage} className="ap-admin-users" />
      {usage.by_kind.length > 0 && <><Title>By use <span className="small muted">last 30 days</span></Title><KindTable usage={usage} className="ap-admin-users" /></>}
      <Title>Waiver forecast test <span className="small muted">{forecastNote(ds.forecasts)}</span></Title>
      <ForecastTest f={ds.forecasts} className="ap-admin-users" />
      {usage.recent.length > 0 && <><Title>Latest requests</Title><RecentTable usage={usage} className="ap-admin-users" /></>}
    </section>
  );
}

export default function AdminPage({ onPoolChanged }) {
  const { st, setSt, error, setRole, setYou, removeLeague } = useAdmin();
  return (
    <div className="ap-page ap-view-admin" data-testid="admin">
      <div className="ap-top"><h1 className="ap-title">Admin<span>{st ? `${st.leagues} ${st.leagues === 1 ? "league" : "leagues"}, ${st.players} players in the pool` : <Skeleton kind="inline" />}</span></h1></div>
      <Err className="panel error">{error}</Err>
      <div className="ap-scroll ap-admin">
        {!st && !error && <Skeleton kind="admin" />}
        {st && (
          <div className="ap-admin-top">
            <section className="panel ap-admin-rings">
              <UserRing n={st.online} of={st.users} label="On the site now" tone="now" />
              <UserRing n={st.active_24h} of={st.users} label="Active today" />
              <UserRing n={st.active_7d} of={st.users} label="Active this week" />
              <UserRing n={st.telegram_linked} of={st.users} label="Telegram linked" />
            </section>
            <TypesRing st={st} />
          </div>
        )}
        {st && (
          <div className="ap-admin-charts">
            <DayChart title="Sign-ins" days={st.by_day.logins} foot={`${st.login_emails_24h} links emailed`} />
            <DayChart title="Sign-ups" days={st.by_day.signups} foot={`${st.new_7d} this week`} />
            <DayChart title="Demo visits" days={st.by_day.demos} />
            <DayChart title="Telegram alerts" days={st.by_day.alerts} foot={`${st.sent_7d} this week`} />
          </div>
        )}
        {st && (
          <section className="panel">
            <Title>Users <span className="small muted">most recently seen first</span></Title>
            <table className="ap-admin-users">
              <thead><tr><th>Email</th><th>Type</th><th>Joined</th><th>Last seen</th><th>Username and league</th><th>Telegram</th><th><span className="sr-only">Change type</span></th></tr></thead>
              <tbody>
                {st.recent.map((u) => (
                  <tr key={u.id}><td><span className="ap-user">{u.online && <i className="ap-online" title="On the site now" />}<Copy text={u.email} /></span></td><td><span className={`ap-role ${u.role}`}>{KIND[u.role]}</span></td><td>{when(u.created_at)}</td><td>{u.online ? "now" : when(u.last_seen)}</td>
                    <td>{u.leagues.length ? <span className="ap-admin-leagues">{u.leagues.map((l) => (
                      <span key={l.id} title={l.id}><span className="ap-admin-league">{l.people.length > 0 && <><select value={l.people.find((p) => p.me)?.id ?? ""} onChange={(e) => setYou(u, l, e.target.value)} aria-label={`Who ${u.email} is in ${l.name}`} data-testid={`you-${l.id}`}>
                          {l.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select> in </>}{l.name || l.id}
                          <button className="small ghost" onClick={() => removeLeague(u, l)} aria-label={`Remove ${u.email} from ${l.name || l.id}`} title="Remove from this league" data-testid={`remove-${l.id}`}><Icon name="x" /></button></span>{l.sleeper_id && <span className="small muted ap-ip"><Copy text={l.sleeper_id} />{l.season ? ` (${l.season})` : ""}</span>}</span>
                    ))}</span> : "-"}</td>
                    <td>{u.telegram ? <>{u.tg_name || "linked"}<span className="small muted ap-ip">{u.sent_7d} alerts this week{u.last_sent ? `, last ${when(u.last_sent)}` : ""}</span></> : "-"}</td>
                    <td>{u.role === "owner" ? <span className="small muted" title="An owner's type can't be changed here">fixed</span>
                      : <select value={u.role} onChange={(e) => setRole(u, e.target.value)} aria-label={`Account type for ${u.email}`} data-testid={`role-${u.id}`}>
                          {["user", "premium", "admin"].map((r) => <option key={r} value={r}>{KIND[r]}</option>)}</select>}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <DeepSeekPanel />
        {st && <SentMessages refresh={st.sent_7d} />}
        {st && <SendTelegram total={st.telegram_recipients} />}
        {st && <SiteBannerForm total={st.users} banners={st.banners} history={st.banner_history} onChange={(lists) => setSt((x) => ({ ...x, ...lists }))} />}
        <BotSettings />
        <DataPage onPoolChanged={onPoolChanged} />
      </div>
    </div>
  );
}
