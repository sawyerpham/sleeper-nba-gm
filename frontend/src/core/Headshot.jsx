import React, { useState } from "react";

export default function Headshot({ sleeperId, name = "", size = 32, large = false, src }) {
  const [failed, setFailed] = useState(false);
  const initials = name.split(" ").filter(Boolean).slice(0, 2).map((w) => w[0]).join("");
  const style = { width: `${size / 16}rem`, height: `${size / 16}rem`, fontSize: `${Math.round(size * 0.38) / 16}rem` };
  if (!(sleeperId || src) || failed) return <span className="headshot fallback" style={style} aria-hidden="true">{initials}</span>;
  return (
    <img
      className="headshot" style={style} width={size} height={size} loading="lazy" alt=""
      src={src || `https://sleepercdn.com/content/nba/players/${large ? "" : "thumb/"}${sleeperId}.jpg`} onError={() => setFailed(true)}
    />
  );
}
