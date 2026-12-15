// Runs the real analysis code in Node, with an in-process stand-in for the worker pool.
import { readFileSync, readdirSync } from "node:fs";
import { fill } from "../src/data-shim.js";
import { runLabyrinthFrom, runLabyrinthSim, runSim } from "../src/sim-core.js";
import { engineTables, loadClientData, loadPrices } from "../src/game-data.js";
import { buildProfile, toDTO, slotCounts, sameKind } from "../src/profile.js";
import { consumableCandidates, analyzeZones, analyzeUpgrades as analyzeRaw, rateUpgrades, buildPlan, verifyPlan, pickBestZone, xpValue, isSpawnCapped, MAX_ENCOUNTERS_PER_HOUR, uncertainCandidates, refineUncertain, CONFIDENCE_LEVEL, switchStyle } from "../src/analysis.js";
import { fractionalLevel, levelsPerDay, nextPouchGoal } from "../src/levels.js";
import { levelProgress, marketPricer, skillingCharacter } from "../src/skilling.js";
import { selfEnhanceCosts } from "../src/enhancing.js";
import { applyPlan } from "../src/analysis.js";
import { describeTriggers } from "../src/triggers.js";
import { marketEntry } from "../src/game-data.js";
import { styleOfItem, weaponStyle } from "../src/profile.js";
import { studentTCdf, confidenceAboveZero, confidenceGreater } from "../src/stats.js";
import { fixtureCharacter } from "./fixture-character.js";

const [, , dataDir, marketFile] = process.argv;
const log = globalThis.__log;

const clientData = {};
for (const file of readdirSync(dataDir)) clientData[file.replace(".json", "")] = JSON.parse(readFileSync(dataDir + "/" + file, "utf8"));
// The simulator repo has no level table; this synthetic one only exercises the book maths.
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
const market = JSON.parse(readFileSync(marketFile, "utf8"));
globalThis.fetch = async (url) => {
    if (String(url).includes("marketplace.json")) return { ok: true, json: async () => market };
    return { ok: false, status: 404 };
};

const cloneForKinds = (p) => structuredClone(p);
const pool = { runAll: async (jobs, onProgress) => { const out = []; for (const j of jobs) { out.push(await runSim(j)); onProgress?.(out.length, jobs.length); } return out; } };

let failures = 0;
const check = (name, ok, detail = "") => { log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };

const data = await loadClientData({ localStorageUtil: { getInitClientData: () => clientData } });
await loadPrices();
fill(engineTables());

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const profile = buildProfile(character, items, data);
check("levels parsed", profile.levels.magic === 21 && profile.levels.intelligence === 17);
check("equipment parsed", profile.equipment.main_hand?.hrid === "/items/birch_water_staff" && profile.equipment.head?.hrid === "/items/cheese_helmet");
check("ability in slot 1", profile.abilities[1]?.hrid === "/abilities/water_strike" && profile.abilities[1].level === 6);
check("inventory parsed", profile.inventory.some((i) => i.hrid === "/items/linen_gloves"));
const slots = slotCounts(profile, data);
check("slot counts (int 17 → 1 ability slot, 1 food, 1 drink)", slots.abilities === 1 && slots.food === 1 && slots.drinks === 1, JSON.stringify(slots));
const dto = toDTO(profile, data);
check("dto has default triggers", dto.food[0].triggers.length > 0 && dto.abilities[1].triggers.length > 0);
check("current zone", profile.currentZone?.zoneHrid === "/actions/combat/fly");

const settings = { hours: 2, seeds: 4, goldWeight: 0, budget: 2_000_000, maxTier: 1 };
const analyzeUpgrades = async (...args) => rateUpgrades(await analyzeRaw(...args), settings);
const score = (r) => xpValue(r);
let t0 = performance.now();
const zones = await analyzeZones(pool, profile, settings);
log(`zones: ${zones.length} sims in ${(performance.now() - t0).toFixed(0)} ms`);
const best = pickBestZone(zones, settings);
for (const gold of [0, 0.5, 1]) {
    const z = pickBestZone(zones, { ...settings, goldWeight: gold });
    log(`   best zone at gold ${gold}: ${z.zone.zoneHrid} T${z.zone.tier} xp/h ${Math.round(z.result.xpTotal)} profit/day ${Math.round(z.result.profit * 24)}`);
}
check("gold focus picks a zone with at least as much profit", pickBestZone(zones, { ...settings, goldWeight: 1 }).result.profit >= best.result.profit);
check("a best zone is found", !!best, best && `${best.zone.zoneHrid} T${best.zone.tier} ${Math.round(best.result.xpTotal)} xp/h deaths ${best.result.deaths}`);
for (const z of [...zones].sort((a, b) => score(b.result) - score(a.result)).slice(0, 8)) {
    log(`   ${z.zone.zoneHrid.padEnd(34)} T${z.zone.tier} xp/h ${Math.round(z.result.xpTotal)} magic ${Math.round(z.result.xp.magic || 0)} deaths ${z.result.deaths.toFixed(2)} profit ${Math.round(z.result.profit)}`);
}

