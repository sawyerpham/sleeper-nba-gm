import { useEffect, useRef, useState } from "react";
import Icon from "../core/Icon.jsx";
import SearchInput from "../core/SearchInput.jsx";

const showChosen = (menu) => {
  const on = menu?.querySelector('[aria-selected="true"]');
  if (on) menu.scrollTop = on.parentElement.offsetTop - menu.clientHeight / 2;
};

const keepOnScreen = (menu) => {
  if (!menu || getComputedStyle(menu).position === "fixed") return;
  const over = menu.getBoundingClientRect().left + menu.offsetWidth - (document.documentElement.clientWidth - 16);
  if (over <= 0) return;
  menu.style.marginLeft = `${-over}px`;
  menu.style.transformOrigin = `${over}px 0`;
};

/** A dropdown of tag choices that stays open while you tick them (a native select closes on every pick); a ticked row has
 *  a check and a highlight, and a tap unticks it. Closes on a click outside or Escape. A {head, group} entry in `values`
 *  is a section title whose checkbox ticks or unticks every value in `group` (a dash when only some are). `single`: exactly one
 *  value is on (the title says which), and picking one closes the menu. */
export function Picker({ title, values, label, has, toggle, setAll, single, testid, inert }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    if (single) showChosen(box.current.querySelector(".pl-menu"));
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open, single]);
  const n = single ? 0 : values.filter((v) => typeof v === "string" && has(v)).length;
  return (
    <div className="pl-pick" ref={box} inert={inert}>
      <button type="button" className={`pl-pick-btn ${n ? "on" : ""}`} aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)} data-testid={testid}>
        {title}{n > 0 && <span className="pl-pick-n">{n}</span>}<Icon name="chevron-down" />
      </button>
      {open && (
        <ul className="pl-menu" ref={keepOnScreen} role="listbox" aria-multiselectable={!single} aria-label={title}>
          {values.map((v) => {
            if (v.head) {
              const on = v.group.filter(has).length, all = on === v.group.length;
              return (
                <li key={`h-${v.head}`} className="pl-menu-head">
                  <button type="button" role="option" aria-selected={all} className={all ? "on" : on ? "some" : ""} onClick={() => setAll(v.group, !all)} data-testid={`pick-all-${v.head}`}>
                    <span className="pl-check">{all ? <Icon name="check" /> : on ? <Icon name="minus" /> : null}</span>{v.head}
                  </button>
                </li>
              );
            }
            return (
              <li key={v}>
                <button type="button" role="option" aria-selected={has(v)} className={has(v) ? "on" : ""} onClick={() => { toggle(v); if (single) setOpen(false); }}>
                  <span className="pl-check">{has(v) && <Icon name="check" />}</span>{label(v)}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The state of a TagBar: its search text and its tags, {kind, value}. kinds: the tag groups, in the order they are shown.
 *  fits(row, test): different kinds must all match, within a kind any one may: PG + SG + NYK is the Knicks' guards. test: {kind: (row, value) => bool}. */
export function useTags(kinds, initial = []) {
  const [q, setQ] = useState("");
  const [tags, setTags] = useState(initial);
  const of = (kind) => tags.filter((t) => t.kind === kind);
  const grouped = kinds.map(of).filter((g) => g.length);
  const fits = (row, test) => grouped.every((g) => g.some((t) => test[t.kind](row, t.value))) && (!q || test.name(row, q));
  return { q, setQ, tags, setTags, of, grouped, fits };
}

/** A search bar (Enter keeps the text as a tag), a menu per tag kind and the chosen tags, each removed by a tap. filter: from useTags; searches: what the search looks through, read out by screen readers;
 *  pickers: [kind, title, values]; label: ({kind, value}) => what a tag shows;
 *  children: shown before the menus. */
export default function TagBar({ filter, searches, pickers, label, waiting, children }) {
  const { q, setQ, tags, setTags, grouped } = filter;
  const has = (kind, value) => tags.some((t) => t.kind === kind && t.value === value);
  const add = (kind, value) => { if (!has(kind, value)) setTags([...tags, { kind, value }]); };
  return (
    <div className="wv-head players-filters">
      <SearchInput value={q} onChange={setQ} aria-label={searches}
        onKeyDown={(e) => { if (e.key === "Enter" && q.trim()) { add("name", q.trim()); setQ(""); } }} data-testid="players-search" />
      {children}
      {pickers.map(([kind, title, values]) => (
        <Picker key={kind} inert={waiting} title={title} values={values} label={(value) => label({ kind, value })} has={(v) => has(kind, v)} testid={`players-add-${kind}`}
          toggle={(v) => (has(kind, v) ? setTags(tags.filter((t) => !(t.kind === kind && t.value === v))) : add(kind, v))}
          setAll={(vals, on) => setTags([...tags.filter((t) => !(t.kind === kind && vals.includes(t.value))), ...(on ? vals.map((value) => ({ kind, value })) : [])])} />
      ))}
      {tags.length > 0 && (
        <span className="pl-tags" data-testid="players-tags">
          {grouped.flat().map((t) => (
            <button key={`${t.kind}-${t.value}`} type="button" className="pl-tag" onClick={() => setTags(tags.filter((x) => x !== t))} title="Remove this tag">
              {t.kind === "name" ? <><Icon name="search" /> “{t.value}”</> : label(t)}</button>
          ))}
          <button type="button" className="pl-tag pl-clear" onClick={() => setTags([])} aria-label="Remove every tag" data-testid="players-clear"><Icon name="x" /></button>
        </span>
      )}
    </div>
  );
}
