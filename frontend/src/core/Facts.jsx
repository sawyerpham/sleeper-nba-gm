import React from "react";

/** A row of small boxes, one fact each (label over value), instead of a line of facts split by dots. rows: [label, value]; cols: 2 or 3. */
export default function Facts({ rows, cols = 3 }) {
  return <div className={`sp-grid sp-grid-${cols}`}>{rows.map(([label, value]) => <div key={label} className="sp-stat"><span>{label}</span><strong>{value ?? "—"}</strong></div>)}</div>;
}
