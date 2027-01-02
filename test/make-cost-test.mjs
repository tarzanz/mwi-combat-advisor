// 🔨 Make or buy (src/make-cost.js): each part made only when it costs less
// than its ask counting your time, the chain followed down, the plan's tree.
// Usage: node test/make-cost-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { marketPricer, skillingCharacter, unlockLevel } from "../src/skilling.js";
import { buyUp, getUnits, hasRecipe, makeCosts, makeQuote, oneTeaSetup, planActions, planTree, plusRoutes, routeMaterials, treeByBook } from "../src/make-cost.js";
import { buildTrain } from "../src/plan-train.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, "engine/data");
const data = {};
for (const f of readdirSync(dataDir)) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const character = fixtureCharacter();
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: 0 });
const items = new Map(character.characterItems.map((i) => [i.hash, i]));
const who = skillingCharacter(character, items, data);
who.drinks = Object.fromEntries(Object.keys(who.drinks).map((k) => [k, []]));

const ROBE = "/items/cotton_robe_top";
const FABRIC = "/items/cotton_fabric";
const COTTON = "/items/cotton";
const LINEN_ROBE = "/items/linen_robe_top";

const prices = (over = {}) => {
    const book = {};
    for (const item of Object.values(data.itemDetailMap)) book[item.hrid] = { a: 3 * (item.sellPrice || 1), b: item.sellPrice || 1 };
    for (const [hrid, a] of Object.entries(over)) book[hrid] = { a, b: a / 2 };
    return marketPricer((hrid) => book[hrid], data, "ask");
};

check("recipes: a robe has one, cotton is gathered", hasRecipe(data, ROBE) && !hasRecipe(data, COTTON));

// Fabric dear, cotton cheap, time free: make the fabric, buy the cotton? Cotton's own gathering is free too, so it is made.
{
    const market = prices({ [ROBE]: 1e6, [FABRIC]: 1000, [COTTON]: 10 });
    const costs = makeCosts(who, data, market, { timeValue: 0 });
    const robe = costs(ROBE);
    const fabric = costs(FABRIC);
    check("time free: the robe is made", robe.choice === "make", JSON.stringify({ unit: robe.make?.unitCost, ask: robe.ask }));
    check("time free: the fabric is made (2 cotton < 1000)", fabric.choice === "make" && fabric.make.inputs[0].itemHrid === COTTON, `${fabric.make?.unitCost}`);
    check("the robe's own XP and the fabric's in tailoring", robe.make.xp["/skills/tailoring"] > data.actionDetailMap["/actions/tailoring/cotton_robe_top"].experienceGain.value);
    check("hours add up: the robe's own and its 16 fabric", Math.abs(robe.make.hours - (robe.make.ownHours + 16 * fabric.make.hours)) < 1e-9);
    const quote = makeQuote(costs, ROBE);
    check("quote: worth making", quote.worth && quote.make && quote.gain > 0);
}

// Your time dear: everything is bought, but the robe still has a (worse) make option.
{
    const market = prices({ [ROBE]: 20000, [FABRIC]: 1000, [COTTON]: 10 });
    const costs = makeCosts(who, data, market, { timeValue: 1e9 });
    check("time dear: the fabric is bought", costs(FABRIC).choice === "buy");
    check("time dear: the robe is bought, making it isn't worth it", costs(ROBE).choice === "buy" && !makeQuote(costs, ROBE).worth && makeQuote(costs, ROBE).make);
}

// How far down: the time between costs a part made and bought decides each level.
{
    const market = prices({ [ROBE]: 1e7, [FABRIC]: 40, [COTTON]: 10 });
    const costs = makeCosts(who, data, market, { timeValue: 50000 });
    // Fabric: 2 cotton = 20 + ~6 s at 50k/h ≈ 80+ > 40: bought. The robe: 16 × 40 + 6 s ≈ 700 ≪ 1e7: made.
    check("robe made from bought fabric", costs(ROBE).choice === "make" && costs(FABRIC).choice === "buy" && !costs(ROBE).make.inputs[0].made);
}

