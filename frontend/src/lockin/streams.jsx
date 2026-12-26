const NBA = {
  ATL: "Atlanta Hawks", BOS: "Boston Celtics", BKN: "Brooklyn Nets", BRK: "Brooklyn Nets",
  CHA: "Charlotte Hornets", CHO: "Charlotte Hornets", CHI: "Chicago Bulls",
  CLE: "Cleveland Cavaliers", DAL: "Dallas Mavericks", DEN: "Denver Nuggets",
  DET: "Detroit Pistons", GSW: "Golden State Warriors", GS: "Golden State Warriors",
  HOU: "Houston Rockets", IND: "Indiana Pacers",
  LAC: "Los Angeles Clippers", LAL: "Los Angeles Lakers",
  MEM: "Memphis Grizzlies", MIA: "Miami Heat", MIL: "Milwaukee Bucks",
  MIN: "Minnesota Timberwolves", NOP: "New Orleans Pelicans", NO: "New Orleans Pelicans",
  NYK: "New York Knicks", OKC: "Oklahoma City Thunder", ORL: "Orlando Magic",
  PHI: "Philadelphia 76ers", PHX: "Phoenix Suns", PHO: "Phoenix Suns",
  POR: "Portland Trail Blazers", SAC: "Sacramento Kings",
  SAS: "San Antonio Spurs", TOR: "Toronto Raptors", UTA: "Utah Jazz", UTH: "Utah Jazz",
  WAS: "Washington Wizards",
};

function teamSlug(team, sport) {
  const name = String(team ?? "").trim();
  const fullName = sport === "basketball" ? NBA[name.toUpperCase()] ?? name : name;
  return fullName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function watchUrl(away, home, sport = "basketball") {
  const first = teamSlug(away, sport);
  const second = teamSlug(home, sport);
  if (!first || !second) return "https://strmfree.pk/";
  return `https://strmfree.pk/player/${sport}/${first}-vs-${second}`;
}