t0 = performance.now();
const upgrades = await analyzeUpgrades(pool, profile, best.zone, settings);
const nCand = upgrades.gear.length + upgrades.abilities.length + upgrades.drinks.length + upgrades.food.length;
log(`upgrades: ${nCand} candidates in ${(performance.now() - t0).toFixed(0)} ms; base ${Math.round(score(upgrades.base))} xp/h`);
check("no melee/ranged weapons suggested", upgrades.gear.every((c) => !["main_hand", "two_hand"].includes(c.slot) || (data.itemDetailMap[c.hrid].equipmentDetail.combatStats.combatStyleHrids || []).includes("/combat_styles/magic")));
check("enhanced market gear is tested", upgrades.gear.some((c) => c.enhancementLevel > 0 && c.cost > 0), upgrades.gear.filter((c) => c.enhancementLevel > 0).slice(0, 3).map((c) => `${c.hrid}+${c.enhancementLevel}`).join(", "));
const levelUps = upgrades.abilities.filter((c) => c.kind === "abilityLevel");
check("ability level-ups are tested", levelUps.length > 0, levelUps.slice(0, 3).map((c) => `${c.fromLevel}->${c.level}: ${c.books} books, ${Math.round(c.xpDelta)} xp/h`).join("; "));
check("book count matches table", levelUps.every((c) => c.books === Math.max(1, Math.ceil((clientData.levelExperienceTable[c.level] - clientData.levelExperienceTable[6]) / 50))));
check("owned linen gloves cost 0", upgrades.gear.some((c) => c.hrid === "/items/linen_gloves" && c.cost === 0 && c.owned));
{
    // Early screening: a suggestion all but sure to give < 1% stops after one run; none of those is planned.
    const all = [...upgrades.gear, ...upgrades.abilities, ...upgrades.house, ...upgrades.orders, ...upgrades.triggers, ...upgrades.drinks, ...upgrades.food];
    const screened = upgrades.candidates.filter((c) => c.screened);
    check("screening: ruled-out suggestions have one run and no other has fewer than the seeds", screened.every((c) => c.runs.length === 1) && upgrades.candidates.filter((c) => !c.screened).every((c) => c.runs.length >= settings.seeds), `${screened.length} of ${upgrades.candidates.length} ruled out`);
    check("screening: skill levels are never ruled out", !screened.some((c) => c.kind === "skillLevel"));
    const plan = buildPlan(upgrades, settings.budget);
    check("screening: nothing ruled out is on the plan", ![...plan.picks, plan.order, plan.drink, plan.food].filter(Boolean).some((p) => p.screened));
    check("screening: ruled-out rows are far from sure", all.filter((c) => c.screened).every((c) => c.confidence < 0.5));
    // The same analysis again: every run comes from the cache, with the same result.
    let jobs = 0;
    const counting = { runAll: (list, onProgress) => { jobs += list.length; return pool.runAll(list, onProgress); } };
    const again = await analyzeUpgrades(counting, profile, best.zone, settings);
    const same = again.candidates.length === upgrades.candidates.length && again.candidates.every((c, i) => c.result.xpTotal === upgrades.candidates[i].result.xpTotal && c.runs.length === upgrades.candidates[i].runs.length);
    check("cache: the same analysis again simulates nothing and gives the same result", jobs === 0 && same, `${jobs} jobs`);
}
for (const [name, list] of Object.entries({ gear: upgrades.gear, abilities: upgrades.abilities, drinks: upgrades.drinks, food: upgrades.food })) {
    log(` ${name}:`);
    for (const c of list.slice(0, 8)) log(`   ${c.slot.padEnd(10)} ${(c.hrid + (c.enhancementLevel ? "+" + c.enhancementLevel : "") + (c.kind === "abilityLevel" ? " ->" + c.level : "") + (c.extraFood ? "+" + c.extraFood.split("/").pop() : "")).padEnd(40)} cost ${String(c.cost).padStart(8)} xpΔ ${Math.round(c.xpDelta)} gain ${(c.deltaPct * 100).toFixed(1)}% ${c.significant ? "" : "(noise)"}${c.safe ? "" : "(UNSAFE)"} cost/hΔ ${Math.round(c.costPerHourDelta)} deaths ${c.result.deaths.toFixed(2)}`);
}
for (const c of upgrades.abilities.slice(0, 4)) log(`   ability ${c.hrid} lvl ${c.level} replaces ${c.replaces} xpΔ ${Math.round(c.xpDelta)} conf ${c.confidence.toFixed(3)} runs ${c.runs.length} mana ${JSON.stringify(Object.fromEntries(Object.entries(c.result.consumables).map(([k, v]) => [k.split("/").pop(), Math.round(v)])))}`);
log(`   base consumables ${JSON.stringify(Object.fromEntries(Object.entries(upgrades.base.consumables).map(([k, v]) => [k.split("/").pop(), Math.round(v)])))} deaths ${upgrades.base.deaths}`);
const plan = buildPlan(upgrades, settings.budget);
log(" plan: " + plan.picks.map((p) => `${p.slot}:${p.hrid}${p.enhancementLevel ? "+" + p.enhancementLevel : ""}${p.kind === "abilityLevel" ? " lvl" + p.level : ""}${p.extraFood ? "+" + p.extraFood : ""}(${p.cost})`).join(", ") + (plan.drink ? ` + drink ${plan.drink.hrid}` : "") + (plan.drinkMax ? ` (max: ${plan.drinkMax.hrid})` : "") + (plan.food ? ` + food ${plan.food.slot} ${plan.food.hrid}` : "") + ` spent ${plan.spent}`);
check("a useless swap that passed 90% by luck is weeded out by re-runs", !plan.picks.some((p) => p.hrid === "/abilities/fireball"));
check("plan never adds deaths", plan.picks.every((p) => p.safe) && (!plan.drink || plan.drink.safe) && (!plan.food || plan.food.safe));
check("plan within budget", plan.spent <= settings.budget);
check("plan uses each slot once", new Set(plan.picks.map((p) => p.slot)).size === plan.picks.length);
const verified = await verifyPlan(pool, profile, plan, best.zone, settings);
log(` verified: ${Math.round(score(verified.base))} -> ${Math.round(score(verified.planned))}`);
check("plan does not make things worse", score(verified.planned) >= score(verified.base) * 0.98);

