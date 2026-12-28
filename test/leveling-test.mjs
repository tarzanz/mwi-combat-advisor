// Checks the Enhancing and Alchemy rules without a browser: the numbers the
// game's own Alchemy window showed (Alchemy 28 + Alchemy Tea), the wiki's
// enhancing examples, and the attempts per target against a plain Markov solve.
// Usage: node test/leveling-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { alchemyActions, alchemyHrid, catalystsFor, coinCost, decomposeAction, decomposeEssence, evaluateAlchemy, levelPenalty } from "../src/alchemy.js";
import { BASE_RATES, MAX_TARGET, MIN_PROTECT, cheapestProtection, enhanceCycles, enhancingActions, evaluateEnhance, levelBonus, protectedCycle, selfEnhanceCosts } from "../src/enhancing.js";
import { alchemyChain } from "../src/alchemy-chain.js";
import { PAYBACK_FLOOR, PLAN_MODES, coinsPerXp, decomposeFinisher, enhanceBudget, marketPricer, keepable, rankSkilling, steadyJob } from "../src/skilling.js";
import { itemSkillBuffs, rankUpgrades } from "../src/skilling-upgrades.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, "engine/data");
const data = {};
for (const f of readdirSync(dataDir)) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

const marketData = {};
for (const item of Object.values(data.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2.5 * (item.sellPrice || 1) } };
const market = marketPricer((hrid) => marketData[hrid]?.[0], data, "bid");

// ---------- Alchemy: the game's window at Alchemy 28 with Alchemy Tea (+3 levels) ----------
const ALCHEMY = "/action_types/alchemy";
const alchemist = {
    levels: { "/skills/alchemy": 28, "/skills/enhancing": 30 },
    buffs: { [ALCHEMY]: [
        { typeHrid: "/buff_types/action_speed", flatBoost: 0.3, ratioBoost: 0 },
        { typeHrid: "/buff_types/wisdom", flatBoost: 0.465, ratioBoost: 0 },
        { typeHrid: "/buff_types/rare_find", flatBoost: 0.035, ratioBoost: 0 },
    ] },
    drinks: {},
    slots: { [ALCHEMY]: 1, "/action_types/enhancing": 1 },
    concentration: 1,
};
const actions = alchemyActions(data, market);
const coinify = (item) => evaluateAlchemy(actions.find((a) => a.hrid === `/actions/alchemy/coinify#/items/${item}`), alchemist, data, market, ["/items/alchemy_tea"]);
const coffee = coinify("channeling_coffee");
const donut = coinify("blueberry_donut");
// Without a catalyst, as in the screenshots.
const plain = (r) => r.catalyst.itemHrid === null;
check("success below the item's level: Channeling Coffee 39.55%", plain(coffee) ? near(coffee.successRate, 0.3955) : near(0.7 * (1 + levelPenalty(31, 60)), 0.3955), `${coffee.successRate} (${coffee.catalyst.itemHrid})`);
check("level penalty 0.9 / item level per level", near(levelPenalty(31, 60), -0.435) && levelPenalty(31, 10) === 0);
check("success at or above the item's level: Blueberry Donut 70%", near(0.7 * (1 + levelPenalty(31, 10)), 0.7));
check("XP 1.0 × (10 + item level) × wisdom: 102.5 and 29.3 on a success", near(1.0 * 70 * 1.465, 102.55, 1e-9) && near(coffee.xpPerAction / (coffee.successRate + 0.1 * (1 - coffee.successRate)), 102.55, 1e-6), String(coffee.xpPerAction));
check("20 s / (1 + speed): 15.38 s", near(coffee.cycleSeconds, 20 / 1.3), String(coffee.cycleSeconds));
const essence = (r) => r.outputs.find((o) => o.itemHrid === "/items/alchemy_essence")?.count;
const crate = (r, size) => r.outputs.find((o) => o.itemHrid === `/items/${size}_artisans_crate`)?.count;
check("Alchemy Essence (100 + level) / 1800: 8.89% and 6.11%", near(essence(coffee), 160 / 1800) && near(essence(donut), 110 / 1800));
check("crates by level with rare find: Medium ~0.060%, Small ~0.079%", near(crate(coffee, "medium"), (125 / 216000) * 1.035) && near(crate(donut, "small"), (110 / 144000) * 1.035) && near(crate(donut, "small") * 100, 0.0791, 5e-4), `${crate(coffee, "medium")} ${crate(donut, "small")}`);
check("coinify gives 5 × sell price: 400 and 50 coins", coffee.outputs.some((o) => o.itemHrid === "/items/coin" && near(o.count, 400 * coffee.successRate)) && donut.outputs.some((o) => o.itemHrid === "/items/coin" && near(o.count, 50 * donut.successRate)));
const coffeeDetail = data.itemDetailMap["/items/channeling_coffee"];
check("decompose costs 5 × (10 + level), transmute max(50, sell / 5)", coinCost("decompose", coffeeDetail) === 350 && coinCost("transmute", coffeeDetail) === 50 && coinCost("coinify", coffeeDetail) === 0);
const essenceAction = actions.find((a) => a.hrid === "/actions/alchemy/transmute#/items/swamp_essence");
const bulk = evaluateAlchemy(essenceAction, alchemist, data, market, []);
// 30% of successes give Swamp Essence back: 10 × 30% × the success rate needn't be bought again.
check("bulk: one transmute takes 10 essences, some come back", bulk.bulk === 10 && near(bulk.inputs[0].count, 10 - 10 * 0.3 * bulk.successRate) && bulk.coinCost === 500, `${bulk.inputs[0].count} ${bulk.coinCost}`);
// A catalyst is used up only on a success, and is picked when it pays.
const withCatalyst = actions.map((a) => evaluateAlchemy(a, alchemist, data, market, [])).find((r) => r.catalyst.itemHrid);
check("a catalyst is used only on a success", !withCatalyst || near(withCatalyst.inputs.find((i) => i.catalyst).count, withCatalyst.successRate));

