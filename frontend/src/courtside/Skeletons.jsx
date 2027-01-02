import Icon from "../core/Icon.jsx";
import { RANK_STATS, TABS } from "../core/PlayerSidebar.jsx";
import { PosTag } from "../core/Pos.jsx";
import shared, { DepthChart, DraftRankings, KindRows, OrderBar, Pickers, RecentRows, UsageRows } from "../core/SharedSkeletons.jsx";
import { DIVISIONS } from "../core/divisions.js";
import { Lines, Pic, POSITIONS, PosTags, T, cells, many, nameWidth, usePremium } from "../core/skel.jsx";
import SearchInput from "../core/SearchInput.jsx";
import { Title } from "../core/Title.jsx";
import { BOX_COLS, TEAM_TABS, useMedia, useMobile } from "../lockin/SeasonPage.jsx";
import { BOX } from "./Cards.jsx";
import { STATS as PLAYER_STATS, TEAM_STATS, VIEWS, saved } from "./Research.jsx";
import { LEGEND } from "./Today.jsx";
import { BEST_PICKS, BEST_STATS, FIRST_PICKS, LINES as DRAFT_LINES, LOOK_STATS, STAR_STATS, STATS as DRAFT_STATS } from "../lockin/draftClass.jsx";
import { PICKUP_COLS, PICKUPS_NOTE, PICKUPS_SHOWN } from "../core/pickups.js";
import { STATS as WAIVER_STATS } from "./Waivers.jsx";
import { PageHead, Section, ShotClock, Tabs } from "./parts.jsx";

const idle = () => {};
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const FACTS = ["Position rank", "Overall", "Rostered", "Started", "Height", "Weight", "Age", "Experience"];
const AWARDS = ["Best team", "Worst team", "Most efficient", "Least efficient", "Highest points in a loss", "Lowest points in a win"];

const Person = ({ i = 0, size, sub = true }) => (
  <span className="sb-who"><Pic size={size} /><span className="sb-who-text">
    <span className="sb-who-name"><b><T w={nameWidth(i)} /></b></span>
    {sub && <span className="sb-who-sub"><span><T w={2.2} /></span><span><PosTags i={i} /></span></span>}
  </span></span>
);
const Mgr = ({ i = 0, size = "sm", sub }) => <span className="sb-mgr"><Pic size={size} /><span className="sb-mgr-text"><b><T w={nameWidth(i) + 1} /></b>{sub && <span><T w={11} /></span>}</span></span>;
const Tabbed = ({ items, value }) => <Tabs label="" prefix="" items={items} value={value} onPick={idle} />;

const Side = ({ right }) => (
  <div className={`sb-side ${right ? "right" : ""}`}>
    <div className="sb-side-team"><Pic /><div><h2><T w={7.5} /></h2><p><span><T w={11} /></span></p></div></div>
    <div className="sb-score"><T>00.00</T></div>
    <dl>{[["Expected", "000.00"], ["Locked", "0"], ["Games left", "00"]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd><T>{v}</T></dd></div>)}</dl>
  </div>
);

const hasGame = (row, day) => (row * 3 + day * 5) % 7 < 3;
const Leaf = ({ side }) => (
  <div className={`sb-leaf ${side}`}>
    <div className="sb-line sb-days"><span className="sb-slot" /><h3><T w={8} /></h3>{DAYS.map((d) => <span key={d}><b>{d}</b><small><T>00</T></small></span>)}</div>
    {[["", 10], ["Bench", 5], ["Injured reserve", 2]].map(([label, n]) => (
      <div key={label} className="sb-part">{label && <h4>{label}</h4>}
        {many(n, (i) => (
          <div className="sb-line"><span className="sb-slot"><T w={1.6} /></span>
            <button type="button" className="sb-line-who"><span><Pic /></span><span><b><T w={nameWidth(i)} /></b><small><T w={4.5} /></small></span></button>
            {DAYS.map((d, k) => <div key={d} className="sb-day">{hasGame(i, k) && <span className="sb-cell"><b><T>00.00</T></b>{k < 3 && <small className="sb-est"><T>00.00</T></small>}<small><T w={2.4} /></small>{k > 2 && <small><T w={1.4} /></small>}</span>}</div>)}
          </div>
        ))}
      </div>
    ))}
  </div>
);