// Selling what you take off, combat house rooms and more skill levels.
{
    const hat = upgrades.gear.find((c) => c.slot === "head" && c.cost > 0 && !c.enhance);
    check("resale: what you take off is sold at the bid", !!hat && hat.resale > 0 && Math.abs(hat.cost - Math.max(0, hat.price - hat.resale)) < 1e-6 && hat.sold[0]?.hrid === "/items/cheese_helmet", hat && `${hat.hrid} ${hat.price} − ${Math.round(hat.resale)} = ${Math.round(hat.cost)}`);
    const house = upgrades.house;
    check("house: combat rooms one level up are tested", house.length > 0 && house.every((c) => data.houseRoomDetailMap[c.hrid].usableInActionTypeMap["/action_types/combat"] && c.level === 1), house.map((c) => `${c.name} ${Math.round(c.cost)} ${(c.deltaPct * 100).toFixed(1)}%`).join(", "));
    const mystical = house.find((c) => c.hrid === "/house_rooms/mystical_study");
    check("house: cost is coins plus materials at the ask", !!mystical && Math.abs(mystical.cost - mystical.materials.reduce((sum, m) => sum + m.count * m.price, 0)) < 1e-6 && mystical.materials.some((m) => m.hrid === "/items/coin"));
    const skills = [...new Set(upgrades.levels.map((c) => c.hrid))].sort();
    check("levels: only the skills magic uses", skills.join(",") === "attack,defense,intelligence,magic,stamina", skills.join(","));
    const magic5 = upgrades.levels.find((c) => c.hrid === "magic" && c.level === profile.levels.magic + 5);
    check("levels: +5 Magic helps and says how long it takes", !!magic5 && magic5.delta > 0 && magic5.hoursToReach > 0, magic5 && `${(magic5.deltaPct * 100).toFixed(1)}% in ${magic5.hoursToReach.toFixed(1)} h`);
    check("levels: never on the shopping list", !plan.picks.some((p) => p.kind === "skillLevel"));
    check("ability order: one ability, nothing to reorder", upgrades.orders.length === 0);
}

// Enhancing gear yourself, from the copy you wear or a +0 bought for it.
{
    const who = skillingCharacter(character, items, data);
    const pricer = marketPricer((hrid) => marketEntry(hrid, 0), data, "bid");
    const quick = { ...settings, hours: 1, seeds: 2, enhanceCost: (hrid, starts) => selfEnhanceCosts(hrid, who, data, pricer, starts) };
    const t1 = performance.now();
    const raw2 = await analyzeRaw(pool, profile, best.zone, quick);
    const rated2 = rateUpgrades(raw2, quick);
    log(`   self-enhance analysis: ${raw2.candidates.length} candidates (${upgrades.candidates.length} without) in ${(performance.now() - t1).toFixed(0)} ms`);
    const t2 = performance.now();
    const equipment = Object.values(data.itemDetailMap).filter((i) => i.equipmentDetail && i.enhancementCosts?.length);
    for (const i of equipment) quick.enhanceCost(i.hrid, [0, 3]);
    log(`   self-enhance costs for all ${equipment.length} enhanceable items: ${(performance.now() - t2).toFixed(0)} ms`);
    const made = raw2.candidates.filter((c) => c.enhance);
    check("self-enhance: some +levels are cheaper to make than to buy", made.length > 0, made.slice(0, 4).map((c) => `${c.hrid.split("/").pop()}+${c.enhancementLevel} ${Math.round(c.price)} (${c.enhance.start} +${c.enhance.from})`).join(", "));
    const worn = made.filter((c) => c.enhance.start === "worn");
    check("self-enhance: the copy you wear is enhanced further, nothing sold", worn.length > 0 && worn.every((c) => c.resale === 0 && c.replaces.hrid === c.hrid && c.enhancementLevel > c.replaces.enhancementLevel), worn.slice(0, 3).map((c) => `${c.hrid.split("/").pop()} +${c.enhance.from}→+${c.enhancementLevel} ${Math.round(c.cost)}`).join(", "));
    const bought = made.find((c) => c.enhance.start === "buy");
    check("self-enhance: from a bought +0 the price includes it", !bought || Math.abs(bought.price - bought.enhance.basePrice - bought.enhance.cost) < 1e-6);
    check("self-enhance: never more than the listing for that +level", made.every((c) => { const ask = marketEntry(c.hrid, c.enhancementLevel)?.a; return !(ask > 0) || c.price <= ask; }));
    check("self-enhance: within budget after resale", raw2.candidates.filter((c) => c.kind === "gear").every((c) => c.cost <= quick.budget));
    const plan2 = buildPlan(rated2, quick.budget);
    check("self-enhance: plan within budget", plan2.spent <= quick.budget);
}

