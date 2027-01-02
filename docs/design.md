# Themes and design

How the app's look is put together and where to change it. Back to the [README](../README.md).

## Three colors

The whole site is built from three distinct colors, listed in `frontend/src/palettes.json`.
`primary` and `secondary` are a pair that go together and make up nearly all of the page. `tertiary` is used least and contrasts
with both, so it is where the eye goes: what to press and what is yours.

| Element | Color |
| --- | --- |
| Page, tables, tiles, menus, windows, search and fields, plain buttons | `primary` and its shades |
| Scorebook's sidebar, Courtside's top bar (`sidebar`) | `secondary-lighter` |
| Scoreboard, final score, toasts, the draft room's bid box (`board`) | `secondary-dark` |
| Section lines and table header lines (`section-line`) | `secondary` |
| Charts, progress bars, the borders on the Home map | `secondary` |
| Today and what plays next (`today`), selected words | `secondary-light` |
| Main buttons, chosen filters and days, ticked boxes, the line under the open tab (`action`) | `tertiary` |
| Pen marks: the circle on a locked score, the underline on the open page | `tertiary` |
| Your name, your matchup, the win chance ring, the possession arrow (`you`) | `tertiary` |
| Your row in a table | `tertiary-light` |
| The line flying between teams on Home, the logo's rim, what to do now, the lock dot | `tertiary` |
| The line between the lock and wait dots (`faint`) | `primary` mixed with `text` |

A shade is named after its color: `primary-light`, `primary-lighter`, `secondary-light`, `secondary-lighter`,
`secondary-dark`, `tertiary-light`. They are mixed from the three, so they follow when one changes. Add a shade there instead of
writing a new color. Before giving something `tertiary`, ask whether it should be one of the first things seen; if not, it is
`secondary`.

`text` is set beside the three. Grey text and faint lines are mixed from it and `primary`. `muted` is ordinary grey text and `faint` is
the quietest text. Colors that carry a meaning stay outside
the three, so they never change with the theme: red, green and yellow for bad, good and doubtful, the divisions, the player
positions (Sleeper's colors, darker on light palettes), and the draft room's price colors. Avoid a red or green `tertiary`, since it colors names that sit beside good and bad numbers.

## Picking and changing colors

The palettes are a plain list in `frontend/src/palettes.json`. To change a color, edit its hex there. To add a palette, add an entry;
to remove one, delete it. Its card in Settings, its CSS, the settings search and the backend's check all read that list, so
nothing else needs editing. Restart the backend after adding, renaming or removing one.

```json
"Cobalt": ["#0f1622", "#7fa6f5", "#ffa25c", "#e5ecf8"]
```

The four colors are always `primary`, `secondary`, `tertiary`, `text`.

- **Dark or light** is worked out from how bright `primary` is (`toneOf` in `colors.js`). Settings lists the dark palettes, then the
  light ones, each from A to Z whatever the order in the file. A light palette also gets the darker reds, greens, yellows and
  division colors in `light` in `colors.js`. The system's own light or dark setting is never used.
- **Small text that would be hard to read** is moved toward the palette's text color until it can be read (`readable` in
  `colors.js`): your name, grey text, the scoreboard's text and the good and bad numbers. Buttons, dots and charts keep the exact hex.
- **The default** is `DEFAULT_COLOR` in `colors.js` and `UI_DEFAULTS` in `backend/app/accounts.py`, both `cobalt`. Change both together.

Run `node src/colors.check.mjs` from `frontend` after a change: it fails if a palette is missing a color or its text is too faint.

A palette is saved on the account as its name in lower case, so renaming or deleting one puts the people using it back on the
default. `blue`, `plum`, `teal`, `orange` and `lagoon` were used by deleted palettes: a new one with such a name would come back for
accounts that still have it saved.

Settings > Appearance picks a theme and, separately, a palette. A theme is only a layout. The palette stays the same when the theme
changes, and both are saved on the account. The page carries both as `data-theme` and `data-color`, and `data-tone` is `dark` or `light`. The picker shows each palette's
first three colors, wider for the ones used more, and each theme as a small picture of its loading placeholder
(`core/ThemePicture.jsx`), drawn in the current palette. Redraw it if Today's layout changes.

The default theme is Courtside: the first one in `themes` in `colors.js` and `UI_DEFAULTS` in `backend/app/accounts.py`. Change both
together. New accounts, signed-out visitors with no saved theme and accounts saved with a theme that no longer exists get it.

## Logo

The logo is a hoop sketched in pen: an ink net under a rim in the `you` color. It is the same drawing everywhere:

