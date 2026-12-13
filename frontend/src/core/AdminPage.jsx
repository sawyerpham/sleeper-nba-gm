import React, { useEffect, useRef, useState } from "react";
import Skeleton from "./Skeleton.jsx";
import { api } from "../api.js";
import DataPage from "./DataPage.jsx";
import { Err, Num, Swap, shake } from "./motion.jsx";
import SearchInput from "./SearchInput.jsx";

const when = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

/** The Telegram bot every alert goes out from: which one, and a field to switch or remove it. Switching unlinks every
 *  chat, because a different bot can't message people who never pressed Start in it. */
function BotSettings() {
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
      <h3>Telegram bot</h3>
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
      <SearchInput value={q} placeholder={label} aria-label={label} maxLength={100} data-testid={testid}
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
function SentMessages({ refresh }) {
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
      <h3>Telegram messages sent <span className="small muted">last 50 for one manager, newest first</span></h3>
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
function SendTelegram({ total }) {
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
      <h3>Send on Telegram</h3>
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

/** Post a banner across the top of the site for everyone or chosen users (they see it until they dismiss it), and the
 *  latest banners with how many people dismissed each and a button to take one down. */
function SiteBannerForm({ total, banners, onChange }) {
  const [to, setTo] = useState(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const post = async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!window.confirm(`Show this banner to ${chosen(total, to)}?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post("/admin/banner", { text, user_ids: to && to.map((u) => u.id) });
      onChange(r.banners); setText(""); setMsg("Posted.");
    } catch (err) {
      setMsg(err.message);
      shake(form.querySelector("[type=submit]"));
    } finally {
      setBusy(false);
    }
  };
  const remove = (b) => api.del(`/admin/banner/${b.id}`).then((r) => onChange(r.banners)).catch((e) => setMsg(e.message));
  return (
    <section className="panel" data-testid="admin-banner">
      <h3>Site banner <span className="small muted">shown at the top of the site until dismissed</span></h3>
      <form className="ap-admin-send" onSubmit={post}>
        <Recipients total={total} value={to} onChange={setTo} testid="admin-banner-to" />
        <textarea rows={2} maxLength={500} placeholder="Message" aria-label="Banner message" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-banner-text" />
        <button type="submit" className="primary" disabled={busy || !text.trim() || to?.length === 0} data-testid="admin-banner-go"><Swap>{busy ? "Posting…" : "Post banner"}</Swap></button>
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
      {banners?.length > 0 && (
        <ul className="ap-admin-banners">{banners.map((b) => (
          <li key={b.id}><span>{b.text} <span className="small muted ap-ip">To {b.everyone ? "everyone" : b.recipients > 1 ? `${b.recipients} people` : b.to_email}</span><span className="small muted ap-ip">Posted {when(b.at)}, dismissed by {b.dismissed}</span></span>
            <button className="small" onClick={() => remove(b)} data-testid={`admin-banner-del-${b.id}`}>Take down</button></li>
        ))}</ul>
      )}
    </section>
  );
}

/** Admin tab: usage numbers, sign-ups over 14 days, the most recently seen users, and the data pull. */
const KIND = { owner: "Owner", admin: "Admin", premium: "Premium", user: "User" };
const GIVES = { admin: "the Admin tab, data updates, Telegram alerts, and can change other people's type", premium: "Telegram alerts", user: "their own leagues only" };

export default function AdminPage({ onPoolChanged }) {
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
  const tiles = st ? [
    ["On the site now", st.online, "seen in the last 3 min"],
    ["Users", st.users, `${st.premium} premium, ${st.admins} admin`],
    ["Active today", st.active_24h, `${st.active_7d} this week, ${st.new_7d} new`],
    ["Leagues", st.leagues, "across all accounts"],
    ["Alerts sent", st.sent_24h, `${st.sent_7d} this week`],
    ["Sign-ins today", st.logins_24h, `${st.login_emails_24h} links emailed`],
  ] : [];
  const peak = st ? Math.max(1, ...st.signups_by_day.map((d) => d.n)) : 1;
  return (
    <div className="ap-page ap-view-admin" data-testid="admin">
      <div className="ap-top"><h1 className="ap-title">Admin<span>{st ? `${st.players} players in the pool` : <Skeleton kind="inline" />}</span></h1></div>
      <Err className="panel error">{error}</Err>
      <div className="ap-scroll ap-admin">
        <div className="ap-admin-tiles">
          {tiles.map(([label, n, foot]) => (
            <div key={label} className="ap-widget"><span className="ap-label">{label}</span><strong className="ap-num sm"><Num>{n}</Num></strong><span className="ap-foot">{foot}</span></div>
          ))}
        </div>
        {st && (
          <section className="panel">
            <h3>Sign-ups, last 14 days</h3>
            <div className="ap-admin-bars" role="img" aria-label={st.signups_by_day.map((d) => `${d.day}: ${d.n}`).join(", ")}>
              {st.signups_by_day.map((d) => (
                <span key={d.day} title={`${d.day}: ${d.n}`}><i style={{ height: `${(100 * d.n) / peak}%` }} /><small>{d.day.slice(8)}</small></span>
              ))}
            </div>
          </section>
        )}
        {st && (
          <section className="panel">
            <h3>Users <span className="small muted">most recently seen first</span></h3>
            <table className="ap-admin-users">
              <thead><tr><th>Email</th><th>Type</th><th>Joined</th><th>Last seen</th><th>Leagues</th><th>Telegram</th><th><span className="sr-only">Change type</span></th></tr></thead>
              <tbody>
                {st.recent.map((u) => (
                  <tr key={u.id}><td>{u.online && <i className="ap-online" title="On the site now" />}{u.email}</td><td><span className={`ap-role ${u.role}`}>{KIND[u.role]}</span></td><td>{when(u.created_at)}</td><td>{u.online ? "now" : when(u.last_seen)}</td>
                    <td>{u.leagues.length ? <span className="ap-admin-leagues">{u.leagues.map((l) => (
                      <span key={l.id} title={l.id}>{l.name || l.id}{l.sleeper_id && <span className="small muted ap-ip">Sleeper {l.sleeper_id}{l.season ? ` (${l.season})` : ""}</span>}</span>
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
        {st && <SentMessages refresh={st.sent_7d} />}
        {st && <SendTelegram total={st.telegram_recipients} />}
        {st && <SiteBannerForm total={st.users} banners={st.banners} onChange={(banners) => setSt((x) => ({ ...x, banners }))} />}
        <BotSettings />
        <DataPage onPoolChanged={onPoolChanged} />
      </div>
    </div>
  );
}
