import React, { useState } from "react";
import { qs } from "../api.js";
import useGet from "../core/useGet.js";
import Headshot from "../core/Headshot.jsx";
import Skeleton from "../core/Skeleton.jsx";
import TeamLink from "../core/TeamLink.jsx";
import { TEAMS, teamName } from "../core/PlayerSearch.jsx";
import { teamLogo } from "./SeasonPage.jsx";

const LOGOS = new Set(TEAMS.map((t) => t.abbr));   // a team that moved or changed its name has no logo or card

/** Research's NBA Drafts tab: one draft class, picked by year, with a divider before each round. Each row has the pick, the
 *  player with his school or club, and the team that picked him, with the team he first played for when that was another
 *  one (a draft-night trade). A player in this season's pool opens his card. */
export default function NbaDrafts({ leagueId, openPid }) {
  const [year, setYear] = useState("");   // "" = the newest class
  const d = useGet(`/leagues/${leagueId}/season/nba-draft` + (year ? qs({ year }) : ""), { fallback: { error: "Couldn't load the draft." } });
  const [years, setYears] = useState([]);
  if (d?.years && d.years.length !== years.length) setYears(d.years);   // kept, so the menu stays while a class loads
  if (d && !d.error && !d.years.length) return <div className="muted nd-none">No drafts stored yet.</div>;
  return (
    <div data-testid="nba-drafts">
      {years.length > 0 && (
        <div className="log-head">
          <select className="log-season" value={year || years[0]} onChange={(e) => setYear(e.target.value)} aria-label="Draft class" data-testid="draft-year">
            {years.map((y) => <option key={y} value={y}>{y} draft</option>)}
          </select>
        </div>
      )}
      {!d ? <Skeleton kind="log" label="Loading the draft" /> : d.error ? <div className="warn-text">{d.error}</div> : (
        <table className="nd-table">
          <thead><tr><th className="num">Pick</th><th>Player</th><th>Team</th></tr></thead>
          <tbody>{d.picks.map((p, i) => (
            <React.Fragment key={p.pick}>
              {p.round !== d.picks[i - 1]?.round && <tr className="log-break"><td colSpan={3}><div className="log-break-line">Round {p.round}</div></td></tr>}
              <tr className={p.card ? "clickable" : ""} onClick={p.card ? () => openPid(p.player_id) : undefined}>
                <td className="num"><strong>{p.pick}</strong></td>
                <td><div className="nd-who"><Headshot src={`https://cdn.nba.com/headshots/nba/latest/260x190/${p.player_id}.png`} name={p.name} size={44} />
                  <div><strong>{p.name}</strong><div className="small muted">{p.school}</div></div></div></td>
                <td><div className="nd-who">{LOGOS.has(p.team) && <TeamLink abbr={p.team}><img src={teamLogo(p.team)} alt="" width={28} height={28} /></TeamLink>}
                  <div>{LOGOS.has(p.team) ? <TeamLink abbr={p.team}>{p.team_name}</TeamLink> : p.team_name}
                    {p.first_team && <div className="small muted">First played for the {teamName(p.first_team)}</div>}</div></div></td>
              </tr>
            </React.Fragment>
          ))}</tbody>
        </table>
      )}
    </div>
  );
}
