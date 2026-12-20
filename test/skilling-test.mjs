// Checks the Skilling advice without a browser: the best teas must not change
// when you follow the advice (put them in your slots), nor with the skill the list shows.
// Usage: node test/skilling-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { rankUpgrades } from "../src/skilling-upgrades.js";
import { PLAN_MODES, REUSED_MARKET, SKILLING_SKILLS, TEA_TIE, bestTeas, daily, decomposeCraft, evaluateAction, liquidityRating, marketPricer, rankSkilling, skillingCharacter, suggestChainCount, suggestCount, thinMargin } from "../src/skilling.js";
import { BOOK_CHECK_FRESH_MS, BOOK_CHECK_TOP, booksToCheck } from "../src/book-check.js";
import { catalystsFor } from "../src/alchemy.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, "engine/data");
const data = {};
for (const f of readdirSync(dataDir)) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));

let failures = 0;
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };

const character = fixtureCharacter();
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: 0 });
character.characterItems.push({ hash: "pouch", itemHrid: "/items/large_pouch", itemLocationHrid: "/item_locations/pouch", count: 1, enhancementLevel: 0 });
const items = new Map(character.characterItems.map((i) => [i.hash, i]));
const marketData = {};
for (const item of Object.values(data.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: item.sellPrice || 1 } };
const market = marketPricer((hrid) => marketData[hrid]?.[0], data, "ask");
const rank = (skill, goldWeight, drinks = null) => {
    const who = skillingCharacter(character, items, data);
    if (drinks) who.drinks[drinks.type] = drinks.teas;
    return rankSkilling(who, data, market, { skill, goldWeight }).available;
};

let flips = [];
let checked = 0;
for (const skill of SKILLING_SKILLS) {
    for (const goldWeight of [0.1, 0.5, 0.9]) {
        for (const entry of rank(skill, goldWeight)) {
            const after = rank(skill, goldWeight, { type: entry.action.type, teas: entry.best.result.teas }).find((e) => e.hrid === entry.hrid);
            checked++;
            if (after.best.result.teas.join() !== entry.best.result.teas.join()) flips.push(`${entry.action.name} @${goldWeight}`);
            if (after.betterTeas) flips.push(`${entry.action.name} @${goldWeight} still says swap`);
        }
    }
}
check("following the tea advice doesn't change it", checked > 100 && !flips.length, `${flips.length} of ${checked}: ${flips.slice(0, 5).join(", ")}`);

let differ = [];
for (const goldWeight of [0.1, 0.5, 0.9]) {
    const all = rank("all", goldWeight);
    for (const skill of SKILLING_SKILLS) {
        for (const entry of rank(skill, goldWeight)) {
            if (all.find((e) => e.hrid === entry.hrid).best.result.teas.join() !== entry.best.result.teas.join()) differ.push(`${entry.action.name} @${goldWeight}`);
        }
    }
}
check("the same teas whichever skill the list shows", !differ.length, differ.slice(0, 5).join(", "));

// Made all day past what sells a day: the rest goes for the bid (listing) or the shop (selling now).
{
    const who = skillingCharacter(character, items, data);
    const action = data.actionDetailMap["/actions/tailoring/cotton_robe_top"];
    const product = action.outputItems[0].itemHrid;
    const sold = (perDay) => (hrid) => (hrid === product ? perDay : null);
    const free = evaluateAction(action, who, data, market);
    const made = free.mainCount * free.actionsPerHour * 24;
    const few = evaluateAction(action, who, data, marketPricer((hrid) => marketData[hrid]?.[0], data, "ask", () => null, sold(made / 4)));
    const out = (r) => r.outputs.find((o) => o.itemHrid === product);
    const ask = out(free).price;
    const bid = marketData[product][0].b * 0.96;
    check("a quarter of it sells at the ask, the rest at the bid", !free.salesCap && few.salesCap && Math.abs(out(few).price - (ask / 4 + (3 * bid) / 4)) < 1e-6 && few.profitPerHour < free.profitPerHour, JSON.stringify(few.salesCap));
    const plenty = evaluateAction(action, who, data, marketPricer((hrid) => marketData[hrid]?.[0], data, "ask", () => null, sold(made * 2)));
    check("selling more than you make: the full price", !plenty.salesCap && out(plenty).price === ask);
    const shop = data.itemDetailMap[product].sellPrice;
    const now = evaluateAction(action, who, data, marketPricer((hrid) => (hrid === product ? { a: 3 * shop, b: 2 * shop } : marketData[hrid]?.[0]), data, "bid", () => null, sold(0)));
    check("selling now past the bids: the shop price", out(now).price === shop, `${out(now).price}`);
}

// A listing is never valued above the usual ask, nor (without history) far above the bid.
const troll = { a: 999999995904, b: 592 };
const plain = marketPricer(() => troll, data, "ask");
const withUsual = marketPricer(() => troll, data, "ask", () => 650);
const cupcake = "/items/cupcake";
check("a troll ask without history is valued at 1.5× the bid", Math.abs(plain.sell(cupcake).price - 592 * 1.5 * 0.96) < 1e-6 && plain.sell(cupcake).capped === "spread", JSON.stringify(plain.sell(cupcake)));
check("a troll ask with history is valued at the usual ask", Math.abs(withUsual.sell(cupcake).price - 650 * 0.96) < 1e-6 && withUsual.sell(cupcake).capped === "usual" && withUsual.sell(cupcake).ask === troll.a);
check("an ask under the usual price is kept", marketPricer(() => ({ a: 600, b: 590 }), data, "ask", () => 650).sell(cupcake).capped === null);

