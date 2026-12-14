import { useRef } from "react";
import Icon from "./Icon.jsx";
import { dissolve } from "./motion.jsx";

/** The X at a search bar's right end: dissolves the text, then clears it. input: a ref to the box. */
export function ClearSearch({ input, onClear }) {
  return <button type="button" className="search-clear" aria-label="Clear search" onClick={() => { input.current?.focus(); dissolve(input.current, onClear); }}><Icon name="x" /></button>;
}

/** A search bar with its own clear button; every one reads "Search", so say what it searches in aria-label. onChange gets the text; the rest goes to the input. */
export default function SearchInput({ value, onChange, ...rest }) {
  const input = useRef(null);
  return (
    <span className="search-wrap search-box">
      {!value && <Icon name="search" className="search-glass search-hint" />}
      <input ref={input} className="hinted" type="search" placeholder="Search" value={value} onChange={(e) => onChange(e.target.value)} {...rest} />
      {value && <ClearSearch input={input} onClear={() => onChange("")} />}
    </span>
  );
}
