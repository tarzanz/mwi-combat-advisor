// Levelling Enhancing: enhance an item towards a target +level, again and
// again. A failure (without protection) drops the item back to +0 but keeps
// it, so the item is bought once per success at the target, while every
// attempt costs the item's enhancing materials. With protection from +P a
// failure at +P or above drops one level instead and uses up one protection
// item (a copy of the item, a Mirror of Protection or the item's own
// protection items – the cheapest). Reaching the target, the +N item is sold
// and a new one bought. The game rules are the ones on the wiki and in
// MWITools/Toolasha:
// - success = base rate of the +level × (1 + level bonus + success buffs);
//   level bonus 0.05% per level above the item, −50% × (1 − level / item level) below;
// - 12 s / (1 + speed), speed +1% per level above the item;
// - XP on success 1.4 × (1 + current +level) × (10 + item level) × (1 + wisdom),
//   a tenth of that on a failure;
// - Blessed Tea: a success sometimes adds two levels;
// - every attempt may drop Enhancing Essence ((100 + item level) / 1000) and an
//   Artisan's Crate ((100 + item level) / 120000 for a small one) – checked
//   against the game's Enhancing window (Cheese Helmet: 10.1% and ~0.087%).

import { MARKET_TAX, salesLimited, teaBuffs, teaSetups, totals, usableTeas, usedUp, whoFor, xpBonus } from "./skilling.js";

export const ENHANCING = "enhancing";
const TYPE = "/action_types/enhancing";
const SKILL = "/skills/enhancing";
export const ENHANCE_FUNCTION = "/action_functions/enhancing";
const BASE_SECONDS = 12;
export const MAX_TARGET = 20;
// Success rate of an attempt from +L (index L) to +L+1.
export const BASE_RATES = [0.5, 0.45, 0.45, 0.4, 0.4, 0.4, 0.35, 0.35, 0.35, 0.35, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3];
const FAIL_XP = 0.1;
const OBSERVATORY = "/house_rooms/observatory";
const OBSERVATORY_SUCCESS = 0.0005;
const SUCCESS = "/buff_types/enhancing_success";
const ESSENCE = "/items/enhancing_essence";
const MIRROR = "/items/mirror_of_protection";
// The game protects from +2 at the lowest.
export const MIN_PROTECT = 2;

// The Artisan's Crate an attempt may drop, by the item's level. The small
// crate's rate is the game's; the larger ones are assumed to follow Alchemy's
// pattern (the same ratio between the sizes).
export function enhanceCrate(itemLevel) {
    if (itemLevel < 35) return { itemHrid: "/items/small_artisans_crate", rate: (100 + itemLevel) / 120000 };
    if (itemLevel < 70) return { itemHrid: "/items/medium_artisans_crate", rate: (65 + itemLevel) / 180000 };
    return { itemHrid: "/items/large_artisans_crate", rate: (30 + itemLevel) / 240000 };
}

// The success bonus from levels: a little above the item's level, a lot less below it.
export function levelBonus(level, itemLevel) {
    if (level >= itemLevel) return OBSERVATORY_SUCCESS * (level - itemLevel);
    return -0.5 * (1 - level / itemLevel);
}

// From +0 until the item first reaches the target (one "cycle"), with success
// rates p[L] and a Blessed chance b: a run starts at +0 and ends at a failure
// (back to +0) or the target. reach[L] is the chance that one run gets to +L,
// so a cycle takes 1/reach(T) runs and visits +L reach[L]/reach(T) times.
// For every target at once: { attempts[T], xp[T] } per cycle (xp from xpAt[L]).
export function enhanceCycles(p, blessed, xpAt) {
    const reach = [1];
    for (let L = 1; L <= MAX_TARGET; L++) reach[L] = reach[L - 1] * p[L - 1] * (1 - blessed) + (L >= 2 ? reach[L - 2] * p[L - 2] * blessed : 0);
    const attempts = [0];
    const xp = [0];
    let visits = 0;
    let gained = 0;
    for (let T = 1; T <= MAX_TARGET; T++) {
        const L = T - 1;
        visits += reach[L];
        gained += reach[L] * (p[L] + FAIL_XP * (1 - p[L])) * xpAt[L];
        // Reaching T or jumping past it (a blessed success from T−1) ends the cycle.
        const done = reach[L] * p[L] + (L >= 1 ? reach[L - 1] * p[L - 1] * blessed : 0);
        attempts[T] = done > 0 ? visits / done : Infinity;
        xp[T] = done > 0 ? gained / done : Infinity;
    }
    return { attempts, xp, reach };
}

