// 🔨 Make or buy (src/make-cost.js): each part made only when it costs less
// than its ask counting your time, the chain followed down, the plan's tree.
// Usage: node test/make-cost-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { marketPricer, skillingCharacter } from "../src/skilling.js";
import { hasRecipe, makeCosts, makeQuote, planTree, plusRoutes, routeMaterials } from "../src/make-cost.js";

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

// Level too low (Linen Robe Top: Tailoring 27, you have 20): locked, bought.
{
    const costs = makeCosts(who, data, prices(), { timeValue: 0 });
    const linen = costs(LINEN_ROBE);
    check("locked: the level it needs", linen.make === null && linen.locked?.level === 27 && linen.choice === "buy");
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

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