// The guide's examples (Alchemy 100, Holy Alembic: 10.53 s; Catalytic Tea: × 1.0553).
{
    const pro = { levels: { "/skills/alchemy": 100 }, buffs: { [ALCHEMY]: [{ typeHrid: "/buff_types/action_speed", flatBoost: 0.9, ratioBoost: 0 }, { typeHrid: "/buff_types/alchemy_success", flatBoost: 0, ratioBoost: 0.0553 }] }, drinks: {}, slots: { [ALCHEMY]: 3 }, concentration: 1 };
    const guideMarket = marketPricer((hrid) => ({ "/items/arcane_log": { a: 540, b: 500 }, "/items/woodcutting_essence": { a: 255, b: 255 }, "/items/enchanted_essence": { a: 1550, b: 1500 } })[hrid] || marketData[hrid]?.[0], data, "bid");
    const list = alchemyActions(data, guideMarket);
    const log = evaluateAlchemy(list.find((a) => a.hrid === "/actions/alchemy/decompose#/items/arcane_log"), pro, data, guideMarket, []);
    check("guide: decompose Arcane Log – 2 logs, 900 coins, 20 Woodcutting Essence at 63.32%", log.bulk === 2 && log.coinCost === 900 && near(log.successRate, 0.6332 + 0.6 * log.catalyst.bonus, 1e-4) && near(log.outputs.find((o) => o.itemHrid === "/items/woodcutting_essence").count, 20 * log.successRate) && near(log.cycleSeconds, 10.53, 0.01), `${log.bulk} ${log.coinCost} ${log.successRate} ${log.cycleSeconds}`);
    const enchanted = evaluateAlchemy(list.find((a) => a.hrid === "/actions/alchemy/coinify#/items/enchanted_essence"), pro, data, guideMarket, []);
    // The guide uses no catalyst; one is picked here when it pays, adding its 15%.
    check("guide: coinify 5 Enchanted Essence for 12,500 coins at 73.87% (+ the catalyst's 15% when one pays)", enchanted.bulk === 5 && near(enchanted.successRate, 0.7387 + 0.7 * enchanted.catalyst.bonus, 1e-4) && near(enchanted.outputs.find((o) => o.itemHrid === "/items/coin").count, 12500 * enchanted.successRate), `${enchanted.successRate}`);
}

// Decomposing an enhanced item: the game client's round(2 × (0.5 + 0.1 × 1.05^level) × 2^+level) Enhancing Essence.
{
    check("enhancing essence: none at +0, by item level and +level", decomposeEssence(1, 0) === 0 && decomposeEssence(1, 1) === Math.round(2 * (0.5 + 0.1 * 1.05) * 2) && decomposeEssence(80, 10) === Math.round(2 * (0.5 + 0.1 * Math.pow(1.05, 80)) * 1024), `${decomposeEssence(1, 1)} ${decomposeEssence(80, 10)}`);
    const sword = data.itemDetailMap["/items/cheese_sword"];
    const plusMarket = { "/items/cheese_sword": { 0: { a: 500, b: 400 }, 5: { a: 3000, b: 2000 } }, "/items/enhancing_essence": { 0: { a: 50, b: 40 } } };
    const pm = marketPricer((hrid) => plusMarket[hrid]?.[0] || marketData[hrid]?.[0], data, "bid");
    const levels = (hrid) => (hrid === sword.hrid ? [5, 7] : []);
    const list = alchemyActions(data, pm, levels);
    const plus5 = list.find((a) => a.hrid === alchemyHrid("decompose", sword.hrid, 5));
    check("a decompose row for each +level you have or can buy", plus5 && list.some((a) => a.hrid === "/actions/alchemy/decompose#/items/cheese_sword#+7") && plus5.name === "Decompose Cheese Sword +5" && plus5.outputItems[0].itemHrid === "/items/enhancing_essence", plus5?.name);
    const opts = { plusBuy: (hrid, level) => plusMarket[hrid]?.[level]?.a ?? null, plusHeld: (hrid, level) => (plusMarket[hrid]?.[level]?.b ?? 900) * 0.96 };
    const r5 = evaluateAlchemy(plus5, alchemist, data, pm, [], opts);
    const ess = decomposeEssence(sword.itemLevel, 5);
    const out = r5.outputs.find((o) => o.itemHrid === "/items/enhancing_essence");
    check("+5: bought at its ask, gives the cheese and the Enhancing Essence", r5.valid && r5.inputs[0].price === 3000 && r5.inputs[0].enhancementLevel === 5 && near(out.count, ess * r5.successRate) && r5.outputs.some((o) => o.itemHrid === "/items/cheese") && r5.coinCost === coinCost("decompose", sword), `${r5.inputs[0].price} ${out?.count}`);
    const r7 = evaluateAlchemy(list.find((a) => a.hrid.endsWith("#+7")), alchemist, data, pm, [], opts);
    check("+7 nobody sells: only yours, at what it would sell for", r7.inputs[0].forSale === false && near(r7.inputs[0].price, 900 * 0.96));
    // Enhancing: decomposing the +target instead of selling it, the Alchemy time counted.
    const enhancer = { ...alchemist, levels: { "/skills/enhancing": 30, "/skills/alchemy": 30 }, buffs: {}, drinks: {} };
    const action = enhancingActions(data, pm).find((a) => a.itemHrid === sword.hrid);
    const cheap = () => ({ price: 1, source: "bid", level: 0 });
    const fin = { kind: "decompose", value: 5000, hours: 20 / 3600, xp: 10, entry: r5 };
    const sold = evaluateEnhance(action, enhancer, data, pm, [], { resale: cheap, target: 5 });
    const decomposed = evaluateEnhance(action, enhancer, data, pm, [], { resale: cheap, target: 5, finish: (hrid, t) => (t === 5 ? fin : null) });
    const hoursE = decomposed.attempts / decomposed.actionsPerHour;
    const share = hoursE / (hoursE + fin.hours);
    const expected = share * (decomposed.actionsPerHour * (decomposed.costPerAttempt * 0 + (5000 / decomposed.attempts + decomposed.dropsPerAttempt) - decomposed.costPerAction) - decomposed.teaPerHour);
    check("enhancing: the +target is decomposed when that pays better", decomposed.finish?.value === fin.value && sold.finish === null && decomposed.goldPerDay > sold.goldPerDay && near(decomposed.profitPerHour, expected, 1e-6) && near(decomposed.enhanceShare, share), `${decomposed.profitPerHour} vs ${expected}`);
    check("…the gold and XP per hour of both skills", near(decomposed.xpPerHour, share * decomposed.actionsPerHour * decomposed.xpPerAction) && decomposed.outputs[0].sell.source === "decompose" && decomposed.sold.price === 1);
    const worse = evaluateEnhance(action, enhancer, data, pm, [], { resale: () => ({ price: 1e6, source: "bid", level: 0 }), target: 5, finish: () => fin });
    check("…and sold when selling pays better", worse.finish === null);
    // When decomposing the item as it is (+0) already gives more than it costs, the item counts at that.
    const atZero = { ...fin, value: 2000 };
    const floored = evaluateEnhance(action, enhancer, data, pm, [], { resale: cheap, target: 5, finish: (hrid, t) => (t === 0 ? atZero : t === 5 ? fin : null) });
    const item = floored.inputs.find((i) => i.upgrade);
    check("…the item counting at least at what decomposing it at +0 gives", floored.finish?.itemFloor === 2000 && item.price === Math.max(floored.base.price, 2000) && floored.goldPerDay < decomposed.goldPerDay, `${item.price} ${floored.base.price}`);
    // Through the ranking: a finisher with the character's Alchemy (decompose the +target, item free).
    const real = decomposeAction(sword, 5);
    check("decompose row of any +level", real.enhancementLevel === 5 && real.hrid.endsWith("#+5"));
}

