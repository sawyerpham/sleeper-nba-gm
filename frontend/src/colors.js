// Every color in the app. Change one here and it changes everywhere it is used.
//
//   name: "#hex"                      a color
//   use("name")                       the same as another color in this file, and follows it when it changes
//   fade("name", 20)                  another color at 20% strength, so what is behind it shows through
//
// In the CSS a color is var(--name). `node src/colors.check.mjs` fails if a color is written anywhere but here.
// Not here: the pictures (favicon, apple-touch-icon, preview.png) and the team and college logos.

import palettes from "./palettes.json" with { type: "json" };

const use = (name) => `var(--${name})`;
const fade = (color, percent) => `color-mix(in srgb, ${color.startsWith("#") ? color : use(color)} ${percent}%, transparent)`;
const mix = (color, percent, other) => `color-mix(in srgb, ${use(color)} ${percent}%, ${use(other)})`;
const PARTS = ["primary", "secondary", "tertiary", "text"];
const palette = (hexes) => Object.fromEntries(PARTS.map((part, i) => [part, hexes[i]]));

const dark = {
  "primary-lighter": mix("text", 9, "primary"),
  "primary-light": mix("text", 5, "primary"),
  "secondary-light": fade("secondary", 22),
  "secondary-lighter": mix("secondary", 12, "primary"),
  "secondary-dark": mix("secondary", 24, "primary"),
  "tertiary-light": fade("tertiary", 20),
  action: use("tertiary"),
  "section-line": use("secondary"),
  "on-action": use("primary"),

  // ---------- Base colors: most of the colors further down are made from these ----------
  white: "#ffffff", // The app's white: text and icons on colored squares
  black: "#000000", // The app's black: what an image is masked with
  shade: "#06060e", // Almost black: every shadow, and the dimming behind an open window
  red: "#ec8379", // The app's red: the live dot, and the red tints and text below
  green: "#80c698", // The app's green: the green tints and text below
  yellow: "#e2b65c", // The app's yellow: the "maybe" tints below
  purple: use("muted"), // The lock-in card in the draft room

  // ---------- Page, boxes and lines ----------
  page: use("primary"), // Behind everything; also the phone browser's own bar
  "panel-solid": use("primary-light"), // Grey 1: menus and windows, where nothing may show through
  panel: use("page"), // The big boxes and the sidebar
  "panel-2": use("primary-lighter"), // Grey 2: a tile inside a box, fields and plain buttons
  sidebar: use("secondary-lighter"),
  header: use("page"), // The sticky bar on top of a page
  border: fade("text", 13), // Lines around buttons and menus, and between table rows
  "border-inner": use("border"), // The fainter edge around boxes and tiles
  "input-bg": use("panel-2"), // Inside of search bars, text fields, dropdowns and plain buttons
  "input-border": use("border"), // Edge of text fields and dropdowns
  hover: fade("text", 5), // A row or menu item under the mouse
  selected: fade("text", 9), // The selected table row
  progress: fade("text", 16), // The empty part of a progress bar

  // ---------- Scoreboard ----------
  board: use("secondary-dark"),
  "board-you": use("tertiary"),
  "board-text": use("text"),
  "board-muted": mix("text", 78, "board"),
  "board-off": mix("text", 20, "board"),

  // ---------- Text ----------
  muted: mix("text", 76, "primary"), // Grey text: labels, times, records, anything less important

  faint: mix("text", 58, "primary"),

  // ---------- Meaning: good, maybe, bad ----------
  ok: use("green"), // Solid green: a good number, a win, a locked game, the "copied" check
  danger: use("red"), // Solid red: a bad number, OUT, an error message, a field that failed
  q: use("yellow"), // Solid yellow: questionable or game-time decision, a close call
  live: use("red"), // The dot beside a game being played, and the draft room's recording dot
  "game-live": use("text"),
  "game-final": use("muted"),
  "game-upcoming": use("muted"),
  good: fade("green", 12), // Background of a green tag
  "good-t": use("green"), // Text of a green tag
  even: fade("yellow", 13), // Background of a yellow tag
  "even-t": use("yellow"), // Text of a yellow tag
  bad: fade("red", 12), // Background of a red tag (OUT), and of injury news
  "bad-t": use("red"), // Text of a red tag
  "ink-soft": fade("text", 9),
  today: use("secondary-light"),
  "info-t": use("text"), // Text of a plain tag, prices

  // ---------- Yours: the color picked in Settings ----------
  you: use("tertiary"),
  "you-t": mix("tertiary", 80, "text"),
  "you-soft": use("tertiary-light"),
  "you-row": fade("you", 22),

  // ---------- Tags and badges ----------
  badge: "transparent", // Background of a plain tag: team codes (SAS), roles (#2 option)
  "badge-text": use("muted"), // Text of a plain tag
  sleeper: use("badge"), // Draft room: background of a "from Sleeper" badge
  "sleeper-t": use("muted"), // Draft room: text of that badge
  "tier-text": "0% 68%", // Draft room tiers (T1, T2...): text, as saturation and lightness
  "tier-bg": "0% 50% / 0.12", // Draft room tiers: background, the same way, then its strength

  // ---------- NBA conferences and divisions ----------
  "conf-east": "transparent", // East tag: background
  "conf-east-t": use("muted"), // East tag: text
  "conf-west": "transparent", // West tag: background
  "conf-west-t": use("muted"), // West tag: text
  // Each division's color: its tag (background and text are made from it) and its teams' rings on the Home map.
  atlantic: "#a796d8", // BOS, BKN, NYK, PHI, TOR
  central: "#d99a66", // CHI, CLE, DET, IND, MIL
  southeast: "#d688ae", // ATL, CHA, MIA, ORL, WAS
  northwest: "#83bb95", // DEN, MIN, OKC, POR, UTA
  pacific: "#7bbac6", // GSW, LAC, LAL, PHX, SAC
  southwest: "#cdb364", // DAL, HOU, MEM, NOP, SAS

  // ---------- Player positions ----------
  "pos-PG": "#ff2c6d",
  "pos-SG": "#ff7a00",
  "pos-SF": "#00ffc6",
  "pos-PF": "#00d7ff",
  "pos-C": "#c96cff",

  // ---------- Team card ranks, 1st to 30th ----------
  "rank-0": use("ok"), // The best few
  "rank-1": use("ok"), // Very good
  "rank-2": use("text"), // Good
  "rank-3": use("muted"), // Middle
  "rank-4": use("q"), // Below the middle
  "rank-5": use("danger"), // Bad
  "rank-6": use("danger"), // The worst few

  // ---------- Player card: the game log's FP boxes ----------
  "box-up": "#a3d1b1", // A game above his average
  "box-even": "#e6d49b", // A game about at his average
  "box-down": "#e9aca4", // A game below his average
  "box-text": "#111111", // The number in those boxes

  // ---------- Admin page: account types, in the Accounts ring and the Users table ----------
  "role-user": use("muted"), // User
  "role-premium": "#7bbac6", // Premium
  "role-admin": use("text"), // Admin
  "role-owner": use("you"), // Owner

  // ---------- Draft room ----------
  "user-card": fade("you", 8), // Your own team's card: background
  "user-b": fade("you", 40), // Your own team's card: edge
  "bid-bg": use("board"),
  "bid-text": use("board-text"),
  "bid-muted": use("board-muted"),
  "bid-low": "#ffa79d",
  "price-steal": "#2b4aa8", // A sold price, white on this: a steal
  "price-fair": "#2c7a48", // A fair price
  "price-over": "#b3352b", // Overpaid
  "price-way": "#6e1a13", // Way overpaid

  // ---------- Home map ----------
  "map-bg": use("page"), // Behind the map
  "map-line": use("secondary"),
  "map-disc": use("text"), // Inside of a team's circle
};

