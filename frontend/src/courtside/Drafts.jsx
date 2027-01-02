import React, { useState } from "react";
import Icon from "../core/Icon.jsx";
import OriginLogo from "../core/OriginLogo.jsx";
import { PosTag } from "../core/Pos.jsx";
import SearchInput from "../core/SearchInput.jsx";
import Skeleton from "../core/Skeleton.jsx";
import { BEST_PICKS, BEST_TIP, DraftedBy, LINES, POS, STAR_STATS, STATS, conferenceName, photoOf, statText, statTip, teamName, unplacedNote, useDraftClass } from "../lockin/draftClass.jsx";
import { Manager, Section, Who, useOrder } from "./parts.jsx";

const FIRST_FULL_PHOTOS = 2003;
const NO_FILTERS = { pos: [], from: [], conf: "", team: "", owner: "" };

export default function Drafts({ leagueId, openPid, players, teamOf, owners, startYear }) {
  const draft = useDraftClass({ leagueId, players, teamOf, fitsOwner: owners.fits, startYear });
  const columns = useOrder(null);
  const [q, setQ] = useState(""), [filters, setFilters] = useState(NO_FILTERS), [open, setOpen] = useState(false);
  if (draft.opening) return <Skeleton kind="draftClass" label="Loading the draft" />;
  if (draft.empty) return <p className="sb-quiet">No drafts stored yet.</p>;

  const flip = (kind, v) => setFilters({ ...filters, [kind]: filters[kind].includes(v) ? filters[kind].filter((x) => x !== v) : [...filters[kind], v] });
  const chip = (kind, v, label) => <button key={v} type="button" aria-pressed={filters[kind].includes(v)} onClick={() => flip(kind, v)}>{label}</button>;
  const choose = (kind, title, values, label) => (
    <fieldset><legend>{title}</legend>
      <select aria-label={title} value={filters[kind]} onChange={(e) => setFilters({ ...filters, [kind]: e.target.value })}>
        <option value="">Any</option>{values.map((v) => <option key={v} value={v}>{label(v)}</option>)}</select></fieldset>
  );
  const chosen = Object.entries(filters).map(([kind, v]) => [kind, [v].flat().filter(Boolean)]).filter(([, list]) => list.length);
  const count = chosen.reduce((n, [, list]) => n + list.length, 0);
  const keep = (p) => (!q.trim() || draft.test.name(p, q)) && chosen.every(([kind, list]) => list.some((v) => draft.test[kind](p, v)));
  const clear = () => { setQ(""); setFilters(NO_FILTERS); };
  const changeYear = (y) => { draft.setYear(y); clear(); };

  return (
    <div className="sb-research sb-drafts" data-testid="nba-drafts">
      <aside className={open ? "open" : ""}>
        <SearchInput aria-label="Search players or colleges" value={q} onChange={setQ} data-testid="players-search" />
        <button type="button" className="sb-filter-open" aria-expanded={open} onClick={() => setOpen(!open)}>Filters{count > 0 && <span className="sb-count">{count}</span>}</button>
        <div className="sb-facets" inert={draft.loading}>
          <fieldset><legend>Position</legend><div className="sb-chips">{POS.map((v) => chip("pos", v, <PosTag text={v} />))}</div></fieldset>
          {draft.stillPlaying && choose("owner", "Fantasy team", owners.pick[2], (v) => owners.label({ value: v }))}
          {choose("team", "Drafted by", draft.teams, teamName)}
          {draft.conferences.length > 0 && choose("conf", "Conference", draft.conferences, (v) => conferenceName(v, draft.year))}
          {draft.origins.length > 0 && <fieldset><legend>From</legend><div className="sb-options">{draft.origins.map((o) => (
            <label key={o.school}><input type="checkbox" checked={filters.from.includes(o.school)} onChange={() => flip("from", o.school)} />
              <OriginLogo path={o.logo} name={o.name} size="sm" /><span data-tip={o.name}>{o.name}</span>{o.picks > 1 && <small>{o.picks}</small>}</label>))}</div></fieldset>}
          {(count > 0 || q) && <button type="button" className="sb-text-btn" onClick={clear} data-testid="players-clear">Clear filters</button>}
        </div>
      </aside>
      <div className="sb-results">
        <DraftHead draft={draft} changeYear={changeYear} />
        {draft.loading ? <Skeleton kind="nbaDraft" owned={draft.likelyPlaying} label="Loading the draft" /> : draft.error ? <p className="sb-quiet">{draft.error}</p> : <>
          <Stars draft={draft} openPid={openPid} />
          <Picks draft={draft} columns={columns} keep={keep} placing={filters.pos.length > 0} openPid={openPid} />
        </>}
      </div>
    </div>
  );
}