// Your choice wins: fabric bought although making it is cheaper.
{
    const market = prices({ [ROBE]: 1e6, [FABRIC]: 1000, [COTTON]: 10 });
    const costs = makeCosts(who, data, market, { timeValue: 0, policy: (hrid) => (hrid === FABRIC ? "buy" : "auto") });
    check("policy buy: fabric bought, no make option", costs(FABRIC).choice === "buy" && costs(FABRIC).make === null);
    const forced = makeCosts(who, data, prices({ [ROBE]: 10, [FABRIC]: 1000 }), { timeValue: 0, policy: (hrid) => (hrid === ROBE ? "make" : "auto") });
    check("policy make: made although its ask is lower", forced(ROBE).choice === "make");
}

// Level teas count, as in the game: Linen Robe Top needs Tailoring 27, you have 20; Ultra Tailoring Tea is +8.
const ULTRA = "/items/ultra_tailoring_tea";
const ARTISAN = "/items/artisan_tea";
const TAILORING = "/action_types/tailoring";
const BAMBOO_BOTTOMS = "/items/bamboo_robe_bottoms"; // Tailoring 44
{
    const action = data.actionDetailMap["/actions/tailoring/linen_robe_top"];
    check("unlockLevel: 27 without teas, 19 with Ultra (+8), 24 with Artisan too (+5 action level)",
        unlockLevel(action, who, data, []) === 27 && unlockLevel(action, who, data, [ULTRA]) === 19 && unlockLevel(action, who, data, [ULTRA, ARTISAN]) === 24);
    const costs = makeCosts(who, data, prices(), { timeValue: 0 });
    const linen = costs(LINEN_ROBE);
    check("tea unlocks: made with a level tea that isn't in your slots", linen.make && !linen.locked && linen.make.teaUnlock && linen.make.teas.includes(ULTRA), JSON.stringify(linen.make?.teas));
    const slotted = { ...who, drinks: { ...who.drinks, [TAILORING]: [ULTRA] } };
    const own = makeCosts(slotted, data, prices(), { timeValue: 0 })(LINEN_ROBE);
    check("your own Ultra Tailoring Tea unlocks it: your teas, no teaUnlock", own.make && !own.make.teaUnlock && JSON.stringify(own.make.teas) === JSON.stringify([ULTRA]));
    // No level tea for sale and none in your slots: locked, but priced at the level that unlocks it.
    const noTeas = (() => {
        const book = {};
        for (const item of Object.values(data.itemDetailMap)) book[item.hrid] = /_tea$/.test(item.hrid) ? undefined : { a: 3 * (item.sellPrice || 1), b: item.sellPrice || 1 };
        return marketPricer((hrid) => book[hrid], data, "ask");
    })();
    const locked = makeCosts(who, data, noTeas, { timeValue: 0 })(LINEN_ROBE);
    check("no teas: locked 7 levels short, made at 27, bought", locked.make === null && locked.choice === "buy" && locked.locked?.level === 27 && locked.locked.at === 27 && locked.locked.short === 7 && Number.isFinite(locked.locked.option?.unitCost), JSON.stringify({ make: locked.make, choice: locked.choice, unit: locked.locked?.option?.unitCost }));
}
// Out of reach even with teas: Bamboo Robe Bottoms (44) at 20 – 16 levels short with Ultra (36 + 8).
{
    const costs = makeCosts(who, data, prices(), { timeValue: 0 });
    const far = costs(BAMBOO_BOTTOMS);
    check("far: locked, 16 levels short at 36 with the level tea, a cost to show", far.make === null && far.locked?.short === 16 && far.locked.at === 36 && far.locked.teas.includes(ULTRA) && far.locked.option.unitCost > 0, JSON.stringify({ short: far.locked?.short, at: far.locked?.at, teas: far.locked?.teas }));
    const q = makeQuote(costs, BAMBOO_BOTTOMS);
    check("far: the quote has no make (and isn't worth it), the locked option instead", q.make === null && !q.worth && q.locked?.option);
    const whatIf = makeCosts(who, data, prices(), { timeValue: 0, policy: (hrid) => (hrid === BAMBOO_BOTTOMS ? "make" : "auto") })(BAMBOO_BOTTOMS);
    check("far, policy make: planned as if you had the level (whatIf)", whatIf.whatIf && whatIf.choice === "make" && Math.abs(whatIf.make.unitCost - far.locked.option.unitCost) < 1e-9);
    const plan = planTree(makeCosts(who, data, prices(), { timeValue: 0, policy: (hrid) => (hrid === BAMBOO_BOTTOMS ? "make" : "auto") }), new Map([[BAMBOO_BOTTOMS, 1]]));
    check("far, policy make: the tree makes it from its fabric", plan.rows[0].choice === "make" && plan.rows.some((r) => r.itemHrid === "/items/bamboo_fabric"));
    check("far: the quote of whatIf costs still says locked, not make", makeQuote(makeCosts(who, data, prices(), { timeValue: 0, policy: () => "make" }), BAMBOO_BOTTOMS).make === null);
}