// Chains: Pearl → … → Sunstone, which transmutes into Star Fragments. Every item sells at 6× its shop price
// (coinifying gives 5×, so it doesn't pay), Star Fragments at a fortune, Moonstone above what transmuting makes.
{
    const chainPrices = {};
    for (const it of Object.values(data.itemDetailMap)) chainPrices[it.hrid] = { a: 6 * (it.sellPrice || 1), b: 6 * (it.sellPrice || 1) };
    chainPrices["/items/star_fragment"] = { a: 60000, b: 60000 };
    chainPrices["/items/moonstone"] = { a: 5e6, b: 5e6 };
    const cm = marketPricer((hrid) => chainPrices[hrid], data, "bid");
    const pro = { levels: { "/skills/alchemy": 90 }, buffs: { [ALCHEMY]: [] }, drinks: {}, slots: { [ALCHEMY]: 1 }, concentration: 1 };
    const pearl = evaluateAlchemy(alchemyActions(data, cm).find((a) => a.hrid === "/actions/alchemy/transmute#/items/pearl"), pro, data, cm, []);
    const chain = alchemyChain(pearl, pro, data, cm);
    const sun = chain?.alchemyChain.further.find((f) => f.itemHrid === "/items/sunstone");
    check("chain: Sunstone is transmuted further (its Star Fragments are worth more than it sells for)", chain && sun?.kind === "transmute" && chain.profitPerHour > pearl.profitPerHour, JSON.stringify(chain?.alchemyChain.further.map((f) => f.name)));
    check("chain: the hours of every step count – fewer own actions an hour", chain && chain.actionsPerHour < pearl.actionsPerHour && near(chain.alchemyChain.share, chain.actionsPerHour / pearl.actionsPerHour) && chain.single === pearl);
    const own = 1 / pearl.actionsPerHour;
    const furtherHours = chain.alchemyChain.further.reduce((sum, f) => sum + f.hours, 0);
    check("chain: its hours are the row's plus every further action's", near(1 / chain.actionsPerHour, own + furtherHours, 1e-9), `${1 / chain.actionsPerHour} vs ${own + furtherHours}`);
    // By hand: gold an hour = (each output at what the chain makes of it − the row's cost) over the chain's hours, less the teas.
    const made = chain.outputs.reduce((sum, o) => sum + o.count * (o.chainValue ?? o.price), 0);
    check("chain: gold an hour over the whole chain", near(chain.profitPerHour, (made - chain.costPerAction) * chain.actionsPerHour - pearl.teaPerHour, 1e-6 * Math.abs(chain.profitPerHour)) && near(chain.revenuePerAction, made, 1e-6 * made));
    // The further steps' coins and catalysts are the row's inputs (marked further), on top of its own.
    const furtherPaid = chain.alchemyChain.further.reduce((sum, f) => sum + f.extras.reduce((t, x) => t + x.value, 0), 0);
    const marked = chain.inputs.filter((i) => i.further);
    check("chain: the further steps' coins and catalysts are inputs of the row", furtherPaid > 0 && marked.length > 0 && near(chain.costPerAction, pearl.costPerAction + furtherPaid, 1e-6 * chain.costPerAction) && near(chain.alchemyChain.furtherPaid, furtherPaid, 1e-6 * furtherPaid) && chain.inputs[0].itemHrid === pearl.inputs[0].itemHrid && pearl.inputs.every((i) => !i.further), JSON.stringify(marked.map((i) => [i.itemHrid, i.count, i.further])));
    // Catalysts a unit uses down the chain: the row's own item at least its own action's, every catalyst-using step's item some.
    const per = chain.alchemyChain.catalystsPerUnit;
    const ownCat = pearl.inputs.find((i) => i.catalyst);
    const ownUse = ownCat ? per[pearl.action.itemHrid]?.[ownCat.itemHrid] || 0 : 0;
    check("chain: catalysts a unit of each item uses to the end of the chain", (!ownCat || ownUse >= ownCat.count / pearl.inputs[0].count - 1e-9) && chain.alchemyChain.further.filter((f) => f.catalyst).every((f) => (per[f.itemHrid]?.[f.catalyst] || 0) > 0), JSON.stringify(per).slice(0, 300));
    // Per action of the row, the units and their catalysts add up to the row's catalyst inputs.
    const catInputs = chain.inputs.filter((i) => i.catalyst).reduce((sum, i) => sum + i.count, 0);
    const ownAll = Object.values(per[pearl.action.itemHrid] || {}).reduce((a, b) => a + b, 0) * pearl.inputs[0].count;
    check("chain: the row's item's catalysts down the chain are the row's catalyst inputs", near(ownAll, catInputs, 1e-6 * Math.max(1, catInputs)), `${ownAll} vs ${catInputs}`);
    check("chain: every further step says what continuing its item costs an XP", chain.alchemyChain.further.every((f) => f.costPerXp === null || Number.isFinite(f.costPerXp)));
    // XP worth coins: the chain may keep steps that lose gold, never fewer XP a day.
    const lev = alchemyChain(pearl, pro, data, cm, new Map(), { xpValue: 1e4 });
    check("chain: with an XP worth a lot, the chain gives at least as many XP a day", lev && lev.xpPerDay >= chain.xpPerDay - 1e-6 && lev.alchemyChain.xpValue === 1e4, lev ? `${lev.xpPerDay} vs ${chain.xpPerDay}; ${lev.alchemyChain.further.map((f) => f.name)}` : "none");
    check("chain: xpValue 0 is the gold chain", JSON.stringify(alchemyChain(pearl, pro, data, cm, new Map(), { xpValue: 0 })?.alchemyChain.further.map((f) => f.name)) === JSON.stringify(chain.alchemyChain.further.map((f) => f.name)));
    const sunOut = chain.outputs.find((o) => o.itemHrid === "/items/sunstone");
    check("chain: a Sunstone counts at what transmuting it makes", sunOut.chainValue > cm.sell("/items/sunstone").price);
    check("chain: Moonstone (sells well) is sold", !chain.alchemyChain.further.some((f) => f.itemHrid === "/items/moonstone") && chain.alchemyChain.sold.some((x) => x.itemHrid === "/items/moonstone"));
    // Star Fragments at their shop-like price: nothing pays more processed further than sold.
    const flat = marketPricer((hrid) => (hrid === "/items/star_fragment" ? { a: 6 * data.itemDetailMap[hrid].sellPrice, b: 6 * data.itemDetailMap[hrid].sellPrice } : chainPrices[hrid]), data, "bid");
    const pearl2 = evaluateAlchemy(alchemyActions(data, flat).find((a) => a.hrid === "/actions/alchemy/transmute#/items/pearl"), pro, data, flat, []);
    const none = alchemyChain(pearl2, pro, data, flat);
    check("chain: none when selling everything pays at least as well", none === null || none.profitPerHour > pearl2.profitPerHour, JSON.stringify(none?.alchemyChain.further.map((f) => f.name)));
}

