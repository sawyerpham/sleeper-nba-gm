import { useId } from "react";

const PATHS = {
  x: ["M18 6 6 18", "m6 6 12 12"],
  external: ["M15 3h6v6", "M10 14 21 3", "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"],
  search: ["circle:11,11,8", "m21 21-4.3-4.3"],
  shield: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"],
  "log-out": ["M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4", "m16 17 5-5-5-5", "M21 12H9"],
  settings: ["M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z", "circle:12,12,3"],
  refresh: ["M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8", "M21 3v5h-5", "M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16", "M8 16H3v5"],
  bell: ["M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9", "M10.3 21a1.94 1.94 0 0 0 3.4 0"],
  volume: ["M11 5 6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14"],
  pencil: ["M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"],
  undo: ["M3 7v6h6", "M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"],
  "chevron-right": ["m9 18 6-6-6-6"],
  "arrow-right": ["M5 12h14", "m12 5 7 7-7 7"],
  "chevron-down": ["m6 9 6 6 6-6"],
  check: ["M20 6 9 17l-5-5"],
  help: ["circle:12,12,10", "M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3", "M12 17h.01"],
  minus: ["M5 12h14"],
  minuscircle: ["circle:12,12,10", "M8 12h8"],
  check: ["M20 6 9 17l-5-5"],
  ball: ["circle:12,12,10", "M12 2v20", "M2 12h20", "M5 4.6c3 3.2 3 11.6 0 14.8", "M19 4.6c-3 3.2-3 11.6 0 14.8"],
  sidebar: ["M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z", "M9 3v18"],
  "chevron-left": ["m15 18-6-6 6-6"],
  home: ["m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M9 22V12h6v10"],
  calendar: ["M8 2v4", "M16 2v4", "M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z", "M3 10h18"],
  trophy: ["M6 9H4.5a2.5 2.5 0 0 1 0-5H6", "M18 9h1.5a2.5 2.5 0 0 0 0-5H18", "M4 22h16", "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22",
    "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22", "M18 2H6v7a6 6 0 0 0 12 0V2Z"],
  news: ["M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2", "M18 14h-8", "M15 18h-5", "M10 6h8v4h-8V6Z"],
  "user-plus": ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "circle:9,7,4", "M19 8v6", "M22 11h-6"],
  users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "circle:9,7,4", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  gavel: ["m14.5 12.5-8 8a2.119 2.119 0 1 1-3-3l8-8", "m16 16 6-6", "m8 8 6-6", "m9 7 8 8", "m21 11-8-8"],
  lock: ["M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2z", "M7 11V7a5 5 0 0 1 10 0v4"],
  swap: ["m17 2 4 4-4 4", "M3 11v-1a4 4 0 0 1 4-4h14", "m7 22-4-4 4-4", "M21 13v1a4 4 0 0 1-4 4H3"],
  alert: ["m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3", "M12 9v4", "M12 17h.01"],
};

const FILLED = {
  ball: { solid: ["circle:12,12,10"], cut: PATHS.ball.slice(1) },
  calendar: { solid: [PATHS.calendar[2]], cut: ["M2 10h20"], line: PATHS.calendar.slice(0, 2) },
  trophy: {
    solid: [PATHS.trophy[5], "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22h10c0-1.76-.85-3.25-2.03-3.79-.5-.23-.97-.66-.97-1.21v-2.34z"],
    line: PATHS.trophy.slice(0, 3),
  },
  news: {
    solid: ["M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2z", "M6 9H4a2 2 0 0 0-2 2v9a2 2 0 0 0 4 0z"],
    cut: ["M6 7v13", ...PATHS.news.slice(1, 3), "M10.5 6.5h7v3h-7z"],
  },
  "user-plus": { solid: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2z", "circle:9,7,4"], line: PATHS["user-plus"].slice(2) },
  users: {
    solid: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2z", "circle:9,7,4", "M16.5 3.13a4 4 0 0 1 0 7.75z", "M18.8 15.1a4 4 0 0 1 3.2 3.9v2h-2.4v-2.2a6 6 0 0 0-.8-3.7z"],
  },
  gavel: { solid: ["m14.5 12.5-8 8a2.119 2.119 0 1 1-3-3l8-8z", "m9 7 8 8 4-4-8-8z"], line: PATHS.gavel.slice(1, 3) },
  shield: { solid: PATHS.shield },
  settings: { solid: [PATHS.settings[0]], cut: ["circle:12,12,2.5"] },
};

const shape = (d) => {
  if (!d.startsWith("circle:")) return <path key={d} d={d} />;
  const [cx, cy, r] = d.slice(7).split(",");
  return <circle key={d} cx={cx} cy={cy} r={r} />;
};
const closed = (d) => d.startsWith("circle:") || /z$/i.test(d);

function Filled({ solid, cut = [], line = [] }) {
  const id = useId();
  return (
    <>
      {cut.length > 0 && <mask id={id} maskUnits="userSpaceOnUse" x="0" y="0" width="24" height="24">
        <path d="M0 0h24v24H0z" fill="var(--white)" stroke="none" />
        <g stroke="var(--black)">{cut.filter((d) => !closed(d)).map(shape)}</g>
        <g stroke="var(--black)" fill="var(--black)">{cut.filter(closed).map(shape)}</g>
      </mask>}
      <g fill="currentColor" mask={cut.length ? `url(#${id})` : undefined}>{solid.map(shape)}</g>
      {line.map(shape)}
    </>
  );
}

export default function Icon({ name, size = "1em", label, className = "", filled = false }) {
  return (
    <svg className={`icon ${className}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5"
      strokeLinecap="round" strokeLinejoin="round" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {filled && FILLED[name] ? <Filled {...FILLED[name]} /> : PATHS[name].map(shape)}
    </svg>
  );
}
