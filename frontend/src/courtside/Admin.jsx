import { useState } from "react";
import { BotSettings, ForecastTest, forecastNote, KIND, KindTable, RecentTable, UsageTable, balanceNote, money, sinceText, tokens, useDeepSeek, SentMessages, SendTelegram, SiteBannerForm, shortDay, useAdmin, when } from "../core/AdminPage.jsx";
import Copy from "../core/Copy.jsx";
import DataPage from "../core/DataPage.jsx";
import Icon from "../core/Icon.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { Err, Num } from "../core/motion.jsx";
import { PageHead, Section, Tabs } from "./parts.jsx";

const VIEWS = [["overview", "Activity"], ["users", "Users"], ["messages", "Messages"], ["deepseek", "AI tools"], ["data", "Players"]];

export default function Admin({ onPoolChanged }) {
  const a = useAdmin(), { st, setSt, error } = a;
  const [view, setView] = useState("overview");
  return (
    <div data-testid="admin">
      <PageHead title="Admin" note={st ? `${st.leagues} ${st.leagues === 1 ? "league" : "leagues"}, ${st.players} players in the pool` : <Skeleton kind="inline" />} />
      <Err>{error}</Err>
      <Tabs prefix="admin-view-" label="Admin" value={view} onPick={setView} items={VIEWS.map(([k, l]) => [k, l, k === "users" ? st?.users : undefined])} />
      {view === "deepseek" ? <DeepSeek /> : !st && view !== "data" ? <Skeleton kind={{ users: "adminUsers", messages: "adminMessages" }[view] || "adminActivity"} /> : view === "overview" ? <Activity st={st} />
        : view === "users" ? <Users st={st} a={a} />
        : view === "messages" ? <div className="sb-old sb-two"><div><SendTelegram total={st.telegram_recipients} /><SiteBannerForm total={st.users} banners={st.banners} history={st.banner_history} onChange={(lists) => setSt((x) => ({ ...x, ...lists }))} /></div><div><SentMessages refresh={st.sent_7d} /><BotSettings /></div></div>
        : <div className="sb-old"><DataPage onPoolChanged={onPoolChanged} /></div>}
    </div>
  );
}

const SERIES = [["logins", "Sign-ins"], ["signups", "Sign-ups"], ["demos", "Demo visits"], ["alerts", "Telegram alerts"]];

function Activity({ st }) {
  const [series, setSeries] = useState("logins");
  const days = st.by_day[series], total = (k) => st.by_day[k].reduce((t, d) => t + d.n, 0), peak = Math.max(1, ...days.map((d) => d.n));
  const extra = { logins: `${st.login_emails_24h} links emailed in 24 hours`, signups: `${st.new_7d} this week`, alerts: `${st.sent_7d} this week` }[series];
  const of = (n) => `${st.users ? Math.round((100 * n) / st.users) : 0}% of users`;
  const kinds = [["Users", st.users - st.premium - st.admins], ["Premium", st.premium], ["Admins", st.admins]];
  return (
    <>
      <dl className="sb-stats">
        <div className="lead"><dt>{st.online > 0 && <i className="ap-online" />}On the site now</dt><dd><Num>{st.online}</Num></dd><dd className="sb-stat-note">{of(st.online)}</dd></div>
        <div><dt>Active today</dt><dd><Num>{st.active_24h}</Num></dd><dd className="sb-stat-note">{of(st.active_24h)}</dd></div>
        <div><dt>Active this week</dt><dd><Num>{st.active_7d}</Num></dd><dd className="sb-stat-note">{of(st.active_7d)}</dd></div>
        <div><dt>Telegram linked</dt><dd><Num>{st.telegram_linked}</Num></dd><dd className="sb-stat-note">{of(st.telegram_linked)}</dd></div>
      </dl>
      <div className="sb-activity">
        <Section title="Last 14 days" note={[`${days.at(-1).n} today`, extra].filter(Boolean).join(", ")}>
          <div className="sb-seriespick" role="group" aria-label="What to chart">{SERIES.map(([k, l]) => <button key={k} type="button" aria-pressed={series === k} onClick={() => setSeries(k)}><span>{l}</span><b>{total(k)}</b></button>)}</div>
          <div className="sb-columns" role="img" aria-label={days.map((d) => `${shortDay(d.day)}: ${d.n}`).join(", ")}>
            {days.map((d, i) => <span key={d.day} data-tip={`${shortDay(d.day)}: ${d.n}`}><small>{d.n || ""}</small><i className={i === days.length - 1 ? "now" : ""} style={{ height: `calc((100% - 20px) * ${d.n / peak})` }} /><em>{i % 2 ? "" : shortDay(d.day).replace(/^\D+/, (m) => (i === 0 ? m : ""))}</em></span>)}
          </div>
        </Section>
        <Section title="Accounts" note={`${st.users} in total`}>
          <div className="sb-stack">{kinds.map(([l, n], i) => n > 0 && <i key={l} className={`k${i}`} style={{ flexGrow: n }} />)}</div>
          <dl className="sb-kinds">{kinds.map(([l, n], i) => <div key={l}><dt><i className={`k${i}`} />{l}</dt><dd>{n}</dd></div>)}</dl>
        </Section>
      </div>
    </>
  );
}

