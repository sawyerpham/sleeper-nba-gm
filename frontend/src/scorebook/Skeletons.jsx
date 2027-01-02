import Icon from "../core/Icon.jsx";
import { RANK_STATS, TABS } from "../core/PlayerSidebar.jsx";
import { PICKUP_COLS, PICKUPS_NOTE, PICKUPS_SHOWN } from "../core/pickups.js";
import SearchInput from "../core/SearchInput.jsx";
import shared, { Averages, DepthChart, DraftRankings, FantasyTeam, KindRows, OrderBar, Pickers, RecentRows, Stats, TableWho, UsageRows } from "../core/SharedSkeletons.jsx";
import StatTable from "../core/StatTable.jsx";
import { NBA_LOGO } from "../core/TeamLink.jsx";
import { Label, SubLabel, Title } from "../core/Title.jsx";
import { Lines, Pic, POSITIONS, PosTags, T, cells, many, nameWidth, usePremium } from "../core/skel.jsx";
import { BEST_PICKS, BEST_STATS, FIRST_PICKS, LOOK_STATS, STATS as DRAFT_STATS } from "../lockin/draftClass.jsx";
import { STATS as PLAYER_STATS, VIEWS } from "../lockin/PlayersView.jsx";
import { BOX_COLS, NARROW, TEAM_TABS, useMedia, useMobile, useThin } from "../lockin/SeasonPage.jsx";
import { saved } from "../courtside/Research.jsx";

const idle = () => {};
const LAST_GAME = ["FP", "MIN", "PTS", "REB", "AST", "STL", "BLK", "TO", "FG", "3PM", "FT", "PF", "+/-"];
const CLAIMS = ["Forecast", "Gain", "FP/G", "PTS", "REB", "AST", "STL", "BLK", "3PM", "3PA", "GP"];
const TEAM_HEADS = ["W-L", "PPG", "Opp PPG", "Diff", "FP/G", "FP allowed", "REB", "AST", "STL", "BLK", "3PM", "3PA", "TO", "Games"];
const LINEUP = [10, 5, 2];

const Tabbed = ({ items, value, className = "", as: Tag = "nav" }) => (
  <Tag className={`profile-tabs ${className}`}>{items.map(([k, l]) => <button key={k} type="button" className={k === value ? "active" : ""}>{l}</button>)}</Tag>
);

const Locks = () => <div className="ap-locks">{many(3, (i) => (
  <span className="ap-lock"><Pic /><span className="ap-lock-main"><strong><T w={nameWidth(i)} /></strong><span><T w={8} /></span><span><T w={10} /></span></span><span className="hub-edge even"><T>+0.0%</T></span></span>
))}</div>;
const Calls = () => many(3, (i) => (
  <div className="ap-row"><span className="ap-call-icon"><T w={1} /></span><span className="ap-call-body"><strong><T w={nameWidth(i) + 6} /></strong></span><span className="ap-call-when wait"><T w={3} /></span></div>
));

