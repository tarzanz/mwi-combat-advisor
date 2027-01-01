// The actual advice: which zone to fight in and which purchases help most.

import { itemRoles } from "./market-filter.js";
import { askPrice, combatZones, expectedLootPerKill, getClientData, marketBids, marketEntry, marketListings, sellValue } from "./game-data.js";
import { confidenceGreater, confidenceOneRun } from "./stats.js";
import { COMBAT_SKILLS, GEAR_TYPES, battleAbilityOrder, cloneProfile, equip, meetsRequirements, sameKind, slotCounts, styleOfItem, toDTO, weaponOf, weaponStyle } from "./profile.js";
import { experienceOf, levelsPerHour } from "./levels.js";
import { resaleValue } from "./skilling-upgrades.js";
import { MAX_TARGET } from "./enhancing.js";
import { runCached } from "./sim-cache.js";
import { FIRST_BELT, NEW_ROLL_OF_G6, beltGives, combatModifiers, fillSlots } from "./talismans.js";
import { mergeTelemetry, triggerChanges } from "./triggers.js";

// Many short runs (each with its own random seed) rather than a few long ones: the
// same total time, but the spread between runs tells how sure a result is.
export const ACCURACY = {
    fast: { label: "Fast", hours: 1, seeds: 3 },
    normal: { label: "Normal", hours: 2, seeds: 4 },
    thorough: { label: "Thorough", hours: 4, seeds: 6 },
};

// A suggestion goes on the shopping list only if we are this sure it is an improvement.
export const CONFIDENCE_LEVEL = 0.9;
// Uncertain suggestions get extra runs, up to this many times the normal number of seeds.
const MAX_SEED_FACTOR = 3;
// Rounds of extra runs done by themselves (a backstop: the ceiling of runs ends them sooner).
const AUTO_REFINE_ROUNDS = 8;
// Every suggestion is compared with the current setup, so that one gets extra runs up front.
const BASE_SEED_FACTOR = 3;
const MAX_REFINED = 40;
// With many suggestions tested at once, some useless ones pass 90% by luck. Everything
// promising below 99% gets fresh runs, so lucky ones fall back before they are trusted.
const REFINE_BELOW = 0.99;
// A healer's (and a trial's) changes get more runs only when they look like at least this much: the
// ones around ±0 – most of them – were run up to 18 times to tell +0.5 % from −0.5 %, which is
// worth nothing (60 % of a trial analysis's time on the Pi).
const MIN_REFINE_GAIN = 0.02;
const minRefineGain = (raw) => (raw.role === "trial" || raw.role === "healer" ? MIN_REFINE_GAIN : 0);

const seedFor = (index) => (Math.imul(index + 1, 2654435761) >>> 1) || 1;

// How much a purchase must give back: % more XP/h per 1M coins spent.
export const SPENDING = {
    frugal: { label: "Frugal", minPctPerMillion: 10 },
    balanced: { label: "Balanced", minPctPerMillion: 3 },
    all: { label: "All in", minPctPerMillion: 0 },
};

// Offensive stats that only help one style; a piece whose only bonuses belong
// to other styles isn't worth simulating. Defensive stats help everyone.
const STYLE_STATS = {
    melee: ["stabAccuracy", "slashAccuracy", "smashAccuracy", "stabDamage", "slashDamage", "smashDamage", "meleeExperience", "defensiveDamage"],
    ranged: ["rangedAccuracy", "rangedDamage", "rangedExperience"],
    magic: ["magicAccuracy", "magicDamage", "magicExperience"],
};
const PHYSICAL_STATS = ["physicalAmplify", "armorPenetration"];

function offStyleStats(style) {
    const own = new Set([...STYLE_STATS[style], ...(style === "magic" ? [] : PHYSICAL_STATS)]);
    return new Set([...Object.values(STYLE_STATS).flat(), ...PHYSICAL_STATS].filter((stat) => !own.has(stat)));
}

// ---------- the goal: a mix of XP and gold ----------
//
// XP/h and profit/h (loot minus food/drink cost) are both measured against a
// reference – the current setup, or the best zone – so 0.01 always means "1% of
// the reference". goldWeight 0 = only XP counts, 1 = only profit counts.
// Running costs are inside profit, so expensive drinks lose value as gold
// weight goes up without any special handling.

const MIN_GOLD_REF = 1000; // coins/h; keeps tiny loot values from blowing up the scale

// Combat XP/h, or with "count levels" the total levels it gives an hour.
export function xpValue(result, settings) {
    return settings?.countLevels && result.levels !== null && result.levels !== undefined ? result.levels : result.xpTotal;
}

// settings.role "healer": what counts is the HP your heals put into your party (result.healing,
// with job mates – sim-core.js), as a part of the reference's.
export const isHealer = (settings) => settings?.role === "healer";
// settings.role "trial": a guild combat trial (zone.trial, sim-core.js runTrialSim) – what counts is
// the HP your heals put into the others in a whole trial (how far it gets is shown, not ranked). Not
// per second: a healer without a heal for itself falls sooner, and the shorter fight made that look
// better (2027-01-01: Nature's Veil for Heal +16 % a second, −15 % healed).
export const isTrial = (settings) => settings?.role === "trial";
const MIN_TRIAL_REF = 10; // HP a trial
const MIN_HEAL_REF = 100; // HP/h; a setup that heals nothing yet still has a scale

export function makeGoal(settings, reference) {
    return {
        ...(isHealer(settings) ? { healer: true, healRef: Math.max(MIN_HEAL_REF, reference.healing || 0) } : {}),
        ...(isTrial(settings) ? { trial: true, trialRef: Math.max(MIN_TRIAL_REF, reference.trial || 0) } : {}),
        countLevels: !!settings.countLevels,
        gold: Math.min(1, Math.max(0, Number(settings.goldWeight) || 0)),
        xpRef: Math.max(settings.countLevels ? 1e-6 : 1, reference.xp),
        goldRef: Math.max(MIN_GOLD_REF, reference.gold),
    };
}

export function score(result, goal) {
    if (goal.healer) return (result.healing || 0) / goal.healRef;
    if (goal.trial) return (result.trial?.healing || 0) / goal.trialRef;
    return ((1 - goal.gold) * xpValue(result, goal)) / goal.xpRef + (goal.gold * result.profit) / goal.goldRef;
}

// Deaths are fine: a death costs 150 s of waiting, which XP/h, levels and profit
// already count – a zone or an upgrade where you die now and then is judged by
// what it gives, like any other.

// Zones are compared against the best zone on each axis.
export function zoneGoal(zoneResults, settings) {
    const pool = zoneResults;
    return makeGoal(settings, {
        xp: Math.max(...pool.map((z) => xpValue(z.result, settings))),
        gold: Math.max(...pool.map((z) => z.result.loot)),
    });
}

function consumableCost(result) {
    let cost = 0;
    for (const [hrid, perHour] of Object.entries(result.consumables)) cost += perHour * (askPrice(hrid) ?? sellValue(hrid));
    return cost;
}

function lootValue(result, tier) {
    let value = 0;
    for (const [monster, perHour] of Object.entries(result.kills)) value += perHour * expectedLootPerKill(monster, tier, result);
    return value;
}

function average(results) {
    const n = results.length;
    const mean = (pick) => results.reduce((sum, r) => sum + pick(r), 0) / n;
    const meanMap = (pick) => {
        const out = {};
        for (const r of results) for (const [k, v] of Object.entries(pick(r))) out[k] = (out[k] || 0) + v / n;
        return out;
    };
    return {
        ...results[0],
        xp: meanMap((r) => r.xp),
        xpTotal: mean((r) => r.xpTotal),
        deaths: mean((r) => r.deaths),
        encounters: mean((r) => r.encounters),
        kills: meanMap((r) => r.kills),
        consumables: meanMap((r) => r.consumables),
        manaUsed: meanMap((r) => r.manaUsed),
        ...(results[0].healing !== undefined ? { healing: mean((r) => r.healing || 0), partyDeaths: mean((r) => r.partyDeaths || 0), partyXp: mean((r) => r.partyXp || 0) } : {}),
        ...(results[0].trial ? { trial: Object.fromEntries(Object.keys(results[0].trial).map((k) => [k, mean((r) => r.trial?.[k] || 0)])) } : {}),
    };
}

// The engine spawns the next encounter 3 s after the last one dies, so no setup can
// have more than 1200 encounters per hour. Close to that, you kill faster than
// monsters appear and more damage barely helps – a harder zone or tier does.
const ENEMY_RESPAWN_SECONDS = 3;
export const MAX_ENCOUNTERS_PER_HOUR = 3600 / ENEMY_RESPAWN_SECONDS;

export function isSpawnCapped(result) {
    return result.encounters >= 0.85 * MAX_ENCOUNTERS_PER_HOUR;
}

// Levels an hour the XP gives, from where each combat skill is now (null without the level table).
function combatLevelsPerHour(result, profile) {
    const table = getClientData()?.levelExperienceTable;
    if (!Array.isArray(table) || !profile) return null;
    const skills = {};
    for (const [skill, level] of Object.entries(profile.levels)) skills[skill] = { level, xp: profile.allExperience?.["/skills/" + skill] ?? null };
    return levelsPerHour(table, skills, result.xp);
}

function enrich(result, tier, profile) {
    const loot = lootValue(result, tier);
    const cost = consumableCost(result);
    return { ...result, loot, cost, profit: loot - cost, levels: combatLevelsPerHour(result, profile), killsTotal: Object.values(result.kills).reduce((a, b) => a + b, 0) };
}

