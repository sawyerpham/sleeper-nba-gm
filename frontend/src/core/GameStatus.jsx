import React from "react";
import { Swap } from "./motion.jsx";

const WORDS = { live: "Live", final: "Final", halftime: "Halftime", end: "End", start: "Start" };
const period = (p) => (/OT$/i.test(p) ? p.toUpperCase() : `Q${parseInt(p, 10)}`);

export function liveText(detail) {
  const d = (detail || "").trim();
  const clock = d.match(/^(\S+) - (\d(?:st|nd|rd|th)|\d?OT)$/i);
  if (clock) return `${period(clock[2])} ${clock[1]}`;
  const edge = d.match(/^(End|Start) of (?:the )?(\d(?:st|nd|rd|th)|\d?OT)$/i);
  if (edge) return `${WORDS[edge[1].toLowerCase()]} ${period(edge[2])}`;
  return /^half/i.test(d) ? WORDS.halftime : d || WORDS.live;
}

export default function GameStatus({ state, detail, className = "", children }) {
  const kind = state === "in" ? "live" : state === "post" ? "final" : "upcoming";
  return (
    <Swap as="span" id={kind} className={`game-status is-${kind} ${className}`} data-testid="game-status">
      {kind === "live" ? <><i className="game-dot" aria-hidden="true" />{liveText(detail)}</> : kind === "final" ? WORDS.final : children}
    </Swap>
  );
}
