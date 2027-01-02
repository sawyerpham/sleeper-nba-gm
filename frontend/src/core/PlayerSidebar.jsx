import { useCallback, useEffect, useRef, useState } from "react";
import { Title, SubLabel } from "./Title.jsx";
import Skeleton from "./Skeleton.jsx";
import { PosList, PosTag, posClass, tierHue } from "./Pos.jsx";
import { api, getKeep, peek, qs } from "../api.js";
import { CallBadge, Term, TERMS } from "./Terms.jsx";
import Headshot from "./Headshot.jsx";
import TeamLink, { AbbrTag, TeamTag } from "./TeamLink.jsx";
import { ordinal } from "../draft/SpendingGuide.jsx";
import DraftLink from "./DraftLink.jsx";
import { PlayerOrigin } from "./OriginLogo.jsx";
import { SeasonCareer, SeasonHistory, SeasonLog, SeasonSummary } from "../lockin/SeasonProfile.jsx";
import Facts from "./Facts.jsx";
import Icon from "./Icon.jsx";
import InjuryTag from "./InjuryTag.jsx";
import { useWatch } from "./watch.js";
import { Swap } from "./motion.jsx";

export const STATUS = { "TWO-WAY": "two-way", "TEN-DAY": "10-day contract", RET: "retired", SUS: "suspended", NWT: "not with team" };
export const TABS = [["summary", "Summary"], ["log", "Game Log"], ["team", "Team"], ["career", "Career"], ["history", "History"]];
export default function PlayerSidebar({ leagueId, playerId, live, refreshKey, userName, onBlock, rankings, onSelectPlayer, season, onClose, onOpenGame, onOpenMatchup, onOpenDraft, view, onView }) {
  const [watched, toggleWatch] = useWatch(leagueId);
  const playerUrl = `/players/${playerId}` + qs({ league_id: leagueId, include_history: season ? false : null });
  const seasonUrl = `/leagues/${leagueId}/season/player/${playerId}`;
  // On the season screens, the last time this card was open (under 15 minutes ago) shows at once while a fresh one loads.
  const [data, setData] = useState(() => (season && playerId ? peek(playerUrl) : null));
  const [rec, setRec] = useState(null);
  const [spend, setSpend] = useState(null);
  const [fit, setFit] = useState(null);
  const [error, setError] = useState("");
  const [sea, setSea] = useState(() => (season && playerId ? peek(seasonUrl) : null));
  // The tab lives in the card's history entry (view / onView) too, so Back from a game returns to the same tab.
  const [tab, setTabState] = useState(view?.tab || "summary");
  const setTab = (t) => { setTabState(t); onView?.({ tab: t }); };
  useEffect(() => { if (view?.tab) setTabState(view.tab); }, [view?.tab]);
  useEffect(() => { if (!view?.tab) onView?.({ tab }); }, [playerId]); // a new player keeps the open tab: record it in his entry

  const latest = useRef(0);
  const load = useCallback(() => {
    if (!playerId) return;
    const ticket = ++latest.current;
    const opt = (p) => p.catch(() => null);
    if (season && peek(playerUrl) && peek(seasonUrl)) { setData(peek(playerUrl)); setSea(peek(seasonUrl)); }
    Promise.all([
      season ? getKeep(playerUrl) : api.get(playerUrl), // the season card doesn't show his history, and it can mean a slow NBA.com call
      season ? null : opt(api.get(`/leagues/${leagueId}/fit/${playerId}`)),
      live && !season ? opt(api.get(`/leagues/${leagueId}/recommend/${playerId}`)) : null,
      live && !season ? opt(api.get(`/leagues/${leagueId}/spending` + qs({ player_id: playerId })).then((g) => g.focus)) : null,
      season ? getKeep(seasonUrl).catch(() => peek(seasonUrl)) : null, // a live refresh that fails keeps what is shown
    ]).then(([d, f, r, sp, se]) => {
      if (ticket !== latest.current) return;
      setData(d); setFit(f); setRec(r); setSpend(sp); setSea(se); setError("");
    }).catch((e) => { if (ticket === latest.current) setError(e.message || "Couldn't load this player."); });
  }, [leagueId, playerId, live, season]);

  useEffect(() => { load(); }, [load, refreshKey]);

  if (!playerId) return season ? null : <div className="panel muted">Select a player to see his profile, his Fit for your team, his Worth and his Max.</div>;
  if (!data) return <div className={`panel ${season ? "scroll" : ""}`}>{error || <Skeleton kind={season ? "player" : "draftPlayer"} tab={tab} />}</div>;

  const rec_ = data.record;
  const shownId = rec_.player_id;
  const row = rankings?.find((r) => r.player_id === shownId);
  const bio = rec_.bio;
  const ov = data.overrides || { eligibility: [], eligibility_source: "none", injury_status: "healthy", injury_source: "none" };
  const val = data.valuation;
  const ranks = sea?.player_id === shownId ? sea : null;   // "—" until his season loads


  const head = (
    <>
      {onClose && <button className="sidebar-close" onClick={onClose} title="Close profile" data-testid="sidebar-close" aria-label="Close profile"><Icon name="x" /></button>}
      <div className="sec profile-top">
      <h3>
        <Headshot sleeperId={rec_.sleeper_id} name={rec_.full_name} size="lg" />
        {rec_.full_name} <span className="muted">{rec_.fantasy?.number != null && `#${rec_.fantasy.number} `}{rec_.team_abbr ? <TeamTag abbr={rec_.team_abbr} boxed /> : <AbbrTag />}</span>
        <span className="profile-tags">
          <span>{ov.eligibility.length ? <PosList list={ov.eligibility} /> : "no position"}</span>
          {season && data.team?.role && (
            <span className="profile-ranks"><span className={`role-tag ${data.team.role.star ? "star" : ""}`} data-testid="team-role"
              data-tip={data.team.role.shared_with ? `Shares the #1 option with ${data.team.role.shared_with.name} (${data.team.role.shared_with.fpg} projected FP/G)` : undefined}>{data.team.role.star ? "★ " : ""}{data.team.role.label}</span></span>
          )}
          {!season && (row?.pos_rank || row?.tier != null || data.team?.role) && (
            <span className="profile-ranks">
              {data.team?.role && (() => {
                const r = data.team.role;
                return <span className={`role-tag ${r.star ? "star" : ""}`} data-testid="team-role"
                  data-tip={`#${r.rank} on ${data.team.abbr} at ${r.fpg} projected FP/G, ${Math.round(r.share * 100)}% of the top 8's production${r.vs ? `; ${r.shared_with ? "shared with" : r.star ? "next best" : "the #1 is"} ${r.vs.name} at ${r.vs.fpg}` : ""}`}>
                  {r.star ? "★ " : ""}{r.label}</span>;
              })()}
              {row?.pos_rank && <span className={`pos-c ${posClass(row.pos_rank)}`} data-tip={TERMS.pos_rank[1]}>{row.pos_rank}</span>}
              {row?.tier != null && <span className={`tier-cell ${row.tier_size >= 3 && row.tier_left <= 2 ? "last" : ""}`} style={tierHue(row.tier)} data-tip={`${row.tier_left} of ${row.tier_size} still available. ${TERMS.tier[1]}`}>T{row.tier}</span>}
            </span>
          )}
        </span>
        {bio.draft_year && <span className="profile-draft"><DraftLink year={bio.draft_year} onOpen={onOpenDraft && (() => onOpenDraft(bio.draft_year, shownId))}>Drafted {bio.draft_year}, round {bio.draft_round}, #{bio.draft_number}</DraftLink></span>}
        {data.origin && <span className="profile-draft"><PlayerOrigin origin={data.origin} /></span>}
        {STATUS[rec_.sleeper_status] && <span className="badge">{STATUS[rec_.sleeper_status]}</span>}
        {(rec_.unsigned_per_sleeper || rec_.sleeper_status === "FA") && <span className="badge warn">unsigned</span>}
        {rec_.team_conflict && <span className="badge info" data-tip={`Listed with both ${rec_.team_conflict.sleeper} and ${rec_.team_conflict.nba_api}: he may have just moved.`}>team?</span>}
        {!rec_.has_stats && <span className="badge warn">no stats</span>}
      </h3>
      <div className="profile-facts">
      {season && <dl className="profile-bio" data-testid="profile-ranks">
        {[["Pos rank", ranks?.pos_rank], ["Overall", ranks?.overall_rank && `#${ranks.overall_rank}`],
          ["Owned", ranks?.owned != null && `${Math.round(ranks.owned)}%`],
          ["Started", ranks?.started != null && `${Math.round(ranks.started)}%`]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}
      </dl>}
      <dl className="profile-bio" data-testid="profile-bio">
        {[["Height", bio.height_in && `${Math.floor(bio.height_in / 12)}'${bio.height_in % 12}"`],
          ["Weight", bio.weight_lbs && `${bio.weight_lbs} lb`],
          ["Age", bio.age],
          ["Exp", bio.years_exp != null && (bio.years_exp ? `${bio.years_exp} yr${bio.years_exp > 1 ? "s" : ""}` : "Rookie")]].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      </div>
      {season && <button className={`small watch-btn ${watched.includes(shownId) ? "on" : ""}`} onClick={() => toggleWatch(shownId)} data-testid="watch-btn"><Swap>{watched.includes(shownId) ? "Unwatch" : "Watch"}</Swap></button>}
      </div>
      {error && <div className="error">{error}</div>}
    </>
  );

  const teamCard = data.team && (
    <div className="team-card" data-testid="team-card">
      <TeamSummary t={data.team} />
      {season && sea?.team_ranks && <TeamRanks r={sea.team_ranks} />}
      {season && data.team.depth_grid ? <DepthGrid grid={data.team.depth_grid} onSelectPlayer={onSelectPlayer} /> : (
      <div className="teammates">
        {[["Starters", data.team.teammates.filter((m) => m.starter)], ["Next up", data.team.teammates.filter((m) => !m.starter)]].map(([label, list]) => (
          <div key={label} className="teammate-col">
            <div className="bid-label">{label}</div>
            {list.map((m) => (
              <div key={m.player_id} className={`teammate ${m.is_self ? "self" : ""} ${m.drafted_by ? "taken" : ""}`}
                onClick={() => !m.is_self && onSelectPlayer?.(m.player_id)}
                title={[m.pos.join(" "), m.min && `${m.min} min`, m.drafted_by && `drafted by ${m.drafted_by}`].filter(Boolean).join("\n")}>
                <PosTag className="teammate-rank" text={m.depth || "—"} />
                <Headshot sleeperId={m.sleeper_id} name={m.name} size="sm" />
                <span className="teammate-name">{m.name}</span>
                <span className="teammate-fpg">{m.fpg.toFixed(1)}</span>
              </div>
            ))}
          </div>
        ))}
      </div>)}
      {season && <RosterStatus injuries={data.team.injuries || []} onOpenPid={onSelectPlayer} />}
    </div>
  );

  if (season) {
    const ready = sea && sea.player_id === shownId;
    return (
      <div className="panel scroll" data-testid="player-sidebar" style={{ position: "relative" }}>
        {head}
        <nav className="profile-tabs" data-testid="profile-tabs">
          {TABS.map(([id, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)} data-testid={`profile-${id}`}>{label}</button>)}
        </nav>
        {!ready ? <Skeleton kind="tab" tab={tab} />
          : tab === "summary" ? <SeasonSummary key={sea.player_id} sea={sea} onOpenGame={onOpenGame} onOpenMatchup={onOpenMatchup} />
          : tab === "log" ? <SeasonLog key={sea.player_id} sea={sea} leagueId={leagueId} onOpenGame={onOpenGame} view={view} onView={onView} />
          : tab === "team" ? (teamCard || <div className="small muted">No NBA team.</div>)
          : tab === "career" ? <SeasonCareer key={sea.player_id} sea={sea} origin={data.origin} leagueId={leagueId} grid={data.team?.depth_grid} Grid={DepthGrid} onSelectPlayer={onSelectPlayer}
              onOpenLog={(season) => { setTabState("log"); onView?.({ tab: "log", season }); }} />
          : <SeasonHistory sea={sea} />}
      </div>
    );
  }

  return (
    <div className="panel scroll" data-testid="player-sidebar" style={{ position: "relative" }}>
      {head}

      {!season && fit && fit.player_id === shownId && (
        <div className={`fit-card ${fit.verdict}`} data-testid="team-fit">
          <div className="fit-head"><span className="bid-label"><Term k="fit" /> for your team</span> <strong data-testid="team-fit-headline">{fit.headline}</strong></div>
          <ul className="small guide-lines">{fit.score_lines.map((r, i) => <li key={i}>{r}</li>)}</ul>
          {fit.notes.length > 0 && (
            <>
              <div className="bid-label" style={{ marginTop: 6 }}>Worth knowing (not in the score)</div>
              <ul className="small guide-lines">{fit.notes.map((r, i) => <li key={i}>{r}</li>)}</ul>
            </>
          )}
        </div>
      )}

      {!season && fit?.keeper && fit.player_id === shownId && (() => {
        const k = fit.keeper, cls = { good: "good", even: "even", bad: "bad" }[k.verdict];
        return (
          <div className="small keeper-line sec" data-testid="keeper-outlook">
            <span className="bid-label"><Term k="keeper_outlook" /></span>{" "}
            <span className={`verdict ${cls}`} data-tip={TERMS.keep_call[1]}>{k.verdict.toUpperCase()} keep</span>
            {k.stash && <> <Term k="stash" className="verdict even" /></>}
            <span className="muted"> at his Max ${k.buy_price} → keep at <strong>${k.next_price}</strong>, worth ~${k.next_worth} ({k.surplus >= 0 ? "+" : "−"}${Math.abs(k.surplus)})</span>
            {k.good_up_to != null && <div className="muted">GOOD keep if you get him for <strong>≤ ${k.good_up_to}</strong></div>}
            {k.young && <span className="badge" data-tip="23 or younger: he may still improve. This estimate counts growth only through his age-21 season (+10%).">young, may improve</span>}
          </div>
        );
      })()}

      {!season && !live && row?.worth != null && (
        <div className="small sec" data-testid="pre-worth">
          <span className="bid-label"><Term k="worth" /></span> <strong style={{ fontSize: "1.3em" }}>${row.worth}</strong>
          <span className="muted"> at the first nomination, after keepers. Max and your call show once the draft is live.</span>
        </div>
      )}

      {!season && rec && (
        <div className="sec" data-testid="recommendation">
          <Title>Bid guide <span className="badge info">for {userName || "you"}</span>{onBlock && <span className="badge">on the block</span>}</Title>
          <div className="bid-grid">
            <div className="bid-cell primary">
              <div className="bid-label"><Term k="worth" /></div>
              <div className="bid-num" data-testid="rec-worth">${Math.round(rec.fair_value)}</div>
            </div>
            <div className="bid-cell">
              <div className="bid-label"><Term k="max" /></div>
              <div className="bid-num" data-testid="rec-max">{rec.can_bid ? `$${rec.recommended_max}` : "—"}</div>
            </div>
            <div className="bid-cell">
              <div className="bid-label"><Term k="cap">Your cap</Term></div>
              <div className="bid-num">${rec.my_max_bid}</div>
            </div>
          </div>
          {spend && rec.can_bid && (
            <div className="small" style={{ margin: "4px 0" }} data-testid="spend-verdict">
              <CallBadge call={spend.verdict} />
              {spend.verdict !== "cannot" && <span className="muted"> <Term k="comfort">comfort limit</Term> ${spend.stretch}, <Term k="walk">walk-away</Term> ${spend.walk_away}</span>}
            </div>
          )}
          {!rec.can_bid && <div className="warn-text small">You can't bid: {rec.rationale[rec.rationale.length - 1]}</div>}
          <details className="small" style={{ marginTop: 4 }}>
            <summary>show the math</summary>
            <ul>{spend?.text && <li data-testid="call-why">{spend.text}</li>}{rec.rationale.map((line, i) => <li key={i}>{line}</li>)}</ul>
          </details>
        </div>
      )}

      <div className="small sec" data-testid="sleeper-info">
        <span className="muted">Status:</span>{" "}
        <strong className={ov.injury_status === "healthy" ? "" : "warn-text"}>{ov.injury_status.replace(/_/g, " ")}</strong>
        {ov.injury_note && <span className="muted"> ({ov.injury_note})</span>}
      </div>

      {teamCard}

      <Title>Fantasy points</Title>
      {row && (
        <div className="small sec" data-testid="fp-this-season">
          This season: <strong>{row.avg_fpts.toFixed(1)} <Term k="fpg">FP/G</Term></strong>{" "}
          {row.proj_fpts != null ? "(Sleeper projection)" : "(no projection yet: last season's number)"}
          {row.proj_fpts != null && row.last_fpts ? <span className={row.proj_fpts >= row.last_fpts ? "ok" : "warn-text"}>, {(row.proj_fpts - row.last_fpts) >= 0 ? "+" : ""}{(row.proj_fpts - row.last_fpts).toFixed(1)} vs last season</span> : null}
          {row.fpg_reason && row.fpg_reason.reason !== "steady" && (
            <div data-testid="fpg-reason">
              Why: {row.fpg_reason.detail || row.fpg_reason.reason} <span className="muted">({row.fpg_reason.confidence} confidence)</span>
              {row.fpg_reason.sources?.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer" className="muted"> [{i + 1}]</a>)}
            </div>
          )}
        </div>
      )}
      {val && <div className="bid-label" style={{ marginTop: 8 }}>Last season (actual games)</div>}
      {val ? (
        <div className="small">
          <Facts rows={[["FP/G", val.avg_fpts], ["Avg best of week", val.weekly_best_avg], ["Best game", val.best_game_fpts],
            ["Top 25% avg", val.top_quarter_avg], ["Total FP", Math.round(val.total_fpts)], ["Games", val.games_played],
            ["Weeks played", `${val.weeks_played} of ${val.season_weeks}`], ["Minutes", val.minutes_avg], ["Teams", val.teams_played_for.join(", ") || "—"]]} />
          {Object.keys(val.availability_seasons || {}).length > 0 && (
            <div data-testid="avail-seasons"><Term k="avail" />: <strong>{Math.round(val.availability * 100)}%</strong>
              <span className="muted"> = {Object.entries(val.availability_seasons).map(([s, x]) => `${Math.round(x * 100)}% (${s})`).join(", ")}</span>
            </div>
          )}
        </div>
      ) : <p className="muted small">No games last season.</p>}

      {data.detail?.season_totals?.length > 0 && (
        <>
          <details><summary className="small">Season history</summary>
          <table className="small">
            <thead><tr><th>season</th><th>team</th><th>age</th><th>GP</th><th>MIN</th><th>PTS</th><th>REB</th><th>AST</th><th>STL</th><th>BLK</th><th>3PM</th><th>3PA</th><th>TOV</th></tr></thead>
            <tbody>
              {data.detail.season_totals.slice().reverse().map((t, i) => (
                <tr key={i}><td>{t.season}</td><td><TeamTag abbr={t.team_abbr} /></td><td>{t.age ?? ""}</td><td>{t.gp}</td><td>{t.gp ? (t.minutes / t.gp).toFixed(1) : ""}</td>
                  <td>{t.gp ? (t.pts / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.reb / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.ast / t.gp).toFixed(1) : ""}</td>
                  <td>{t.gp ? (t.stl / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.blk / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.fg3m / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.fg3a / t.gp).toFixed(1) : ""}</td><td>{t.gp ? (t.tov / t.gp).toFixed(1) : ""}</td></tr>
              ))}
            </tbody>
          </table>
          </details>
        </>
      )}
    </div>
  );
}

/** The team summary box (logo, name and record, then a row of ranks: overall, conference, fantasy points), shared by the team panel and a player's Team tab. `link` makes the name open the team. */
export function TeamSummary({ t, link = true }) {
  return (
    <div className="tp-head sec" data-testid="team-summary">
      <TeamLink abbr={link ? t.abbr : null}><img className="pic lg" src={t.logo} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /></TeamLink>
      <div className="tp-title">
        <h3 className="tp-name">{link ? <TeamLink abbr={t.abbr}>{t.name}</TeamLink> : t.name}
          {t.record && <span className="tp-rec muted" data-testid="team-nba-record">{t.record}</span>}</h3>
      </div>
      <div className="tp-places" data-testid="team-places">
        {t.conf_rank && <div><strong>#{t.overall_rank}</strong><span>Overall</span></div>}
        {t.conf_rank && <div><strong>#{t.conf_rank}</strong><span className={`conf conf-${t.conference}`}>{t.conference}</span></div>}
        <div data-tip={`${t.fp_projected ? "Its top 8 players' projected FP/G added up" : "Fantasy points its players score per game this season"} (${t.fpg.toFixed(1)}), ranked among ${t.teams} teams`}><strong>#{t.fp_rank}</strong><span>Fantasy points</span></div>
      </div>
    </div>
  );
}

export const RANK_STATS = [["reb", "Rebounds"], ["ast", "Assists"], ["blk", "Blocks"], ["stl", "Steals"],
  ["tpm", "3-pointers"], ["tpa", "3PT attempts"], ["fga", "FG attempts"], ["to", "Turnovers"]];
export function TeamRanks({ r }) {
  const step = (rank) => Math.min(6, Math.floor(((rank - 1) / r.teams) * 7));
  const rank = (x) => <strong style={{ color: `var(--rank-${step(x.rank)})` }}>{ordinal(x.rank)}</strong>;
  return (
    <div className="team-ranks" data-testid="team-ranks">
      {[["offense", "Offense"], ["defense", "Defense"]].map(([side, title]) => (
        <div key={side} className="team-ranks-side">
          <div className="team-ranks-head" style={{ "--rk": 1 - (r[side].pts.rank - 1) / Math.max(1, r.teams - 1) }}><span>{title}</span>{rank(r[side].pts)}</div>
          {RANK_STATS.map(([k, label]) => (
            <div key={k} className="team-ranks-row small" style={{ "--rk": 1 - (r[side][k].rank - 1) / Math.max(1, r.teams - 1) }}>
              <span>{side === "offense" ? label : k === "to" ? "Turnovers forced" : `${label} allowed`}</span>{rank(r[side][k])}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The Team card's Roster status: this NBA team's Questionable and Out players, from the team endpoint's `injuries`. */
export function RosterStatus({ injuries, onOpenPid }) {
  return (
    <div className="sec" data-testid="team-injuries"><Title className="sp-head">Roster status</Title>{[["q", "help", "Questionable"], ["out", "minuscircle", "Out"]].map(([g, icon, title]) => {
      const list = injuries.filter((h) => h.group === g);
      if (!list.length) return null;
      return (
        <section key={g} className={`tp-inj health-box-${g}`}>
          <SubLabel className={`health-${g}`}><Icon name={icon} /> {title}</SubLabel>
          {list.map((h) => (
            <div key={h.sid} className={`tp-inj-row ${h.player_id ? "clickable" : ""}`} onClick={() => h.player_id && onOpenPid?.(h.player_id)}>
              <Headshot sleeperId={h.sid} name={h.name} size="sm" />
              <span><strong>{h.name}</strong> <span className="small"><PosList list={h.pos} /></span><InjuryTag tag={h.status} /></span>
              <span className="small tp-inj-why">{[h.body, h.note].filter(Boolean).join(" ")}</span>
            </div>
          ))}
        </section>
      );
    })}{!injuries.length && <p className="small muted">Nobody is hurt.</p>}</div>
  );
}

export function DepthGrid({ grid, onSelectPlayer }) {
  const cols = Math.max(3, ...Object.values(grid).map((l) => l.length));
  return (
    <div className="dg-scroll"><table className="depth-grid small" data-testid="depth-grid" style={{ "--cols": cols }}>
      <thead><tr><th></th>{Array.from({ length: cols }, (_, i) => <th key={i}>{ordinal(i + 1)}</th>)}</tr></thead>
      <tbody>{["PG", "SG", "SF", "PF", "C"].map((pos) => (
        <tr key={pos} className="dg-row"><td className="dg-pos"><PosTag text={pos} /></td>
          {Array.from({ length: cols }, (_, i) => {
            const m = grid[pos]?.[i];
            return <td key={i} className={m ? `dg-cell ${m.is_self ? "self" : m.known === false ? "" : "clickable"}` : "muted"} onClick={() => m && !m.is_self && m.known !== false && onSelectPlayer?.(m.player_id)}
              data-tip={m?.starts != null ? `${m.gp} games, ${m.starts} started\n${m.min} minutes a game` : m ? [m.injury && `${m.injury}${m.injury_body ? ` (${m.injury_body})` : ""}`, `${m.fpg} FP/G`, m.drafted_by && `drafted by ${m.drafted_by}`].filter(Boolean).join("\n") : ""}>
              {m ? <><Headshot sleeperId={m.sleeper_id} name={m.name} size="sm" /> <span className={`dg-name ${m.health ? `health-${m.health}` : ""}`}>{m.name.split(" ")[0][0]}. {m.name.split(" ").slice(1).join(" ")}</span>{m.health && <InjuryTag tag={m.injury} />}</> : "—"}
            </td>;
          })}
        </tr>))}</tbody>
    </table></div>
  );
}
