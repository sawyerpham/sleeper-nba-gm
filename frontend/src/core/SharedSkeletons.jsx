import { AI_KIND, SPANS } from "./AdminPage.jsx";
import { STATS as DRAFT_STATS } from "../lockin/NbaDrafts.jsx";
import { LOG_COLS } from "../lockin/SeasonProfile.jsx";
import { COLS as RANK_COLS, HEAD as RANK_HEAD } from "../draft/RankingsTable.jsx";
import { KINDS as ALERTS } from "./NotifyPage.jsx";
import Icon from "./Icon.jsx";
import { PosTag } from "./Pos.jsx";
import NeonArrow from "./NeonArrow.jsx";
import SearchInput from "./SearchInput.jsx";
import StatTable from "./StatTable.jsx";
import { Term, TERMS } from "./Terms.jsx";
import { Title } from "./Title.jsx";
import { Lines, Pic, POSITIONS, PosTags, T, cells, many, nameWidth } from "./skel.jsx";

const GENERAL = ["Name", "Season", "Last season", "Game mode", "Waiver runs", "You are", "Draft type", "Nomination order", "Scoring format", "Budget per manager $", "Minimum bid $", "Bid increment $", "Managers"];
const CAREER = ["FP", "PTS", "REB", "AST", "STL", "BLK", "3PM"];
const AVERAGES = ["FP/G", "MPG", "PTS", "REB", "AST", "STL", "BLK", "TO", "FG%", "3PM", "3P%", "FT%", "PF"];

export const FantasyTeam = ({ i = 0, cls, record = true }) => (
  <span className="team-name-tag">
    <Pic size="team-avatar" />
    <span className="team-name-lines">
      <span className={cls}><T w={nameWidth(i)} /></span>
      <span className="small muted team-sub"><span className="team-user"><T w={5} /></span>{record && <span className="team-rec"><T w={2.4} /></span>}</span>
    </span>
  </span>
);

export const Stats = ({ labels, className = "" }) => (
  <div className={`sp-grid sp-fourteen ${className}`}>{labels.map((label) => <div key={label} className="sp-stat"><span>{label}</span><strong><T>00.0</T></strong></div>)}</div>
);
export const Averages = () => <Stats labels={AVERAGES} />;

export const TableWho = ({ i }) => (
  <div className="wv-player"><span className="mu-hs"><Pic /></span><div><strong><T w={nameWidth(i)} /></strong><div className="small muted"><T w={2.4} /> <PosTags i={i} /></div></div></div>
);

const LogTable = ({ n = 14 }) => (
  <StatTable className="sp-log">
    <thead><tr><th>WK</th><th>OPP</th><th>DATE</th>{LOG_COLS.map(([h]) => <th key={h} className="log-cell">{h}</th>)}</tr></thead>
    <tbody>{many(n, (i) => (
      <tr className={i % 6 < 3 ? "wk-alt" : ""}><td><T>0</T></td><td><span className="log-opp"><T w={4} /></span></td><td><T>00/00</T></td>
        {LOG_COLS.map(([h]) => <td key={h} className="num log-cell"><span className="log-box"><T>{h === "FPTS" ? "00.00" : "00"}</T></span></td>)}</tr>
    ))}</tbody>
  </StatTable>
);
const PastLog = () => <><div className="sec log-averages"><Averages /></div><LogTable /></>;
const Log = () => (
  <>
    <div className="log-head"><T w={6} /><span className="log-teams"><span className="team-tag season-team"><Pic size="sm" kind="" /><T w={9} /></span></span></div>
    <PastLog />
  </>
);

const CareerRows = ({ n = 5 }) => many(n, (i) => (
  <details>
    <summary>
      <strong className="career-year"><T>2020-21</T></strong>
      <span className="career-teams"><span className="team-tag season-team"><Pic size="sm" kind="" /><T w={nameWidth(i) + 2} /></span></span>
      <span className="career-line">{CAREER.map((k) => <span key={k}><b><T>00.0</T></b><small>{k}</small></span>)}</span>
    </summary>
  </details>
));
const Career = () => <div className="sec career"><CareerRows n={7} /></div>;

const History = () => (
  <div className="sec">
    <div className="keep-next"><span className="muted">Keep next year</span> <strong><T>$00</T></strong></div>
    <table className="sp-history"><tbody>{many(3, (i) => <tr><td><strong><T w={4} /></strong></td><td><T w={nameWidth(i) + 3} /></td><td className="muted"><T w={6} /></td></tr>)}</tbody></table>
  </div>
);