// The plan's tree: what you have first, then the parts of what is made.
{
    const market = prices({ [ROBE]: 1e6, [FABRIC]: 1000, [COTTON]: 10 });
    const costs = makeCosts(who, data, market, { timeValue: 0, policy: (hrid) => (hrid === COTTON ? "buy" : "auto") });
    const have = (hrid) => ({ [ROBE]: 1, [FABRIC]: 5 })[hrid] || 0;
    const plan = planTree(costs, new Map([[ROBE, 3]]), have);
    const row = (hrid) => plan.rows.find((r) => r.itemHrid === hrid);
    check("tree order: robe, fabric, cotton", plan.rows.map((r) => r.itemHrid).join() === [ROBE, FABRIC, COTTON].join());
    check("robe: 3 wanted, 1 held, 2 made", row(ROBE).short === 2 && row(ROBE).actions === 2);
    check("fabric: 32 for 2 robes, 5 held, 27 made", row(FABRIC).need === 32 && row(FABRIC).actions === 27, JSON.stringify(row(FABRIC)));
    check("cotton: 54 bought", plan.buy.get(COTTON) === 54 && row(COTTON).depth === 2);
    const own = 2 * costs(ROBE).make.ownCashPerAction + 27 * costs(FABRIC).make.ownCashPerAction;
    check("cash: the cotton, less the essences the actions give", own < 0 && Math.abs(plan.cash - (54 * 10 + own)) < 1e-6, `${plan.cash}`);
    check("hours: 2 robes and 27 fabric at their own rates", Math.abs(plan.hours - (2 / costs(ROBE).make.actionsPerHour + 27 / costs(FABRIC).make.actionsPerHour)) < 1e-9);
}

// With Artisan the plan buys a margin, as the action window does: 27 robes of fabric each saved 10 % at random.
{
    const market = prices({ [ROBE]: 1e6, [FABRIC]: 1000 });
    const tailoringArtisan = (action) => (action.type === "/action_types/tailoring" ? ["/items/artisan_tea"] : []);
    const costs = makeCosts(who, data, market, { timeValue: 0, policy: (hrid) => (hrid === FABRIC ? "buy" : "auto"), teas: tailoringArtisan });
    const count = data.actionDetailMap[costs(ROBE).make.action.hrid].inputItems.find((i) => i.itemHrid === FABRIC).count;
    const artisan = costs(ROBE).make.artisan;
    const mean = 27 * count * (1 - artisan);
    const frac = count * (1 - artisan) - Math.floor(count * (1 - artisan) + 1e-9);
    const plain = planTree(costs, new Map([[ROBE, 27]]));
    const safe = planTree(costs, new Map([[ROBE, 27]]), () => 0, { margin: true });
    const expected = Math.min(27 * count, Math.ceil(mean + 3.09 * Math.sqrt(27 * frac * (1 - frac)) - 1e-9));
    check("artisan in the make option", artisan > 0, String(artisan));
    check("without margin: the mean (a unit's cost)", Math.abs(plain.buy.get(FABRIC) - mean) < 1e-9, `${plain.buy.get(FABRIC)} vs ${mean}`);
    check("with margin: the mean and 3.09 standard deviations, never more than the full recipe", safe.buy.get(FABRIC) === expected && expected > mean, `${safe.buy.get(FABRIC)} vs ${expected}`);
}

