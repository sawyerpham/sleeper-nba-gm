const SEGMENTS = 24;
const STEP = 360 / SEGMENTS;
const GAP = 2.6;
const STEPS = 10;
const RIM = { x: 172, y: 76, rx: 160, ry: 68, back: 9, front: 18 };

const point = (cos, sin, out) => `${(RIM.x + cos * (RIM.rx + out)).toFixed(1)} ${(RIM.y + sin * (RIM.ry + out)).toFixed(1)}`;

function segment(index, share = 1) {
  const from = -90 + STEP * index + GAP / 2, sweep = (STEP - GAP) * share, outer = [], inner = [];
  for (let step = 0; step <= STEPS; step++) {
    const along = step / STEPS, angle = ((from + sweep * along) * Math.PI) / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const thick = RIM.back + ((RIM.front - RIM.back) * (1 + sin)) / 2;
    const pen = (1 + 0.07 * Math.sin(along * 4 + index * 2.4)) * Math.min(1, 0.72 + 4 * Math.min(along, 1 - along));
    outer.push(point(cos, sin, (thick * pen) / 2));
    inner.unshift(point(cos, sin, (-thick * pen) / 2));
  }
  return `M${[...outer, ...inner].join("L")}Z`;
}

const EMPTY = Array.from({ length: SEGMENTS }, (_, index) => segment(index));

export default function Hoop({ value, mine = true, children }) {
  const lit = value * SEGMENTS;
  return (
    <div className={`sb-hoop ${mine ? "mine" : ""}`}>
      <i className="sb-net" aria-hidden="true" />
      <svg viewBox="0 0 344 336" aria-hidden="true">
        {EMPTY.map((shape, index) => {
          const share = Math.min(1, Math.max(0, lit - index));
          return <g key={index}>{share < 1 && <path d={shape} className="off" />}{share > 0.05 && <path d={share < 1 ? segment(index, share) : shape} className="lit" />}</g>;
        })}
      </svg>
      <div className="sb-hoop-face">{children}</div>
    </div>
  );
}
