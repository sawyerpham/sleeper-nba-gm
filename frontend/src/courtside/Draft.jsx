import { useEffect, useState } from "react";
import { api } from "../api.js";
import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import PlayerSidebar from "../core/PlayerSidebar.jsx";
import { PosTag } from "../core/Pos.jsx";
import SearchInput from "../core/SearchInput.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { Term, TERMS, priceTone } from "../core/Terms.jsx";
import { Err } from "../core/motion.jsx";
import { bidSound, nominationSound } from "../core/sounds.js";
import { POSITIONS, useDraftRoom } from "../draft/DraftPage.jsx";
import EditPickDialog from "../draft/EditPickDialog.jsx";
import LiveLot from "../draft/LiveLot.jsx";
import MarketPanel from "../draft/MarketPanel.jsx";
import NbaTeamsTable from "../draft/NbaTeamsTable.jsx";
import NominationOrderBar from "../draft/NominationOrderBar.jsx";
import PickBar from "../draft/PickBar.jsx";
import RankingsTable from "../draft/RankingsTable.jsx";
import SpendingGuide from "../draft/SpendingGuide.jsx";
import StartDraftDialog from "../draft/StartDraftDialog.jsx";
import TeamsTable from "../draft/TeamsTable.jsx";
import { PageHead, Section, Tabs, initialed } from "./parts.jsx";

const PHASE = { setup: "Not started", live: "Live", complete: "Complete" };
const toRoom = () => document.getElementById("room")?.scrollIntoView({ behavior: "smooth" });

