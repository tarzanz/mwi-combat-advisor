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
import { beltGives, fillSlots, loadoutTalismans, talismanStats, wornTalismans } from "../src/talismans.js";
import { analyzeTalismans, gearCandidates, rateTalismans } from "../src/analysis.js";
import { applyLoadout } from "../src/profile.js";
import { actionYield, evaluateAction, skillingCharacter } from "../src/skilling.js";
import { makeCosts } from "../src/make-cost.js";
import { buildTrain } from "../src/plan-train.js";
import { loadoutSkillBuffs } from "../src/labyrinth-skill-loadouts.js";
import { trialGear } from "../src/guild-trials.js";
import { fixtureCharacter } from "./fixture-character.js";

const [, , dataDir, patchFile] = process.argv;
const clientData = {};
for (const file of readdirSync(dataDir)) clientData[file.replace(".json", "")] = JSON.parse(readFileSync(dataDir + "/" + file, "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
for (const [table, rows] of Object.entries(JSON.parse(readFileSync(patchFile, "utf8")))) Object.assign((clientData[table] ||= {}), rows);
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

// ---------- talismans and belts ----------
const M = "/talisman_modifiers/";
const belt = { hrid: "/items/talisman_belt", enhancementLevel: 0 };
const talisman = (id, slotIndex, type, ...mods) => ({ id, slotIndex, talismanTypeHrid: "/talisman_types/" + type, modifiers: mods.map(([hrid, grade]) => ({ hrid: M + hrid, grade })) });
const owned = [talisman(1, 1, "combat", ["magic_damage", 3], ["smite", 2]), talisman(2, 0, "combat", ["magic_damage", 1], ["smite", 6]), talisman(3, 0, "skilling", ["foraging_efficiency", 2], ["skilling_challenge_success", 1])];
check("a belt: slots and power, more with its +level", beltGives(belt, data).slots === 1 && near(beltGives(belt, data).power, 0.1) && beltGives({ ...belt, enhancementLevel: 10 }, data).power > 0.12 && beltGives(null, data).slots === 0);
const one = talismanStats(wornTalismans(owned), belt, data);
check("one talisman: G3 magic damage 6% and G2 Smite 3%, +10% by the belt", near(one.magicDamage, 0.06 * 1.1) && near(one.smite, 0.03 * 1.1), JSON.stringify(one));
check("no belt, no bonus; slot 2 needs a belt with two", !Object.keys(talismanStats(wornTalismans(owned), null, data)).length && !Object.keys(talismanStats([{ ...wornTalismans(owned)[0], slotIndex: 2 }], belt, data)).length);
const dragonBelt = { hrid: "/items/dragon_belt", enhancementLevel: 0 };
const two = talismanStats(fillSlots(wornTalismans(owned), wornTalismans([{ ...owned[1], slotIndex: 2 }]), 2), dragonBelt, data);
check("two talismans: the same modifier adds up, of a unique one only the best counts", near(two.magicDamage, (0.06 + 0.03) * 1.15), JSON.stringify(two));
check("… Smite G6 alone", near(two.smite, 0.08 * 1.15), JSON.stringify(two));

const withTalismans = { ...character, characterTalismans: owned, characterItems: [...character.characterItems, { hash: "belt", itemHrid: "/items/talisman_belt", itemLocationHrid: "/item_locations/belt", enhancementLevel: 0, count: 1 }] };
const talItems = new Map(withTalismans.characterItems.map((i) => ["h:" + i.hash, i]));
const talProfile = buildProfile(withTalismans, talItems, data);
const talDto = toDTO(talProfile, data);
check("the profile wears the belt and its talisman; the simulation gets the sum", talProfile.equipment.belt?.hrid === "/items/talisman_belt" && near(talDto.talismanStats.magicDamage, 0.066) && dto.talismanStats === undefined);
const talPlayer = fighter(talDto);
check("in the engine: the stats added to the gear's", near(talPlayer.combatDetails.combatStats.magicDamage, fighter(dto).combatDetails.combatStats.magicDamage + 0.066) && near(talPlayer.combatDetails.combatStats.smite, 0.033));
const loadout = { name: "L", actionTypeHrid: "/action_types/combat", wearableMap: { "/item_locations/belt": "1::/item_locations/belt::/items/talisman_belt::0" }, talismanIdMap: { 1: 2 } };
check("a loadout's own talisman", near(toDTO(applyLoadout(talProfile, loadout, talItems, data), data).talismanStats.smite, 0.088) && loadoutTalismans({ talismanIdMap: { 1: 99 } }, owned).length === 0);
talProfile.totalLevel = 1300;
const oldAsk = clientData.itemDetailMap["/items/dragon_belt"];
talProfile.inventory.push({ hrid: "/items/dragon_belt", enhancementLevel: 0, count: 1 });
const beltTry = gearCandidates(talProfile, { budget: 0 }).find((c) => c.hrid === "/items/dragon_belt");
check("a better belt is tried with your other talisman in its new slot", !!oldAsk && beltTry?.profile.talismans.length === 2, JSON.stringify(beltTry?.profile.talismans));
profile.inventory.push({ hrid: "/items/dragon_belt", enhancementLevel: 0, count: 1 });
check("no belt tried without talismans", !gearCandidates({ ...profile, totalLevel: 1300 }, { budget: 0 }).some((c) => c.slot === "belt"));

// Unique modifiers in the engine.
{
    const me = strong();
    const enemy = monsterAt("/monsters/sky_dragon");
    const stats = me.combatDetails.combatStats;
    const auto = () => {
        let sum = 0;
        for (let i = 0; i < 60000; i++) {
            enemy.combatDetails.maxHitpoints = 1e9;
            enemy.combatDetails.currentHitpoints = 1e9;
            sum += CombatUtilities.processAttack(me, enemy).damageDone;
        }
        return sum / 60000;
    };
    const plain = auto();
    stats.smite = 0.5;
    check("Smite: all of it on a monster past 10,000 HP", near(auto() / plain, 1.5, 0.03));
    stats.smite = 0;
    stats.consistency = 0.5;
    const steady = auto();
    check("Consistency: autos roll from half their maximum", steady > plain * 1.2 && steady < plain * 1.6, `${steady / plain}`);
    stats.consistency = 0;
    stats.criticalRate = 1;
    const crits = auto();
    stats.shatter = 1;
    check("Shatter: crits pierce armor", auto() > crits * 1.1);
    stats.criticalRate = stats.shatter = 0;
    stats.overkill = 0.5;
    me.overkillPool = 0;
    let stored = 0;
    for (let i = 0; i < 200 && !stored; i++) {
        enemy.combatDetails.currentHitpoints = 1;
        CombatUtilities.processAttack(me, enemy);
        stored = me.overkillPool;
    }
    enemy.combatDetails.currentHitpoints = 1e9;
    let next = 0;
    while (!next) next = CombatUtilities.processAttack(me, enemy).damageDone;
    check("Overkill: stored on a kill, spent on the next hit", stored > 0 && next > stored && me.overkillPool === 0, `${stored}, ${next}`);
    stats.overkill = 0;

    const sim = new CombatSimulator([me], new Zone("/actions/combat/dragon_planet", 0), null, {});
    sim.enemies = [enemy];
    sim.simulationTime = 0;
    const armor = me.combatDetails.totalArmor;
    stats.fortify = 0.04;
    for (let i = 0; i < 5; i++) {
        sim.processFortify(me);
        me.combatDetails.combatStats.fortify = 0.04; // the stats are worked out anew with each buff
    }
    check("Fortify: three stacks at most", near(me.combatDetails.totalArmor, armor * 1.12, 1e-6), `${me.combatDetails.totalArmor / armor}`);
    const fire = new Ability("/abilities/fireball", 1);
    const echo = sim.echoOf(fire.abilityEffects[0]);
    check("Echo: half the damage, nothing on top", near(echo.damageRatio, fire.abilityEffects[0].damageRatio / 2) && echo.damageOverTimeRatio === 0 && echo.isEcho);
}
const echoing = await runSim({ player: { ...dto, talismanStats: { echo: 1, overkill: 0.4, fortify: 0.04 } }, zoneHrid: "/actions/combat/swamp_planet", tier: 0, hours: 2, seed: 5, extraBuffs: [] });
const silent = await runSim({ player: dto, zoneHrid: "/actions/combat/swamp_planet", tier: 0, hours: 2, seed: 5, extraBuffs: [] });
check("a fight with Echo every cast: more XP", echoing.xpTotal > silent.xpTotal * 1.1, `${echoing.xpTotal} vs ${silent.xpTotal}`);

// The 🔮 table.
{
    const pool = { runAll: async (jobs) => { const out = []; for (const j of jobs) out.push(await runSim(j)); return out; } };
    const raw = await analyzeTalismans(pool, profile, { zoneHrid: "/actions/combat/swamp_planet", tier: 0 }, { seeds: 1, hours: 1 });
    const rated = rateTalismans(raw, { goldWeight: 0 });
    const names = rated.rows.map((m) => m.name);
    check("🔮 a mage's modifiers: magic ones in, melee and ranged damage out, best first", names.includes("Magic Damage") && !names.includes("Melee Damage") && !names.includes("Ranged Damage") && rated.rows.every((m, i) => i === 0 || m.delta <= rated.rows[i - 1].delta) && near(raw.power, 0.1), names.join());
    check("🔮 the chances of all combat modifiers sum to at most one", rated.rows.reduce((s, m) => s + m.chance, 0) < 1 && Number.isFinite(rated.mean));
}

// Skilling talismans.
{
    const skilling = { name: "S", wearableMap: { "/item_locations/belt": "1::/item_locations/belt::/items/talisman_belt::0" }, talismanIdMap: { 1: 3 } };
    const sums = share(loadoutSkillBuffs(skilling, "foraging", data, owned));
    check("a skilling loadout's talisman: efficiency and Challenge Success", near(sums("/buff_types/efficiency"), 0.033) && near(sums("/buff_types/challenge_success"), 0.011));
    check("a guild trial's gear counts it too", near(trialGear({ belt }, {}, "foraging", data, [{ ...wornTalismans([{ ...owned[2], slotIndex: 1 }])[0] }]).efficiency, 0.033));
    const market = { buy: () => 1, sell: (hrid) => ({ price: hrid === "/items/coin" ? 1 : 10, sold: undefined }) };
    const gather = Object.values(data.actionDetailMap).find((a) => a.hrid === "/actions/foraging/cotton") || Object.values(data.actionDetailMap).find((a) => a.type === "/action_types/foraging" && a.dropTable);
    const craft = Object.values(data.actionDetailMap).find((a) => a.type === "/action_types/cheesesmithing" && a.outputItems?.length && a.levelRequirement.level === 1);
    const who = (type, buffs) => ({ levels: { "/skills/foraging": 100, "/skills/cheesesmithing": 100 }, buffs: { [type]: buffs }, drinks: {}, concentration: 1 });
    const f0 = evaluateAction(gather, who(gather.type, []), data, market, []);
    const f1 = evaluateAction(gather, who(gather.type, [{ typeHrid: "/buff_types/abundance", flatBoost: 0.04 }, { typeHrid: "/buff_types/epiphany", flatBoost: 0.04 }]), data, market, []);
    check("Abundance 4%: 8% more gathered; Epiphany 4%: 4% more XP", near(f1.outputs[0].count / f0.outputs[0].count, 1.08) && near(f1.xpPerAction / f0.xpPerAction, 1.04));
    const c1 = evaluateAction(craft, who(craft.type, [{ typeHrid: "/buff_types/prosperity", flatBoost: 0.1 }]), data, market, []);
    const coins = c1.outputs.find((o) => o.itemHrid === "/items/coin");
    check("Prosperity: the products' vendor value now and then", near(coins?.count, 0.1 * craft.outputItems[0].count * data.itemDetailMap[craft.outputItems[0].itemHrid].sellPrice), JSON.stringify(coins));
}

// ---------- a rare drop of the product itself, and the Labyrinth's scrolls ----------
{
    const FIBER = "/items/ethereal_fiber";
    const TYPE = "/action_types/foraging";
    const forage = data.actionDetailMap["/actions/foraging/ethereal_radiant_fiber"];
    const who = { levels: { "/skills/foraging": 106 }, buffs: { [TYPE]: [{ typeHrid: "/buff_types/gathering", flatBoost: 0.5 }, { typeHrid: "/buff_types/rare_find", flatBoost: 0.2 }] }, drinks: {}, slots: {}, concentration: 1 };
    const market = { buy: () => 100, sell: () => ({ price: 90, sold: undefined }) };
    const fibers = evaluateAction(forage, who, data, market, []).outputs.filter((o) => o.itemHrid === FIBER);
    check("Ethereal Fiber: 10% × 1.5 as a drop and 5% × 1.2 as a rare one, together as the product", fibers.length === 1 && fibers[0].kind === "product" && near(fibers[0].count, 0.15 + 0.06), JSON.stringify(fibers));
    check("Make counts both", near(makeCosts(who, data, market, { policy: () => "make" })(FIBER).make.perAction, 0.21));
    const y = actionYield(forage, FIBER, who, data, []);
    const train = (rare) => buildTrain({ goals: [{ kind: "item", hrid: FIBER, target: 1000 }], policies: new Map() }, data, { owned: new Map(), skills: { "/skills/foraging": 106 }, yields: () => ({ ...y, rare }) }).gather.find((g) => g.itemHrid === FIBER);
    check("the train gathers fewer times for it", near(y.rare, 0.06) && train(y.rare).count < train(0).count * 0.8 && train(y.rare).count >= 1000 / 0.21, `${train(y.rare).count} vs ${train(0).count}`);
    const scrolled = { ...character, equipmentActionTypeBuffsMap: { [TYPE]: [{ typeHrid: "/buff_types/efficiency", flatBoost: 0.1 }] }, personalActionTypeBuffsMap: { [TYPE]: [{ typeHrid: "/buff_types/efficiency", flatBoost: 0.14 }] } };
    const efficiency = (options) => skillingCharacter(scrolled, items, data, options).buffs[TYPE].reduce((sum, b) => sum + b.flatBoost, 0);
    check("scrolls: left out of plans, counted for a running job's time", near(efficiency(), 0.1) && near(efficiency({ scrolls: true }), 0.24));
}

if (failures) {
    globalThis.__log(`${failures} check(s) failed`);
    process.exit(1);
}
globalThis.__log("All checks passed");