function Week() {
  const mobile = useMobile(), single = useMedia("(max-width: 1399px)");
  return (
    <>
      <nav className="sb-ticker">{many(6, (i) => <div>{many(2, (k) => <button type="button"><Pic size="sm" /><span><T w={nameWidth(i + k * 3)} /></span><small><T>00%</T></small><b><T>00.00</T></b></button>)}</div>)}</nav>
      <section className="sb-board"><Side /><ShotClock value={0}><strong><T>00.0%</T></strong><span>to win</span></ShotClock><Side right /></section>
      <div className="sb-decide">
        <Section title="Lock or wait" note="Your win chance if you lock the score, against waiting" className="sb-locks">
          <div className="sb-lock-list">
            <div className="sb-lock-head"><span>Finished game</span><span className="sb-key"><i className="lock" />Lock<i className="wait" />Wait</span><span>Lock gains</span></div>
            {many(3, (i) => (
              <button type="button" className="sb-lock">
                <span className="sb-lock-who"><Pic /><span><b><T w={nameWidth(i)} /></b><small><T w={7} /></small></span></span>
                <span className="sb-track"><i className="line" /></span>
                <span className="sb-gain"><T>+0.0%</T></span>
              </button>
            ))}
          </div>
        </Section>
        <Section title="Up next" className="sb-next">
          <ol>
            <li className="sb-stop"><header><b>Now</b></header><p><T w={7} /></p></li>
            {many(3, (i) => <li className="sb-stop"><header><b><T w={6} /></b><span><T w={4.5} /></span></header><ul>{many(i ? 1 : 2, (k) => <li><span className="sb-call"><T w={nameWidth(i + k) + 6} /></span></li>)}</ul></li>)}
          </ol>
        </Section>
        <Section title="NBA games" className="sb-slate" tools={mobile && <button type="button" className="sb-text-btn"><T w={3.5} /></button>}>
          {!mobile && [1, 1, 2, 1, 3].map((n, g) => (
            <div key={g} className="sb-tip"><h3><T w={3.5} /></h3>
              {many(n, () => <div className="sb-game">{many(2, () => <span><Pic size="sm" kind="" /><T w={2.4} /><small><T w={2.4} /></small></span>)}</div>)}</div>
          ))}
        </Section>
      </div>
      <Section title="Lineup" className="sb-book-sec" note={LEGEND} tools={single && <span className="sb-seg"><button type="button" aria-pressed="true"><T w={6} /></button><button type="button" aria-pressed="false"><T w={6} /></button></span>}>
        <div className={`sb-book ${single ? "" : "two"}`} style={{ "--days": 7 }}><Leaf side="left" />{!single && <Leaf side="right" />}</div>
      </Section>
    </>
  );
}

const Best = () => (
  <div className="sb-scroll"><table className="sb-table sb-best">
    <thead><tr><th className="num">#</th><th>Player</th><th className="num">FP</th>{["PTS", "REB", "AST", "STL", "BLK"].map((k) => <th key={k} className="num">{k}</th>)}{["FG", "3PT", "FT", "MIN"].map((k) => <th key={k} className="num hide-m">{k}</th>)}<th>Game</th></tr></thead>
    <tbody>{many(10, (i) => (
      <tr><td className="num rank">{i + 1}</td><td><Person i={i} /></td><td className="num big"><T>00.00</T></td>{cells(5, "00")}{cells(4, "00-00", "num hide-m")}
        <td><button type="button" className="sb-gameline"><span><T w={9} /></span><small><T w={4.5} /></small></button></td></tr>
    ))}</tbody>
  </table></div>
);

