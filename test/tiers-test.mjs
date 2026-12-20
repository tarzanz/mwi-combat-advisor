// 🧮 Tiers: kinds of items across their tiers, what a +level gives, the cheapest cell that gives as much.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { familyLevels, familyStats, isPercent, itemFamilies, onFrontier, sameOrMore, statAt, statLabel, statText, tierMatrix, tierName } from "../src/tiers.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const itemDetailMap = JSON.parse(readFileSync(path.join(root, "engine/data/itemDetailMap.json"), "utf8"));
const multipliers = JSON.parse(readFileSync(path.join(root, "engine/data/enhancementLevelTotalBonusMultiplierTable.json"), "utf8"));
const data = { itemDetailMap };

const families = itemFamilies(data);
const melee = families.get("/equipment_types/charm|0|Melee Charm");
assert.ok(melee, "Melee Charm is a kind");
assert.deepEqual(melee.tiers.map(tierName), ["Trainee", "Basic", "Advanced", "Expert", "Master", "Grandmaster"], "its tiers by item level");
assert.ok(families.get("/equipment_types/milking_tool|1|Brush")?.tiers.some((i) => i.hrid === "/items/holy_brush"), "tools too");
for (const f of families.values()) assert.ok(f.tiers.length >= 2, `${f.name}: two tiers at least`);
assert.ok(![...families.values()].some((f) => f.tiers.some((i) => /^(Vision|Corsair) /.test(i.name))), "no specials (Vision Helmet) among the tiers");
assert.deepEqual(families.get("/equipment_types/feet|4|Boots")?.tiers.map(tierName), ["Cotton", "Linen", "Bamboo", "Silk", "Radiant"], "boots of one ladder (not plate with cloth)");
assert.deepEqual(familyStats(melee), ["meleeExperience"], "the charm's XP (not its focus, a word)");
assert.equal(statLabel("meleeExperience"), "Melee Experience");

// Advanced Melee Charm +10: 3.5% + 0.35% × 14.5.
const advanced = itemDetailMap["/items/advanced_melee_charm"];
assert.ok(Math.abs(statAt(advanced, "meleeExperience", 10, multipliers) - (0.035 + 0.0035 * multipliers[10])) < 1e-12);
assert.equal(statAt(advanced, "meleeExperience", 0, multipliers), 0.035);
assert.ok(isPercent(melee, "meleeExperience", multipliers));
assert.equal(statText(0.035, true), "3.5%");
assert.equal(statText(0.08575, true), "8.58%");
assert.equal(statText(0.9, true), "90%");
assert.equal(statText(12.44, false), "12.4");

// Columns: +0, every +level sold of any tier, what you wear; none sold above +0: +1 … +5.
const asks = { "/items/advanced_melee_charm": [3], "/items/master_melee_charm": [5, 7] };
const hasAsk = (hrid, level) => (asks[hrid] || []).includes(level);
assert.deepEqual(familyLevels(melee, hasAsk, [2]), [0, 2, 3, 5, 7]);
assert.deepEqual(familyLevels(melee, () => false), [0, 1, 2, 3, 4, 5]);

// A small market: Basic +0 1M, Basic +5 5M, Advanced +0 6M, Advanced +5 30M, nothing else.
const prices = { "/items/basic_melee_charm#0": 1e6, "/items/basic_melee_charm#5": 5e6, "/items/advanced_melee_charm#0": 6e6, "/items/advanced_melee_charm#5": 30e6 };
const price = (hrid, level) => (prices[`${hrid}#${level}`] ? { cost: prices[`${hrid}#${level}`] } : null);
const m = tierMatrix(melee, { stat: "meleeExperience", levels: [0, 5], multipliers, price });
assert.equal(m.cells.length, 6);
const cell = (tier, col) => m.cells[tier][col];
// Basic (2%?) and Advanced from the data: Basic +5 against Advanced +0.
const basic5 = statAt(itemDetailMap["/items/basic_melee_charm"], "meleeExperience", 5, multipliers);
const adv0 = statAt(advanced, "meleeExperience", 0, multipliers);
assert.ok(basic5 < adv0, `Basic +5 (${basic5}) gives less than Advanced +0 (${adv0})`);
assert.ok(onFrontier(cell(1, 0)) && onFrontier(cell(1, 1)) && onFrontier(cell(2, 0)) && onFrontier(cell(2, 1)), "each the cheapest for what it gives");
assert.equal(cell(0, 0).price, null, "no price: no cell to weigh");
// Advanced +0 dearer: 6M → 60M. Advanced +5 gives more for less, so +0 is 2× over it.
prices["/items/advanced_melee_charm#0"] = 60e6;
const m2 = tierMatrix(melee, { stat: "meleeExperience", levels: [0, 5], multipliers, price });
assert.equal(m2.cells[2][0].over, 2);
assert.ok(!onFrontier(m2.cells[2][0]));
const same = sameOrMore(m2, m2.cells[2][0]);
assert.equal(same.cheaper, m2.cells[2][1], "the cheapest with as much: Advanced +5");
assert.equal(same.byTier[1].cell, null, "no Basic gives as much");
assert.equal(same.byTier[2].cell, m2.cells[2][1]);
const fromBasic = sameOrMore(m2, m2.cells[1][0]);
assert.equal(fromBasic.cheaper, null, "the cheapest there is is itself");
assert.equal(fromBasic.byTier[1].cell, m2.cells[1][1], "in its own tier: +5 gives more");
// A cell nobody sells: the cheapest that gives at least as much is still named.
const unpriced = m2.cells[2].find((c) => c.level === 0);
const noPrice = { ...unpriced, price: null };
assert.equal(sameOrMore(m2, noPrice).cheaper, m2.cells[2][1], "no price of its own: the cheapest with as much");
console.log("tiers-test: all passed");
