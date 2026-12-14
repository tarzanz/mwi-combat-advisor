// Gear left out before simulating: a piece no better in any stat that counts than what you wear (or
// than a piece costing no more), and – for a healer – damage abilities of another style.
// Usage: node test/gear-prune-test.mjs

import { readFileSync } from "node:fs";
import { atLeastAsGood, gearStats, offStyleAbility } from "../src/analysis.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const read = (f) => JSON.parse(readFileSync(new URL(`../engine/data/${f}.json`, import.meta.url), "utf8"));
const data = { itemDetailMap: read("itemDetailMap"), abilityDetailMap: read("abilityDetailMap"), enhancementLevelTotalBonusMultiplierTable: read("enhancementLevelTotalBonusMultiplierTable") };
const magicOff = new Set(["stabAccuracy", "slashAccuracy", "smashAccuracy", "stabDamage", "slashDamage", "smashDamage", "meleeExperience", "defensiveDamage", "rangedAccuracy", "rangedDamage", "rangedExperience"]);
const st = (hrid, lvl = 0) => gearStats({ hrid: "/items/" + hrid, enhancementLevel: lvl }, data);

check("+10 is at least as good as +0 of the same robe", atLeastAsGood(st("luna_robe_top", 10), st("luna_robe_top", 0), magicOff));
check("…not the other way", !atLeastAsGood(st("luna_robe_top", 0), st("luna_robe_top", 10), magicOff));
check("a fire staff doesn't cover a nature staff (damage type)", !atLeastAsGood(st("infernal_battlestaff", 10), st("arcane_nature_staff", 0), magicOff));
check("a high fire staff covers a low fire staff", atLeastAsGood(st("infernal_battlestaff", 10), st("birch_fire_staff", 0), magicOff));
check("robes don't cover plate (armour)", !atLeastAsGood(st("luna_robe_top", 10), st("cheese_plate_body", 0), magicOff));
check("Cleave is another style's for a mage", offStyleAbility("/abilities/cleave", "magic", data));
check("Fireball is a mage's", !offStyleAbility("/abilities/fireball", "magic", data));
check("Rejuvenate (a heal) stays", !offStyleAbility("/abilities/rejuvenate", "magic", data));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