const Brief = () => <Section title="Daily report" className="sb-brief">{["Your team", "Around the NBA"].map((x) => <article key={x}><h3>{x}</h3><p><Lines n={3} phone={6} /></p></article>)}</Section>;
const Report = () => (
  <div className="sb-report">
    <Section title={<>Week <T>00</T> efficiency</>} note={<span className="sb-legend"><span><i className="bar" />Points locked</span><span><i className="bar rest" />Left on the bench</span></span>}>
      <ol className="sb-eff">{many(12, (i) => <li><button type="button"><Mgr i={i} /><span className="sb-eff-bar" style={{ width: `${95 - i * 4}%` }} /><span className="sb-eff-num"><b><T>00%</T></b><small><T w={8} /></small></span></button></li>)}</ol>
    </Section>
    <Section title="Awards"><dl className="sb-awards">{AWARDS.map((k, i) => <div key={k}><dt>{k}</dt><dd><Mgr i={i} /><b><T>000.0</T></b></dd></div>)}</dl></Section>
  </div>
);
const League = () => (
  <>
    {usePremium() && <Brief />}
    <div className="sb-league-top">
      <Section title="Standings">
        <table className="sb-table sb-standings">
          <thead><tr><th className="num">#</th><th>Team</th><th>Record</th><th className="hide-s">Streak</th>{["PF", "PA", "Diff", "FAAB"].map((k) => <th key={k} className="num">{k}</th>)}</tr></thead>
          <tbody>{many(12, (i) => (
            <tr><td className="num rank">{i + 1}</td><td><Mgr i={i} size="" /></td><td><T>0-0</T></td><td className="hide-s"><T>W0</T></td>
              <td className="num strong"><T>0000.00</T></td><td className="num"><T>0000.00</T></td><td className="num"><span className="sb-diff"><i /><T>+000.0</T></span></td><td className="num"><T>$00</T></td></tr>
          ))}</tbody>
        </table>
        <p className="sb-foot"><T w={11} /></p>
      </Section>
      <Section title="Matchups" className="sb-games">
        {many(6, (i) => (
          <div className="sb-pair">{many(2, (k) => <button type="button"><Mgr i={i + k * 3} /><span className="exp"><T>000.00</T></span><b><T>00.00</T></b><small><T>00.0%</T></small></button>)}<i className="sb-share" /></div>
        ))}
      </Section>
    </div>
    <Section title="Best games this week"><Best /></Section>
    <Report />
  </>
);

const NoteLines = ({ i, plain }) => {
  const premium = usePremium();
  return (
  <article className={`sb-note-item ${plain ? "plain" : ""}`}>
    <time><T w={plain ? 3 : 4} /></time>
    <div><h3><T w={nameWidth(i) + 9} /></h3><p><Lines n={2} /></p>{premium && !plain && <p className="sb-take"><Lines n={1} last={70} /></p>}
      {!plain && <div className="sb-byline"><button type="button"><Pic size="sm" /><b><T w={nameWidth(i)} /></b></button><span><T w={2.2} /></span><span><PosTags i={i} /></span></div>}</div>
  </article>
  );
};
const Notes = () => many(5, (i) => <NoteLines i={i} />);
const Why = ({ i }) => usePremium() && <p><Lines n={1 + ((i * 2) % 4)} /></p>;

const InjuredRows = ({ n, i, bench }) => <ul>{many(n, (k) => <li className={bench ? "bench" : ""}><button type="button"><T w={nameWidth(i + k)} /></button><T w={2} /><span><T w={4} /></span></li>)}</ul>;
const Injuries = () => many(8, (i) => (
  <section><button type="button" className="sb-inj-team"><Pic size="sm" kind="" /><b><T w={nameWidth(i) + 2} /></b><span><T w={9} /></span></button>
    <InjuredRows n={2 + (i % 3)} i={i} /><h3 className="sb-inj-bench">Bench</h3><InjuredRows n={2} i={i + 3} bench /></section>
));

const News = () => (
  <div className="sb-news">
    <div className="sb-feed">
      <div className="sb-filters">
        <Tabbed value="mine" items={[["mine", "My team"], ["watched", "Watched"], ["league", "League"]]} />
        <div className="sb-filter-row"><SearchInput value="" onChange={idle} /><select><option>All NBA teams</option></select><label className="sb-check"><input type="checkbox" />Injuries only</label></div>
      </div>
      <div>{[3, 4].map((n, d) => <section key={d} className="sb-newsday"><h2><T w={8} /></h2>{many(n, (i) => <NoteLines i={i + d} />)}</section>)}</div>
    </div>
    <Section title="Injuries by team" note="Most starters out first" className="sb-injuries"><Injuries /></Section>
  </div>
);