// ---------- Enhancing ----------
check("wiki: level 10 on an item level 50 with a Cheese Enhancer: 24.24% for +4→+5", near(BASE_RATES[4] * (1 + levelBonus(10, 50) + 0.006), 0.2424));
check("0.05% per level above the item", near(levelBonus(80, 50), 0.015));
// A plain Markov solve: expected attempts from +0 to the target, by value iteration on E[L].
function attemptsBySolve(p, b, target) {
    // E[L] = 1 + p(1-b) E[L+1] + p b E[L+2] + (1-p) E[0]; E[≥target] = 0. Solve E = a + c E[0] backwards.
    const a = Array(target + 2).fill(0);
    const c = Array(target + 2).fill(0);
    for (let L = target - 1; L >= 0; L--) {
        const up1 = L + 1 >= target ? [0, 0] : [a[L + 1], c[L + 1]];
        const up2 = L + 2 >= target ? [0, 0] : [a[L + 2], c[L + 2]];
        a[L] = 1 + p[L] * (1 - b) * up1[0] + p[L] * b * up2[0];
        c[L] = p[L] * (1 - b) * up1[1] + p[L] * b * up2[1] + (1 - p[L]);
    }
    return a[0] / (1 - c[0]);
}
let worst = 0;
for (const [mult, b] of [[1, 0], [1.05, 0.01], [0.7, 0], [1.2, 0.03]]) {
    const p = BASE_RATES.map((r) => Math.min(1, r * mult));
    const { attempts } = enhanceCycles(p, b, p.map(() => 1));
    for (const target of [1, 2, 5, 10, 15]) worst = Math.max(worst, Math.abs(attempts[target] / attemptsBySolve(p, b, target) - 1));
}
// The solve subtracts nearly equal numbers at ~1e10 attempts, so allow rounding.
check("attempts per target match a Markov solve (with and without Blessed Tea)", worst < 1e-6, String(worst));
// Protection: a dense solve of (I − M) E = c, where a failure at +from or above drops one level.
function protectedBySolve(p, b, target, from, cost, start = 0) {
    const n = target;
    const A = Array.from({ length: n }, (_, L) => {
        const row = Array(n + 1).fill(0);
        row[L] += 1;
        if (L + 1 < n) row[L + 1] -= p[L] * (1 - b);
        if (L + 2 < n) row[L + 2] -= p[L] * b;
        row[L >= from ? L - 1 : 0] -= 1 - p[L];
        row[n] = cost(L);
        return row;
    });
    for (let i = 0; i < n; i++) {
        let m = i;
        for (let r = i + 1; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[m][i])) m = r;
        [A[i], A[m]] = [A[m], A[i]];
        for (let r = 0; r < n; r++) {
            if (r === i) continue;
            const f = A[r][i] / A[i][i];
            for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k];
        }
    }
    return A[start][n] / A[start][start];
}
{
    let worstProtected = 0;
    let worstPlain = 0;
    for (const [mult, b] of [[1, 0], [1.05, 0.01], [0.7, 0], [1.2, 0.03]]) {
        const p = BASE_RATES.map((r) => Math.min(1, r * mult));
        const xpAt = p.map((_, L) => 1 + L);
        const plain = enhanceCycles(p, b, xpAt);
        for (const target of [3, 5, 10, 15, 20]) {
            for (const from of [MIN_PROTECT, 5, 8, target - 1].filter((f) => f >= MIN_PROTECT && f < target)) {
                const { attempts, xp, protections: guards } = protectedCycle(p, b, target, from, xpAt);
                const rel = (x, y) => Math.abs(x / y - 1);
                // Past ~1e9 attempts both solves lose digits to rounding; no real plan goes there.
                if (attempts > 1e9) continue;
                worstProtected = Math.max(worstProtected, rel(attempts, protectedBySolve(p, b, target, from, () => 1)), rel(xp, protectedBySolve(p, b, target, from, (L) => xpAt[L])), rel(guards, protectedBySolve(p, b, target, from, (L) => (L >= from ? 1 - p[L] : 0))));
            }
            // Protected from the target on is no protection at all.
            const { attempts, xp } = protectedCycle(p, b, target, target, p.map((x, L) => (x + 0.1 * (1 - x)) * xpAt[L]));
            if (attempts > 1e9) continue;
            worstPlain = Math.max(worstPlain, Math.abs(attempts / plain.attempts[target] - 1), Math.abs(xp / plain.xp[target] - 1));
        }
    }
    check("protection: attempts, XP and protections match a Markov solve", worstProtected < 1e-6, String(worstProtected));
    check("protection from the target on is the same as none", worstPlain < 1e-6, String(worstPlain));
    // By hand, +3 at 50% protected from +2: E2 = 1 + ½E1, E1 = 1 + ½E2 + ½E0, E0 = 1 + ½E1 + ½E0 → E0 = 12;
    // protections G2 = ½ + ½G1, G1 = ½G2 + ½G0, G0 = G1 → 1.
    const p3 = [0.5, 0.5, 0.5];
    const { attempts: a3, protections: g3 } = protectedCycle(p3, 0, 3, 2, [0, 0, 0]);
    check("by hand: +3 at 50% protected from +2 takes 12 attempts and 1 protection", near(a3, 12) && near(g3, 1), `${a3} ${g3}`);
    // From an item already at +start (the one you wear): the same solve, read at that row.
    let worstStart = 0;
    for (const [mult, b] of [[1, 0], [1.05, 0.01], [0.8, 0.02]]) {
        const p = BASE_RATES.map((r) => Math.min(1, r * mult));
        for (const target of [4, 8, 12]) {
            for (const from of [MIN_PROTECT, 5, target].filter((f) => f >= MIN_PROTECT && f <= target)) {
                for (const start of [1, 3, target - 1]) {
                    const r = protectedCycle(p, b, target, from, new Array(target).fill(0), start);
                    worstStart = Math.max(worstStart, Math.abs(r.attempts / protectedBySolve(p, b, target, from, () => 1, start) - 1));
                    if (from < target) worstStart = Math.max(worstStart, Math.abs(r.protections / protectedBySolve(p, b, target, from, (L) => (L >= from ? 1 - p[L] : 0), start) - 1));
                }
            }
        }
    }
    check("protection from +start: attempts and protections match a Markov solve", worstStart < 1e-6, String(worstStart));
    // By hand: +3 at 50% from +2 protected from +2: E2 = 1 + ½E1, E1 = 1 + ½E2 + ½E0, E0 = 12 → E1 = 10, E2 = 6.
    check("by hand: from +2 the same +3 takes 6 attempts", near(protectedCycle(p3, 0, 3, 2, [0, 0, 0], 2).attempts, 6));
}