// Ability order: every order of the abilities in the normal slots the game can cast, the best one applied by hrid.
// The game moves abilities without a cooldown (Water Strike) behind the rest, so only the others' order varies.
{
    const p4 = structuredClone(profile);
    p4.levels.intelligence = 60;
    p4.abilities = [null, { hrid: "/abilities/water_strike", level: 6 }, { hrid: "/abilities/ice_spear", level: 1 }, { hrid: "/abilities/flame_blast", level: 1 }, null];
    const dto4 = toDTO(p4, data);
    check("battle order: abilities without a cooldown go last", dto4.abilities.slice(1).map((a) => a?.hrid.split("/").pop()).join() === "ice_spear,flame_blast,water_strike", dto4.abilities.slice(1).map((a) => a?.hrid).join());
    const quick = { ...settings, hours: 1, seeds: 2 };
    const raw4 = await analyzeRaw(pool, p4, best.zone, quick);
    const rated4 = rateUpgrades(raw4, quick);
    const orders = raw4.candidates.filter((c) => c.kind === "abilityOrder");
    check("ability order: only the one other order the game casts is tested", orders.length === 1 && orders[0].order.join() === "/abilities/flame_blast,/abilities/ice_spear,/abilities/water_strike" && orders[0].was[0] === "/abilities/ice_spear", orders.map((c) => c.order.map((h) => h.split("/").pop()).join(">") + " (was " + c.was.map((h) => h.split("/").pop()).join(">") + ")").join(" | "));
    const order = orders[0].order;
    const applied = applyPlan(p4, { picks: [], order: { order } });
    check("ability order: applied to the slots in that order", applied.abilities.slice(1, 4).map((a) => a.hrid).join() === order.join() && applied.abilities[3].level === 6);
    const swapped = applyPlan(p4, { picks: [{ kind: "ability", slot: "ability3", hrid: "/abilities/entangle", level: 1 }], order: { order } });
    check("ability order: an ability the plan swaps in keeps its slot", swapped.abilities[3].hrid === "/abilities/entangle" && swapped.abilities[1].hrid === "/abilities/ice_spear" && swapped.abilities[2].hrid === "/abilities/water_strike");
    const plan4 = buildPlan(rated4, quick.budget);
    check("ability order: a recommended order is significant and safe", !plan4.order || (plan4.order.significant && plan4.order.safe && plan4.order.delta > 0), plan4.order ? plan4.order.order.join(">") : "keep the order");
}

// Triggers: changes worked out from the measured runs of the setup, simulated like any suggestion,
// free on the plan, applied to the profile; the same analysis again comes from the cache.
{
    const pt = structuredClone(profile);
    for (const skill of Object.keys(pt.levels)) pt.levels[skill] = 60;
pt.levels.intelligence = 90;
    pt.abilities = [null, { hrid: "/abilities/flame_blast", level: 10 }, { hrid: "/abilities/ice_spear", level: 10 }, { hrid: "/abilities/heal", level: 10 }, { hrid: "/abilities/fireball", level: 10 }];
    pt.abilityTriggers = {};
    const zoneT = { zoneHrid: "/actions/combat/swamp_planet", tier: 0 };
    const quick = { ...settings, hours: 1, seeds: 2, scope: "abilities" };
    let jobs = 0;
    const counting = { runAll: (list, onProgress) => { jobs += list.length; return pool.runAll(list, onProgress); } };
    let t0 = performance.now();
    const rawT = await analyzeRaw(counting, pt, zoneT, quick);
    log(`triggers: ${jobs} sims in ${(performance.now() - t0).toFixed(0)} ms`);
    const ratedT = rateUpgrades(rawT, quick);
    const tried = rawT.candidates.filter((c) => c.kind === "trigger");
    check("triggers: changes are tried, from the measured runs", tried.length > 0, tried.map((c) => `${c.hrid.split("/").pop()} ${c.rule}: ${describeTriggers(c.triggers, data)}`).join(" | "));
    check("triggers: whole numbers only", tried.every((c) => c.triggers.every((t) => Number.isInteger(t.value))));
    check("triggers: Heal's scratch trigger is questioned", tried.some((c) => c.hrid === "/abilities/heal" && c.rule === "heal"));
    check("triggers: abilities only – no gear, house, levels or consumables", rawT.candidates.every((c) => ["ability", "abilityLevel", "abilityOrder", "trigger"].includes(c.kind)), [...new Set(rawT.candidates.map((c) => c.kind))].join());
    check("triggers: one row per ability or food", new Set(ratedT.triggers.map((c) => c.hrid)).size === ratedT.triggers.length);
    log("   " + ratedT.triggers.map((c) => `${c.hrid.split("/").pop()} → ${describeTriggers(c.triggers, data)} ${(c.deltaPct * 100).toFixed(1)}% sure ${Math.round(c.confidence * 100)}%`).join("\n   "));
    const planT = buildPlan(ratedT, quick.budget);
    check("triggers: the plan's trigger changes are significant, safe and one per ability", planT.triggers.every((c) => c.significant && c.safe && c.delta > 0) && new Set(planT.triggers.map((c) => c.hrid)).size === planT.triggers.length, planT.triggers.map((c) => c.hrid.split("/").pop()).join());
    const change = tried[0];
    const appliedT = applyPlan(pt, { picks: [], triggers: [change] });
    const dtoT = toDTO(appliedT, data);
    const where = change.target === "ability" ? dtoT.abilities.find((a) => a?.hrid === change.hrid) : dtoT.food.find((f) => f?.hrid === change.hrid);
    check("triggers: applied to the profile and the simulation", JSON.stringify(where.triggers) === JSON.stringify(change.triggers));
    const first = jobs;
    jobs = 0;
    await analyzeRaw(counting, pt, zoneT, quick);
    check("triggers: the same analysis again, trigger variants and all, comes from the cache", first > 0 && jobs === 0, `${first} sims the first time, ${jobs} the second`);
}

