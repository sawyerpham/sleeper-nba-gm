import { Suspense, lazy } from "react";
import Icon from "../core/Icon.jsx";
import { LeagueImport } from "../core/HomePage.jsx";
import { useSignIn } from "../core/Auth.jsx";
import { Consent } from "../core/Policies.jsx";
import { Err, Swap } from "../core/motion.jsx";
import { ShotClock } from "./parts.jsx";

const TeamMap = lazy(() => import("../core/TeamMap.jsx"));

export function Home({ app }) {
  return (
    <div className="sb-home" data-testid="home-page">
      <div className="sb-home-text">
        <h1>Know which game to lock, before the next one tips</h1>
        {app.leagueId ? (
          <><p>{app.leagueName} is connected.</p><div className="sb-home-go"><button type="button" className="primary" onClick={() => app.goTab("season")}>Open today</button><button type="button" onClick={() => app.goTab("standings")}>See the league</button></div></>
        ) : <><p>Connect your Sleeper league to see your win chance and every score you can still lock.</p><LeagueImport setLeagueId={app.setLeagueId} setTab={app.goTab} /></>}
      </div>
      <Suspense fallback={<svg className="teammap" />}><TeamMap /></Suspense>
    </div>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SAMPLE = [
  ["PG", "Guard", [["18.40", "done"], null, ["22.75", "ring"], null, ["17.90", "gone"], null, null]],
  ["SG", "Guard", [null, ["11.25", "done"], null, ["14.60", "due"], null, ["14.20", ""], null]],
  ["SF", "Forward", [["9.80", "done"], null, null, ["12.35", "due"], null, null, ["12.10", ""]]],
  ["PF", "Forward", [null, ["19.15", "ring"], null, null, ["15.40", "gone"], null, ["15.85", "gone"]]],
  ["C", "Center", [["13.05", "done"], null, ["16.20", "done"], null, ["15.75", ""], ["16.10", ""], null]],
];

function Sample() {
  return (
    <figure className="sb-sample" aria-label="Example of a week: a win chance of 68.4% and a lineup with two locked scores">
      <div className="sb-board"><ShotClock value={0.684}><strong>68.4%</strong><span>to win</span></ShotClock></div>
      <table aria-hidden="true"><thead><tr><th />{DAYS.map((d) => <th key={d}>{d}</th>)}</tr></thead><tbody>{SAMPLE.map(([slot, name, days]) => (
        <tr key={slot}><th>{slot}<small>{name}</small></th>{days.map((c, i) => <td key={i} className={i === 3 ? "now" : ""}>{c && <span className={c[1]}>{c[0]}</span>}</td>)}</tr>
      ))}</tbody></table>
      <figcaption>Example week. Circled scores are locked.</figcaption>
    </figure>
  );
}

export function SignIn({ error: initial }) {
  const { email, setEmail, agreed, setAgreed, sent, busy, error, field, submit, demo } = useSignIn(initial);
  return (
    <main className="sb sb-signin">
      <form onSubmit={submit} data-testid="login">
        <span className="sb-logo"><Icon name="ball" size={20} /><span>NBA Fantasy</span></span>
        <h1>Know which game to lock, before the next one tips</h1>
        {sent ? <p data-testid="login-sent">Check <strong>{email.trim()}</strong> for a sign-in link. It works once and expires in 15 minutes.</p> : (
          <>
            <p>For Sleeper lock-in leagues. We email you a link, so there is no password.</p>
            <label htmlFor="login-email">Email</label>
            <input ref={field} id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="login-email" />
            <Err as="p" className="sb-bad" field={field}>{error}</Err>
            <Consent checked={agreed} onChange={setAgreed} />
            <button type="submit" className="primary" disabled={busy || !email.trim()} data-testid="login-submit"><Swap>{busy ? "Sending…" : "Email me a link"}</Swap></button>
            <button type="button" onClick={demo} disabled={busy} data-testid="login-demo">Try the demo</button>
          </>
        )}
      </form>
      <Sample />
    </main>
  );
}
