import { useState } from "react";

const initialsOf = (name) => {
  const words = name.split(" ").filter(Boolean), plain = words.filter((w) => /^[\p{L}\p{N}]/u.test(w));
  return (plain.length ? plain : words).slice(0, 2).map((w) => [...w][0]).join("");
};

export default function Headshot({ sleeperId, name = "", size = "", src }) {
  const [failed, setFailed] = useState(false);
  const initials = initialsOf(name);
  if (!(sleeperId || src) || failed) return <span className={`pic ${size} headshot fallback`} aria-hidden="true">{initials}</span>;
  return (
    <img className={`pic ${size} headshot`} loading="lazy" alt=""
      src={src || `https://sleepercdn.com/content/nba/players/${size === "lg" ? "" : "thumb/"}${sleeperId}.jpg`} onError={() => setFailed(true)} />
  );
}