// Same simulations, gold focus: no re-simulation, and running costs now count against a drink.
const raw = upgrades;
{
    const before = uncertainCandidates(raw, settings).length;
    const refined = await refineUncertain(pool, raw, settings);
    const rerated = rateUpgrades(raw, settings);
    const extra = rerated.gear.filter((c) => c.runs.length > settings.seeds).length;
    log(`   refinement: ${before} uncertain before, ${refined} refined, ${extra} gear rows now have extra runs; base runs ${raw.baseRuns.length}`);
    check("refinement adds runs to uncertain suggestions", refined === 0 || extra > 0);
    check("the current setup got extra runs up front", raw.baseRuns.length === settings.seeds * 3);
}
const goldRated = rateUpgrades(raw, { ...settings, goldWeight: 1 });
const goldPlan = buildPlan(goldRated, settings.budget);
log(" gold-focus plan: " + goldPlan.picks.map((p) => `${p.hrid.split("/").pop()}${p.enhancementLevel ? "+" + p.enhancementLevel : ""}(${p.cost})`).join(", ") + (goldPlan.drink ? ` + drink ${goldPlan.drink.hrid} (${Math.round(goldPlan.drink.profitDelta * 24)}/day)` : " + no drink"));
check("gold focus: a recommended drink must pay for itself", !goldPlan.drink || goldPlan.drink.profitDelta > 0);
check("gold focus: every pick raises profit", goldPlan.picks.every((p) => p.profitDelta > 0));
const mixed = rateUpgrades(raw, { ...settings, goldWeight: 0.5 });
check("re-rating does not change the simulations", mixed.base === raw.base && mixed.gear.length === raw.gear.length);

// Scenario 2: already wearing the best +0 gear for Magic 21 (like a real player who followed the first plan).
{
    const geared = fixtureCharacter();
    const gear = { main_hand: "cedar_water_staff", head: "linen_hat", body: "linen_robe_top", legs: "linen_robe_bottoms", feet: "linen_boots", hands: "linen_gloves", pouch: "small_pouch" };
    geared.characterItems = Object.entries(gear).map(([slot, name], i) => ({ hash: "g" + i, itemHrid: "/items/" + name, itemLocationHrid: "/item_locations/" + slot, enhancementLevel: 0, count: 1 }));
    geared.actionTypeFoodSlotsMap["/action_types/combat"] = [{ itemHrid: "/items/donut" }, { itemHrid: "/items/plum_gummy" }];
    const gearedItems = new Map(geared.characterItems.map((i) => ["h:" + i.hash, i]));
    const p2 = buildProfile(geared, gearedItems, data);
    const a2 = await analyzeUpgrades(pool, p2, best.zone, settings);
    const plan2 = buildPlan(a2, settings.budget);
    const plan2all = buildPlan(a2, settings.budget, "all");
    log(" scenario 2 plan (all in): " + plan2all.picks.map((p) => `${p.hrid.split("/").pop()}+${p.enhancementLevel ?? ""}(${p.cost})`).join(", ") + ` spent ${plan2all.spent}`);
    log(` scenario 2 base ${Math.round(score(a2.base))} xp/h; top gear: ` + a2.gear.slice(0, 5).map((c) => `${c.hrid.split("/").pop()}+${c.enhancementLevel} ${(c.deltaPct * 100).toFixed(1)}% ${c.cost}`).join(", "));
    log(" scenario 2 plan: " + plan2.picks.map((p) => `${p.hrid.split("/").pop()}+${p.enhancementLevel ?? ""}(${p.cost})`).join(", ") + ` spent ${plan2.spent}`);
    check("scenario 2: only upgrades of worn items or new slots are suggested for gear", a2.gear.filter((c) => p2.equipment[c.slot]?.hrid === c.hrid).every((c) => c.enhancementLevel > 0));
}

// Scenario 3: Medium Pouch (2 drink slots) with two drinks and a gold focus. Dropping a drink must be
// offered as "stop using", never disguised as buying a pouch with fewer slots.
{
    const c3 = fixtureCharacter();
    const gear = { main_hand: "cedar_water_staff", head: "linen_hat", body: "linen_robe_top", legs: "linen_robe_bottoms", feet: "linen_boots", hands: "linen_gloves", pouch: "medium_pouch" };
    c3.characterItems = Object.entries(gear).map(([slot, name], i) => ({ hash: "m" + i, itemHrid: "/items/" + name, itemLocationHrid: "/item_locations/" + slot, enhancementLevel: slot === "pouch" ? 1 : 0, count: 1 }));
    c3.actionTypeFoodSlotsMap["/action_types/combat"] = [{ itemHrid: "/items/donut" }, { itemHrid: "/items/plum_gummy" }];
    c3.actionTypeDrinkSlotsMap["/action_types/combat"] = [{ itemHrid: "/items/intelligence_coffee" }, { itemHrid: "/items/ultra_magic_coffee" }];
    const p3 = buildProfile(c3, new Map(c3.characterItems.map((i) => ["h:" + i.hash, i])), data);
    p3.totalLevel = 260;
    const raw3 = await analyzeRaw(pool, p3, best.zone, settings);
    const gold3 = rateUpgrades(raw3, { ...settings, goldWeight: 0.7 });
    const plan3 = buildPlan(gold3, settings.budget);
    const pouchDowngrades = gold3.gear.filter((c) => c.slot === "pouch" && slotCounts(c.profile, data).drinks < 2);
    check("scenario 3: no pouch with fewer slots is suggested", pouchDowngrades.length === 0, pouchDowngrades.map((c) => c.hrid).join(", "));
    const removals = gold3.drinks.filter((c) => c.remove);
    log("   scenario 3 removals: " + removals.map((c) => `${c.hrid.split("/").pop()} gain ${(c.delta * 100).toFixed(1)}% saves ${Math.round(-c.costPerHourDelta * 24)}/day xpΔ ${Math.round(c.xpDelta)}`).join("; "));
    check("scenario 3: stopping each drink is evaluated", removals.length === 2);
    for (const c of gold3.drinks.slice(0, 5)) log(`   drink ${c.remove ? "stop " : ""}${c.hrid.split("/").pop()} replaces ${c.replaces?.split("/").pop()} gain ${(c.delta * 100).toFixed(1)}% costΔ/day ${Math.round(c.costPerHourDelta * 24)} xpΔ ${Math.round(c.xpDelta)} sig ${c.significant} safe ${c.safe}`);
    log("   scenario 3 plan drink: " + (plan3.drink ? `${plan3.drink.remove ? "stop " : ""}${plan3.drink.hrid}` : "none"));
    check("scenario 3: plan stops the expensive drink under a gold focus", plan3.drink?.remove && plan3.drink.hrid === "/items/ultra_magic_coffee");
}