// With protection from +from: a failure at +from or above drops one level
// (using up one protection), below it back to +0. Expected attempts, XP (xpPer[L]
// on average per attempt at +L) and protections from +start (+0 by default) until
// the item first reaches the target (or a blessed success jumps past it). Solved
// backwards: each E[L] is written as a + b·E[L−1] + d·E[0], then E[0] follows from
// the +0 row and E[1], E[2] … from it. from ≥ target means no protection.
const SOLVE = { a: new Float64Array(3 * (MAX_TARGET + 2)), b: new Float64Array(MAX_TARGET + 2), d: new Float64Array(MAX_TARGET + 2) };
export function protectedCycle(p, blessed, target, from, xpPer, start = 0) {
    const { a, b, d } = SOLVE;
    a.fill(0, 3 * target, 3 * (target + 2));
    b[target] = b[target + 1] = d[target] = d[target + 1] = 0;
    for (let L = target - 1; L >= 0; L--) {
        const up1 = p[L] * (1 - blessed);
        const up2 = p[L] * blessed;
        const fail = 1 - p[L];
        const guarded = L >= from;
        const b1 = b[L + 1];
        const b2 = b[L + 2];
        const keep = 1 - up1 * b1 - up2 * b2 * b1;
        if (keep <= 1e-15) return null;
        const cost = [1, xpPer[L], guarded ? fail : 0];
        for (let i = 0; i < 3; i++) {
            const a1 = a[3 * (L + 1) + i];
            a[3 * L + i] = (cost[i] + up1 * a1 + up2 * (a[3 * (L + 2) + i] + b2 * a1)) / keep;
        }
        b[L] = guarded ? fail / keep : 0;
        d[L] = (up1 * d[L + 1] + up2 * (b2 * d[L + 1] + d[L + 2]) + (guarded ? 0 : fail)) / keep;
    }
    const rest = 1 - d[0];
    if (rest <= 1e-15) return null;
    const e0 = [a[0] / rest, a[1] / rest, a[2] / rest];
    let e = e0;
    for (let L = 1; L <= start && L < target; L++) e = e.map((prev, i) => a[3 * L + i] + b[L] * prev + d[L] * e0[i]);
    return { attempts: e[0], xp: e[1], protections: e[2] };
}

// protectedCycle from every start +0 … +target−1 at once (no XP): { attempts[], protections[] } or null.
function protectedCycles(p, blessed, target, from) {
    if (!protectedCycle(p, blessed, target, from, NO_XP)) return null;
    const { a, b, d } = SOLVE;
    const rest = 1 - d[0];
    const attempts = [a[0] / rest];
    const protections = [a[2] / rest];
    for (let L = 1; L < target; L++) {
        attempts[L] = a[3 * L] + b[L] * attempts[L - 1] + d[L] * attempts[0];
        protections[L] = a[3 * L + 2] + b[L] * protections[L - 1] + d[L] * protections[0];
    }
    return { attempts, protections };
}
const NO_XP = new Array(MAX_TARGET + 2).fill(0);

// The cheapest protection for an item: a copy of it, a Mirror of Protection or
// one of its own protection items, at the ask; null when none is for sale.
export function cheapestProtection(detail, market) {
    let best = null;
    for (const itemHrid of new Set([detail.hrid, MIRROR, ...(detail.protectionItemHrids || [])])) {
        const price = market.buy(itemHrid);
        if (price !== null && (!best || price < best.price)) best = { itemHrid, price };
    }
    return best;
}

// The item's enhancing materials per attempt; null when one of them isn't for sale.
export function materials(detail, market) {
    const inputs = [];
    for (const cost of detail.enhancementCosts || []) {
        const price = market.buy(cost.itemHrid);
        if (price === null) return null;
        inputs.push({ itemHrid: cost.itemHrid, count: cost.count, price, value: cost.count * price });
    }
    return inputs.length ? inputs : null;
}

