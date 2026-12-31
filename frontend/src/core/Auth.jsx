import { loadUiPrefs } from "./uiPrefs.js";
import { createContext, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import Icon from "./Icon.jsx";
import { Consent } from "./Policies.jsx";
import { Err, Swap } from "./motion.jsx";

/** Sign-in gate: uses a ?login=<token> from the emailed link, then shows the app for a signed-in user or the email form. */
export const UserContext = createContext(null);

export default function AuthGate({ children, SignIn = Login }) {
  const [user, setUser] = useState(undefined);
  const [error, setError] = useState("");
  useEffect(() => {
    const url = new URL(window.location.href);
    const token = url.searchParams.get("login");
    const got = (u) => { loadUiPrefs(u.ui); setUser(u); };
    const done = () => api.get("/auth/me").then(got).catch(() => setUser(null));
    if (!token) return void done();
    url.searchParams.delete("login");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    api.post("/auth/verify", { token }).then(got).catch((e) => { setError(e.message); done(); });
  }, []);
  if (user === undefined) return null;
  if (!user) return <SignIn error={error} />;
  return <UserContext value={user}>{children(user)}</UserContext>;
}

/** Sign out: ends the session, forgets the chosen league and recent searches (they belong to this account) and goes back to the sign-in form. */
export async function signOut() {
  await api.post("/auth/logout").catch(() => {});
  localStorage.removeItem("da.league");
  localStorage.removeItem("da.recent");
  window.location.reload();
}

export function useSignIn(initial) {
  const [email, setEmail] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initial);
  const field = useRef(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await api.post("/auth/login", { email: email.trim(), agreed });
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  /** Sign in as the read-only demo (a real league) and reload into the app. */
  const demo = async () => {
    setBusy(true); setError("");
    try {
      await api.post("/auth/demo", {});
      try { localStorage.removeItem("da.league"); } catch { /* storage blocked */ }
      window.location.reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return { email, setEmail, agreed, setAgreed, sent, busy, error, field, submit, demo };
}

export function Login({ error: initial }) {
  const { email, setEmail, agreed, setAgreed, sent, busy, error, field, submit, demo } = useSignIn(initial);
  return (
    <main className="ap-login">
      <form className="panel ap-login-card" onSubmit={submit} data-testid="login">
        <span className="ap-brand-icon"><Icon name="ball" /></span>
        <h1>NBA Fantasy</h1>
        {sent ? (
          <p data-testid="login-sent">Check <strong>{email.trim()}</strong> for a sign-in link. It works once and expires in 15 minutes.</p>
        ) : (
          <>
            <p className="muted">Sign in with your email. We'll send you a link, no password needed.</p>
            <label htmlFor="login-email" className="small">Email</label>
            <input ref={field} id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="login-email" />
            <Consent checked={agreed} onChange={setAgreed} />
            <button type="submit" className="primary" disabled={busy || !email.trim()} data-testid="login-submit"><Swap>{busy ? "Sending…" : "Email me a link"}</Swap></button>
            <button type="button" onClick={demo} disabled={busy} data-testid="login-demo">Try the demo</button>
          </>
        )}
        <Err as="p" className="warn-text small" field={field}>{error}</Err>
      </form>
    </main>
  );
}