// Simulates each { profile, seeds } item; every run is tagged with its seed index.
// Runs of different setups are compared as independent samples: the random streams
// part ways within a few attacks, so pairing by seed would only share one run's luck
// (say, a rare death in the base) with every suggestion.
// An item may ask for the runs to be measured (telemetry: true – the measurements go to
// item.telemetryOut, one per run). Runs done before come from the cache (sim-cache.js).
async function simulateRuns(pool, items, zone, hours, onProgress) {
    const data = getClientData();
    const jobs = [];
    for (const item of items) {
        const player = toDTO(item.profile, data);
        for (const seed of item.seeds) {
            // zone.mates: a healer's party (the rest of it, as DTOs) – it fights along in every run.
            const job = { player, zoneHrid: zone.zoneHrid, tier: zone.tier, hours, seed: seedFor(seed), extraBuffs: item.profile.extraBuffs, ...(zone.mates?.length ? { mates: zone.mates } : {}), ...(zone.trial ? { trial: zone.trial } : {}), ...(zone.task ? { task: zone.task } : {}) };
            jobs.push(item.telemetry ? { ...job, telemetry: true } : job);
        }
    }
    const results = await runCached(pool, jobs, onProgress);
    let next = 0;
    return items.map((item) =>
        item.seeds.map((seed) => {
            const { telemetry, ...result } = results[next++];
            if (item.telemetry) (item.telemetryOut ||= []).push(telemetry);
            return { ...enrich(result, zone.tier, item.profile), seed };
        })
    );
}

const summarize = (runs, tier, profile) => enrich(average(runs), tier, profile);

// What each combat modifier of a talisman would give you in a zone: its G6 stats (the grades below are
// parts of it: G1 a quarter) on top of what you have, with your belt's power or a plain Talisman
// Belt's. Returns { base, zone, power, rows: [{ hrid, name, unique, chance, result, runs }] }.
export async function analyzeTalismans(pool, profile, zone, settings, onProgress) {
    const data = getClientData();
    const belt = profile.equipment.belt || { hrid: FIRST_BELT, enhancementLevel: 0 };
    const { power } = beltGives(belt, data);
    const offStyle = offStyleStats(weaponStyle(profile, data));
    const all = combatModifiers(data, 6, power);
    const rows = all.filter((m) => Object.keys(m.stats).some((stat) => !offStyle.has(stat)));
    const variants = rows.map((m) => ({ ...m, profile: { ...profile, extraStats: m.stats } }));
    const seeds = (n) => Array.from({ length: n }, (_, i) => i);
    const items = [{ profile, seeds: seeds(settings.seeds * BASE_SEED_FACTOR) }, ...variants.map((v) => ({ profile: v.profile, seeds: seeds(settings.seeds) }))];
    const runs = await simulateRuns(pool, items, zone, settings.hours, onProgress);
    return {
        zone,
        belt,
        power,
        countLevels: !!settings.countLevels,
        base: summarize(runs[0], zone.tier, profile),
        baseRuns: runs[0],
        // The other styles' modifiers can be rolled too and give nothing.
        rows: variants.map(({ profile: p, ...m }, i) => ({ ...m, result: summarize(runs[i + 1], zone.tier, p), runs: runs[i + 1] })),
    };
}

// The table for the focus chosen: gain (a share, as an upgrade's) at G6, its confidence; mean: what a
// new talisman's one random modifier (G1–G3) gives on average.
export function rateTalismans(raw, settings) {
    const goal = makeGoal(settings, { xp: xpValue(raw.base, settings), gold: raw.base.loot });
    const base = score(raw.base, goal);
    const baseScores = raw.baseRuns.map((r) => score(r, goal));
    const rows = raw.rows
        .map((m) => ({
            ...m,
            delta: score(m.result, goal) - base,
            profitDelta: m.result.profit - raw.base.profit,
            confidence: (m.runs.length < 2 ? confidenceOneRun(score(m.runs[0], goal), baseScores) : confidenceGreater(m.runs.map((r) => score(r, goal)), baseScores)) ?? 0.5,
        }))
        .sort((a, b) => b.delta - a.delta);
    return { ...raw, goal, rows, mean: rows.reduce((sum, m) => sum + m.chance * m.delta, 0) * NEW_ROLL_OF_G6 };
}

export async function simulateVariants(pool, variants, zone, settings, onProgress) {
    const seeds = Array.from({ length: settings.seeds }, (_, i) => i);
    const runs = await simulateRuns(pool, variants.map((v) => ({ profile: v.profile, seeds })), zone, settings.hours, onProgress);
    return variants.map((variant, i) => ({ ...variant, result: summarize(runs[i], zone.tier, variant.profile), runs: runs[i] }));
}

// settings.zones: only these [{ zoneHrid, tier }] (the combat plan's later looks), else every zone up to maxTier.
export async function analyzeZones(pool, profile, settings, onProgress) {
    const variants = [];
    if (settings.zones) for (const zone of settings.zones) variants.push({ zone: { zoneHrid: zone.zoneHrid, tier: zone.tier } });
    else {
        for (const zone of combatZones()) {
            for (let tier = 0; tier <= Math.min(settings.maxTier, zone.maxDifficulty ?? 0); tier++) {
                variants.push({ zone: { zoneHrid: zone.hrid, tier } });
            }
        }
    }
    const data = getClientData();
    const player = toDTO(profile, data);
    const hours = Math.max(1, settings.hours / 2);
    const jobs = variants.map((v) => ({ player, zoneHrid: v.zone.zoneHrid, tier: v.zone.tier, hours, seed: seedFor(0), extraBuffs: profile.extraBuffs }));
    const results = await runCached(pool, jobs, onProgress);
    return variants.map((v, i) => ({ ...v, result: enrich(results[i], v.zone.tier, profile) }));
}

// Group fights: every zone a party fits (not the dungeons) and tier up to maxTier, for each party
// size in sizes, with a party of copies of you – what your share of the XP and loot comes to
// (sim-core.js). As analyzeZones: one seed, half the hours. Returns [{ zone, size, result }].
export async function analyzePartyZones(pool, profile, settings, sizes, onProgress) {
    const variants = [];
    for (const zone of combatZones()) {
        if ((zone.maxPartySize || 1) < 2) continue;
        for (const size of sizes) {
            if (size > zone.maxPartySize) continue;
            for (let tier = 0; tier <= Math.min(settings.maxTier, zone.maxDifficulty ?? 0); tier++) variants.push({ zone: { zoneHrid: zone.hrid, tier }, size });
        }
    }
    const data = getClientData();
    const player = toDTO(profile, data);
    const hours = Math.max(1, settings.hours / 2);
    const jobs = variants.map((v) => ({ player, zoneHrid: v.zone.zoneHrid, tier: v.zone.tier, hours, seed: seedFor(0), extraBuffs: profile.extraBuffs, partySize: v.size }));
    const results = await runCached(pool, jobs, onProgress);
    return variants.map((v, i) => ({ ...v, result: enrich(results[i], v.zone.tier, profile) }));
}

// A healer's zones: every group zone the party fits (not the dungeons) and tier up to maxTier, you
// with your mates (zone.mates, as simulateRuns sends them); the one where the whole party gets the
// most XP an hour is where it would fight, and where your healing is weighed. As analyzeZones:
// one seed, half the hours. Returns [{ zone, result }], the zone with its mates.
export async function analyzeHealerZones(pool, profile, mates, settings, onProgress) {
    const variants = [];
    for (const zone of combatZones()) {
        if ((zone.maxPartySize || 1) < 1 + mates.length || zone.isDungeon) continue;
        for (let tier = 0; tier <= Math.min(settings.maxTier, zone.maxDifficulty ?? 0); tier++) variants.push({ zone: { zoneHrid: zone.hrid, tier, mates } });
    }
    const data = getClientData();
    const player = toDTO(profile, data);
    const hours = Math.max(1, settings.hours / 2);
    const jobs = variants.map((v) => ({ player, zoneHrid: v.zone.zoneHrid, tier: v.zone.tier, hours, seed: seedFor(0), extraBuffs: profile.extraBuffs, mates }));
    const results = await runCached(pool, jobs, onProgress);
    return variants.map((v, i) => ({ ...v, result: enrich(results[i], v.zone.tier, profile) }));
}

export function pickHealerZone(zoneResults) {
    return [...(zoneResults || [])].sort((a, b) => (b.result.partyXp || 0) - (a.result.partyXp || 0))[0] || null;
}

// The rest of a healer's party as the simulation takes it: copies of a setup (one of your loadouts).
export function partyMates(profile, count) {
    const data = getClientData();
    const player = toDTO(profile, data);
    return Array.from({ length: Math.max(0, Math.min(4, count)) }, () => ({ player, extraBuffs: profile.extraBuffs || [] }));
}

export function pickBestZone(zoneResults, settings) {
    if (!zoneResults?.length) return null;
    const goal = zoneGoal(zoneResults, settings);
    const sorted = [...zoneResults].sort((a, b) => score(b.result, goal) - score(a.result, goal));
    return sorted[0];
}

// ---------- candidates ----------

// Fighting with another style starts from a weapon for it that trains the style's
// own skill: the best one you own, else the cheapest you can wear on the market.
// Better weapons of the style are then tested like any other upgrade.
export function switchStyle(profile, style, budget) {
    const data = getClientData();
    if (!style || style === weaponStyle(profile, data)) return { profile, starter: null };
    const fits = (item) =>
        styleOfItem(item) === style &&
        item.equipmentDetail.combatStats.primaryTraining === "/skills/" + style &&
        meetsRequirements(profile, item.equipmentDetail.levelRequirements);
    const weapons = new Map(Object.values(data.itemDetailMap).filter(fits).map((item) => [item.hrid, item]));
    const owned = profile.inventory
        .filter((i) => weapons.has(i.hrid))
        .sort((a, b) => (weapons.get(b.hrid).itemLevel || 0) - (weapons.get(a.hrid).itemLevel || 0) || b.enhancementLevel - a.enhancementLevel)[0];
    let starter = null;
    if (owned) {
        starter = { hrid: owned.hrid, enhancementLevel: owned.enhancementLevel, cost: 0, owned: true };
    } else {
        for (const item of weapons.values()) {
            const price = askPrice(item.hrid, 0);
            if (price === null || price > budget) continue;
            if (!starter || price < starter.cost) starter = { hrid: item.hrid, enhancementLevel: 0, cost: price, owned: false };
        }
    }
    if (!starter) return { profile, starter: null, missing: style };
    const variant = cloneProfile(profile);
    starter.slot = data.itemDetailMap[starter.hrid].equipmentDetail.type.split("/").pop();
    starter.replaces = weaponOf(profile);
    equip(variant, starter.slot, { hrid: starter.hrid, enhancementLevel: starter.enhancementLevel });
    // A shield or book in the off hand stays; a two-handed weapon takes both hands.
    return { profile: variant, starter };
}

