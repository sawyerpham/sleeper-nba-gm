import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import DataPage from "./DataPage.jsx";

const when = (t) => (t ? new Date(t * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "never");

/** The Telegram bot every alert goes out from: which one, and a field to switch or remove it. Switching unlinks every
 *  chat, because a different bot can't message people who never pressed Start in it. */
function BotSettings() {
  const [bot, setBot] = useState(null);
  const [token, setToken] = useState("");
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
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" data-testid="admin-bot">
      <h3>Telegram bot</h3>
      <p>{!bot ? "Loading…" : bot.configured
        ? <>Alerts go out from <strong>@{bot.bot || "?"}</strong> <span className="small muted">(token from {bot.source === "app" ? "this page" : "backend/.env"}, {bot.linked} chats linked)</span></>
        : "No bot set: Telegram alerts are off for everyone."}</p>
      <form className="ap-admin-bot" onSubmit={(e) => { e.preventDefault(); save(token.trim()); }}>
        <input type="password" autoComplete="off" placeholder="New bot token from @BotFather" aria-label="Bot token" value={token}
          onChange={(e) => setToken(e.target.value)} data-testid="admin-bot-token" />
        <button type="submit" className="primary" disabled={busy || !token.trim()} data-testid="admin-bot-save">{bot?.configured ? "Switch bot" : "Set bot"}</button>
        {bot?.configured && <button type="button" disabled={busy} onClick={() => save("")} data-testid="admin-bot-remove">Remove</button>}
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
    </section>
  );
}

/** Send a Telegram message from the bot to every linked user (premium and up) or one of them. */
function SendTelegram({ users }) {
  const linked = users.filter((u) => u.telegram && u.role !== "user");
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const send = async (e) => {
    e.preventDefault();
    const who = to ? linked.find((u) => String(u.id) === to)?.email : `all ${linked.length} linked users`;
    if (!window.confirm(`Send this to ${who}?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post("/admin/telegram/send", { text, user_id: to ? Number(to) : null });
      setMsg(`Sent to ${r.sent} of ${r.of}.`);
      if (r.sent) setText("");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="panel" data-testid="admin-send">
      <h3>Send on Telegram</h3>
      {!linked.length ? <p className="muted">Nobody has Telegram linked yet.</p> : (
        <form className="ap-admin-send" onSubmit={send}>
          <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Send to" data-testid="admin-send-to">
            <option value="">Everyone linked ({linked.length})</option>
            {linked.map((u) => <option key={u.id} value={u.id}>{u.email}</option>)}
          </select>
          <textarea rows={3} maxLength={2000} placeholder="Message" aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-send-text" />
          <button type="submit" className="primary" disabled={busy || !text.trim()} data-testid="admin-send-go">{busy ? "Sending…" : "Send"}</button>
        </form>
      )}
      {msg && <p className="small" role="status">{msg}</p>}
    </section>
  );
}

/** Post a banner across the top of the site for everyone or one user (they see it until they dismiss it), and the
 *  latest banners with how many people dismissed each and a button to take one down. */
function SiteBannerForm({ users, banners, onChange }) {
  const [to, setTo] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const post = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Show this banner to ${to ? users.find((u) => String(u.id) === to)?.email : "everyone"}?`)) return;
    setBusy(true); setMsg("");
    try {
      const r = await api.post("/admin/banner", { text, user_id: to ? Number(to) : null });
      onChange(r.banners); setText(""); setMsg("Posted.");
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = (b) => api.del(`/admin/banner/${b.id}`).then((r) => onChange(r.banners)).catch((e) => setMsg(e.message));
  return (
    <section className="panel" data-testid="admin-banner">
      <h3>Site banner <span className="small muted">shown at the top of the site until dismissed</span></h3>
      <form className="ap-admin-send" onSubmit={post}>
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Show to" data-testid="admin-banner-to">
          <option value="">Everyone</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.email}</option>)}
        </select>
        <textarea rows={2} maxLength={500} placeholder="Message" aria-label="Banner message" value={text} onChange={(e) => setText(e.target.value)} data-testid="admin-banner-text" />
        <button type="submit" className="primary" disabled={busy || !text.trim()} data-testid="admin-banner-go">{busy ? "Posting…" : "Post banner"}</button>
      </form>
      {msg && <p className="small" role="status">{msg}</p>}
      {banners?.length > 0 && (
        <ul className="ap-admin-banners">{banners.map((b) => (
          <li key={b.id}><span>{b.text} <span className="small muted">· {b.to_email || "everyone"} · {when(b.at)} · {b.dismissed} dismissed</span></span>
            <button className="small" onClick={() => remove(b)} data-testid={`admin-banner-del-${b.id}`}>Take down</button></li>
        ))}</ul>
      )}
    </section>
  );
}