// One tea setup a skill for a plan's jobs: robe and fabric both Tailoring (time free, so the fabric is made too).
{
    const market = prices({ [ROBE]: 1e6, [FABRIC]: 1000, [COTTON]: 10 });
    const own = (action) => (action.type === "/action_types/tailoring" ? (action.hrid.endsWith("cotton_fabric") ? ["/items/efficiency_tea"] : ["/items/artisan_tea"]) : []);
    const demand = new Map([[ROBE, 3]]);
    const one = oneTeaSetup({ who, data, market, timeValue: 0, policy: (hrid) => (hrid === COTTON ? "buy" : "auto"), teas: own, demand });
    const setup = one.byType["/action_types/tailoring"];
    check("one setup: Tailoring gets one for both its jobs", Array.isArray(setup), JSON.stringify(one.byType));
    const plan = planTree(makeCosts(who, data, market, { timeValue: 0, policy: (hrid) => (hrid === COTTON ? "buy" : "auto"), teas: one.teas }), demand);
    const made = plan.rows.filter((r) => r.choice === "make" && r.cost.make.action.type === "/action_types/tailoring");
    check("one setup: every Tailoring job of the plan runs with it", made.length === 2 && made.every((r) => r.cost.make.teas.join() === setup.join()), JSON.stringify(made.map((r) => r.cost.make.teas)));
    check("one setup: its cost is the plan's with it less the plan's with each job its own", Math.abs(one.cost - (one.total - one.base)) < 1e-6 && Math.abs(one.total - plan.cash) < 1e-6, JSON.stringify({ cost: one.cost, total: one.total, cash: plan.cash }));
    const single = oneTeaSetup({ who, data, market, timeValue: 0, policy: (hrid) => (hrid === FABRIC || hrid === COTTON ? "buy" : "auto"), teas: own, demand });
    check("one setup: a skill with one job keeps its own (nothing to choose)", Object.keys(single.byType).length === 0 && single.cost === 0, JSON.stringify(single.byType));
}

// +N: bought at +N, bought lower and enhanced, or the +0 bought or made and enhanced.
{
    const e = (start, target) => ({ cost: (target - start) * 100, hours: (target - start) * 0.5, attempts: (target - start) * 2, protections: 1, protect: { itemHrid: "/items/mirror_of_protection", price: 50 }, teas: ["/items/blessed_tea"], drinks: 3.2, materials: [{ itemHrid: "/items/cotton", count: 2, price: 10 }, { itemHrid: "/items/coin", count: 500, price: 1 }] });
    const asks = { 0: 1000, 3: 1500, 5: 5000 };
    const base = { ask: 1000, make: { cash: 300, hours: 1 } };
    const run = (timeValue) => plusRoutes({ level: 5, base, askAt: (l) => asks[l] ?? null, enhance: e, timeValue });
    const free = run(0);
    check("+5, time free: make the +0 and enhance (300 + 500)", free.best.key === "make" && free.best.cash === 800, JSON.stringify(free.routes.map((r) => [r.key, r.total])));
    check("+5: every route listed (buy, from +3, buy +0, make)", free.routes.map((r) => r.key).sort().join() === "buy,buy0,from+3,make");
    const dear = run(10000);
    check("+5, time dear: bought ready at +5", dear.best.key === "buy", JSON.stringify(dear.routes.map((r) => [r.key, Math.round(r.total)])));
    const mid = run(400);
    // make: 800 + 3.5 h·400 = 2200; buy0: 1500 + 2.5·400 = 2500; from+3: 1700 + 1·400 = 2100; buy 5000.
    check("+5, time at 400/h: bought at +3 and enhanced", mid.best.key === "from+3", JSON.stringify(mid.routes.map((r) => [r.key, Math.round(r.total)])));
    const mats = routeMaterials(mid.best, 2);
    check("its materials for 2: cotton 2×4×2, a protection each, the tea's drinks; no coins", JSON.stringify(mats) === JSON.stringify([{ itemHrid: "/items/cotton", count: 16, price: 10 }, { itemHrid: "/items/mirror_of_protection", count: 2, price: 50 }, { itemHrid: "/items/blessed_tea", count: 7, price: null }]), JSON.stringify(mats));
}

