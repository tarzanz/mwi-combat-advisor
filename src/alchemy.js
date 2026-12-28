// Alchemy: coinify, decompose or transmute an item bought on the market. The
// game rules (checked against the game's own Alchemy window):
// - 20 s / (1 + speed); efficiency +1% per level above the item's level, plus buffs;
// - success = base × (1 + catalyst + success buffs + 0.9 / item level × (level − item level) below the item);
//   base 70% coinify, 60% decompose, the item's own rate for transmute;
// - one action takes the item's bulk size (e.g. 10 essences) and gives that many times the outputs;
// - decompose costs 5 × (10 + item level) coins, transmute max(50, sell price / 5), each × bulk;
// - XP (1.0 coinify, 1.4 decompose, 1.6 transmute) × (10 + item level) × (1 + wisdom), a tenth on a failure;
// - every action may drop Alchemy Essence ((100 + item level) / 1800) and an Artisan's Crate;
// - decomposing an enhanced (+N) item also gives round(2 × (0.5 + 0.1 × 1.05^item level) × 2^N)
//   Enhancing Essence (the game client's getAlchemyDecomposeEnhancingEssenceOutput).
// On a failure the item and the coins are lost; a catalyst is used up only on a success.

import { teaBuffs, totals, usedUp, whoFor, xpBonus } from "./skilling.js";

export const ALCHEMY = "alchemy";
const TYPE = "/action_types/alchemy";
const SKILL = "/skills/alchemy";
export const ALCHEMY_FUNCTION = "/action_functions/alchemy";
const BASE_SECONDS = 20;
const MIN_CYCLE_SECONDS = 3;
const FAIL_XP = 0.1;
const COIN = "/items/coin";
const ESSENCE = "/items/alchemy_essence";
export const ENHANCING_ESSENCE = "/items/enhancing_essence";

export const ALCHEMY_KINDS = {
    coinify: { name: "Coinify", hrid: "/actions/alchemy/coinify", rate: 0.7, xp: 1.0, catalyst: "/items/catalyst_of_coinification" },
    decompose: { name: "Decompose", hrid: "/actions/alchemy/decompose", rate: 0.6, xp: 1.4, catalyst: "/items/catalyst_of_decomposition" },
    transmute: { name: "Transmute", hrid: "/actions/alchemy/transmute", rate: null, xp: 1.6, catalyst: "/items/catalyst_of_transmutation" },
};
const PRIME = "/items/prime_catalyst";
const CATALYST_BONUS = { kind: 0.15, prime: 0.25 };

// Catalysts to buy for n actions: one is used up per success, so the count is
// binomial – the expected count runs short in half of all jobs. This many
// suffice in CATALYST_CHANCE of jobs: the binomial quantile, exact for small
// jobs, else the normal approximation (with the continuity correction).
// perAction: the catalyst's use per action (the success rate); a chain's
// summed use over 1 isn't one roll, so it is counted at its mean.
export const CATALYST_CHANCE = 0.9;
const CATALYST_Z = 1.2815515655446004; // the standard normal's 90% quantile
export function catalystsFor(n, perAction) {
    const actions = Math.max(0, Math.ceil(n - 1e-9));
    const p = Number(perAction) || 0;
    if (!actions || p <= 0) return 0;
    if (p >= 1) return Math.ceil(actions * p - 1e-9);
    const logFail = Math.log1p(-p);
    if (actions * logFail > -700) {
        let pmf = Math.exp(actions * logFail);
        let cdf = pmf;
        let k = 0;
        while (cdf < CATALYST_CHANCE - 1e-12 && k < actions) {
            pmf *= ((actions - k) / (k + 1)) * (p / (1 - p));
            k++;
            cdf += pmf;
        }
        return k;
    }
    const mean = actions * p;
    return Math.min(actions, Math.ceil(mean + CATALYST_Z * Math.sqrt(mean * (1 - p)) - 0.5 - 1e-9));
}