// Every item you could level Enhancing on: equipment with enhancing materials
// that are all for sale, and the item either for sale or in your inventory.
// owned(hrid): how many +0 copies are in the inventory.
export function enhancingActions(data, market, owned = () => 0) {
    const list = [];
    for (const detail of Object.values(data.itemDetailMap)) {
        if (!detail.equipmentDetail || !detail.enhancementCosts?.length || !detail.isTradable) continue;
        if (market.buy(detail.hrid) === null && !(owned(detail.hrid) > 0)) continue;
        if (!materials(detail, market)) continue;
        list.push({
            hrid: `/actions/enhancing/enhance#${detail.hrid}`,
            name: detail.name,
            itemHrid: detail.hrid,
            type: TYPE,
            function: ENHANCE_FUNCTION,
            levelRequirement: { skillHrid: SKILL, level: detail.itemLevel || 1 },
            baseTimeCost: BASE_SECONDS * 1e9,
            sortIndex: detail.sortIndex || 0,
        });
    }
    return list.sort((a, b) => a.levelRequirement.level - b.levelRequirement.level || a.sortIndex - b.sortIndex);
}

// Success buffs the game doesn't send for enhancing: the tool's (and other
// gear's) Enhancing Success and the Observatory, unless the game's buff lists
// already hold them.
function missingSuccess(who, data) {
    const sent = (key) => (who.sources?.[key]?.[TYPE] || []).some((b) => b.typeHrid === SUCCESS);
    let bonus = 0;
    if (!sent("equipmentActionTypeBuffsMap")) {
        const multipliers = data.enhancementLevelTotalBonusMultiplierTable || [];
        for (const item of who.equipped || []) {
            const detail = data.itemDetailMap[item.itemHrid]?.equipmentDetail;
            const base = detail?.noncombatStats?.enhancingSuccess || 0;
            const extra = detail?.noncombatEnhancementBonuses?.enhancingSuccess || 0;
            bonus += base + extra * (multipliers[item.enhancementLevel || 0] || 0);
        }
    }
    if (!sent("houseActionTypeBuffsMap")) bonus += OBSERVATORY_SUCCESS * (who.houseLevels?.[OBSERVATORY] || 0);
    return bonus;
}

// What the item is worth to you before enhancing: bought at the ask, or – one
// you already have – what it would sell for at the bid.
function baseItem(action, market, owned) {
    const have = owned(action.itemHrid) > 0;
    if (have) {
        const bid = market.sell(action.itemHrid).bid;
        return { price: bid ? bid * (1 - MARKET_TAX) : 0, owned: true };
    }
    const price = market.buy(action.itemHrid);
    return price === null ? null : { price, owned: false };
}

// Success rates and speed for an item of this level with your level, gear,
// house and these teas.
export function enhanceRates(who, data, teas, itemLevel) {
    who = whoFor(who, TYPE);
    const buff = totals([...(who.buffs?.[TYPE] || []), ...teaBuffs(teas, who.concentration, data)]);
    const fraction = (type) => buff(type).flat + buff(type).ratio;
    const level = who.levels[SKILL] ?? 1;
    const levelBuff = buff("/buff_types/enhancing_level");
    const effectiveLevel = (1 + levelBuff.ratio) * level + levelBuff.flat;
    const success = fraction(SUCCESS) + missingSuccess(who, data);
    const bonus = levelBonus(effectiveLevel, itemLevel);
    const multiplier = Math.max(0, 1 + bonus + success);
    const rates = BASE_RATES.map((r) => Math.min(1, r * multiplier));
    const blessed = Math.max(0, fraction("/buff_types/blessed"));
    const levelSpeed = Math.max(0, effectiveLevel - itemLevel) / 100;
    const speed = fraction("/buff_types/action_speed") + levelSpeed;
    return { fraction, level, effectiveLevel, success, bonus, multiplier, rates, blessed, levelSpeed, speed, cycleSeconds: BASE_SECONDS / (1 + speed) };
}