{
    // The plan's chain, for its teas: the robe, the fabric, the cotton gathered – not other jobs.
    const acts = planActions(data, [ROBE]);
    check("planActions: the robe's chain down to the cotton gathered", acts.has("/actions/tailoring/cotton_robe_top") && acts.has("/actions/tailoring/cotton_fabric") && acts.has("/actions/foraging/cotton"), [...acts].join());
    // Farmland gathers cotton among other things: in it too.
    check("…Farmland (which gathers cotton too), and nothing else", acts.has("/actions/foraging/farmland") && !acts.has("/actions/tailoring/linen_fabric") && !acts.has("/actions/foraging/flax") && acts.size === 4, [...acts].join());
}

// The order book: what is for sale under what making costs is bought, the rest made.
{
    const asks = [{ price: 100, quantity: 3 }, { price: 90, quantity: 2 }, { price: 200, quantity: 50 }];
    const up = buyUp(asks, 4);
    check("up the book: the cheapest first", up.count === 4 && up.cost === 2 * 90 + 2 * 100 && up.last === 100, JSON.stringify(up));
    check("…none over the cap", buyUp(asks, 10, 150).count === 5 && buyUp(asks, 10, 50).last === null);
    const c = { itemHrid: FABRIC, ask: 90, make: { unitCost: 150.7 }, wanted: "auto", choice: "buy" };
    const split = getUnits(c, 20, asks);
    check("split: 5 for sale under 150 bought, 15 made", split.bought === 5 && split.made === 15 && split.cash === 480 && split.cap === 150, JSON.stringify(split));
    check("a few cheap ones aren't worth two ways of it", getUnits(c, 200, asks).made === 200);
    check("nor a few to make: bought at the next price", getUnits(c, 5.1, asks).bought === 5.1 && getUnits(c, 5.1, asks).cap === 200);
    check("without a book: the lowest ask for all, capped at what making costs", getUnits(c, 20, null).cash === 1800 && getUnits(c, 20, null).cap === 150 && !getUnits(c, 20, null).read);
    check("your choice stands: buy goes up the book, make makes", getUnits({ ...c, wanted: "buy", make: null }, 20, asks).cash === 480 + 15 * 200 && getUnits({ ...c, wanted: "make" }, 20, asks).made === 20);
    const few = getUnits({ ...c, make: null }, 60, asks);
    check("more than are listed is said", few.beyond === 5 && few.bought === 60 && few.cap === null, JSON.stringify(few));

    const market = prices({ [ROBE]: 1e7, [FABRIC]: 40, [COTTON]: 10 });
    const costsWith = (dearer) => makeCosts(who, data, market, { timeValue: 50000, policy: (h) => (h === ROBE ? "make" : "auto"), dearer });
    const made = costsWith(null)(FABRIC).make.unitCost;
    const plain = planTree(costsWith(null), new Map([[ROBE, 10]]));
    const book = [{ price: 40, quantity: 60 }, { price: 1000, quantity: 1000 }];
    const { tree, costs } = treeByBook(costsWith, new Map([[ROBE, 10]]), () => 0, { asksOf: (h) => (h === FABRIC ? book : null) });
    const row = (t, h) => t.rows.find((r) => r.itemHrid === h);
    check("(at the lowest ask all the fabric is bought)", row(plain, FABRIC).choice === "buy" && made < 1000 && !row(plain, COTTON));
    const f = row(tree, FABRIC);
    check("the plan buys the 60 cheap ones and makes the rest, its cotton in the tree", tree.buy.get(FABRIC) === 60 && Math.abs(f.got.made - (f.short - 60)) < 1e-9 && f.actions >= f.got.made - 1 && !!row(tree, COTTON) && tree.rows.indexOf(row(tree, COTTON)) === tree.rows.indexOf(f) + 1, JSON.stringify(f?.got));
    const m = costs(ROBE).make;
    check("…its coins and its hours apart", Math.abs(m.unitCost - (m.cash + m.hours * 50000)) < 1e-6 * m.unitCost && m.hours > costsWith(null)(ROBE).make.hours, JSON.stringify({ unit: m.unitCost, cash: m.cash, hours: m.hours }));
    check("the robe costs what its fabric really does", costs(ROBE).make.unitCost > costsWith(null)(ROBE).make.unitCost && tree.cash > 60 * 40);
}

