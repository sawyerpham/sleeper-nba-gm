import assert from "node:assert/strict";
import { canStart, fits, reseat, swapSteps, swapText } from "./swaps.js";
import { markLock } from "./markLock.js";

function replay(before, after, pos) {
  const cur = { ...before }, steps = swapSteps(before, after, pos);
  for (const s of steps) {
    assert.ok(fits(pos[s.in], cur[s.out]) && fits(pos[s.out], cur[s.in]), `illegal step ${JSON.stringify(s)}`);
    [cur[s.in], cur[s.out]] = [cur[s.out], cur[s.in]];
  }
  assert.deepEqual(cur, after);
  return steps.map((s) => `${s.in}<>${s.out}`);
}

const pos = { coward: ["SG", "SF"], wiggins: ["SG", "SF", "PF"], sabonis: ["PF", "C"], grant: ["SF", "PF"] };
assert.deepEqual(replay({ coward: "SG", wiggins: "PF", sabonis: "BN", grant: "PF" },
                        { coward: "BN", wiggins: "SG", sabonis: "PF", grant: "PF" }, pos), ["sabonis<>wiggins", "wiggins<>coward"]);
const p2 = { kyrie: ["PG", "SG"], hali: ["PG", "SG"], derozan: ["SG", "SF", "PF"], nesmith: ["SG", "SF"], murray: ["PG"], bane: ["PG", "SG"] };
const slots = ["PG", "PG", "SG", "SG", "SF", "BN", "BN"];
const was = { murray: "PG", hali: "PG", bane: "SG", derozan: "SG", nesmith: "SF", kyrie: "BN" };
const plan = { murray: "PG", hali: "SG", bane: "SG", derozan: "SF", nesmith: "BN", kyrie: "PG" };
assert.deepEqual(replay(was, reseat(was, plan, p2, slots), p2), ["kyrie<>derozan", "derozan<>nesmith"]);
const cards = (shownAfter) => swapSteps(was, reseat(was, plan, p2, slots), p2, shownAfter).map((s) => `${s.a}-${s.b}`);
assert.deepEqual(cards(false), ["kyrie-derozan", "kyrie-nesmith"]);
assert.deepEqual(cards(true), ["nesmith-kyrie", "nesmith-derozan"]);
const p3 = { ...p2, bane: ["PG", "SG", "SF"] };
const fixedBest = reseat(was, plan, p3, slots, new Set(["derozan"]));
assert.equal(fixedBest.derozan, "SG");
assert.deepEqual(replay(was, fixedBest, p3).length, 2);
assert.deepEqual(replay({ grant: "PF", sabonis: "BN" }, { grant: "BN", sabonis: "PF" }, pos), ["sabonis<>grant"]);
assert.deepEqual(swapSteps({ grant: "PF" }, { grant: "PF" }, pos), []);

// Calls wording: lineup player first, bench player second, each step on the lineup the steps before it left.
const named = swapSteps({ coward: "SG", wiggins: "PF", sabonis: "BN", grant: "PF" }, { coward: "BN", wiggins: "SG", sabonis: "PF", grant: "PF" }, pos)
  .map((s) => swapText(s, (sid) => sid));
assert.deepEqual(named, ["Swap wiggins (PF) for sabonis", "Swap coward (SG) for wiggins"]);
assert.equal(swapText({ in: "a", out: "b", from: "PG", to: "SG" }, (x) => x), "Swap a (PG) and b (SG)");

// A bench player can still start while a slot he fits isn't locked; with every one locked he's stuck. IR counts like the bench.
const line = ["PF", "C", "C", "BN"], c = (lock_status) => ({ slot: "C", lock_status }), big = { slot: "BN", pos: ["C"] };
assert.equal(canStart(big, [c("locked"), c(null)], line), true);
assert.equal(canStart(big, [c("locked")], line), true);   // an empty slot
assert.equal(canStart(big, [c("locked"), c("guess")], line), false);
assert.equal(canStart({ ...big, pos: ["PF", "C"] }, [c("locked"), c("locked"), { slot: "PF" }], line), true);
assert.equal(canStart({ ...big, slot: "IR" }, [c("locked"), c(null)], line), true);
assert.equal(canStart({ ...big, slot: "IR" }, [c("locked"), c("locked")], line), false);

// Marking a game: only a lock on that very game is undone, and another game's lock stays.
const team = (r) => ({ players: [{ sid: "a", ...r }] }), marked = (r, date, mark) => { const { lock_status, lock_date, unlockable } = markLock(team(r), "a", date, mark).players[0]; return [lock_status, lock_date, unlockable]; };
assert.deepEqual(marked({ lock_status: "guess", lock_date: "mon" }, "mon", "unlockable"), ["no", null, ["mon"]]);
assert.deepEqual(marked({ lock_status: "locked", lock_date: "mon" }, "wed", "unlockable"), ["locked", "mon", ["wed"]]);
assert.deepEqual(marked({ lock_status: "locked", lock_date: "mon", unlockable: ["wed"] }, "wed", "locked"), ["locked", "wed", []]);
assert.deepEqual(marked({ lock_status: "no", lock_date: null, unlockable: ["wed"] }, "wed", "unlocked"), ["no", null, []]);
