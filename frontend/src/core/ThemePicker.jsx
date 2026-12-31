import { themes } from "../colors.js";
import { colorKey, setUiPref, useUiPref } from "./uiPrefs.js";

const SQUARES = { scorebook: ["page", "panel-2", "muted", "text", "you"], courtside: ["page", "panel-2", "board", "board-you", "you"] };

function Choice({ group, id, name, on, pick, theme, color, testid }) {
  return (
    <label>
      <input type="radio" name={group} value={id} checked={on} onChange={pick} data-testid={testid} />
      <span className="theme-swatch" data-swatch={`${theme}-${color}`} aria-hidden="true">{SQUARES[theme].map((square) => <i key={square} style={{ background: `var(--${square})` }} />)}</span>
      {name}
    </label>
  );
}

export default function ThemePicker() {
  const theme = useUiPref("theme"), picked = { scorebook: useUiPref("scorebook_color"), courtside: useUiPref("courtside_color") };
  return (
    <>
      <fieldset className="theme-pick" data-testid="theme">
        <legend>Theme</legend>
        {Object.entries(themes).map(([id, { name }]) => <Choice key={id} group="theme" id={id} name={name} theme={id} color={picked[id]} on={theme === id} pick={() => setUiPref("theme", id)} testid={`theme-${id}`} />)}
      </fieldset>
      <fieldset className="theme-pick" data-testid="theme-color">
        <legend>{themes[theme].name} color</legend>
        {Object.entries(themes[theme].choices).map(([id, { name }]) => <Choice key={id} group="theme-color" id={id} name={name} theme={theme} color={id} on={picked[theme] === id} pick={() => setUiPref(colorKey(theme), id)} testid={`color-${id}`} />)}
      </fieldset>
    </>
  );
}
