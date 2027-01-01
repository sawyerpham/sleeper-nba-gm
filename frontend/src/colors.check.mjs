// Run: node src/colors.check.mjs. Every color is written in colors.js and nowhere else, every one there is used, and every name exists.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import colors, { themes } from "./colors.js";

const dir = import.meta.dirname;
const files = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(css|jsx?)$/.test(f) && !/(^|[\\/])(colors|mapData)\.js$/.test(f));
const text = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "")]));
const COLOR = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\brgba?\(|\bhsla?\((?!var\(--h\b)/gi;

const stray = files.flatMap((f) => [...text[f].matchAll(COLOR)].map((m) => `${f}: ${text[f].slice(Math.max(0, m.index - 40), m.index + 20).trim()}`));
assert.deepEqual(stray, [], "colors written outside colors.js");

const looks = Object.entries(themes).flatMap(([id, t]) => Object.entries(t.choices).map(([color, choice]) => [`${id} ${color}`, choice.colors]));
const all = Object.values(text).join("\n") + [colors, ...looks.map(([, set]) => set)].flatMap((set) => Object.values(set).flat()).join("\n");
const used = new Set([...all.matchAll(/var\(--([\w-]+)/g)].map((m) => m[1]));
const built = /^(pos|rank)-/;   // the code puts these names together: `var(--pos-${...})`
assert.deepEqual(Object.keys(colors).filter((k) => !used.has(k) && !built.test(k)), [], "colors nothing uses");

const known = new Set([...Object.keys(colors), ...[...all.matchAll(/(?:^|[\s;{"'])--([\w-]+)["']?\s*[:,]/g)].map((m) => m[1]), ...[...all.matchAll(/@property --([\w-]+)/g)].map((m) => m[1])]);
assert.deepEqual([...used].filter((n) => !known.has(n) && !n.endsWith("-")), [], "names that don't exist");

const luminance = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const blend = (a, b, share) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * share + parseInt(b.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("")}`;
const ON_SURFACES = ["text", "muted", "info-t", "tertiary", "you-t", "you", "ok", "danger", "q"].flatMap((name) => ["page", "panel-solid", "panel-2"].map((surface) => [name, surface]));
for (const [id, t] of Object.entries(themes)) assert.ok(Object.hasOwn(t.choices, t.first), `${id}: its first color is not one of its choices`);
for (const [id, set] of looks) {
  assert.deepEqual(Object.keys(set).filter((name) => !["primary", "secondary", "tertiary", "text", "board-you"].includes(name)), [], `${id}: a palette sets only primary, secondary, tertiary and text`);
  const pairs = [["on-action", "action"], ["board-text", "board"], ["board-muted", "board"], ["board-you", "board"], ["bid-low", "board"], ["text", "sidebar"], ["muted", "sidebar"], ["you", "sidebar"], ["danger", "sidebar"], ...ON_SURFACES];
  for (const mode of [0, -1]) {
    const hex = (name) => {
      const v = [set[name] ?? colors[name]].flat().at(mode), alias = v.match(/^var\(--([\w-]+)\)$/), mixed = v.match(/^color-mix\(in srgb, var\(--([\w-]+)\) (\d+)%, var\(--([\w-]+)\)\)$/);
      if (alias) return hex(alias[1]);
      if (!mixed) return v;
      return blend(hex(mixed[1]), hex(mixed[3]), mixed[2] / 100);
    };
    const faint = pairs.filter(([a, b]) => contrast(hex(a), hex(b)) < (["ok", "danger", "q", "you"].includes(a) ? 3 : 4.5)).map(([a, b]) => `${a} on ${b}: ${contrast(hex(a), hex(b)).toFixed(2)}`);
    const highlight = (name) => { const [, color, percent] = hex("today").match(/var\(--([\w-]+)\) (\d+)%/); return blend(hex(color), hex(name), percent / 100); };
    faint.push(...["page", "panel-solid"].flatMap((surface) => ["text", "muted", "ok", "danger"].filter((name) => contrast(hex(name), highlight(surface)) < (["text", "muted"].includes(name) ? 4.5 : 3)).map((name) => `${name} on today: ${contrast(hex(name), highlight(surface)).toFixed(2)}`)));
    assert.deepEqual(faint, [], `${id} (${mode ? "dark" : "light"}): too faint to read`);
  }
}
console.log("colors checks passed");