function DraftHead({ draft, changeYear }) {
  const step = (to, icon, label) => <button type="button" className="sb-icon-btn" disabled={to == null} aria-label={label} onClick={() => changeYear(to)}><Icon name={icon} /></button>;
  return (
    <header className="sb-draft-year">
      <select aria-label="Draft" value={draft.year ?? ""} onChange={(e) => changeYear(e.target.value)} data-testid="draft-year">
        {!draft.years.length && <option value="">Draft</option>}{draft.years.map((y) => <option key={y} value={y}>{y} draft</option>)}</select>
      <span className="sb-arrows">{step(draft.before, "chevron-left", "Previous draft")}{step(draft.after, "chevron-right", "Next draft")}</span>
      {draft.lineOffered && <span className="sb-seg" role="group" aria-label="Stats shown">
        {LINES.map(([k, label]) => <button key={k} type="button" aria-pressed={draft.line === k} onClick={() => draft.setLine(k)} data-testid={`draft-line-${k}`}>{label}</button>)}</span>}
    </header>
  );
}

const showWhenTabbedTo = ({ currentTarget: card }) => card.matches(":focus-visible") && card.scrollIntoView({ block: "nearest", inline: "nearest" });

function Stars({ draft, openPid }) {
  const photos = draft.year >= FIRST_FULL_PHOTOS, played = draft.best.length > 0;
  return (
    <Section title={played ? <span data-tip={BEST_TIP}>Best so far</span> : "First five picks"} note={played && "NBA career, per game"} data-testid="draft-stars">
      <ol className="sb-stars">
        {(played ? draft.best : draft.picks.slice(0, BEST_PICKS)).map((p) => (
          <li key={p.pick}>
            <button type="button" disabled={!p.card} onFocus={showWhenTabbedTo} onClick={() => openPid(p.player_id)}>
              <span className="sb-star-art"><span className="sb-star-pick">Pick<strong>{p.pick}</strong></span>{photos ? <img src={photoOf(p, "1040x760")} alt="" /> : <OriginLogo path={p.logo} name={p.school_name || p.name} size="lg" onDark />}</span>
              <b>{p.name}</b>
              <span className="sb-star-from">{photos && p.school && <OriginLogo path={p.logo} name={p.school_name} size="sm" onDark />}<span data-tip={p.school || p.team_name}>{p.school_name || p.team_name}</span></span>
              {played && <span className="sb-star-stats">{STAR_STATS.map(([k, label]) => <span key={k}>{statText(p.career, k)}<small>{label}</small></span>)}</span>}
            </button>
          </li>
        ))}
      </ol>
    </Section>
  );
}

function From({ p }) {
  if (!p.school) return <span className="sb-dim">-</span>;
  return (
    <span className="sb-who sb-from"><OriginLogo path={p.logo} name={p.school_name} />
      <span className="sb-who-text"><span className="sb-who-name"><span data-tip={p.school}>{p.school_name}</span></span>
        {p.conference && p.conference !== "other" && <span className="sb-who-sub">{p.conference}</span>}</span></span>
  );
}

function Picks({ draft, columns, keep, placing, openPid }) {
  const { shown, stillPlaying } = draft, { th } = columns;
  const sort = columns.sort?.key === "owner" && !stillPlaying ? null : columns.sort;
  const kept = draft.picks.filter(keep), rows = sort ? columns.order(kept, draft.sortValue) : kept;
  return (
    <>
      <p className="sb-foot">{rows.length} {rows.length === 1 ? "pick" : "picks"}{draft.note && `. ${draft.note}`}{placing && draft.unplaced > 0 && `${draft.note ? " " : ". "}${unplacedNote(draft.unplaced)}`}</p>
      <div className="sb-scroll"><table className="sb-table sb-picks">
        <thead><tr><th className="num">#</th>{th("name", "Player", { left: true, first: "asc" })}{th("from", "From", { left: true, first: "asc", tip: "College, club or high school" })}{th("team", "Drafted by", { left: true, first: "asc" })}
          {stillPlaying && th("owner", "Fantasy team", { left: true, first: "asc" })}{STATS.map(([k, l]) => th(k, l, { tip: statTip(shown, k) }))}</tr></thead>
        <tbody>{rows.map((p, i) => (
          <React.Fragment key={p.pick}>
            {!sort && p.round !== rows[i - 1]?.round && <tr className="sb-round"><th colSpan={4 + stillPlaying + STATS.length} scope="rowgroup"><span>Round {p.round}</span></th></tr>}
            <tr className={p.owner?.is_user ? "mine" : ""}><td className="num rank">{p.pick}</td>
              <td><Who src={photoOf(p)} name={p.name} team={p.team_now || undefined} pos={p.pos} tag={p.injury_tag} onClick={p.card ? () => openPid(p.player_id) : undefined} /></td>
              <td><From p={p} /></td>
              <td><DraftedBy p={p} /></td>
              {stillPlaying && <td data-tip={p.owner?.name}>{p.owner ? <Manager t={p.owner} mine={p.owner.is_user} /> : <span className="sb-dim">{p.team_now ? "Free agent" : "-"}</span>}</td>}
              {STATS.map(([k]) => <td key={k} className={`num ${k === "pts" ? "strong" : ""}`}>{statText(p[shown], k)}</td>)}</tr>
          </React.Fragment>
        ))}</tbody>
      </table></div>
      {!rows.length && <p className="sb-quiet">No picks match.</p>}
    </>
  );
}
