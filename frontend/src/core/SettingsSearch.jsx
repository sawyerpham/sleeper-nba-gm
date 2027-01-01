import { useEffect, useState } from "react";
import SearchInput from "./SearchInput.jsx";
import { still } from "./motion.jsx";
import { findSettings } from "./settingsIndex.js";

const GIVE_UP_MS = 8000, LOOK_EVERY_MS = 50, FLASH_MS = 1400;
const settingIn = (root, id) => root.querySelector(`[data-setting="${id}"]`);

function show(el, flash) {
  el.scrollIntoView({ block: "start" });
  el.setAttribute("tabindex", "-1");
  el.addEventListener("blur", () => el.removeAttribute("tabindex"), { once: true });
  el.focus({ preventScroll: true });
  if (flash) el.animate([{ backgroundColor: "var(--hover)", boxShadow: "0 0 0 6px var(--hover)", offset: still() ? 0.99 : 0.5 }, {}], { duration: FLASH_MS, easing: "ease-out" });
}

export function useSettingsSearch({ sections, user, leagueId, open, openSection }) {
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState(null);
  const active = !!query.trim();
  useEffect(() => { if (!open) { setQuery(""); setTarget(null); } }, [open]);
  useEffect(() => {
    if (!target) return undefined;
    const box = document.querySelector('[data-testid="settings-modal"]');
    const section = box && settingIn(box, target.section);
    if (!section) return undefined;
    show(section, false);
    if (target.id === target.section) return undefined;
    const started = Date.now();
    const look = () => {
      const league = target.section === "league" ? [...section.querySelectorAll("details[data-league]")].find((d) => d.dataset.league === leagueId) : null;
      if (league && !league.open) league.open = true;
      const found = settingIn(league || section, target.id);
      if (found) show(found, true);
      if (found || Date.now() - started > GIVE_UP_MS) clearInterval(timer);
    };
    const timer = setInterval(look, LOOK_EVERY_MS);
    look();
    return () => clearInterval(timer);
  }, [target]);
  const pick = (setting) => {
    setQuery("");
    openSection?.(setting.section);
    setTarget({ ...setting });
  };
  const type = (text) => { setTarget(null); setQuery(text); };
  return { query, setQuery: type, active, pick, hits: active ? findSettings(query, { sections, user, leagueId }) : [] };
}

export function SettingsSearchBox({ search }) {
  const [open, setOpen] = useState(false);
  const shown = open && search.active;
  const pick = (setting) => { setOpen(false); search.pick(setting); };
  const onKeyDown = (e) => {
    const input = e.currentTarget.querySelector("input");
    if (e.key === "Escape" && search.query) {
      e.preventDefault();
      e.stopPropagation();
      input.focus();
      search.setQuery("");
    } else if (e.key === "Enter" && e.target === input && search.hits.length) {
      e.preventDefault();
      pick(search.hits[0]);
    } else if (shown && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      const stops = [input, ...e.currentTarget.querySelectorAll(".settings-hit")];
      e.preventDefault();
      stops[stops.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1)]?.focus();
    }
  };
  return (
    <div className="settings-search" onKeyDown={onKeyDown} onFocus={() => setOpen(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
      <SearchInput aria-label="Search settings" autoComplete="off" value={search.query} onChange={(text) => { setOpen(true); search.setQuery(text); }} data-testid="settings-search" />
      {shown && (
        <section className="dropdown" aria-label="Matching settings" onMouseDown={(e) => e.preventDefault()} data-testid="settings-hits">
          {search.hits.map((s) => (
            <button key={`${s.section}-${s.id}`} type="button" className="settings-hit" onClick={() => pick(s)} data-testid={`settings-hit-${s.id}`}>
              {s.trail.length > 0 && <span className="muted">{s.trail.join(" › ")} › </span>}{s.label}</button>
          ))}
          {!search.hits.length && <p className="search-none muted small" role="status">No matches</p>}
        </section>
      )}
    </div>
  );
}