export const DepthChart = ({ cols = 5 }) => (
  <div className="dg-scroll"><table className="depth-grid small" style={{ "--cols": cols }}>
    <thead><tr><th />{["1st", "2nd", "3rd", "4th", "5th", "6th"].slice(0, cols).map((x) => <th key={x}>{x}</th>)}</tr></thead>
    <tbody>{POSITIONS.map((pos, r) => (
      <tr key={pos} className="dg-row"><td className="dg-pos"><PosTag text={pos} /></td>
        {many(cols, (i) => <td className="dg-cell"><Pic size="sm" /> <span className="dg-name"><T w={nameWidth(r + i) - 2} /></span></td>)}</tr>
    ))}</tbody>
  </table></div>
);

export const DRAFT_PICKERS = ["Draft", "Position", "Team", "From", "College conference", "Fantasy team"];
export const Pickers = ({ names }) => <div className="wv-head players-filters"><SearchInput value="" onChange={() => {}} />{names.map((n) => <div key={n} className="pl-pick"><button type="button" className="pl-pick-btn">{n}<Icon name="chevron-down" /></button></div>)}</div>;

const NbaDraft = () => (
  <div className="players-scroll">
    <StatTable className="wv-table nd-table">
      <thead><tr><th className="num clickable">#</th>{["Player", "Drafted by", "From", "Fantasy owner"].map((l) => <th key={l} className="clickable">{l}</th>)}<th className="nd-level clickable"><div><span>NBA</span></div></th>
        {DRAFT_STATS.map(([k, l]) => <th key={k} className="num clickable">{l}</th>)}</tr></thead>
      <tbody>
        <tr className="log-break"><td colSpan={6 + DRAFT_STATS.length}><div className="log-break-line">Round 1</div></td></tr>
        {many(12, (i) => (
          <tr><td className="num"><strong><T>00</T></strong></td><td><TableWho i={i} /></td>
            <td className="nd-by"><span className="team-tag"><Pic size="sm" kind="" /> <T w={2.4} /></span></td>
            <td className="nd-from"><div><Pic kind="" /><span><T w={nameWidth(i) - 2} /></span></div></td>
            <td className="players-owner"><FantasyTeam i={i} /></td>
            <td className="nd-level"><div><span>NBA</span></div><div className="nd-college"><span>Col<i>lege</i></span></div></td>
            {DRAFT_STATS.map(([k]) => <td key={k} className="num"><div><T>00.0</T></div><div className="nd-college"><T>00.0</T></div></td>)}</tr>
        ))}
      </tbody>
    </StatTable>
  </div>
);

export const OrderBar = () => (
  <div className="order-bar"><span className="small muted" style={{ marginRight: 6 }}>Nomination order</span>
    {many(12, (i) => <div className="order-chip"><button type="button" className="small arrow neon-arrow" disabled={i === 0}><NeonArrow dir="left" /></button><span className="chip-name"><span className="muted small">{i + 1}. </span><T w={nameWidth(i) - 2.8} /></span><button type="button" className="small arrow neon-arrow" disabled={i === 11}><NeonArrow dir="right" /></button></div>)}
  </div>
);

export const DraftRankings = ({ n = 14 }) => (
  <table className="rankings-table">
    <thead><tr>{RANK_COLS.map(([key, term, cls]) => <th key={key} className={cls || ""}>{TERMS[term] ? <Term k={term}>{RANK_HEAD[term]}</Term> : term}</th>)}</tr></thead>
    <tbody>{many(n, (i) => (
      <tr>{RANK_COLS.map(([key, , cls = ""]) => (key === "full_name"
        ? <td key={key}><div className="player-cell"><Pic /><div><div className="player-name"><T w={nameWidth(i)} /></div><div className="player-sub"><T w={9} /></div></div></div></td>
        : key === "pos" ? <td key={key} className="pos-cell"><PosTags i={i} /><div className="pos-rank"><T w={2.6} /></div></td>
        : key === "rank" ? <td key={key} className="rank-cell"><var className="tier-cell sk">T0</var> <span className="rank-num"><T>0</T></span></td>
        : <td key={key} className={cls}><T>00.0</T></td>))}</tr>
    ))}</tbody>
  </table>
);

