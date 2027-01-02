import React from "react";
import Icon from "../core/Icon.jsx";
import OriginLogo from "../core/OriginLogo.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosList, PosTag } from "../core/Pos.jsx";
import Skeleton from "../core/Skeleton.jsx";
import StatTable, { useSort } from "../core/StatTable.jsx";
import { AbbrTag, teamLogo } from "../core/TeamLink.jsx";
import { DraftedBy, LINES, POS, STATS, conferenceName, isNbaTeam, photoOf, statText, statTip, teamName, unplacedNote, useDraftClass } from "./draftClass.jsx";
import { TeamHeadshot, TeamName } from "./SeasonPage.jsx";
import TagBar, { Picker, useTags } from "./TagBar.jsx";

const KINDS = ["name", "pos", "from", "conf", "team", "owner"];

function From({ p }) {
  if (!p.school) return <span className="muted">-</span>;
  return (
    <div className="nd-origin"><OriginLogo path={p.logo} name={p.school_name} />
      <div><span data-tip={p.school}>{p.school_name}</span>
        {p.conference && p.conference !== "other" && <div className="small muted">{p.conference}</div>}</div></div>
  );
}

export default function NbaDrafts({ leagueId, openPid, players, teamOf, owners, startYear }) {
  const draft = useDraftClass({ leagueId, players, teamOf, fitsOwner: owners.fits, startYear });
  const filter = useTags(KINDS), columns = useSort();
  if (draft.opening) return <Skeleton kind="draftClass" label="Loading the draft" />;
  if (draft.empty) return <div className="muted nd-none">No drafts stored yet.</div>;

  const { year, shown, stillPlaying } = draft, { th } = columns;
  const sort = columns.sort?.k === "owner" && !stillPlaying ? null : columns.sort;
  const changeYear = (y) => { draft.setYear(y); filter.setTags([]); filter.setQ(""); };
  const kept = draft.picks.filter((p) => filter.fits(p, draft.test)), rows = sort ? columns.order(kept, draft.sortValue) : kept;
  const note = [draft.note, filter.of("pos").length > 0 && draft.unplaced > 0 && unplacedNote(draft.unplaced)].filter(Boolean).join(" ");
  const originOf = Object.fromEntries(draft.origins.map((o) => [o.school, o]));
  const divisionOne = draft.conferences.filter((c) => c !== "other");
  const tagLabel = ({ kind, value }) => {
    if (kind === "pos") return <PosTag text={value} />;
    if (kind === "owner") return owners.label({ kind, value });
    if (kind === "conf") return conferenceName(value, year);
    if (kind === "team") return <>{isNbaTeam(value) && <img className="pic sm pl-logo" src={teamLogo(value)} alt="" />}{teamName(value)}</>;
    return <><OriginLogo path={originOf[value]?.logo} name={originOf[value]?.name || value} size="sm pl-logo" />{originOf[value]?.name || value}</>;
  };
  const pickers = [["pos", "Position", POS], ["from", "From", draft.origins.map((o) => o.school)],
    draft.conferences.length > 0 && ["conf", "Conference", [...draft.conferences.filter((c) => c === "other"), { head: "Division I", group: divisionOne }, ...divisionOne]],
    ["team", "Drafted by", draft.teams], stillPlaying && owners.pick].filter(Boolean);
  const step = (to, icon, label) => <button type="button" disabled={to == null} aria-label={label} onClick={() => changeYear(to)}><Icon name={icon} /></button>;
  const lineTitle = LINES.find(([k]) => k === (draft.loading ? draft.line : shown))[1];

  return (
    <div data-testid="nba-drafts">
      <TagBar filter={filter} searches="Search players or colleges, Enter to tag" label={tagLabel} pickers={pickers} waiting={draft.loading}>
        <div className="nd-year">
          {step(draft.before, "chevron-left", "Previous draft")}
          <Picker single title={year ? `${year} draft` : "Draft"} values={draft.years.map(String)} label={(y) => `${y} draft`} has={(y) => y === String(year)} toggle={changeYear} testid="draft-year" />
          {step(draft.after, "chevron-right", "Next draft")}
        </div>
        {draft.lineOffered && <Picker single title={lineTitle} values={LINES.map(([k]) => k)} label={(v) => LINES.find(([k]) => k === v)[1]} has={(v) => v === draft.line} toggle={draft.setLine} testid="draft-line" />}
      </TagBar>
      {draft.loading ? <Skeleton kind="nbaDraft" owned={draft.likelyPlaying} label="Loading the draft" /> : draft.error ? <div className="warn-text">{draft.error}</div> : (
        <div className="players-scroll">
          {note && <div className="small muted nd-note">{note}</div>}
          <StatTable className="wv-table players-list nd-table">
            <thead><tr>{th("name", "Player")}{th("from", "From", "College, club or high school")}{th("team", "Drafted by")}{stillPlaying && th("owner", "Team", "The fantasy team that has him")}
              {STATS.map(([k, l]) => th(k, l, statTip(shown, k)))}</tr></thead>
            <tbody>{rows.map((p, i) => (
              <React.Fragment key={p.pick}>
                {!sort && p.round !== rows[i - 1]?.round && <tr className="nd-round"><td colSpan={3 + stillPlaying + STATS.length}>Round {p.round}</td></tr>}
                <tr className={`${p.card ? "clickable" : ""} ${p.owner?.is_user ? "selected yours" : ""}`} onClick={p.card ? () => openPid(p.player_id) : undefined}>
                  <td><div className="wv-player" data-rank={p.pick}><TeamHeadshot src={photoOf(p)} name={p.name} team={p.team_now} />
                    <div><strong>{p.name}</strong><InjuryTag tag={p.injury_tag} /><div className="small muted">{p.team_now && <AbbrTag abbr={p.team_now} link />} <PosList list={p.pos} /></div></div></div></td>
                  <td className="nd-from"><From p={p} /></td>
                  <td className="nd-team"><DraftedBy p={p} /></td>
                  {stillPlaying && <td className={`players-owner ${p.owner ? "" : "nd-unowned"}`}>{p.owner ? <TeamName t={p.owner} mine={p.owner.is_user} record={false} /> : <span className="muted">{p.team_now ? "Free agent" : "-"}</span>}</td>}
                  {STATS.map(([k]) => <td key={k} className="num">{k === "pts" ? <strong>{statText(p[shown], k)}</strong> : statText(p[shown], k)}</td>)}
                </tr>
              </React.Fragment>
            ))}</tbody>
          </StatTable>
          {!rows.length && <div className="muted nd-none">No picks match.</div>}
        </div>
      )}
    </div>
  );
}
