import assert from "node:assert/strict";
import fs from "node:fs";
import { SETTINGS, findSettings } from "./settingsIndex.js";

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8");
const source = ["SettingsPage", "LeaguePage", "NotifyPage", "ThemePicker", "TimeZone", "WidgetLink", "Policies", "SleeperSync"].map((n) => read(`./${n}.jsx`)).join("\n");
const screens = { Scorebook: read("./Shell.jsx"), Courtside: read("../courtside/Settings.jsx") };

for (const { id, label } of SETTINGS) {
  const marked = (text) => text.includes(`data-setting="${id}"`);
  const alert = source.includes(`["${id.replace("notify-", "")}", "${label}"`) && source.includes("data-setting={`notify-${k}`}");
  for (const [theme, screen] of Object.entries(screens)) assert(marked(source) || alert || marked(screen), `${theme}: nothing on the page is marked data-setting="${id}"`);
}
assert.equal(new Set(SETTINGS.map((s) => s.id)).size, SETTINGS.length, "setting ids repeat");

const sections = { appearance: "Appearance", timezone: "Time zone", notify: "Notifications", league: "Leagues", account: "Account" };
const ids = (query, more) => findSettings(query, { sections, user: { kind: "user" }, leagueId: "a", ...more }).map((s) => s.id);
assert.equal(ids("bid inc")[0], "bid-increment");
assert.equal(ids("timezone")[0], "timezone");
assert.equal(ids("TIME zone").length, 1);
assert(ids("waiver").includes("waiver-runs"));
assert(ids("leagues scoring").includes("scoring"));
assert(!ids("waiver", { leagueId: "" }).includes("waiver-runs"));
assert(!ids("delete", { user: { kind: "owner" } }).includes("delete-account"));
assert(!ids("widget").length);
assert.deepEqual(ids("  "), []);
assert.deepEqual(ids("zzz"), []);
console.log("settings search checks passed");