function isUsefulFor(style, stats) {
    const offStyle = offStyleStats(style);
    return Object.entries(stats || {}).some(([key, value]) => typeof value === "number" && value > 0 && !offStyle.has(key) && key !== "attackInterval");
}

// The gear an upgrade in this slot takes off: a two-handed weapon both hands.
// Fighting as another style, the weapon is the starter (not bought yet) and the
// one you have is kept, so neither is sold.
function displaced(profile, type, starter) {
    const slots = type === "two_hand" ? ["two_hand", "main_hand", "off_hand"] : type === "main_hand" ? ["main_hand", "two_hand"] : [type];
    return slots.filter((slot) => profile.equipment[slot] && !(starter && (slot === "main_hand" || slot === "two_hand"))).map((slot) => profile.equipment[slot]);
}

// What gear you take off brings back: the best bid at its +level after tax (a
// lower level's bid with nobody buying that level), else the vendor price.
function resaleOf(gear, data) {
    const bid = marketEntry(gear.hrid, gear.enhancementLevel)?.b;
    return resaleValue(gear.hrid, gear.enhancementLevel, bid > 0 ? bid : null, data, marketBids).value;
}

// settings: { budget, starter, enhanceCost } – see gearOptions for enhanceCost.
export function gearCandidates(profile, settings) {
    const { budget, starter = null, enhanceCost = null } = settings;
    const data = getClientData();
    const style = weaponStyle(profile, data);
    const supportOnly = isHealer(settings) || isTrial(settings);
    const candidates = [];
    for (const item of Object.values(data.itemDetailMap)) {
        const detail = item.equipmentDetail;
        if (!detail) continue;
        const type = detail.type?.split("/").pop();
        if (!GEAR_TYPES.includes(type)) continue;
        if (!meetsRequirements(profile, detail.levelRequirements)) continue;
        // A healer (and a trial's healer) tries only gear for the style it fights in – the robes, staves
        // and tomes of a mage healer, not plate or ranged leather (the roles of the market's filter).
        if (supportOnly && !itemRoles(item)?.has(style)) continue;
        const stats = detail.combatStats || {};
        // A belt alone gives nothing: tried only with talismans to wear on it.
        if (type === "belt" && !profile.talismanBag?.length) continue;
        const weapon = type === "main_hand" || type === "two_hand";
        if (weapon) {
            if (styleOfItem(item) !== style) continue;
        } else if (!isUsefulFor(style, stats)) {
            continue;
        }
        if (type === "off_hand" && profile.equipment.two_hand) continue;

        const current = profile.equipment[type];
        // The copy you wear can be enhanced further – not a starter weapon you haven't bought.
        const worn = current?.hrid === item.hrid && !(starter && weapon) ? current : null;
        const taken = displaced(profile, type, starter);
        // keepOld (the Upgrades tab): what is taken off is kept, not sold – good gear takes long to sell at a
        // fair price, and it may be worn in other loadouts – so a piece costs its whole price.
        const resale = settings.keepOld ? 0 : taken.reduce((sum, gear) => sum + resaleOf(gear, data), 0);
        let options = gearOptions(profile, item.hrid, budget, { worn, enhanceCost, resale });
        if (type === "pouch") options = options.slice(0, 1); // enhancing a pouch adds little; keep the sim count down
        for (const option of options) {
            if (current && current.hrid === item.hrid && current.enhancementLevel >= option.enhancementLevel) continue;
            const gear = { hrid: item.hrid, enhancementLevel: option.enhancementLevel };
            const variant = cloneProfile(profile);
            equip(variant, type, gear);
            if (type === "belt") variant.talismans = fillSlots(profile.talismans, profile.talismanBag, beltGives(gear, data).slots);
            // A pouch with fewer slots would only "help" by dropping a consumable you use;
            // that is offered honestly as "stop using X" instead.
            if (type === "pouch") {
                const before = slotCounts(profile, data);
                const after = slotCounts(variant, data);
                if (after.food < before.food || after.drinks < before.drinks) continue;
            }
            const candidate = {
                kind: "gear",
                slot: type,
                hrid: item.hrid,
                enhancementLevel: option.enhancementLevel,
                price: option.price,
                resale: option.resale,
                sold: option.resale ? taken : [],
                cost: option.cost,
                owned: option.owned,
                enhance: option.enhance || null,
                replaces: current || null,
                profile: variant,
            };
            candidates.push(candidate);

            // A bigger pouch is only useful with something in the new food slot, so try each food there.
            const foodSlotsNow = slotCounts(profile, data).food;
            if (type === "pouch" && slotCounts(variant, data).food > foodSlotsNow) {
                for (const food of combatConsumables("food")) {
                    // One food of each kind: a second gummy would take the first one out.
                    if (profile.food.slice(0, foodSlotsNow).some((had) => sameKind(had, food, data))) continue;
                    const withFood = cloneProfile(variant);
                    while (withFood.food.length <= foodSlotsNow) withFood.food.push(null);
                    withFood.food[foodSlotsNow] = food;
                    candidates.push({ ...candidate, extraFood: food, extraFoodSlot: foodSlotsNow, profile: withFood });
                }
            }
        }
    }
    return withoutDominated(candidates, profile, style, data);
}

// An ability that does damage only in another style than yours (its effects' combat styles).
export function offStyleAbility(hrid, style, data) {
    const styles = (data.abilityDetailMap?.[hrid]?.abilityEffects || []).map((e) => e.combatStyleHrid).filter(Boolean);
    if (!styles.length) return false;
    const own = STYLE_HRIDS[style] || [];
    return !styles.some((h) => own.includes(h));
}
const STYLE_HRIDS = { melee: ["/combat_styles/stab", "/combat_styles/slash", "/combat_styles/smash"], ranged: ["/combat_styles/ranged"], magic: ["/combat_styles/magic"] };

// ---------- gear that can't help: left out before simulating ----------
//
// A piece is left out when what you wear in that slot – free – is at least as good in every stat
// your style uses: no more cost, nothing it adds. (A trial healer's analysis tried ~700 pieces – the
// cheese boots and wooden staves of a set far below yours – and took the Pi an hour.)
// Stats of another style don't count; threat, damage type and the like must be the same (less
// threat isn't worse for everyone); a weapon's attack interval is better lower.
const SAME_STATS = new Set(["threat", "damageType", "combatStyleHrids", "primaryTraining", "focusTraining"]);
const LOWER_IS_BETTER = new Set(["attackInterval"]);

export function gearStats(gear, data) {
    const detail = data.itemDetailMap[gear.hrid]?.equipmentDetail;
    const multiplier = (data.enhancementLevelTotalBonusMultiplierTable || [])[gear.enhancementLevel || 0] || 0;
    const out = {};
    for (const [key, value] of Object.entries(detail?.combatStats || {})) {
        out[key] = typeof value === "number" ? value + multiplier * (detail.combatEnhancementBonuses?.[key] || 0) : value;
    }
    return out;
}

// Whether stats a are at least as good as b in everything that counts.
export function atLeastAsGood(a, b, offStyle) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        if (offStyle.has(key)) continue;
        const x = a[key];
        const y = b[key];
        if (SAME_STATS.has(key) || (typeof x !== "number" && x !== undefined) || (typeof y !== "number" && y !== undefined)) {
            if (JSON.stringify(x ?? null) !== JSON.stringify(y ?? null) && !(isEmpty(x) && isEmpty(y))) return false;
            continue;
        }
        const nx = x || 0;
        const ny = y || 0;
        if (LOWER_IS_BETTER.has(key) ? nx > ny : nx < ny) return false;
    }
    return true;
}
const isEmpty = (v) => v === undefined || v === null || v === 0 || (Array.isArray(v) && !v.length);

// …and when another piece for the slot costs no more and is at least as good (an enhanced cheese
// boot against a plain azure one); of two alike, the first is kept.
function withoutDominated(candidates, profile, style, data) {
    const offStyle = offStyleStats(style);
    const stats = new Map();
    const statsOf = (g) => {
        const key = `${g.hrid}+${g.enhancementLevel || 0}`;
        if (!stats.has(key)) stats.set(key, gearStats(g, data));
        return stats.get(key);
    };
    const open = (c) => c.slot === "pouch" || !!c.extraFood || c.slot === "two_hand";
    const bySlot = new Map();
    for (const c of candidates) if (!open(c)) bySlot.set(c.slot, [...(bySlot.get(c.slot) || []), c]);
    return candidates.filter((c) => {
        if (open(c)) return true;
        const mine = statsOf(c);
        const worn = profile.equipment[c.slot];
        if (worn && atLeastAsGood(statsOf(worn), mine, offStyle)) return false;
        return !(bySlot.get(c.slot) || []).some((o, i, list) => o !== c && o.cost <= c.cost && atLeastAsGood(statsOf(o), mine, offStyle) && !(o.cost === c.cost && atLeastAsGood(mine, statsOf(o), offStyle) && list.indexOf(c) < i));
    });
}

// The copies of an item worth testing, each +level at its cheapest: the best
// one you own (free), market listings and – with enhanceCost – enhancing it
// yourself from the copy you wear (worn) or own, or from a +0 bought at the
// ask. Of those, the levels where a higher level also costs more (a +5 that is
// cheaper than a +3 makes the +3 pointless); at most MAX_LEVELS of them.
// Each option has its price and its cost: the price less the resale of what
// it replaces (sold), which counts against the budget; enhancing the copy you
// wear sells nothing.
// enhanceCost(hrid, starts) -> lookup(start, target) -> { cost, … } | null (see selfEnhanceCosts).
const MAX_LEVELS = 5;

