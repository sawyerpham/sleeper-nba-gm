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

export default {
  // ---------- Base colors: most of the colors further down are made from these ----------
  white: "#ffffff", // The app's white: text and icons on colored squares
  black: "#000000", // The app's black: what an image is masked with
  shade: "#06060e", // Almost black: every shadow, and the dimming behind an open window
  primary: use("text"), // The ink: main buttons, links, the selected tab
  red: ["#b3352b", "#ec8379"], // The app's red: the live dot, and the red tints and text below
  green: ["#2c7a48", "#80c698"], // The app's green: the green tints and text below
  yellow: ["#9a6400", "#e2b65c"], // The app's yellow: the "maybe" tints below
  purple: use("muted"), // The lock-in card in the draft room

  // ---------- Page, boxes and lines ----------
  page: ["#f8f8f6", "#141413"], // Behind everything; also the phone browser's own bar
  "panel-solid": ["#ffffff", "#1c1c1b"], // Grey 1: menus and windows, where nothing may show through
  panel: use("page"), // The big boxes and the sidebar
  "panel-2": ["#efefec", "#262625"], // Grey 2: a tile inside a box, fields and plain buttons
  header: use("page"), // The sticky bar on top of a page
  border: [fade("text", 13), fade("text", 13)], // Lines around buttons and menus, and between table rows
  "border-inner": use("border"), // The fainter edge around boxes and tiles
  "input-bg": use("panel-2"), // Inside of search bars, text fields, dropdowns and plain buttons
  "input-border": use("border"), // Edge of text fields and dropdowns
  hover: fade("text", 5), // A row or menu item under the mouse
  selected: fade("text", 9), // The selected table row
  progress: fade("text", 16), // The empty part of a progress bar

  // ---------- Scoreboard ----------
  board: "#1a1b1d",
  "board-text": "#f3f3f5",
  "board-muted": "#a2a4aa",
  "board-off": "#393b40",
  "board-you": "#7fb0ff",

  // ---------- Text ----------
  text: ["#191917", "#edede9"], // Normal text
  muted: ["#63635e", "#a3a39d"], // Grey text: labels, times, records, anything less important
  "on-primary": ["#ffffff", "#191917"], // Text and icons on top of a main button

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
  "primary-soft": fade("text", 9), // Background of today's row or game
  "info-t": use("text"), // Text of a plain tag, prices

  // ---------- Yours: the color picked in Settings ----------
  you: ["#2b4aa8", "#8fb0f5"],
  "you-t": ["#2b4aa8", "#a6c0f8"],
  "you-soft": [fade("you", 12), fade("you", 20)],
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
  "bid-bg": ["#191917", "#f1f1ed"], // The box with the current bid
  "bid-text": ["#ffffff", "#191917"], // The bid and its clock
  "bid-muted": ["#c6c6c0", "#55554f"], // The small words in that box
  "bid-low": ["#ffa79d", "#b3352b"], // The clock when time is almost up
  "price-steal": "#2b4aa8", // A sold price, white on this: a steal
  "price-fair": "#2c7a48", // A fair price
  "price-over": "#b3352b", // Overpaid
  "price-way": "#6e1a13", // Way overpaid

  // ---------- Home map ----------
  "map-bg": use("page"), // Behind the map
  "map-line": use("text"), // Borders, city dots and the flying line; other countries and states are the same color, fainter
  "map-disc": ["#ffffff", "#edede9"], // Inside of a team's circle
};

const yours = (light, dark, darkText) => ({ you: [light, dark], "you-t": [light, darkText] });

export const themes = {
  scorebook: {
    name: "Scorebook",
    colors: {},
    choices: {
      blue: { name: "Ink blue", colors: {} },
      plum: { name: "Plum", colors: {
        page: ["#f9f5f8", "#161215"], "panel-solid": ["#ffffff", "#1f1a1e"], "panel-2": ["#f1e9ee", "#2a2328"],
        text: ["#1e171c", "#efe8ed"], muted: ["#675c64", "#aa9ea7"],
        ...yours("#86326f", "#e39fd0", "#ecb8de"),
      } },
      teal: { name: "Teal", colors: {
        page: ["#f3f8f7", "#101514"], "panel-solid": ["#ffffff", "#181f1e"], "panel-2": ["#e5eeec", "#202a28"],
        text: ["#141b1a", "#e6eeec"], muted: ["#586663", "#98a7a4"],
        ...yours("#0c6763", "#74cbc3", "#93d8d1"),
      } },
    },
  },
  courtside: {
    name: "Courtside",
    colors: {
      page: ["#f7f7f8", "#121314"],
      "panel-solid": ["#ffffff", "#1a1b1d"],
      "panel-2": ["#eeeef0", "#242629"],
      board: ["#1a1b1d", "#1e2023"],
      text: ["#17181a", "#ececee"],
      muted: ["#5f6167", "#a0a2a8"],
      "on-primary": ["#ffffff", "#17181a"],
      you: ["#1d56c9", "#7fb0ff"],
      "you-t": ["#1d56c9", "#9cc2ff"],
      "price-steal": "#1d56c9",
    },
    choices: {
      cobalt: { name: "Cobalt", colors: {} },
      orange: { name: "Orange", colors: {
        page: ["#faf7f4", "#151210"], "panel-solid": ["#ffffff", "#1e1916"], "panel-2": ["#f2ece6", "#29231f"],
        text: ["#1c1714", "#f0ebe6"], muted: ["#685e56", "#aba097"],
        ...yours("#a8460a", "#ff9c5b", "#ffb482"),
        board: ["#2a1b12", "#2b1e16"], "board-muted": "#bba99c", "board-off": "#513b2e", "board-you": "#ff9c5b",
      } },
      teal: { name: "Teal", colors: {
        page: ["#f4f8f8", "#101415"], "panel-solid": ["#ffffff", "#181e1f"], "panel-2": ["#e6eeee", "#20292a"],
        text: ["#141a1b", "#e7eeee"], muted: ["#586466", "#99a6a8"],
        ...yours("#0a6670", "#66cdd6", "#8fdce3"),
        board: ["#0e2a2e", "#122b2e"], "board-muted": "#9db4b7", "board-off": "#2b4d52", "board-you": "#66cdd6",
      } },
    },
  },
};
