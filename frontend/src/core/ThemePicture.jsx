import { many } from "./skel.jsx";

const Bar = ({ x, y, w, h = 2.4, fill = "var(--sk)" }) => <rect x={x} y={y} width={w} height={h} rx={Math.min(h / 2, 1)} fill={fill} />;
const Dot = ({ x, y, r = 2.6, fill = "var(--sk)" }) => <circle cx={x} cy={y} r={r} fill={fill} />;
const Rule = ({ x, y, w, color = "var(--border)" }) => <rect x={x} y={y} width={w} height="0.6" fill={color} />;
const Ring = ({ x, y, r, thick, color = "var(--sk)" }) => <circle cx={x} cy={y} r={r} fill="none" stroke={color} strokeWidth={thick} pathLength="48" strokeDasharray="1.3 0.7" />;

const Scorebook = () => (
  <>
    <rect width="27" height="100" fill="var(--sidebar)" />
    <Dot x={6} y={7} fill="var(--you)" />
    <Bar x={11} y={5.8} w={11} />
    {many(5, (i) => <><Dot x={6} y={19 + i * 8} r={1.6} /><Bar x={11} y={17.8 + i * 8} w={[9, 11, 8, 12, 8][i]} /></>)}
    <Bar x={33} y={5} w={18} h={4} />
    <Bar x={118} y={4.5} w={37} h={5} />
    {[[33, 32], [71, 32], [109, 46]].map(([x, w]) => <Rule key={x} x={x} y={14} w={w} color="var(--section-line)" />)}
    <Ring x={41} y={26} r={6} thick={2} />
    <Bar x={51} y={24} w={12} h={4} />
    {many(3, (i) => <><Bar x={71} y={19 + i * 5.5} w={14} /><Bar x={95} y={19 + i * 5.5} w={8} /></>)}
    {many(2, (i) => <><Dot x={112} y={21 + i * 9} r={3} /><Bar x={118} y={19.8 + i * 9} w={20} /><Bar x={147} y={19.8 + i * 9} w={8} /></>)}
    <Rule x={33} y={40} w={70} color="var(--section-line)" />
    <Rule x={109} y={40} w={46} color="var(--section-line)" />
    {many(4, (i) => (
      <>
        {[33, 70].map((x) => <g key={x}><Dot x={x + 3} y={48 + i * 13} r={3} /><Bar x={x + 9} y={46.8 + i * 13} w={i % 2 ? 11 : 14} /><Bar x={x + 27} y={46.8 + i * 13} w={6} /><Rule x={x} y={54 + i * 13} w={33} /></g>)}
      </>
    ))}
    {many(3, (i) => <><Bar x={109} y={46.8 + i * 7} w={[26, 22, 29][i]} /><Bar x={147} y={46.8 + i * 7} w={8} /></>)}
  </>
);

const OFF = "var(--board-off)";
const Courtside = () => (
  <>
    <rect width="160" height="9" fill="var(--sidebar)" />
    <Dot x={9} y={4.5} r={2} fill="var(--you)" />
    <Bar x={13} y={3.3} w={13} />
    {many(5, (i) => <Bar x={34 + i * 11} y={3.3} w={8} />)}
    <Bar x={124} y={2.5} w={28} h={4} />
    {many(4, (i) => <><Rule x={7 + i * 37} y={14} w={34} />{many(2, (k) => <><Dot x={9 + i * 37} y={18 + k * 4.5} r={1.6} /><Bar x={13 + i * 37} y={17 + k * 4.5} w={k ? 12 : 15} h={2} /><Bar x={34 + i * 37} y={17 + k * 4.5} w={7} h={2} /></>)}</>)}
    <rect x="7" y="28" width="146" height="32" rx="2" fill="var(--board)" />
    <Dot x={15} y={35} r={3} fill={OFF} />
    <Bar x={20} y={33.8} w={18} fill={OFF} />
    <Bar x={12} y={41} w={26} h={8} fill={OFF} />
    <Bar x={12} y={53} w={20} fill={OFF} />
    <path d="M70 42L74.5 56M90 42L85.5 56M74 44L82 56M86 44L78 56" fill="none" stroke={OFF} strokeWidth="0.7" />
    <ellipse cx="80" cy="40" rx="11" ry="4.7" fill="none" stroke={OFF} strokeWidth="1.8" pathLength="48" strokeDasharray="1.5 0.5" />
    <Bar x={76} y={39} w={8} h={2} fill={OFF} />
    <Dot x={145} y={35} r={3} fill={OFF} />
    <Bar x={122} y={33.8} w={18} fill={OFF} />
    <Bar x={122} y={41} w={26} h={8} fill={OFF} />
    <Bar x={128} y={53} w={20} fill={OFF} />
    <Rule x={7} y={67} w={104} color="var(--section-line)" />
    {many(3, (i) => <><Dot x={10} y={73 + i * 10} r={3} /><Bar x={16} y={71.8 + i * 10} w={[16, 13, 18][i]} /><Rule x={40} y={72.7 + i * 10} w={56} /><Bar x={103} y={71.8 + i * 10} w={8} /><Rule x={7} y={78 + i * 10} w={104} /></>)}
    {many(4, (i) => <><Dot x={121} y={69 + i * 8} r={1.4} /><Bar x={125} y={67.8 + i * 8} w={[14, 20, 17, 22][i]} /></>)}
  </>
);

const PICTURES = { scorebook: Scorebook, courtside: Courtside };

export default function ThemePicture({ theme }) {
  const Picture = PICTURES[theme];
  return <svg className="theme-picture" viewBox="0 0 160 100" aria-hidden="true"><rect width="160" height="100" fill="var(--page)" /><Picture /></svg>;
}
