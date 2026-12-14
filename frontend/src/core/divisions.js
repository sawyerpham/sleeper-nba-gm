// Conferences and their divisions (2025-26). A division's color is its .div-Name class in styles.css.
export const DIVISIONS = {
  East: { Atlantic: ["BOS", "BKN", "NYK", "PHI", "TOR"], Central: ["CHI", "CLE", "DET", "IND", "MIL"], Southeast: ["ATL", "CHA", "MIA", "ORL", "WAS"] },
  West: { Northwest: ["DEN", "MIN", "OKC", "POR", "UTA"], Pacific: ["GSW", "LAC", "LAL", "PHX", "SAC"], Southwest: ["DAL", "HOU", "MEM", "NOP", "SAS"] },
};
export const DIV = Object.assign({}, ...Object.values(DIVISIONS));
export const CONF_OF = Object.fromEntries(Object.entries(DIVISIONS).flatMap(([c, ds]) => Object.values(ds).flat().map((a) => [a, c])));
export const inDiv = (abbr, div) => DIV[div].includes(abbr);
export const divOf = (abbr) => Object.keys(DIV).find((d) => inDiv(abbr, d));
