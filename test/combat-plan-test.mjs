// ⚔ The combat plan on the Pi (dist/pi-combat-plan.mjs, built from pi/combat-plan-entry.js and
// src/combat-plan.js): run for the test character as the Pi runs it – the plan's settings, the
// Labyrinth's loadouts, the 📈 plan's snapshot and plan, the game data gzipped, a market file –
// and the store around it.
//   node test/combat-plan-test.mjs        (after npm run build)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { buildProfile } from "../src/profile.js";
import { chooseSkilling, combatPlanSettings, decidePlan, planKey, skillingAt } from "../src/combat-plan.js";
import { buildPlan } from "../src/analysis.js";
import { openCombatPlan } from "../pi/combat-plan-store.mjs";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

// Pure parts first.
{
    // Buy before you sell: the full price must fit in the coins at hand, not only the price less
    // what the old piece fetches (a +N can take long to sell).
    const LUCK = [0, 0.001, -0.001, 0.0005];
    const synth = (f) => ({ significant: true, safe: true, confidence: 0.99, costPerHourDelta: 0, ...f, runs: LUCK.map((l, seed) => ({ seed, xp: {}, xpTotal: 1 + f.delta + l, profit: 0 })) });
    const ring = synth({ kind: "gear", slot: "ring", hrid: "/items/ring_of_critical_strike", enhancementLevel: 5, price: 40e6, resale: 6e6, cost: 34e6, delta: 0.1 });
    const earrings = synth({ kind: "gear", slot: "earrings", hrid: "/items/earrings_of_critical_strike", enhancementLevel: 0, price: 8e6, resale: 6.4e6, cost: 1.6e6, delta: 0.05 });
    const analysis = { goal: { gold: 0, xpRef: 1, goldRef: 1 }, emptyAbilitySlots: [], gear: [ring, earrings], abilities: [], drinks: [], food: [] };
    const net = buildPlan(analysis, 40e6, "all");
    const gross = buildPlan(analysis, 40e6, "all", { cash: 40e6 });
    check("buy before sell: without cash both fit on cost after the sales", net.picks.length === 2 && net.spent === 35.6e6 && net.outlay === 48e6, `${net.picks.length} picks, spent ${net.spent}, outlay ${net.outlay}`);
    check("buy before sell: with 40M at hand only what its full price allows", gross.picks.length === 1 && gross.outlay <= 40e6, gross.picks.map((p) => p.slot).join(",") + ` outlay ${gross.outlay}`);
}
{
    // Decisive: a swap that sells for more than it costs still has to give 2% (gear you wear) or
    // 1%, the old piece's resale counts at 80% in the decision (all of it in the coins), and a
    // coin is worth the skilling it spares.
    const LUCK = [0, 0.001, -0.001, 0.0005];
    const synth = (f) => ({ significant: true, safe: true, confidence: 0.99, costPerHourDelta: 0, ...f, runs: LUCK.map((l, seed) => ({ seed, xp: {}, xpTotal: 1 + f.delta + l, profit: 0 })) });
    const worn = (hrid, enhancementLevel) => ({ hrid, enhancementLevel });
    const ring = synth({ kind: "gear", slot: "ring", hrid: "/items/ring_of_critical_strike", enhancementLevel: 3, price: 13e6, resale: 24e6, cost: 0, delta: 0.0072, replaces: worn("/items/ring_of_regeneration", 5) });
    const neck = synth({ kind: "gear", slot: "neck", hrid: "/items/necklace_of_wisdom", enhancementLevel: 0, price: 13e6, resale: 13.4e6, cost: 0, delta: 0.025, replaces: worn("/items/necklace_of_speed", 0) });
    const body = synth({ kind: "gear", slot: "body", hrid: "/items/flaming_robe_top", enhancementLevel: 10, price: 5.2e6, resale: 0.27e6, cost: 4.93e6, delta: 0.015, replaces: worn("/items/flaming_robe_top", 5) });
    const feet = synth({ kind: "gear", slot: "feet", hrid: "/items/sorcerer_boots", enhancementLevel: 12, price: 24e6, resale: 1.34e6, cost: 22.66e6, delta: 0.021, replaces: worn("/items/sorcerer_boots", 7) });
    const book = synth({ kind: "abilityLevel", slot: "ability2", hrid: "/abilities/smoke_burst", level: 41, price: 7.5e6, cost: 7.5e6, delta: 0.012 });
    const fireball = synth({ kind: "abilityLevel", slot: "ability1", hrid: "/abilities/fireball", level: 62, price: 53e6, cost: 53e6, delta: 0.029 });
    const analysis = { goal: { gold: 0, xpRef: 1, goldRef: 1 }, emptyAbilitySlots: [], gear: [ring, neck, body, feet], abilities: [book, fireball], drinks: [], food: [] };
    const old = buildPlan(analysis, 100e6, "all", { cash: 100e6 });
    check("decisive: before, a free swap was taken at any gain", old.picks.some((p) => p.slot === "ring"), old.picks.map((p) => p.slot).join(","));
    const all = decidePlan(analysis, 100e6, 0);
    const slots = all.picks.map((p) => p.slot).sort().join(",");
    check("decisive: a free swap under 2% is not taken, one above is; a robe +10 under 2% neither", slots === "ability1,ability2,feet,neck", slots);
    const n = all.picks.find((p) => p.slot === "neck");
    check("decisive: picks keep their real cost (the coins get the whole bid back)", n.cost === 0 && Math.abs(all.spent - (22.66e6 + 7.5e6 + 53e6)) < 1 && Math.abs(all.outlay - (13e6 + 24e6 + 7.5e6 + 53e6)) < 1, `neck ${n.cost}, spent ${all.spent}, outlay ${all.outlay}`);
    // 47M a day of skilling, 28 days and 7 more: Fireball 62 at 53M for 2.9% doesn't pay, the rest does.
    const priced = decidePlan(analysis, 100e6, 1 / (47e6 * 35));
    check("decisive: a coin worth the skilling it spares keeps out what doesn't pay", priced.picks.map((p) => p.slot).sort().join(",") === "ability2,feet,neck", priced.picks.map((p) => p.slot).join(","));
    // A necklace for 13M selling the old one for 12M: 1M really, 3.4M in the decision (80% of 12M).
    const tight = synth({ ...neck, resale: 12e6, cost: 1e6, delta: 0.025 });
    const only = { ...analysis, gear: [tight], abilities: [] };
    check("decisive: the old piece counts at 80% in the decision", decidePlan(only, 100e6, 0.025 / 2e6).picks.length === 0 && buildPlan(only, 100e6, "all", { minEfficiency: 0.025 / 2e6 }).picks.length === 1);
}
{
    // A special that hurts: Revive in its place gains as much as the empty slot (it does nothing
    // alone) – the plan takes the special out instead of swapping in Revive; a swap clearly better
    // than the empty slot still wins.
    const synth = (f, luck) => ({ significant: true, safe: true, confidence: 0.99, costPerHourDelta: 0, cost: 0, owned: true, ...f, runs: luck.map((l, seed) => ({ seed, xp: {}, xpTotal: 1 + f.delta + l, profit: 0 })) });
    const out = synth({ kind: "ability", slot: "ability0", hrid: null, remove: true, replaces: "/abilities/insanity", delta: 0.041 }, [0, 0.002, -0.002, 0.001]);
    const revive = synth({ kind: "ability", slot: "ability0", hrid: "/abilities/revive", level: 1, replaces: "/abilities/insanity", delta: 0.042 }, [0, 0.001, -0.003, 0.002]);
    const analysis = { goal: { gold: 0, xpRef: 1, goldRef: 1 }, emptyAbilitySlots: [], gear: [], abilities: [revive, out], drinks: [], food: [] };
    const plan = decidePlan(analysis, 0, 0);
    check("a special that hurts is taken out, not swapped for Revive", plan.picks.length === 1 && plan.picks[0].hrid === null && plan.picks[0].replaces === "/abilities/insanity", JSON.stringify(plan.picks.map((p) => [p.slot, p.hrid])));
    const aura = synth({ kind: "ability", slot: "ability0", hrid: "/abilities/fierce_aura", level: 1, replaces: "/abilities/insanity", delta: 0.09 }, [0, 0.001, -0.001, 0.0005]);
    const better = decidePlan({ ...analysis, abilities: [revive, aura, out] }, 0, 0);
    check("a special clearly better than the empty slot still goes in", better.picks.length === 1 && better.picks[0].hrid === "/abilities/fierce_aura", JSON.stringify(better.picks.map((p) => [p.slot, p.hrid])));
}
{
    // How many blocks of skilling first: lists measured with all of it on, the best sum first;
    // fight first when the coins at hand buy most of it.
    const item = (slot, cost, delta) => ({ kind: "gear", slot, hrid: "/items/" + slot, enhancementLevel: 0, cost, delta });
    const list = (...picks) => ({ picks, drink: null, food: null, order: null, triggers: [] });
    const stub = (table) => {
        const calls = [];
        const measure = async (plans) => {
            calls.push(plans.length);
            return plans.map((p) => table.get(planKey(p)));
        };
        return { calls, measure };
    };
    const ctx = { rateNow: 1, remaining: 90, fight: 9, levelDays: 7 };

    // 150M: the staff, robes and Flame Blast now; 8 h of Mooberry adds Fireball's 2.8%.
    const now = list(item("weapon", 65e6, 0.051), item("body", 5e6, 0.037), item("legs", 7e6, 0.043), item("ability", 7e6, 0.015));
    const more = list(...now.picks, item("fireball", 43e6, 0.028));
    let m = stub(new Map([[planKey(now), 0.13], [planKey(more), 0.155]]));
    let r = await chooseSkilling([{ k: 0, plan: now }, { k: 1, plan: more }, { k: 2, plan: more }], ctx, m.measure);
    check("fight first: with most of it affordable now, no skilling first", r.choice.k === 0 && r.fightFirst && r.choice.plan === now, JSON.stringify({ k: r.choice.k, ff: r.fightFirst }));
    check("fight first: decided on the sums, only the list at hand measured", r.measured === 1 && m.calls.join() === "1", `measured ${r.measured}, calls ${m.calls}`);

    // Nothing to buy now: skilling first, as before.
    const robe = list(item("body", 89e6, 0.11));
    m = stub(new Map());
    r = await chooseSkilling([{ k: 0, plan: list() }, { k: 3, plan: robe }], ctx, m.measure);
    check("fight first: nothing affordable now, skilling first", r.choice.k === 3 && !r.fightFirst && r.measured === 0, JSON.stringify({ k: r.choice.k, measured: r.measured }));

    // A cheap hat now, the robe after skilling: the hat is under half of hat + robe, so skill first.
    const hat = list(item("head", 0.3e6, 0.024));
    const hatRobe = list(...hat.picks, item("body", 89e6, 0.11));
    m = stub(new Map([[planKey(hatRobe), 0.12]]));
    r = await chooseSkilling([{ k: 0, plan: hat }, { k: 2, plan: hatRobe }], ctx, m.measure);
    check("fight first: a trinket now doesn't hold back what skilling buys", r.choice.k === 2 && !r.fightFirst && r.measured === 1, JSON.stringify({ k: r.choice.k, ff: r.fightFirst, measured: r.measured }));

    // Overlap: B's parts add up to 12% but measure 5% together, A's 10% measure 9% – A wins,
    // though B's sum led. The same list for two choices is measured once.
    const A = list(item("ring", 10e6, 0.05), item("neck", 10e6, 0.05));
    const B = list(...A.picks, item("feet", 18e6, 0.02));
    m = stub(new Map([[planKey(A), 0.09], [planKey(B), 0.05]]));
    r = await chooseSkilling([{ k: 0, plan: list() }, { k: 1, plan: A }, { k: 2, plan: B }, { k: 3, plan: B }], ctx, m.measure);
    check("overlap: lists measured whole can change the choice", r.choice.k === 1 && Math.abs(r.choice.gain - 0.09) < 1e-12, JSON.stringify({ k: r.choice.k, gain: r.choice.gain }));
    check("overlap: best sum first, stopped once a measure leads, each list once", r.measured === 2 && m.calls.join() === "1,1", `measured ${r.measured}, calls ${m.calls}`);
    m = stub(new Map([[planKey(B), 0.115]]));
    r = await chooseSkilling([{ k: 0, plan: list() }, { k: 1, plan: A }, { k: 2, plan: B }, { k: 3, plan: B }], ctx, m.measure);
    check("overlap: a measure over every sum left stops at once", r.choice.k === 2 && r.measured === 1, JSON.stringify({ k: r.choice.k, measured: r.measured }));
}
{
    const s = combatPlanSettings({ style: "axe", days: 500, reserve: -3, meleeType: "poke", accuracy: "nope" });
    check("settings: unknown values fall back, days 1–90, no negative reserve", s.style === "magic" && s.days === 90 && s.reserve === 0 && s.meleeType === "any" && s.accuracy === "normal" && s.charms === false, JSON.stringify(s));
    const segs = [{ from: 0, to: 10, perDay: 30e6, name: "Blackberry" }, { from: 10, to: 30, perDay: 60e6, name: "Tailoring" }];
    check("skilling: a block's gold on its day, the last segment after the end", skillingAt(segs, 2).gold === 10e6 && skillingAt(segs, 12).name === "Tailoring" && skillingAt(segs, 40).gold === 20e6 && skillingAt([], 1).gold === 0);
}