// The market's rating.
const summary = (l, swing) => ({ liquidity: { hours: 40, ...l }, a: { swing } });
check("stable market", liquidityRating(summary({ both: 1, spread: 0.02, activity: 0.6 }, 0.01)).rating === "stable");
check("ok market", liquidityRating(summary({ both: 0.85, spread: 0.08, activity: 0.1 }, 0.05)).rating === "ok");
check("thin market", liquidityRating(summary({ both: 0.5, spread: 0.3, activity: 0.1 }, 0.2)).rating === "thin");
// With 12 hours of sales, how often it sells replaces how often the lowest ask moved.
const sales = (selling) => ({ sold: { enough: true, selling, perDay: 100 } });
check("sales in most hours: stable, though the ask stood still", liquidityRating(summary({ both: 1, spread: 0.02, activity: 0, ...sales(0.8) }, 0.01)).rating === "stable");
check("sales in a few hours: thin, though the ask moved a lot", liquidityRating(summary({ both: 1, spread: 0.02, activity: 0.9, ...sales(0.2) }, 0.01)).rating === "thin");
check("sales in some hours: ok", liquidityRating(summary({ both: 1, spread: 0.02, activity: 0.9, ...sales(0.5) }, 0.01)).rating === "ok");
check("too few hours of sales: the ask's moves still count", liquidityRating(summary({ both: 1, spread: 0.02, activity: 0.6, sold: { enough: false, selling: 0 } }, 0.01)).rating === "stable");
check("too little history counts as thin", liquidityRating({ liquidity: { hours: 5, both: 1, spread: 0.01, activity: 1 }, a: { swing: 0 } }).rating === "thin" && !liquidityRating(null).known);

// How many: the planned hours less your stock, within the coins the rating allows.
const job = { action: { function: "/action_functions/production" }, valid: true, profitPerHour: 1000, mainCount: 1, actionsPerHour: 100, costPerAction: 50, revenuePerAction: 70, teaPerHour: 0, outputs: [{ kind: "product", value: 70, count: 1 }], inputs: [{ itemHrid: "/items/x", count: 1, price: 50 }] };
const none = { inventory: 0, listed: 0, listings: [] };
const away = PLAN_MODES.away;
const stable = { rating: "stable", known: true };
const full = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, ...away });
check("8 h job", full.count === 800 && full.fill === 1 && !full.limitedByCoins, JSON.stringify({ c: full.count, f: full.fill }));
const held = suggestCount(job, { stock: { inventory: 300, listed: 200, listings: [] }, coins: 1e9, liquidity: stable, ...away });
check("stock and listings are taken off (sales unknown)", held.count === 300 && Math.abs(held.fill - 3 / 8) < 1e-9 && held.short === "held" && held.heldOff === 500);
check("a full job has no cut", full.short === null && full.heldOff === 0);
// Stock only takes room when the market can't take it all.
const roomy = suggestCount(job, { stock: { inventory: 300, listed: 0, listings: [] }, coins: 1e9, liquidity: { ...stable, sold: { enough: true, perDay: 5000 } }, ...away });
check("stock the market can take doesn't shorten the job", roomy.count === 800 && roomy.fill === 1 && roomy.heldOff === 0 && roomy.held === 300 && roomy.short === null, JSON.stringify({ c: roomy.count, o: roomy.heldOff }));
const tight = suggestCount(job, { stock: { inventory: 300, listed: 0, listings: [] }, coins: 1e9, liquidity: { ...stable, sold: { enough: true, perDay: 1000 } }, ...away });
check("stock past a day of sales does", tight.count === 700 && tight.heldOff === 100 && tight.short === "held", JSON.stringify({ c: tight.count, o: tight.heldOff }));
const done = suggestCount(job, { stock: { inventory: 900, listed: 0, listings: [] }, coins: 1e9, liquidity: stable, ...away });
check("holding a whole job means nothing to make", done.count === 0 && done.fill === 0);
// No more than a day of sales, with what you hold counted in.
const selling = (perDay) => ({ ...stable, sold: { enough: true, perDay } });
const day = suggestCount(job, { stock: none, coins: 1e9, liquidity: selling(300), ...away });
check("a day of sales caps the job", day.count === 300 && day.short === "sales" && day.cappedBySales && Math.abs(day.fill - 3 / 8) < 1e-9, JSON.stringify({ c: day.count, f: day.fill }));
const dayHeld = suggestCount(job, { stock: { inventory: 0, listed: 320, listings: [] }, coins: 1e9, liquidity: selling(300), ...away });
check("holding a day of sales means nothing to make", dayHeld.count === 0 && dayHeld.fill === 0, String(dayHeld.count));
const notYet = suggestCount(job, { stock: none, coins: 1e9, liquidity: { ...stable, sold: { enough: false, perDay: 10 } }, ...away });
check("too few hours of sales: no cap", notYet.count === 800 && !notYet.cappedBySales);
const poorStable = suggestCount(job, { stock: none, coins: 10000, liquidity: stable, ...away });
const poorThin = suggestCount(job, { stock: none, coins: 10000, liquidity: { rating: "thin", known: true }, ...away });
check("a stable market may use 60% of the coins", poorStable.limitedByCoins && poorStable.short === "coins" && poorStable.count === 120, String(poorStable.count));
check("a thin market only 10%", poorThin.limitedByCoins && poorThin.count === 20, String(poorThin.count));
const active = suggestCount(job, { stock: none, coins: 10000, liquidity: stable, ...PLAN_MODES.active });
check("active: half-hour jobs", active.count === 50 && active.plannedHours === 0.5, String(active.count));
const medium = suggestCount(job, { stock: none, coins: 10000, liquidity: { rating: "thin", known: true }, ...PLAN_MODES.medium });
check("medium: 2 h jobs, 15% of the coins on a thin market", medium.plannedHours === 2 && medium.limitedByCoins && medium.count === 30, String(medium.count));
// With a plan, the focus scale is what the planned hours give within the coins:
// with little coins, a craft that loses gold doesn't top a 90%-gold list on its XP.
{
    const who = skillingCharacter(character, items, data);
    const plan = { ...PLAN_MODES.active, stock: () => none, book: () => null, coins: 20000, have: () => 0, liquidity: () => ({ rating: "stable", known: true }) };
    // One craft worth a fortune that the coins can't buy materials for (like Chrono Gloves).
    const rich = Object.values(data.actionDetailMap).find((a) => a.type === "/action_types/tailoring" && a.inputItems?.length && a.levelRequirement.level <= 20 && a.hrid !== "/actions/tailoring/rough_leather");
    const prices = { ...marketData, [rich.outputItems[0].itemHrid]: { 0: { a: 5e9, b: 4e9 } } };
    for (const input of rich.inputItems) prices[input.itemHrid] = { 0: { a: 1e6, b: 9e5 } };
    const richMarket = marketPricer((hrid) => prices[hrid]?.[0], data, "ask");
    const list = rankSkilling(who, data, richMarket, { skill: "tailoring", goldWeight: 0.9, plan }).available.filter((e) => e.valid);
    const firstPaying = list.findIndex((e) => e.goldPerDay > 0 && (e.suggestion?.fill ?? 1) > 0);
    const firstLosing = list.findIndex((e) => e.goldPerDay < 0);
    const top = Math.max(...list.map((e) => e.score));
    const richEntry = list.find((e) => e.hrid === rich.hrid);
    check("an action the coins can't carry doesn't set the focus scale", top > 0.5 && richEntry?.goldPerDay > 1e9 && richEntry.suggestion.fill === 0, `${top} ${rich.hrid} ${richEntry?.goldPerDay} ${richEntry?.suggestion?.fill}`);
    check("a losing craft ranks under paying ones at 90% gold", firstPaying >= 0 && (firstLosing < 0 || firstPaying < firstLosing), `${list[0]?.action.name} ${firstPaying} ${firstLosing}`);
}

