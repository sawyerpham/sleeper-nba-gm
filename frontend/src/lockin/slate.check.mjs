import assert from "node:assert/strict";
import { slateDate } from "./slate.js";

const dates = ["2026-12-01", "2026-12-02", "2026-12-03"];
const pick = (today, states) => slateDate(dates, today, (d) => (states[d] || []).map((state) => ({ state })));

// evening, tonight's games still going or coming: tonight
assert.equal(pick("2026-12-02", { "2026-12-02": ["post", "in", "pre"], "2026-12-03": ["pre"] }), "2026-12-02");
// after midnight, last night's late game still going: stays on last night
assert.equal(pick("2026-12-03", { "2026-12-02": ["post", "in"], "2026-12-03": ["pre"] }), "2026-12-02");
// last game ended (still before midnight or after): next day with games
assert.equal(pick("2026-12-02", { "2026-12-02": ["post", "post"], "2026-12-03": ["pre"] }), "2026-12-03");
assert.equal(pick("2026-12-03", { "2026-12-02": ["post", "post"], "2026-12-03": ["pre"] }), "2026-12-03");
// a day with no games is skipped
assert.equal(pick("2026-12-02", { "2026-12-02": ["post"], "2026-12-03": [] }), "2026-12-02");
// everything over and nothing ahead: today's finished games, no jump back to older days
assert.equal(pick("2026-12-03", { "2026-12-01": ["post"], "2026-12-03": ["post"] }), "2026-12-03");
// nothing at all
assert.equal(pick("2026-12-02", {}), null);
console.log("slate checks passed");
