import { createContext, useContext } from "react";

export const TeamLinkContext = createContext(null);

export const NBA_LOGO = "https://a.espncdn.com/combiner/i?img=/i/teamlogos/leagues/500/nba.png&h=88&w=88";
export const teamLogo = (abbr) => `https://sleepercdn.com/images/team_logos/nba/${abbr.toLowerCase()}.png`;

/** A team's short code as a small tag, for beside a player's name ("FA" without a team). `link`: it opens the team card; leave it off inside a button or a search result. */
export const AbbrTag = ({ abbr, link }) => <span className="abbr-tag">{abbr ? (link ? <TeamLink abbr={abbr} /> : abbr) : "FA"}</span>;

/** A team's logo and short code; `boxed` shows the code as a tag. */
export function TeamTag({ abbr, boxed }) {
  if (!abbr) return null;
  return (
    <span className="team-tag">
      <TeamLink abbr={abbr}><img className="pic sm" src={teamLogo(abbr)} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /></TeamLink>
      {boxed ? <AbbrTag abbr={abbr} link /> : <TeamLink abbr={abbr} />}
    </span>
  );
}

export default function TeamLink({ abbr, children }) {
  const open = useContext(TeamLinkContext);
  const text = children ?? abbr;
  if (!open || !abbr) return <>{text}</>;
  return (
    <span className="team-link" role="link" tabIndex={0} title={`Open ${abbr}'s team card`} data-testid={`team-link-${abbr}`}
      onClick={(e) => { e.stopPropagation(); open(abbr); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); open(abbr); } }}>
      {text}
    </span>
  );
}
