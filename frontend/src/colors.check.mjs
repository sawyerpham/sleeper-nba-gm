// Run: node src/colors.check.mjs. Every color is written in colors.js and nowhere else, every one there is used, and every name exists.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import colors from "./colors.js";

const dir = import.meta.dirname;
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(css|jsx?)$/.test(f) && !/(^|[\\/])(colors|mapData)\.js$/.test(f));
const text = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]));
const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\brgba?\(|\bhsla?\((?!var\(--h\b)/gi;

const stray = files.flatMap((f) => [...text[f].matchAll(COLOR)].map((m) => `${f}: ${text[f].slice(Math.max(0, m.index - 40), m.index + 20).trim()}`));
assert.deepEqual(stray, [], "colors written outside colors.js");

const all = Object.values(text).join("\n") + Object.values(colors).flat().join("\n");
const used = new Set([...all.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]));
const built = /^(pos|rank)-/;   // the code puts these names together: `var(--pos-${...})`
assert.deepEqual(Object.keys(colors).filter((k) => !used.has(k) && !built.test(k)), [], "colors nothing uses");

const known = new Set([...Object.keys(colors), ...[...all.matchAll(/(?:^|[\s;{"'])--([\w-]+)["']?\s*[:,]/g)].map((m) => m[1]), ...[...all.matchAll(/@property --([\w-]+)/g)].map((m) => m[1])]);
assert.deepEqual([...used].filter((n) => !known.has(n) && !n.endsWith("-")), [], "names that don't exist");
console.log("colors checks passed");
