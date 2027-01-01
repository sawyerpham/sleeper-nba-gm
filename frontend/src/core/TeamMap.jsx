import { teamLogo } from "./TeamLink.jsx";
import { useEffect, useState } from "react";
import { MAP_H, MAP_W, NEIGHBORS, OUTLINE, PINS, STATES } from "./mapData.js";
import { divOf } from "./divisions.js";

const LOGO = 30, IMG = 22, LEFT = -15;   // LEFT: centers the lower 48 with their logos (43 to 927 across)
const NUDGE = {
  NYK: [-6, -36], BKN: [40, 8], PHI: [30, 24], MIL: [-8, -26], CHI: [-16, 14], DET: [-6, -22], CLE: [18, 12],
  GSW: [-28, 14], SAC: [22, -28], LAL: [-26, 24], LAC: [28, 26],
};
const DRAWN_MS = 2000;
const ABBRS = Object.keys(PINS);
const lines = (d) => d.split(/(?=M)/);
const STATE_LINES = lines(STATES);
const COAST = lines(OUTLINE).reduce((longest, line) => (line.length > longest.length ? line : longest));
const ISLANDS = OUTLINE.replace(COAST, "");
const arc = ([x1, y1], [x2, y2]) => `M${x1},${y1} Q${(x1 + x2) / 2},${(y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.3} ${x2},${y2}`;

/** The lower 48 with a pin per NBA team and a random line between two of them, filling the box it is given. The other
 *  countries are gray borders that run past the box to the edges of the window (styles.css). */
export default function TeamMap() {
  const [game, setGame] = useState(null);
  useEffect(() => {
    let n = 0;
    const tick = () => {
      const a = ABBRS[Math.floor(Math.random() * ABBRS.length)];
      let b = a;
      while (b === a) b = ABBRS[Math.floor(Math.random() * ABBRS.length)];
      setGame({ a, b, n: n++ });
    };
    let every;
    const first = setTimeout(() => { tick(); every = setInterval(tick, 2600); }, DRAWN_MS);
    return () => { clearTimeout(first); clearInterval(every); };
  }, []);
  return (
    <svg className="teammap" viewBox={`${LEFT} 0 ${MAP_W} ${MAP_H}`} role="img" aria-label="Map of NBA team locations" data-testid="team-map">
      <path className="tm-neighbor" d={NEIGHBORS} pathLength="1" />
      {STATE_LINES.map((d) => <path key={d} className="tm-state" d={d} pathLength="1" />)}
      <path className="tm-outline tm-islands" d={ISLANDS} />
      <path className="tm-outline tm-coast" d={COAST} pathLength="1" />
      {game && <path key={game.n} className="tm-arc" d={arc(PINS[game.a], PINS[game.b])} pathLength="1" />}
      {ABBRS.map((a, i) => {
        const [x, y] = PINS[a], [dx, dy] = NUDGE[a] || [0, 0];
        return (
          <g key={a} className={`tm-pin div-${divOf(a)} ${game && (game.a === a || game.b === a) ? "hot" : ""}`} style={{ "--d": `${(0.6 + i * 0.034).toFixed(2)}s` }}>
            {(dx || dy) && <line x1={x} y1={y} x2={x + dx} y2={y + dy} className="tm-lead" />}
            <circle cx={x} cy={y} r="2.5" className="tm-dot" />
            <circle cx={x + dx} cy={y + dy} r={LOGO / 2 + 2} className="tm-ring" />
            <circle cx={x + dx} cy={y + dy} r={LOGO / 2 + 2} className="tm-disc" />
            <image href={teamLogo(a)} x={x + dx - IMG / 2} y={y + dy - IMG / 2} width={IMG} height={IMG} />
            <title>{a}</title>
          </g>
        );
      })}
    </svg>
  );
}