const GAME_DAYS = [[0, 2, 4], [0, 1, 3], [1, 2, 4], [0, 2, 3], [1, 3, 4]];
const Chips = ({ i, graph }) => (
  <span className="chips-lane"><span className="chips-row">{GAME_DAYS[i % GAME_DAYS.length].map((d) => (
    <span key={d} className={`game-chip ${graph ? "graph" : ""}`}>
      <span className="gch-day"><T w={graph ? 2 : 4} /></span><span className="gch-fp"><T>00.00</T></span>{d < 2 && <span className="gch-exp"><T>00.00</T></span>}
    </span>
  ))}</span></span>
);
const LineupCard = ({ i, side, row, graph }) => (
  <div className="mu-cell" style={{ gridRow: row }}><div className={`mu-card ${side}`}><div className="mu-top">
    <div className="mu-id"><span className="mu-hs"><Pic /></span><div className="mu-who"><div className="mu-name"><span className="mu-nm"><T w={nameWidth(i)} /></span></div><div className="small muted mu-sub"><PosTags i={i} /></div></div></div>
    <Chips i={i} graph={graph} />
  </div></div></div>
);
const HeadTeam = ({ right }) => {
  const team = <FantasyTeam i={right ? 2 : 0} cls="mc-name" />, now = <span className="mc-points"><T>00.00</T></span>, expected = <span className="mu-exp-total"><T>000.00</T></span>;
  return <div className={`mu-team ${right ? "right" : ""}`}>{right ? <><span className="mu-score">{now}{expected}</span>{team}</> : <>{team}<span className="mu-score">{expected}{now}</span></>}</div>;
};
function Lineup() {
  const thin = useThin(), mobile = useMobile(), graph = useMedia(NARROW);
  const track = "minmax(3.375rem, 1fr)", count = LINEUP.reduce((a, b) => a + b), gaps = LINEUP.length - 1;
  let row = 0;
  return (
    <div className={`panel matchup ${thin ? "thin" : ""} ${mobile ? "mobile" : ""}`}>
      <Title>Lineup</Title>
      <div className="mu-sides">
        <div className="mu-head"><HeadTeam />{!thin && <HeadTeam right />}</div>
        <div className="mu-scroll"><div className="mu-grid" style={{ gridTemplateRows: LINEUP.map((n) => Array(n).fill(track).join(" ")).join(" 16px "), minHeight: count * 54 + gaps * 16 + (count + gaps - 1) * 5 }}>
          {LINEUP.map((n, part) => {
            if (part) row += 1;
            const from = row;
            row += n;
            return (
              <div key={part} className="sk-group">
                {part > 0 && <div className="mu-divider" style={{ gridRow: from }} />}
                {many(n, (i) => {
                  const at = from + i + 1;
                  return <><LineupCard i={at} side="left" row={at} graph={graph} /><div className="mu-slot" style={{ gridRow: at }}><T w={1.8} /></div>{!thin && <LineupCard i={at + 3} side="right" row={at} graph={graph} />}</>;
                })}
              </div>
            );
          })}
        </div></div>
      </div>
    </div>
  );
}

const MatchupSide = ({ i, inStrip, as: Tag = "div" }) => {
  const chance = <span className="small lm-wp"><T>00.0%</T></span>;
  return <Tag className="lm-row"><FantasyTeam i={i} /><span className="lm-score"><span className="mu-exp-total"><T>000.00</T></span><strong><T>00.00</T></strong>{inStrip && chance}</span>{!inStrip && chance}</Tag>;
};

function Week() {
  const mobile = useMobile();
  return (
    <div className="ap-week"><section className="ap-center">
      <div className="ap-widgets">
        <div className="ap-widget"><Title>Win chance</Title><div className="ap-widget-body ap-win-chance"><svg viewBox="0 0 80 80" className="ap-ring"><circle cx="40" cy="40" r="34" className="trk" /></svg><strong className="ap-num"><T>00.0%</T></strong></div></div>
        <div className="ap-widget"><Title>Check-ins</Title><ul className="ap-widget-body ap-check-ins">{many(3, () => <li><strong><T w={6} /></strong><span><T w={4} /></span></li>)}</ul></div>
        <div className="ap-widget ap-lock-widget"><Title>Lockable games</Title><Locks /></div>
      </div>
      <div className="ap-pair">
        <section className="panel ap-group">
          <Title>{mobile ? <button type="button" className="ap-fold"><img className="ap-nba" src={NBA_LOGO} alt="" />NBA games<Icon name="chevron-down" className="ap-call-more" /></button> : <><img className="ap-nba" src={NBA_LOGO} alt="" />NBA games</>}</Title>
          {!mobile && <div className="ap-games">{many(8, (i) => (
            <div className="ap-row ap-game"><span className="ap-teams">{many(2, (k) => <span className="ap-team"><Pic kind="" /><strong><T w={nameWidth(i + k) - 2} /></strong><small className="ap-rec"><T>00-00</T></small></span>)}</span><span className="ap-meta"><span><T w={3.6} /></span><span className="gp-watch"><T w={3.6} /></span></span></div>
          ))}</div>}
        </section>
        <section className="panel ap-group"><Title>Calls</Title><Calls /></section>
      </div>
      <section className="panel ap-strip"><Title>Matchups</Title>
        <div><nav className="ap-matchups">{many(6, (i) => <div>{many(2, (k) => (mobile ? <button type="button"><span className="ap-mu-name"><T w={5} /></span></button> : <MatchupSide as="button" i={i + k * 3} inStrip />))}</div>)}</nav></div>
      </section>
      <Lineup />
    </section></div>
  );
}