// The success bonus (negative) for an item above your level.
export function levelPenalty(level, itemLevel) {
    return level < itemLevel && itemLevel > 0 ? (0.9 / itemLevel) * (level - itemLevel) : 0;
}

export function coinCost(kind, detail) {
    const bulk = bulkOf(detail);
    if (kind === "decompose") return 5 * (10 + (detail.itemLevel || 0)) * bulk;
    if (kind === "transmute") return Math.max(50, Math.floor((detail.sellPrice || 0) / 5)) * bulk;
    return 0;
}

export const bulkOf = (detail) => Math.max(1, Math.floor(detail.alchemyDetail?.bulkMultiplier || 1));
const meanCount = (drop) => (Number(drop.dropRate ?? 1) || 0) * ((Number(drop.minCount ?? 1) + Number(drop.maxCount ?? 1)) / 2);

// The Enhancing Essence decomposing an item at +level gives (none at +0).
export function decomposeEssence(itemLevel, level) {
    return level > 0 ? Math.round(2 * (0.5 + 0.1 * Math.pow(1.05, itemLevel || 0)) * Math.pow(2, level)) : 0;
}

// Equipment that can be enhanced and decomposed: worth decomposing at +N too.
export const decomposesEnhanced = (detail) => !!(detail?.equipmentDetail && detail.enhancementCosts?.length && detail.alchemyDetail?.decomposeItems?.length);

// What one successful action gives, before the bulk size; level: the item's +level.
export function successOutputs(kind, detail, level = 0) {
    const a = detail.alchemyDetail;
    if (kind === "coinify") return [{ itemHrid: COIN, count: 5 * (detail.sellPrice || 0) }];
    if (kind === "decompose") {
        const out = (a.decomposeItems || []).map((d) => ({ itemHrid: d.itemHrid, count: d.count }));
        const essence = decomposeEssence(detail.itemLevel, level);
        if (essence >= 1) out.push({ itemHrid: ENHANCING_ESSENCE, count: essence });
        return out;
    }
    return (a.transmuteDropTable || []).map((d) => ({ itemHrid: d.itemHrid, count: meanCount(d) }));
}

// The Artisan's Crate an action may drop, by the item's level.
export function crateDrop(itemLevel) {
    if (itemLevel < 35) return { itemHrid: "/items/small_artisans_crate", rate: (100 + itemLevel) / 144000 };
    if (itemLevel < 70) return { itemHrid: "/items/medium_artisans_crate", rate: (65 + itemLevel) / 216000 };
    return { itemHrid: "/items/large_artisans_crate", rate: (30 + itemLevel) / 288000 };
}

// The row of one item × action; level: the item's +level (decompose only).
function alchemyAction(kind, detail, level = 0) {
    const k = ALCHEMY_KINDS[kind];
    const outputs = successOutputs(kind, detail, level).filter((o) => o.itemHrid !== detail.hrid);
    // An enhanced item is decomposed for its Enhancing Essence.
    const main = kind === "coinify" ? COIN : level > 0 ? ENHANCING_ESSENCE : outputs.sort((x, y) => y.count - x.count)[0]?.itemHrid;
    return {
        hrid: alchemyHrid(kind, detail.hrid, level),
        name: `${k.name} ${detail.name}${level > 0 ? ` +${level}` : ""}`,
        kind,
        itemHrid: detail.hrid,
        enhancementLevel: level,
        type: TYPE,
        function: ALCHEMY_FUNCTION,
        levelRequirement: { skillHrid: SKILL, level: detail.itemLevel || 1 },
        baseTimeCost: BASE_SECONDS * 1e9,
        outputItems: main ? [{ itemHrid: main, count: 1 }] : [],
        sortIndex: detail.sortIndex || 0,
    };
}