/** Admin tab: usage numbers, sign-ups over 14 days, the most recently seen users, and the data pull. */
const KIND = { owner: "Owner", admin: "Admin", premium: "Premium", user: "User" };
const GIVES = { admin: "the Admin tab, data pulls, Telegram alerts, and can change other people's type", premium: "Telegram alerts", user: "their own leagues only" };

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
    ["Users", st.users, `${st.premium} premium · ${st.admins} admin`],
    ["Active today", st.active_24h, `${st.active_7d} this week · ${st.new_7d} new`],
    ["Leagues", st.leagues, `${st.leagues_on_disk} on disk`],
    ["Alerts sent", st.sent_24h, `${st.sent_7d} this week`],
    ["Sign-ins today", st.logins_24h, `${st.login_emails_24h} links emailed`],
  ] : [];
  const peak = st ? Math.max(1, ...st.signups_by_day.map((d) => d.n)) : 1;
  return (
    <div className="ap-page ap-view-admin" data-testid="admin">
      <div className="ap-top"><h1 className="ap-title">Admin<span>{st ? `${st.players} players in the pool` : "Loading…"}</span></h1></div>
      {error && <div className="panel error">{error}</div>}
      <div className="ap-scroll ap-admin">
        <div className="ap-admin-tiles">
          {tiles.map(([label, n, foot]) => (
            <div key={label} className="ap-widget"><span className="ap-label">{label}</span><strong className="ap-num sm">{n}</strong><span className="ap-foot">{foot}</span></div>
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
                      <span key={l.id} title={l.id}>{l.name || l.id}{l.sleeper_id && <span className="small muted ap-ip">Sleeper {l.sleeper_id}{l.season ? ` · ${l.season}` : ""}</span>}</span>
                    ))}</span> : "-"}</td>
                    <td>{u.telegram ? <>{u.tg_name || "linked"}<span className="small muted ap-ip">{u.sent_7d} alerts this week{u.last_sent ? ` · last ${when(u.last_sent)}` : ""}</span></> : "-"}</td>
                    <td>{u.role === "owner" ? <span className="small muted" title="Set in ADMIN_EMAILS on the server">fixed</span>
                      : <select value={u.role} onChange={(e) => setRole(u, e.target.value)} aria-label={`Account type for ${u.email}`} data-testid={`role-${u.id}`}>
                          {["user", "premium", "admin"].map((r) => <option key={r} value={r}>{KIND[r]}</option>)}</select>}</td></tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {st && (
          <section className="panel" data-testid="admin-sent">
            <h3>Telegram messages sent <span className="small muted">last 50, newest first</span></h3>
            {!st.sent.length ? <p className="muted">Nothing sent yet.</p> : (
              <ul className="ap-admin-sent">{st.sent.map((m, i) => (
                <li key={i}><span className="small muted">{m.email || "unlinked chat"} · {when(m.at)}</span>
                  <span className={m.text ? undefined : "muted"}>{m.text || "Text not saved (sent before this was added)"}</span></li>
              ))}</ul>
            )}
          </section>
        )}
        {st && <SendTelegram users={st.recent} />}
        {st && <SiteBannerForm users={st.recent} banners={st.banners} onChange={(banners) => setSt((x) => ({ ...x, banners }))} />}
        <BotSettings />
        <DataPage onPoolChanged={onPoolChanged} />
      </div>
    </div>
  );
}