const light = {
  "primary-lighter": mix("primary", 20, "white"),
  "primary-light": mix("primary", 45, "white"),
  "secondary-light": fade("secondary", 19),
  "secondary-lighter": mix("secondary", 14, "primary"),
  "secondary-dark": mix("secondary", 48, "black"),
  "tertiary-light": fade("tertiary", 12),
  "on-action": use("primary-lighter"),
  red: "#b3352b",
  green: "#2c7a48",
  yellow: "#9a6400",
  "panel-2": mix("text", 5, "primary"),
  "board-text": use("primary"),
  "board-muted": mix("primary", 74, "board"),
  "board-off": mix("primary", 20, "board"),
  "board-you": mix("tertiary", 45, "white"),
  "even-t": "#825400",
  "you-t": use("tertiary"),
  "you-row": fade("you", 12),
  "tier-text": "0% 34%",
  atlantic: "#6f5aa8",
  central: "#b0672a",
  southeast: "#a84a78",
  northwest: "#3f7f55",
  pacific: "#2f7d8c",
  southwest: "#8f7420",
  "pos-PG": "#d6134f",
  "pos-SG": "#c25e00",
  "pos-SF": "#00a383",
  "pos-PF": "#0089ad",
  "pos-C": "#8f35d6",
  "role-premium": "#2f7d8c",
  "user-card": fade("you", 7),
  "user-b": fade("you", 45),
  "map-disc": use("primary-lighter"),
};

