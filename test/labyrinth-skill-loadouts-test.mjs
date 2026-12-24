// The loadout a Labyrinth skilling room is worked out with (the automation's, or the best of
// yours for the skill), and the Labyrinth shop's combat upgrades as buffs in every room fight.
import { readFileSync } from "node:fs";
import { chosenSkillLoadout, loadoutSkillBuffs, skillLoadoutPick, skillScore, skillingWhoWith } from "../src/labyrinth-skill-loadouts.js";
import { skillingRoomChance } from "../src/labyrinth-skilling.js";
import { chosenCrates, crateBuffs, improvementCandidates, shopCombatBuffs, shopCombatLevels } from "../src/labyrinth.js";

let failed = 0;
const check = (name, ok, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== "" ? " — " + detail : ""}`);
    if (!ok) failed++;
};
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const json = (name) => JSON.parse(readFileSync(new URL(`../engine/data/${name}.json`, import.meta.url), "utf8"));
const data = { itemDetailMap: json("itemDetailMap"), enhancementLevelTotalBonusMultiplierTable: json("enhancementLevelTotalBonusMultiplierTable"), labyrinthCrateDetailMap: json("labyrinthCrateDetailMap") };

// A tailor at 60 wearing a cheese needle; a Tailoring loadout with a holy needle +5, an All Skills loadout with the cheese needle.
const character = {
    characterSkills: [{ skillHrid: "/skills/tailoring", level: 60 }, { skillHrid: "/skills/milking", level: 60 }],
    equipmentActionTypeBuffsMap: { "/action_types/tailoring": [{ typeHrid: "/buff_types/action_speed", flatBoost: 0.15 }] },
    characterInfo: { labyrinthSkillActionSpeedLevel: 1, labyrinthCriticalRateLevel: 3, labyrinthCombatDamageLevel: 0, labyrinthAttackSpeedLevel: 2 },
    characterSetting: { labyrinthLoadoutTailoring: 1, labyrinthLoadoutMilking: 0 },
    characterLoadoutMap: {
        1: { name: "All Skills", wearableMap: { "/item_locations/tailoring_tool": "713560::/item_locations/inventory::/items/cheese_needle::0" } },
        2: { name: "Tailoring", wearableMap: { "/item_locations/tailoring_tool": "713560::/item_locations/inventory::/items/holy_needle::5" } },
        3: { name: "Ranged", wearableMap: { "/item_locations/main_hand": "713560::/item_locations/inventory::/items/cheese_bow::0" } },
    },
};

check("the automation's loadout per skill", chosenSkillLoadout(character, "tailoring") === "1" && chosenSkillLoadout(character, "milking") === null && chosenSkillLoadout(character, "cooking") === null);

const holy = loadoutSkillBuffs(character.characterLoadoutMap[2], "tailoring", data);
const speed = holy.filter((b) => b.typeHrid === "/buff_types/action_speed").reduce((s, b) => s + b.flatBoost, 0);
check("a loadout's gear as buffs: holy needle +5 = 0.9 + 0.018 × 6", near(speed, 0.9 + 0.018 * 6, 1e-9), speed);
check("a loadout's gear does nothing for another skill", loadoutSkillBuffs(character.characterLoadoutMap[2], "milking", data).length === 0);

const worn = skillingWhoWith(character, data, "tailoring", null, null);
const withHoly = skillingWhoWith(character, data, "tailoring", null, "2");
check("no loadout: what you wear (the game's equipment buffs)", JSON.stringify(worn.buffs[0]) === JSON.stringify(character.equipmentActionTypeBuffsMap["/action_types/tailoring"]));
check("with a loadout: its gear in place of what you wear, the rest kept", withHoly.buffs[0] === withHoly.buffs[0] && withHoly.buffs[0].length === holy.length && withHoly.buffs.length === worn.buffs.length && withHoly.shop.speed === 1);

const roomAt = (who, level) => skillingRoomChance({ skill: "tailoring", level }, who).chance;
check("the holy needle clears harder rooms", roomAt(withHoly, 75) > roomAt(skillingWhoWith(character, data, "tailoring", null, "1"), 75), `${roomAt(withHoly, 75)} vs ${roomAt(skillingWhoWith(character, data, "tailoring", null, "1"), 75)}`);
check("score: higher with the better gear", skillScore("tailoring", withHoly) > skillScore("tailoring", skillingWhoWith(character, data, "tailoring", null, "1")) + 1);

const pick = skillLoadoutPick(character, data, "tailoring", null);
check("pick: All Skills is chosen, Tailoring is the best", pick.chosen.id === "1" && pick.best.id === "2" && pick.best.name === "Tailoring" && pick.better, JSON.stringify({ chosen: pick.chosen.name, best: pick.best.name }));
const same = { ...character, characterSetting: { labyrinthLoadoutTailoring: 2 } };
const kept = skillLoadoutPick(same, data, "tailoring", null);
check("pick: the best one chosen → nothing better", kept.best.id === "2" && !kept.better);
const twin = { ...same, characterLoadoutMap: { ...same.characterLoadoutMap, 4: { name: "Tailoring copy", wearableMap: same.characterLoadoutMap[2].wearableMap } } };
check("pick: a loadout with the same gear is a tie – the chosen stays", skillLoadoutPick(twin, data, "tailoring", null).best.id === "2");
const milk = skillLoadoutPick(character, data, "milking", null);
check("pick: no loadout set and none helps → what you wear", milk.chosen.id === null && !milk.better && milk.best.name === "what you wear now");

// The Labyrinth shop's combat upgrades.
check("shop levels from the character (only those bought)", JSON.stringify(shopCombatLevels(character)) === JSON.stringify({ attackSpeed: 2, critRate: 3 }) && shopCombatLevels({ characterInfo: {} }) === null);
const shopBuffs = shopCombatBuffs({ attackSpeed: 2, critRate: 3, damage: 1, castSpeed: 4 });
const by = (t) => shopBuffs.find((b) => b.typeHrid === t);
check("shop buffs as the game shows them", near(by("/buff_types/critical_rate").flatBoost, 0.03) && near(by("/buff_types/attack_speed").ratioBoost, 0.02) && near(by("/buff_types/damage").ratioBoost, 0.01) && near(by("/buff_types/cast_speed").flatBoost, 0.04) && by("/buff_types/damage").flatBoost === 0, JSON.stringify(shopBuffs));
const crates = chosenCrates({ labyCoffee: "basic", labyFood: "none" }, character);
check("chosen crates carry the shop", crates.coffee === "basic" && crates.food === null && crates.shop.critRate === 3);
check("the Pi (no character) takes the shop from the settings", chosenCrates({ labyCoffee: "none", labyFood: "none", labyShop: { critRate: 3 } }, null).shop.critRate === 3 && !("shop" in chosenCrates({ labyCoffee: "none", labyFood: "none" }, null)));
const fightBuffs = crateBuffs(data, crates);
check("a room fight: the crate's buffs and the shop's", fightBuffs.some((b) => b.uniqueHrid.endsWith("#coffee")) && fightBuffs.some((b) => b.uniqueHrid === "/buff_uniques/labyrinth_shop_critRate"));

const profile = { levels: { stamina: 1, intelligence: 1, attack: 1, melee: 1, defense: 1, ranged: 1, magic: 1 }, equipment: {}, abilities: [], learnedAbilities: {} };
const shopCandidates = improvementCandidates(profile, { abilityDetailMap: {} }, crates).filter((c) => c.kind === "shop");
const crit = shopCandidates.find((c) => c.id === "shop:critRate");
check("improve: one level up of each shop upgrade, at the game's price, simulated as often as the setup now", shopCandidates.length === 4 && crit.crates.shop.critRate === 4 && crit.crates.shop.attackSpeed === 2 && crit.tokens === 40 * 4 && crit.from === 3 && crit.to === 4 && crit.repeat === 4 && /\+1% critical rate \(Labyrinth shop, level 3 → 4, 160 tokens\)/.test(crit.label), crit && crit.label);
const nearMax = improvementCandidates(profile, { abilityDetailMap: {} }, { ...crates, shop: { critRate: 11 } }).find((c) => c.id === "shop:critRate");
const atMax = improvementCandidates(profile, { abilityDetailMap: {} }, { ...crates, shop: { critRate: 12 } }).find((c) => c.id === "shop:critRate");
check("improve: no further than the shop's 12 levels", nearMax.crates.shop.critRate === 12 && nearMax.tokens === 480 && !atMax);

if (failed) {
    console.log(`${failed} failed`);
    process.exit(1);
}
console.log("all passed");
