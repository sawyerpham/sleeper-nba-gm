import { useState } from "react";
import { FORECAST_TIP, LOCKED_TIP, PICKUP_COLS, PICKUPS_NOTE, PICKUPS_SHOWN, gainTip, pickupDetail, pickupNotes, pickupText, pickupValue, pickupWhen, signedText, teammateNotes } from "../core/pickups.js";
import Skeleton from "../core/Skeleton.jsx";
import { PosTag } from "../core/Pos.jsx";
import useGet from "../core/useGet.js";
import { ResearchLink } from "../lockin/DraftLook.jsx";
import { untilText } from "../lockin/SeasonPage.jsx";
import { fmt, timeOf } from "../lockin/tz.js";
import { Manager, More, Section, Who, useOrder } from "./parts.jsx";

export const STATS = [["fp", "FP/G"], ["pts", "PTS"], ["reb", "REB"], ["ast", "AST"], ["stl", "STL"], ["blk", "BLK"], ["tpm", "3PM"], ["tpa", "3PA"], ["gp", "GP"]];
const OWN = ["forecast", "gain", "owned", "started", "games_left", "games_next"];
const share = (x) => (x != null ? `${x.toFixed(1)}%` : "-");
const day = (r) => fmt(r, { weekday: "short" });
const Notes = ({ lines }) => lines.map((line) => <p key={line} className="sb-mates">{line}</p>);

function Pickups({ rows, onSelect }) {
  const [open, setOpen] = useState(false);
  const { th, order } = useOrder(null);
  const sorted = order(rows, pickupValue), shown = open ? sorted : sorted.slice(0, PICKUPS_SHOWN);
  const tone = (p, k) => (k !== "change" || !p.change ? "" : p.change > 0 ? "sb-good" : "sb-bad");
  return (
    <Section title="Recent pickups" note={PICKUPS_NOTE} data-testid="pickups">
      {!rows.length ? <p className="sb-quiet">No one has picked up a player yet.</p> : <>
        <div className="sb-scroll"><table className="sb-table sb-pickups">
          <thead><tr>{th("name", "Player", { left: true, first: "asc" })}{th("owner", "Manager", { left: true, first: "asc" })}{PICKUP_COLS.map(([k, l]) => th(k, l, { testid: `pickup-sort-${k}` }))}</tr></thead>
          <tbody>{shown.map((p) => (
            <tr key={p.id}><td><Who sid={p.sleeper_id} name={p.name} team={p.team} pos={p.pos} tag={p.injury_tag} onClick={() => onSelect(p.player_id)} /><Notes lines={pickupNotes(p)} /></td>
              <td><Manager t={p.manager} mine={p.manager.is_user} sub={pickupWhen(p)} /></td>
              {PICKUP_COLS.map(([k, l]) => <td key={k} data-l={l} className={`num ${k === "after" ? "strong" : tone(p, k)}`}>{pickupText(p, k)}{pickupDetail(p, k) && <small>{pickupDetail(p, k)}</small>}</td>)}</tr>
          ))}</tbody>
        </table></div>
        <More all={rows.length} shown={PICKUPS_SHOWN} open={open} onToggle={() => setOpen(!open)} noun="pickups" />
      </>}
    </Section>
  );
}

