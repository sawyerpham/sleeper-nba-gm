import { themes } from "../colors.js";

const lookNames = Object.values(themes).flatMap((theme) => [theme.name, ...Object.values(theme.choices).map((choice) => choice.name)]).join(" ");
const canDelete = (user) => user.kind !== "owner" && !user.demo;

export const SETTINGS = [
  { section: "appearance", id: "theme", label: "Theme", also: `look style design ${lookNames}` },
  { section: "appearance", id: "theme-color", label: "Color", also: `theme colour palette accent dark light ${lookNames}` },
  { section: "appearance", id: "nicknames", label: "Player nicknames", also: "names show" },
  { section: "timezone", id: "timezone-pick", label: "Time zone", also: "timezone clock hours region automatic" },
  { section: "notify", id: "telegram", label: "Telegram", also: "link unlink chat bot alerts" },
  { section: "notify", id: "notify-lock", label: "Lock calls", also: "alerts lock in minutes before tip" },
  { section: "notify", id: "notify-wpa", label: "Lock calls: minimum win chance", also: "alerts wpa points" },
  { section: "notify", id: "notify-swap", label: "Keep / swap calls", also: "alerts bench minutes" },
  { section: "notify", id: "notify-out", label: "Player ruled OUT", also: "alerts injury injured" },
  { section: "notify", id: "notify-dtd", label: "Player GTD / DTD", also: "alerts injury questionable day to day" },
  { section: "notify", id: "notify-cleared", label: "Player cleared to play", also: "alerts injury healthy probable" },
  { section: "notify", id: "notify-moves", label: "Lineup moves", also: "alerts swaps sleeper" },
  { section: "notify", id: "notify-league", label: "League activity", also: "alerts waivers claims trades" },
  { section: "widget", id: "widget-link", label: "Widget link", also: "home screen iphone android private turn off" },
  { section: "account", id: "sign-out", label: "Sign out", also: "log out logout exit demo email" },
  { section: "account", id: "delete-account", label: "Delete account", also: "remove erase data", allowed: canDelete },
  { section: "account", id: "about", label: "Privacy, terms and contact", also: "about policy legal help email" },

  { section: "league", group: "Sleeper", id: "sleeper", label: "Sleeper sync", also: "import update refresh activity" },
  { section: "league", group: "Managers", id: "managers", label: "Managers", also: "names budget teams owners number" },
  { section: "league", group: "Managers", id: "managers-bulk", label: "Set every manager at once", also: "budget spend pace" },
  { section: "league", group: "Managers", id: "managers-table", label: "Spend pace and aggression", also: "manager behavior bidding early even late" },
  { section: "league", group: "Keeper history", id: "keeper-history", label: "Keeper history", also: "prior seasons past cost" },
  { section: "league", group: "General", id: "league-name", label: "League name", also: "rename" },
  { section: "league", group: "General", id: "season", label: "Season", also: "year current" },
  { section: "league", group: "General", id: "last-season", label: "Last season", also: "stats year" },
  { section: "league", group: "General", id: "game-mode", label: "Game mode", also: "lock in standard" },
  { section: "league", group: "General", id: "waiver-runs", label: "Waiver runs", also: "days hour time waivers" },
  { section: "league", group: "General", id: "you-are", label: "You are", also: "my team manager me" },
  { section: "league", group: "General", id: "draft-type", label: "Draft type", also: "auction snake" },
  { section: "league", group: "General", id: "nomination-order", label: "Nomination order", also: "rotation snake draft" },
  { section: "league", group: "General", id: "scoring-format", label: "Scoring format", also: "h2h points head to head" },
  { section: "league", group: "General", id: "budget", label: "Budget per manager", also: "auction dollars money" },
  { section: "league", group: "General", id: "min-bid", label: "Minimum bid", also: "auction dollars" },
  { section: "league", group: "General", id: "bid-increment", label: "Bid increment", also: "auction dollars raise" },
  { section: "league", group: "Ranking", id: "weight-avg", label: "Weight avg (FP/G)", also: "average fantasy points value" },
  { section: "league", group: "Ranking", id: "weight-ceiling", label: "Weight ceiling", also: "best game value" },
  { section: "league", group: "Ranking", id: "ceiling-metric", label: "Ceiling", also: "weekly best game top metric" },
  { section: "league", group: "Ranking", id: "projection-weight", label: "Projection weight", also: "sleeper season last" },
  { section: "league", group: "Ranking", id: "priced-bench", label: "Priced bench spots", also: "auction money" },
  { section: "league", group: "Ranking", id: "min-games", label: "Min games for full confidence", also: "minimum" },
  { section: "league", group: "Ranking", id: "availability-weight", label: "Availability weight", also: "missed weeks games" },
  { section: "league", group: "Ranking", id: "schedule-weight", label: "Schedule weight", also: "games week playoffs" },
  { section: "league", group: "Ranking", id: "scarcity-weight", label: "Position scarcity weight", also: "replacement" },
  { section: "league", group: "Ranking", id: "hide-unrosterable", label: "Hide players I cannot roster", also: "filter" },
  { section: "league", group: "Ranking", id: "injury-value", label: "Value an injured player keeps", also: "injury multipliers healthy out day to day" },
  { section: "league", group: "Ranking", id: "injury-tags", label: "Sleeper's injury tags", also: "dtd out ir map count" },
  { section: "league", group: "Ranking", id: "age-penalty", label: "Age penalty", also: "old years max" },
  { section: "league", group: "Sleeper league", id: "mock-draft", label: "Follow a mock draft", also: "sleeper practice practise id" },
  { section: "league", group: "Sleeper league", id: "other-leagues", label: "Other leagues with these managers", also: "sleeper history dynasty ids" },
  { section: "league", group: "Roster slots", id: "roster-slots", label: "Roster slots", also: "positions bench pg sg sf pf c g f util bn ir" },
  { section: "league", group: "Keepers", id: "keepers", label: "Keepers", also: "enabled max per manager deadline" },
  { section: "league", group: "Keepers", id: "keeper-price", label: "Keeper price rule", also: "escalation increase cost round up" },
  { section: "league", group: "Scoring", id: "scoring", label: "Scoring", also: "points pts rebounds reb assists ast steals stl blocks blk turnovers tov threes fouls free throws fgm fga ftm fta fg3m fg3a oreb dreb pf" },
  { section: "league", group: "Scoring", id: "bonuses", label: "Per-game bonuses", also: "bonus rule triple double threshold" },
  { section: "league", id: "delete-league", label: "Delete this league", also: "remove" },
];

const words = (text) => text.toLowerCase().replace(/['’]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const covers = (have, asked) => asked.every((word) => have.some((w) => w.startsWith(word)));

export function findSettings(query, { sections, user, leagueId }) {
  const asked = words(query);
  if (!asked.length) return [];
  const whole = asked.join(" ");
  const pages = Object.entries(sections).map(([section, label]) => ({ section, id: section, label, also: SETTINGS.find((s) => s.section === section && s.label === label)?.also || "" }));
  const open = SETTINGS.filter((s) => sections[s.section] && (s.section !== "league" || leagueId) && (!s.allowed || s.allowed(user)))
    .filter((s) => s.label !== sections[s.section]);
  return [...pages, ...open].map((s) => {
    const label = words(s.label), trail = s.id === s.section ? [] : [sections[s.section], s.group].filter((x) => x && x !== s.label);
    const rank = label.join(" ").startsWith(whole) ? 0 : covers(label, asked) ? 1 : covers([...label, ...words(s.also)], asked) ? 2
      : covers([...label, ...words(s.also), ...words(trail.join(" "))], asked) ? 3 : null;
    return { ...s, trail, rank };
  }).filter((s) => s.rank !== null).sort((a, b) => a.rank - b.rank);
}
