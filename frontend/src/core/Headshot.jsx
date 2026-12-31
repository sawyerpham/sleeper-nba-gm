import { useState } from "react";

export default function Headshot({ sleeperId, name = "", size = "", src }) {
  const [failed, setFailed] = useState(false);
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
  if (!(sleeperId || src) || failed) return <span className={`pic ${size} headshot fallback`} aria-hidden="true">{initials}</span>;
  return (
    <img className={`pic ${size} headshot`} loading="lazy" alt=""
      src={src || `https://sleepercdn.com/content/nba/players/${size === "lg" ? "" : "thumb/"}${sleeperId}.jpg`} onError={() => setFailed(true)} />
  );
}