- In the app (both themes, sign-in and the legal pages): `frontend/src/core/Logo.jsx`. Its rim follows the color picked in Settings.
- Browser tab: `frontend/public/favicon.svg`, with slightly thicker lines and an orange rim. Its colors follow the browser's own light or dark tabs, so it can be seen on both.
- iPhone home screen and link preview: `apple-touch-icon.png` and `preview.png` in `frontend/public/`.

These are pictures, so their colors don't follow the palette. The home screen icon and link preview have a blue rim.

## Scorebook

Scorebook (`frontend/src/scorebook/`) looks like the page a scorer keeps courtside. Rules replace boxes: a
section starts under a `section-line` and its rows, matchups included, are split by faint ones. Plain tags are grey
text, and red, green and yellow are left for bad, good and doubtful. The open page has a pen underline, a locked
score has a pen circle, and the small possession arrow points at your row (and at the open page when the sidebar is collapsed). Numbers are in Geist Mono, no text is heavier than 600, and the win chance ring has 24 ticks, like a
shot clock.

![The lineup in the Scorebook theme, in light mode](scorebook.png)

## Courtside

Courtside (`frontend/src/courtside/`) has its own layout for every page: a bar on top instead of a sidebar (at the bottom on a
phone), a dark scoreboard with the hoop on Today, the lineup as a grid with a column per day and locked scores circled, and
player, team and game cards that open from the right. It shares the data hooks and some inner parts (the game log, the depth
chart, the bidding panels) with Scorebook; `.sb-old` in `courtside.css` restyles those. Your own players and team are marked by
their colored name, never by a bar on the row's edge.

The hoop is the win chance: its rim has 24 parts that fill clockwise from the back, with the number in the opening. The rim is drawn by
`courtside/Hoop.jsx`, and the net and the faint key and three-point line around each score are `net.svg` and `key.svg` in `frontend/public/pen/`, used as
masks so they take the scoreboard's text color. The drawings stay small and faint so the scores are seen first; on narrow screens
those court lines are left out. The scores and the win chance use Big Shoulders Display (`--font-score`), whose file holds only digits, `.`, `-`
and `%`. Add any other character to the file before using it there.

## Shared by both

The pen circle and underline are `circle.svg` and `underline.svg` in `frontend/public/pen/`, used as CSS masks so they take the
theme's `primary`.

In Courtside's lineup, text has three strengths: names and scores that count are bright, estimates of games to come are `muted`, and
opponents, times, old estimates and crossed-out scores are `faint`.

Every game in the lineup shows its estimated FP without hovering, on its own line under the score. While the game is live it is
the live finish estimate, green with ▲ when at or above the pregame projection and red with ▼ when below.

Every game's state on screen (Q4 6:15, Halftime, Final, a tip time) comes from `frontend/src/core/GameStatus.jsx`: change its
words there, and its colors in `frontend/src/colors.js` (`live` for the dot, `game-live`, `game-final`, `game-upcoming`).

When the whole box is one target (icon buttons, menu items, game cells, rows), hovering turns it grey. When the text is the link
(names, "Show more"), hovering underlines the text. Page links, tabs and sort headers only get brighter. In the sidebar the icons have no color of their own, the open page is
bold, and the hover highlight is a pill as wide as the icon and its label.

Box titles have two styles, both from `frontend/src/core/Title.jsx`: `Title` names a box that holds a list or table, `Label`
names a single number (`SubLabel` is the same look for a part inside a box). Their look is `.box-title` and `.box-label` in
`styles.css`.

## Waivers

Waivers stays its own page because it has a deadline: the next run and FAAB left come first in both themes. Once the draft
is over, "See all free agents" above Best available opens Research's Players tab filtered to free agents.

## NBA drafts and college logos

Research's NBA drafts tab shows one draft at a time and follows its sibling tabs in each theme:

- Courtside, `courtside/Drafts.jsx`: the same filter column and `sb-table` as Players. Above the table, the class's five best
  players so far sit on the scoreboard panel Today uses, each with the pick he was taken with. They are ranked as on the draft card
  (`bestOf` in `lockin/draftClass.jsx`); a class nobody has played from yet shows its first five picks. From 2003 on they are shown by
  photo; earlier classes are missing too many NBA photos, so they get their college's logo.
- Scorebook, `lockin/NbaDrafts.jsx`: the same filter bar and table as Players, with the year and NBA or college stats in that bar.

What both share is in `lockin/draftClass.jsx`: loading a class, its filters and sorting, and the "Drafted by" cell. A player traded on
draft night shows the team that picked him, with the team he first played for under it. The Fantasy team column and filter are left
out of a class nobody plays from anymore, and the college stats choice out of a class without them. Changing the year clears the
filters and keeps the sort. The tab stays loaded while another Research tab is open, so coming back finds it as it was left. The From list puts the colleges with the most picks first.

