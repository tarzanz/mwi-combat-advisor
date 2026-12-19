// ❤ HP/MP per second of cooldown and per coin.
import assert from "node:assert/strict";
import { fewDigits, foodText, foodValue } from "../src/food-value.js";

const cake = { categoryHrid: "/item_categories/food", consumableDetail: { hitpointRestore: 300, manapointRestore: 0, cooldownDuration: 60e9, recoveryDuration: 30e9 } };
const v = foodValue(cake, 2540);
assert.equal(v.perSecond.hp, 5, "by the cooldown, not the 30 s it heals over");
assert.equal(foodText(v), "5.0 HP/s · 0.12 HP/coin");
assert.equal(foodValue(cake, 2540, 0.2).perSecond.hp, 6, "food haste shortens the cooldown");
const drink = { categoryHrid: "/item_categories/drink", consumableDetail: { hitpointRestore: 0, manapointRestore: 120, cooldownDuration: 60e9 } };
assert.equal(foodValue(drink, 0, 0.5).perSecond.mp, 2, "a drink: no food haste");
assert.equal(foodText(foodValue(drink, 0)), "2.0 MP/s", "no price: per second only");
assert.equal(foodValue({ consumableDetail: { hitpointRestore: 0, manapointRestore: 0, cooldownDuration: 300e9 } }, 10), null, "a coffee restores nothing");
assert.equal(fewDigits(0.004123), "0.0041");
assert.equal(fewDigits(12.3), "12");
console.log("food-value-test: all passed");
