import { useEffect, useRef, useState } from "react";

/** A table that restacks instead of scrolling sideways: on a narrow screen each row becomes a block of numbers (styles.css,
 *  "Stat tables"). This copies every column's header onto its cells, for the label each number then shows; a cell that names
 *  the player or team, or spans columns, takes a whole line. */
export default function StatTable({ className = "", children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const heads = [...ref.current.tHead.rows[0].cells].map((c) => c.dataset.short || c.textContent.replace(/ [▲▼]$/, ""));
    for (const row of ref.current.tBodies[0].rows) [...row.cells].forEach((c, i) => {
      if (c.colSpan > 1 || c.matches(".players-owner, .nd-team, .nd-from, :has(.wv-player, .gp-player, .tp-player)")) c.dataset.full = "";
      else c.dataset.l = heads[i];
    });
  });
  return <table ref={ref} className={`stack ${className}`} {...rest}>{children}</table>;
}

/** A header that sorts its table: highest first, tap again for lowest, a third time back to the default order. */
export function useSort() {
  const [sort, setSort] = useState(null);
  const th = (k, label, tip) => (
    <th key={k} className={`${["name", "owner", "team", "from"].includes(k) ? "" : "num"} clickable`} data-tip={tip} aria-sort={sort?.k === k ? (sort.dir === 1 ? "descending" : "ascending") : undefined}
      onClick={() => setSort(sort?.k !== k ? { k, dir: 1 } : sort.dir === 1 ? { k, dir: -1 } : null)}>
      {label}{sort?.k === k && (sort.dir === 1 ? " ▼" : " ▲")}</th>);
  const order = (rows, val) => (!sort ? rows : [...rows].sort((a, b) => {
    const x = val(a, sort.k), y = val(b, sort.k);
    if (x == null || y == null) return (x == null) - (y == null);
    return typeof x === "string" ? sort.dir * x.localeCompare(y) : sort.dir * (y - x);
  }));
  return { th, order, sort };
}
