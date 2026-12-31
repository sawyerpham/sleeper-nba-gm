import React, { useEffect, useState } from "react";
import { PosList, PosTag } from "../core/Pos.jsx";
import { api } from "../api.js";
import Headshot from "../core/Headshot.jsx";
import { AbbrTag } from "../core/TeamLink.jsx";
import { Term, TERMS, priceTone } from "../core/Terms.jsx";
import Icon from "../core/Icon.jsx";

export default function RoomBoard({ leagueId, rosterSlots, refreshKey, onEditPick, onMovePick, onSelectPlayer }) {
  const [room, setRoom] = useState(null);
  const [dragging, setDragging] = useState(null);
  const [over, setOver] = useState(null);

  useEffect(() => { api.get(`/leagues/${leagueId}/room`).then(setRoom).catch(() => setRoom(null)); }, [leagueId, refreshKey]);
  if (!room) return null;
  const slots = (rosterSlots || []).filter((s) => s.slot !== "IR");

  return (
    <div className="room-grid" data-testid="room-board">
      {room.map((m) => {
        const b = m.budget;
        const t = m.tendency || {};
        const bySlot = {};
        for (const p of m.picks) (bySlot[p.slot] ||= []).push(p);
        const needs = Object.entries(m.open_slots).filter(([s, n]) => n > 0 && s !== "BN" && s !== "IR").map(([s, n]) => `${s}${n > 1 ? "×" + n : ""}`).join(" ");
        const canDrop = dragging && dragging.manager_id !== m.manager_id;
        return (
          <div key={m.manager_id}
            className={`room-card ${m.is_user ? "user" : ""} ${m.is_next_nominator ? "next" : ""} ${over === m.manager_id && canDrop ? "over" : ""}`}
            onDragOver={(e) => { if (canDrop) { e.preventDefault(); if (over !== m.manager_id) setOver(m.manager_id); } }}
            onDragLeave={() => setOver(null)}
            onDrop={(e) => { e.preventDefault(); if (canDrop) onMovePick?.(dragging, m.manager_id); setDragging(null); setOver(null); }}
            data-testid={`manager-card-${m.manager_id}`}>
            <div className="room-head">
              <strong>{m.name}</strong>
              {m.is_user && <span className="badge you">YOU</span>}
              {m.is_next_nominator && <span className="badge">nominating</span>}
              {t.style === "star chaser" && <span className="badge warn" data-testid={`tendency-${m.manager_id}`}>star chaser</span>}
              {t.style === "spreads money" && <span className="badge">spreads money</span>}
              {t.style === "new" && <span className="badge info">new</span>}
              {m.outbids_me && <span className="badge warn" data-tip="Their cap is higher than yours: they can always bid more than you.">can outbid you</span>}
            </div>
            <div className="room-money">
              <span><span className="big" data-testid={`remaining-${m.manager_id}`}>${b.remaining}</span></span>
              <span className="muted"><Term k="cap">cap</Term> <strong data-testid={`maxbid-${m.manager_id}`}>${b.max_bid}</strong></span>
              <span className="muted"><strong>${m.per_slot}</strong><Term k="per_slot">/slot</Term></span>
              <span className="muted">{b.open_mandatory} <Term k="open">open</Term></span>
            </div>
            <div className="room-slots">
              {slots.flatMap((s) => Array.from({ length: s.count }, (_, i) => {
                const p = (bySlot[s.slot] || [])[i];
                return (
                  <div key={`${s.slot}-${i}`} className={`room-slot ${p ? "filled" : ""} ${s.slot === "BN" ? "bench" : ""}`}>
                    <PosTag className="room-slot-pos" text={s.slot} />
                    {p ? (
                      <span className="room-slot-player" draggable={Boolean(onEditPick)}
                        onDragStart={(e) => { setDragging(p); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(p.pick_number)); }}
                        onDragEnd={() => { setDragging(null); setOver(null); }}
                        onClick={() => onSelectPlayer?.(p.player_id)}
                        data-tip={`Click for his profile${onEditPick ? ", drag to move, the pencil to edit" : ""}`}>
                        <Headshot sleeperId={p.sleeper_id} name={p.player_name} size="sm" />
                        <span className="room-slot-who">
                          <span className="room-slot-name">{p.player_name}</span>
                          <span className="room-slot-sub"><AbbrTag abbr={p.team_abbr} /> <PosList list={p.pos} />{p.age && <span className="fact" data-tip="Age">{p.age}</span>}<span className={`fact ${p.avail != null && p.avail < 0.75 ? "warn-text" : ""}`} data-tip={`Available: ${TERMS.avail[1]}`}>{p.avail != null ? `${Math.round(p.avail * 100)}%` : "new"}</span>{p.is_keeper && <span className="fact">keeper</span>}</span>
                        </span>
                        <span className="room-slot-fpg" data-tip={TERMS.fpg[1]}>{p.fpg != null ? p.fpg.toFixed(1) : ""}</span>
                        {(() => { const t = priceTone(p.price, p.worth, p.is_keeper); return <strong className={`room-slot-price ${t.cls}`} data-tip={t.tip}>${p.price}</strong>; })()}
                        {onEditPick && <button type="button" className="pick-edit" title="edit or remove this pick"
                          onClick={(e) => { e.stopPropagation(); onEditPick(p); }} data-testid={`pick-chip-${p.pick_number}`} aria-label="Edit pick"><Icon name="pencil" /></button>}
                      </span>
                    ) : <span className="muted">—</span>}
                  </div>
                );
              }))}
            </div>
            <div className="small muted">Needs: {needs ? needs.split(" ").map((n, i) => <React.Fragment key={i}>{i > 0 && " "}<PosTag text={n} /></React.Fragment>) : "bench only"}</div>
            <div className="room-weekly" data-testid={`weekly-${m.manager_id}`} data-tip={`${TERMS.win_score[1]} Lineup now: ${m.fp_gen} projected FP/G from the players in starting spots.`}>
              <span className="muted">est weekly</span> <strong>{Math.round(m.win_score)}</strong> <span className="muted">FP</span>
            </div>
            {(t.top_buys?.length > 0 || t.favorite_teams?.length > 0 || t.lean) && (
              <div className="small muted room-habits">
                {t.top_buys?.length > 0 && <>Last year: {t.top_buys.map((x) => `${x.name.split(" ").slice(-1)[0]} $${x.price}`).join(", ")}</>}
                {t.favorite_teams?.length > 0 && " "}{t.favorite_teams?.length > 0 && <span className="fact">{t.favorite_teams.join("/")} fan</span>}
                {t.lean && " "}{t.lean && <span className="fact">likes {t.lean}</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
