import { useState } from "react";
import { choices } from "../colors.js";
import { initialsOf } from "./Headshot.jsx";
import { useUiPref } from "./uiPrefs.js";

function logoUrl(path, dark) {
  const [host, slug] = path.split("/");
  if (host === "ncaa.com") return `https://www.ncaa.com/sites/default/files/images/logos/schools/${dark ? "bgd" : "bgl"}/${slug}.svg`;
  const file = dark && host !== "countries" ? path.replace("/500/", "/500-dark/") : path;
  return `https://a.espncdn.com/combiner/i?img=/i/teamlogos/${file}.png&h=88&w=88`;
}

export default function OriginLogo({ path, name, size = "", onDark = false }) {
  const dark = onDark || choices[useUiPref("color")].tone === "dark";
  const [failed, setFailed] = useState(null);
  if (!path || failed === path) return <span className={`pic ${size} nd-initials`} aria-hidden="true">{initialsOf(name)}</span>;
  return <img className={`pic ${size} nd-logo`} src={logoUrl(path, dark)} alt="" loading="lazy" onError={() => setFailed(path)} />;
}

export function PlayerOrigin({ origin }) {
  if (!origin) return null;
  const conference = origin.conference !== "other" && origin.conference;
  return (
    <span className="player-origin" data-testid="profile-origin" data-tip={origin.name === origin.school ? undefined : origin.school}>
      <OriginLogo path={origin.logo} name={origin.name} size="sm" />{origin.name}{conference && ` (${conference})`}</span>
  );
}