function gearOptions(profile, hrid, budget, { worn = null, enhanceCost = null, resale = 0 } = {}) {
    const owned = profile.inventory.filter((i) => i.hrid === hrid).sort((a, b) => b.enhancementLevel - a.enhancementLevel)[0];
    const options = owned ? [{ enhancementLevel: owned.enhancementLevel, price: 0, resale, cost: 0, owned: true }] : [];
    const cheapest = new Map(); // +level -> cheapest offer
    const offer = (o) => {
        o.price = o.cost;
        o.resale = o.enhance?.start === "worn" ? 0 : resale;
        o.cost = Math.max(0, o.price - o.resale);
        if (o.cost > budget || (owned && o.enhancementLevel <= owned.enhancementLevel)) return;
        const known = cheapest.get(o.enhancementLevel);
        if (!known || o.cost < known.cost) cheapest.set(o.enhancementLevel, o);
    };
    for (const listing of marketListings(hrid)) offer({ enhancementLevel: listing.enhancementLevel, cost: listing.price, owned: false });
    if (enhanceCost) {
        const starts = [];
        if (worn) starts.push({ from: worn.enhancementLevel, base: 0, start: "worn" });
        if (owned) starts.push({ from: owned.enhancementLevel, base: 0, start: "owned" });
        const ask = askPrice(hrid, 0);
        if (ask !== null) starts.push({ from: 0, base: ask, start: "buy" });
        const lookup = starts.length ? enhanceCost(hrid, starts.map((s) => s.from)) : null;
        for (let target = 1; lookup && target <= MAX_TARGET; target++) {
            for (const s of starts) {
                const made = s.from < target ? lookup(s.from, target) : null;
                if (made) offer({ enhancementLevel: target, cost: s.base + made.cost, owned: false, enhance: { ...made, from: s.from, start: s.start, basePrice: s.base } });
            }
        }
    }
    const front = [];
    for (const o of [...cheapest.values()].sort((a, b) => a.cost - b.cost || b.enhancementLevel - a.enhancementLevel)) {
        if (front.length && o.enhancementLevel <= front[front.length - 1].enhancementLevel) continue;
        front.push(o);
    }
    let picked = front;
    if (front.length > MAX_LEVELS) {
        const step = (front.length - 1) / (MAX_LEVELS - 1);
        picked = Array.from({ length: MAX_LEVELS }, (_, i) => front[Math.round(i * step)]);
    }
    return [...options, ...picked];
}

function combatConsumables(kind) {
    const category = kind === "food" ? "/item_categories/food" : "/item_categories/drink";
    return Object.values(getClientData().itemDetailMap)
        .filter((item) => item.categoryHrid === category && item.consumableDetail?.usableInActionTypeMap?.["/action_types/combat"])
        .filter((item) => askPrice(item.hrid, 0) !== null)
        .map((item) => item.hrid);
}

// replace: with no empty slot, try a new ability only in that slot (else in every slot).
// removals: also each slot's ability taken out (hrid null, remove) – what a swap must beat.
export function abilityCandidates(profile, budget, replace = null, { removals = false } = {}) {
    const data = getClientData();
    const slots = slotCounts(profile, data);
    if (slots.abilities === 0) return [];
    const books = {};
    for (const item of Object.values(data.itemDetailMap)) {
        if (item.abilityBookDetail) books[item.abilityBookDetail.abilityHrid] = item;
    }
    const equipped = new Set(profile.abilities.filter(Boolean).map((a) => a.hrid));
    const indices = [];
    for (let i = 1; i <= slots.abilities; i++) indices.push(i);
    const empty = indices.filter((i) => !profile.abilities[i]);
    const placements = empty.length ? [empty[0]] : replace && profile.abilities[replace] ? [replace] : indices;

    const candidates = [];
    for (const ability of Object.values(data.abilityDetailMap)) {
        if (ability.isSpecialAbility || equipped.has(ability.hrid)) continue;
        let level = profile.learnedAbilities[ability.hrid];
        let cost = 0;
        const book = books[ability.hrid];
        if (!level) {
            if (!book || !meetsRequirements(profile, book.abilityBookDetail.levelRequirements)) continue;
            const price = askPrice(book.hrid, 0);
            if (price === null || price > budget) continue;
            level = 1;
            cost = price;
        }
        for (const index of placements) {
            const variant = cloneProfile(profile);
            variant.abilities[index] = { hrid: ability.hrid, level };
            candidates.push({
                kind: "ability",
                slot: "ability" + index,
                hrid: ability.hrid,
                bookHrid: book?.hrid,
                level,
                cost,
                owned: cost === 0,
                replaces: profile.abilities[index]?.hrid || null,
                profile: variant,
            });
        }
    }
    // The special slot (index 0): auras, Revive, Invincible… – one of those in place of what is there.
    if (slots.special) {
        const now = profile.abilities[0]?.hrid || null;
        for (const ability of Object.values(data.abilityDetailMap)) {
            if (!ability.isSpecialAbility || ability.hrid === now) continue;
            let level = profile.learnedAbilities[ability.hrid];
            let cost = 0;
            const book = books[ability.hrid];
            if (!level) {
                if (!book || !meetsRequirements(profile, book.abilityBookDetail.levelRequirements)) continue;
                const price = askPrice(book.hrid, 0);
                if (price === null || price > budget) continue;
                level = 1;
                cost = price;
            }
            const variant = cloneProfile(profile);
            variant.abilities[0] = { hrid: ability.hrid, level };
            candidates.push({ kind: "ability", slot: "ability0", hrid: ability.hrid, bookHrid: book?.hrid, level, cost, owned: cost === 0, replaces: now, profile: variant });
        }
    }
    if (removals) candidates.push(...abilityRemovals(profile, slots));
    return [...candidates, ...abilityLevelCandidates(profile, budget, books)];
}

// Each ability in its slot taken out (the special slot's too): a slot left empty can beat any
// ability there – an ability that costs more than it gives, or a special such as Revive that
// does nothing alone and only looked good because it pushed out a worse one.
export function abilityRemovals(profile, slots = slotCounts(profile, getClientData())) {
    const out = [];
    profile.abilities.forEach((entry, index) => {
        if (!entry?.hrid || (index === 0 ? !slots.special : index > slots.abilities)) return;
        const variant = cloneProfile(profile);
        variant.abilities[index] = null;
        out.push({ kind: "ability", slot: "ability" + index, index, hrid: null, remove: true, level: null, cost: 0, owned: true, replaces: entry.hrid, profile: variant });
    });
    return out;
}

// Reading more copies of an ability's book levels it up. Books needed come from
// the game's level table and the XP each book gives.
const LEVEL_STEPS = [1, 2, 3, 5, 10, 20];

function abilityLevelCandidates(profile, budget, books) {
    const data = getClientData();
    const table = data.levelExperienceTable;
    if (!table) return [];
    const slots = slotCounts(profile, data);
    const candidates = [];
    profile.abilities.forEach((entry, index) => {
        if (!entry || (index === 0 ? !slots.special : index > slots.abilities)) return;
        const book = books[entry.hrid];
        const xpPerBook = book?.abilityBookDetail?.experienceGain;
        const price = book && askPrice(book.hrid, 0);
        if (!xpPerBook || !price) return;
        const xpNow = profile.abilityExperience[entry.hrid] ?? table[entry.level] ?? 0;
        for (const step of LEVEL_STEPS) {
            const target = entry.level + step;
            if (table[target] === undefined) break;
            const count = Math.max(1, Math.ceil((table[target] - xpNow) / xpPerBook));
            if (count * price > budget) break;
            const variant = cloneProfile(profile);
            variant.abilities[index] = { hrid: entry.hrid, level: target };
            candidates.push({
                kind: "abilityLevel",
                slot: "ability" + index,
                hrid: entry.hrid,
                bookHrid: book.hrid,
                fromLevel: entry.level,
                level: target,
                books: count,
                cost: count * price,
                owned: false,
                replaces: null,
                profile: variant,
            });
        }
    });
    return candidates;
}

// The styles a setup can hit with: its weapon's and those of the abilities it knows.
function stylesInUse(profile, data) {
    const styles = new Set([weaponStyle(profile, data)]);
    const ofHrid = (hrid) => (hrid === "/combat_styles/ranged" ? "ranged" : hrid === "/combat_styles/magic" ? "magic" : hrid ? "melee" : null);
    for (const hrid of Object.keys(profile.learnedAbilities || {})) {
        for (const effect of data.abilityDetailMap[hrid]?.abilityEffects || []) if (ofHrid(effect.combatStyleHrid)) styles.add(ofHrid(effect.combatStyleHrid));
    }
    return styles;
}

// A drink whose every buff is the level of a style the setup never hits with (Magic Coffee
// with a bow and no magic abilities) can't change a fight: the style levels only count for
// that style's accuracy and damage.
function useless(hrid, styles, data) {
    const buffs = data.itemDetailMap[hrid]?.consumableDetail?.buffs || [];
    const style = (b) => /\/buff_types\/(melee|ranged|magic)_level$/.exec(b.typeHrid || "")?.[1];
    return buffs.length > 0 && buffs.every((b) => style(b) && !styles.has(style(b)));
}

// onlyUseful: leave out drinks that can't change the fight (see useless). replace: with no
// empty slot, try a new one only in that slot (else in every slot).
export function consumableCandidates(profile, kind, { onlyUseful = false, replace = null } = {}) {
    const data = getClientData();
    const styles = onlyUseful ? stylesInUse(profile, data) : null;
    const slots = slotCounts(profile, data);
    const count = kind === "food" ? slots.food : slots.drinks;
    const current = (kind === "food" ? profile.food : profile.drinks).slice(0, count);
    while (current.length < count) current.push(null);
    const empty = current.findIndex((h) => !h);
    const placements = empty !== -1 ? [empty] : replace !== null && current[replace] ? [replace] : current.map((_, i) => i);

    const candidates = [];
    for (const hrid of combatConsumables(kind)) {
        if (current.includes(hrid) || (styles && useless(hrid, styles, data))) continue;
        // One of each kind: next to one of its kind it can only take that one's place.
        const clash = current.findIndex((had) => sameKind(had, hrid, data));
        for (const index of clash !== -1 ? [clash] : placements) {
            const variant = cloneProfile(profile);
            const list = kind === "food" ? variant.food : variant.drinks;
            while (list.length < count) list.push(null);
            list[index] = hrid;
            candidates.push({ kind, slot: kind + index, hrid, cost: 0, replaces: current[index] || null, profile: variant });
        }
    }
    // Stopping a consumable saves its cost; worth it when the focus leans towards gold.
    current.forEach((hrid, index) => {
        if (!hrid) return;
        const variant = cloneProfile(profile);
        (kind === "food" ? variant.food : variant.drinks)[index] = null;
        candidates.push({ kind, remove: true, slot: kind + index, hrid, cost: 0, replaces: hrid, profile: variant });
    });
    return candidates;
}