function DeepSeek() {
  const { ds, error } = useDeepSeek();
  if (!ds) return error ? <Err>{error}</Err> : <Skeleton kind="adminAi" />;
  const { usage, balance } = ds, days = usage.by_day, peak = Math.max(1, ...days.map((d) => d.n));
  return (
    <div className="sb-ai" data-testid="admin-deepseek">
      <Err>{error}</Err>
      <Section title="DeepSeek" note={ds.model || "No model"}><dl className="sb-stats">
        <div className="lead"><dt>Balance left</dt><dd data-testid="ai-balance">{balance?.amounts.length ? balance.amounts.map((b) => <span key={b.currency}>{money(b.total, b.currency)}</span>) : "-"}</dd><dd className={`sb-stat-note ${balance?.available === false ? "sb-bad" : ""}`}>{ds.configured ? balanceNote(balance) : "Add DEEPSEEK_API_KEY to turn it on"}</dd></div>
        <div><dt>Requests today</dt><dd><Num>{usage.today.requests}</Num></dd><dd className="sb-stat-note">{usage.today.failed} failed</dd></div>
        <div><dt>Tokens, 30 days</dt><dd>{tokens(usage.month.cached + usage.month.fresh + usage.month.output)}</dd><dd className="sb-stat-note">{usage.month.requests != null ? `${usage.month.requests} requests` : ""}</dd></div>
        <div><dt>Est. cost, 30 days</dt><dd>{money(usage.month.cost)}</dd><dd className="sb-stat-note">{money(usage.today.cost)} today</dd></div>
      </dl></Section>
      <div className="sb-activity">
        <Section title="Requests, last 14 days" note={sinceText(usage)}>
          <div className="sb-columns" role="img" aria-label={days.map((d) => `${shortDay(d.day)}: ${d.n}`).join(", ")}>
            {days.map((d, i) => <span key={d.day} data-tip={`${shortDay(d.day)}: ${d.n} requests, ${money(d.cost)}`}><small>{d.n || ""}</small><i className={i === days.length - 1 ? "now" : ""} style={{ height: `calc((100% - 20px) * ${d.n / peak})` }} /><em>{i % 2 ? "" : shortDay(d.day).replace(/^\D+/, (m) => (i === 0 ? m : ""))}</em></span>)}
          </div>
        </Section>
        <Section title="By use" note="Last 30 days">{usage.by_kind.length ? <KindTable usage={usage} className="sb-table" /> : <p className="sb-quiet">Nothing yet.</p>}</Section>
      </div>
      <Section title="Usage"><div className="sb-scroll"><UsageTable usage={usage} className="sb-table" /></div></Section>
      <Section title="Waiver forecast test" note={forecastNote(ds.forecasts)}><div className="sb-scroll"><ForecastTest f={ds.forecasts} className="sb-table" /></div></Section>
      {usage.recent.length > 0 && <Section title="Latest requests"><div className="sb-scroll"><RecentTable usage={usage} className="sb-table" /></div></Section>}
    </div>
  );
}

function Users({ st, a }) {
  return (
    <div className="sb-scroll"><table className="sb-table sb-users">
      <thead><tr><th>Email</th><th>Type</th><th>Last seen</th><th>Joined</th><th>League and team</th><th>Telegram</th></tr></thead>
      <tbody>{st.recent.map((u) => (
        <tr key={u.id}>
          <td><Copy text={u.email} /></td>
          <td>{u.role === "owner" ? KIND.owner : <select value={u.role} onChange={(e) => a.setRole(u, e.target.value)} aria-label={`Account type for ${u.email}`} data-testid={`role-${u.id}`}>{["user", "premium", "admin"].map((r) => <option key={r} value={r}>{KIND[r]}</option>)}</select>}</td>
          <td>{u.online ? <><i className="ap-online" />Now</> : when(u.last_seen)}</td><td>{when(u.created_at)}</td>
          <td>{u.leagues.length ? u.leagues.map((l) => (
            <span key={l.id} className="sb-user-league"><span>{l.name || l.id}</span>
              {l.people.length > 0 && <select value={l.people.find((p) => p.me)?.id ?? ""} onChange={(e) => a.setYou(u, l, e.target.value)} aria-label={`Who ${u.email} is in ${l.name || l.id}`}>{!l.people.some((p) => p.me) && <option value="" disabled>Not set</option>}{l.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
              <button type="button" className="sb-icon-btn" onClick={() => a.removeLeague(u, l)} aria-label={`Remove ${u.email} from ${l.name || l.id}`} data-testid={`remove-${l.id}`}><Icon name="x" /></button></span>
          )) : "-"}</td>
          <td>{u.telegram ? <>{u.tg_name || "Linked"}<small>{u.sent_7d} this week{u.last_sent ? `, last ${when(u.last_sent)}` : ""}</small></> : "-"}</td>
        </tr>
      ))}</tbody>
    </table></div>
  );
}
