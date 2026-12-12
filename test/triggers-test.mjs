// The trigger advice's rules (src/triggers.js) on hand-made measurements.
//   node test/triggers-test.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { triggerChanges } from "../src/triggers.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const abilityDetailMap = JSON.parse(readFileSync(path.join(root, "engine/data/abilityDetailMap.json"), "utf8"));
const data = { abilityDetailMap, itemDetailMap: {} };
let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const FLAME = "/abilities/flame_blast";
const UP = (value) => ({ dependencyHrid: "/combat_trigger_dependencies/all_enemies", conditionHrid: "/combat_trigger_conditions/number_of_active_units", comparatorHrid: "/combat_trigger_comparators/greater_than_equal", value });
const profile = { abilities: [null, { hrid: FLAME, level: 40 }], abilityTriggers: { [FLAME]: [UP(3)] } };
const stats = { casts: 0, blocked: 0, enemiesAtCast: {}, hits: 0, hitDamage: 0, kills: [], healed: 0, overheal: 0, heals: 0, healSamples: [] };
const telemetry = (maxEnemies) => ({ abilities: { [FLAME]: { ...stats } }, consumables: {}, maxEnemies, deaths: 0, deathsFoodWaiting: 0, hours: 1 });
const upTo = (changes) => changes.filter((c) => c.hrid === FLAME && c.rule === "aoe").map((c) => c.triggers.find((t) => t.conditionHrid.endsWith("number_of_active_units"))?.value);

check("an area spell set for 3 monsters up, against one at a time (a Labyrinth room), is set to 1", JSON.stringify(upTo(triggerChanges(profile, [profile.abilities[1]], telemetry(1), data))) === "[1]");
check("…and nothing is said when nothing was measured", upTo(triggerChanges(profile, [profile.abilities[1]], telemetry(0), data)).length === 0);
const fits = { ...profile, abilityTriggers: { [FLAME]: [UP(1)] } };
check("an area spell already set for 1, against one at a time: nothing to change", upTo(triggerChanges(fits, [fits.abilities[1]], telemetry(1), data)).length === 0);
check("in a zone of up to 3 monsters, 1 and 2 are tried as before", JSON.stringify(upTo(triggerChanges(profile, [profile.abilities[1]], telemetry(3), data))) === "[1,2]");

check("a higher count than the spell asks for isn't tried (it never paid in the zones measured)", upTo(triggerChanges(fits, [fits.abilities[1]], telemetry(4), data)).length === 0);

// aoe-hp: the monsters' total HP an area hit needs, around one typical hit per monster.
const HP = (value) => ({ dependencyHrid: "/combat_trigger_dependencies/all_enemies", conditionHrid: "/combat_trigger_conditions/current_hp", comparatorHrid: "/combat_trigger_comparators/greater_than_equal", value });
const STORM = "/abilities/firestorm";
const hpOf = (changes, hrid) => changes.filter((c) => c.hrid === hrid && c.rule === "aoe-hp").map((c) => c.triggers.find((t) => t.conditionHrid.endsWith("current_hp"))?.value);
const mage = { abilities: [null, { hrid: FLAME, level: 55 }, { hrid: STORM, level: 22 }], abilityTriggers: { [FLAME]: [HP(100), UP(1)], [STORM]: [HP(100), UP(1)] } };
const hit = (hits, damage) => ({ ...stats, casts: hits, hits, hitDamage: hits * damage });
const measuredMage = { abilities: { [FLAME]: hit(100, 300), [STORM]: hit(100, 220) }, consumables: {}, maxEnemies: 4, deaths: 0, deathsFoodWaiting: 0, hours: 1 };
const mageChanges = triggerChanges(mage, mage.abilities.slice(1), measuredMage, data);
check("aoe-hp: Flame Blast at ½, 1 and 1½ of its typical hit", JSON.stringify(hpOf(mageChanges, FLAME)) === "[150,300,450]", JSON.stringify(hpOf(mageChanges, FLAME)));
check("aoe-hp: Firestorm's burn counted (220 a hit + as much over time)", JSON.stringify(hpOf(mageChanges, STORM)) === "[220,440,660]", JSON.stringify(hpOf(mageChanges, STORM)));
check("aoe-hp: the other conditions are kept, the total HP replaced", mageChanges.filter((c) => c.rule === "aoe-hp").every((c) => c.triggers.length === 2 && c.triggers.some((t) => t.conditionHrid.endsWith("number_of_active_units"))));
const near = { ...mage, abilityTriggers: { ...mage.abilityTriggers, [FLAME]: [HP(290)] } };
check("aoe-hp: a value within 10% of the one set isn't tried again", JSON.stringify(hpOf(triggerChanges(near, near.abilities.slice(1), measuredMage, data), FLAME)) === "[150,450]");
check("aoe-hp: nothing without measured hits", hpOf(triggerChanges(mage, mage.abilities.slice(1), telemetry(4), data), FLAME).length === 0);

console.log(failures ? `${failures} failure(s)` : "All checks passed");
process.exit(failures ? 1 : 0);