// Items that transmute alike – the same level, odds, bulk, coins and drop
// table (the ten level-20 ability books, say): any of them is as good to put
// in, so a job buys whichever is cheapest. itemHrid -> { key, members } for
// groups of two and more; cached per game data.
const POOLS = new WeakMap();
export function transmutePools(data) {
    if (POOLS.has(data)) return POOLS.get(data);
    const groups = new Map();
    for (const detail of Object.values(data.itemDetailMap || {})) {
        const a = detail.alchemyDetail;
        if (!a || !detail.isTradable || !a.transmuteDropTable?.length || !(a.transmuteSuccessRate > 0)) continue;
        const drops = a.transmuteDropTable.map((d) => [d.itemHrid, d.dropRate, d.minCount, d.maxCount].join(",")).sort().join(";");
        const sig = [detail.itemLevel || 0, a.transmuteSuccessRate, bulkOf(detail), coinCost("transmute", detail), drops].join("|");
        if (!groups.has(sig)) groups.set(sig, []);
        groups.get(sig).push(detail.hrid);
    }
    const pools = new Map();
    for (const members of groups.values()) {
        if (members.length < 2) continue;
        members.sort();
        const pool = { key: members[0], members };
        for (const hrid of members) pools.set(hrid, pool);
    }
    POOLS.set(data, pools);
    return pools;
}

// The row of a group: the transmute of its cheapest member (by the lowest ask),
// any member put in. pool: the members someone sells, cheapest first.
function poolAction(data, market, pool) {
    const forSale = pool.members.filter((h) => market.buy(h) !== null).sort((x, y) => market.buy(x) - market.buy(y));
    if (!forSale.length) return null;
    const cheapest = data.itemDetailMap[forSale[0]];
    const action = alchemyAction("transmute", cheapest);
    return { ...action, hrid: `${ALCHEMY_KINDS.transmute.hrid}#pool:${pool.key}`, name: `Transmute ${cheapest.name} & ${pool.members.length - 1} alike`, pool: forSale, poolSize: pool.members.length };
}
export const isPoolHrid = (hrid) => String(hrid).includes("#pool:");

// A row's id: "/actions/alchemy/decompose#/items/x", with "#+N" for an enhanced item.
export const alchemyHrid = (kind, itemHrid, level = 0) => `${ALCHEMY_KINDS[kind].hrid}#${itemHrid}${level > 0 ? `#+${level}` : ""}`;

// Every item × alchemy action the market lets you do: the item for sale, and
// for decompose and transmute something to get out of it. plusLevels(hrid):
// the +levels (1 and up) of an item you have or can buy – each is decomposed
// for its Enhancing Essence as a row of its own.
// Items that transmute alike are one row (poolAction).
export function alchemyActions(data, market, plusLevels = () => []) {
    const list = [];
    const pools = transmutePools(data);
    const pooled = new Set();
    for (const detail of Object.values(data.itemDetailMap)) {
        const a = detail.alchemyDetail;
        if (a && detail.isTradable && decomposesEnhanced(detail)) {
            for (const level of plusLevels(detail.hrid)) if (level > 0) list.push(alchemyAction("decompose", detail, level));
        }
        if (!a || !detail.isTradable || market.buy(detail.hrid) === null) continue;
        const kinds = [];
        if (a.isCoinifiable && detail.sellPrice > 0) kinds.push("coinify");
        if (a.decomposeItems?.length) kinds.push("decompose");
        if (a.transmuteDropTable?.length && a.transmuteSuccessRate > 0) kinds.push("transmute");
        for (const kind of kinds) {
            const pool = kind === "transmute" ? pools.get(detail.hrid) : null;
            if (!pool) list.push(alchemyAction(kind, detail));
            else if (!pooled.has(pool.key)) {
                pooled.add(pool.key);
                const row = poolAction(data, market, pool);
                if (row) list.push(row);
            }
        }
    }
    return list.sort((a, b) => a.levelRequirement.level - b.levelRequirement.level || a.sortIndex - b.sortIndex || (a.enhancementLevel || 0) - (b.enhancementLevel || 0));
}

