import { Fragment } from "react";
import { choices, themes, tones } from "../colors.js";
import ThemePicture from "./ThemePicture.jsx";
import { setUiPref, useUiPref } from "./uiPrefs.js";

const SHOWN = ["primary", "secondary", "tertiary"];

function Choice({ group, id, name, on, pick, testid, children }) {
  return (
    <label>
      <input type="radio" name={group} value={id} checked={on} onChange={pick} data-testid={testid} />
      {children}
      {name}
    </label>
  );
}

function pickTheme(id) {
  setUiPref("theme", id);
  requestAnimationFrame(() => document.querySelector(`[data-testid="theme-${id}"]`)?.focus());
}

export default function ThemePicker() {
  const theme = useUiPref("theme"), color = useUiPref("color");
  return (
    <>
      <fieldset className="theme-pick themes" data-setting="theme" data-testid="theme">
        <legend>Theme</legend>
        {Object.entries(themes).map(([id, { name }]) => (
          <Choice key={id} group="theme" id={id} name={name} on={theme === id} pick={() => pickTheme(id)} testid={`theme-${id}`}><ThemePicture theme={id} /></Choice>
        ))}
      </fieldset>
      <fieldset className="theme-pick" data-setting="theme-color" data-testid="theme-color">
        <legend>Color</legend>
        {Object.entries(tones).map(([tone, label]) => {
          const inTone = Object.entries(choices).filter(([, choice]) => choice.tone === tone);
          return inTone.length > 0 && (
            <Fragment key={tone}>
              <span className="theme-tone">{label}</span>
              {inTone.map(([id, { name }]) => (
                <Choice key={id} group="theme-color" id={id} name={name} on={color === id} pick={() => setUiPref("color", id)} testid={`color-${id}`}>
                  <span className="theme-swatch" data-swatch={id} aria-hidden="true">{SHOWN.map((part) => <i key={part} style={{ background: `var(--${part})` }} />)}</span>
                </Choice>
              ))}
            </Fragment>
          );
        })}
      </fieldset>
    </>
  );
}