// A craft that loses gold is planned within the coins too.
const losing = suggestCount({ ...job, profitPerHour: -500, revenuePerAction: 40 }, { stock: none, coins: 10000, liquidity: stable, ...away });
check("a losing craft is limited by the coins too", losing && losing.count === 120 && losing.limitedByCoins && losing.batch.profit < 0, JSON.stringify(losing && { c: losing.count, p: losing.batch.profit }));

// The materials to buy: their markets rate the job too, and a fresh order book caps it.
const thinInput = (hrid) => ({ liquidity: hrid === "/items/x" ? { rating: "thin", known: true } : stable, book: null });
const byInput = suggestCount(job, { stock: none, coins: 10000, liquidity: stable, inputMarket: thinInput, ...away });
check("a thin material market sets the coins", byInput.count === 20 && byInput.ratedBy === "/items/x" && byInput.liquidity.rating === "thin" && byInput.productLiquidity.rating === "stable", JSON.stringify({ c: byInput.count, r: byInput.ratedBy }));
const owned = suggestCount(job, { stock: none, coins: 10000, liquidity: stable, inputMarket: thinInput, have: (h) => (h === "/items/x" ? 1000 : 0), ...away });
check("a material you hold enough of doesn't rate the job", owned.ratedBy === null && owned.count === 800, JSON.stringify({ c: owned.count, r: owned.ratedBy }));
// What you hold counts at what it would sell for (here 40 a unit), not the ask (50).
{
    const heldJob = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, have: (h) => (h === "/items/x" ? 300 : 0), heldPrice: () => 40, ...away });
    check("held materials count at their sell value", heldJob.count === 800 && heldJob.batch.heldSaving === 300 * 10 && heldJob.batch.heldValue === 300 * 40 && heldJob.batch.materials === 800 * 50 - 3000 && heldJob.batch.toBuy === 500 * 50, JSON.stringify(heldJob.batch));
    const atAsk = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, have: (h) => (h === "/items/x" ? 300 : 0), ...away });
    check("…without a held price, at the ask as before", atAsk.batch.heldSaving === 0 && atAsk.batch.materials === 800 * 50);
}
{
    // In the ranking: a craft you hold the materials for earns more over the planned hours.
    const who = skillingCharacter(character, items, data);
    const base = { ...PLAN_MODES.away, stock: () => none, book: () => null, coins: 1e9, liquidity: () => stable };
    const pick = (have) => rankSkilling(who, data, market, { skill: "tailoring", plan: { ...base, have } }).available.find((e) => e.hrid === "/actions/tailoring/rough_leather");
    const without = pick(() => 0);
    const input = without.inputs[0];
    const withStock = pick((h) => (h === input.itemHrid ? 1e6 : 0));
    const perUnit = input.price - (marketData[input.itemHrid][0].b * 0.96);
    const expected = without.plannedGoldPerDay + (withStock.suggestion.count * input.count * perUnit * 24) / withStock.suggestion.plannedHours;
    check("ranking: held materials at the bid after tax raise the planned gold", Math.abs(withStock.plannedGoldPerDay - expected) < 1e-6 && withStock.plannedGoldPerDay > without.plannedGoldPerDay, `${without.plannedGoldPerDay} → ${withStock.plannedGoldPerDay} (expected ${expected})`);
}
const now = Date.now();
const book = (at) => ({ at, asks: [{ price: 50, quantity: 60 }, { price: 52, quantity: 40 }, { price: 80, quantity: 1000 }], bids: [] });
const booked = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), have: (h) => (h === "/items/x" ? 30 : 0), now, ...away });
check("a fresh material order book caps the job", booked.count === 130 && booked.limitedByBook === "/items/x" && booked.short === "book" && booked.inputs[0].nearAsks === 100 && booked.inputs[0].toBuy === 100, JSON.stringify({ c: booked.count, i: booked.inputs }));
check("…bought up the book: 60 at 50 and 40 at 52, the last action keeping Away's 5% margin (≤ 56.5 a unit)", booked.batch.toBuy === 60 * 50 + 40 * 52 && Math.abs(booked.inputs[0].maxPrice - 56.5) < 1e-9 && Math.abs(booked.inputs[0].averagePrice - 50.8) < 1e-9 && booked.batch.aboveAsk === 80, JSON.stringify({ t: booked.batch.toBuy, i: booked.inputs[0] }));
{
    // More profit per action carries the job deeper into the book: 80 a unit still leaves 5% on 70.
    const rich = suggestCount({ ...job, profitPerHour: 4000 }, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), have: (h) => (h === "/items/x" ? 30 : 0), now, ...away });
    check("a richer action buys deeper into the book, at what it costs there", rich.count === 800 && rich.limitedByBook === null && rich.batch.toBuy === 60 * 50 + 40 * 52 + 670 * 80 && rich.batch.materials === 800 * 50 + rich.batch.aboveAsk && rich.batch.profit < 800 * 40, JSON.stringify({ c: rich.count, t: rich.batch.toBuy, i: rich.inputs[0] }));
    // A swinging price asks for that margin too: 10% of 70 leaves 3 for the units above 50.
    const swinging = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, price: { swing: 0.1 }, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), have: (h) => (h === "/items/x" ? 30 : 0), now, ...away });
    check("Away: the margin is at least the price's swing", Math.abs(swinging.inputs[0].maxPrice - 53) < 1e-9 && swinging.minMargin === 0.1, JSON.stringify(swinging.inputs[0]));
    // The shorter plans only ask that the last action still pays: up to 60.
    const active = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), now, ...PLAN_MODES.active });
    check("Active: bought up while the last action still pays", Math.abs(active.inputs[0].maxPrice - 60) < 1e-9 && active.minMargin === 0, JSON.stringify(active.inputs[0]));
}
{
    // The Buy Listing window's limit: the price the last action still makes 5% at – in Active too.
    const away5 = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), now, ...away });
    const active5 = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 3600000) }), now, ...PLAN_MODES.active });
    const swing5 = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, price: { swing: 0.1 }, now, ...away });
    check("limit price: 5% of the last action, in Away and Active", Math.abs(away5.inputs[0].limitPrice - 56.5) < 1e-9 && Math.abs(active5.inputs[0].limitPrice - 56.5) < 1e-9 && active5.limitMargin === 0.05, JSON.stringify([away5.inputs[0].limitPrice, active5.inputs[0].limitPrice]));
    check("limit price: Away's bigger margin on a swinging price, without an order book too", Math.abs(swing5.inputs[0].limitPrice - 53) < 1e-9 && swing5.limitMargin === 0.1, JSON.stringify(swing5.inputs[0]));
}
{
    // The ranking counts what the materials cost up the book, not only at the lowest ask.
    const who = skillingCharacter(character, items, data);
    const base = { ...PLAN_MODES.away, stock: () => none, book: () => null, coins: 1e9, have: () => 0, liquidity: () => stable };
    const steep = (hrid) => {
        const ask = marketData[hrid]?.[0]?.a || 1;
        return { liquidity: stable, book: { at: Date.now(), asks: [{ price: ask, quantity: 1 }, { price: ask * 1.03, quantity: 1e7 }], bids: [] } };
    };
    const flat = rankSkilling(who, data, market, { skill: "tailoring", goldWeight: 1, plan: { ...base, inputMarket: () => ({ liquidity: stable, book: null }) } }).available;
    const upBook = rankSkilling(who, data, market, { skill: "tailoring", goldWeight: 1, plan: { ...base, inputMarket: steep } }).available;
    const pick = upBook.find((e) => e.valid && e.suggestion?.count > 0 && e.suggestion.batch.aboveAsk > 0);
    const before = pick && flat.find((e) => e.hrid === pick.hrid);
    check("materials bought up the book lower the job's ranking", pick && before && pick.score < before.score - 1e-9, JSON.stringify(pick && { h: pick.hrid, a: pick.suggestion.batch.aboveAsk, s: pick.score, b: before?.score }));
}
const stale = suggestCount(job, { stock: none, coins: 1e9, liquidity: stable, inputMarket: () => ({ liquidity: stable, book: book(now - 13 * 3600000) }), now, ...away });
check("an old material order book doesn't", stale.count === 800 && stale.limitedByBook === null && stale.inputs[0].bookAt === null);