// Synthetic candidates for plan tests: 4 runs whose per-seed luck is shared, so every
// difference between them is exact (confidence 1 when positive).
const LUCK = [0.003, -0.002, 0.001, -0.002];
const synth = (fields) => ({ significant: true, safe: true, confidence: 0.99, costPerHourDelta: 0, ...fields,
    runs: LUCK.map((l, seed) => ({ seed, xp: {}, xpTotal: 1 + fields.delta + l, profit: 0 })) });
const synthGoal = { gold: 0, xpRef: 1, goldRef: 1 };

// Regression (real report): Fireball 19→20 gave +0.8% (below the 1% minimum) and made the plan skip
// the whole slot, although 19→21 gave +1.4% at the best value. Numbers from that analysis.
{
    const lvl = (level, cost, delta) => synth({ kind: "abilityLevel", slot: "ability1", hrid: "/abilities/fireball", level, cost, delta });
    const boom = synth({ kind: "gear", slot: "two_hand", hrid: "/items/gobo_boomstick", enhancementLevel: 5, cost: 192000, delta: 0.011 });
    const analysis = { goal: synthGoal, emptyAbilitySlots: [], gear: [boom], drinks: [], food: [],
        abilities: [lvl(20, 71000, 0.008), lvl(21, 162000, 0.014), lvl(22, 273000, 0.006), lvl(24, 536000, 0.018), lvl(29, 1460000, 0.027)] };
    const p = buildPlan(analysis, 2_000_000);
    const fb = p.picks.find((x) => x.slot === "ability1");
    check("plan: a too-small first step no longer hides a good bigger one", fb?.level === 21, fb ? `picked level ${fb.level}` : "fireball skipped");
}

// Deaths are only waiting time, already in the XP an hour (v0.105.0 removed "accept rare deaths"): the top XP wins.
{
    const r = (xpTotal, deaths) => ({ xp: { magic: xpTotal * 0.44 }, xpTotal, deaths, loot: 1000, profit: 1000 });
    const zs = [
        { zone: { zoneHrid: "safe", tier: 0 }, result: r(8000, 0) },
        { zone: { zoneHrid: "rare", tier: 1 }, result: r(12000, 0.25) },
        { zone: { zoneHrid: "deadly", tier: 2 }, result: r(20000, 3) },
    ];
    check("deaths are waiting time: the zone with the most XP an hour wins", pickBestZone(zs, settings).zone.zoneHrid === "deadly");
}

// Real report: "Orange Gummy instead of Blueberry Cake" (+0 XP, saves the cake's cost) won over
// "stop using Blueberry Cake" by noise only. Stopping needs no purchase and should win.
{
    const food = (extra) => synth({ kind: "food", slot: "food1", costPerHourDelta: -11900, ...extra });
    const analysis = { goal: { ...synthGoal, gold: 0.3 }, emptyAbilitySlots: [], gear: [], abilities: [], drinks: [],
        food: [food({ hrid: "/items/orange_gummy", replaces: "/items/blueberry_cake", delta: 0.012 }), food({ hrid: "/items/blueberry_cake", remove: true, replaces: "/items/blueberry_cake", delta: 0.0115 })] };
    const p = buildPlan(analysis, 2_000_000);
    check("plan: stopping a food beats an equivalent swap", p.food?.remove === true, p.food ? `${p.food.remove ? "stop " : ""}${p.food.hrid}` : "none");
}