// Enhancing it yourself (the combat upgrades' +N that nobody sells).
{
    const who = { levels: { "/skills/enhancing": 60 }, buffs: { "/action_types/enhancing": [] }, drinks: {}, slots: { "/action_types/enhancing": 2 }, concentration: 1, equipped: [], houseLevels: {} };
    const hat = "/items/cotton_hat";
    const cost = selfEnhanceCosts(hat, who, data, market, [0, 3]);
    const targets = Array.from({ length: 10 }, (_, i) => cost(0, i + 1));
    check("self-enhance: a cost for every target", targets.every(Boolean));
    check("self-enhance: a higher target costs more", targets.every((c, i) => i === 0 || c.cost > targets[i - 1].cost), targets.map((c) => Math.round(c.cost)).join(" "));
    check("self-enhance: from +3 costs less than from +0", cost(3, 7).cost < cost(0, 7).cost && cost(3, 3) === null);
    const plain = selfEnhanceCosts(hat, { ...who, slots: { "/action_types/enhancing": 0 } }, data, market, [0])(0, 5);
    check("self-enhance: the cheapest teas never cost more than none", targets[4].cost <= plain.cost + 1e-6, `${Math.round(targets[4].cost)} vs ${Math.round(plain.cost)}`);
    const high = cost(0, 10);
    check("self-enhance: a high target uses protection", !!high.protect && high.protections > 0, JSON.stringify(high.protect));
    check("self-enhance: an item without enhancing materials has no cost", selfEnhanceCosts("/items/coin", who, data, market, [0])(0, 1) === null);
}
const p = BASE_RATES;
const one = enhanceCycles(p, 0, p.map((_, L) => 1.4 * (1 + L) * 30));
check("+1 takes 1 / 50% = 2 attempts; XP on a success and a tenth on a failure", near(one.attempts[1], 2) && near(one.xp[1], 2 * (0.5 * 42 + 0.5 * 4.2)), `${one.attempts[1]} ${one.xp[1]}`);
check("+2: 1 / (0.5 × 0.45) runs of 1.5 attempts on average", near(one.attempts[2], (1 + 0.5) / (0.5 * 0.45)));

const enhancer = { ...alchemist, buffs: { "/action_types/enhancing": [] }, levels: { "/skills/enhancing": 30 } };
const gator = enhancingActions(data, market).find((a) => a.itemHrid === "/items/gator_vest");
const resale = (hrid) => ({ price: marketData[hrid][0].b * 0.96, source: "lower", level: 0 });
const g = evaluateEnhance(gator, enhancer, data, market, [], { resale });
check("enhancing speed: 12 s / (1 + 1% per level above the item)", near(g.cycleSeconds, 12 / 1.1), String(g.cycleSeconds));
check("every target is worked out, the best one chosen", g.targets.length === MAX_TARGET && g.targets.every((t) => g.goldPerDay >= t.goldPerDay - 1e-6));
const xpBest = evaluateEnhance(gator, enhancer, data, market, [], { resale, score: (r) => r.xpPerDay });
check("an XP focus aims higher than a gold focus", xpBest.target >= g.target && xpBest.xpPerDay >= g.xpPerDay, `${xpBest.target} vs ${g.target}`);
const owned = evaluateEnhance(gator, enhancer, data, market, [], { resale, owned: () => 1 });
check("an item you have is worth its bid, not the ask", owned.base.owned && near(owned.base.price, marketData["/items/gator_vest"][0].b * 0.96));
const blessed = evaluateEnhance(gator, enhancer, data, market, ["/items/blessed_tea"], { resale, score: (r) => r.xpPerDay });
check("Blessed Tea: fewer attempts to a high target", near(blessed.blessed, 0.01) && blessed.targets[14].attempts < xpBest.targets[14].attempts);
// The tool's success isn't sent by the game: it is read from the gear.
const tooled = evaluateEnhance(gator, { ...enhancer, equipped: [{ itemHrid: "/items/cheese_enhancer", enhancementLevel: 0 }] }, data, market, [], { resale });
check("an Enhancer's success counts when the game doesn't send it", near(tooled.successBonus, 0.006));
const sent = evaluateEnhance(gator, { ...enhancer, equipped: [{ itemHrid: "/items/cheese_enhancer", enhancementLevel: 0 }], sources: { equipmentActionTypeBuffsMap: { "/action_types/enhancing": [{ typeHrid: "/buff_types/enhancing_success", flatBoost: 0.006, ratioBoost: 0 }] } }, buffs: { "/action_types/enhancing": [{ typeHrid: "/buff_types/enhancing_success", flatBoost: 0.006, ratioBoost: 0 }] } }, data, market, [], { resale });
check("…and not twice when it does", near(sent.successBonus, 0.006));

// Protection: the cheapest of a copy, a Mirror or the item's own protection items; picked when it pays.
{
    const vest = data.itemDetailMap["/items/gator_vest"];
    const guard = cheapestProtection(vest, market);
    const options = [vest.hrid, "/items/mirror_of_protection", ...(vest.protectionItemHrids || [])].map((h) => market.buy(h)).filter((x) => x !== null);
    check("the cheapest protection is used", guard && guard.price === Math.min(...options), JSON.stringify(guard));
    // A +level worth twice the one below it.
    const rising = (hrid, level) => ({ price: marketData[hrid][0].b * 0.96 * 2 ** level, source: "bid", level });
    const high = evaluateEnhance(gator, enhancer, data, market, [], { resale: rising, target: 10 });
    const used = high.inputs.find((i) => i.protection);
    check("+10: protected, one protection per failure from +P", high.protect && high.protect.from >= MIN_PROTECT && high.protect.from < 10 && used && near(used.count, high.protect.protections / high.attempts), JSON.stringify(high.protect));
    check("…and fewer attempts than starting over from +0", high.attempts < enhanceCycles(high.rates, high.blessed, high.rates.map(() => 1)).attempts[10]);
    check("the protection is part of the cost per attempt", near(high.costPerAttempt, high.inputs.filter((i) => !i.upgrade).reduce((sum, i) => sum + i.value, 0)));
    check("every target says how it is protected", high.targets.every((t) => t.protect === null || t.protect.from < t.target) && high.targets[0].protect === null);
}

