import { useEffect } from "react";
import Icon from "./Icon.jsx";
import { CONTACT, OWNER, SOURCE, TERMS_DATE } from "./site.js";

const Mail = () => <a href={`mailto:${CONTACT}`}>{CONTACT}</a>;

function Privacy() {
  return (
    <>
      <p>NBA Fantasy is run by {OWNER}. This page says what the app keeps about you, why, who else sees it and how to have it deleted. Questions and requests: <Mail />.</p>

      <h2>What we keep</h2>
      <div className="legal-table"><table>
        <thead><tr><th scope="col">What</th><th scope="col">Why</th><th scope="col">For how long</th></tr></thead>
        <tbody>
          <tr><th scope="row">Your email, when you joined, when you were last here, and which terms you agreed to and when</th><td>To sign you in</td><td>Until you delete your account</td></tr>
          <tr><th scope="row">Your display settings, chosen leagues, watched players and draft room entries</th><td>To show your league your way</td><td>Until you remove the league or your account</td></tr>
          <tr><th scope="row">League data from Sleeper: managers' names, pictures, rosters, picks and moves</th><td>To work out matchups, waivers and drafts</td><td>Until nobody here uses that league. Saved copies of Sleeper's public answers can stay longer</td></tr>
          <tr><th scope="row">Your Telegram chat number and name, and your alert settings, if you link Telegram</th><td>To send the alerts you choose</td><td>The chat until you unlink it, the settings until you delete your account</td></tr>
          <tr><th scope="row">The text of alerts sent to you, and a record of sign-ins, league lookups and syncs</th><td>To limit misuse and fix problems</td><td>90 days</td></tr>
          <tr><th scope="row">Your IP address when you ask for a sign-in link</th><td>To stop someone sending floods of emails</td><td>Up to 2 days</td></tr>
        </tbody>
      </table></div>
      <p>We don't ask for your name, birthday, location, phone number, payment details or Sleeper password. The people who run the app can see your email, your leagues, when you were last here and the alerts sent to you.</p>

      <h2>Who else gets data</h2>
      <p>We don't sell data, show ads or use analytics or tracking tools. These services do part of the work:</p>
      <ul>
        <li><strong>Resend</strong> delivers the sign-in email, so it gets your email address.</li>
        <li><strong>Oracle Cloud</strong> hosts the app and its data, in the United States.</li>
        <li><strong>Sleeper</strong> gets the username or league number you look up. Our server asks, not your browser.</li>
        <li><strong>Telegram</strong> carries your alerts, if you link it.</li>
        <li><strong>DeepSeek</strong>, an AI company in China, writes the notes marked AI. It gets NBA players' names, statistics and news, including who is on a premium account's roster. It doesn't get your email, name or username.</li>
        <li><strong>Sleeper, ESPN and NBA image servers</strong> send player photos and logos straight to your browser, so they see your IP address.</li>
      </ul>
      <p>If you make a phone widget link, anyone who has the link can read that league's matchup and calls until you turn it off. Links to other sites, such as Watch, follow those sites' own rules.</p>

      <h2 id="cookies">Cookies and browser storage</h2>
      <p>There is one cookie, <code>session</code>. It keeps you signed in for 30 days (24 hours in the demo) and is deleted when you sign out. Your browser also remembers the league, page and theme you last used, your recent searches and which panels are open. None of it is used to track you, and the app needs it to work the way you set it, so there is no cookie banner to answer.</p>

      <h2>Your choices</h2>
      <ul>
        <li><strong>Delete everything:</strong> Settings, Account, Delete account. It takes effect at once. Daily backups still hold a copy until they are deleted 14 days later.</li>
        <li><strong>Can't sign in, or want a copy or a correction:</strong> email <Mail /> from the address on the account. We'll answer within 30 days.</li>
        <li><strong>Stop alerts:</strong> send /stop to the bot, or use Unlink in Settings, Notifications.</li>
        <li><strong>In a league but not a user here?</strong> Your Sleeper name can appear because Sleeper makes league data public. Email us if you don't want it here.</li>
      </ul>
      <p>The only emails we send are the sign-in links someone asks for, so there is no mailing list to leave.</p>

      <h2>Children</h2>
      <p>The app is for people 13 and older. If your country sets a higher age for agreeing to this on your own, a parent or guardian has to agree for you. If a child under 13 has an account, email us and we'll delete it.</p>

      <h2>Changes</h2>
      <p>If this policy changes in a way that matters, we'll update the date above and ask you to agree again when you next sign in.</p>
    </>
  );
}

function Terms() {
  return (
    <>
      <p>These terms cover your use of NBA Fantasy, run by {OWNER} (<Mail />). By signing in you agree to them.</p>

      <h2>Who can use it</h2>
      <p>You have to be 13 or older. If your country sets a higher age for agreeing to terms on your own, a parent or guardian has to agree for you. Use your own email, and only connect leagues you belong to.</p>

      <h2>What it does</h2>
      <p>The app reads your Sleeper league and suggests lineup, waiver and draft moves. It can't change anything in Sleeper: you make every move yourself.</p>
      <p>Win chances, projections and calls are estimates. They can be wrong, late or missing, and they don't promise a result. Notes marked AI are written by a computer and can contain mistakes. Check injuries and lineups in Sleeper before a deadline.</p>
      <p>This is a tool for fantasy leagues, not betting advice.</p>

      <h2 id="refunds">Price and refunds</h2>
      <p>The app is free. It has no payments, subscriptions, trials or fees, so there is nothing to refund. "Premium" is an account type an admin turns on, and it isn't for sale. If that ever changes, the price and refund rules will be shown before anyone pays.</p>

      <h2>Fair use</h2>
      <p>Don't try to break in, get around the limits, overload the app, copy other people's data in bulk or use it to break the law. We can limit or close an account that does.</p>

      <h2>Other companies</h2>
      <p>NBA Fantasy is an independent project. It isn't made, sponsored or approved by the NBA, its teams, Sleeper, ESPN or Telegram. Their names, logos and photos belong to them. We don't control the other sites the app links to.</p>
      <p>The app's own code is open source under the MIT license, <a href={SOURCE}>on GitHub</a>.</p>

      <h2>No warranty</h2>
      <p>The app is provided as it is, without a promise that it will always work or be right. As far as the law allows, we aren't responsible for losses from using it, such as a lost matchup or a missed lock. Nothing here takes away rights the law gives you.</p>

      <h2>Ending and changes</h2>
      <p>You can delete your account at any time in Settings, Account. We may change or shut down the app. If these terms change in a way that matters, we'll update the date above and ask you to agree again when you next sign in.</p>
    </>
  );
}

const PAGES = { "/privacy": ["Privacy policy", Privacy], "/terms": ["Terms of service", Terms] };

export const legalPage = (path) => PAGES[path.replace(/\/+$/, "")];

export default function Legal({ page: [title, Body] }) {
  useEffect(() => { document.title = `${title} · NBA Fantasy`; }, [title]);
  return (
    <div className="legal">
      <header>
        <a href="/"><Icon name="ball" /> NBA Fantasy</a>
        <nav aria-label="Policies"><a href="/privacy" aria-current={Body === Privacy ? "page" : undefined}>Privacy</a><a href="/terms" aria-current={Body === Terms ? "page" : undefined}>Terms</a></nav>
      </header>
      <main data-testid="legal">
        <h1>{title}</h1>
        <p className="muted">Last updated {TERMS_DATE}</p>
        <Body />
      </main>
    </div>
  );
}