const Best = () => <div className="best-games">{many(10, (i) => (
  <div className="best-game"><span className="best-rank">{i + 1}</span><span className="mu-hs"><Pic /></span>
    <div className="best-main"><div><strong><T w={nameWidth(i)} /></strong> <span className="small muted"><PosTags i={i} /></span></div>
      <div className="small muted best-line">{["PTS", "REB", "AST", "STL", "BLK", "FG", "3PT", "FT", "MIN"].map((k) => <span key={k}><T>00</T> {k}</span>)}</div></div>
    <span className="best-fp"><T>00.00</T><small>FP</small></span>
    <div className="best-gamecard">{many(2, () => <div className="best-gc-team"><span className="team-link"><Pic size="sm" kind="" /></span> <T w={2.4} /><strong><T>000</T></strong></div>)}<div className="best-gc-status"><T w={5} /></div></div></div>
))}</div>;

const Tiles = ({ labels, line }) => <div className="wr-grid">{labels.map((label, i) => <div key={label} className="wr-tile"><Label>{label}</Label>{line && i < 2 && <span className="small muted"><T w={15} /></span>}<div className="wr-team"><FantasyTeam i={i} /><strong><T>000.00</T></strong></div></div>)}</div>;
const Brief = () => <div className="panel"><Title>Daily report</Title>{["Your team", "Around the NBA"].map((x) => <div key={x} className="wr-recap"><SubLabel>{x}</SubLabel><p><Lines n={3} phone={6} /></p></div>)}</div>;
const Report = () => (
  <>
    <div className="panel"><Title>Week <T>00</T> report</Title><Tiles labels={["Best team", "Worst team"]} /></div>
    <div className="panel"><Title>League awards</Title><Tiles line labels={["Most efficient manager", "Least efficient manager", "Highest points in a loss", "Lowest points in a win"]} /></div>
    <div className="panel"><Title>Peak performance</Title>{many(12, (i) => <div className="pp-row"><b className="pp-rank">{i + 1}</b><FantasyTeam i={i} record={false} /><span className="small muted pp-pts"><T w={10} /></span><strong className="pp-pct"><T>00%</T></strong><span className="pp-bar" /></div>)}</div>
  </>
);
const League = () => (
  <>
    {usePremium() && <Brief />}
    <div className="panel"><Title>Matchups</Title><div className="league-matchups">{many(6, (i) => <div className="lm-card">{many(2, (k) => <MatchupSide i={i + k * 3} />)}</div>)}</div></div>
    <div className="panel"><Title>Best games</Title><Best /></div>
    <div className="panel ap-st"><Title>Standings</Title>
      <div className="ap-st-head"><button type="button" className="on">#<i>▲</i></button><span>Team</span>{["PF", "PA", "Diff", "FAAB"].map((k) => <button key={k} type="button">{k}<i /></button>)}</div>
      {many(12, (i) => (
        <div className="ap-st-row"><b className="ap-st-rank">{i + 1}</b><button type="button" className="ap-st-team"><FantasyTeam i={i} /></button><strong className="ap-st-num ap-st-pf"><T>0000.00</T></strong><span className="ap-st-num ap-st-pa"><T>0000.00</T></span><b className="ap-st-num ap-st-diff"><T>+000.00</T></b><span className="ap-st-faab"><T>$00</T></span></div>
      ))}
    </div>
    <Report />
  </>
);

