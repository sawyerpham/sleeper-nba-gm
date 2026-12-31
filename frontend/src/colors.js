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
  white: "#ffffff", // The app's white: text and icons on blue buttons and colored squares, light mode's boxes, the Home map's lines
  black: "#000000", // The app's black: dark mode's page, the Home map's logo circles, and what darkens a button under the mouse
  shade: "#06060e", // Almost black: every shadow, and the dimming behind an open window
  primary: ["#007aff", "#0a84ff"], // The app's blue: main buttons, links, the selected tab, your own team, the glow in the page corners
  red: ["#ff3b30", "#ff453a"], // The app's red: the live dot, and the red tints and text below
  green: ["#34c759", "#30d158"], // The app's green: the green tints and text below
  yellow: ["#ff9500", "#ffd60a"], // The app's yellow (orange in light mode, where yellow can't be read): the "maybe" tints below
  purple: ["#af52de", "#bf5af2"], // The lock-in card in the draft room

  // ---------- Page, boxes and lines ----------
  page: ["#f2f2f7", use("black")], // Behind everything; also the phone browser's own bar
  "panel-solid": [use("white"), "#0c0c12"], // Grey 1: menus, windows and table headers, where nothing may show through
  panel: [fade("panel-solid", 72), fade("panel-solid", 75)], // Grey 1, slightly see-through: the big boxes and the sidebar
  "panel-2": ["#f2f2f4", "#15151c"], // Grey 2: a tile inside a box (matchup cards, stat tiles)
  header: [fade("#f6f6fa", 72), fade("panel-solid", 75)], // The sticky bar on top of a page
  border: [fade("#3c3c43", 14), fade("white", 12)], // Lines around buttons and menus, and between table rows
  "border-inner": [fade("#3c3c43", 8), fade("white", 7)], // The fainter edge around boxes and tiles
  "input-bg": [fade("#787880", 10), fade("#ababba", 12)], // Inside of search bars, text fields, dropdowns and plain buttons
  "input-border": [fade("#3c3c43", 18), fade("white", 14)], // Edge of text fields and dropdowns
  hover: [fade("#787880", 10), fade("white", 7)], // A row or menu item under the mouse
  selected: [fade("primary", 12), fade("primary", 22)], // The selected table row
  progress: [fade("#787880", 20), fade("white", 16)], // The empty part of a progress bar

  // ---------- Lineup ----------
  lineup: use("panel"),

  // ---------- Text ----------
  text: ["#1d1d1f", "#f5f5f7"], // Normal text
  muted: ["#5f5f66", "#98989f"], // Grey text: labels, times, records, anything less important
  "on-primary": use("white"), // Text and icons on top of blue

  // ---------- Meaning: good, maybe, bad ----------
  ok: ["#248a3d", use("green")], // Solid green: a good number, a win, a locked game, the "copied" check
  danger: ["#d60b00", use("red")], // Solid red: a bad number, OUT, an error message, a field that failed
  q: ["#9e5c00", use("yellow")], // Solid yellow: questionable or game-time decision, a close call
  live: use("red"), // The dot beside a game being played, and the draft room's recording dot
  "game-live": use("text"),
  "game-final": use("muted"),
  "game-upcoming": use("muted"),
  good: [fade("green", 16), fade("green", 18)], // Background of a green tag
  "good-t": ["#1d7a34", "#5ee27f"], // Text of a green tag
  even: fade("yellow", 16), // Background of a yellow tag
  "even-t": ["#a05a00", use("yellow")], // Text of a yellow tag
  bad: [fade("red", 14), fade("red", 18)], // Background of a red tag (OUT), and of injury news
  "bad-t": ["#c2130a", "#ff8680"], // Text of a red tag
  "primary-soft": [fade("primary", 12), fade("primary", 20)], // Background of a blue tag, and of today's row or game
  "info-t": ["#0062cc", "#66b2ff"], // Text of a blue tag, prices

  // ---------- Yours: the second color ----------
  you: use("primary"),
  "you-t": use("info-t"),
  "you-soft": use("primary-soft"),
  "you-row": use("selected"),

  // ---------- Tags and badges ----------
  badge: [fade("#787880", 14), fade("white", 12)], // Background of a plain tag: team codes (SAS), roles (#2 option)
  "badge-text": ["#3a3a3c", "#e5e5ea"], // Text of a plain tag
  sleeper: [fade("#5ac8fa", 20), fade("#64d2ff", 18)], // Draft room: background of a "from Sleeper" badge
  "sleeper-t": ["#00608a", "#7bdcff"], // Draft room: text of that badge
  "tier-text": "65% 40%", // Draft room tiers (T1, T2...): text. Only saturation and lightness: the hue runs from red (T1) to green
  "tier-bg": "75% 50% / 0.14", // Draft room tiers: background, the same way, then its strength

  // ---------- NBA conferences and divisions ----------
  "conf-east": use("primary-soft"), // East tag: background
  "conf-east-t": use("info-t"), // East tag: text
  "conf-west": use("bad"), // West tag: background
  "conf-west-t": use("bad-t"), // West tag: text
  // Each division's color: its tag (background and text are made from it) and its teams' rings on the Home map.
  atlantic: "#930df2", // BOS, BKN, NYK, PHI, TOR
  central: "#f2780d", // CHI, CLE, DET, IND, MIL
  southeast: "#f20d93", // ATL, CHA, MIA, ORL, WAS
  northwest: "#0df233", // DEN, MIN, OKC, POR, UTA
  pacific: "#0ddff2", // GSW, LAC, LAL, PHX, SAC
  southwest: "#f2c40d", // DAL, HOU, MEM, NOP, SAS

  // ---------- Player positions, close to Sleeper's own colors ----------
  "pos-PG": ["#ff2d55", "#ff375f"], // Point guard
  "pos-SG": ["#ff9500", "#ff9f0a"], // Shooting guard
  "pos-SF": ["#30b0c7", "#40c8e0"], // Small forward
  "pos-PF": ["#007aff", "#64a8ff"], // Power forward
  "pos-C": ["#af52de", "#da8fff"], // Center

  // ---------- Team card ranks, 1st to 30th ----------
  "rank-0": "#248a3d", // The best few
  "rank-1": "#34c759", // Very good
  "rank-2": "#a2c51b", // Good
  "rank-3": "#ffcc00", // Middle
  "rank-4": "#ff9f0a", // Below the middle
  "rank-5": "#ff6b5e", // Bad
  "rank-6": "#ff3b30", // The worst few

  // ---------- Player card: the game log's FP boxes ----------
  "box-up": "#49d06a", // A game above his average
  "box-even": "#ffd60a", // A game about at his average
  "box-down": "#ff645c", // A game below his average
  "box-text": "#111111", // The number in those boxes

  // ---------- Admin page: account types, in the Accounts ring and the Users table ----------
  "role-user": use("primary"), // User
  "role-premium": "#12a594", // Premium
  "role-admin": "#e0700a", // Admin
  "role-owner": "#5856d6", // Owner

  // ---------- Draft room ----------
  "user-card": [fade("green", 7), fade("green", 8)], // Your own team's card: background
  "user-b": [fade("green", 45), fade("green", 40)], // Your own team's card: edge
  "bid-bg": use("white"), // The white box with the current bid
  "bid-text": "#1d1d1f", // The bid and its clock
  "bid-muted": "#3a3a3c", // The small words in that box
  "bid-low": "#c2130a", // The clock when time is almost up
  "price-steal": "#0062cc", // A sold price, white on this: a steal
  "price-fair": "#1d7a34", // A fair price
  "price-over": "#c2130a", // Overpaid
  "price-way": "#740c06", // Way overpaid

  // ---------- Home map ----------
  "map-bg": fade("black", 55), // The darkening behind the map
  "map-line": use("white"), // Borders, city dots and the flying line; other countries and states are the same color, fainter
  "map-disc": use("black"), // Inside of a team's circle
};