// The whole chain in the planned hours, with what it still buys within the coins.
const chain = { profitPerHour: 2000, hoursPerAction: 0.04, cashPerAction: 10, bought: ["/items/y"] };
const chained = suggestChainCount(job, chain, { stock: { inventory: 20, listed: 0, listings: [] }, coins: 1e9, liquidity: stable, ...away });
check("chain: the planned hours for the whole chain, less stock", chained.heldOff === 20 && chained.count === 180 && Math.abs(chained.hours - 7.2) < 1e-9 && chained.cash === 1800, JSON.stringify(chained));
const chainPoor = suggestChainCount(job, chain, { stock: none, coins: 1000, liquidity: stable, inputMarket: () => ({ liquidity: { rating: "thin", known: true } }), ...away });
check("chain: what it buys within the coins of its thinnest market", chainPoor.count === 10 && chainPoor.limitedByCoins && chainPoor.ratedBy === "/items/y", JSON.stringify(chainPoor));

// Upgrades: payback counts selling it again at the bid; each +level shows its step over the next lower one.
const needleOffers = [{ enhancementLevel: 0, price: 1000, bid: 800 }, { enhancementLevel: 3, price: 3000, bid: 2000 }, { enhancementLevel: 5, price: 9000, bid: null }];
const ups = rankUpgrades(skillingCharacter(character, items, data), data, market, "tailoring", { equipped: {}, owned: {}, houseLevels: {}, listings: (hrid) => (hrid === "/items/azure_needle" ? needleOffers : []), actionHrid: "/actions/tailoring/rough_leather" });
const needle = (level) => ups.upgrades.find((u) => u.itemHrid === "/items/azure_needle" && u.enhancementLevel === level);
const n0 = needle(0), n3 = needle(3), n5 = needle(5);
check("upgrades measured on the action given", ups.base.action.hrid === "/actions/tailoring/rough_leather", ups.base?.action.hrid);
check("payback after resale at the bid", n0 && Math.abs(n0.cost - (1000 - 800 * 0.96)) < 1e-9 && Math.abs(n0.paybackDays - n0.cost / n0.gainPerDay) < 1e-12, JSON.stringify(n0 && { c: n0.cost, d: n0.paybackDays }));
check("no bid: resale at the vendor price", n5 && Math.abs(n5.resale - data.itemDetailMap["/items/azure_needle"].sellPrice) < 1e-9 && n5.resaleLevel === null && n0.resaleLevel === 0);
// Nobody buys +5, but someone buys +4 (with nothing listed there): that bid is the floor.
const needleBids = [{ enhancementLevel: 0, bid: 800 }, { enhancementLevel: 3, bid: 2000 }, { enhancementLevel: 4, bid: 2500 }];
const upsBids = rankUpgrades(skillingCharacter(character, items, data), data, market, "tailoring", { equipped: {}, owned: {}, houseLevels: {}, listings: (hrid) => (hrid === "/items/azure_needle" ? needleOffers : []), bids: (hrid) => (hrid === "/items/azure_needle" ? needleBids : []), actionHrid: "/actions/tailoring/rough_leather" });
const b5 = upsBids.upgrades.find((u) => u.itemHrid === "/items/azure_needle" && u.enhancementLevel === 5);
check("no bid at its +level: the nearest lower level's bid", b5 && Math.abs(b5.resale - 2500 * 0.96) < 1e-9 && b5.resaleLevel === 4 && Math.abs(b5.cost - (9000 - 2500 * 0.96)) < 1e-9, JSON.stringify(b5 && { r: b5.resale, l: b5.resaleLevel }));
check("a +level's step over the next lower one", n5?.step && n5.step.from === 3 && n5.step.price === 6000 && Math.abs(n5.step.gainPerDay - (n5.gainPerDay - n3.gainPerDay)) < 1e-6 && !n0.step, JSON.stringify(n5?.step));