const Injuries = () => many(10, (i) => (
  <div className="tr-team"><span className="muted tr-rank">{i + 1}</span><Pic kind="" />
    <div className="tr-body"><div className="tr-top"><strong><T w={nameWidth(i) + 1} /></strong><span className="tr-counts"><T w={5} /></span></div>
      <div className="tr-names">{many(3 + (i % 3), (k) => <div className="tr-player"><Pic size="sm" /><T w={nameWidth(i + k)} /> <span className="muted small tr-why"><T w={5} /></span></div>)}</div></div></div>
));
const Note = ({ i }) => (
  <div className="news-item">
    <div className="news-head"><span className="news-player"><Pic /> <strong><T w={nameWidth(i)} /></strong></span><span className="small"><PosTags i={i} /></span><span className="small muted"><span className="team-tag"><Pic size="sm" kind="" /> <T w={2.4} /></span></span><span className="small muted news-time"><T w={8} /></span></div>
    <div className="news-title"><T w={nameWidth(i) + 8} /></div>
    <div className="small news-story"><Lines n={2} /></div>
    {usePremium() && <div className="small news-ai"><Lines n={1} last={60} /></div>}
  </div>
);
const Notes = () => many(6, (i) => <Note i={i} />);
function News() {
  const mobile = useMobile();
  return (
    <div className="news-wrap">
      {!mobile && <div className="panel news-teams"><Title>Teams report</Title><Injuries /></div>}
      <div className="news-col">
        <div className="panel news-filters">
          {mobile && <button type="button">Teams report</button>}
          <SearchInput value="" onChange={idle} /><details className="team-pick"><summary>All NBA teams</summary></details>
          <label className="inline"><input type="checkbox" /> Injuries only</label>
        </div>
        <Tabbed as="div" className="news-tabs" value="mine" items={[["mine", "My team"], ["watched", "Watched"], ["league", "League-wide"]]} />
        <div className="news-list"><div className="panel news"><Notes /></div></div>
      </div>
    </div>
  );
}

const Waivers = () => {
  const premium = usePremium();
  return (
  <>
    <div className="panel waivers wv-run"><div className="wv-head"><span className="wv-next">Next run <strong><T w={6} /></strong></span><span className="wv-chip"><T w={5} /></span><span className="wv-chip"><T w={11} /></span><span className="wv-faab"><span className="wv-meter" /><T w={4.5} /></span></div></div>
    <div className="panel waivers"><Title>Free agents to watch</Title>
      <div className="fw-grid">{many(9, (i) => (
        <div className="wr-tile fw-card">
          <span className="fw-head"><span className="mu-hs"><Pic /></span><span className="fw-who"><strong><T w={nameWidth(i)} /></strong><span className="small muted"><T w={2.4} /> <PosTags i={i} /></span></span></span>
          <span className="fw-tags"><span className="fact"><T w={9} /></span></span>
          <span className="fw-stats">{["MIN", "FP/G", "Forecast"].map((k) => <span key={k} className="fw-stat"><small>{k}</small><T w={5} /></span>)}</span>
          {premium && <span className="fw-why"><Lines n={2 + ((i * 3) % 4)} /></span>}
        </div>
      ))}</div>
      <div className="small muted wv-weak"><T w={24} /></div>
    </div>
    <div className="panel waivers">
      <div className="wv-head"><Title>Best available</Title></div>
      <StatTable className="wv-table wv-claims">
        <thead><tr><th>Player</th>{CLAIMS.map((l) => <th key={l} className="num clickable">{l}</th>)}{[["Rostered", "Rost."], ["Started", "Start"], ["Games this week", "This wk"], ["Games next week", "Next wk"]].map(([l, s]) => <th key={l} className="num clickable" data-short={s}>{l}</th>)}</tr></thead>
        <tbody>{many(12, (i) => <tr><td><div className="wv-player"><Pic /><div><strong><T w={nameWidth(i)} /></strong><div className="small muted"><T w={2.4} /> <PosTags i={i} /></div></div></div></td>{cells(11)}{cells(2, "00.0%")}{cells(2, "0")}</tr>)}</tbody>
      </StatTable>
    </div>
    <div className="panel waivers">
      <div className="wv-head"><Title>Recent pickups</Title><span className="small muted">{PICKUPS_NOTE}</span></div>
      <StatTable className="wv-table wv-pickups">
        <thead><tr><th className="clickable">Player</th><th className="clickable">Manager</th>{PICKUP_COLS.map(([k, l]) => <th key={k} className="num clickable">{l}</th>)}</tr></thead>
        <tbody>{many(PICKUPS_SHOWN, (i) => <tr><td><div className="wv-player"><Pic /><div><strong><T w={nameWidth(i)} /></strong><div className="small muted"><T w={2.4} /> <PosTags i={i} /></div></div></div></td><td className="players-owner"><FantasyTeam i={i + 2} /></td>{PICKUP_COLS.map(([k]) => <td key={k} className="num"><T>00.0</T>{(k === "at" || k === "after") && <small><T w={6} /></small>}</td>)}</tr>)}</tbody>
      </StatTable>
    </div>
  </>
  );
};