// The decompose row of an item at +level, whether or not you have one or it is for sale.
export const decomposeAction = (detail, level) => alchemyAction("decompose", detail, level);

// One item × action with one tea setup; the catalyst (none, the action's own,
// or Prime) that scores best is picked (gold a day by default).
// plusBuy(hrid, level): the ask of an item at +level (null when nobody sells
// one); plusHeld(hrid, level): what one you have at +level sells for (the bid
// after tax). An enhanced item for sale is bought at its ask (the batch counts
// what you have at plusHeld); one only you have costs what it would sell for.
// itemPrice: the item's worth instead (0: your own, e.g. from Enhancing).
export function evaluateAlchemy(action, who, data, market, teas, { score = (r) => r.goldPerDay, plusBuy = () => null, plusHeld = () => 0, itemPrice = null } = {}) {
    who = whoFor(who, TYPE);
    const detail = data.itemDetailMap[action.itemHrid];
    const kind = action.kind;
    const k = ALCHEMY_KINDS[kind];
    const buff = totals([...(who.buffs?.[TYPE] || []), ...teaBuffs(teas, who.concentration, data)]);
    const fraction = (type) => buff(type).flat + buff(type).ratio;
    const level = who.levels[SKILL] ?? 1;
    const levelBuff = buff("/buff_types/alchemy_level");
    const effectiveLevel = (1 + levelBuff.ratio) * level + levelBuff.flat;
    const itemLevel = detail.itemLevel || 1;
    const bulk = bulkOf(detail);

    const levelEfficiency = Math.max(0, effectiveLevel - itemLevel) / 100;
    const efficiency = fraction("/buff_types/efficiency") + levelEfficiency;
    const speed = fraction("/buff_types/action_speed");
    const cycleSeconds = Math.max(MIN_CYCLE_SECONDS, BASE_SECONDS / (1 + speed));
    const actionsPerHour = (3600 / cycleSeconds) * (1 + efficiency);
    const baseRate = kind === "transmute" ? detail.alchemyDetail.transmuteSuccessRate : k.rate;
    const penalty = levelPenalty(effectiveLevel, itemLevel);
    const successBuff = fraction("/buff_types/alchemy_success");
    const wisdom = xpBonus(fraction);
    const xpBase = k.xp * (10 + itemLevel) * (1 + wisdom);

    const plus = action.enhancementLevel || 0;
    // An enhanced item nobody sells: only the ones you have, at what they would sell for.
    const plusAsk = plus > 0 ? plusBuy(action.itemHrid, plus) : null;
    const forSale = plus === 0 || plusAsk !== null;
    const price = itemPrice !== null ? itemPrice : plus > 0 ? plusAsk ?? plusHeld(action.itemHrid, plus) : market.buy(action.itemHrid);
    const coins = coinCost(kind, detail);
    const drinksPerHour = 12 * who.concentration;
    const teaCosts = teas.map((hrid) => {
        const p = market.buy(hrid) ?? market.sell(hrid).bid ?? 0;
        return { itemHrid: hrid, price: p, perHour: p * drinksPerHour };
    });
    const teaPerHour = teaCosts.reduce((sum, t) => sum + t.perHour, 0);
    const essence = { itemHrid: ESSENCE, count: ((100 + itemLevel) / 1800) * (1 + fraction("/buff_types/essence_find")) };
    const crate = crateDrop(itemLevel);
    const rare = { itemHrid: crate.itemHrid, count: crate.rate * (1 + fraction("/buff_types/rare_find")) };

    const catalysts = [{ itemHrid: null, bonus: 0 }];
    for (const [hrid, bonus] of [[k.catalyst, CATALYST_BONUS.kind], [PRIME, CATALYST_BONUS.prime]]) {
        if (market.buy(hrid) !== null) catalysts.push({ itemHrid: hrid, bonus, price: market.buy(hrid) });
    }

    let best = null;
    for (const catalyst of catalysts) {
        const successRate = Math.min(1, Math.max(0, baseRate * (1 + catalyst.bonus + successBuff + penalty)));
        const outputs = [];
        const add = (itemHrid, count, kindOf) => {
            if (count <= 0) return;
            const sell = itemHrid === COIN ? { price: 1, source: "coin" } : market.sell(itemHrid);
            outputs.push({ itemHrid, count, kind: kindOf, price: sell.price, sell, value: count * sell.price });
        };
        // A transmute that gives the item back saves buying one.
        let selfBack = 0;
        for (const o of successOutputs(kind, detail, plus)) {
            if (o.itemHrid === action.itemHrid) selfBack += o.count * bulk * successRate;
            else add(o.itemHrid, o.count * bulk * successRate, "product");
        }
        add(essence.itemHrid, essence.count, "essence");
        add(rare.itemHrid, rare.count, "rare");
        // A group's row: any member goes in – the lowest asks of each, cheapest first.
        const pool = action.pool ? { pool: action.pool, poolAsks: action.pool.map((h) => ({ itemHrid: h, ask: market.buy(h) })).filter((x) => x.ask !== null) } : {};
        const inputs = [{ itemHrid: action.itemHrid, enhancementLevel: plus, count: bulk - selfBack, price, value: (bulk - selfBack) * (price || 0), ...(forSale ? {} : { forSale: false }), ...pool }];
        if (coins) inputs.push({ itemHrid: COIN, count: coins, price: 1, value: coins });
        if (catalyst.itemHrid) inputs.push({ itemHrid: catalyst.itemHrid, count: successRate * usedUp(fraction), price: catalyst.price, value: successRate * usedUp(fraction) * catalyst.price, catalyst: true });

        const revenuePerAction = outputs.reduce((sum, o) => sum + o.value, 0);
        const costPerAction = inputs.reduce((sum, i) => sum + i.value, 0);
        const profitPerHour = actionsPerHour * (revenuePerAction - costPerAction) - teaPerHour;
        const xpPerAction = xpBase * (successRate + FAIL_XP * (1 - successRate));
        const main = (plus > 0 && outputs.find((o) => o.itemHrid === ENHANCING_ESSENCE)) || outputs.filter((o) => o.kind === "product").sort((a, b) => b.value - a.value)[0] || null;
        const warnings = [];
        if (main && main.sell.note) warnings.push({ kind: main.sell.note, itemHrid: main.itemHrid, ask: main.sell.ask, bid: main.sell.bid });
        const r = {
            action,
            hrid: action.hrid,
            skill: SKILL,
            teas,
            level,
            effectiveLevel,
            requiredLevel: itemLevel,
            efficiency,
            levelEfficiency,
            speed,
            baseSeconds: BASE_SECONDS,
            cycleSeconds,
            actionsPerHour,
            quantity: 0,
            artisan: 0,
            processing: 0,
            outputs,
            inputs,
            teaCosts,
            drinksPerHour,
            revenuePerAction,
            costPerAction,
            teaPerHour,
            profitPerHour,
            margin: revenuePerAction > 0 ? profitPerHour / (actionsPerHour * revenuePerAction) : null,
            mainCount: main ? main.count : bulk,
            xpPerAction,
            xpPerHour: actionsPerHour * xpPerAction,
            valid: price !== null && price !== undefined && successRate > 0 && (!!main || kind === "coinify"),
            enhancementLevel: plus,
            warnings,
            buffsKnown: !!who.buffs,
            bulk,
            coinCost: coins,
            baseRate,
            successRate,
            penalty,
            successBuff,
            catalyst,
            wisdom,
            goldPerDay: profitPerHour * 24,
            xpPerDay: actionsPerHour * xpPerAction * 24,
        };
        r.coinsPerXp = r.xpPerHour > 0 ? -r.profitPerHour / r.xpPerHour : null;
        if (!best || score(r) > score(best) + 1e-12) best = r;
    }
    return best;
}