// A tool the next tier replaces before it pays back is set aside: just short of Tailoring 35 with Burble
// Needles for sale, the Azure Needles wait; far from 35, or with no Burble for sale at their +level, they don't.
{
    const tableData = { ...data, levelExperienceTable: Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2)) };
    const at = (level, xp) => { const w = skillingCharacter(character, items, data); return { ...w, levels: { ...w.levels, "/skills/tailoring": level }, experience: { ...w.experience, "/skills/tailoring": xp } }; };
    const burble = [{ enhancementLevel: 0, price: 5000, bid: 4000 }, { enhancementLevel: 5, price: 20000, bid: 15000 }];
    const offersOf = (withBurble) => (hrid) => (hrid === "/items/azure_needle" ? needleOffers : withBurble && hrid === "/items/burble_needle" ? withBurble : []);
    const opts = (withBurble) => ({ equipped: {}, owned: {}, houseLevels: {}, listings: offersOf(withBurble), actionHrid: "/actions/tailoring/rough_leather" });
    const near35 = rankUpgrades(at(34, tableData.levelExperienceTable[35] - 1), tableData, market, "tailoring", opts(burble));
    const azure = (list) => list.filter((u) => u.itemHrid === "/items/azure_needle").map((u) => u.enhancementLevel).sort();
    check("a tool the next tier replaces before it pays back is set aside", azure(near35.upgrades).length === 0 && azure(near35.outlived).join() === "0,3,5" && near35.outlived.every((u) => u.nextTier.itemHrid === "/items/burble_needle" && u.nextTier.level === 35 && u.nextTier.days < u.paybackDays), JSON.stringify(near35.outlived.map((u) => [u.enhancementLevel, u.nextTier.days, u.paybackDays])));
    const far = rankUpgrades(at(20, tableData.levelExperienceTable[20]), tableData, market, "tailoring", opts(burble));
    check("…not when the next tier is far off", azure(far.upgrades).join() === "0,3,5" && !far.outlived.length);
    const onlyPlain = rankUpgrades(at(34, tableData.levelExperienceTable[35] - 1), tableData, market, "tailoring", opts([{ enhancementLevel: 0, price: 5000, bid: 4000 }]));
    check("…and only down to the +levels the next tier is for sale at", azure(onlyPlain.outlived).join() === "0" && azure(onlyPlain.upgrades).join() === "3,5", JSON.stringify({ out: azure(onlyPlain.outlived), kept: azure(onlyPlain.upgrades) }));
    check("…without the game's level table nothing is set aside", !rankUpgrades(at(34, 0), data, market, "tailoring", opts(burble)).outlived.length);
}