const DraftFilters = () => (
  <Pickers names={["NBA stats", "Position", "From", "Conference", "Drafted by", "Fantasy team"]}>
    <div className="nd-year"><button type="button"><Icon name="chevron-left" /></button><div className="pl-pick"><button type="button" className="pl-pick-btn"><span><T>0000</T> draft</span><Icon name="chevron-down" /></button></div><button type="button"><Icon name="chevron-right" /></button></div></Pickers>
);

const BestShape = () => (
  <ol className="dl-best">{many(BEST_PICKS, (i) => <li><button type="button" disabled><Pic size="lg" /><span className="dl-best-who"><b><T w={nameWidth(i)} /></b><span><T w={3} /></span></span><span className="dl-best-stats">{BEST_STATS.map(([k, l]) => <span key={k}><b><T>00.0</T></b><small>{l}</small></span>)}</span></button></li>)}</ol>
);
const LookRows = ({ n }) => (
  <table className="dl-table">
    <thead><tr><th className="num">#</th><th>Player</th><th>Drafted by</th>{LOOK_STATS.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
    <tbody>{many(n, (i) => <tr><td className="num"><T>0</T></td><td><span className="dl-player"><Pic size="sm" /><span><strong><T w={nameWidth(i)} /></strong><span className="small muted"><T w={5} /></span></span></span></td><td><span className="nd-by"><Pic kind="" /><T w={2.4} /></span></td>{cells(LOOK_STATS.length)}</tr>)}</tbody>
  </table>
);
const DraftLook = () => <><section><Title>Best so far</Title><BestShape /></section><section><Title>First {FIRST_PICKS} picks</Title><LookRows n={FIRST_PICKS} /></section></>;

const NbaDraft = ({ owned = true }) => (
  <div className="players-scroll">
    <StatTable className="wv-table players-list nd-table">
      <thead><tr>{["Player", "From", "Drafted by", owned && "Team"].filter(Boolean).map((l) => <th key={l} className="clickable">{l}</th>)}{DRAFT_STATS.map(([k, l]) => <th key={k} className="num clickable">{l}</th>)}</tr></thead>
      <tbody>
        <tr className="nd-round"><td colSpan={3 + owned + DRAFT_STATS.length}>Round 1</td></tr>
        {many(12, (i) => (
          <tr><td><div className="wv-player" data-rank={i + 1}><span className="mu-hs"><Pic /></span><div><strong><T w={nameWidth(i)} /></strong><div className="small muted"><T w={2.4} /> <PosTags i={i} /></div></div></div></td>
            <td className="nd-from"><div className="nd-origin"><Pic kind="" /><div><T w={nameWidth(i) - 2} /><div className="small muted"><T w={3} /></div></div></div></td>
            <td className="nd-team"><span className="nd-by"><Pic kind="" /><T w={2.4} /></span></td>
            {owned && <td className="players-owner"><FantasyTeam i={i} record={false} /></td>}{cells(DRAFT_STATS.length)}</tr>
        ))}
      </tbody>
    </StatTable>
  </div>
);

const DraftClass = () => <><DraftFilters /><NbaDraft /></>;