// The combat house rooms (Dojo, Gym, Armory, …) one level up: the coins and
// materials of the next level, materials at the ask. Every room also adds a
// little wisdom and rare find everywhere; the simulator counts that too.
function houseCandidates(profile, budget) {
    const data = getClientData();
    const candidates = [];
    for (const room of Object.values(data.houseRoomDetailMap || {})) {
        if (!room.usableInActionTypeMap?.["/action_types/combat"]) continue;
        const level = profile.houseRooms?.[room.hrid] || 0;
        const costs = room.upgradeCostsMap?.[String(level + 1)];
        if (!costs?.length) continue;
        const materials = costs.map((c) => ({ hrid: c.itemHrid, count: c.count, price: askPrice(c.itemHrid, 0) }));
        if (materials.some((m) => m.price === null)) continue;
        const cost = materials.reduce((sum, m) => sum + m.count * m.price, 0);
        if (cost > budget) continue;
        const variant = cloneProfile(profile);
        variant.houseRooms = { ...variant.houseRooms, [room.hrid]: level + 1 };
        candidates.push({ kind: "house", slot: "house:" + room.hrid, hrid: room.hrid, name: room.name, fromLevel: level, level: level + 1, cost, materials, owned: false, replaces: null, profile: variant });
    }
    return candidates;
}

// What more levels in a combat skill would give – not something to buy, but to
// weigh against what is (is a +2 sword worth more than 5 Magic levels?). Only
// the skills your style uses: never the other two styles' own skill.
export const SKILL_STEPS = [1, 5];

function skillLevelCandidates(profile) {
    const data = getClientData();
    const style = weaponStyle(profile, data);
    const top = Array.isArray(data.levelExperienceTable) ? data.levelExperienceTable.length - 1 : 200;
    const candidates = [];
    for (const skill of COMBAT_SKILLS) {
        if (["melee", "ranged", "magic"].includes(skill) && skill !== style) continue;
        const from = profile.levels[skill];
        for (const step of SKILL_STEPS) {
            if (from + step > top) break;
            const variant = cloneProfile(profile);
            variant.levels[skill] = from + step;
            candidates.push({ kind: "skillLevel", slot: "skill:" + skill, hrid: skill, fromLevel: from, level: from + step, cost: 0, owned: true, replaces: null, profile: variant });
        }
    }
    return candidates;
}

// Every order of the abilities in the normal slots: each round the first one whose
// triggers hold is cast, or – without the mana for it – an auto attack, so the order
// matters. The game puts abilities without a cooldown last in battle, so orders that
// only differ in where those stand are the same order; each is tried once, as the game casts it.
export function abilityOrderCandidates(profile) {
    const data = getClientData();
    const slots = slotCounts(profile, data);
    const indices = [];
    for (let i = 1; i <= slots.abilities; i++) if (profile.abilities[i]) indices.push(i);
    if (indices.length < 2) return [];
    const entries = indices.map((i) => profile.abilities[i]);
    const keyOf = (list) => list.map((e) => e.hrid).join(">");
    const now = battleAbilityOrder(profile, data);
    const seen = new Set([keyOf(now)]);
    const candidates = [];
    for (const permuted of permutations(entries)) {
        const order = battleAbilityOrder({ ...profile, abilities: [null, ...permuted] }, data);
        const key = keyOf(order);
        if (seen.has(key)) continue;
        seen.add(key);
        const variant = cloneProfile(profile);
        indices.forEach((slot, k) => (variant.abilities[slot] = { ...order[k] }));
        candidates.push({ kind: "abilityOrder", slot: "abilityOrder", hrid: key, order: order.map((e) => e.hrid), was: now.map((e) => e.hrid), cost: 0, owned: true, replaces: null, profile: variant });
    }
    return candidates;
}

function permutations(list) {
    if (list.length <= 1) return [list];
    return list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]));
}