const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const luminance = (hex) => channels(hex).map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const blend = (a, b, percent) => `#${channels(a).map((v, i) => Math.round((v * percent + channels(b)[i] * (100 - percent)) / 100).toString(16).padStart(2, "0")).join("")}`;

export function hexOf(colors, name) {
  const value = colors[name], alias = value.match(/^var\(--([\w-]+)\)$/), mixed = value.match(/^color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\)$/);
  if (alias) return hexOf(colors, alias[1]);
  return mixed ? blend(hexOf(colors, mixed[1]), hexOf(colors, mixed[3]), +mixed[2]) : value;
}
export function highlighted(colors, surface) {
  const [, color, percent] = colors[colors.today.match(/--([\w-]+)/)[1]].match(/var\(--([\w-]+)\) (\d+)%/);
  return blend(hexOf(colors, color), hexOf(colors, surface), +percent);
}

export const READABLE = 4.5;
export const MARK = 3;
const SURFACES = ["page", "panel-solid", "panel-2", "sidebar"];
const POSITIONS = ["pos-PG", "pos-SG", "pos-SF", "pos-PF", "pos-C"];
const ON_TODAY = ["muted", "ok", "danger"];
const TEXT_ON = { "you-t": SURFACES, muted: SURFACES, ok: SURFACES, danger: SURFACES, q: SURFACES, "board-muted": ["board"], "board-you": ["board"], "bid-low": ["board"], faint: ["page"], ...Object.fromEntries(POSITIONS.map((name) => [name, ["page"]])) };
const TEXT_STEPS = Array.from({ length: 26 }, (_, i) => i * 4);

function readable(colors) {
  const out = { ...colors };
  for (const [name, surfaces] of Object.entries(TEXT_ON)) {
    const behind = [...surfaces.map((surface) => hexOf(colors, surface)), ...(ON_TODAY.includes(name) ? ["page", "panel-solid"].map((surface) => highlighted(colors, surface)) : [])];
    const toward = hexOf(colors, surfaces[0] === "board" ? "board-text" : "text"), from = hexOf(colors, name);
    const least = ["ok", "danger", "q"].includes(name) ? MARK : READABLE, reads = (hex) => behind.every((surface) => contrast(hex, surface) >= least);
    if (!reads(from)) out[name] = TEXT_STEPS.map((percent) => blend(toward, from, percent)).find(reads) ?? toward;
  }
  const onAction = (name) => contrast(hexOf(colors, name), hexOf(colors, "action"));
  if (onAction("on-action") < READABLE) out["on-action"] = use(["white", "shade"].sort((a, b) => onAction(b) - onAction(a))[0]);
  return out;
}

const HALF_BRIGHT = 0.18;
const toneOf = ([page]) => (luminance(page) > HALF_BRIGHT ? "light" : "dark");
const looks = { dark, light: { ...dark, ...light } };

export const choices = Object.fromEntries(Object.entries(palettes)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([name, hexes]) => [name.toLowerCase(), { name, tone: toneOf(hexes), colors: readable({ ...looks[toneOf(hexes)], ...palette(hexes) }) }]));
export const tones = { dark: "Dark", light: "Light" };
export const DEFAULT_COLOR = "cobalt";
export default choices[DEFAULT_COLOR].colors;

export const themes = {
  courtside: { name: "Courtside" },
  scorebook: { name: "Scorebook" },
};
