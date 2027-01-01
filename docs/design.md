# Themes and design

How the app's look is put together and where to change it. Back to the [README](../README.md).

## Picking and changing colors

Settings > Appearance picks a theme and one of its three colors, both saved on the account. They are `themes` at the end of
`frontend/src/colors.js`: Scorebook uses the colors listed above it, Courtside lists the ones it changes, and each of a theme's
`choices` lists what that color changes, as light then dark. Editing a value there changes it everywhere. A new choice also needs
its id in `UI_CHOICES` in `backend/app/auth.py`. The page carries both as `data-theme` and `data-color`. An account saved with a
theme that no longer exists gets Scorebook.

In both themes `primary` is ink, for main buttons and what is selected, and `you`, the color picked in Settings, means what is
yours: your name, your card in the draft room, and the win chance ring while your own matchup is open.

## Logo

The logo is a hoop sketched in pen: an ink net under a rim in the `you` color. It is the same drawing everywhere:

- In the app (both themes, sign-in and the legal pages): `frontend/src/core/Logo.jsx`. Its rim follows the color picked in Settings.
- Browser tab: `frontend/public/favicon.svg`, with slightly thicker lines. It follows the system's light or dark mode.
- iPhone home screen and link preview: `apple-touch-icon.png` and `preview.png` in `frontend/public/`.

The last three are pictures and always use Scorebook's ink blue.

## Scorebook

Scorebook (`frontend/src/scorebook/`) looks like the page a scorer keeps courtside, in light and dark. Rules replace boxes: a
section starts under a dark line and its rows, matchups included, are split by faint ones. Buttons are ink, player positions and
plain tags are grey text, and red, green and yellow are left for bad, good and doubtful. The small possession arrow points at the
open page and at your row. Numbers are in Geist Mono, no text is heavier than 600, and the win chance ring has 24 ticks, like a
shot clock.

## Courtside

Courtside (`frontend/src/courtside/`) has its own layout for every page: a bar on top instead of a sidebar (at the bottom on a
phone), a dark scoreboard with the shot clock on Today, the lineup as a grid with a column per day and locked scores circled, and
player, team and game cards that open from the right. It shares the data hooks and some inner parts (the game log, the depth
chart, the bidding panels) with Scorebook; `.sb-old` in `courtside.css` restyles those. Your own players and team are marked by
their colored name, never by a bar on the row's edge.

## Shared by both

Every game in the lineup shows its estimated FP without hovering, on its own line under the score. While the game is live it is
the live finish estimate, green with ▲ when at or above the pregame projection and red with ▼ when below.

Every game's state on screen (Q4 6:15, Halftime, Final, a tip time) comes from `frontend/src/core/GameStatus.jsx`: change its
words there, and its colors in `frontend/src/colors.js` (`live` for the dot, `game-live`, `game-final`, `game-upcoming`).

Hovering turns things grey and underlines text links. In the sidebar the icons have no color of their own, the open page is
bold, and the hover highlight is a pill as wide as the icon and its label.

Box titles have two styles, both from `frontend/src/core/Title.jsx`: `Title` names a box that holds a list or table, `Label`
names a single number (`SubLabel` is the same look for a part inside a box). Their look is `.box-title` and `.box-label` in
`styles.css`.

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
