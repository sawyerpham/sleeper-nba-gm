// Run: node src/colors.check.mjs. Every color is written in colors.js and nowhere else, every one there is used, and every name exists.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import colors, { MARK, READABLE, choices, contrast, hexOf, highlighted } from "./colors.js";
import palettes from "./palettes.json" with { type: "json" };

for (const [name, hexes] of Object.entries(palettes)) assert.ok(hexes.length === 4 && hexes.every((hex) => /^#[0-9a-f]{6}$/i.test(hex)), `${name}: needs four colors like "#1f4cb8"`);

const dir = import.meta.dirname;
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(css|jsx?)$/.test(f) && !/(^|[\\/])(colors|mapData)\.js$/.test(f));
const text = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]));
const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\brgba?\(|\bhsla?\((?!var\(--h\b)/gi;

const stray = files.flatMap((f) => [...text[f].matchAll(COLOR)].map((m) => `${f}: ${text[f].slice(Math.max(0, m.index - 40), m.index + 20).trim()}`));
assert.deepEqual(stray, [], "colors written outside colors.js");

const looks = Object.entries(choices).map(([id, choice]) => [id, choice.colors]);
const all = Object.values(text).join("\n") + [colors, ...looks.map(([, set]) => set)].flatMap((set) => Object.values(set)).join("\n");
const used = new Set([...all.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]));
const built = /^(pos|rank)-/;   // the code puts these names together: `var(--pos-${...})`
assert.deepEqual(Object.keys(colors).filter((k) => !used.has(k) && !built.test(k)), [], "colors nothing uses");

const known = new Set([...Object.keys(colors), ...[...all.matchAll(/(?:^|[\s;{"'])--([\w-]+)["']?\s*[:,]/g)].map((m) => m[1]), ...[...all.matchAll(/@property --([\w-]+)/g)].map((m) => m[1])]);
assert.deepEqual([...used].filter((n) => !known.has(n) && !n.endsWith("-")), [], "names that don't exist");

const SURFACES = ["page", "panel-solid", "panel-2"];
const PAGE_TEXT = ["faint", "pos-PG", "pos-SG", "pos-SF", "pos-PF", "pos-C"];
const WANTED = [
  [READABLE, [["on-action", "action"], ...["board-text", "board-muted", "board-you", "bid-low"].map((name) => [name, "board"]), ...["text", "muted", "info-t", "you-t"].flatMap((name) => [...SURFACES, "sidebar"].map((surface) => [name, surface])), ...PAGE_TEXT.map((name) => [name, "page"])]],
  [MARK, [...PAGE_TEXT.flatMap((name) => [...SURFACES, "sidebar"].map((surface) => [name, surface])), ["danger", "sidebar"], ...["ok", "danger", "q"].flatMap((name) => SURFACES.map((surface) => [name, surface]))]],
];
const ON_TODAY = [["text", READABLE], ["muted", READABLE], ["ok", MARK], ["danger", MARK]];
const faint = looks.flatMap(([id, set]) => [
  ...WANTED.flatMap(([least, pairs]) => pairs.map(([name, surface]) => [`${id}: ${name} on ${surface}`, contrast(hexOf(set, name), hexOf(set, surface)), least])),
  [`${id}: faint on today`, contrast(hexOf(set, "faint"), highlighted(set, "page")), MARK],
  ...["page", "panel-solid"].flatMap((surface) => ON_TODAY.map(([name, least]) => [`${id}: ${name} on today (${surface})`, contrast(hexOf(set, name), highlighted(set, surface)), least])),
].filter(([, ratio, least]) => ratio < least).map(([what, ratio]) => `${what}: ${ratio.toFixed(2)}`));
assert.deepEqual(faint, [], "too faint to read");
console.log("colors checks passed");