// Enhancing one item with one tea setup, for every target +1…+20; the target
// that scores best is returned (gold a day by default), with the others in
// `targets` for the detail. resale(hrid, level): { price (after tax), source,
// level, floor, sold (a day, or null) }. The market takes only sold a day; the
// rest goes for the floor price.
// target: a fixed target (the one set in the game) instead of the best one.
// finish(hrid, target): decomposing the +target instead of selling it, or null
// – { value (gold one decompose gives, its coins, catalyst and Alchemy teas
// paid), hours (Alchemy time per item), … }. When it scores better the +target
// is decomposed, and the gold and XP are per hour of both skills.
export function evaluateEnhance(action, who, data, market, teas, { resale, owned = () => 0, score = (r) => r.goldPerDay, target: fixedTarget = null, finish = () => null } = {}) {
    who = whoFor(who, TYPE);
    const itemLevel = action.levelRequirement.level;
    const detail = data.itemDetailMap[action.itemHrid];
    const { fraction, level, effectiveLevel, success, bonus, multiplier, rates, blessed, levelSpeed, speed, cycleSeconds } = enhanceRates(who, data, teas, itemLevel);
    const actionsPerHour = 3600 / cycleSeconds;
    const wisdom = xpBonus(fraction);
    const xpAt = rates.map((_, L) => 1.4 * (1 + L) * (10 + itemLevel) * (1 + wisdom));
    const cycles = enhanceCycles(rates, blessed, xpAt);

    const inputs = materials(detail, market) || [];
    const costPerAttempt = inputs.reduce((sum, i) => sum + i.value, 0);
    // Drops on every attempt, success or not.
    const drops = [];
    const crate = enhanceCrate(itemLevel);
    for (const [itemHrid, count, kind] of [[ESSENCE, ((100 + itemLevel) / 1000) * (1 + fraction("/buff_types/essence_find")), "essence"], [crate.itemHrid, crate.rate * (1 + fraction("/buff_types/rare_find")), "rare"]]) {
        const sell = market.sell(itemHrid);
        drops.push({ itemHrid, count, kind, price: sell.price, sell, value: count * sell.price });
    }
    const dropsPerAttempt = drops.reduce((sum, d) => sum + d.value, 0);
    const base = baseItem(action, market, owned);
    const drinksPerHour = 12 * who.concentration;
    const teaCosts = teas.map((hrid) => {
        const price = market.buy(hrid) ?? market.sell(hrid).bid ?? 0;
        return { itemHrid: hrid, price, perHour: price * drinksPerHour };
    });
    const teaPerHour = teaCosts.reduce((sum, t) => sum + t.perHour, 0);

    const common = {
        action,
        hrid: action.hrid,
        skill: SKILL,
        teas,
        level,
        effectiveLevel,
        requiredLevel: itemLevel,
        efficiency: 0,
        levelEfficiency: 0,
        speed,
        levelSpeed,
        baseSeconds: BASE_SECONDS,
        cycleSeconds,
        actionsPerHour,
        quantity: 0,
        artisan: 0,
        processing: 0,
        teaCosts,
        drinksPerHour,
        teaPerHour,
        rates,
        multiplier,
        levelBonus: bonus,
        successBonus: success,
        blessed,
        wisdom,
        base,
        warnings: [],
        buffsKnown: !!who.buffs,
    };

    // One target with a cycle { attempts, xp, protections } and the protection used (or null):
    // the numbers a score needs, and the whole result (full) for the one picked.
    const guard = cheapestProtection(detail, market);
    const valid = !!base && inputs.length > 0;
    // fin: the +target decomposed (Alchemy) instead of sold; the hours then
    // split between enhancing (share) and decomposing.
    const build = (target, sold, cycle, protect, full = false, fin = null) => {
        const { attempts } = cycle;
        // Per attempt: the materials, and 1/attempts of an item bought and of one sold at +target.
        const perCycle = 1 / attempts;
        const share = fin ? attempts / actionsPerHour / (attempts / actionsPerHour + fin.hours) : 1;
        const madePerDay = (actionsPerHour / attempts) * 24 * share;
        const { price, salesCap } = fin ? { price: fin.value, salesCap: null } : salesLimited({ ...sold, floor: sold.floor === undefined ? undefined : Math.min(sold.floor, sold.price) }, madePerDay);
        const guards = protect ? (cycle.protections / attempts) * usedUp(fraction) : 0; // per attempt
        const guardValue = protect ? guards * protect.price : 0;
        const attemptCost = costPerAttempt + guardValue;
        const revenuePerAction = perCycle * price + dropsPerAttempt;
        // Decomposing: the item counts at least at what decomposing it as it is (+0)
        // gives – that gain is the Alchemy list's, not this row's.
        const itemCost = base ? (fin ? Math.max(base.price, fin.itemFloor || 0) : base.price) : 0;
        const costPerAction = attemptCost + perCycle * itemCost;
        const profitPerHour = share * (actionsPerHour * (revenuePerAction - costPerAction) - teaPerHour);
        const xpPerAction = cycle.xp / attempts;
        const xpPerHour = share * actionsPerHour * xpPerAction;
        const numbers = { skill: SKILL, target, valid, goldPerDay: profitPerHour * 24, xpPerDay: xpPerHour * 24, coinsPerXp: xpPerHour > 0 ? -profitPerHour / xpPerHour : null, attempts, protect, cycle, fin };
        if (!full) return numbers;
        const itemIn = base ? { itemHrid: action.itemHrid, count: perCycle, price: itemCost, value: perCycle * itemCost, upgrade: true, owned: base.owned } : null;
        const guardIn = protect ? { itemHrid: protect.itemHrid, count: guards, price: protect.price, value: guardValue, protection: true } : null;
        const perAttempt = guardIn ? [...inputs, guardIn] : inputs;
        const sell = fin ? { price: fin.value, source: "decompose", history: true, level: target } : sold;
        const outputs = [{ itemHrid: action.itemHrid, enhancementLevel: target, count: perCycle, kind: "product", price, sell, value: perCycle * price }, ...drops];
        return {
            ...common,
            ...numbers,
            attempts,
            protect: protect ? { ...protect, protections: cycle.protections } : null,
            itemsPerHour: (actionsPerHour / attempts) * share,
            // The share of the hours spent enhancing; the rest decomposes the +target (finish).
            enhanceShare: share,
            finish: fin,
            sold,
            salesCap,
            outputs,
            inputs: itemIn ? [...perAttempt, itemIn] : perAttempt,
            costPerAttempt: attemptCost,
            dropsPerAttempt,
            revenuePerAction,
            costPerAction,
            profitPerHour,
            margin: revenuePerAction > 0 ? profitPerHour / (actionsPerHour * revenuePerAction) : null,
            mainCount: perCycle,
            xpPerAction,
            xpPerHour,
        };
    };

    const results = [];
    const xpPer = rates.map((r, L) => (r + FAIL_XP * (1 - r)) * xpAt[L]);
    // What decomposing the item as it is (+0) gives, for the decompose finish.
    const atZero = finish(action.itemHrid, 0);
    for (let target = 1; target <= MAX_TARGET; target++) {
        const attempts = cycles.attempts[target];
        if (!Number.isFinite(attempts) || attempts <= 0) break;
        const sold = resale ? resale(action.itemHrid, target) : { price: 0, source: "none", level: null };
        // Sold, or decomposed when that suits better; without protection, then
        // protected from each +level that can fail into another; the one that scores best.
        // Only when it gives more for the item than selling it: spending hours on
        // Alchemy just to lose less gold an hour isn't a better job.
        const decomposed = finish(action.itemHrid, target);
        const fin = decomposed && decomposed.value > sold.price ? { ...decomposed, itemFloor: Math.max(0, atZero?.value || 0) } : null;
        const ways = [{ cycle: { attempts, xp: cycles.xp[target], protections: 0 }, protect: null }];
        for (let from = MIN_PROTECT; guard && from < target; from++) {
            const cycle = protectedCycle(rates, blessed, target, from, xpPer);
            if (cycle) ways.push({ cycle, protect: { ...guard, from } });
        }
        let best = null;
        for (const f of fin ? [null, fin] : [null]) {
            for (const way of ways) {
                const r = build(target, sold, way.cycle, way.protect, false, f);
                if (!best || score(r) > score(best) + 1e-12) best = r;
            }
        }
        results.push(build(target, sold, best.cycle, best.protect, true, best.fin));
    }
    let best = results[0];
    for (const r of results) if (score(r) > score(best) + 1e-12) best = r;
    if (fixedTarget) best = results.find((r) => r.target === Math.min(MAX_TARGET, fixedTarget)) || best;
    best.targets = results.map((r) => ({ target: r.target, attempts: r.attempts, protect: r.protect, goldPerDay: r.goldPerDay, xpPerDay: r.xpPerDay, coinsPerXp: r.coinsPerXp, sell: r.outputs[0].sell, finish: r.finish }));
    return best;
}

