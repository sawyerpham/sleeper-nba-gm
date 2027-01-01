import { CONTACT, OWNER } from "./site.js";

const Out = ({ to, children }) => <a href={to} target="_blank" rel="noopener">{children}</a>;

export function Consent({ checked, onChange }) {
  return (
    <label className="consent">
      <input type="checkbox" required checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid="login-agree" />
      <span>I'm 13 or older and agree to the <Out to="/terms">Terms of service</Out>. The <Out to="/privacy">Privacy policy</Out> says what we keep.</span>
    </label>
  );
}

export function About() {
  return (
    <p className="about-app small muted" data-setting="about" data-testid="about">Run by {OWNER}. Not affiliated with the NBA, Sleeper or ESPN.{" "}
      <span><Out to="/privacy">Privacy</Out> <Out to="/terms">Terms</Out> <a href={`mailto:${CONTACT}`}>Contact</a></span></p>
  );
}

export function SkipLink() {
  const go = (e) => { e.preventDefault(); document.getElementById("main")?.focus(); };
  return <a className="skip-link" href="#main" onClick={go}>Skip to content</a>;
}
