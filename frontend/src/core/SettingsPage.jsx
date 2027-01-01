import { useCallback, useEffect, useRef, useState } from "react";
import { Title } from "./Title.jsx";
import Skeleton from "./Skeleton.jsx";
import { PosTag } from "./Pos.jsx";
import { api } from "../api.js";
import useSaveShortcut from "../useSaveShortcut.js";
import { Err, Swap } from "./motion.jsx";

const SLOT_TYPES = ["PG", "SG", "SF", "PF", "C", "G", "F", "UTIL", "BN", "IR"];
const BASE_KEYS = ["pts", "reb", "ast", "stl", "blk", "tov", "fgm", "fga", "ftm", "fta", "fg3m", "fg3a", "oreb", "dreb", "pf"];
const INJURY_STATUSES = ["healthy", "day_to_day", "out_short_term", "out_long_term", "out_season"];
const SLEEPER_RAW = ["DTD", "Out", "IR"];
const STATS = ["pts", "reb", "ast", "stl", "blk"];

function Num({ value, onChange, step = "any", ...rest }) {
  return <input type="number" step={step} value={value ?? ""} onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))} {...rest} />;
}

export default function SettingsPage({ leagueId }) {
  const [s, setS] = useState(null);
  const [saved, setSaved] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [managers, setManagers] = useState([]);
  const loadManagers = useCallback(() => {
    if (leagueId) api.get(`/leagues/${leagueId}/managers`).then(setManagers).catch(() => setManagers([]));
  }, [leagueId]);
  useEffect(() => { loadManagers(); }, [loadManagers]);
  const markMe = (id) => api.patch(`/leagues/${leagueId}/managers/${id}`, { is_user: true }).then(() => { loadManagers(); setMsg("Saved: that manager is you."); }).catch((e) => setError(e.message));

  const load = useCallback(() => {
    if (!leagueId) return;
    api.get(`/leagues/${leagueId}/settings`).then((data) => { setS(data); setSaved(data); }).catch((e) => setError(e.message));
  }, [leagueId]);
  useEffect(() => { load(); }, [load]);

  const saveRef = useRef(null);
  const dirty = s && saved && JSON.stringify(s) !== JSON.stringify(saved);

  const save = useCallback(async () => {
    if (!s) return;
    setMsg(""); setError("");
    try {
      const result = await api.put(`/leagues/${leagueId}/settings`, s);
      setS(result); setSaved(result);
      setMsg("Settings saved.");
    } catch (e) {
      setError(e.message);
    }
  }, [leagueId, s]);
  useSaveShortcut(save, !!s);

  if (!leagueId) return <p className="muted">Pick a league first.</p>;
  if (!s) return error ? <p>{error}</p> : <Skeleton kind="settings" />;

  const set = (patch) => setS({ ...s, ...patch });
  const setDeep = (key, patch) => setS({ ...s, [key]: { ...s[key], ...patch } });
  const slotCount = (slot) => s.roster_slots.find((r) => r.slot === slot)?.count ?? 0;
  const setSlot = (slot, count) => {
    const others = s.roster_slots.filter((r) => r.slot !== slot);
    set({ roster_slots: count > 0 ? [...others, { slot, count }] : others });
  };
  const mandatory = s.roster_slots.filter((r) => r.slot !== "IR").reduce((a, r) => a + r.count, 0);

  const bonus = s.scoring.bonuses;
  const setBonus = (i, patch) => setDeep("scoring", { bonuses: bonus.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  return (
    <div>
      <Title>League settings</Title>
      <div className="panel">
        <Title>General</Title>
        <div className="grid3">
          <label data-setting="league-name">Name <input type="text" value={s.name} onChange={(e) => set({ name: e.target.value })} /></label>
          <label data-setting="season">Season <input type="text" value={s.roster_season} onChange={(e) => set({ roster_season: e.target.value })} /></label>
          <label data-setting="last-season">Last season <input type="text" value={s.stats_season} onChange={(e) => set({ stats_season: e.target.value })} /></label>
          <label data-setting="game-mode">Game mode <select value={s.game_mode} onChange={(e) => set({ game_mode: e.target.value })}><option value="lock_in">Lock-In</option><option value="standard">Standard</option></select>
            <span className="muted small">Today, League, News and Waivers are for Lock-In leagues.</span></label>
          <label data-setting="waiver-runs">Waiver runs
            <span className="day-pick" data-testid="waiver-days">{["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d, i) => {
              const days = s.waiver_days || [5, 6], on = days.includes(i);
              return <button key={d} type="button" className={on ? "active" : ""} disabled={on && days.length === 1}
                onClick={() => set({ waiver_days: on ? days.filter((x) => x !== i) : [...days, i].sort() })}>{d}</button>;
            })}</span>
            <select value={s.waiver_hour ?? 2} onChange={(e) => set({ waiver_hour: Number(e.target.value) })} data-testid="waiver-hour">
              {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{`${h % 12 || 12}:00 ${h < 12 ? "AM" : "PM"}`}</option>)}</select>
            <span className="muted small">When waivers run in your league, in {(s.waiver_timezone || s.timezone).replace(/_/g, " ")} time.</span></label>
          <label data-setting="you-are">You are <select value={managers.find((m) => m.is_user)?.manager_id || ""} onChange={(e) => markMe(e.target.value)} data-testid="you-are">
            {managers.map((m) => <option key={m.manager_id} value={m.manager_id}>{m.name}</option>)}</select>
            <span className="muted small">Your team: your side of the matchup, waivers, news. Saves at once.</span></label>
          <label data-setting="draft-type">Draft type <select value={s.draft_type} onChange={(e) => set({ draft_type: e.target.value })}><option value="auction">Auction</option><option value="snake">Snake</option></select></label>
          <label data-setting="nomination-order">Nomination order <select value={s.nomination_order_type} onChange={(e) => set({ nomination_order_type: e.target.value })}><option value="fixed_rotation">Fixed rotation</option><option value="snake">Snake</option></select></label>
          <label data-setting="scoring-format">Scoring format <select value={s.scoring_format} onChange={(e) => set({ scoring_format: e.target.value })}><option value="h2h_points">H2H points</option></select></label>
          <label data-setting="budget">Budget per manager $<Num value={s.budget_per_manager} onChange={(v) => set({ budget_per_manager: v })} data-testid="budget" /></label>
          <label data-setting="min-bid">Minimum bid $<Num value={s.min_bid} onChange={(v) => set({ min_bid: v })} /></label>
          <label data-setting="bid-increment">Bid increment $<Num value={s.bid_increment} onChange={(v) => set({ bid_increment: v })} /></label>
          <label>Managers <span className="muted">{s.num_managers} (edit under Managers, above)</span></label>
        </div>
      </div>

      <div className="panel knobs">
        <Title>Ranking</Title>
        <div className="small muted">Value = weight avg × FP/G + weight ceiling × ceiling, × games confidence × injury × age × availability. FP/G blends Sleeper's season projection with last season (projection weight). All in fantasy points under the scoring above.</div>
        <div className="row">
          <label className="inline" data-setting="weight-avg">weight avg (FP/G) <Num value={s.ranking.weight_avg} onChange={(v) => setDeep("ranking", { weight_avg: v })} /></label>
          <label className="inline" data-setting="weight-ceiling">weight ceiling <Num value={s.ranking.weight_ceiling} onChange={(v) => setDeep("ranking", { weight_ceiling: v })} /></label>
          <label className="inline" data-setting="ceiling-metric">ceiling =
            <select value={s.ranking.ceiling_metric || "weekly_best"} onChange={(e) => setDeep("ranking", { ceiling_metric: e.target.value })} data-testid="ceiling-metric">
              <option value="weekly_best">average of each week's best game (Lock-In)</option>
              <option value="top_quarter">average of the top 25% of games</option>
              <option value="best_game">single best game (noisy)</option>
            </select>
          </label>
        </div>
        <div className="row">
          <label className="inline" data-setting="projection-weight" title="share of FP/G from Sleeper's season projection (role, minutes, new team); the rest is last season">projection weight (0–1) <Num value={s.ranking.projection_weight ?? 1} onChange={(v) => setDeep("ranking", { projection_weight: v ?? 0 })} data-testid="projection-weight" /></label>
          <label className="inline" data-setting="priced-bench" title="bench spots per team that get real auction money; the rest are $1 fills">priced bench spots <Num value={s.ranking.priced_bench_slots ?? 2} onChange={(v) => setDeep("ranking", { priced_bench_slots: v ?? 0 })} step="1" data-testid="priced-bench" /></label>
          <label className="inline" data-setting="min-games">min games for full confidence <Num value={s.ranking.min_games_full_confidence} onChange={(v) => setDeep("ranking", { min_games_full_confidence: v })} step="1" /></label>
          <label className="inline" data-setting="availability-weight">availability weight (0 = ignore missed weeks, 1 = scale fully) <Num value={s.ranking.availability_weight ?? 0} onChange={(v) => setDeep("ranking", { availability_weight: v ?? 0 })} data-testid="availability-weight" /></label>
          <label className="inline" data-setting="schedule-weight" title="Lock-In: more games in a week = more shots at a big night; fantasy playoff weeks count double">schedule weight (0 = off, 1 = full) <Num value={s.ranking.schedule_weight ?? 1} onChange={(v) => setDeep("ranking", { schedule_weight: v ?? 0 })} data-testid="schedule-weight" /></label>
          <label className="inline" data-setting="scarcity-weight" title="value measured against the replacement player at the scarcest position the player can fill">position scarcity weight (0 = off, 1 = full) <Num value={s.ranking.scarcity_weight ?? 1} onChange={(v) => setDeep("ranking", { scarcity_weight: v ?? 0 })} data-testid="scarcity-weight" /></label>
          <label className="inline" data-setting="hide-unrosterable"><input type="checkbox" checked={s.ranking.hide_unrosterable} onChange={(e) => setDeep("ranking", { hide_unrosterable: e.target.checked })} /> hide players I cannot roster</label>
        </div>
        <div className="row" data-setting="injury-value">
          <span>How much of his value an injured player keeps (1 = all):</span>
          {INJURY_STATUSES.map((k) => <label key={k} className="inline">{k.replace(/_/g, " ")} <Num value={s.ranking.injury_multipliers[k]} onChange={(v) => setDeep("ranking", { injury_multipliers: { ...s.ranking.injury_multipliers, [k]: v ?? 1 } })} /></label>)}
        </div>
        <div className="row" data-setting="injury-tags">
          <span>Count Sleeper's injury tags as:</span>
          {SLEEPER_RAW.map((k) => (
            <label key={k} className="inline">{k} → <select value={s.ranking.sleeper_injury_map[k] || "day_to_day"} onChange={(e) => setDeep("ranking", { sleeper_injury_map: { ...s.ranking.sleeper_injury_map, [k]: e.target.value } })}>{INJURY_STATUSES.map((x) => <option key={x} value={x}>{x.replace(/_/g, " ")}</option>)}</select></label>
          ))}
        </div>
        <div className="row" data-setting="age-penalty">
          <label className="inline">age penalty starts at <Num value={s.ranking.age_penalty_start} onChange={(v) => setDeep("ranking", { age_penalty_start: v })} step="1" /></label>
          <label className="inline">per year <Num value={s.ranking.age_penalty_per_year} onChange={(v) => setDeep("ranking", { age_penalty_per_year: v })} /></label>
          <label className="inline">max <Num value={s.ranking.age_penalty_max} onChange={(v) => setDeep("ranking", { age_penalty_max: v })} /></label>
        </div>
      </div>

      <div className="panel">
        <Title>Sleeper league</Title>
        <div className="row">
          <label className="inline small" data-setting="mock-draft" title="leave empty to follow your league's draft; to practise on a Sleeper mock draft, paste the number at the end of its link">follow a mock draft
            <input type="text" value={s.sleeper_draft_id || ""} placeholder="my league's draft" onChange={(e) => set({ sleeper_draft_id: e.target.value.trim() || null })} data-testid="sleeper-draft-id" />
          </label>
          <label className="inline small" data-setting="other-leagues" title="other Sleeper leagues with the same people (dynasty, old seasons, any format): shows each manager's favourite teams, young or veteran lean and past picks">other leagues with these managers
            <input type="text" key={(s.sleeper_history_league_ids || []).join(",")} defaultValue={(s.sleeper_history_league_ids || []).join(", ")} placeholder="league IDs, comma-separated" onBlur={(e) => set({ sleeper_history_league_ids: e.target.value.split(/[\s,]+/).filter(Boolean) })} data-testid="sleeper-history-ids" style={{ minWidth: 260 }} />
          </label>
        </div>
      </div>
        <div className="panel" data-setting="roster-slots">
          <Title>Roster slots <span className="muted small">— {mandatory} to fill in the draft, IR not counted</span></Title>
          <div className="row">
            {SLOT_TYPES.map((slot) => <label key={slot} className="inline"><PosTag text={slot} /> <Num value={slotCount(slot)} onChange={(v) => setSlot(slot, v || 0)} step="1" data-testid={`slot-${slot}`} /></label>)}
          </div>
        </div>

        <div className="panel" data-setting="keepers">
          <Title>Keepers</Title>
          <div className="row">
            <label className="inline"><input type="checkbox" checked={s.keeper.enabled} onChange={(e) => setDeep("keeper", { enabled: e.target.checked })} /> enabled</label>
            <label className="inline">max per manager <Num value={s.keeper.max_per_manager} onChange={(v) => setDeep("keeper", { max_per_manager: v })} step="1" data-testid="max-keepers" /></label>
            <label className="inline">deadline <input type="date" value={s.keeper.deadline || ""} onChange={(e) => setDeep("keeper", { deadline: e.target.value || null })} /></label>
          </div>
          <div className="row" data-setting="keeper-price">
            <span>Keeper price rule: this year's price = last year's price</span>
            <label className="inline">+ $<Num value={s.keeper.escalation?.increase_per_step ?? 1} onChange={(v) => setDeep("keeper", { escalation: { ...s.keeper.escalation, increase_per_step: v ?? 0 } })} step="1" data-testid="esc-increase" /></label>
            <label className="inline">{s.keeper.escalation?.round_up ? "per" : "per full"} $<Num value={s.keeper.escalation?.step_dollars ?? 5} onChange={(v) => setDeep("keeper", { escalation: { ...s.keeper.escalation, step_dollars: v ?? 1 } })} step="1" data-testid="esc-step" /></label>
            <label className="inline"><input type="checkbox" checked={!!s.keeper.escalation?.round_up} onChange={(e) => setDeep("keeper", { escalation: { ...s.keeper.escalation, round_up: e.target.checked } })} data-testid="esc-round-up" /> round up</label>
            <label className="inline"><input type="checkbox" checked={s.keeper.escalation?.enabled ?? true} onChange={(e) => setDeep("keeper", { escalation: { ...s.keeper.escalation, enabled: e.target.checked } })} /> enabled</label>
            <span className="muted small">(e.g. $17 → ${(s.keeper.escalation?.enabled ?? true) ? 17 + (s.keeper.escalation?.increase_per_step ?? 1) * Math[s.keeper.escalation?.round_up ? "ceil" : "floor"](17 / Math.max(1, s.keeper.escalation?.step_dollars ?? 5)) : 17})</span>
          </div>
        </div>

        <div className="panel" data-setting="scoring">
          <Title>Scoring</Title>
          <div className="base-scoring">
            {BASE_KEYS.map((k) => <label key={k} className="inline">{k} <Num value={s.scoring.base[k]} onChange={(v) => setDeep("scoring", { base: { ...s.scoring.base, [k]: v ?? 0 } })} data-testid={`base-${k}`} /></label>)}
          </div>
          <Title data-setting="bonuses">Per-game bonuses <span className="muted small">(a game can earn more than one)</span></Title>
          <table>
            <thead><tr><th>for</th><th>stat</th><th>at least</th><th>bonus</th><th></th></tr></thead>
            <tbody>
              {bonus.map((b, i) => (
                <tr key={i}>
                  <td><select value={b.kind} onChange={(e) => setBonus(i, { kind: e.target.value })}><option value="stat_threshold">one stat</option><option value="triple_double">triple-double</option></select></td>
                  <td>{b.kind === "stat_threshold" && <select value={b.stat || "pts"} onChange={(e) => setBonus(i, { stat: e.target.value })}>{STATS.map((x) => <option key={x}>{x}</option>)}</select>}</td>
                  <td>{b.kind === "stat_threshold" && <Num value={b.threshold} onChange={(v) => setBonus(i, { threshold: v })} step="1" />}</td>
                  <td><Num value={b.bonus} onChange={(v) => setBonus(i, { bonus: v ?? 0 })} data-testid={`bonus-${b.id}`} /></td>
                  <td><button className="danger" onClick={() => setDeep("scoring", { bonuses: bonus.filter((_, j) => j !== i) })}>remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button onClick={() => setDeep("scoring", { bonuses: [...bonus, { id: `bonus_${Date.now()}`, kind: "stat_threshold", stat: "pts", threshold: 30, bonus: 1 }] })}>Add bonus rule</button>
        </div>

      <div className="row sticky-bar">
        <button ref={saveRef} className="primary" onClick={save} data-testid="settings-save">Save settings (Ctrl+S)</button>
        <Swap id={!!dirty}>{dirty ? <span className="badge dirty" data-testid="settings-dirty">unsaved changes</span> : <span className="muted small">all changes saved</span>}</Swap>
        {dirty && <button onClick={() => setS(saved)}>Discard</button>}
        {msg && <span className="ok">{msg}</span>}<Err as="span" field={saveRef}>{error}</Err>
      </div>
    </div>
  );
}
