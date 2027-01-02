import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import { BEST_STATS, photoOf, statText } from "./draftClass.jsx";

export function BestPicks({ look, onOpenPid }) {
  return (
    <ol className="dl-best">{look.best.map((p) => (
      <li key={p.pick}>
        <button type="button" className={p.player_id === look.pid ? "from-card" : ""} disabled={!p.card} onClick={() => onOpenPid(p.player_id)}>
          <Headshot src={photoOf(p)} name={p.name} size="lg" />
          <span className="dl-best-who"><b>{p.name}</b><span>Pick {p.pick}</span></span>
          <span className="dl-best-stats">{BEST_STATS.map(([k, l]) => <span key={k}><b>{statText(p.career, k)}</b><small>{l}</small></span>)}</span>
        </button>
      </li>
    ))}</ol>
  );
}

export function ResearchLink({ onOpen, children = "Open in Research", testid = "draft-research" }) {
  return <button type="button" className="dl-research" onClick={onOpen} data-testid={testid}>{children}<Icon name="chevron-right" /></button>;
}

export function DraftYears({ look, onYear }) {
  return (
    <span className="dl-years">
      {look.before && <button type="button" aria-label={`${look.before} draft class`} onClick={() => onYear(look.before)} data-testid="draft-before"><Icon name="chevron-left" />{look.before}</button>}
      {look.after && <button type="button" aria-label={`${look.after} draft class`} onClick={() => onYear(look.after)} data-testid="draft-after">{look.after}<Icon name="chevron-right" /></button>}
    </span>
  );
}