// Statistics: Student t against table values, and a step that is only noise is not bought.
check("t-distribution matches tables", [[1.638, 3, 0.9], [2.353, 3, 0.95], [2.228, 10, 0.975]].every(([t, df, p]) => Math.abs(studentTCdf(t, df) - p) < 0.001));
check("confidence of clearly positive differences is high", confidenceAboveZero([0.02, 0.03, 0.025, 0.028]) > 0.99);
// Welch: t = 1/sqrt(1/3+1/3) = 1.2247, df = 4 -> 0.8562 (tables).
check("Welch t-test matches a hand calculation", Math.abs(confidenceGreater([1, 2, 3], [0, 1, 2]) - 0.8562) < 0.001, confidenceGreater([1, 2, 3], [0, 1, 2]).toFixed(4));
// Real case: one rare death in one base run must not make a no-op look like a sure improvement.
{
    const base = [1, 1.002, 0.998, 0.955, 1.001, 0.999, 1.0, 1.003, 0.997, 1.0, 1.001, 0.999];
    const noop = [1.001, 0.999, 1.002, 0.998];
    check("a rare death in the base does not fake confidence", confidenceGreater(noop, base) < 0.9, confidenceGreater(noop, base).toFixed(3));
}
{
    // +5 looks 0.6% better than +4 only because of its luck on one seed: the plan keeps +4.
    const noisy = (enh, cost, luck) => ({ ...synth({ kind: "gear", slot: "head", hrid: "/items/x", enhancementLevel: enh, cost, delta: 0 }),
        runs: luck.map((l, seed) => ({ seed, xp: {}, xpTotal: 1 + l, profit: 0 })) });
    const plus4 = noisy(4, 100000, [0.03, 0.031, 0.029, 0.03]);
    const plus5 = noisy(5, 300000, [0.03, 0.031, 0.029, 0.054]);
    plus4.delta = 0.03; plus5.delta = 0.036;
    const p = buildPlan({ goal: synthGoal, emptyAbilitySlots: [], gear: [plus5, plus4], abilities: [], drinks: [], food: [] }, 2_000_000, "all");
    check("plan: a pricier option that is better only by luck is not bought", p.picks[0]?.enhancementLevel === 4, p.picks.map((x) => "+" + x.enhancementLevel).join(","));
}

// Total level: XP counted as levels, and fighting with another style.
{
    const table = clientData.levelExperienceTable;
    check("fractional level", fractionalLevel(table, table[10]) === 10 && Math.abs(fractionalLevel(table, (table[10] + table[11]) / 2) - 10.5) < 1e-9);
    const day = 5000;
    check("the same XP gives more levels in a low skill", levelsPerDay(table, table[5], day) > 3 * levelsPerDay(table, table[60], day),
        `${levelsPerDay(table, table[5], day).toFixed(2)} vs ${levelsPerDay(table, table[60], day).toFixed(3)}`);
    check("next pouch goal at 709 is 750", nextPouchGoal(709, data)?.level === 750 && nextPouchGoal(709, data).hrid === "/items/giant_pouch");
    const who = { levels: { "/skills/milking": 10, "/skills/tailoring": 80 }, experience: {} };
    const xpOf = levelProgress(who, data, true);
    check("skilling: levels rank a low skill above a high one for the same XP", xpOf({ skill: "/skills/milking", xpPerDay: day }) > xpOf({ skill: "/skills/tailoring", xpPerDay: day }));
    check("skilling: without count levels it is plain XP", levelProgress(who, data, false)({ skill: "/skills/milking", xpPerDay: day }) === day);

    check("fixture fights with magic", weaponStyle(profile, data) === "magic");
    const same = switchStyle(profile, "magic", 1e6);
    check("same style: no starter weapon", same.starter === null && same.profile === profile);
    const ranged = switchStyle(profile, "ranged", 2_000_000);
    const starterItem = ranged.starter && data.itemDetailMap[ranged.starter.hrid];
    check("ranged: a starter bow or crossbow that trains Ranged", styleOfItem(starterItem) === "ranged" && starterItem.equipmentDetail.combatStats.primaryTraining === "/skills/ranged" && weaponStyle(ranged.profile, data) === "ranged",
        ranged.starter && `${ranged.starter.hrid} ${ranged.starter.cost}`);
    check("ranged: the staff is gone", !ranged.profile.equipment.main_hand || ranged.profile.equipment.main_hand.hrid !== "/items/birch_water_staff");
    check("no weapon within budget is reported", switchStyle(profile, "ranged", 0).missing === "ranged");
    const melee = switchStyle(profile, "melee", 2_000_000);
    check("melee: the starter trains Melee", data.itemDetailMap[melee.starter.hrid].equipmentDetail.combatStats.primaryTraining === "/skills/melee", melee.starter.hrid);

    const quick = { hours: 1, seeds: 2, goldWeight: 0, budget: 2_000_000 - ranged.starter.cost, maxTier: 0, starter: ranged.starter };
    const zone = { zoneHrid: "/actions/combat/fly", tier: 0 };
    const raw = await analyzeRaw(pool, ranged.profile, zone, quick);
    const asXp = rateUpgrades(raw, quick);
    const asLevels = rateUpgrades(raw, { ...quick, countLevels: true });
    check("ranged: only ranged weapons are tested", asXp.gear.filter((c) => ["main_hand", "two_hand"].includes(c.slot)).every((c) => styleOfItem(data.itemDetailMap[c.hrid]) === "ranged"));
    check("ranged: ranged XP is earned", (raw.base.xp.ranged || 0) > 0, `${Math.round(raw.base.xp.ranged || 0)} ranged xp/h`);
    check("count levels: the value is levels per hour", raw.base.levels > 0 && xpValue(raw.base, { countLevels: true }) === raw.base.levels && xpValue(raw.base, {}) === raw.base.xpTotal,
        `${(raw.base.levels * 24).toFixed(2)} levels/day`);
    const plan = buildPlan(asLevels, quick.budget + ranged.starter.cost, "all");
    const weaponPick = plan.picks.find((p) => p.slot === "main_hand" || p.slot === "two_hand");
    check("plan: the starter is bought unless a better weapon replaces it", weaponPick ? plan.starter === null : plan.starter?.hrid === ranged.starter.hrid);
    check("plan: the starter is counted in what is spent", plan.spent === plan.picks.reduce((sum, p) => sum + p.cost, 0) + (plan.starter?.cost || 0));
    // A focus charm on the lowest skill should gain more levels than on Ranged itself... at Ranged 1 the opposite: Ranged's own levels are cheapest.
    const charms = asLevels.gear.filter((c) => c.slot === "charm").map((c) => `${c.hrid.split("/").pop()} ${(c.deltaPct * 100).toFixed(0)}%`);
    log("   count levels, ranged charms: " + charms.slice(0, 4).join(", "));
}

