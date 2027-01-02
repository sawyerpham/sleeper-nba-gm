import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { Title } from "../core/Title.jsx";
import { BestPicks, DraftYears, ResearchLink } from "./DraftLook.jsx";
import { BEST_TIP, LOOK_STATS, DraftedBy, photoOf, statText, statTip, useDraftLook } from "./draftClass.jsx";

function Picks({ rows, look, onOpenPid }) {
  return (
    <table className="dl-table">
      <thead><tr><th className="num">#</th><th>Player</th><th>Drafted by</th>{LOOK_STATS.map(([k, l]) => <th key={k} className="num" data-tip={statTip("career", k)}>{l}</th>)}</tr></thead>
      <tbody>{rows.map((p) => (
        <tr key={p.pick} className={`${p.card ? "clickable" : ""} ${p.player_id === look.pid ? "selected" : ""}`} onClick={p.card ? () => onOpenPid(p.player_id) : undefined}>
          <td className="num muted">{p.pick}</td>
          <td><span className="dl-player"><Headshot src={photoOf(p)} name={p.name} size="sm" /><span><strong>{p.name}</strong><span className="small muted">{p.school_name}</span></span></span></td>
          <td><DraftedBy p={p} /></td>
          {LOOK_STATS.map(([k]) => <td key={k} className="num">{statText(p.career, k)}</td>)}
        </tr>
      ))}</tbody>
    </table>
  );
}

export default function DraftPanel({ s, leagueId }) {
  const look = useDraftLook({ s, leagueId });
  return (
    <div className="panel scroll draft-panel" data-testid="draft-panel">
      <button className="sidebar-close" onClick={s.close} title="Close draft class" data-testid="draft-close" aria-label="Close draft class"><Icon name="x" /></button>
      <header className="dl-head"><div><h3>{look.year} draft class</h3><ResearchLink onOpen={() => s.openResearchDraft(look.year)} /></div><DraftYears look={look} onYear={(year) => s.setView({ year })} /></header>
      {look.loading ? <Skeleton kind="draftLook" label="Loading the draft class" /> : look.error ? <div className="muted">{look.error}</div> : <>
        {look.best.length > 0 && <section data-testid="draft-best"><Title><span data-tip={BEST_TIP}>Best so far</span></Title><BestPicks look={look} onOpenPid={s.openPid} /></section>}
        <section data-testid="draft-first"><Title>First {look.firstCount} picks</Title><Picks rows={look.first} look={look} onOpenPid={s.openPid} /></section>
      </>}
    </div>
  );
}