const light = (at, size, color, strength) => ({ at, size, color, strength });

const second = (you, youText) => ({
  you, "you-t": youText,
  "you-soft": [fade("you", 12), fade("you", 20)],
  "you-row": [fade("you", 12), fade("you", 22)],
  "user-card": [fade("you", 7), fade("you", 8)],
  "user-b": [fade("you", 45), fade("you", 40)],
});

const palette = (name, { page, box, tile, text, muted, accent, onAccent, accentText = accent, you, youText, lights, ...extra }) => ({
  name,
  lights,
  colors: {
    primary: accent, "on-primary": onAccent, "info-t": accentText,
    ...second(you, youText),
    page, "panel-solid": box, "panel-2": tile, text, muted,
    header: [fade("page", 72), fade("panel-solid", 75)],
    border: [fade("text", 14), fade("text", 12)],
    "border-inner": [fade("text", 8), fade("text", 7)],
    "input-bg": fade("text", 10),
    "input-border": [fade("text", 18), fade("text", 14)],
    hover: fade("text", 8),
    progress: fade("text", 16),
    badge: fade("text", 12),
    "badge-text": use("text"),
    "conf-east": [fade("#007aff", 12), fade("#0a84ff", 20)],
    "conf-east-t": ["#0062cc", "#66b2ff"],
    ...extra,
  },
});

