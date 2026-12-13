import assert from "node:assert/strict";
import { changedDigits } from "./digits.js";

assert.deepEqual(changedDigits("98.90", "98.95"), [4]);
assert.deepEqual(changedDigits("9.80", "10.20"), [0, 1, 3]);
assert.deepEqual(changedDigits("100%", "99%"), [0, 1]);
assert.deepEqual(changedDigits("+3.8 FP", "−3.8 FP"), []);   // a sign doesn't pop, only digits
assert.deepEqual(changedDigits("—", "7"), [0]);
console.log("digits ok");