// The guide's trick: craft Snake Fang Dirks for the XP and decompose them, using the fangs and cheese again.
{
    const who = { ...skillingCharacter(character, items, data), levels: { ...skillingCharacter(character, items, data).levels, "/skills/cheesesmithing": 20, "/skills/alchemy": 20 } };
    const dirk = data.actionDetailMap["/actions/cheesesmithing/snake_fang_dirk"];
    // Fangs dear, the dirk cheap to sell: decomposing it back pays.
    const prices = { ...marketData, "/items/snake_fang": { 0: { a: 2000, b: 1900 } }, "/items/verdant_cheese": { 0: { a: 60, b: 55 } }, "/items/snake_fang_dirk": { 0: { a: 900, b: 800 } } };
    const m = marketPricer((hrid) => prices[hrid]?.[0], data, "bid");
    const plain = daily(evaluateAction(dirk, who, data, m, []));
    const loop = decomposeCraft(plain, who, data, m);
    const fang = (r) => r.inputs.find((i) => i.itemHrid === "/items/snake_fang");
    const back = loop?.decomposeCraft;
    const rate = back?.decompose.successRate;
    check("craft and decompose: the fangs come back at the decompose odds and are bought less", loop && near(fang(loop).count, fang(plain).count - Math.min(fang(plain).count, 5 * rate)) && back.reused.some((x) => x.itemHrid === "/items/snake_fang"), JSON.stringify(loop && { f: fang(loop).count, rate }));
    check("…the decompose coins are paid, the dirk isn't sold", loop.inputs.some((i) => i.itemHrid === "/items/coin" && near(i.count, 5 * (10 + 15))) && loop.outputs.find((o) => o.itemHrid === "/items/snake_fang_dirk").decomposed);
    const share = (1 / plain.actionsPerHour) / (1 / plain.actionsPerHour + 1 / back.decompose.actionsPerHour);
    check("…the hours split between crafting and decomposing", near(back.share, share) && near(loop.actionsPerHour, plain.actionsPerHour * share) && near(loop.xpPerHour, plain.xpPerHour * share));
    check("…and it earns more than selling the dirks", loop.goldPerDay > plain.goldPerDay, `${loop.goldPerDay} vs ${plain.goldPerDay}`);
    // A dirk that sells well: no loop.
    const dear = marketPricer((hrid) => (hrid === "/items/snake_fang_dirk" ? { a: 1e6, b: 1e6 } : prices[hrid]?.[0]), data, "bid");
    check("craft and decompose: not when the item sells for more", decomposeCraft(daily(evaluateAction(dirk, who, data, dear, [])), who, data, dear) === null);
    // In the list, with a plan: no stock or buyers of the dirk count.
    const plan = { ...PLAN_MODES.away, stock: () => ({ inventory: 99, listed: 0, listings: [] }), book: () => null, coins: 1e9, have: () => 0, liquidity: () => ({ rating: "thin", known: true }) };
    const row = rankSkilling(who, data, m, { skill: "cheesesmithing", goldWeight: 1, plan }).available.find((e) => e.hrid === dirk.hrid);
    check("ranking: the loop is the row, planned without the dirk's market", row?.decomposeCraft && row.suggestion.productLiquidity === REUSED_MARKET && row.suggestion.held === 0 && row.chain === null, JSON.stringify(row && { d: !!row.decomposeCraft, l: row.suggestion?.productLiquidity }));
}