// What enhancing an item yourself costs: from +start to +target, the expected
// materials, protections and teas with your Enhancing level, gear and
// Observatory, the tea setup and the protection level (or none) that cost the
// least. Returns lookup(start, target) -> { cost, attempts, protections,
// protect: { itemHrid, price, from } | null, teas, hours, drinks (of each tea),
// materials } or null
// (nothing to enhance with, or a material nobody sells). The item itself is
// not part of the cost: the caller adds what it pays for it. Essence and
// crates that attempts drop are left out, as is the XP.
export function selfEnhanceCosts(itemHrid, who, data, market, starts) {
    who = whoFor(who, TYPE);
    const detail = data.itemDetailMap[itemHrid];
    const inputs = detail?.enhancementCosts?.length ? materials(detail, market) : null;
    if (!inputs) return () => null;
    const costPerAttempt = inputs.reduce((sum, i) => sum + i.value, 0);
    const guard = cheapestProtection(detail, market);
    const firsts = [...new Set(starts)].filter((s) => s >= 0 && s < MAX_TARGET);
    const best = new Map();
    for (const teas of costTeaSetups(who, data, market)) {
        const { rates, blessed, cycleSeconds, fraction } = enhanceRates(who, data, teas, detail.itemLevel || 1);
        const teaPerHour = teas.reduce((sum, hrid) => sum + (market.buy(hrid) ?? 0), 0) * 12 * (who.concentration || 1);
        const perAttempt = costPerAttempt + (teaPerHour * cycleSeconds) / 3600;
        for (let target = 1; target <= MAX_TARGET; target++) {
            const froms = [target];
            if (guard) for (let from = MIN_PROTECT; from < target; from++) froms.push(from);
            for (const from of froms) {
                const cycles = protectedCycles(rates, blessed, target, from);
                if (!cycles) continue;
                const guarded = from < target;
                for (const start of firsts) {
                    if (start >= target) continue;
                    const attempts = cycles.attempts[start];
                    if (!Number.isFinite(attempts)) continue;
                    const protections = guarded ? cycles.protections[start] : 0;
                    const cost = attempts * perAttempt + (guarded ? protections * usedUp(fraction) * guard.price : 0);
                    const key = start * 100 + target;
                    const known = best.get(key);
                    if (known && known.cost <= cost) continue;
                    const hours = (attempts * cycleSeconds) / 3600;
                    best.set(key, { cost, attempts, protections, protect: guarded ? { ...guard, from } : null, teas, hours, drinks: hours * 12 * (who.concentration || 1), materials: inputs });
                }
            }
        }
    }
    return (start, target) => best.get(start * 100 + target) || null;
}

// The tea setups worth trying for the cost of enhancing: only teas that change
// the success rate, Blessed Tea's double steps or the speed (the speed shortens
// the hours the teas are drunk for).
const COST_BUFFS = new Set([SUCCESS, "/buff_types/blessed", "/buff_types/enhancing_level", "/buff_types/action_speed"]);
function costTeaSetups(who, data, market) {
    const drinks = who.drinks?.[TYPE] || [];
    const candidates = usableTeas(data, TYPE).filter(
        (hrid) => (market.buy(hrid) !== null || drinks.includes(hrid)) && (data.itemDetailMap[hrid]?.consumableDetail?.buffs || []).some((b) => COST_BUFFS.has(b.typeHrid))
    );
    return teaSetups(data, TYPE, who.slots?.[TYPE] ?? 1, candidates);
}