export default function Waivers({ leagueId, onSelect, onAll }) {
  const w = useGet(`/leagues/${leagueId}/season/waivers`, { fallback: { error: "Try again in a minute." } });
  const { th, order } = useOrder(null);
  if (!w) return <Skeleton kind="waivers" label="Loading free agents" />;
  if (w.error) return <div className="sb-empty" data-testid="waivers-error"><h1>Free agents didn't load</h1><p>{w.error}</p></div>;
  const faab = w.type === "FAAB", mins = Math.max(0, Math.round((Date.parse(w.next_run) - Date.now()) / 60000));
  const claims = order(w.claims, (c, k) => (k === "name" ? c.name : OWN.includes(k) ? c[k] : c.season?.[k]));
  const best = (w.watch || []).filter((p) => p.best), rising = (w.watch || []).filter((p) => p.rising);
  return (
    <div data-testid="waivers">
      <div className="sb-run">
        <div className="lead"><span>Claims run in</span><strong data-testid="waiver-next">{untilText(mins)}</strong><small>{day(w.next_run)} {timeOf(w.next_run)}, then every {[...new Set(w.runs.map((r) => fmt(r, { weekday: "long" })))].join(" and ")}</small></div>
        {faab ? <div><span>FAAB left</span><strong>${w.faab_left}</strong><i className="sb-meter"><i style={{ width: `${(100 * w.faab_left) / w.budget}%` }} /></i><small>of ${w.budget}, blind bids</small>{w.bids && <small>Winning bids here: half are ${w.bids.typical} or less, a quarter ${w.bids.high} or more</small>}</div> : <div><span>Claim order</span><strong>{w.type}</strong><small>priority</small></div>}
        {w.weakest?.length > 0 && <div className="drops"><span>Your lowest forecasts, FP/G</span><ul>{w.weakest.map((c) => <li key={c.sleeper_id}><button type="button" onClick={() => onSelect(c.player_id)}>{c.name}</button><b>{c.forecast.toFixed(1)}</b></li>)}</ul></div>}
      </div>
      {(best.length > 0 || rising.length > 0) && (
        <div className="sb-watch" data-testid="free-to-watch">
          {best.length > 0 && <Section title="Best free agent by position" note="Forecast FP/G">
            <ol className="sb-bypos">{best.map((p) => (
              <li key={p.sleeper_id}><PosTag text={p.best} /><Who sid={p.sleeper_id} name={p.name} team={p.team} pos={p.pos} tag={p.injury_tag} onClick={() => onSelect(p.player_id)} /><b>{p.forecast?.toFixed(1)}</b><Notes lines={teammateNotes(p)} />{p.why && <p>{p.why}</p>}</li>
            ))}</ol></Section>}
          {rising.length > 0 && <Section title="On the rise" note="Last 7 days against the 3 weeks before">
            <table className="sb-table sb-rise"><thead><tr><th>Player</th><th className="num">Minutes</th><th className="num">FP/G</th><th className="num">Forecast</th></tr></thead>
              <tbody>{rising.map((p) => (
                <tr key={p.sleeper_id}><td><Who sid={p.sleeper_id} name={p.name} team={p.team} pos={p.pos} tag={p.injury_tag} onClick={() => onSelect(p.player_id)} /><Notes lines={teammateNotes(p)} />{p.why && <p>{p.why}</p>}</td>
                  <td className="num"><small>{p.was?.min}</small>{p.min}</td><td className="num"><small>{p.was?.fp?.toFixed(1)}</small>{p.fp?.toFixed(1)}</td>
                  <td className="num strong">{p.forecast?.toFixed(1)}</td></tr>
              ))}</tbody></table></Section>}
        </div>
      )}
      <Section title="Best available" note={`${w.claims.length} free agents, highest forecast first`} tools={onAll && <ResearchLink onOpen={onAll} testid="all-free-agents">See all free agents</ResearchLink>}>
        {!w.claims.length ? <p className="sb-quiet">No free agents found.</p> : (
          <div className="sb-scroll sb-claims"><table className="sb-table">
            <thead><tr>{th("name", "Player", { left: true, first: "asc" })}{th("forecast", "Forecast", { tip: FORECAST_TIP, testid: "sort-forecast" })}{th("gain", "Gain", { tip: gainTip(w.weakest), testid: "sort-gain" })}{STATS.map(([k, l]) => th(k, l, { testid: `sort-${k}` }))}
              {th("owned", "Rostered", { tip: "The share of all Sleeper leagues that have him on a roster.", testid: "sort-owned" })}{th("started", "Started", { tip: "The share of all Sleeper leagues that started him this week.", testid: "sort-started" })}
              {th("games_left", "Games left", { tip: `His games this week after a claim lands (${day(w.next_run)} ${timeOf(w.next_run)}).`, testid: "sort-games_left" })}{th("games_next", "Next week", { tip: LOCKED_TIP, testid: "sort-games_next" })}</tr></thead>
            <tbody>{claims.map((c) => (
              <tr key={c.player_id}><td><Who sid={c.sleeper_id} name={c.name} team={c.team} pos={c.pos} tag={c.injury_tag} onClick={() => onSelect(c.player_id)} /><Notes lines={teammateNotes(c, 1)} /></td>
                <td className="num strong" data-testid="waiver-forecast">{c.forecast?.toFixed(1) ?? "-"}</td><td className={`num ${c.gain > 0 ? "sb-good" : c.gain < 0 ? "sb-bad" : ""}`}>{signedText(c.gain)}</td>
                {STATS.map(([k]) => <td key={k} className="num" data-testid={k === "fp" ? "waiver-stats" : undefined}>{c.season ? (k === "fp" ? c.season.fp.toFixed(2) : k === "gp" ? c.season.gp : c.season[k]?.toFixed(1) ?? "-") : "-"}</td>)}
                <td className="num">{share(c.owned)}</td><td className="num">{share(c.started)}</td><td className="num strong">{c.games_left}</td><td className="num strong">{c.games_next}{c.locked_next != null && <small>{c.locked_next.toFixed(1)} FP</small>}</td></tr>
            ))}</tbody>
          </table></div>
        )}
      </Section>
      <Pickups rows={w.pickups || []} onSelect={onSelect} />
    </div>
  );
}
