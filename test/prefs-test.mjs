import assert from "node:assert/strict";
import { emptyPrefs, mergePrefs, notePrefs, prefsToApply } from "../src/prefs.js";

// A device's first sync stamps 0: the Pi's settings lead.
const pi = { v: { "s.goldWeight": 0.3, keep: ["a"] }, at: { "s.goldWeight": 500, keep: 500 } };
const first = notePrefs(emptyPrefs(), { "s.goldWeight": 0.8, "s.skillingGold": 70, keep: [] }, 1000);
assert.deepEqual(first.at, { "s.goldWeight": 0, "s.skillingGold": 0, keep: 0 });
let merged = mergePrefs(pi, first);
assert.deepEqual(merged.v, { "s.goldWeight": 0.3, keep: ["a"], "s.skillingGold": 70 }, "the Pi's kept, what it lacked taken");

// Then a change here is stamped now and wins.
const later = notePrefs(merged, { "s.goldWeight": 0.3, "s.skillingGold": 40, keep: ["a"] }, 2000);
assert.deepEqual(later.at, { "s.goldWeight": 500, keep: 500, "s.skillingGold": 2000 }, "only what changed is stamped");
merged = mergePrefs(merged, later);
assert.equal(merged.v["s.skillingGold"], 40);
// An older change elsewhere loses; a tie keeps the Pi's.
assert.equal(mergePrefs(merged, { v: { "s.skillingGold": 10 }, at: { "s.skillingGold": 1500 } }).v["s.skillingGold"], 40);
assert.equal(mergePrefs(merged, { v: { "s.skillingGold": 10 }, at: { "s.skillingGold": 2000 } }).v["s.skillingGold"], 40);
assert.equal(mergePrefs(merged, { v: { "s.skillingGold": 10 }, at: { "s.skillingGold": 2001 } }).v["s.skillingGold"], 10);
// Bad keys and values are dropped.
assert.deepEqual(mergePrefs(null, { v: { "bad key": 1, ok: 2, big: "x".repeat(40000), neg: 1 }, at: { "bad key": 1, ok: 1, big: 1, neg: -1 } }).v, { ok: 2 });

// What to take here: the merged values that differ, not the ones changed during the sync.
const current = { "s.goldWeight": 0.3, "s.skillingGold": 99, keep: ["a"], invSort: "ask" };
const before = { "s.goldWeight": 0.3, "s.skillingGold": 40, keep: ["a"], invSort: "bid" };
assert.deepEqual(prefsToApply({ v: { "s.goldWeight": 0.5, "s.skillingGold": 10, invSort: "off", unknown: 1 } }, current, before), { "s.goldWeight": 0.5 }, "changed during the sync: left alone; unknown keys: left out");
console.log("prefs: all passed");