// Focus per skill: each skill ranked (and its teas picked) with its own focus,
// the same as ranking it alone with that focus.
{
    const who = skillingCharacter(character, items, data);
    const own = { "/action_types/foraging": 0, "/action_types/tailoring": 1 };
    const mixed = rankSkilling(who, data, market, { skill: "all", goldWeight: (type) => own[type] ?? 0.5 }).available;
    let same = 0;
    const off = [];
    for (const [type, weight] of Object.entries(own)) {
        const alone = rankSkilling(who, data, market, { skill: type.split("/").pop(), goldWeight: weight }).available;
        for (const entry of alone) {
            const m = mixed.find((e) => e.hrid === entry.hrid);
            if (m && m.best.result.teas.join() === entry.best.result.teas.join()) same++;
            else off.push(entry.action.name);
        }
        const order = mixed.filter((e) => e.action.type === type).map((e) => e.hrid);
        const aloneOrder = alone.filter((e) => order.includes(e.hrid)).map((e) => e.hrid);
        check(`focus per skill: ${type.split("/").pop()} keeps its own order in All skills`, order.join() === aloneOrder.join());
    }
    check("focus per skill: teas picked with the skill's own focus", same > 0 && !off.length, off.slice(0, 5).join(", "));
    const fixed = rankSkilling(who, data, market, { skill: "all", goldWeight: 0.5 }).available;
    const byFn = rankSkilling(who, data, market, { skill: "all", goldWeight: () => 0.5 }).available;
    check("focus per skill: one focus for every skill ranks as before", fixed.map((e) => e.hrid).join() === byFn.map((e) => e.hrid).join());
}

// 🔍 Read order books: the top jobs' materials to buy, once each, until all are fresh.
{
    const job = (name, inputs, count = 10) => ({ valid: true, hrid: name, action: { name }, suggestion: { count, inputs } });
    const list = [
        job("A", [{ itemHrid: "/items/jade", toBuy: 5 }, { itemHrid: "/items/catalyst_of_coinification", toBuy: 4 }]),
        job("B", [{ itemHrid: "/items/catalyst_of_coinification", toBuy: 2 }, { itemHrid: "/items/pearl", toBuy: 0 }]),
        job("C", [{ itemHrid: "/items/sword", enhancementLevel: 3, toBuy: 1 }]),
        job("D", [{ itemHrid: "/items/amber", toBuy: 1 }], 0),
    ];
    const now = 1e12;
    const books = { "/items/jade": now - 60e3, "/items/catalyst_of_coinification": now - BOOK_CHECK_FRESH_MS - 1 };
    const c = booksToCheck(list, (hrid) => (books[hrid] ? { at: books[hrid] } : null), now);
    check("read order books: materials of the top jobs, each once, none for a job of 0 or nothing to buy", c.materials.map((m) => `${m.itemHrid}#${m.level}`).join() === "/items/jade#0,/items/catalyst_of_coinification#0,/items/sword#3", JSON.stringify(c.materials));
    check("read order books: a stale book is read again, the next is the first missing", c.missing.length === 2 && c.next.itemHrid === "/items/catalyst_of_coinification" && c.oldest === now - 60e3);
    const done = booksToCheck(list, () => ({ at: now }), now);
    check("read order books: done when all are fresh", !done.next && done.missing.length === 0);
    check("read order books: only the top ten", booksToCheck(Array.from({ length: 12 }, (_, i) => job(`J${i}`, [{ itemHrid: `/items/x${i}`, toBuy: 1 }])), () => null, now).materials.length === BOOK_CHECK_TOP);
}

// Catalysts in How many: the Jade job buys enough for 90% of jobs, the batch still counts the average used.
{
    const catalyst = "/items/catalyst_of_coinification";
    const entry = {
        action: { function: "/action_functions/alchemy" },
        valid: true,
        mainCount: 1,
        actionsPerHour: 483,
        teaPerHour: 0,
        inputs: [{ itemHrid: "/items/jade", count: 1, price: 27500, value: 27500 }, { itemHrid: catalyst, count: 0.805, price: 6025, value: 0.805 * 6025, catalyst: true }],
        outputs: [{ itemHrid: "/items/coin", kind: "product", count: 32200, price: 1, value: 32200 }],
        revenuePerAction: 32200,
        costPerAction: 27500 + 0.805 * 6025,
    };
    entry.profitPerHour = entry.actionsPerHour * (entry.revenuePerAction - entry.costPerAction);
    entry.margin = entry.profitPerHour / (entry.actionsPerHour * entry.revenuePerAction);
    const s = suggestCount(entry, { stock: { inventory: 0, listed: 0, listings: [] }, hours: 8, coinShare: { stable: 1, ok: 1, thin: 1 }, liquidity: { rating: "stable", known: true } });
    const cat = s.inputs.find((i) => i.itemHrid === catalyst);
    check("How many: catalysts for 90% of jobs, the average used beside them", cat.toBuy === catalystsFor(s.count, 0.805) && cat.toBuy > Math.ceil(0.805 * s.count) && near(cat.used, 0.805 * s.count) && s.inputs.find((i) => i.itemHrid === "/items/jade").toBuy === s.count, `${s.count} actions: ${cat.toBuy} vs ${cat.used}`);
    check("How many: the batch's cost counts the catalysts used, not the spare ones", near(s.batch.materials, s.count * entry.costPerAction));
}