// The game's Enhancing window: Enhancing 8, a Cheese Enhancer, Observatory 1, Cheese Helmet (level 1) to +1.
{
    const helmet = enhancingActions(data, market).find((a) => a.itemHrid === "/items/cheese_helmet");
    const me = {
        levels: { "/skills/enhancing": 8 },
        buffs: { "/action_types/enhancing": [
            { typeHrid: "/buff_types/action_speed", flatBoost: 0.01, ratioBoost: 0 },
            { typeHrid: "/buff_types/wisdom", flatBoost: 0.344, ratioBoost: 0 },
            { typeHrid: "/buff_types/rare_find", flatBoost: 0.037, ratioBoost: 0 },
        ] },
        equipped: [{ itemHrid: "/items/cheese_enhancer", enhancementLevel: 0 }],
        houseLevels: { "/house_rooms/observatory": 1 },
        drinks: {},
        slots: { "/action_types/enhancing": 1 },
        concentration: 1,
    };
    const r = evaluateEnhance(helmet, me, data, market, [], { resale });
    const drop = (hrid) => r.outputs.find((o) => o.itemHrid === hrid)?.count;
    check("game window: 50.5% success for +0→+1", near(r.rates[0], 0.505, 5e-4), String(r.rates[0]));
    check("game window: 11.11 s", near(r.cycleSeconds, 11.11, 5e-3), String(r.cycleSeconds));
    check("game window: 20.7 XP on a success", near(1.4 * 11 * (1 + r.wisdom), 20.7, 0.05));
    check("game window: Enhancing Essence 10.1%", near(drop("/items/enhancing_essence"), 0.101));
    check("game window: Small Artisan's Crate ~0.0872%", near(drop("/items/small_artisans_crate") * 100, 0.0872, 2e-4), String(drop("/items/small_artisans_crate") * 100));
    check("drops come with every attempt", near(r.dropsPerAttempt, r.outputs.slice(1).reduce((sum, o) => sum + o.value, 0)) && r.revenuePerAction > r.outputs[0].value);
}

// The market takes only so many a day: the rest goes for the floor price.
{
    const sellHigh = () => ({ price: 1e6, source: "ask", level: 1, floor: 1000, sold: 2 });
    const r = evaluateEnhance(gator, enhancer, data, market, [], { resale: sellHigh, score: (x) => -x.target });
    const share = 2 / r.salesCap.made;
    check("sales past what the market takes go for the floor", r.target === 1 && r.salesCap?.perDay === 2 && near(r.outputs[0].price, share * 1e6 + (1 - share) * 1000), JSON.stringify(r.salesCap));
    const unknown = evaluateEnhance(gator, enhancer, data, market, [], { resale: () => ({ ...sellHigh(), sold: null }), score: (x) => -x.target });
    check("…and without sales numbers it all goes for the price", unknown.salesCap === null && unknown.outputs[0].price === 1e6);
}
// Coins: the item and the planned hours of materials within the share of your coins.
{
    const r = evaluateEnhance(gator, enhancer, data, market, [], { resale });
    const plan = { ...PLAN_MODES.away, coins: 1e9, inputMarket: () => ({ liquidity: { rating: "stable", known: true } }) };
    const rich = enhanceBudget(r, plan);
    check("plenty of coins: the whole plan", rich.fill === 1 && near(rich.need, r.base.price + rich.perHour * 8));
    const poor = enhanceBudget(r, { ...plan, coins: r.base.price / 0.6 - 1 });
    check("can't afford the item: nothing", poor.fill === 0);
    const some = enhanceBudget(r, { ...plan, coins: (r.base.price + rich.perHour * 2) / 0.6 });
    check("coins for 2 of 8 hours", near(some.fill, 0.25) && near(some.hours, 2));
    const thin = enhanceBudget(r, { ...plan, coins: (r.base.price + rich.perHour * 2) / 0.6, inputMarket: () => ({ liquidity: { rating: "thin", known: true } }) });
    check("a thin market for the item: a smaller share", thin.share === PLAN_MODES.away.coinShare.thin && thin.fill < some.fill);
}

// ---------- The list: time against money ----------
const who = { ...alchemist, levels: { "/skills/alchemy": 28, "/skills/enhancing": 30 }, buffs: {}, drinks: {} };
const list = (skill, goldWeight) => rankSkilling(who, data, market, { skill, goldWeight, teaMode: "best", leveling: { resale } }).available.filter((e) => e.valid);
for (const skill of ["enhancing", "alchemy"]) {
    const money = list(skill, 1);
    const time = list(skill, 0);
    const cheapest = Math.min(...money.map(coinsPerXp));
    const fastest = Math.max(...time.map((e) => e.xpPerDay));
    check(`${skill}: Gold only ranks the cheapest coins per XP first`, near(coinsPerXp(money[0]), cheapest, 1e-6), `${money[0].action.name} ${coinsPerXp(money[0])} vs ${cheapest}`);
    check(`${skill}: XP only ranks the most XP first`, near(time[0].xpPerDay, fastest, 1e-6), `${time[0].action.name}`);
    check(`${skill}: not in All skills`, !rankSkilling(who, data, market, { skill: "all" }).available.some((e) => e.action.type === `/action_types/${skill}`));
}