function Players() {
  const view = saved();
  return (
    <div className="panel waivers players-tab">
      <Tabbed as="div" className="players-tabs" value={view} items={VIEWS} />
      {view === "drafts" ? <DraftClass /> : view === "teams" ? (
        <><Pickers names={["Conference", "Division"]} />
          <div className="players-scroll"><StatTable className="wv-table players-teams">
            <thead><tr><th className="clickable">Team</th>{TEAM_HEADS.map((l) => <th key={l} className="num clickable">{l}</th>)}</tr></thead>
            <tbody>{many(14, (i) => <tr><td><span className="wv-player nba-team-cell" data-rank={i + 1}><Pic kind="" /><div><strong><T w={nameWidth(i) + 2} /></strong><div className="nba-tags"><T w={9} /></div></div></span></td>{cells(TEAM_HEADS.length)}</tr>)}</tbody>
          </StatTable></div></>
      ) : (
        <><Pickers names={["Position", "Conference", "Division", "Fantasy team"]} />
          <div className="players-scroll"><StatTable className="wv-table players-list">
            <thead><tr><th className="clickable">Player</th><th className="clickable">Team</th>{[...PLAYER_STATS.map(([, l]) => l), "GP", "Age"].map((l) => <th key={l} className="num clickable">{l}</th>)}</tr></thead>
            <tbody>{many(14, (i) => <tr><td><TableWho i={i} rank={i + 1} /></td><td className="players-owner"><FantasyTeam i={i + 2} /></td>{cells(9)}{cells(2, "00")}</tr>)}</tbody>
          </StatTable></div></>
      )}
    </div>
  );
}

const ScoreSide = ({ right, line, record }) => <div className={`gp-team ${right ? "gp-home" : ""}`}><Pic kind="" /><div><div className="gp-abbr"><T w={2.4} />{record && <span className="gp-rec"> <T w={2.6} /></span>}</div><div className={line}><T>{line === "gp-pts" ? "000" : "00-00"}</T></div></div></div>;
const Score = ({ line = "gp-pts", tips, record }) => (
  <div className="gp-score"><ScoreSide line={line} record={record} /><div className="gp-status">{tips && <span className="small muted">TIPS IN</span>}<span><T w={4} /></span><span className="small muted"><T w={7} /></span></div><ScoreSide line={line} record={record} right /></div>
);
const Summary = () => (
  <div>
    <div className="sp-game sp-last"><Score /><Stats labels={LAST_GAME} className="sp-last-row" /></div>
    <div className="sp-game sp-next"><Score line="gp-record" tips /><div className="small muted sp-next-proj">Projected <T>00.0</T> FP</div></div>
    <div className="sec"><Averages /></div>
    <div className="sec sp-meta"><div className="sp-grid sp-grid-3">{["Owner", "Slot", "Status"].map((k, i) => <div key={k} className="sp-stat"><span>{k}</span><strong><T w={[7, 2, 4][i]} /></strong></div>)}</div></div>
    <div className="sec"><Title className="sp-head">Latest news</Title>{many(3, (i) => <div className="news-item small"><div className="news-top"><strong><T w={nameWidth(i) + 12} /></strong><span className="news-date"><T w={3} /></span></div><div className="muted"><Lines n={2} /></div></div>)}</div>
  </div>
);