const data = {};
for (const f of readdirSync(path.join(root, "engine/data"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(root, "engine/data", f), "utf8"));
data.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const profile = buildProfile(character, items, data);
const request = { character: { id: 1, name: "TestMage" }, at: 1234, version: "test", setups: [{ id: "equipped", name: "Equipped now", profile }], crates: {}, settings: { accuracy: "fast" } };
const market = { timestamp: 1794776760, marketData: { "/items/cheese_sword": { 0: { a: 2000, b: 1500 } }, "/items/gobo_stabber": { 0: { a: 9000, b: 7000 } }, "/items/marsberry_cake": { 0: { a: 300, b: 250 } }, "/items/fireball": { 0: { a: 50000, b: 40000 } } } };
const skillingPlan = { at: 99, best: 0, plans: [{ segments: [{ from: 0, to: 30, gold: 30 * 3e6, name: "Milk", skill: "/skills/milking" }] }] };

// A Pi's data folder as the stores keep it.
function piFolder() {
    const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-cplan-"));
    mkdirSync(path.join(dir, "raw", "2026-11-15"), { recursive: true });
    writeFileSync(path.join(dir, "raw", "2026-11-15", "1794776760.json.gz"), gzipSync(JSON.stringify(market)));
    mkdirSync(path.join(dir, "labyrinth", "combat", "1"), { recursive: true });
    writeFileSync(path.join(dir, "labyrinth", "combat", "game-data.json.gz"), gzipSync(JSON.stringify({ hash: "test", data })));
    writeFileSync(path.join(dir, "labyrinth", "combat", "1", "request.json"), JSON.stringify(request));
    mkdirSync(path.join(dir, "plan", "1"), { recursive: true });
    writeFileSync(path.join(dir, "plan", "1", "snapshot.json"), JSON.stringify({ coins: 200000, at: 77 }));
    writeFileSync(path.join(dir, "plan", "1", "plan.json"), JSON.stringify(skillingPlan));
    return dir;
}

// The runner as the store starts it.
{
    const dir = piFolder();
    const charDir = path.join(dir, "combat-plan", "1");
    mkdirSync(charDir, { recursive: true });
    writeFileSync(path.join(charDir, "settings.json"), JSON.stringify({ settings: { style: "magic", days: 3, reserve: 50000, accuracy: "fast" }, at: 5, version: "test" }));
    const started = Date.now();
    execFileSync(process.execPath, ["--max-old-space-size=384", path.join(root, "dist/pi-combat-plan.mjs"), charDir, path.join(dir, "labyrinth", "combat", "game-data.json.gz"), path.join(dir, "raw"), path.join(dir, "labyrinth", "combat", "1", "request.json"), path.join(dir, "plan", "1")], { stdio: ["ignore", "ignore", "inherit"], env: { ...process.env, MWIA_COMBAT_PLAN_WORKERS: "2" } });
    console.log(`ran in ${Date.now() - started} ms`);
    const r = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
    const phases = r.phases || [];
    const days = phases.reduce((sum, p) => sum + (p.to - p.from), 0);
    check("the plan covers its days in phases", phases.length > 0 && Math.abs(days - 3) < 1e-6 && phases.every((p, i) => i === 0 || Math.abs(p.from - phases[i - 1].to) < 1e-9), JSON.stringify(phases.map((p) => [p.kind, p.from, p.to])));
    const fight = phases.find((p) => p.kind === "combat");
    check("a fight has a zone, a whole loadout and its rates", fight && fight.zone?.zoneHrid?.startsWith("/actions/combat/") && fight.loadout.equipment && Array.isArray(fight.loadout.abilities) && fight.loadout.abilityTriggers !== undefined && fight.rates.levelsPerDay > 0 && fight.rates.consumablesPerHour, JSON.stringify(fight && { zone: fight.zone, rates: fight.rates?.levelsPerDay }));
    check("magic's skills are counted, and levels go up", r.skills.includes("magic") && !r.skills.includes("ranged") && r.gained > 0 && r.end.levels.magic > r.start.levels.magic, JSON.stringify({ skills: r.skills, gained: r.gained }));
    check("compared with fighting as you are", r.baseline && r.baseline.gained > 0 && Number.isFinite(r.score) && Number.isFinite(r.baseline.score));
    check("coins never below the reserve at a phase's end (skilling tops up)", phases.every((p) => p.coins >= 50000 - 1 || p.kind === "combat"), JSON.stringify(phases.map((p) => p.coins)));
    check("what it was made from is written down", r.loadoutsAt === 1234 && r.coinsAt === 77 && r.skillingPlanAt === 99 && r.settingsAt === 5 && r.dataHash === "test" && r.pricesAt === 1794776760000 && r.setup.id === "equipped" && r.settings.days === 3);
    check("skilling forgone counted from the 📈 plan's gold", r.skillingForgone > 0 && r.skillingForgone <= 3 * 3e6 + 1, String(r.skillingForgone));
    check("no charms bought by default", phases.every((p) => (p.buys || []).every((b) => b.slot !== "charm")));
    // The 🔍 group finder's numbers: every zone alone, and the group zones in a duo and a trio of copies of you.
    const zn = r.zonesNow || [];
    const pn = r.partyNow || [];
    check("every zone and tier alone, with XP, loot and deaths an hour", zn.length > 20 && zn.every((z) => Number.isFinite(z.levelsPerDay) && Number.isFinite(z.xpPerHour) && Number.isFinite(z.lootPerHour) && Number.isFinite(z.deathsPerHour)), String(zn.length));
    check("the group zones in a duo and a trio", pn.length > 0 && pn.some((z) => z.size === 2) && pn.some((z) => z.size === 3) && pn.every((z) => [2, 3].includes(z.size)), String(pn.length));
    const pick = (list, size) => list.find((z) => z.zoneHrid === pn[0].zoneHrid && z.tier === pn[0].tier && (size ? z.size === size : true));
    const alone = pick(zn), duo = pick(pn, 2), trio = pick(pn, 3);
    console.log(`  ${pn[0].zoneHrid} T${pn[0].tier}: alone ${alone?.xpPerHour} XP/h ${alone?.lootPerHour} loot/h · duo ${duo?.xpPerHour}/${duo?.lootPerHour} · trio ${trio?.xpPerHour}/${trio?.lootPerHour}`);
    check("your share in a party: XP and loot split, not each player's full take", alone && duo && trio && duo.xpPerHour <= alone.xpPerHour * 1.6 && trio.xpPerHour <= alone.xpPerHour * 1.6 && duo.lootPerHour <= alone.lootPerHour * 1.6, JSON.stringify({ alone, duo, trio }));
}

// The store: settings in, a run at once (no plan yet), the nightly schedule.
{
    const dir = piFolder();
    let clock = Date.UTC(2026, 10, 15, 14, 0);
    const logs = [];
    const store = openCombatPlan(dir, { log: (line) => logs.push(line), hour: 3, checkMs: 0, settleMs: 0, busy: () => false, now: () => clock, workers: 2 });
    check("store: settings are needed, a character id that is a number", !store.put({ character: { id: 1 } }).ok && !store.put({ character: { id: "../x" }, settings: {} }).ok);
    const first = store.put({ character: { id: 1 }, settings: { style: "magic", days: 1, accuracy: "fast" }, version: "t" });
    check("store: the first settings start a run", first.ok && first.started === true && first.loadouts === true, JSON.stringify(first));
    await store.idle();
    let got = store.get(1);
    check("store: worked out in a process of its own, read back", got.result?.phases?.length > 0 && got.status.error === null && got.settings?.settings?.days === 1, JSON.stringify(got.status) + logs.join(" | "));
    const same = store.put({ character: { id: 1 }, settings: { style: "magic", days: 1, accuracy: "fast" } });
    check("store: the same settings again start nothing", same.ok && same.started === false);
    check("store: next run at 03:00 UTC", got.status.next === Date.UTC(2026, 10, 16, 3));
    store.tick();
    check("store: not due before 03:00", !store.get(1).status.queued && !store.get(1).status.running);
    clock = Date.UTC(2026, 10, 16, 3, 5);
    const at = store.get(1).result.at;
    store.tick();
    await store.idle();
    check("store: due after 03:00", store.get(1).result.at !== at || store.get(1).status.at === clock, JSON.stringify(store.get(1).status));
    const other = store.put({ character: { id: 2 }, settings: { style: "ranged" } });
    check("store: a character without loadouts on the Pi isn't started", other.ok && other.started === false && other.loadouts === false);
}

// The store's memory guard: no start with little swap free; a run stopped when memory runs low,
// and tried again later.
{
    const dir = piFolder();
    let mem = { swapFree: 100, available: 800 };
    const sleeper = path.join(dir, "sleep.mjs");
    writeFileSync(sleeper, "setTimeout(() => {}, 120000);");
    let clock = Date.UTC(2026, 10, 16, 3, 5);
    const store = openCombatPlan(dir, { hour: 3, checkMs: 0, settleMs: 0, busy: () => false, memory: () => mem, now: () => clock, runner: sleeper });
    mkdirSync(path.join(dir, "combat-plan", "1"), { recursive: true });
    writeFileSync(path.join(dir, "combat-plan", "1", "settings.json"), JSON.stringify({ settings: { style: "magic" }, at: 1 }));
    store.tick();
    check("memory: no nightly start with little swap free", !store.get(1).status.running && !store.get(1).status.queued);
    mem = { swapFree: 900, available: 800 };
    store.tick();
    await new Promise((r) => setTimeout(r, 300));
    check("memory: starts with room", !!store.get(1).status.running);
    mem = { swapFree: 30, available: 800 };
    await store.idle();
    const st = store.get(1).status;
    check("memory: stopped when swap runs low, said so", /low on memory/.test(st.error || "") && !st.running, JSON.stringify(st));
    mem = { swapFree: 900, available: 800 };
    clock += 3600e3;
    store.tick();
    await new Promise((r) => setTimeout(r, 300));
    check("memory: tried again the same night once there is room", !!store.get(1).status.running);
    mem = { swapFree: 30, available: 800 };
    await store.idle();
}

// Changed settings wait for more changes before a run; a run going with older settings is
// stopped and started over; ▶ now stops it and starts over at once.
{
    const dir = piFolder();
    const sleeper = path.join(dir, "sleep.mjs");
    writeFileSync(sleeper, "setTimeout(() => {}, 120000);");
    const logs = [];
    const store = openCombatPlan(dir, { log: (line) => logs.push(line), hour: 3, checkMs: 0, settleMs: 400, busy: () => false, memory: () => null, runner: sleeper });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const put = (days, now = false) => store.put({ character: { id: 1 }, settings: { style: "magic", days }, now });
    const first = put(7);
    check("settle: a change doesn't start a run at once, it says when", first.ok && first.started === false && first.startsAt > Date.now() && store.get(1).status.queued && store.get(1).status.startsAt === first.startsAt, JSON.stringify(first));
    await wait(250);
    put(14);
    await wait(250);
    check("settle: another change waits again", !store.get(1).status.running && store.get(1).status.queued);
    await wait(350);
    check("settle: starts once the settings stand still", !!store.get(1).status.running && !store.get(1).status.startsAt);
    const runningSince = store.get(1).status.running;
    put(30);
    check("settle: a change while running leaves it going for now", store.get(1).status.running === runningSince && !!store.get(1).status.startsAt);
    await wait(700);
    const st = store.get(1).status;
    check("settle: …then the old run is stopped and started over, no error", !!st.running && st.error === null && logs.some((l) => /stopped for newer settings/.test(l)), JSON.stringify(st) + " " + logs.join(" | "));
    const again = put(30, true);
    await wait(300);
    check("▶ now: stops the run going and starts over at once", again.started === true && !again.startsAt && logs.filter((l) => /stopped for newer settings/.test(l)).length === 2 && !!store.get(1).status.running, logs.join(" | "));
    writeFileSync(path.join(dir, "combat-plan", "1", "result.json"), "{}");
    const same = put(30);
    check("settle: the same settings again change nothing", same.started === false && !same.startsAt);
    store.stop();
    // Leave nothing running.
    const pids = (await import("node:child_process")).execSync(`pgrep -f ${sleeper} || true`).toString().trim().split(/\s+/).filter(Boolean);
    for (const pid of pids) {
        try {
            process.kill(Number(pid), "SIGKILL");
        } catch {
            // pgrep's own shell, already gone
        }
    }
    await store.idle();
}

if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All checks passed");