export default function Draft({ leagueId, leagueName }) {
  const d = useDraftRoom(leagueId, leagueName);
  const [rail, setRail] = useState("player");
  const { view, live, selected, sync, liveLot } = d;
  if (!leagueId) return <div className="sb-empty" data-testid="no-league"><h1>No league chosen</h1><p>Pick a Sleeper league in Settings to open its draft.</p></div>;
  if (!view) return d.error ? <div className="sb-empty"><h1>The draft didn't load</h1><p>{d.error}</p></div> : <Skeleton kind="draft" />;
  const select = (pid) => { d.setSelected(pid); setRail("player"); };
  const refresh = `${d.refreshKey}-${view.picks.length}`;
  return (
    <div className="sb-draft">
      <PageHead title="Draft" note={<><span data-testid="draft-status">{PHASE[view.status] || view.status}</span>, {view.picks.length} picks made, {view.available_count} players left</>}>
        {live && <label className="sb-check" data-testid="sync-box" data-tip="Follows your Sleeper draft: picks, the player on the block and the bid fill in by themselves."><input type="checkbox" checked={sync} onChange={(e) => d.setSync(e.target.checked)} data-testid="sync-toggle" />Follow Sleeper</label>}
        {live && sync && d.syncInfo && <SyncNote info={d.syncInfo} />}
        {view.status === "setup" && <button type="button" className="primary" onClick={() => d.setStartOpen(true)} data-testid="btn-start">Start draft</button>}
        {live && <button type="button" onClick={() => d.act("undo")} disabled={!view.picks.some((p) => !p.is_keeper)} data-testid="btn-undo">Undo pick</button>}
        <Actions d={d} />
      </PageHead>
      <i className="sb-meter wide" role="img" aria-label={`${Math.round(view.progress * 100)}% drafted`}><i style={{ width: `${view.progress * 100}%` }} /></i>
      <Err data-testid="draft-error">{d.error}</Err>
      {d.notice && <p className="sb-foot" data-testid="draft-notice">{d.notice}</p>}
      <Turn d={d} />
      {live && <Block d={d} leagueId={leagueId} select={select} />}
      <Toast d={d} />
      <div className="sb-draft-body" ref={d.colsRef}>
        <Rankings d={d} leagueId={leagueId} select={select} refresh={refresh} />
        <aside className="sb-rail">
          <Tabs prefix="rail-" label="Draft help" value={rail} onPick={setRail} items={[["player", "Player"], ["plan", "Spending"], ["market", "Market"]]} />
          <div className="sb-old">
            {rail === "player" && <PlayerSidebar leagueId={leagueId} playerId={selected ?? (sync ? liveLot?.player_id : null)} live={live} refreshKey={d.refreshKey} userName={d.userName} onSelectPlayer={select} onBlock={d.nominated?.player_id === selected} rankings={d.rankings} />}
            {rail === "plan" && (live ? <SpendingGuide leagueId={leagueId} live={live} refreshKey={d.refreshKey} onSelect={select} lot={sync ? liveLot : null} rankings={d.rankings} /> : <p className="sb-quiet">The spending guide opens once the draft starts.</p>)}
            {rail === "market" && (live ? <MarketPanel leagueId={leagueId} live={live} refreshKey={d.refreshKey} onSelect={select} /> : <p className="sb-quiet">Position prices show once the draft starts.</p>)}
          </div>
        </aside>
      </div>
      <Board leagueId={leagueId} slots={d.settings?.roster_slots} refresh={refresh} onEdit={view.status !== "setup" ? d.setEditPick : undefined}
        onMove={(p, manager_id) => d.act(`picks/${p.pick_number}`, { manager_id }, "patch")} onSelect={(pid) => { select(pid); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
      {d.editPick && <EditPickDialog leagueId={leagueId} view={view} pick={d.editPick} minBid={d.settings?.min_bid ?? 1} onClose={() => d.setEditPick(null)} onSaved={async (v) => { d.setEditPick(null); d.setView(v); await d.loadRankings(); d.bump(); }} />}
      {d.startOpen && <StartDraftDialog leagueId={leagueId} view={view} keeperSettings={d.settings?.keeper} onClose={() => d.setStartOpen(false)} onStarted={async (v) => { d.setStartOpen(false); d.setView(v); await d.loadRankings(); d.bump(); }} />}
    </div>
  );
}

function SyncNote({ info }) {
  if (info.fatal) return <span className="sb-bad" title={info.fatal}>Not following: {info.fatal.slice(0, 60)}</span>;
  return <span className="sb-note" title={info.errors?.join("\n") || ""}>{info.total ? `${info.total} pick${info.total === 1 ? "" : "s"} added` : "Up to date"}{info.errors?.length > 0 && <span className="sb-bad">, {info.errors.length} to add yourself</span>}</span>;
}

function Actions({ d }) {
  const { view, live } = d;
  return (
    <>
      <button type="button" className="sb-text-btn" onClick={() => { nominationSound(); setTimeout(bidSound, 1100); }} data-testid="test-sounds" data-tip="Plays the new-nomination sound, then the new-bid sound. Press it once before the draft so you hear them.">Test sounds</button>
      <button type="button" className="sb-text-btn" onClick={toRoom} data-testid="btn-room">Draft board</button>
      <button type="button" className="sb-text-btn" onClick={d.exportLeague} data-testid="btn-export">Export</button>
      {live && <button type="button" className="sb-text-btn" onClick={() => window.confirm("Complete the draft?") && d.act("complete")} data-testid="btn-complete">Complete</button>}
      {view.status !== "setup" && <button type="button" className="sb-text-btn sb-bad" onClick={() => window.confirm("Reset the draft? All picks are removed.") && d.act("reset")} data-testid="btn-reset">Reset</button>}
    </>
  );
}

function Turn({ d }) {
  const { view, live, showOrder } = d;
  return (
    <div className="sb-turn">
      <p>{live ? <>Nominating <strong data-testid="next-nominator" data-manager-id={view.next_nominator || ""}>{d.nameOf(view.next_nominator) || "nobody"}</strong>{d.upcoming.length > 0 && <span>then {d.upcoming.join(", ")}</span>}</> : "Nomination order"}
        <button type="button" className="sb-text-btn" aria-expanded={showOrder} onClick={() => d.setOrderOpen(!showOrder)} data-testid="btn-order">{showOrder ? "Hide order" : "Change order"}</button></p>
      {showOrder && <NominationOrderBar managers={view.managers} order={view.nomination_order} nextNominator={view.next_nominator} live={live} onReorder={(order) => d.act("nomination-order", { order }, "put")} onMakeNext={(manager_id) => d.act("next-nominator", { manager_id }, "put")} />}
    </div>
  );
}

function Block({ d, leagueId, select }) {
  const { view, sync, pick, liveLot, recordTarget, nominated, nameOf } = d;
  const cancel = () => { if (pick) d.setPick(null); else d.setDismissed(nominated?.player_id); };
  return (
    <section className="sb-block">
      <Money d={d} leagueId={leagueId} />
      <div className="sb-old sb-block-main">
        {sync && !pick ? (liveLot
          ? <LiveLot leagueId={leagueId} lot={liveLot} managers={view.managers} rankings={d.rankings} row={d.rankings.find((r) => r.player_id === liveLot.player_id)} onOpen={() => select(liveLot.player_id)} />
          : <div className="sb-idle"><h2>Waiting for the next nomination</h2>{d.markDrafted}</div>)
        : recordTarget ? <PickBar key={recordTarget.player_id} leagueId={leagueId} view={view} player={recordTarget} onPicked={d.onPicked}
            nominatedBy={pick?.fromSleeper ? pick.nominated_by : !pick && nominated ? nameOf(nominated.nominated_by) : null} live={liveLot && liveLot.player_id === recordTarget.player_id ? liveLot : null}
            tier={d.rankings.find((r) => r.player_id === recordTarget.player_id)} search={d.markDrafted} onCancel={cancel} />
        : nominated ? <div className="sb-idle"><h2 data-testid="on-the-block">{d.nominatedName}</h2><span>nominated by {nameOf(nominated.nominated_by)}</span><button type="button" className="primary" onClick={() => d.setDismissed(null)} data-testid="btn-record-bid">Record winner</button>{d.markDrafted}</div>
        : <div className="sb-idle"><h2>Nobody on the block</h2><span>Double-click a player in the rankings, or follow Sleeper</span>{d.markDrafted}</div>}
      </div>
    </section>
  );
}

function Money({ d }) {
  const me = d.view.managers.find((m) => m.is_user);
  if (!me) return null;
  const b = me.budget, need = Object.entries(me.open_slots || {}).filter(([s, n]) => n > 0 && !["BN", "IR"].includes(s));
  return (
    <dl className="sb-money" data-testid="my-team">
      <div className="lead"><dt>You have left</dt><dd>${b.remaining}</dd></div>
      <div><dt><Term k="cap">Highest bid</Term></dt><dd>${b.max_bid}</dd></div>
      <div><dt><Term k="open">Spots open</Term></dt><dd>{b.open_mandatory}</dd></div>
      <div className="need"><dt>Starters needed</dt><dd>{need.length ? need.map(([s, n]) => `${s}${n > 1 ? ` ×${n}` : ""}`).join("  ") : "None"}</dd></div>
    </dl>
  );
}

function Toast({ d }) {
  const t = d.toasts[0];
  if (!t) return null;
  const over = t.fair != null ? t.price - t.fair : null;
  return (
    <div className="sb-toast" data-testid="toasts"><button type="button" onClick={() => d.goToManager(t.manager_id)}>
      <span><b>{t.player}</b> to {t.manager} for <b>${t.price}</b></span>
      <small>{[over != null && (over > 2 ? `$${over} over his Worth` : over < -2 ? `$${-over} under his Worth` : "about his Worth"), `$${t.left} left`, d.toasts.length > 1 && `${d.toasts.length - 1} more`].filter(Boolean).join(", ")}</small>
    </button></div>
  );
}

function Rankings({ d, leagueId, select, refresh }) {
  const { view2, posFilter } = d;
  return (
    <section className="sb-rankings">
      <Tabs prefix="rank-view-" label="Rankings" value={view2} onPick={d.setView2} items={[["players", "Players"], ["teams", "Managers"], ["nba", "NBA teams"]]} />
      {view2 === "players" && (
        <div className="sb-filter-row">
          <SearchInput aria-label="Search players" value={d.filter} onChange={d.setFilter} data-testid="rank-filter" />
          <div className="sb-chips"><button type="button" aria-pressed={posFilter === ""} onClick={() => d.setPosFilter("")}>All</button>{POSITIONS.map((p) => <button key={p} type="button" aria-pressed={posFilter === p} onClick={() => d.setPosFilter(posFilter === p ? "" : p)} data-testid={`pos-${p}`}>{p}</button>)}</div>
          <label className="sb-check"><input type="checkbox" checked={d.showAll} onChange={(e) => d.setShowAll(e.target.checked)} />Include players I can't roster</label>
          <select value={d.limit} aria-label="How many players" onChange={(e) => d.setLimit(Number(e.target.value))}>{[50, 150, 300, 1000].map((n) => <option key={n} value={n}>Top {n}</option>)}</select>
          <button type="button" className="sb-icon-btn" onClick={() => { d.loadRankings(); d.loadView(); }} aria-label="Refresh"><Icon name="refresh" /></button>
        </div>
      )}
      <div className="sb-old sb-rank-scroll">
        {view2 === "nba" ? <NbaTeamsTable leagueId={leagueId} refreshKey={d.refreshKey} onSelectPlayer={select} />
          : view2 === "teams" ? <TeamsTable leagueId={leagueId} refreshKey={refresh} onOpenRoom={toRoom} />
          : <RankingsTable rows={d.visible} selectedId={d.selected} onSelect={select} onBlock={d.putOnBlock} live={d.live} sort={d.sort} onSort={d.onSort} posFilter={posFilter} />}
      </div>
    </section>
  );
}

const STYLE = { "star chaser": "Chases stars", "spreads money": "Spreads money", new: "New this year" };

function Board({ leagueId, slots, refresh, onEdit, onMove, onSelect }) {
  const [room, setRoom] = useState(null), [drag, setDrag] = useState(null), [over, setOver] = useState(null);
  useEffect(() => { api.get(`/leagues/${leagueId}/room`).then(setRoom).catch(() => setRoom(null)); }, [leagueId, refresh]);
  if (!room) return null;
  const rows = (slots || []).filter((s) => s.slot !== "IR").flatMap((s) => Array.from({ length: s.count }, (_, i) => [s.slot, i]));
  const at = (m, slot, i) => m.picks.filter((p) => p.slot === slot)[i];
  const drop = (m) => ({
    onDragOver: (e) => { if (drag && drag.manager_id !== m.manager_id) { e.preventDefault(); if (over !== m.manager_id) setOver(m.manager_id); } },
    onDrop: (e) => { e.preventDefault(); if (drag && drag.manager_id !== m.manager_id) onMove(drag, m.manager_id); setDrag(null); setOver(null); },
  });
  const cls = (m) => [m.is_user && "mine", over === m.manager_id && "over"].filter(Boolean).join(" ");
  const habits = (m) => { const t = m.tendency || {}; return [t.top_buys?.length > 0 && `Last year: ${t.top_buys.map((x) => `${x.name.split(" ").at(-1)} $${x.price}`).join(", ")}`, t.favorite_teams?.length > 0 && `${t.favorite_teams.join("/")} fan`, t.lean && `Likes ${t.lean}`].filter(Boolean); };
  const line = (label, tip, f) => <tr className="sum"><th data-tip={tip}>{label}</th>{room.map((m) => <td key={m.manager_id} className={cls(m)} {...drop(m)}>{f(m)}</td>)}</tr>;
  return (
    <div id="room"><Section title="Draft board" note={onEdit ? "Click a player for his profile, drag him to move the pick" : "Every manager's money and roster"}>
      <div className="sb-scroll"><table className="sb-board-table" data-testid="room-board">
        <thead><tr><th />{room.map((m) => (
          <th key={m.manager_id} className={cls(m)} data-testid={`manager-card-${m.manager_id}`} {...drop(m)}>
            <b>{m.is_user && <i className="sb-poss" aria-hidden="true" />}{m.name}</b>
            <strong data-testid={`remaining-${m.manager_id}`}>${m.budget.remaining}</strong>
            <small>{m.is_next_nominator ? "Nominating" : m.outbids_me ? <span data-tip="Their cap is higher than yours: they can always bid more than you.">Can outbid you</span> : STYLE[m.tendency?.style] || "\u00a0"}</small>
          </th>
        ))}</tr></thead>
        <tbody>
          {line("Cap", TERMS.cap[1], (m) => <span data-testid={`maxbid-${m.manager_id}`}>${m.budget.max_bid}</span>)}
          {line("Per slot", TERMS.per_slot[1], (m) => `$${m.per_slot}`)}
          {line("Open", TERMS.open[1], (m) => m.budget.open_mandatory)}
          {rows.map(([slot, i]) => (
            <tr key={`${slot}-${i}`} className={i === 0 ? "first" : ""}><th><PosTag text={slot} /></th>{room.map((m) => {
              const p = at(m, slot, i), tone = p && priceTone(p.price, p.worth, p.is_keeper);
              return (
                <td key={m.manager_id} className={cls(m)} {...drop(m)}>{p && (
                  <span className="sb-pick" draggable={!!onEdit} onDragStart={(e) => { setDrag(p); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(p.pick_number)); }} onDragEnd={() => { setDrag(null); setOver(null); }}>
                    <button type="button" onClick={() => onSelect(p.player_id)} data-tip={[p.team_abbr, p.pos?.join(" "), p.age && `age ${p.age}`, p.fpg != null && `${p.fpg.toFixed(1)} FP/G`, p.avail != null && `${Math.round(p.avail * 100)}% available`].filter(Boolean).join(", ")}>
                      <Headshot sleeperId={p.sleeper_id} name={p.player_name} size="sm" /><span>{initialed(p.player_name)}</span></button>
                    <b className={tone.cls} data-tip={tone.tip}>${p.price}</b>
                    {onEdit && <button type="button" className="edit" onClick={() => onEdit(p)} aria-label={`Edit the pick of ${p.player_name}`} data-testid={`pick-chip-${p.pick_number}`}><Icon name="pencil" /></button>}
                  </span>)}</td>
              );
            })}</tr>
          ))}
          {line("Weekly FP", TERMS.win_score[1], (m) => <b data-testid={`weekly-${m.manager_id}`} data-tip={`Lineup now: ${m.fp_gen} projected FP/G from the players in starting spots.`}>{Math.round(m.win_score)}</b>)}
          {room.some((m) => habits(m).length) && line("Habits", "From last year's draft", (m) => <span className="habits">{habits(m).map((x) => <span key={x}>{x}</span>)}</span>)}
        </tbody>
      </table></div>
    </Section></div>
  );
}