check("thin margin under 5%", thinMargin({ costPerAction: 1, profitPerHour: 1, margin: 0.03 }) && !thinMargin({ costPerAction: 1, profitPerHour: 1, margin: 0.2 }));
check("thin margin under the price's swing", thinMargin({ costPerAction: 1, profitPerHour: 1, margin: 0.08 }, 0.12) && !thinMargin({ costPerAction: 0, profitPerHour: 1, margin: 1 }, 0.5));

// Level teas unlock jobs above your level, as the game counts it (Tailoring 20; Ultra Tailoring Tea +8).
{
    const who = skillingCharacter(character, items, data);
    who.drinks["/action_types/tailoring"] = [];
    const { available, upcoming } = rankSkilling(who, data, market, { skill: "tailoring", goldWeight: 1 });
    const linen = available.find((e) => e.hrid === "/actions/tailoring/linen_robe_top"); // Tailoring 27
    check("a job 7 levels up is listed: a level tea unlocks it", linen && linen.unlockTea === "/items/ultra_tailoring_tea" && linen.teas.includes("/items/ultra_tailoring_tea") && !linen.locked && linen.betterTeas, JSON.stringify(linen && { tea: linen.unlockTea, teas: linen.teas }));
    check("…but not one 9 levels up (Linen Hat would be fine, Bamboo Boots 35 isn't)", !available.some((e) => e.action.levelRequirement.level > 28));
    const boots = upcoming.find((e) => e.hrid === "/actions/tailoring/bamboo_boots");
    check("upcoming: Bamboo Boots (35) in 7 levels, at 27 with the tea", boots && boots.needLevels === 7 && boots.unlockAt === 27 && boots.unlockTea === "/items/ultra_tailoring_tea" && !boots.locked, JSON.stringify(boots && { n: boots.needLevels, at: boots.unlockAt, tea: boots.unlockTea }));
    const own = evaluateAction(data.actionDetailMap["/actions/tailoring/linen_robe_top"], who, data, market, []);
    check("evaluateAction without the tea: locked, not valid", own.locked && !own.valid);
    who.drinks["/action_types/tailoring"] = ["/items/ultra_tailoring_tea"];
    const slotted = rankSkilling(who, data, market, { skill: "tailoring", goldWeight: 1 }).available.find((e) => e.hrid === "/actions/tailoring/linen_robe_top");
    check("with the tea in your slots: no note", slotted && slotted.unlockTea === null && !slotted.current.locked);
}

// Near-equal tea setups: the advice keeps the one nearest your slots (within TEA_TIE of the best), comparisons take the best.
{
    const action = data.actionDetailMap["/actions/tailoring/cotton_robe_top"] || Object.values(data.actionDetailMap).find((a) => a.type === "/action_types/tailoring");
    const who = { drinks: { [action.type]: ["/items/efficiency_tea"] }, slots: { [action.type]: 1 } };
    const market = { buy: () => 1 };
    const gold = { "/items/artisan_tea": 1000, "/items/efficiency_tea": 995 };
    const evaluate = (teas) => ({ teas, locked: false, goldPerDay: teas.length ? gold[teas[0]] ?? 500 : 400, xpPerDay: 0 });
    const plain = bestTeas(action, who, data, market, evaluate).result.teas;
    const tied = bestTeas(action, who, data, market, evaluate, (r) => r.goldPerDay, { tie: TEA_TIE }).result.teas;
    check("tea advice: within 1 % of the best, your own teas stay; without the tie, the best", plain.join() === "/items/artisan_tea" && tied.join() === "/items/efficiency_tea", JSON.stringify({ plain, tied }));
    gold["/items/efficiency_tea"] = 980;
    check("tea advice: 2 % behind, the best is advised", bestTeas(action, who, data, market, evaluate, (r) => r.goldPerDay, { tie: TEA_TIE }).result.teas.join() === "/items/artisan_tea");
}

// A fixed setup (a 🔨 plan's one setup) counts as the best for its type's actions, and is advised even where it does less.
{
    const who = skillingCharacter(character, new Map(character.characterItems.map((i) => [i.hash, i])), data);
    const type = "/action_types/tailoring";
    const fixed = ["/items/wisdom_tea"];
    const list = rankSkilling(who, data, market, { skill: "tailoring", fixedTeas: { [type]: fixed } }).available.filter((e) => e.action.type === type);
    const free = rankSkilling(who, data, market, { skill: "tailoring" }).available.filter((e) => e.action.type === type);
    check("fixed teas: every tailoring action's best is the plan's setup, advised over your slots", list.length > 0 && list.every((e) => e.best.result.teas.join() === fixed.join() && (e.betterTeas || e.current.teas.join() === fixed.join())), JSON.stringify(list.slice(0, 2).map((e) => [e.best.result.teas, e.betterTeas])));
    check("fixed teas: without them, the best of the setups as before", free.some((e) => e.best.result.teas.join() !== fixed.join()));
}

console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