// 🚂 runs what the tab shows: 100 Ultra Brewing Tea on top of the 34 you have, with Gourmet, and 92 Super Brewing Tea
// for its ~90 actions. Worked out apart with a margin for Gourmet's luck the train wanted 94, and 2 Super made first.
{
    const ULTRA_TEA = "/items/ultra_brewing_tea";
    const SUPER_TEA = "/items/super_brewing_tea";
    const brewer = { ...who, levels: { ...who.levels, "/skills/brewing": 120 } };
    const teas = () => ["/items/gourmet_tea"];
    const costs = makeCosts(brewer, data, prices(), { timeValue: 0, teas, policy: (h) => (h === ULTRA_TEA || h === SUPER_TEA ? "make" : "buy") });
    const m = costs(ULTRA_TEA).make;
    const average = Math.ceil(100 / m.perAction - 1e-9);
    const owned = new Map([[ULTRA_TEA, 34], [SUPER_TEA, average + 2]]);
    const plan = (have, about) => planTree(costs, new Map([[ULTRA_TEA, 134]]), (h) => have.get(h) || 0, { margin: true, about });
    const about = new Set([ULTRA_TEA]);
    const row = (t, h) => t.rows.find((r) => r.itemHrid === h);
    const countedOf = (t) => new Map(t.rows.map((r) => [r.itemHrid, { need: r.need, actionHrid: r.choice === "make" ? r.cost.make.action.hrid : null, actions: r.actions || 0 }]));
    const yields = () => ({ quantity: m.perAction - 1, keep: 1 });
    const goals = [{ kind: "item", hrid: ULTRA_TEA, target: 134 }];
    const policies = new Map([[ULTRA_TEA, "chain"], [SUPER_TEA, "chain"]]);
    const tree = plan(owned, about);
    check("the goal's count on average, the Super Tea you have is enough", m.perAction > 1 && row(tree, ULTRA_TEA).actions === average && row(tree, SUPER_TEA).actions === 0, `${row(tree, ULTRA_TEA).actions} of ${m.perAction} each`);
    const apart = buildTrain({ goals, policies }, data, { owned, yields });
    check("(worked out apart the train made Super Tea first)", apart.stops.length === 2, JSON.stringify(apart.stops.map((s) => [s.name, s.count])));
    const train = buildTrain({ goals, policies, counted: countedOf(tree) }, data, { owned, yields });
    check("🚂 with the tab's counts: one stop, the Ultra Tea", train.stops.length === 1 && train.stops[0].itemHrid === ULTRA_TEA && train.stops[0].count === average && train.covered.includes("Super Brewing Tea"), JSON.stringify(train.stops.map((s) => [s.name, s.count])));
    // No Super Tea: it is made with a margin (Gourmet's luck), and the tab, 🛒 and 🚂 all count with the same.
    const none = plan(new Map([[ULTRA_TEA, 34]]), about);
    const part = row(none, SUPER_TEA);
    const both = buildTrain({ goals, policies, counted: countedOf(none) }, data, { owned: new Map([[ULTRA_TEA, 34]]), yields });
    check("a part made: a few more than the average, so the last stop doesn't run out", part.actions > Math.ceil(part.short / costs(SUPER_TEA).make.perAction - 1e-9), `${part.actions}`);
    check("🚂 makes as many and misses just what 🛒 buys", both.stops.map((s) => s.count).join() === `${part.actions},${average}` && both.shortages.length > 0 && both.shortages.every((s) => s.need === none.buy.get(s.itemHrid)), JSON.stringify(both.shortages.map((s) => [s.name, s.need, none.buy.get(s.itemHrid)])));
    check("a goal needed to the last one (a house room): with the margin", row(plan(owned, new Set()), ULTRA_TEA).actions > average);
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
