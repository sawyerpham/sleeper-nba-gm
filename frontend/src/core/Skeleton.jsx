import React from "react";

// Placeholders drawn with the real views' own classes, so each loading state has the shape of what is coming.
const B = ({ w = "100%", h = 12, r }) => <i className="sk" style={{ width: w, height: h, borderRadius: r }} />;
const Dot = ({ s = 28 }) => <B w={s} h={s} r="50%" />;
const many = (n, f) => Array.from({ length: n }, (_, i) => <React.Fragment key={i}>{f(i)}</React.Fragment>);
const Who = ({ s = 36, w = 130 }) => <span className="sk-row"><Dot s={s} /><span className="sk-col"><B w={w} /><B w={w * 0.6} h={9} /></span></span>;

const card = (side) => <div className="mu-cell"><div className={`mu-card ${side} sk-box`}><Who w={110} /></div></div>;
const matchup = () => (
  <div className="panel matchup">
    <div className="mu-sides">
    <div className="mu-head">
      <span className="sk-row"><Dot s={34} /><B w={130} /><B w={60} h={24} /></span>
      <B w={30} />
      <span className="sk-row end"><B w={60} h={24} /><B w={130} /><Dot s={34} /></span>
    </div>
    <div className="mu-grid">{many(9, () => <>{card("left")}<div className="mu-slot"><B w={26} /></div>{card("right")}</>)}</div>
    </div>
  </div>
);
const injuries = (n = 8) => many(n, () => (
  <div className="tr-team"><B w={16} /><Dot s={24} /><div className="sk-col"><B w="60%" />{many(2, () => <span className="sk-row"><Dot s={24} /><B w={120} h={10} /></span>)}</div></div>
));
const notes = (n = 6) => many(n, () => (
  <div className="news-item"><div className="sk-col"><span className="sk-row"><Dot /><B w={140} /><B w={50} h={9} /></span><B w="55%" /><B h={10} /><B w="80%" h={10} /></div></div>
));
const lmCards = (n) => <div className="league-matchups">{many(n, () => <div className="lm-card sk-col">{many(2, () => <span className="sk-row between"><Who s={22} /><B w={50} /></span>)}</div>)}</div>;
const table = (n, cols) => (
  <table className="sk-table"><tbody>{many(n, () => <tr><td><Who /></td>{many(cols, () => <td><B w={34} /></td>)}</tr>)}</tbody></table>
);
const boxes = (n, h = 52) => <div className="sk-boxes">{many(n, () => <div className="sk-box sk-col center" style={{ height: h }}><B w={36} h={8} /><B w={44} h={14} /></div>)}</div>;
const tabs = (n) => <div className="profile-tabs sk-tabs">{many(n, () => <B w={70} />)}</div>;
const score = () => (
  <div className="gp-score">
    <span className="sk-row"><Dot s={44} /><B w={60} h={28} /></span>
    <div className="gp-status"><B w={50} /><B w={90} h={9} /></div>
    <span className="sk-row end"><B w={60} h={28} /><Dot s={44} /></span>
  </div>
);
const summary = () => (<>
  <div className="sp-game">{score()}<div className="sp-grid sp-fourteen sp-last-row">{many(14, () => <div className="sp-stat"><B w={24} h={8} /><B w={32} h={18} /></div>)}</div></div>
  <div className="sp-game">{score()}</div>
  <div className="sec">{boxes(7)}</div>
</>);
const teamHead = () => (
  <div className="tp-head sec"><Dot s={52} /><div className="tp-title"><B w={180} h={20} /></div><div className="tp-places">{many(3, () => <div className="sk-col center"><B w={34} h={18} /><B w={60} h={8} /></div>)}</div></div>
);

const SHAPES = {
  week: () => (<div className="ap-week"><section className="ap-center">
    <div className="ap-widgets">{many(3, () => <div className="ap-widget sk-col"><B w={80} h={9} /><B w={120} h={26} /></div>)}</div>
    <div className="ap-pair">{many(2, () => <section className="panel ap-group sk-col"><B w={80} h={16} />{many(3, () => <Who w={180} />)}</section>)}</div>
    {matchup()}
  </section></div>),
  matchup,
  news: () => (<div className="news-wrap">
    <div className="panel news-teams"><h3 className="box-title"><B w={120} h={16} /></h3>{injuries()}</div>
    <div className="news-col">
      <div className="panel news-filters sk-row"><B w="40%" h={32} r={6} /><B w={110} h={32} r={6} /><B w={110} /></div>
      {tabs(4)}
      <div className="news-list"><div className="panel news">{notes()}</div></div>
    </div>
  </div>),
  injuries: () => injuries(),
  notes: () => notes(4),
  league: () => (<>
    <div className="panel"><h3 className="box-title"><B w={100} h={16} /></h3>{lmCards(6)}</div>
    <div className="panel"><h3 className="box-title"><B w={100} h={16} /></h3>{table(12, 4)}</div>
  </>),
  waivers: () => (<><div className="sk-row"><B w={140} h={18} /><B w={90} h={24} r={12} /><B w={160} h={24} r={12} /></div>{table(10, 8)}</>),
  best: () => <div className="best-games">{many(4, () => <div className="best-game"><B w={14} /><Dot s={44} /><div className="best-main sk-col"><B w={150} /><B w="80%" h={10} /></div><B w={50} h={22} /><div className="sk-box sk-col" style={{ width: 110 }}><B h={10} /><B h={10} /></div></div>)}</div>,
  player: () => (<>
    <div className="sec profile-top sk-row between">
      <span className="sk-row"><Dot s={96} /><span className="sk-col"><B w={190} h={20} /><B w={60} /><B w={90} h={22} r={6} /></span></span>
      <span className="sk-col end">{many(2, () => <B w={280} h={34} />)}</span>
    </div>
    {tabs(5)}{summary()}
  </>),
  summary,
  team: () => <>{teamHead()}{tabs(4)}<div className="sec sk-col">{many(8, () => <span className="sk-row"><B w={70} h={10} /><Dot s={22} /><B w={160} /></span>)}</div></>,
  game: () => <>{score()}<div className="gp-section sk-col"><B w={110} h={14} /><div className="gp-leaders">{many(2, () => <div className="sk-col">{many(5, () => <Who />)}</div>)}</div></div></>,
  log: () => table(8, 8),
  career: (n = 4) => many(n, () => <div className="career-row"><B w={56} /><B w={130} /><span className="career-line">{many(7, () => <span><b><B w={24} h={10} /></b><small><B w={18} h={7} /></small></span>)}</span></div>),
  draft: () => <div className="sk-col"><div className="sk-boxes">{many(6, () => <div className="sk-box sk-col" style={{ height: 90 }}><B w="70%" /><B w="40%" h={9} /></div>)}</div>{table(8, 6)}</div>,
  form: () => <div className="sk-col">{many(3, () => <div className="panel sk-col"><B w={140} h={16} />{many(3, () => <span className="sk-row between"><B w="30%" /><B w={160} h={30} r={6} /></span>)}</div>)}</div>,
  inline: () => <B w={110} />,
};

/** The shimmering placeholder for one view (`kind`, a key of SHAPES). `n`: how many rows, for a shape that takes it. */
export default function Skeleton({ kind = "form", label = "Loading", n }) {
  return (
    <div className={`skel ${kind === "inline" ? "skel-inline" : ""}`} role="status" aria-label={label} data-testid="skeleton">
      {SHAPES[kind](n)}
    </div>
  );
}
