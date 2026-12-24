// The game's 2026-12-24 patch in the engine and the skilling sums (bundled and run by
// test/patch-2026-12-24-test.mjs), with a piece of that patch's game data over the engine's older copy.
import { readFileSync, readdirSync } from "node:fs";
import { fill } from "../src/data-shim.js";
import { runSim } from "../src/sim-core.js";
import { engineTables, expectedLootPerKill, loadClientData } from "../src/game-data.js";
import { buildProfile, toDTO } from "../src/profile.js";
import { fighter } from "../src/spell-numbers.js";
import { itemSkillBuffs } from "../src/skilling-upgrades.js";
import { xpBonus } from "../src/skilling.js";
import { itemChallengeBuffs, skillingRoomChance, skillingWho } from "../src/labyrinth-skilling.js";
import { tokensForFloor } from "../src/labyrinth-shop.js";
import { successChance } from "../src/guild-trials.js";
import Ability from "../engine/ability";
import CombatSimulator from "../engine/combatSimulator";
import CombatUtilities from "../engine/combatUtilities";
import Monster from "../engine/monster";
import Trigger from "../engine/trigger";
import Zone from "../engine/zone";
import { fixtureCharacter } from "./fixture-character.js";

const [, , dataDir, patchFile] = process.argv;
const clientData = {};
for (const file of readdirSync(dataDir)) clientData[file.replace(".json", "")] = JSON.parse(readFileSync(dataDir + "/" + file, "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
for (const [table, rows] of Object.entries(JSON.parse(readFileSync(patchFile, "utf8")))) Object.assign(clientData[table], rows);
const data = await loadClientData({ localStorageUtil: { getInitClientData: () => clientData } });
fill(engineTables());

let failures = 0;
const check = (name, ok, detail = "") => {
    globalThis.__log((ok ? "PASS " : "FAIL ") + name + (!ok && detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const profile = buildProfile(character, items, data);
const dto = toDTO(profile, data);
const strong = () => {
    const player = fighter(dto);
    for (const s of ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"]) player[s + "Level"] = 200;
    player.reset(0);
    return player;
};
const monsterAt = (hrid, tier = 0) => {
    const m = new Monster(hrid, tier);
    m.reset(0);
    return m;
};

// ---------- difficulty tiers ----------
const fly = clientData.combatMonsterDetailMap["/monsters/sky_dragon"];
const tiers = [0, 1, 2, 3, 4, 5].map((t) => monsterAt("/monsters/sky_dragon", t));
check("XP by tier: ×1 / 1.6 / 2.5 / 3.7 / 5.2 / 7", tiers.every((m, t) => near(m.experience, [1, 1.6, 2.5, 3.7, 5.2, 7][t] * (fly.experience + 5 * t))), tiers.map((m) => m.experience).join());
check("stamina +50% a tier, the other levels +25%", near(tiers[2].staminaLevel, 2 * (fly.combatDetails.staminaLevel + 40)) && near(tiers[2].attackLevel, 1.5 * (fly.combatDetails.attackLevel + 40)));
check("the game's own HP at T0", tiers[0].combatDetails.maxHitpoints === fly.combatDetails.maxHitpoints, `${tiers[0].combatDetails.maxHitpoints} vs ${fly.combatDetails.maxHitpoints}`);
const saved = clientData.combatMonsterDetailMap["/monsters/fly"];
clientData.combatMonsterDetailMap["/monsters/fly"] = { ...saved, dropTable: [{ itemHrid: "/items/coin", dropRate: 0.1, minCount: 10, maxCount: 10 }], rareDropTable: [] };
check("drops +20% a tier", near(expectedLootPerKill("/monsters/fly", 0, {}), 1) && near(expectedLootPerKill("/monsters/fly", 2, {}), 1.4));
clientData.combatMonsterDetailMap["/monsters/fly"] = saved;

// ---------- the first use of a monster's abilities ----------
const left = { normal: [], special: [] };
for (let i = 0; i < 400; i++) {
    for (const a of monsterAt("/monsters/elder_dragon", 5).abilities.filter(Boolean)) left[a.isSpecialAbility ? "special" : "normal"].push((a.lastUsed + a.cooldownDuration) / a.cooldownDuration);
}
const span = (xs) => [Math.min(...xs), Math.max(...xs)];
const [n0, n1] = span(left.normal);
const [s0, s1] = span(left.special);
check("first use after 30–70% of the cooldown", n0 >= 0.299 && n0 < 0.33 && n1 <= 0.701 && n1 > 0.67, `${n0}–${n1}`);
check("auras after 10–40%", s0 >= 0.099 && s0 < 0.13 && s1 <= 0.401 && s1 > 0.37, `${s0}–${s1}`);

// ---------- Overall Resistance and Dragonbreath ----------
const player = strong();
const d = player.combatDetails;
check("Overall Resistance: the average of armor and the three resistances' average", near(d.totalOverallResistance, (d.totalArmor + (d.totalWaterResistance + d.totalNatureResistance + d.totalFireResistance) / 3) / 2));
const breath = new Ability("/abilities/dragonbreath", 1);
const dragon = monsterAt("/monsters/sky_dragon");
const mean = (source, target, effect, n = 20000) => {
    let sum = 0;
    for (let i = 0; i < n; i++) {
        source.combatDetails.currentHitpoints = target.combatDetails.currentHitpoints = 1e9;
        sum += CombatUtilities.processAttack(source, target, effect).damageDone;
    }
    return sum / n;
};
const plainBreath = mean(dragon, player, breath.abilityEffects[0]);
player.addBuff({ uniqueHrid: "/buff_uniques/dragon_scale_coffee", typeHrid: "/buff_types/dragonbreath_resistance", ratioBoost: 0, flatBoost: 400, duration: 1e18 }, 0);
const coffeeBreath = mean(dragon, player, breath.abilityEffects[0]);
const wanted = (100 + d.totalOverallResistance) / (500 + d.totalOverallResistance);
check("Dragonbreath hits, and Dragon Scale Coffee's 400 resistance cuts it", plainBreath > 0 && near(coffeeBreath / plainBreath, wanted, 0.04), `${coffeeBreath / plainBreath} vs ${wanted}`);
const trigger = new Trigger("/combat_trigger_dependencies/targeted_enemy", "/combat_trigger_conditions/charging_status", "/combat_trigger_comparators/is_active", 0);
dragon.isCharging = true;
const on = trigger.isActive(player, dragon, [player], [dragon], 0);
dragon.clearCCs();
check("the Charging Status trigger", on === true && trigger.isActive(player, dragon, [player], [dragon], 0) === false);

const slasher = { ...dto, staminaLevel: 400, defenseLevel: 400, attackLevel: 400, meleeLevel: 400, equipment: { ...dto.equipment, "/equipment_types/main_hand": null, "/equipment_types/two_hand": { hrid: "/items/taurus_slasher", enhancementLevel: 10 } } };
const planet = await runSim({ player: slasher, zoneHrid: "/actions/combat/dragon_planet", tier: 0, hours: 2, seed: 3, extraBuffs: [] });
check("fights on the Dragon Planet are simulated (the new combat style and damage type known)", planet.hours > 0 && (planet.deaths > 0 || Object.keys(planet.kills).length > 0), JSON.stringify([planet.hours, planet.kills, planet.deaths]));

// A stun during the charge: no breath, its cooldown spent.
{
    const sim = new CombatSimulator([strong()], new Zone("/actions/combat/dragon_planet", 0), null, {});
    const enemy = monsterAt("/monsters/sky_dragon");
    sim.enemies = [enemy];
    enemy.abilities = [breath];
    breath.lastUsed = Number.MIN_SAFE_INTEGER;
    sim.simulationTime = 1e9;
    sim.addNextAttackEvent(enemy);
    check("a charge starts: charging, the cooldown running", enemy.isCharging && breath.lastUsed === 1e9);
}

// ---------- Shield Bash and Provoke ----------
{
    const me = strong();
    const enemy = monsterAt("/monsters/sky_dragon");
    const sim = new CombatSimulator([me], new Zone("/actions/combat/dragon_planet", 0), null, {});
    sim.enemies = [enemy];
    const bash = new Ability("/abilities/shield_bash", 1);
    sim.simulationTime = 0;
    const armor = me.combatDetails.totalArmor;
    let hit = 0;
    let right = true;
    for (let i = 0; i < 60; i++) {
        me.clearBuffs();
        me.lastDamageDone = 0;
        enemy.combatDetails.currentHitpoints = enemy.combatDetails.maxHitpoints;
        for (const effect of bash.abilityEffects) effect.effectType.endsWith("damage") ? sim.processAbilityDamageEffect(me, bash, effect) : sim.processAbilityBuffEffect(me, bash, effect);
        if (me.lastDamageDone > 0) hit++;
        if (!near(me.combatDetails.totalArmor, armor + 0.2 * me.lastDamageDone, 1e-6)) right = false;
    }
    check("Shield Bash: armor +20% of the damage done, nothing on a miss", hit > 0 && right, `${hit} hits`);
    me.clearBuffs();
    const before = enemy.combatDetails.totalArmor;
    sim.processExpose(enemy, me);
    const unprovoked = enemy.combatDetails.totalArmor;
    for (const effect of new Ability("/abilities/provoke", 1).abilityEffects) sim.processAbilityBuffEffect(me, bash, effect);
    sim.processExpose(enemy, me);
    const base = 0.2 * enemy.combatDetails.defenseLevel + enemy.combatDetails.combatStats.armor;
    check("Provoke: whoever attacks loses 4% armor per 100 Overall Resistance", unprovoked === before && near(enemy.combatDetails.totalArmor, before - base * Math.min(0.5, (0.04 * me.combatDetails.totalOverallResistance) / 100), 1e-6));
    sim.simulationTime = 7e9;
    enemy.removeExpiredBuffs(7e9);
    check("… and has it back after 6 s", near(enemy.combatDetails.totalArmor, before, 1e-6));
    me.combatDetails.currentHitpoints = 10;
    sim.parryHeal(me);
    check("Parry heals 100 HP", me.combatDetails.currentHitpoints === 110);
}

// ---------- Mayhem and Pierce against the last enemy, Finisher ----------
{
    const me = strong();
    const enemy = monsterAt("/monsters/sky_dragon");
    const auto = (last, hp = 1) => {
        let sum = 0;
        for (let i = 0; i < 60000; i++) {
            enemy.combatDetails.maxHitpoints = 1e9;
            enemy.combatDetails.currentHitpoints = 1e9 * hp;
            sum += CombatUtilities.processAttack(me, enemy, null, last).damageDone;
        }
        return sum / 60000;
    };
    const plain = auto(false);
    check("no bonus without such a weapon", near(auto(true), plain, 0.03));
    me.combatDetails.combatStats.mayhem = 0.8;
    check("Mayhem: 5% more against the last enemy", near(auto(true) / plain, 1.05, 0.03));
    me.combatDetails.combatStats.mayhem = 0;
    me.combatDetails.combatStats.finisher = 0.3;
    check("Finisher: 30% more under half HP, nothing above", near(auto(false, 0.4) / plain, 1.3, 0.03) && near(auto(false, 0.6) / plain, 1, 0.03));
}

// ---------- skilling ----------
const bottoms = itemSkillBuffs("/items/foragers_bottoms", 0, "foraging", data).buffs;
const share = (buffs) => (type) => buffs.filter((b) => b.typeHrid === type).reduce((s, b) => s + (b.flatBoost || 0) + (b.ratioBoost || 0), 0);
check("a skill's own XP bonus multiplies with Wisdom", near(xpBonus(share([...bottoms, { typeHrid: "/buff_types/wisdom", flatBoost: 0.4 }])), 1.4 * 1.04 - 1));
const shears = itemChallengeBuffs("/items/holy_shears", 0, "foraging", data);
const room = { skill: "foraging", level: 100 };
check("Labyrinth: 70% a try at an equal level, a Holy tool +12% of it, 5% at least", near(skillingRoomChance(room, { level: 100 }).success, 0.7) && near(skillingRoomChance(room, { level: 100, buffs: [shears] }).success, 0.7 * 1.12) && near(skillingRoomChance(room, { level: 1 }).success, 0.05));
const worn = skillingWho({ characterSkills: [{ skillHrid: "/skills/foraging", level: 100 }], noncombatStats: { foragingChallengeSuccess: 0.12, milkingChallengeSuccess: 0.1, skillingChallengeSuccess: 0.02 } }, data, "foraging", null);
check("what you wear: the game's sum of your stats, the skill's own and all skills'", near(skillingRoomChance(room, worn).success, 0.7 * 1.14));
check("another skill's tool gives nothing", itemChallengeBuffs("/items/holy_shears", 0, "milking", data).length === 0);
check("floor tokens: 25 on 5, 125 on 10, 350 on 15", [5, 10, 15].map(tokensForFloor).join() === "25,125,350");
check("guild trial: Challenge Success adds to the chance", near(successChance(105, 100, 0.1) - successChance(105, 100), 0.08));

if (failures) {
    globalThis.__log(`${failures} check(s) failed`);
    process.exit(1);
}
globalThis.__log("All checks passed");