// Encounters are capped at one per 3 s; a strong setup in the easiest zone hits that cap.
check("spawn cap is 1200 encounters/h", MAX_ENCOUNTERS_PER_HOUR === 1200);
{
    const easiest = zones.find((z) => z.zone.zoneHrid === "/actions/combat/fly" && z.zone.tier === 0);
    log(`   fly T0 encounters/h ${Math.round(easiest.result.encounters)} capped ${isSpawnCapped(easiest.result)}`);
}

// Determinism: same seed, same result.
const job = { player: dto, zoneHrid: "/actions/combat/fly", tier: 0, hours: 1, seed: 42, extraBuffs: [] };
const a = await runSim(job), b = await runSim(job);
check("seeded runs are reproducible", a.xpTotal === b.xpTotal && a.deaths === b.deaths);
check("Math.random restored after sim", Math.random !== undefined && Math.random() !== Math.random());

// One consumable of each kind: a second instant mana food, or another tier of a coffee, only takes the first one's place.
{
    const mage = cloneForKinds(buildProfile(character, items, data));
    mage.equipment.pouch = { hrid: "/items/medium_pouch", enhancementLevel: 0 }; // 2 food and 2 drink slots
    mage.food = ["/items/orange_gummy", null];
    mage.drinks = ["/items/intelligence_coffee", null];
    check("kinds: two gummies are the same kind, a gummy and a yogurt are not", sameKind("/items/orange_gummy", "/items/apple_gummy", data) && !sameKind("/items/orange_gummy", "/items/apple_yogurt", data) && !sameKind("/items/orange_gummy", "/items/donut", data));
    check("kinds: coffee tiers are the same kind", sameKind("/items/intelligence_coffee", "/items/super_intelligence_coffee", data) && !sameKind("/items/intelligence_coffee", "/items/wisdom_coffee", data));
    const food = consumableCandidates(mage, "food").filter((c) => !c.remove);
    const apple = food.filter((c) => c.hrid === "/items/apple_gummy");
    check("food: a gummy only replaces the gummy, never goes in the free slot", apple.length > 0 && apple.every((c) => c.slot === "food0" && c.replaces === "/items/orange_gummy"), JSON.stringify(apple.map((c) => c.slot)));
    check("food: another kind goes in the free slot", food.some((c) => c.hrid === "/items/apple_yogurt" && c.slot === "food1") && food.some((c) => c.hrid === "/items/donut" && c.slot === "food1"));
    check("food: no candidate has two of a kind", food.every((c) => { const f = c.profile.food.filter(Boolean); return f.every((a, i) => f.every((b, j) => i === j || !sameKind(a, b, data))); }));
    const drinks = consumableCandidates(mage, "drinks").filter((c) => c.hrid === "/items/super_intelligence_coffee");
    check("drinks: a better tier replaces the coffee it upgrades, not the free slot", drinks.length > 0 && drinks.every((c) => c.slot === "drinks0"));
    check("drinks: another coffee goes in the free slot", consumableCandidates(mage, "drinks").some((c) => c.hrid === "/items/wisdom_coffee" && c.slot === "drinks1"));
}

// 🧭 A Labyrinth fight from where it stands (the live chance): a room level where the test mage wins
// some and loses some from the start, then the same room from better and worse spots.
{
    const room = { player: dto, extraBuffs: [], monsterHrid: "/monsters/giant_scorpion" };
    let level = null;
    let start = null;
    for (const l of [1, 2, 3, 5, 10]) {
        const r = await runLabyrinthSim({ ...room, roomLevel: l, attempts: 30, seed: 11 });
        if (r.wins / r.attempts <= 0.85 && r.wins > 0) {
            level = l;
            start = r.wins / r.attempts;
            break;
        }
    }
    check("live: a level with losses found", level !== null, `level ${level} win ${start}`);
    if (level !== null) {
        const from = async (f, seed = 5) => {
            const r = await runLabyrinthFrom({ ...room, roomLevel: level, from: f, attempts: 60, seed });
            return { ...r, win: r.wins / r.attempts };
        };
        const fresh = await from({ monsterHp: 1, hp: 1, mp: 1, seconds: 120 });
        const nearlyDead = await from({ monsterHp: 0.03, hp: 1, mp: 1, seconds: 100 });
        const hurt = await from({ monsterHp: 1, hp: 0.05, mp: 0.1, seconds: 120 });
        const noTime = await from({ monsterHp: 1, hp: 1, mp: 1, seconds: 0.5 });
        log(`   live at level ${level}: start ${start}, from the start ${fresh.win}, monster at 3% ${nearlyDead.win}, you at 5% ${hurt.win}, 0.5 s left ${noTime.win}`);
        check("live: from the start about as the room's simulation", fresh.attempts === 60 && Math.abs(fresh.win - start) <= 0.3, `${fresh.win} vs ${start}`);
        check("live: the monster nearly dead wins more", nearlyDead.win >= fresh.win && nearlyDead.win >= 0.9, `${nearlyDead.win}`);
        check("live: you nearly dead win less", hurt.win <= fresh.win, `${hurt.win} vs ${fresh.win}`);
        check("live: no time left: no win, all timeouts", noTime.wins === 0 && noTime.timeouts === 60, JSON.stringify(noTime));
    }
}

log(failures ? `${failures} FAILED` : "ALL PASSED");
process.exitCode = failures ? 1 : 0;