const Ranks = () => (
  <div className="team-ranks">{["Offense", "Defense"].map((side) => (
    <div key={side} className="team-ranks-side"><div className="team-ranks-head"><span>{side}</span><strong><T>00th</T></strong></div>
      {RANK_STATS.map(([k, l]) => <div key={k} className="team-ranks-row small"><span>{side === "Offense" ? l : k === "to" ? "Turnovers forced" : `${l} allowed`}</span><strong><T>00th</T></strong></div>)}</div>
  ))}</div>
);
const TeamHead = () => (
  <div className="tp-head sec"><Pic size="lg" kind="" /><div className="tp-title"><h3 className="tp-name"><T w={9} /><span className="tp-rec muted"><T w={2.8} /></span></h3></div>
    <div className="tp-places">{["Overall", <T w={2.4} />, "Fantasy points"].map((k, i) => <div key={i}><strong><T>#00</T></strong><span>{k}</span></div>)}</div></div>
);
const Status = () => (
  <div className="sec"><Title className="sp-head">Roster status</Title>{["q", "out"].map((g) => (
    <section key={g} className={`tp-inj health-box-${g}`}><SubLabel className={`health-${g}`}><Icon name={g === "q" ? "help" : "minuscircle"} /> {g === "q" ? "Questionable" : "Out"}</SubLabel>
      {many(2, (i) => <div className="tp-inj-row"><Pic size="sm" /><span><strong><T w={nameWidth(i)} /></strong> <PosTags i={i} /></span><span className="small tp-inj-why"><T w={5} /></span></div>)}</section>
  ))}</div>
);
const Team = () => <><TeamHead /><Tabbed value="roster" items={TEAM_TABS} /><div className="team-card"><Ranks /><DepthChart /></div><Status /></>;
const PlayerTeam = () => <div className="team-card"><TeamHead /><Ranks /><DepthChart /><Status /></div>;

function CardTab({ tab = "summary" }) {
  if (tab === "team") return <PlayerTeam />;
  if (tab === "summary") return <Summary />;
  const Shape = shared[tab];
  return <Shape />;
}
const Bio = ({ names }) => <dl className="profile-bio">{names.map((k) => <div key={k}><dt>{k}</dt><dd><T w={2.6} /></dd></div>)}</dl>;
const Player = ({ tab = "summary" }) => (
  <>
    <div className="sec profile-top">
      <h3><Pic size="lg" /><T w={8} /> <span className="muted"><T w={1.6} /> <span className="team-tag"><Pic size="sm" kind="" /> <T w={2.2} /></span></span>
        <span className="profile-tags"><span><PosTags i={1} /></span><span className="profile-ranks"><T w={5} /></span></span><span className="profile-draft"><T w={12} /></span><span className="profile-draft"><span className="player-origin"><Pic size="sm" kind="" /><T w={8} /></span></span></h3>
      <div className="profile-facts"><Bio names={["Pos rank", "Overall", "Owned", "Started"]} /><Bio names={["Height", "Weight", "Age", "Exp"]} /></div>
      <button type="button" className="small watch-btn">Watch</button>
    </div>
    <Tabbed value={tab} items={TABS} /><CardTab tab={tab} />
  </>
);

const Game = () => (
  <>
    <Score record />
    <section className="gp-section"><Title>Top performers</Title><div className="gp-leaders">{many(2, (t) => (
      <div><div className="gp-leaders-team"><Pic size="sm" kind="" /><T w={2.4} /></div>{many(5, (i) => <div className="gp-leader"><Pic kind="gp-head" /><div><div className="gp-name"><T w={nameWidth(i + t)} /></div><div className="gp-line"><T w={16} /></div></div></div>)}</div>
    ))}</div></section>
    {many(2, (t) => (
      <section className={`gp-section gp-tint-${t}`}><Title><T w={9} /></Title>
        <StatTable className="gp-box"><thead><tr><th>Player</th><th className="num">FP</th>{BOX_COLS.map(([h]) => <th key={h} className="num">{h}</th>)}</tr></thead>
          <tbody>{many(9, (i) => <tr><td><span className="gp-player"><Pic size="sm" kind="gp-head" /><span className="gp-name"><T w={nameWidth(i) - 1} /></span></span></td><td className="num"><strong><T>00.00</T></strong></td>{cells(BOX_COLS.length, "00")}</tr>)}</tbody></StatTable>
        <Ranks /><DepthChart />
      </section>
    ))}
  </>
);

const Draft = () => (
  <div className="ap-page ap-view-draft">
    <div className="ap-top"><h1 className="ap-title">Draft<span className="ap-title-league"><T w={7} /></span></h1></div>
    <div className="panel draft-top"><div className="draft-head"><span className="status-pill setup"><T w={5} /></span><div className="progress" /><span className="small muted"><T w={9} /></span>
      <button type="button" className="small ghost">Room ↓</button><button type="button" className="small"><Icon name="chevron-down" /> Order</button><span className="spacer" /><button type="button" className="small ghost"><Icon name="volume" /> Test sounds</button><button type="button" className="primary">Start draft…</button><button type="button" className="ghost">Export</button></div><OrderBar /></div>
    <div className="draft-grid no-draft">
      <section className="dg-left"><div className="dg-pane"><div className="panel muted small"><Lines n={2} /></div></div></section>
      <section className="dg-rank">
        <div className="toolbar"><Title>Rankings</Title><span className="chips">{["Players", "Managers", "NBA Teams"].map((x, i) => <button key={x} type="button" className={`small chip ${i ? "" : "on"}`}>{x}</button>)}</span><SearchInput value="" onChange={idle} />
          <span className="chips"><button type="button" className="small chip on">All</button>{POSITIONS.map((p) => <button key={p} type="button" className={`small chip pos-${p}`}>{p}</button>)}</span><span className="spacer" />
          <label className="inline small muted"><input type="checkbox" checked={false} readOnly /> show players I can't roster</label><span className="toolbar-end"><label className="inline small muted">top <select><option>150</option></select></label><button type="button" className="ghost"><Icon name="refresh" /></button></span></div>
        <div className="panel scroll" style={{ padding: "0 4px" }}><DraftRankings /></div>
      </section>
      <section className="dg-side"><div className="dg-pane"><div className="panel muted"><Lines n={2} /></div></div></section>
    </div>
    <section className="room"><div className="room-title"><Title style={{ margin: 0 }}>The room</Title><span className="small muted">every manager's money, cap, roster and habits. Click a player for his profile</span></div>
      <div className="room-grid">{many(12, (i) => (
        <div className="room-card"><div className="room-head"><strong><T w={nameWidth(i)} /></strong></div><div className="room-money"><span><span className="big"><T>$000</T></span></span><T w={9} /></div>
          <div className="room-slots">{POSITIONS.map((p, k) => <div key={p} className="room-slot"><T w={1.8} /><T w={nameWidth(i + k)} /></div>)}</div></div>
      ))}</div></section>
  </div>
);

const Bars = ({ title }) => <section className="panel ap-admin-chart"><Title>{title}</Title><div className="ap-admin-total"><strong className="ap-num sm"><T>00</T></strong><span className="ap-foot">in 14 days</span></div><div className="ap-admin-bars">{many(14, (i) => <span><i className="sk-bar" style={{ height: `${20 + ((i * 29) % 60)}%` }} /></span>)}</div><div className="ap-admin-axis">{many(3, () => <span><T w={3} /></span>)}</div><span className="ap-foot"><T w={7} /></span></section>;
const Ring = ({ label }) => <div className="ap-admin-ring"><div><svg viewBox="0 0 80 80" className="ap-ring"><circle cx="40" cy="40" r="34" className="trk" /></svg><strong className="ap-num sm"><T>0</T></strong></div>{label && <><Label>{label}</Label><span className="ap-foot"><T w={5} /></span></>}</div>;
const Admin = () => (
  <>
    <div className="ap-admin-top"><section className="panel ap-admin-rings">{["On the site now", "Active today", "Active this week", "Telegram linked"].map((l) => <Ring key={l} label={l} />)}</section>
      <section className="panel ap-admin-types"><Ring /><div className="ap-admin-legend"><Title>Accounts</Title><ul>{["User", "Premium", "Admin"].map((l) => <li key={l}><i className="sk-bar" />{l}<strong><T>0</T></strong></li>)}</ul></div></section></div>
    <div className="ap-admin-charts">{["Sign-ins", "Sign-ups", "Demo visits", "Telegram alerts"].map((t) => <Bars key={t} title={t} />)}</div>
    <section className="panel"><Title>Users <span className="small muted">most recently seen first</span></Title>
      <table className="ap-admin-users"><thead><tr>{["Email", "Type", "Joined", "Last seen", "Username and league", "Telegram", ""].map((l) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{many(6, (i) => <tr><td><T w={nameWidth(i) + 4} /></td><td><T w={4} /></td><td><T w={5} /></td><td><T w={5} /></td><td><T w={nameWidth(i) + 2} /></td><td><T w={5} /></td><td><T w={4} /></td></tr>)}</tbody></table></section>
  </>
);
const DeepSeek = () => (
  <><div className="ap-admin-ai-top"><div><Label>Balance left</Label><strong className="ap-num sm"><T>$0.00</T></strong><span className="ap-foot"><T w={8} /></span></div><Bars title="Requests" /></div>
    <UsageRows className="ap-admin-users" /><Title>By use <span className="small muted">last 30 days</span></Title><KindRows className="ap-admin-users" /><Title>Latest requests</Title><RecentRows className="ap-admin-users" /></>
);

export default {
  week: Week, league: League, news: News, waivers: Waivers, players: Players, nbaDraft: NbaDraft, draftClass: DraftClass, draftLook: DraftLook, best: Best, brief: Brief, report: Report, notes: Notes, injuries: Injuries,
  locks: Locks, calls: Calls, player: Player, tab: CardTab, team: Team, game: Game, draft: Draft, admin: Admin, adminAi: DeepSeek,
};
