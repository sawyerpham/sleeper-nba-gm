import { palettes } from "../colors.js";
import { setUiPref, useUiPref } from "./uiPrefs.js";

const SQUARES = ["page", "panel-solid", "panel-2", "text", "primary", "you"];

export default function ThemePicker() {
  const theme = useUiPref("theme");
  return (
    <fieldset className="theme-pick" data-testid="theme">
      <legend>Theme</legend>
      {Object.entries(palettes).map(([id, { name, colors }]) => (
        <label key={id}>
          <input type="radio" name="theme" value={id} checked={theme === id} onChange={() => setUiPref("theme", id)} data-testid={`theme-${id}`} />
          <span className="theme-swatch" data-swatch={id} aria-hidden="true">
            {SQUARES.filter((square) => square !== "you" || colors.you).map((square) => <i key={square} style={{ background: `var(--${square})` }} />)}
          </span>
          {name}
        </label>
      ))}
    </fieldset>
  );
}
