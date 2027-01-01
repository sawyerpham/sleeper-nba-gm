// Every color in the app. Change one here and it changes everywhere it is used.
//
//   name: "#hex"                      one color, the same in light and dark mode
//   name: ["#light", "#dark"]         light mode first, then dark mode
//   use("name")                       the same as another color in this file, and follows it when it changes
//   fade("name", 20)                  another color at 20% strength, so what is behind it shows through
//
// In the CSS a color is var(--name). `node src/colors.check.mjs` fails if a color is written anywhere but here.
// Not here: the pictures (favicon, apple-touch-icon, preview.png) and the team and college logos.

const use = (name) => `var(--${name})`;
const fade = (color, percent) => `color-mix(in srgb, ${color.startsWith("#") ? color : use(color)} ${percent}%, transparent)`;
const mix = (color, percent, other) => `color-mix(in srgb, ${use(color)} ${percent}%, ${use(other)})`;
const palette = ({ primary, secondary, tertiary, text }) => ({ primary, secondary, tertiary, text, "board-you": tertiary[1] });

export default {
  ...palette({
    primary: ["#f0e5d0", "#1d1812"],
    secondary: ["#b4552d", "#dd8158"],
    tertiary: ["#1f4cb8", "#8fb0ff"],
    text: ["#251d14", "#f1e8d9"],
  }),
  "primary-lighter": [mix("primary", 20, "white"), mix("text", 9, "primary")],
  "primary-light": [mix("primary", 45, "white"), mix("text", 5, "primary")],
  "primary-dark": [mix("text", 5, "primary"), mix("primary", 70, "black")],
  "secondary-light": [fade("secondary", 19), fade("secondary", 22)],
  "secondary-lighter": [mix("secondary", 14, "primary"), mix("secondary", 12, "primary")],
  "secondary-dark": [mix("secondary", 48, "black"), mix("secondary", 24, "primary")],
  "tertiary-light": [fade("tertiary", 12), fade("tertiary", 20)],
  action: use("tertiary"),
  "section-line": use("secondary"),
  "on-action": [use("primary-lighter"), use("primary")],

  // ---------- Base colors: most of the colors further down are made from these ----------
  white: "#ffffff", // The app's white: text and icons on colored squares
  black: "#000000", // The app's black: what an image is masked with
  shade: "#06060e", // Almost black: every shadow, and the dimming behind an open window
  red: ["#b3352b", "#ec8379"], // The app's red: the live dot, and the red tints and text below
  green: ["#2c7a48", "#80c698"], // The app's green: the green tints and text below
  yellow: ["#9a6400", "#e2b65c"], // The app's yellow: the "maybe" tints below
  purple: use("muted"), // The lock-in card in the draft room

  // ---------- Page, boxes and lines ----------
  page: use("primary"), // Behind everything; also the phone browser's own bar
  "panel-solid": use("primary-light"), // Grey 1: menus and windows, where nothing may show through
  panel: use("page"), // The big boxes and the sidebar
  "panel-2": [use("primary-dark"), use("primary-lighter")], // Grey 2: a tile inside a box, fields and plain buttons
  sidebar: use("secondary-lighter"),
  header: use("page"), // The sticky bar on top of a page
  border: [fade("text", 13), fade("text", 13)], // Lines around buttons and menus, and between table rows
  "border-inner": use("border"), // The fainter edge around boxes and tiles
  "input-bg": use("panel-2"), // Inside of search bars, text fields, dropdowns and plain buttons
  "input-border": use("border"), // Edge of text fields and dropdowns
  hover: fade("text", 5), // A row or menu item under the mouse
  selected: fade("text", 9), // The selected table row
  progress: fade("text", 16), // The empty part of a progress bar

  // ---------- Scoreboard ----------
  board: use("secondary-dark"),
  "board-text": [use("primary"), use("text")],
  "board-muted": [mix("primary", 74, "board"), mix("text", 78, "board")],
  "board-off": [mix("primary", 20, "board"), mix("text", 20, "board")],

  // ---------- Text ----------
  muted: mix("text", 76, "primary"), // Grey text: labels, times, records, anything less important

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
  "even-t": ["#825400", use("yellow")], // Text of a yellow tag
  bad: fade("red", 12), // Background of a red tag (OUT), and of injury news
  "bad-t": use("red"), // Text of a red tag
  "ink-soft": fade("text", 9),
  today: use("secondary-light"),
  "info-t": use("text"), // Text of a plain tag, prices

  // ---------- Yours: the color picked in Settings ----------
  you: use("tertiary"),
  "you-t": [use("tertiary"), mix("tertiary", 80, "text")],
  "you-soft": use("tertiary-light"),
  "you-row": [fade("you", 12), fade("you", 22)],

  // ---------- Tags and badges ----------
  badge: "transparent", // Background of a plain tag: team codes (SAS), roles (#2 option)
  "badge-text": use("muted"), // Text of a plain tag
  sleeper: use("badge"), // Draft room: background of a "from Sleeper" badge
  "sleeper-t": use("muted"), // Draft room: text of that badge
  "tier-text": ["0% 34%", "0% 68%"], // Draft room tiers (T1, T2...): text, as saturation and lightness
  "tier-bg": "0% 50% / 0.12", // Draft room tiers: background, the same way, then its strength

  // ---------- NBA conferences and divisions ----------
  "conf-east": "transparent", // East tag: background
  "conf-east-t": use("muted"), // East tag: text
  "conf-west": "transparent", // West tag: background
  "conf-west-t": use("muted"), // West tag: text
  // Each division's color: its tag (background and text are made from it) and its teams' rings on the Home map.
  atlantic: ["#6f5aa8", "#a796d8"], // BOS, BKN, NYK, PHI, TOR
  central: ["#b0672a", "#d99a66"], // CHI, CLE, DET, IND, MIL
  southeast: ["#a84a78", "#d688ae"], // ATL, CHA, MIA, ORL, WAS
  northwest: ["#3f7f55", "#83bb95"], // DEN, MIN, OKC, POR, UTA
  pacific: ["#2f7d8c", "#7bbac6"], // GSW, LAC, LAL, PHX, SAC
  southwest: ["#8f7420", "#cdb364"], // DAL, HOU, MEM, NOP, SAS

  // ---------- Player positions ----------
  "pos-PG": use("muted"), // Point guard
  "pos-SG": use("muted"), // Shooting guard
  "pos-SF": use("muted"), // Small forward
  "pos-PF": use("muted"), // Power forward
  "pos-C": use("muted"), // Center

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
  "role-premium": ["#2f7d8c", "#7bbac6"], // Premium
  "role-admin": use("text"), // Admin
  "role-owner": use("you"), // Owner

  // ---------- Draft room ----------
  "user-card": [fade("you", 7), fade("you", 8)], // Your own team's card: background
  "user-b": [fade("you", 45), fade("you", 40)], // Your own team's card: edge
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
  "map-disc": [use("primary-lighter"), use("text")], // Inside of a team's circle
};