The draft pick on a player's profile opens that year's draft class as a card, a quick look that leaves the full table to Research:
the best five so far by photo, then the first 10 picks, plus the player it was opened from if he went later. His entry is
highlighted. "Best so far" adds up points, rebounds, assists, steals and blocks a game, minus turnovers, for players with at least a
quarter of the games of the class's most used player. The card is `DraftClass` in `courtside/Cards.jsx` and
`lockin/DraftPanel.jsx` in Scorebook; `lockin/DraftLook.jsx` holds the photo row and year buttons both use.

Where a player came from is in `backend/app/schools.json`, keyed by the NBA's own name for it:

- `schools`: a college's official name (from Wikipedia, checked by hand), its logo and its ESPN code.
- `teams`: G League teams, with their logo.
- `clubs` and `countries`: the flag to show for a club abroad.

The player profile shows the same college and logo under his draft pick, and his college averages at the bottom of the Career tab.
Players the draft pages don't cover, mostly undrafted ones, get theirs from the `college_careers` table, which `python -m app.history`
fills from ESPN for everyone in the last player pull.

A logo is one of two kinds of path, turned into an address by `logoUrl` in `core/OriginLogo.jsx`, which also picks the version for a dark
or light palette:

- `ncaa/500/150`: ESPN's picture, by ESPN's college id.
- `ncaa.com/tampa`: NCAA.com's picture, for small colleges ESPN has none for. NCAA.com answers with a plain gray pennant for some
  colleges, so look at the picture before adding one.

Without a logo, or if it fails to load, the college's initials are shown in a circle.

## Settings search

The search bar at the top of Settings works the same in both themes (`core/SettingsSearch.jsx`). A menu under it lists the matches
with their path, such as Appearance › Theme, or just Appearance for a whole section. Picking one opens its section, and its league if it is a league setting, then scrolls to the setting and highlights it briefly. Enter picks the first
result and Escape clears the text.

Settings is one window, `core/Settings.jsx`, and looks the same in both themes. Its styles are Courtside's: the selectors in
`courtside/courtside.css` also cover `.settings-veil`, so they apply there in Scorebook too. Scorebook shrinks its text on laptops,
so the window's `zoom` cancels that out.

A new setting needs an entry in `core/settingsIndex.js` and the same id in `data-setting` on its element.
`node src/core/settingsIndex.check.mjs` fails if an entry points at nothing.

## Usual starters

A team's usual starters (most games started when healthy) each lead one depth chart spot, so the 1st column matches
"usual starters out" in the News tab's injury list. Sleeper can list two starters at one spot: one then moves to
another spot he is eligible at, or the nearest one.

## Loading placeholders

While something loads, the page shows its own layout with gray bars where the unknown words and numbers will be. Headings, column
names and tabs that are always the same are shown right away, so nothing moves when the data arrives.

- Pages and cards: `courtside/Skeletons.jsx` and `scorebook/Skeletons.jsx`, one per theme.
- Parts both themes share (game log, career, depth chart, draft rankings, settings): `core/SharedSkeletons.jsx`.
- The bars, photo circles and text lines they are built from: `core/skel.jsx`.

Each one uses the real page's tags and class names, so style changes carry over. If you add, remove or reorder something on a
page, change its placeholder too. `--sk` in `styles.css` sets the gray.

## Motion and touch

Motion is short (under 300ms), eases out, and is off with the system's reduced motion setting. The timings are under "Motion" in
`styles.css`.

- In Courtside, the line under the open page or tab is erased, then drawn under the new one, and the content below fades up
  (`courtside/useRedraw.js`).
- Menus grow from the button that opened them. A menu too wide for the screen shifts left and still grows from its button
  (`keepOnScreen` in `lockin/TagBar.jsx`). On a phone, Research's filter menus rise from the bottom.
- The first tooltip fades in. The next one appears at once if it follows within 0.4 seconds (`core/Terms.jsx`).
- Photos stay hidden until they have loaded, then fade in (`core/Headshot.jsx`).
- Watch switches as soon as it is pressed and switches back if saving fails (`core/watch.js`).
- Picking another matchup on Today shows it at once: every team's lineup is loaded ahead when Today opens and again every 5
  minutes, and the picked one is refreshed right after it shows (`useShownPlan` in `scorebook/App.jsx`).
- Hover colors only apply where there is a mouse, so a tapped button doesn't stay grey on a phone. The build does this:
  `hoverOnlyWithMouse` in `frontend/vite.config.js` wraps each `:hover` rule that only changes looks. Rules that reveal something
  on hover are left alone.
- On touch screens, Courtside's small text buttons take taps from 8px above and below them.