export const palettes = {
  default: {
    name: "Apple Blue",
    colors: second(["#8944d6", "#b78cff"], ["#7a35c8", "#c7a6ff"]),
    lights: [light("8% 0%", "60vw 50svh", "primary", [15, 21]), light("100% 100%", "55vw 55svh", "you", [13, 19])],
  },
  violet: palette("Violet Night", {
    page: ["#f6f4fb", "#0d0a14"], box: ["#ffffff", "#16121f"], tile: ["#ebe7f5", "#211b2e"],
    text: ["#1c1729", "#f1eef8"], muted: ["#5f5872", "#a49cb8"],
    accent: ["#6a3fd1", "#a88bfa"], onAccent: ["#ffffff", "#150c2b"], accentText: ["#5c33bd", "#bda6ff"],
    you: ["#087e8f", "#3fcbe0"], youText: ["#066878", "#76dcec"],
    lights: [light("92% 0%", "60vw 60svh", "primary", [17, 24]), light("22% 100%", "55vw 45svh", "you", [12, 14])],
  }),
  navy: palette("Arena Navy", {
    page: ["#f2f5fa", "#0a1222"], box: ["#ffffff", "#111c33"], tile: ["#e3e9f3", "#1a2946"],
    text: ["#0f1b33", "#e8eefb"], muted: ["#50607d", "#9dadc9"],
    accent: ["#1f4fbf", "#7aa7ff"], onAccent: ["#ffffff", "#081530"], accentText: ["#1a45a8", "#94b8ff"],
    you: ["#c2347f", "#ff8ac4"], youText: ["#a8276c", "#ffa6d2"],
    lights: [light("20% -6%", "38vw 85svh", "primary", [15, 20]), light("80% -6%", "38vw 85svh", "you", [11, 14])],
  }),
  lagoon: palette("Deep Lagoon", {
    page: ["#f1f7f8", "#081417"], box: ["#ffffff", "#0f1f24"], tile: ["#e0ecef", "#182d34"],
    text: ["#10242a", "#e6f3f6"], muted: ["#4d656d", "#93adb5"],
    accent: ["#0b6e88", "#4cc3e0"], onAccent: ["#ffffff", "#04222a"], accentText: ["#0a6179", "#74d3ea"],
    you: ["#7446d8", "#ae90ff"], youText: ["#6335c4", "#c2abff"],
    lights: [light("55% -10%", "85vw 50svh", "primary", [16, 20]), light("0% 100%", "50vw 50svh", "you", [12, 15])],
  }),
  boxscore: palette("Box Score", {
    page: ["#f5f5f4", "#0f0f0f"], box: ["#ffffff", "#191919"], tile: ["#e9e9e7", "#252525"],
    text: ["#141414", "#f4f4f2"], muted: ["#5c5c59", "#a3a3a0"],
    accent: ["#141414", "#f4f4f2"], onAccent: ["#ffffff", "#141414"],
    you: ["#1763d6", "#5aa5ff"], youText: ["#1256bd", "#85bcff"],
    lights: [light("50% -12%", "70vw 60svh", ["white", "primary"], [100, 9]), light("100% 100%", "50vw 50svh", "you", [9, 12])],
  }),
  hardwood: palette("Hardwood", {
    page: ["#f7f1e9", "#15100c"], box: ["#fffdfa", "#1f1813"], tile: ["#f1e7db", "#2c221b"],
    text: ["#261b14", "#f6ede3"], muted: ["#6b5a4b", "#b5a292"],
    accent: ["#9a4a00", "#f28a4a"], onAccent: ["#ffffff", "#2a1203"], accentText: ["#8c4300", "#f7a673"],
    you: ["#1f62b8", "#6cb0ff"], youText: ["#1a559f", "#94c5ff"],
    yellow: ["#d9a400", "#ffd60a"], q: ["#705700", use("yellow")], "even-t": ["#705700", use("yellow")],
    lights: [light("50% 108%", "85vw 55svh", "#f08a24", [20, 20]), light("88% -4%", "45vw 45svh", "you", [11, 14])],
  }),
  x: {
    name: "X", dark: true, lights: [],
    colors: {
      primary: "#1d9bf0", "info-t": use("primary"), text: "#e7e9ea", muted: "#71767b",
      page: use("black"), "panel-solid": use("black"), panel: use("black"), "panel-2": use("black"), header: use("black"), "input-bg": use("black"),
      lineup: "#16181c", border: "#2f3336", "border-inner": use("border"), "input-border": use("border"),
      badge: "transparent", "badge-text": use("text"), hover: fade("text", 10),
    },
  },
};