const Waivers = () => (
  <div>
    <div className="sb-run">
      <div className="lead"><span>Claims run in</span><strong><T w={3.4} /></strong><small><T w={16} /></small></div>
      <div><span>FAAB left</span><strong><T>$00</T></strong><i className="sb-meter" /><small><T w={8} /></small></div>
      <div className="drops"><span>Your lowest forecasts, FP/G</span><ul>{many(2, (i) => <li><button type="button"><T w={nameWidth(i)} /></button><b><T>0.0</T></b></li>)}</ul></div>
    </div>
    <div className="sb-watch">
      <Section title="Best free agent by position" note="Forecast FP/G">
        <ol className="sb-bypos">{POSITIONS.map((pos, i) => <li key={pos}><PosTag text={pos} /><Person i={i} /><b><T>0.0</T></b><Why i={i + 2} /></li>)}</ol>
      </Section>
      <Section title="On the rise" note="Last 7 days against the 3 weeks before">
        <table className="sb-table sb-rise"><thead><tr><th>Player</th>{["Minutes", "FP/G", "Forecast"].map((k) => <th key={k} className="num">{k}</th>)}</tr></thead>
          <tbody>{many(5, (i) => <tr><td><Person i={i + 2} /><Why i={i} /></td><td className="num"><small><T>00</T></small><T>00</T></td><td className="num"><small><T>0.0</T></small><T>0.0</T></td><td className="num strong"><T>0.0</T></td></tr>)}</tbody></table>
      </Section>
    </div>
    <Section title="Best available" note={<T w={17} />}>
      <div className="sb-scroll sb-claims"><table className="sb-table">
        <thead><tr><th>Player</th>{["Forecast", "Gain", ...WAIVER_STATS.map(([, l]) => l), "Rostered", "Started", "Games left", "Next week"].map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
        <tbody>{many(12, (i) => <tr><td><Person i={i} /></td>{cells(1, "0.0", "num strong")}{cells(1, "+0.0")}{cells(1, "0.00")}{cells(8)}{cells(2, "00.0%")}{cells(2, "0", "num strong")}</tr>)}</tbody>
      </table></div>
    </Section>
    <Section title="Recent pickups" note={PICKUPS_NOTE}>
      <div className="sb-scroll"><table className="sb-table sb-pickups">
        <thead><tr><th>Player</th><th>Manager</th>{PICKUP_COLS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
        <tbody>{many(PICKUPS_SHOWN, (i) => <tr><td><Person i={i} /></td><td><Mgr i={i + 2} sub /></td>{PICKUP_COLS.map(([k, l]) => <td key={k} data-l={l} className="num"><T>00.0</T>{(k === "at" || k === "after") && <small><T w={6} /></small>}</td>)}</tr>)}</tbody>
      </table></div>
    </Section>
  </div>
);

const Chips = ({ children }) => <div className="sb-chips">{children}</div>;

const BestShape = () => (
  <ol className="dl-best">{many(BEST_PICKS, (i) => <li><button type="button" disabled><Pic size="lg" /><span className="dl-best-who"><b><T w={nameWidth(i)} /></b><span><T w={3} /></span></span><span className="dl-best-stats">{BEST_STATS.map(([k, l]) => <span key={k}><b><T>00.0</T></b><small>{l}</small></span>)}</span></button></li>)}</ol>
);
const LookRows = ({ n }) => (
  <table className="sb-table sb-picks sb-look">
    <thead><tr><th className="num">#</th><th>Player</th><th>Drafted by</th>{LOOK_STATS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
    <tbody>{many(n, (i) => <tr><td className="num rank"><T>0</T></td><td><Person i={i} size="sm" /></td><td><span className="nd-by"><Pic kind="" /><T w={2.4} /></span></td>{cells(LOOK_STATS.length)}</tr>)}</tbody>
  </table>
);
const DraftLook = () => <><Section title="Best so far"><BestShape /></Section><Section title={`First ${FIRST_PICKS} picks`}><LookRows n={FIRST_PICKS} /></Section></>;

const NbaDraft = ({ owned = true }) => (
  <>
    <Section title="Best so far" note="NBA career, per game"><ol className="sb-stars">{many(BEST_PICKS, (i) => <li><button type="button" disabled><span className="sb-star-art"><span className="sb-star-pick">Pick<strong><T>0</T></strong></span></span><b><T w={nameWidth(i)} /></b><span className="sb-star-from"><Pic size="sm" kind="" /><span><T w={5} /></span></span><span className="sb-star-stats">{STAR_STATS.map(([k, label]) => <span key={k}><T>00.0</T><small>{label}</small></span>)}</span></button></li>)}</ol></Section>
    <p className="sb-foot"><T w={5} /></p>
    <div className="sb-scroll"><table className="sb-table sb-picks">
      <thead><tr><th className="num">#</th>{["Player", "From", "Drafted by", owned && "Fantasy team"].filter(Boolean).map((l) => <th key={l}>{l}</th>)}{DRAFT_STATS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
      <tbody>
        <tr className="sb-round"><th colSpan={4 + owned + DRAFT_STATS.length}>Round 1</th></tr>
        {many(12, (i) => (
          <tr><td className="num rank">{i + 1}</td><td><Person i={i} /></td>
            <td><span className="sb-who sb-from"><Pic kind="" /><span className="sb-who-text"><span className="sb-who-name"><T w={nameWidth(i) - 2} /></span><span className="sb-who-sub"><T w={3} /></span></span></span></td>
            <td><span className="nd-by"><Pic kind="" /><T w={2.4} /></span></td>{owned && <td><Mgr i={i + 2} /></td>}{cells(DRAFT_STATS.length)}</tr>
        ))}
      </tbody>
    </table></div>
  </>
);

const Drafts = () => (
  <div className="sb-research sb-drafts">
    <aside>
      <SearchInput value="" onChange={idle} />
      <button type="button" className="sb-filter-open">Filters</button>
      <div className="sb-facets">
        <fieldset><legend>Position</legend><Chips>{POSITIONS.map((p) => <button key={p} type="button"><PosTag text={p} /></button>)}</Chips></fieldset>
        {["Fantasy team", "Drafted by", "Conference"].map((l) => <fieldset key={l}><legend>{l}</legend><select><option>Any</option></select></fieldset>)}
        <fieldset><legend>From</legend><div className="sb-options">{many(14, (i) => <label><input type="checkbox" /><Pic size="sm" kind="" /><span><T w={nameWidth(i)} /></span></label>)}</div></fieldset>
      </div>
    </aside>
    <div className="sb-results">
      <header className="sb-draft-year"><select><option>Draft</option></select>
        <span className="sb-arrows">{["chevron-left", "chevron-right"].map((icon) => <button key={icon} type="button" className="sb-icon-btn"><Icon name={icon} /></button>)}</span>
        <span className="sb-seg">{DRAFT_LINES.map(([k, label], i) => <button key={k} type="button" aria-pressed={i === 0}>{label}</button>)}</span></header>
      <NbaDraft />
    </div>
  </div>
);

function Research() {
  const view = saved(), players = view === "players";
  const teamHeads = ["W-L", "PPG", "Opp PPG", "Diff", "FP/G", "FP allowed", ...TEAM_STATS.map(([, l]) => l), "Games"];
  return (
    <div>
      <Tabbed value={view} items={VIEWS} />
      {view === "drafts" ? <Drafts /> : (
        <div className="sb-research">
          <aside>
            <SearchInput value="" onChange={idle} />
            <button type="button" className="sb-filter-open">Filters</button>
            <div className="sb-facets">
              {players && <fieldset><legend>Position</legend><Chips>{POSITIONS.map((p) => <button key={p} type="button"><PosTag text={p} /></button>)}</Chips></fieldset>}
              {Object.entries(DIVISIONS).map(([conf, divs]) => <fieldset key={conf}><legend>{conf}</legend><Chips>{[`All ${conf}`, ...Object.keys(divs)].map((d) => <button key={d} type="button">{d}</button>)}</Chips></fieldset>)}
              {players && <fieldset><legend>Fantasy team</legend><div className="sb-options">{many(14, (i) => <label><input type="checkbox" /><span><T w={nameWidth(i) + 1} /></span></label>)}</div></fieldset>}
            </div>
          </aside>
          <div className="sb-results">
            <p className="sb-foot"><T w={12} /></p>
            <div className="sb-scroll"><table className="sb-table">
              {players ? (
                <><thead><tr><th className="num">#</th><th>Player</th><th>Fantasy team</th>{[...PLAYER_STATS.map(([, l]) => l), "GP", "Age"].map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
                  <tbody>{many(16, (i) => <tr><td className="num rank">{i + 1}</td><td><Person i={i} /></td><td><Mgr i={i + 2} /></td>{cells(1, "00.0", "num strong")}{cells(8)}{cells(2, "00")}</tr>)}</tbody></>
              ) : (
                <><thead><tr><th className="num">#</th><th>Team</th>{teamHeads.map((l) => <th key={l} className="num">{l}</th>)}</tr></thead>
                  <tbody>{many(16, (i) => <tr><td className="num rank">{i + 1}</td><td><span className="sb-who"><Pic kind="" /><span className="sb-who-text"><span className="sb-who-name"><b><T w={nameWidth(i) + 2} /></b></span><span className="sb-who-sub"><span><T w={2.2} /></span><span><T w={4.5} /></span></span></span></span></td>
                    {cells(teamHeads.length)}</tr>)}</tbody></>
              )}
            </table></div>
          </div>
        </div>
      )}
    </div>
  );
}

const Summary = () => (
  <div>
    <dl className="sb-state">{["Owner", "Slot", "Status", "Next game"].map((k, i) => <div key={k}><dt>{k}</dt><dd><T w={[7, 2, 4, 9][i]} /></dd></div>)}</dl>
    <figure className="sb-form">
      <figcaption><b><T>00.00</T></b> FP a game<span><T w={13} /></span></figcaption>
      <div className="sb-form-plot">{many(25, (i) => <button type="button"><i className="sk-bar" style={{ height: `${35 + ((i * 37) % 60)}%` }} /></button>)}</div>
      <div className="sb-form-axis"><span><T w={3} /></span><span><T w={14} /></span><span><T w={3} /></span></div>
    </figure>
    <div className="sb-scroll"><table className="sb-table sb-box">
      <thead><tr><th />{BOX.map(([k]) => <th key={k} className="num">{k}</th>)}</tr></thead>
      <tbody><tr><th><button type="button">Last game<small><T w={8} /></small></button></th>{cells(BOX.length, "00")}</tr><tr><th>Season average</th>{cells(BOX.length)}</tr></tbody>
    </table></div>
    <Section title="Latest news">{many(3, (i) => <NoteLines i={i} plain />)}</Section>
  </div>
);

const Ranks = () => (
  <table className="sb-table sb-ranks"><thead><tr><th>League rank</th><th className="num">Offense</th><th className="num">Defense</th></tr></thead>
    <tbody>{["Points", ...RANK_STATS.map(([, l]) => l)].map((l) => <tr key={l}><td>{l}</td>{many(2, () => <td className="num"><span className="sb-rank"><i /><T>00th</T></span></td>)}</tr>)}</tbody></table>
);
const TeamHead = () => (
  <header className="sb-card-head"><Pic size="lg" kind="" /><div><h2><T w={9} /></h2><p><T w={2.8} /></p></div>
    <dl className="sb-places">{["Overall", <T w={2.4} />, "Fantasy points"].map((k, i) => <div key={i}><dd><T>00th</T></dd><dt>{k}</dt></div>)}</dl></header>
);
const Depth = () => <Section title="Depth chart"><div className="sb-old"><DepthChart /></div></Section>;
const Hurt = () => <Section title="Injuries"><ul className="sb-hurt">{many(4, (i) => <li><Person i={i} size="sm" /><span><T w={5} /></span></li>)}</ul></Section>;
const TeamRoster = () => <><Depth /><Hurt /><Section title="How they rank"><Ranks /></Section></>;
const PlayerTeam = () => <div><TeamHead /><TeamRoster /></div>;
const Team = () => <div><TeamHead /><Tabbed value="roster" items={TEAM_TABS} /><TeamRoster /></div>;

function CardTab({ tab = "summary" }) {
  if (tab === "team") return <PlayerTeam />;
  if (tab === "summary") return <Summary />;
  const Shape = shared[tab];
  return <div className="sb-old"><Shape /></div>;
}

const Player = ({ tab = "summary" }) => (
  <div>
    <header className="sb-card-head"><Pic size="lg" /><div><h2><T w={8} /></h2><p><T w={12} /></p><p className="sb-dim"><T w={12} /></p><p className="sb-dim"><span className="player-origin"><Pic size="sm" kind="" /><T w={8} /></span></p></div><button type="button" className="sb-watch-btn">Watch</button></header>
    <dl className="sb-facts">{FACTS.map((k) => <div key={k}><dt>{k}</dt><dd><T w={2.6} /></dd></div>)}</dl>
    <Tabbed value={tab} items={TABS.map(([k, l]) => [k, l === "Game Log" ? "Game log" : l])} />
    <CardTab tab={tab} />
  </div>
);

const Game = () => (
  <div>
    <div className="sb-final">{many(2, (i) => <div className={i ? "right" : ""}><Pic kind="" /><span><T w={8} /><small><T w={2.6} /></small></span><strong><T>000</T></strong></div>)}<p><T w={3} /><span><T w={8} /></span></p></div>
    <Section title="Most fantasy points"><ol className="sb-top">{many(6, (i) => <li><Person i={i} /><span><T w={9} /></span><b><T>00.00</T></b></li>)}</ol></Section>
    <Tabbed value="a" items={[["a", <T w={8} />], ["b", <T w={8} />]]} />
    <div className="sb-scroll"><table className="sb-table sb-boxscore">
      <thead><tr><th>Player</th><th className="num">FP</th>{BOX_COLS.map(([h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
      <tbody>{many(10, (i) => <tr className={i === 5 ? "bench-start" : ""}><td><Person i={i} size="sm" sub={i % 3 === 0} /></td><td className="num strong"><T>00.00</T></td>{cells(BOX_COLS.length, "00")}</tr>)}</tbody>
    </table></div>
    <Depth />
    <Section title="How they rank"><Ranks /></Section>
  </div>
);

const Draft = () => (
  <div className="sb-draft">
    <PageHead title="Draft" note={<T w={17} />}><button type="button" className="primary">Start draft</button>{["Test sounds", "Draft board", "Export"].map((x) => <button key={x} type="button" className="sb-text-btn">{x}</button>)}</PageHead>
    <i className="sb-meter wide" />
    <div className="sb-turn"><p>Nomination order<button type="button" className="sb-text-btn">Hide order</button></p><OrderBar /></div>
    <div className="sb-draft-body">
      <section className="sb-rankings">
        <Tabbed value="players" items={[["players", "Players"], ["teams", "Managers"], ["nba", "NBA teams"]]} />
        <div className="sb-filter-row"><SearchInput value="" onChange={idle} /><Chips><button type="button" aria-pressed="true">All</button>{POSITIONS.map((p) => <button key={p} type="button" aria-pressed="false"><PosTag text={p} /></button>)}</Chips>
          <label className="sb-check"><input type="checkbox" />Include players I can't roster</label><select><option>Top 150</option></select><button type="button" className="sb-icon-btn"><Icon name="refresh" /></button></div>
        <div className="sb-old sb-rank-scroll"><DraftRankings /></div>
      </section>
      <aside className="sb-rail">
        <Tabbed value="player" items={[["player", "Player"], ["plan", "Spending"], ["market", "Market"]]} />
        <div className="sb-old"><div className="panel muted"><Lines n={2} /></div></div>
      </aside>
    </div>
    <Section title="Draft board" note="Every manager's money and roster">
      <div className="sb-scroll"><table className="sb-board-table">
        <thead><tr><th />{many(12, () => <th><b><T w={5} /></b><strong><T>$000</T></strong><small><T w={4} /></small></th>)}</tr></thead>
        <tbody>{["Cap", "Per slot", "Open"].map((k) => <tr key={k} className="sum"><th>{k}</th>{cells(12, "$00", "")}</tr>)}</tbody>
      </table></div>
    </Section>
  </div>
);

const Bars = () => <div className="sb-columns">{many(14, (i) => <span><small><T>0</T></small><i className="sk-bar" style={{ height: `${20 + ((i * 29) % 60)}%` }} /><em><T w={2} /></em></span>)}</div>;
const StatRow = ({ labels }) => <dl className="sb-stats">{labels.map((k, i) => <div key={k} className={i ? "" : "lead"}><dt>{k}</dt><dd><T>00</T></dd><dd className="sb-stat-note"><T w={6} /></dd></div>)}</dl>;
const AdminActivity = () => (
  <>
    <StatRow labels={["On the site now", "Active today", "Active this week", "Telegram linked"]} />
    <div className="sb-activity">
      <Section title="Last 14 days" note={<T w={13} />}>
        <div className="sb-seriespick">{["Sign-ins", "Sign-ups", "Demo visits", "Telegram alerts"].map((l, i) => <button key={l} type="button" aria-pressed={!i}><span>{l}</span><b><T>00</T></b></button>)}</div><Bars />
      </Section>
      <Section title="Accounts" note={<T w={4} />}><div className="sb-stack"><i className="sk-bar" style={{ flexGrow: 1 }} /></div><dl className="sb-kinds">{["Users", "Premium", "Admins"].map((l, i) => <div key={l}><dt><i className={`k${i}`} />{l}</dt><dd><T>0</T></dd></div>)}</dl></Section>
    </div>
  </>
);
const AdminUsers = () => (
  <div className="sb-scroll"><table className="sb-table sb-users"><thead><tr>{["Email", "Type", "Last seen", "Joined", "League and team", "Telegram"].map((l) => <th key={l}>{l}</th>)}</tr></thead>
    <tbody>{many(8, (i) => <tr><td><T w={nameWidth(i) + 4} /></td><td><T w={4} /></td><td><T w={6} /></td><td><T w={6} /></td><td><T w={nameWidth(i) + 1} /></td><td><T w={5} /></td></tr>)}</tbody></table></div>
);
const Compose = ({ title, rows, action }) => (
  <section className="panel"><Title>{title}</Title>
    <form className="ap-admin-send"><div className="ap-admin-to"><label><input type="checkbox" checked readOnly /> Everyone (<T>0</T>)</label><div className="ap-admin-search"><SearchInput value="" onChange={idle} /></div></div><textarea rows={rows} placeholder="Message" value="" readOnly /><button type="button" className="primary" disabled>{action}</button></form></section>
);
const AdminMessages = () => (
  <div className="sb-old sb-two">
    <div><Compose title="Send on Telegram" rows={3} action="Send" /><Compose title="Site banner" rows={2} action="Post banner" /></div>
    <div><section className="panel"><Title>Telegram messages sent</Title><div className="ap-admin-search"><SearchInput value="" onChange={idle} /></div></section>
      <section className="panel"><Title>Telegram bot</Title><p><T w={16} /></p><form className="ap-admin-bot"><input type="password" autoComplete="off" placeholder="New bot token from @BotFather" value="" readOnly /><button type="button" className="primary" disabled>Set bot</button></form></section></div>
  </div>
);
const DeepSeek = () => (
  <div className="sb-ai">
    <StatRow labels={["Balance left", "Requests today", "Tokens, 30 days", "Est. cost, 30 days"]} />
    <div className="sb-activity"><Section title="Requests, last 14 days" note={<T w={11} />}><Bars /></Section>
      <Section title="By use" note="Last 30 days"><KindRows className="sb-table" /></Section></div>
    <Section title="Usage"><div className="sb-scroll"><UsageRows className="sb-table" /></div></Section>
    <Section title="Latest requests"><div className="sb-scroll"><RecentRows className="sb-table" /></div></Section>
  </div>
);

export default {
  week: Week, league: League, news: News, waivers: Waivers, players: Research, nbaDraft: NbaDraft, draftClass: Drafts, draftLook: DraftLook, best: Best, brief: Brief, report: Report, notes: Notes, injuries: Injuries,
  player: Player, tab: CardTab, team: Team, game: Game, draft: Draft,
  adminActivity: AdminActivity, adminUsers: AdminUsers, adminMessages: AdminMessages, adminAi: DeepSeek,
};