// ⏱ Paid back with your best skill: ranked by XP over the job's hours and the hours of earning its cost back.
for (const skill of ["enhancing", "alchemy"]) {
    const free = list(skill, 1);
    // A time worth about what the typical job costs a day, so cost and speed both matter.
    const costs = free.map((e) => -e.goldPerDay).filter((c) => c > 0).sort((a, b) => a - b);
    const perDay = costs[Math.floor(costs.length / 2)] || 1e6;
    const rows = rankSkilling(who, data, market, { skill, goldWeight: 1, teaMode: "best", payBack: { perDay }, leveling: { resale } }).available.filter((e) => e.valid);
    const eff = (e) => e.xpPerDay / Math.max(PAYBACK_FLOOR, 1 - e.goldPerDay / perDay);
    const share = (e) => 1 - e.goldPerDay / perDay;
    check(`${skill} ⏱: each row's XP over all its time (none when it out-earns your best job)`, rows.every((e) => e.payBack && near(e.payBack.share, share(e), 1e-9) && (share(e) > PAYBACK_FLOOR ? near(e.payBack.xpPerDay, eff(e), 1e-9 * eff(e) + 1e-9) : e.payBack.xpPerDay === null)));
    const beats = rows.filter((e) => e.payBack.xpPerDay === null).length;
    check(`${skill} ⏱: what out-earns your best job first, then ranked by XP over all the time`, rows.slice(0, beats).every((e) => e.payBack.xpPerDay === null) && rows.slice(beats).every((e, i, a) => i === 0 || a[i - 1].payBack.xpPerDay >= e.payBack.xpPerDay - 1e-6), `${beats} beat it; ` + rows.slice(beats, beats + 5).map((e) => `${e.action.name} ${Math.round(e.payBack.xpPerDay)}`).join(", "));
    // It weighs time and money: never behind the cheapest-per-XP or the fastest row (each a job it could have picked).
    const cheap = free[0];
    const fast = list(skill, 0)[0];
    check(`${skill} ⏱: the top beats both Gold only's and XP only's top over all the time`, eff(rows[0]) >= eff(cheap) - 1e-6 && eff(rows[0]) >= eff(fast) - 1e-6, `${rows[0].action.name} ${eff(rows[0])} vs ${cheap.action.name} ${eff(cheap)} / ${fast.action.name} ${eff(fast)}`);
    // Time worth nothing more (a huge time value): the fastest XP wins; time worth little: the cheapest per XP.
    const rich = rankSkilling(who, data, market, { skill, goldWeight: 1, teaMode: "best", payBack: { perDay: 1e15 }, leveling: { resale } }).available.filter((e) => e.valid);
    check(`${skill} ⏱: with your time worth a fortune, the most XP first`, near(rich[0].xpPerDay, Math.max(...rich.map((e) => e.xpPerDay)), 1e-6 * rich[0].xpPerDay), rich[0].action.name);
    const poor = rankSkilling(who, data, market, { skill, goldWeight: 1, teaMode: "best", payBack: { perDay: 1e-3 }, leveling: { resale } }).available.filter((e) => e.valid && e.goldPerDay < 0);
    check(`${skill} ⏱: with your time worth next to nothing, the cheapest per XP first`, poor.length > 0 && near(coinsPerXp(poor[0]), Math.min(...poor.map(coinsPerXp)), 1e-3 * Math.abs(coinsPerXp(poor[0]))), `${poor[0]?.action.name} ${coinsPerXp(poor[0])} vs ${Math.min(...poor.map(coinsPerXp))}`);
    check(`${skill} ⏱: off without a time value`, list(skill, 1).every((e) => e.payBack === null));
}

// The list with enhanced items: a +level only you have is decomposed no more times than you have it.
{
    const sword = "/items/cheese_sword";
    const plusMarket = { 5: { a: 3000, b: 2000 } };
    const leveling = {
        resale,
        owned: (hrid, level = 0) => (hrid === sword && level === 7 ? 3 : 0),
        plusLevels: (hrid) => (hrid === sword ? [5, 7] : []),
        plusBuy: (hrid, level) => (hrid === sword ? plusMarket[level]?.a ?? null : null),
        plusHeld: (hrid, level) => (hrid === sword ? (plusMarket[level]?.b ?? 900) * 0.96 : 0),
    };
    const plan = { ...PLAN_MODES.away, stock: () => ({ inventory: 0, listed: 0, listings: [] }), book: () => null, coins: 1e9, have: (hrid, level = 0) => leveling.owned(hrid, level), liquidity: () => ({ rating: "stable", known: true }), inputMarket: () => ({ liquidity: { rating: "stable", known: true }, book: null }) };
    const rows = rankSkilling(who, data, market, { skill: "alchemy", plan, leveling }).available;
    const mine = rows.find((e) => e.hrid === "/actions/alchemy/decompose#/items/cheese_sword#+7");
    check("ranking: your own +7 is listed (kept on the shortlist) and capped at the 3 you have", mine && mine.suggestion.count === 3 && mine.suggestion.short === "owned", JSON.stringify(mine?.suggestion && { c: mine.suggestion.count, s: mine.suggestion.short }));
    // A +5 for sale whose order book wasn't seen: one listed is counted, and the row ranks by that one.
    // Always listed, as a job in the game's queue is.
    const fixed = { hrid: "/actions/alchemy/decompose#/items/cheese_sword#+5", target: null };
    const listed = rankSkilling(who, data, market, { skill: "alchemy", plan, leveling: { ...leveling, fixed } }).available.find((e) => e.hrid === fixed.hrid);
    check("ranking: a +level for sale without its order book counts one listed", !!listed && (listed.suggestion.count === 1 && listed.suggestion.short === "onelisted" && listed.suggestion.limitedByListing === sword && listed.fill < 0.01), JSON.stringify(listed?.suggestion && { c: listed.suggestion.count, s: listed.suggestion.short, f: listed.fill }));
    const seen = rankSkilling(who, data, market, { skill: "alchemy", plan: { ...plan, inputMarket: (h, level) => ({ liquidity: { rating: "stable", known: true }, book: level === 5 ? { at: Date.now(), asks: [{ price: 3000, quantity: 4 }], bids: [] } : null }) }, leveling: { ...leveling, fixed } }).available.find((e) => e.hrid === "/actions/alchemy/decompose#/items/cheese_sword#+5");
    check("…with it, what is listed", !!seen && (seen.suggestion.count === 4 && seen.suggestion.short === "book"), JSON.stringify(seen?.suggestion && { c: seen.suggestion.count, s: seen.suggestion.short }));
    // Enhancing in the list decomposes a +target when Alchemy makes more of it (here: Enhancing Essence worth a fortune).
    const rich = marketPricer((hrid) => (hrid === "/items/enhancing_essence" ? { a: 1e5, b: 1e5 } : marketData[hrid]?.[0]), data, "bid");
    const enh = rankSkilling({ ...who, levels: { ...who.levels, "/skills/alchemy": 50 } }, data, rich, { skill: "enhancing", goldWeight: 1, leveling: { resale } }).available.find((e) => e.valid);
    check("ranking: Enhancing decomposes the +target when that pays", enh && enh.finish?.kind === "decompose" && enh.enhanceShare < 1, `${enh?.action.name} +${enh?.target} ${enh?.finish?.kind}`);
}

