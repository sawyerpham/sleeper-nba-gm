import { useState } from "react";
import Headshot from "../core/Headshot.jsx";
import Icon from "../core/Icon.jsx";
import InjuryTag from "../core/InjuryTag.jsx";
import { PosList } from "../core/Pos.jsx";
import TeamLink from "../core/TeamLink.jsx";
import { fp } from "../lockin/SeasonPage.jsx";
import useRedraw, { enter } from "./useRedraw.js";

const enterBelow = (row) => {
  const head = row.closest(".sb-filters") ?? row;
  for (let next = head.nextElementSibling; next; next = next.nextElementSibling) enter(next);
};

export function Section({ title, note, tools, className = "", children, ...rest }) {
  return (
    <section className={`sb-sec ${className}`} {...rest}>
      {title && <header className="sb-sec-head"><h2>{title}</h2>{note && <span className="sb-note">{note}</span>}{tools && <span className="sb-sec-tools">{tools}</span>}</header>}
      {children}
    </section>
  );
}

export function PageHead({ title, note, children }) {
  return <header className="sb-head"><div><h1>{title}</h1>{note && <p>{note}</p>}</div>{children && <div className="sb-head-tools">{children}</div>}</header>;
}

export function Tabs({ items, value, onPick, prefix, label }) {
  const row = useRedraw(value, enterBelow);
  return (
    <div className="sb-tabs" role="tablist" ref={row} aria-label={label}>
      {items.map(([id, text, count]) => (
        <button key={id} type="button" role="tab" aria-selected={value === id} onClick={() => onPick(id)} data-testid={`${prefix}${id}`}>
          {text}{count != null && <span className="sb-count">{count}</span>}{value === id && <i data-mark="" aria-hidden="true" />}
        </button>
      ))}
    </div>
  );
}

export function Who({ sid, src, name, team, pos, tag, note, sub, size = "", onClick, children }) {
  const inner = (
    <>
      <Headshot sleeperId={sid} src={src} name={name} size={size} />
      <span className="sb-who-text">
        <span className="sb-who-name"><b data-press={onClick ? "" : undefined}>{name}</b><InjuryTag tag={tag} note={note} />{children}</span>
        <span className="sb-who-sub">{team !== undefined && <span>{team ? <TeamLink abbr={team} /> : "FA"}</span>}{pos?.length > 0 && <span><PosList list={pos} /></span>}{sub}</span>
      </span>
    </>
  );
  return onClick ? <span className="sb-who click" onClick={onClick}>{inner}</span> : <span className="sb-who">{inner}</span>;
}

export function Manager({ t, mine, size = "sm", record = false, sub, onClick }) {
  if (!t) return <span className="sb-mgr">No opponent</span>;
  const body = (
    <>
      <Headshot src={t.avatar} name={t.name} size={size} />
      <span className="sb-mgr-text"><b className={mine ? "is-mine" : ""}>{t.name}</b>
        {record && <span>{[t.user !== t.name && t.user, t.wins != null && recordOf(t)].filter(Boolean).join(", ")}</span>}{sub && <span>{sub}</span>}</span>
    </>
  );
  return onClick ? <button type="button" className="sb-mgr" onClick={onClick}>{body}</button> : <span className="sb-mgr">{body}</span>;
}

export const recordOf = (t) => `${t.wins}-${t.losses}${t.ties ? `-${t.ties}` : ""}`;
export const signed = (x, digits = 1) => `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(digits)}`;
export const money = (x) => `$${x}`;
export const points = (x) => (x == null ? "-" : fp(x));

export function More({ all, shown, open, onToggle, noun }) {
  if (all <= shown) return null;
  return <button type="button" className="sb-more" aria-expanded={open} onClick={onToggle}>{open ? "Show fewer" : `Show ${all - shown} more ${noun}`}<Icon name="chevron-down" className={open ? "flip" : ""} /></button>;
}

export function useOrder(initial) {
  const [sort, setSort] = useState(initial);
  const th = (key, label, { tip, left, first = "desc", testid } = {}) => {
    const on = sort?.key === key;
    return (
      <th key={key} className={left ? "" : "num"} aria-sort={on ? (sort.desc ? "descending" : "ascending") : undefined} data-tip={tip}>
        <button type="button" className={`sb-sort ${on ? "on" : ""}`} data-testid={testid}
          onClick={() => setSort(!on ? { key, desc: first === "desc" } : sort.desc === (first === "desc") ? { key, desc: !sort.desc } : initial)}>
          {label}{on && <i aria-hidden="true" className={sort.desc ? "down" : "up"} />}</button>
      </th>
    );
  };
  const order = (rows, val) => (!sort ? rows : [...rows].sort((a, b) => {
    const x = val(a, sort.key), y = val(b, sort.key);
    if (x == null || y == null) return (x == null) - (y == null);
    const by = typeof x === "string" ? x.localeCompare(y) : x - y;
    return sort.desc ? -by : by;
  }));
  return { th, order, sort };
}

export function initialed(name = "") {
  const [first, ...rest] = name.split(" ");
  return rest.length && !first.includes(".") && first.length > 2 ? `${first[0]}. ${rest.join(" ")}` : name;
}