const Fields = ({ labels }) => <div className="grid3">{labels.map((label) => <label key={label}>{label} <input type="text" value="" readOnly /></label>)}</div>;
const Settings = () => (
  <div>
    <Title>League settings</Title>
    <div className="panel"><Title>General</Title><Fields labels={GENERAL} /></div>
    <div className="panel knobs"><Title>Ranking</Title><div className="small muted"><Lines n={2} /></div>
      <div className="row">{many(4, (i) => <label className="inline"><T w={nameWidth(i) + 3} /> <input type="number" value="" readOnly /></label>)}</div></div>
  </div>
);
const Managers = () => (
  <div className="panel"><Title>Managers (<T>00</T>)</Title>
    <div className="grid2" style={{ marginBottom: 8 }}>
      <div><div className="small muted">Paste names, one per line (or comma-separated), in the order below:</div><textarea rows="3" style={{ width: "100%" }} value="" readOnly /><button type="button">Apply names</button></div>
      <div><div className="small muted">Set every manager at once:</div><div className="row"><label className="inline">budget $<input type="number" value="" readOnly /></label><label className="inline">pace <select><option>(keep)</option></select></label><button type="button">Apply to all</button></div></div>
    </div>
    <table><thead><tr>{["Name", "You", "Budget", "Spend pace", "Aggression", ""].map((l) => <th key={l}>{l}</th>)}</tr></thead>
      <tbody>{many(12, () => <tr><td><input type="text" value="" readOnly /></td><td><input type="radio" checked={false} readOnly /></td><td><input type="number" value="" readOnly /></td><td><select><option>even</option></select></td><td><input type="number" value="" readOnly /></td><td><button type="button">Save</button></td></tr>)}</tbody></table>
  </div>
);
const League = () => (
  <>
    <div className="panel">
      <div className="row"><Title style={{ margin: 0 }}>Sleeper</Title><span className="spacer" /><button type="button" className="primary">Sync from Sleeper</button></div>
      <Title>League activity</Title>
      <div className="activity">{many(15, (i) => <div className="activity-row"><span className="activity-time"><T w={7} /></span><span className="badge" style={{ marginLeft: 0 }}><T w={3.5} /></span><span><Lines n={1} phone={2} last={50 + ((i * 7) % 30)} /></span></div>)}</div>
    </div>
    <Managers />
    <Settings />
  </>
);

export const UsageRows = ({ className }) => (
  <table className={className}><thead><tr><th>Period</th>{["Requests", "Failed", "Tokens in", "Cached", "Tokens out", "Est. cost"].map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
    <tbody>{SPANS.map(([k, label]) => <tr key={k}><td>{label}</td>{cells(6, "000")}</tr>)}</tbody></table>
);
export const KindRows = ({ className }) => (
  <table className={className}><thead><tr><th>Used for</th><th className="num">Requests</th><th className="num">Est. cost</th></tr></thead>
    <tbody>{Object.entries(AI_KIND).map(([k, label]) => <tr key={k}><td>{label}</td>{cells(2, "000")}</tr>)}</tbody></table>
);
export const RecentRows = ({ className }) => (
  <table className={className}><thead><tr>{["Time", "Used for", "Result"].map((l) => <th key={l}>{l}</th>)}{["Tokens in", "Tokens out", "Est. cost"].map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
    <tbody>{many(8, () => <tr><td><T w={7} /></td><td><T w={5} /></td><td><T w={5} /></td>{cells(3, "000")}</tr>)}</tbody></table>
);

const Notify = () => (
  <div className="notify-kinds">{ALERTS.map(([k, label, before, lead, after]) => (
    <label key={k} className="inline notify-kind"><input type="checkbox" checked={false} readOnly />
      <span><strong>{label}</strong> <span className="small muted">— {before}{lead && <>{before && " "}<input type="number" className="notify-lead" value="" readOnly /> {after}</>}</span></span></label>
  ))}
    <label className="inline notify-wpa small">Lock calls only when locking adds at least <input type="number" value="" readOnly /> points of win chance <span className="muted">(0 = every lock call; the card's WPA)</span></label>
  </div>
);

const DraftPlayer = () => (
  <>
    <div className="sec profile-top"><h3><Pic size="lg" /><T w={9} /> <span className="profile-tags"><span><PosTags i={1} /></span></span></h3>
      <div className="profile-facts"><dl className="profile-bio">{["Height", "Weight", "Age", "Exp"].map((k) => <div key={k}><dt>{k}</dt><dd><T w={2.4} /></dd></div>)}</dl></div></div>
    <div className="sec"><Lines n={4} /></div>
    <div className="sec"><Averages /></div>
  </>
);

export default {
  inline: () => <T w={4.5} />,
  pct: () => <T>00.0%</T>,
  pastLog: PastLog, log: Log, careerRows: CareerRows, career: Career, history: History, depth: DepthChart, nbaDraft: NbaDraft,
  settings: Settings, leagueSettings: League, notify: Notify, draftPlayer: DraftPlayer,
};