// ---------- Upgrades that pay back ----------
{
    const buffOf = (hrid, skill, type) => itemSkillBuffs(hrid, 0, skill, data).buffs.find((b) => b.typeHrid === type)?.flatBoost || 0;
    check("an Enhancer's success is a buff for enhancing", near(buffOf("/items/cheese_enhancer", "enhancing", "/buff_types/enhancing_success"), 0.006));
    check("essence find from jewellery", near(buffOf("/items/ring_of_essence_find", "alchemy", "/buff_types/essence_find"), 0.15));
    const listed = (hrid) => (marketData[hrid] ? [{ enhancementLevel: 0, price: marketData[hrid][0].a, bid: marketData[hrid][0].b }] : []);
    const offers = { equipped: {}, owned: {}, listings: listed, houseLevels: {} };
    for (const skill of ["enhancing", "alchemy"]) {
        const top = list(skill, 0.5)[0];
        const xpPrice = Math.max(0, coinsPerXp(top));
        const ups = rankUpgrades(who, data, market, skill, { ...offers, actionHrid: top.hrid, leveling: { resale, xpPrice } });
        check(`${skill}: upgrades measured on the top row`, ups.base?.action.hrid === top.hrid && near(ups.xpPrice, xpPrice), `${ups.base?.action.hrid} vs ${top.hrid}`);
        check(`${skill}: worth = gold + XP at its coins per XP`, ups.upgrades.length > 0 && ups.upgrades.every((u) => near(u.gainPerDay, u.goldPerDay + xpPrice * u.xpPerDay, 1e-6 * Math.abs(u.gainPerDay) + 1e-6)));
        check(`${skill}: ranked by payback`, ups.upgrades.every((u, i, a) => i === 0 || (a[i - 1].paybackDays ?? Infinity) <= (u.paybackDays ?? Infinity)));
        const tool = skill === "enhancing" ? "/items/cheese_enhancer" : "/items/cheese_alembic";
        check(`${skill}: the cheapest tool is an upgrade`, ups.upgrades.some((u) => u.itemHrid === tool));
        const charm = ups.upgrades.find((u) => u.itemHrid === `/items/trainee_${skill}_charm`);
        check(`${skill}: a charm that only adds XP pays back by the coins that XP would cost`, xpPrice === 0 || (charm && charm.xpPerDay > 0 && charm.gainPerDay > charm.goldPerDay), JSON.stringify(charm && { g: charm.gainPerDay, gold: charm.goldPerDay, xp: charm.xpPerDay }));
        const room = skill === "enhancing" ? "Observatory" : "Laboratory";
        check(`${skill}: its house room one level up`, ups.upgrades.some((u) => u.kind === "house" && u.name === room && u.level === 1));
        check(`${skill}: no top row, nothing to measure`, rankUpgrades(who, data, market, skill, { ...offers, actionHrid: null, leveling: { resale } }).base === null);
    }
    // The Observatory's success (a ratio) counts, not only its speed.
    const top = list("enhancing", 0.5)[0];
    const xpPrice = Math.max(0, coinsPerXp(top));
    const worth = (buffs) => {
        const r = evaluateEnhance(top.action, { ...who, buffs: { "/action_types/enhancing": buffs } }, data, market, [], { resale, score: (x) => x.goldPerDay + xpPrice * x.xpPerDay, finish: decomposeFinisher(who, data, market) });
        return r.goldPerDay + xpPrice * r.xpPerDay;
    };
    const speed = { typeHrid: "/buff_types/action_speed", flatBoost: 0.01, ratioBoost: 0 };
    const success = { typeHrid: "/buff_types/enhancing_success", flatBoost: 0, ratioBoost: 0.0005 };
    const observatory = rankUpgrades(who, data, market, "enhancing", { ...offers, actionHrid: top.hrid, leveling: { resale, xpPrice } }).upgrades.find((u) => u.kind === "house");
    // Level 1 also adds the house's wisdom and rare find.
    const house = [{ typeHrid: "/buff_types/wisdom", flatBoost: 0.0005, ratioBoost: 0 }, { typeHrid: "/buff_types/rare_find", flatBoost: 0.002, ratioBoost: 0 }];
    const both = worth([speed, success, ...house]) - worth([]);
    check("Observatory: its success counts too", observatory && near(observatory.gainPerDay, both, 1e-6 * Math.abs(both)) && both > worth([speed, ...house]) - worth([]) + 1e-9, `${observatory?.gainPerDay} vs ${both}`);
}

// The job gear is measured on: not one that is cheap only while the item you hold lasts.
{
    const day = 9e7;
    const jobs = [
        { hrid: "crossbow", valid: true, goldPerDay: -4.6e10, xpPerDay: 1.3e6, fill: 0.2, plannedGoldPerDay: 1e9 }, // one in the bag tops the list
        { hrid: "locked", valid: false, goldPerDay: 1e9, xpPerDay: 9e6, fill: 1 },
        { hrid: "milk", valid: true, goldPerDay: -1e7, xpPerDay: 1.2e6, fill: 1 },
        { hrid: "bark", valid: true, goldPerDay: -1e7, xpPerDay: 0.7e6, fill: 1 },
    ];
    check("gear is measured on a job you can keep at, not on the one costly item you hold", steadyJob(jobs, day)?.hrid === "milk", steadyJob(jobs, day)?.hrid);
    check("a charm your coins carry for a sliver of the day isn't a job to measure on", keepable([{ hrid: "charm", fill: 1e-6 }, { hrid: "cloth", fill: 0.8 }]).map((e) => e.hrid).join() === "cloth" && keepable([{ hrid: "charm", fill: 0.001 }, { hrid: "none", fill: 0 }]).length === 1);
    check("…none when nothing can be done", steadyJob(jobs.slice(1, 2), day) === null);
}

// Catalysts: one per success – enough for 90% of jobs, not the average (which runs short half the time).
{
    // Exact binomial on a small job: 10 at 50% – P(X ≤ 7) = 0.945, P(X ≤ 6) = 0.828.
    check("catalysts: 10 actions at 50% need 7 for 90% of jobs", catalystsFor(10, 0.5) === 7, `${catalystsFor(10, 0.5)}`);
    // The Jade job: 2,265 coinifies at 80.5% – 1,824 on average, ~1,847 for 90%.
    const jade = catalystsFor(2265, 0.805);
    check("catalysts: 2,265 at 80.5% need ~1,847 (the average 1,824 runs short half the time)", jade >= 1845 && jade <= 1849, `${jade}`);
    // The normal approximation agrees with the exact count where both apply.
    let worst = 0;
    for (const n of [50, 200, 400]) for (const p of [0.3, 0.7, 0.9]) {
        const mean = n * p;
        worst = Math.max(worst, Math.abs(catalystsFor(n, p) - Math.ceil(mean + 1.2815515655446004 * Math.sqrt(mean * (1 - p)) - 0.5)));
    }
    check("catalysts: exact and normal agree within one", worst <= 1, `${worst}`);
    check("catalysts: none for no actions, all at 100%, the mean over 1 per action", catalystsFor(0, 0.8) === 0 && catalystsFor(30, 1) === 30 && catalystsFor(10, 1.6) === 16 && catalystsFor(1, 0.95) === 1);
}

console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
