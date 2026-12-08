import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { PosTag } from "../core/Pos.jsx";
import { Term, TERMS, priceTone } from "../core/Terms.jsx";

export default function MyTeam({ leagueId, rosterSlots, refreshKey }) {
  const [me, setMe] = useState(null);
  useEffect(() => {
    api.get(`/leagues/${leagueId}/room`).then((room) => setMe(room.find((m) => m.is_user) || null)).catch(() => setMe(null));
  }, [leagueId, refreshKey]);
  if (!me) return null;
  const b = me.budget;
  const bySlot = {};
  for (const p of me.picks) (bySlot[p.slot] ||= []).push(p);
  const slots = (rosterSlots || []).filter((s) => s.slot !== "IR");
  return (
    <div className="my-team" data-testid="my-team">
      <div className="my-team-head">
        <span className="live-card-title" style={{ color: "var(--primary)" }}>My team</span>
        <span><strong>${b.remaining}</strong> <span className="muted">left</span><span className="fact"><Term k="cap">cap</Term> ${b.max_bid}</span><span className="fact">{b.open_mandatory} open</span></span>
      </div>
      <div className="my-team-slots">
        {slots.flatMap((s) => {
          const filled = bySlot[s.slot] || [];
          const open = s.count - filled.length;
          return [
            ...filled.map((p) => {
              const t = priceTone(p.price, p.worth, p.is_keeper);
              return (
                <div key={p.pick_number} className="my-team-slot">
                  <PosTag text={s.slot} />
                  <span className="clip">{p.player_name}</span>
                  <strong className={`my-team-price ${t.cls}`} data-tip={t.tip}>${p.price}</strong>
                </div>
              );
            }),
            open > 0 && <div key={`${s.slot}-open`} className="my-team-slot open"><PosTag text={s.slot} /><span className="muted">{open > 1 ? `×${open} ` : ""}open</span></div>,
          ];
        })}
      </div>
      <div className="room-weekly" data-tip={TERMS.win_score[1]}><span className="muted">est weekly</span> <strong>{Math.round(me.win_score)}</strong> <span className="muted">FP</span></div>
    </div>
  );
}
