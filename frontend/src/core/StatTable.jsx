import React, { useEffect, useRef } from "react";

/** A table that restacks instead of scrolling sideways: on a narrow screen each row becomes a block of numbers (styles.css,
 *  "Stat tables"). This copies every column's header onto its cells, for the label each number then shows; a cell that names
 *  the player or team, or spans columns, takes a whole line. */
export default function StatTable({ className = "", children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const heads = [...ref.current.tHead.rows[0].cells].map((c) => c.textContent.replace(/ [▲▼]$/, ""));
    for (const row of ref.current.tBodies[0].rows) [...row.cells].forEach((c, i) => {
      if (c.colSpan > 1 || c.matches(".players-owner, :has(.wv-player, .gp-player, .tp-player)")) c.dataset.full = "";
      else c.dataset.l = heads[i];
    });
  });
  return <table ref={ref} className={`stack ${className}`} {...rest}>{children}</table>;
}