// Keeps one row per item/ability: its best placement, and for a pouch the food
// for the new slot that gives (nearly) the most XP for the least running cost.
function bestPerItem(evaluated) {
    const groups = new Map();
    for (const c of evaluated) {
        const key = [c.kind, c.hrid, c.enhancementLevel ?? "", ["abilityLevel", "house", "skillLevel"].includes(c.kind) ? c.level : "", c.remove ? "remove" : ""].join("|");
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    return [...groups.values()].map((options) => {
        const pool = options.some((c) => c.safe) ? options.filter((c) => c.safe) : options;
        const top = pool.reduce((a, b) => (b.delta > a.delta ? b : a));
        if (!top.extraFood || top.delta <= 0) return top;
        return pool.filter((c) => c.delta >= 0.85 * top.delta).sort((a, b) => a.costPerHourDelta - b.costPerHourDelta)[0];
    });
}

// Changes to the triggers of your abilities and food, from what the measured runs of the
// setup showed (see triggers.js). only: the ability hrids to look at (all when left out).
function triggerCandidates(profile, telemetry, only = null) {
    const data = getClientData();
    const slots = slotCounts(profile, data);
    // The special slot's ability too (Revive's "when"), after the normal ones.
    const battle = [...battleAbilityOrder(profile, data), ...(slots.special && profile.abilities[0] ? [profile.abilities[0]] : [])];
    const changes = triggerChanges(profile, battle, telemetry, data, { food: profile.food.slice(0, slots.food), only });
    return changes.map((change) => ({ change, profile: withTriggers(profile, change) }));
}

function withTriggers(profile, change) {
    const variant = cloneProfile(profile);
    const map = change.target === "ability" ? "abilityTriggers" : "consumableTriggers";
    variant[map] = { ...(variant[map] || {}), [change.hrid]: change.triggers };
    return variant;
}

// ---------- ruling out early ----------
// Every suggestion gets one run first; one that is all but sure (< 2%) to give less than
// the 1% a plan step needs – at both ends of the XP–gold slider, and for XP and levels
// alike, since those are re-rated without simulating – gets no more. The rest get the
// remaining seeds. Measured on a test character: once its gear is decent about 30% of the
// suggestions go out after one run, and none that would have been on the plan.
const SCREEN_MARGIN = 0.01;
const SCREEN_BELOW = 0.02;
const NOT_SCREENED = new Set(["skillLevel"]); // shown for what a level gives, whatever it is

function screenGoals(base, settings) {
    if (isHealer(settings) || isTrial(settings)) return [makeGoal(settings, { xp: xpValue(base, settings), gold: base.loot, healing: base.healing, trial: base.trial?.healing })];
    const ends = [{ goldWeight: 0, countLevels: false }, { goldWeight: 1, countLevels: false }];
    if (base.levels !== null && base.levels !== undefined) ends.push({ goldWeight: 0, countLevels: true });
    return ends.map((end) => {
        const s = { ...settings, ...end };
        return makeGoal(s, { xp: xpValue(base, s), gold: base.loot, healing: base.healing, trial: base.trial?.healing });
    });
}

function ruledOut(run, baseRuns, goals) {
    return goals.every((goal) => (confidenceOneRun(score(run, goal), baseRuns.map((r) => score(r, goal)), SCREEN_MARGIN) ?? 1) < SCREEN_BELOW);
}

// simulateRuns for suggestions (items[i] belongs to candidates[i], seeds 0..n-1), with the
// first run as a screen; a candidate left at one run gets screened: true.
async function simulateScreened(pool, candidates, items, baseRuns, base, zone, settings, onProgress) {
    if (settings.seeds < 2) return simulateRuns(pool, items, zone, settings.hours, onProgress);
    const goals = screenGoals(base, settings);
    const firstItems = items.map((item) => ({ ...item, seeds: item.seeds.slice(0, 1) }));
    let total = items.reduce((sum, item) => sum + item.seeds.length, 0);
    const first = await simulateRuns(pool, firstItems, zone, settings.hours, (done) => onProgress?.(done, total));
    const keep = items.map((item, i) => item.seeds.length < 2 || NOT_SCREENED.has(candidates[i].kind) || !ruledOut(first[i][0], baseRuns, goals));
    const restItems = items.map((item, i) => (keep[i] ? { ...item, seeds: item.seeds.slice(1) } : null)).filter(Boolean);
    const done0 = firstItems.length;
    total = done0 + restItems.reduce((sum, item) => sum + item.seeds.length, 0);
    const rest = await simulateRuns(pool, restItems, zone, settings.hours, (done) => onProgress?.(done0 + done, total));
    let r = 0;
    return items.map((item, i) => {
        if (item.telemetry) item.telemetryOut = [...(firstItems[i].telemetryOut || [])];
        if (!keep[i]) {
            candidates[i].screened = true;
            return first[i];
        }
        const restItem = restItems[r];
        const runs = [...first[i], ...rest[r++]];
        if (item.telemetry) item.telemetryOut.push(...(restItem.telemetryOut || []));
        return runs;
    });
}

const TUNED_ABILITIES = 3; // new abilities that get a round with their own triggers

// settings.scope "abilities": only abilities, their levels, order and triggers (and food
// triggers) – no gear, house rooms, skill levels, drinks or food to buy.
export async function analyzeUpgrades(pool, profile, zone, settings, onProgress, onRefineProgress) {
    const budget = settings.budget;
    const all = settings.scope !== "abilities";
    const seeds = (n) => Array.from({ length: n }, (_, i) => i);
    // The combat plan (combat-plan.js) leaves some out: settings.keep(candidate) -> false drops one
    // (charms, another melee style), noSkillLevels the "more levels" rows, noTriggers the trigger changes.
    // In a guild trial food and drinks are replaced by regen: none to try.
    const keepBase = isTrial(settings) ? (c) => !["food", "drinks"].includes(c.kind) && (settings.keep || (() => true))(c) : settings.keep || (() => true);
    // A healer tries no damage ability of another style (a mage's Cleave or Rain of Arrows hits with
    // stats it doesn't have); heals, buffs and auras stay.
    const style = isHealer(settings) || isTrial(settings) ? weaponStyle(profile, getClientData()) : null;
    const keep = style ? (c) => keepBase(c) && !(c.kind === "ability" && offStyleAbility(c.hrid, style, getClientData())) : keepBase;
    const candidates = [
        ...(all ? gearCandidates(profile, settings) : []),
        ...abilityCandidates(profile, budget, null, { removals: true }),
        ...abilityOrderCandidates(profile),
        ...(all ? houseCandidates(profile, budget) : []),
        ...(all && !settings.noSkillLevels ? skillLevelCandidates(profile) : []),
        ...(all ? consumableCandidates(profile, "drinks") : []),
        ...(all ? consumableCandidates(profile, "food") : []),
    ].filter(keep);
    // The setup as it is, measured: what its triggers get wrong decides which trigger changes to try.
    const baseItem = { profile, seeds: seeds(settings.seeds * BASE_SEED_FACTOR), telemetry: true };
    const planned = baseItem.seeds.length + candidates.length * settings.seeds;
    const [baseRuns] = await simulateRuns(pool, [baseItem], zone, settings.hours, (done) => onProgress?.(done, planned));
    const telemetry = mergeTelemetry(baseItem.telemetryOut);
    for (const { change, profile: variant } of settings.noTriggers ? [] : triggerCandidates(profile, telemetry)) {
        candidates.push(triggerCandidate(change, variant));
    }
    candidates.forEach((c, id) => (c.id = id));
    // New abilities are measured too, to give the most promising ones their own triggers.
    const items = candidates.map((c) => ({ profile: c.profile, seeds: seeds(settings.seeds), telemetry: !settings.noTriggers && c.kind === "ability" }));
    const done0 = baseItem.seeds.length;
    const base = summarize(baseRuns, zone.tier, profile);
    const runs = await simulateScreened(pool, candidates, items, baseRuns, base, zone, settings, (done, total) => onProgress?.(done0 + done, done0 + total));
    const simulated = candidates.map((c, i) => ({ ...c, result: summarize(runs[i], zone.tier, c.profile), runs: runs[i], telemetry: items[i].telemetry ? mergeTelemetry(items[i].telemetryOut) : undefined }));
    const slots = slotCounts(profile, getClientData());
    const emptyAbilitySlots = [];
    for (let i = 1; i <= slots.abilities; i++) if (!profile.abilities[i]) emptyAbilitySlots.push(i);
    const raw = {
        zone,
        hours: settings.hours,
        seedsPerRound: settings.seeds,
        scope: all ? "all" : "abilities",
        role: isHealer(settings) ? "healer" : isTrial(settings) ? "trial" : "damage",
        emptyAbilitySlots,
        starter: settings.starter || null,
        baseProfile: profile,
        base,
        baseRuns,
        telemetry: summaryOfTelemetry(telemetry),
        candidates: simulated,
    };
    if (!settings.noTriggers) await tuneNewAbilities(pool, raw, settings, onRefineProgress);
    for (const c of raw.candidates) delete c.telemetry;
    // Extra runs for promising but uncertain suggestions, round after round until none is left that
    // may get more (each has a ceiling of runs, so this ends): no "run more" button to tap afterwards.
    for (let round = 0; round < AUTO_REFINE_ROUNDS; round++) {
        if (!(await refineUncertain(pool, raw, settings, onRefineProgress))) break;
    }
    return raw;
}

function triggerCandidate(change, profile) {
    return { kind: "trigger", slot: "trigger:" + change.hrid, hrid: change.hrid, target: change.target, triggers: change.triggers, was: change.was, rule: change.rule, why: change.why, cost: 0, owned: true, replaces: null, profile };
}

// What the measurements of your setup showed, small enough to keep with the analysis.
function summaryOfTelemetry(t) {
    const perHour = (n) => (t.hours ? n / t.hours : 0);
    const abilities = {};
    for (const [hrid, s] of Object.entries(t.abilities)) {
        abilities[hrid] = { castsPerHour: perHour(s.casts), waitingPerHour: perHour(s.blocked), healed: s.heals ? s.healed / s.heals : null };
    }
    return { abilities, maxEnemies: t.maxEnemies, deathsFoodWaiting: perHour(t.deathsFoodWaiting) };
}

// The best few new abilities, tried again with triggers worked out from their own measured runs:
// an ability that looks poor with the game's default triggers can be good with its own.
async function tuneNewAbilities(pool, raw, settings, onProgress) {
    const rated = rateUpgrades(raw, settings);
    const top = rated.abilities.filter((c) => c.kind === "ability" && c.hrid && c.delta > 0).slice(0, TUNED_ABILITIES);
    const tries = [];
    for (const rated of top) {
        const c = raw.candidates.find((x) => x.id === rated.id);
        if (!c?.telemetry) continue;
        for (const { change, profile } of triggerCandidates(c.profile, c.telemetry, [c.hrid])) {
            const { result, runs, telemetry, id, screened, ...rest } = c;
            tries.push({ ...rest, profile, triggers: change.triggers, was: change.was, rule: change.rule });
        }
    }
    if (!tries.length) return 0;
    const seeds = Array.from({ length: raw.seedsPerRound }, (_, i) => i);
    const runs = await simulateRuns(pool, tries.map((t) => ({ profile: t.profile, seeds })), raw.zone, raw.hours, onProgress);
    // The best of a few noisy variants looks better than it is: one only takes the plain
    // ability's place when it beats it clearly, and then replaces it, so re-runs and the
    // shopping list see one row for that ability.
    const scores = (c) => c.runs.map((r) => score(r, rated.goal));
    const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
    let id = Math.max(...raw.candidates.map((c) => c.id)) + 1;
    for (const plain of top.map((r) => raw.candidates.find((x) => x.id === r.id))) {
        const mine = tries.map((t, i) => ({ ...t, result: summarize(runs[i], raw.zone.tier, t.profile), runs: runs[i] })).filter((t) => t.hrid === plain.hrid && t.slot === plain.slot);
        const better = mine
            .filter((t) => mean(scores(t)) > mean(scores(plain)) && (confidenceGreater(scores(t), scores(plain)) ?? 0) >= TUNED_CONFIDENCE)
            .sort((a, b) => mean(scores(b)) - mean(scores(a)))[0];
        if (better) raw.candidates[raw.candidates.indexOf(plain)] = { ...better, id: id++ };
    }
    return tries.length;
}

const TUNED_CONFIDENCE = 0.8;

// Suggestions worth more runs: they look like an improvement, but are not beyond doubt.
export function uncertainCandidates(raw, settings) {
    settings = forRole(raw, settings);
    const rated = rateUpgrades(raw, settings);
    const maxRuns = raw.seedsPerRound * MAX_SEED_FACTOR;
    return [...rated.gear, ...rated.abilities, ...rated.house, ...rated.orders, ...rated.triggers, ...rated.drinks, ...rated.food]
        .filter((c) => c.delta > minRefineGain(raw) && c.safe && c.confidence < REFINE_BELOW && c.runs.length < maxRuns)
        .sort((a, b) => b.delta - a.delta)
        .slice(0, MAX_REFINED);
}

// Gives uncertain suggestions another round of seeds. Returns how many were refined.
export async function refineUncertain(pool, raw, settings, onProgress) {
    // A trigger change's promising variants get their runs together: otherwise, when the luckiest
    // one falls back, the next would take its row on its first few runs.
    const rated = rateUpgrades(raw, settings);
    const maxRuns = raw.seedsPerRound * MAX_SEED_FACTOR;
    const rows = uncertainCandidates(raw, settings);
    const siblings = rated.triggerVariants.filter((v) => rows.some((r) => r.kind === "trigger" && r.hrid === v.hrid && r.id !== v.id) && v.delta > minRefineGain(raw) && v.safe && v.confidence < REFINE_BELOW && v.runs.length < maxRuns);
    const targets = [...rows, ...siblings].map((c) => raw.candidates.find((x) => x.id === c.id));
    if (!targets.length) return 0;
    const items = targets.map((c) => {
        const first = Math.max(...c.runs.map((r) => r.seed)) + 1;
        return { profile: c.profile, seeds: Array.from({ length: raw.seedsPerRound }, (_, i) => first + i) };
    });
    const runs = await simulateRuns(pool, items, raw.zone, raw.hours, onProgress);
    targets.forEach((c, i) => {
        delete c.screened;
        c.runs = [...c.runs, ...runs[i]];
        c.result = summarize(c.runs, raw.zone.tier, c.profile);
    });
    return targets.length;
}

// Scores simulated upgrades for a goal. Cheap, so the XP/gold slider can re-rate
// an analysis instantly without simulating again.
// An analysis is rated for the role it was made for (a healer's has the healing to rate by).
const forRole = (raw, settings) => ({ ...settings, role: raw.role || "damage" });

export function rateUpgrades(raw, settings) {
    settings = forRole(raw, settings);
    const { base } = raw;
    const goal = makeGoal(settings, { xp: xpValue(base, settings), gold: base.loot, healing: base.healing, trial: base.trial?.healing });
    const baseScore = score(base, goal);
    const baseScores = raw.baseRuns.map((r) => score(r, goal));

    // A drink or food that never triggers (e.g. a second coffee of a kind whose buff is
    // already running) would only be bought to sit unused; stopping the old one is the honest option.
    const used = (c) => c.remove || !["food", "drinks"].includes(c.kind) || (c.result.consumables[c.hrid] || 0) > 0.01;
    const evaluated = raw.candidates.filter(used).map((c) => {
                const delta = score(c.result, goal) - baseScore;
        const confidence = (c.runs.length < 2 ? confidenceOneRun(score(c.runs[0], goal), baseScores) : confidenceGreater(c.runs.map((r) => score(r, goal)), baseScores)) ?? 0.5;
        return {
            ...c,
            delta,
            deltaPct: delta, // scores are already fractions of the reference
            confidence,
            significant: confidence >= CONFIDENCE_LEVEL,
            xpDelta: xpValue(c.result, settings) - xpValue(base, settings),
            profitDelta: c.result.profit - base.profit,
            healingDelta: (c.result.healing || 0) - (base.healing || 0),
            // Deaths are counted in what it gives (the waiting): a change is judged by that alone.
            safe: true,
            costPerHourDelta: c.result.cost - base.cost,
            deathsDelta: c.result.deaths - base.deaths,
        };
    });
    const best = bestPerItem(evaluated);
    const byDelta = (a, b) => b.delta - a.delta;
    // Hours until a skill reaches the level, at the XP an hour it gets now.
    const table = getClientData()?.levelExperienceTable;
    for (const c of best) {
        if (c.kind !== "skillLevel") continue;
        const rate = base.xp?.[c.hrid] || 0;
        const xpNow = Array.isArray(table) ? experienceOf(table, raw.baseProfile.allExperience?.["/skills/" + c.hrid], c.fromLevel) : null;
        const need = Array.isArray(table) && table[c.level] !== undefined ? Math.max(0, table[c.level] - xpNow) : null;
        c.xpNeeded = need;
        c.hoursToReach = need === null || !(rate > 0) ? null : need / rate;
    }
    return {
        ...raw,
        goal,
        baseScore,
        gear: best.filter((c) => c.kind === "gear").sort(byDelta),
        abilities: best.filter((c) => c.kind === "ability" || c.kind === "abilityLevel").sort(byDelta),
        orders: best.filter((c) => c.kind === "abilityOrder").sort(byDelta),
        triggers: best.filter((c) => c.kind === "trigger").sort(byDelta),
        triggerVariants: evaluated.filter((c) => c.kind === "trigger"),
        house: best.filter((c) => c.kind === "house").sort(byDelta),
        levels: best.filter((c) => c.kind === "skillLevel").sort((a, b) => a.hrid.localeCompare(b.hrid) || a.level - b.level),
        drinks: best.filter((c) => c.kind === "drinks").sort(byDelta),
        food: best.filter((c) => c.kind === "food").sort(byDelta),
    };
}

// Confidence that "to" beats "from" (null = the current setup).
function stepConfidence(analysis, from, to) {
    if (!from) return to.confidence;
    const scores = (c) => c.runs.map((r) => score(r, analysis.goal));
    return confidenceGreater(scores(to), scores(from)) ?? 0.5;
}

// Upper concave hull of (cost, gain) for one slot: the sequence of ever more
// expensive options where each step still pays for itself.
// What a purchase takes from your coins before what it replaces is sold.
const outlayOf = (pick) => (pick ? (pick.owned ? 0 : Math.max(pick.price ?? pick.cost ?? 0, pick.cost ?? 0)) : 0);

function hullSteps(group, options, minGain, minEfficiency, confident) {
    const points = [{ cost: 0, delta: 0, candidate: null }, ...options.map((c) => ({ cost: c.cost, delta: c.delta, candidate: c }))].sort(
        (a, b) => a.cost - b.cost || b.delta - a.delta
    );
    const rising = [];
    for (const p of points) {
        const last = rising[rising.length - 1];
        if (last && (p.cost === last.cost || p.delta <= last.delta)) continue;
        rising.push(p);
    }
    const slope = (a, b) => (b.delta - a.delta) / (b.cost - a.cost);
    const hull = [];
    for (const p of rising) {
        while (hull.length >= 2 && slope(hull[hull.length - 2], hull[hull.length - 1]) <= slope(hull[hull.length - 1], p)) hull.pop();
        hull.push(p);
    }
    const steps = [];
    if (hull[0].candidate) steps.push({ group, to: hull[0].candidate, cost: 0, gain: hull[0].delta, efficiency: Infinity });
    let from = hull[0];
    let firstPaidEfficiency = null;
    for (let i = 1; i < hull.length; i++) {
        const to = hull[i];
        const gain = to.delta - from.delta;
        // Too small on its own (e.g. +1 ability level): combine it with the next, pricier option
        // instead of giving up on the slot.
        // Also when we can't yet be sure it beats the cheaper option.
        if (gain < (firstPaidEfficiency === null ? minGain : 2 * minGain) || !confident(from.candidate, to.candidate)) continue;
        const efficiency = gain / (to.cost - from.cost);
        if (efficiency < minEfficiency) break;
        // Diminishing returns: a pricier version (e.g. a +7 instead of a +0) must still give at
        // least a quarter of the XP per coin of the first purchase.
        if (firstPaidEfficiency === null) firstPaidEfficiency = efficiency;
        else if (efficiency < firstPaidEfficiency / 4) break;
        steps.push({ group, to: to.candidate, cost: to.cost - from.cost, gain, efficiency });
        from = to;
    }
    return steps;
}

// Which food/drink change to recommend. With any gold weight the running cost is
// already in the gain, so the biggest gain wins. With a pure XP focus cost is not
// in the gain, so among options giving at least half the best gain the cheapest
// one wins. Ties go to simply stopping a consumable (nothing to buy).
function pickConsumable(list, gold) {
    const ok = list.filter((c) => c.significant && c.safe && c.delta > 0);
    if (!ok.length) return { value: null, max: null };
    const max = ok.reduce((a, b) => (b.delta > a.delta + 1e-9 || (Math.abs(b.delta - a.delta) <= 1e-9 && b.remove) ? b : a));
    const preferStopping = (a, b) => (b.remove ? 1 : 0) - (a.remove ? 1 : 0);
    const value =
        gold > 0
            ? max
            : ok.filter((c) => c.delta >= 0.5 * max.delta).sort((a, b) => a.costPerHourDelta - b.costPerHourDelta || preferStopping(a, b))[0];
    // Replacing X with something that changes nothing measurable is really "stop using X":
    // prefer that when it is within noise of the pick for the same slot – nothing to buy.
    const stop = ok.find((c) => c.remove && c.slot === value.slot && c !== value && c.delta >= value.delta - STOP_TOLERANCE);
    const chosen = stop || value;
    return { value: chosen, max: max === chosen ? null : max };
}

const STOP_TOLERANCE = 0.005; // half a percent of the reference

// Shopping list within the budget, treating it as a multiple-choice knapsack:
// every slot can move up its hull one step at a time, best XP-per-coin step first.
// cash (optional): the coins at hand when everything is bought, before anything replaced is
// sold – each purchase's full price must fit in it, not only its cost after the sale.
// minEfficiency (optional): the least gain a coin, instead of the spending choice's.
// minDelta(c) (optional): the least gain a gear, ability or room candidate must give on its own
// to be bought at all – without it a candidate that costs nothing (what it replaces sells for
// more than it costs) is taken at any gain.
export function buildPlan(analysis, budget, spending = "balanced", { cash = Infinity, minEfficiency: leastEfficiency = null, minDelta = null } = {}) {
    // A weapon for a new style comes first; a better weapon on the list replaces it.
    budget -= analysis.starter?.cost || 0;
    cash -= analysis.starter?.cost || 0;
    const minGain = 0.01;
    const minEfficiency = leastEfficiency ?? (SPENDING[spending] || SPENDING.balanced).minPctPerMillion / 100 / 1e6;
    const usable = (c) => c.significant && c.safe && c.delta > 0;
    const buyable = (c) => usable(c) && (!minDelta || c.delta >= minDelta(c));
    const groups = new Map();
    for (const c of analysis.gear.filter(buyable)) {
        const key = c.slot === "main_hand" || c.slot === "two_hand" ? "weapon" : c.slot;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    // A free swap must clearly beat just taking out what the slot holds (Revive in place of a special
    // that hurt gains as much as the empty slot, and does nothing).
    const removals = new Map(analysis.abilities.filter((c) => c.remove).map((c) => [c.slot, c]));
    const beatsRemoval = (c) => c.remove || c.kind !== "ability" || !c.replaces || c.cost > 0 || !removals.has(c.slot) || stepConfidence(analysis, removals.get(c.slot), c) >= CONFIDENCE_LEVEL;
    for (const c of analysis.abilities.filter((c) => buyable(c) && beatsRemoval(c))) {
        // Levelling up, replacing or taking out the ability in a slot are alternatives for that slot.
        const key = c.kind === "abilityLevel" || c.replaces ? c.slot : "new-ability:" + c.hrid;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
    }
    for (const c of (analysis.house || []).filter(buyable)) groups.set(c.slot, [...(groups.get(c.slot) || []), c]);
    const confident = (from, to) => stepConfidence(analysis, from, to) >= CONFIDENCE_LEVEL;
    const steps = [...groups.entries()].flatMap(([key, options]) => hullSteps(key, options, minGain, minEfficiency, confident));
    steps.sort((a, b) => b.efficiency - a.efficiency || b.gain - a.gain);

    const chosen = new Map();
    const blocked = new Set();
    const freeAbilitySlots = [...analysis.emptyAbilitySlots];
    const usedAbilities = new Set();
    let spent = 0;
    let outlay = 0;
    for (const step of steps) {
        if (blocked.has(step.group)) continue;
        const isNewAbility = step.group.startsWith("new-ability:");
        const stepOutlay = outlayOf(step.to) - outlayOf(chosen.get(step.group));
        if (spent + step.cost > budget || outlay + stepOutlay > cash || (isNewAbility && !freeAbilitySlots.length) || usedAbilities.has(step.to.hrid)) {
            blocked.add(step.group); // later steps in this slot build on this one
            continue;
        }
        spent += step.cost;
        outlay += stepOutlay;
        if (isNewAbility) {
            chosen.set(step.group, { ...step.to, slot: "ability" + freeAbilitySlots.shift() });
        } else {
            chosen.set(step.group, step.to);
        }
        if (step.to.kind === "ability" && step.to.hrid) usedAbilities.add(step.to.hrid);
    }
    let picks = [...chosen.values()];
    if (picks.some((p) => p.slot === "two_hand")) picks = picks.filter((p) => p.slot !== "off_hand");
    const isWeapon = (p) => p.slot === "main_hand" || p.slot === "two_hand";
    const starter = analysis.starter && !picks.some(isWeapon) ? analysis.starter : null;
    // A better weapon of the new style is bought instead of the starter: it replaces the weapon you wear.
    if (analysis.starter) picks = picks.map((p) => (isWeapon(p) ? { ...p, replaces: analysis.starter.replaces } : p));
    spent = picks.reduce((sum, p) => sum + p.cost, 0) + (starter?.cost || 0);
    outlay = picks.reduce((sum, p) => sum + outlayOf(p), 0) + (starter?.cost || 0);

    const drink = pickConsumable(analysis.drinks, analysis.goal.gold);
    const food = pickConsumable(analysis.food, analysis.goal.gold);
    // The pouch's extra food and the food change must not be the same food, nor of the same kind.
    const data = getClientData();
    if (food.value && !food.value.remove && picks.some((p) => p.extraFood && sameKind(p.extraFood, food.value.hrid, data))) food.value = null;
    // A better ability order is free: the surest clear gain, if any.
    const order = (analysis.orders || []).filter((c) => usable(c) && c.delta >= STOP_TOLERANCE).sort((a, b) => b.delta - a.delta)[0] || null;
    // Trigger changes are free too: the best one for each ability and food, unless the plan
    // takes that ability or food out.
    const gone = new Set([...picks.filter((p) => p.kind === "ability" && p.replaces).map((p) => p.replaces), ...[food.value, drink.value].filter((p) => p?.remove || p?.replaces).map((p) => p.replaces || p.hrid)]);
    const triggers = [];
    for (const c of analysis.triggers || []) {
        if (!usable(c) || c.delta < STOP_TOLERANCE || gone.has(c.hrid) || triggers.some((t) => t.hrid === c.hrid)) continue;
        triggers.push(c);
    }
    return { picks, starter, spent, outlay, drink: drink.value, drinkMax: drink.max, food: food.value, foodMax: food.max, order, triggers };
}

// Puts the abilities named in order into that order, in the slots they hold now;
// abilities the plan swapped in stay where they are.
function reorderAbilities(profile, order) {
    const slots = [];
    profile.abilities.forEach((entry, index) => {
        if (index > 0 && entry && order.includes(entry.hrid)) slots.push(index);
    });
    const entries = slots.map((i) => profile.abilities[i]).sort((a, b) => order.indexOf(a.hrid) - order.indexOf(b.hrid));
    slots.forEach((slot, k) => (profile.abilities[slot] = entries[k]));
}

function putConsumable(list, slot, hrid) { // hrid null empties the slot
    const index = Number(slot.replace(/\D+/g, ""));
    while (list.length <= index) list.push(null);
    list[index] = hrid;
}

export function applyPlan(profile, plan) {
    const result = cloneProfile(profile);
    for (const pick of plan.picks) {
        if (pick.kind === "gear") {
            equip(result, pick.slot, { hrid: pick.hrid, enhancementLevel: pick.enhancementLevel });
            if (pick.extraFood) putConsumable(result.food, "food" + pick.extraFoodSlot, pick.extraFood);
        } else if (pick.kind === "ability" || pick.kind === "abilityLevel") {
            result.abilities[Number(pick.slot.replace("ability", ""))] = pick.hrid ? { hrid: pick.hrid, level: pick.level } : null;
            if (pick.triggers && pick.hrid) result.abilityTriggers = { ...(result.abilityTriggers || {}), [pick.hrid]: pick.triggers };
        } else if (pick.kind === "house") {
            result.houseRooms = { ...result.houseRooms, [pick.hrid]: pick.level };
        }
    }
    if (plan.order) reorderAbilities(result, plan.order.order);
    for (const t of plan.triggers || []) {
        const map = t.target === "ability" ? "abilityTriggers" : "consumableTriggers";
        result[map] = { ...(result[map] || {}), [t.hrid]: t.triggers };
    }
    for (const pick of [plan.drink, plan.food]) {
        if (pick) putConsumable(pick.kind === "food" ? result.food : result.drinks, pick.slot, pick.remove ? null : pick.hrid);
    }
    return result;
}

export async function verifyPlan(pool, profile, plan, zone, settings, onProgress) {
    const variants = [{ kind: "base", profile }, { kind: "plan", profile: applyPlan(profile, plan) }];
    const [base, planned] = await simulateVariants(pool, variants, zone, settings, onProgress);
    return { base: base.result, planned: planned.result };
}

// ---------- a loadout's slots for the next fight ----------
// Rounds: the best sure change to the abilities you know, their order, the drinks and the food
// is put in, and the next round starts from there, until nothing more is sure to help (at most
// LOADOUT_ROUNDS). settings: the advisor's settings with the accuracy's hours and seeds.
// onProgress(done, total, round). Returns { zone, start, final, rounds, before, after } –
// before/after: the setup as it is and as advised (after.consumables: drinks and food an hour).
export const LOADOUT_ROUNDS = 3;

export async function analyzeLoadout(pool, profile, zone, settings, onProgress) {
    const run = { ...settings, budget: 0 };
    let current = profile;
    let before = null;
    let last = null;
    let rounds = 0;
    for (let round = 1; round <= LOADOUT_ROUNDS; round++) {
        const raw = await loadoutRound(pool, current, zone, run, (done, total) => onProgress?.(done, total, round));
        before ||= raw.base;
        last = raw.base;
        const plan = buildPlan(rateUpgrades(raw, run), 0, run.spending);
        if (!plan.picks.length && !plan.order && !plan.drink && !plan.food) break;
        current = applyPlan(current, { picks: plan.picks, order: plan.order, drink: plan.drink, food: plan.food });
        last = null;
        rounds = round;
    }
    // The advised setup measured on its own, for its gain and how fast it uses drinks and food.
    if (!last) [{ result: last }] = await simulateVariants(pool, [{ profile: current }], zone, run, (done, total) => onProgress?.(done, total, rounds + 1));
    return { zone, start: profile, final: current, rounds, before, after: last };
}

// One round, in two steps so a full loadout isn't tried slot by slot: first the setup and
// the setup without each of its abilities, drinks and food – the one whose loss hurts least
// is the weakest of its kind; then the abilities you know (no books to buy), the drinks and
// food in an empty slot, else in place of one of their kind, else in place of the weakest
// one, and the abilities' order. No triggers. Returns a raw analysis as analyzeUpgrades does.
async function loadoutRound(pool, profile, zone, settings, onProgress) {
    const data = getClientData();
    const slots = slotCounts(profile, data);
    const seeds = (n) => Array.from({ length: n }, (_, i) => i);
    const drinks = profile.drinks.slice(0, slots.drinks);
    const food = profile.food.slice(0, slots.food);
    // Each ability taken out (the special's too): the weakest is the one to replace, and taking
    // it out is a change to offer as well.
    const without = abilityRemovals(profile, slots);
    // Taking a drink or food out is also a change to offer (it saves its cost).
    const removals = [...consumableCandidates(profile, "drinks", { onlyUseful: true }), ...consumableCandidates(profile, "food", { onlyUseful: true })].filter((c) => c.remove);
    const baseItem = { profile, seeds: seeds(settings.seeds * BASE_SEED_FACTOR) };
    const first = [baseItem, ...[...without, ...removals].map((c) => ({ profile: c.profile, seeds: seeds(settings.seeds) }))];
    // A guess at the whole round for the progress: the second step is about four times the first.
    const firstRuns = first.reduce((sum, item) => sum + item.seeds.length, 0);
    let planned = firstRuns * 5;
    const [baseRuns, ...stepOne] = await simulateRuns(pool, first, zone, settings.hours, (done) => onProgress?.(done, planned));
    const base = summarize(baseRuns, zone.tier, profile);
    const goal = makeGoal(settings, { xp: xpValue(base, settings), gold: base.loot, healing: base.healing, trial: base.trial?.healing });
    const scored = [...without, ...removals].map((c, i) => ({ ...c, score: score(summarize(stepOne[i], zone.tier, c.profile), goal), runs: stepOne[i] }));
    const weakest = (pick) => scored.filter(pick).sort((a, b) => b.score - a.score)[0] || null;
    const ability = weakest((c) => c.kind === "ability" && c.index > 0);
    const drink = weakest((c) => c.kind === "drinks");
    const meal = weakest((c) => c.kind === "food");
    const index = (c) => (c ? Number(c.slot.replace(/\D+/g, "")) : null);

    const candidates = [
        ...abilityCandidates(profile, 0, ability?.index ?? null),
        ...abilityOrderCandidates(profile),
        ...consumableCandidates(profile, "drinks", { onlyUseful: true, replace: drinks.every(Boolean) ? index(drink) : null }).filter((c) => !c.remove),
        ...consumableCandidates(profile, "food", { onlyUseful: true, replace: food.every(Boolean) ? index(meal) : null }).filter((c) => !c.remove),
    ];
    planned = firstRuns + candidates.length * settings.seeds;
    const items = candidates.map((c) => ({ profile: c.profile, seeds: seeds(settings.seeds) }));
    const runs = await simulateScreened(pool, candidates, items, baseRuns, base, zone, settings, (done, total) => {
        planned = firstRuns + total;
        onProgress?.(firstRuns + done, planned);
    });
    const simulated = [
        ...candidates.map((c, i) => ({ ...c, result: summarize(runs[i], zone.tier, c.profile), runs: runs[i] })),
        ...scored.filter((c) => c.remove).map(({ score: _, ...c }) => ({ ...c, result: summarize(c.runs, zone.tier, c.profile) })),
    ];
    simulated.forEach((c, id) => (c.id = id));
    const emptyAbilitySlots = [];
    for (let i = 1; i <= slots.abilities; i++) if (!profile.abilities[i]) emptyAbilitySlots.push(i);
    const raw = { zone, hours: settings.hours, seedsPerRound: settings.seeds, scope: "loadout", emptyAbilitySlots, starter: null, baseProfile: profile, base, baseRuns, telemetry: null, candidates: simulated };
    // One round of extra runs for promising but uncertain changes.
    await refineUncertain(pool, raw, settings, (done, total) => onProgress?.(planned + done, planned + total));
    return raw;
}