const choices = {
  blue: { name: "Sand", colors: {} },
  plum: { name: "Plum", colors: palette({ primary: ["#f6e5ea", "#1e141b"], secondary: ["#7c2f66", "#cf86ba"], tertiary: ["#006478", "#5fcbe0"], text: ["#27151f", "#f3e6ec"] }) },
  teal: { name: "Mint", colors: palette({ primary: ["#dcefe8", "#0e1a18"], secondary: ["#0f6b66", "#4fb3aa"], tertiary: ["#a81c62", "#ff93c0"], text: ["#10211f", "#e2f0ec"] }) },
  cobalt: { name: "Cobalt", colors: palette({ primary: ["#e2ecf9", "#0f1622"], secondary: ["#1f4cb8", "#7fa6f5"], tertiary: ["#a84300", "#ffa25c"], text: ["#131b2a", "#e5ecf8"] }) },
  orange: { name: "Orange", colors: palette({ primary: ["#fbeedb", "#1d150e"], secondary: ["#b5510f", "#e58e50"], tertiary: ["#1b3c8c", "#93b2ff"], text: ["#281b10", "#f5e9da"] }) },
  lagoon: { name: "Lagoon", colors: palette({ primary: ["#e0ebef", "#10181c"], secondary: ["#0b6670", "#5bbac5"], tertiary: ["#5a2fb5", "#bda2ff"], text: ["#132024", "#e3edf0"] }) },
};

export const themes = {
  scorebook: { name: "Scorebook", first: "blue", choices },
  courtside: { name: "Courtside", first: "cobalt", choices },
};
