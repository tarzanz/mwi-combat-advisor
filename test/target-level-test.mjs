// 🎯 Actions to a level, and the level a count reaches.
import assert from "node:assert/strict";
import { actionsToLevel, levelAfter } from "../src/target-level.js";

const table = Array.from({ length: 201 }, (_, level) => 50 * level * level);
// Level 30 (45,000 XP) to 31 (48,050): 3,050 XP at 10 an action.
assert.equal(actionsToLevel(table, table[30], 31, 10), 305);
assert.equal(actionsToLevel(table, table[30] + 5, 31, 10), 305, "a part of an action still takes a whole one");
assert.equal(actionsToLevel(table, table[30] + 10, 31, 10), 304);
assert.equal(actionsToLevel(table, table[31], 31, 10), 0, "already there");
assert.equal(actionsToLevel(table, table[30], 201, 10), null, "past the table");
assert.equal(actionsToLevel(table, table[30], 31, 0), null, "no XP");
assert.equal(levelAfter(table, table[30], 305, 10), 31);
assert.ok(Math.abs(levelAfter(table, table[30], 150, 10) - (30 + 1500 / 3050)) < 1e-9);
assert.equal(levelAfter(table, table[30], 0, 10), null);
console.log("target-level-test: all passed");
