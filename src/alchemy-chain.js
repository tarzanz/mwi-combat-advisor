// Alchemy chains: what an alchemy action gives can be worth more processed
// further than sold – Pearl → … → Sunstone → Philosopher's Stone, or catalysts
// transmuted up to a Prime Catalyst. For a row, every item its outputs lead to
// is either sold, or coinified, decomposed or transmuted again (with the row's
// teas), whichever gives the most gold an hour over the whole chain.
//
// The choice is a ratio (gold over time), solved the Dinkelbach way: with a
// rate r, an item is processed further only when that gives more than selling
// it after paying r for every hour it takes; r is then set to the gold an hour
// of the chain those choices make, until the choices settle. An hour is never
// charged below 0 – a chain that loses gold doesn't get to spend time on
// Alchemy just to lose less an hour.
//
// xpValue (coins an XP is worth, 0 by default) makes it a levelling chain: a
// step that loses a little gold is still taken when the XP it gives is worth
// more at that price; skilling.js tries a few prices and keeps the chain that
// suits the skill's focus best.
//
// The coins and catalysts the further steps use are the row's inputs too
// (marked further), so How many, 🛒 Materials and "N in" buy them with the row.

import { ALCHEMY_KINDS, alchemyHrid, evaluateAlchemy } from "./alchemy.js";

const COIN = "/items/coin";
// How far a chain looks, and how many items it may involve.
const MAX_DEPTH = 6;
const MAX_ITEMS = 150;
const SWEEPS = 60;
const ROUNDS = 8;

// One further step on an item: per action, the net units of the item it uses
// (its bulk less what comes back), the other outputs, the coins and catalyst it
// costs, the hours and the XP. evaluateAlchemy picks the catalyst (the most gold).
function stepsFor(itemHrid, who, data, market, teas, cache) {
    if (cache.has(itemHrid)) return cache.get(itemHrid);
    const steps = [];
    const detail = data.itemDetailMap[itemHrid];
    const a = detail?.alchemyDetail;
    if (a) {
        const kinds = [];
        if (a.isCoinifiable && detail.sellPrice > 0) kinds.push("coinify");
        if (a.decomposeItems?.length) kinds.push("decompose");
        if (a.transmuteDropTable?.length && a.transmuteSuccessRate > 0) kinds.push("transmute");
        for (const kind of kinds) {
            const action = { hrid: alchemyHrid(kind, itemHrid), kind, itemHrid, enhancementLevel: 0, levelRequirement: { level: detail.itemLevel || 1 } };
            const r = evaluateAlchemy(action, who, data, market, teas, { itemPrice: 0 });
            const net = r.inputs[0]?.count || 0;
            if (!r.successRate || !(net > 1e-9) || !(r.actionsPerHour > 0)) continue;
            const extras = r.inputs.slice(1).map((i) => ({ itemHrid: i.itemHrid, count: i.count, price: i.price, value: i.value, ...(i.catalyst ? { catalyst: true } : {}) }));
            const paid = extras.reduce((sum, i) => sum + i.value, 0);
            steps.push({
                kind,
                itemHrid,
                net,
                outputs: r.outputs.map((o) => ({ itemHrid: o.itemHrid, count: o.count })),
                paid,
                extras,
                hours: 1 / r.actionsPerHour,
                xp: r.xpPerAction,
                catalyst: r.catalyst?.itemHrid || null,
                successRate: r.successRate,
            });
        }
    }
    cache.set(itemHrid, steps);
    return steps;
}

// The items a row's outputs can lead to, up to MAX_DEPTH steps on.
function reachable(entry, steps) {
    const seen = new Set();
    let frontier = entry.outputs.map((o) => o.itemHrid).filter((h) => h !== COIN);
    for (let depth = 0; depth < MAX_DEPTH && frontier.length && seen.size < MAX_ITEMS; depth++) {
        const next = [];
        for (const hrid of frontier) {
            if (seen.has(hrid) || seen.size >= MAX_ITEMS) continue;
            seen.add(hrid);
            for (const step of steps(hrid)) for (const o of step.outputs) if (o.itemHrid !== COIN && !seen.has(o.itemHrid)) next.push(o.itemHrid);
        }
        frontier = next;
    }
    return [...seen];
}

// With the hour charged at `charge`: each item's worth (sold or processed
// further, its XP at xpValue a point) and the step chosen for it (null: sold).
function choose(items, sell, steps, charge, teaPerHour, xpValue = 0) {
    const worth = new Map(items.map((h) => [h, sell(h)]));
    const value = (h) => (h === COIN ? 1 : worth.has(h) ? worth.get(h) : sell(h));
    const choice = new Map();
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
        let moved = 0;
        for (const h of items) {
            let best = sell(h);
            let pick = null;
            for (const step of steps(h)) {
                const v = (step.outputs.reduce((sum, o) => sum + o.count * value(o.itemHrid), 0) - step.paid + xpValue * step.xp - (teaPerHour + charge) * step.hours) / step.net;
                if (v > best + 1e-9) {
                    best = v;
                    pick = step;
                }
            }
            moved = Math.max(moved, Math.abs(best - worth.get(h)) / Math.max(1, Math.abs(best)));
            worth.set(h, best);
            choice.set(h, pick);
        }
        if (moved < 1e-9) break;
    }
    // A loop that pays for ever (prices out of line) isn't a plan.
    for (const v of worth.values()) if (!Number.isFinite(v) || v > 1e15) return null;
    return choice;
}

// With the steps chosen: per unit of each item, the gold it brings (no teas,
// no hours charged; gross: before the coins and catalysts of the steps), the
// hours and the XP it takes further.
function follow(items, sell, choice, gross = false) {
    const gold = new Map();
    const hours = new Map();
    const xp = new Map();
    const val = (map, h, sold) => (h === COIN ? (map === gold ? 1 : 0) : map.has(h) ? map.get(h) : sold(h));
    for (const h of items) {
        gold.set(h, sell(h));
        hours.set(h, 0);
        xp.set(h, 0);
    }
    const none = () => 0;
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
        let moved = 0;
        for (const h of items) {
            const step = choice.get(h);
            if (!step) continue;
            const g = (step.outputs.reduce((sum, o) => sum + o.count * val(gold, o.itemHrid, sell), 0) - (gross ? 0 : step.paid)) / step.net;
            const t = (step.hours + step.outputs.reduce((sum, o) => sum + o.count * val(hours, o.itemHrid, none), 0)) / step.net;
            const x = (step.xp + step.outputs.reduce((sum, o) => sum + o.count * val(xp, o.itemHrid, none), 0)) / step.net;
            moved = Math.max(moved, Math.abs(g - gold.get(h)) / Math.max(1, Math.abs(g)), Math.abs(t - hours.get(h)) / Math.max(1e-9, t));
            gold.set(h, g);
            hours.set(h, t);
            xp.set(h, x);
        }
        if (moved < 1e-9) break;
    }
    return { gold: (h) => val(gold, h, sell), hours: (h) => val(hours, h, none), xp: (h) => val(xp, h, none) };
}

// Catalysts one unit of each item uses down the chain (its own step and the
// steps its outputs go on to): itemHrid -> { catalystHrid: count }.
function catalystsDown(items, choice) {
    const kinds = new Set();
    for (const step of choice.values()) for (const x of step?.extras || []) if (x.catalyst) kinds.add(x.itemHrid);
    const per = new Map(items.map((h) => [h, {}]));
    for (const cat of kinds) {
        const use = new Map(items.map((h) => [h, 0]));
        const at = (h) => use.get(h) || 0;
        for (let sweep = 0; sweep < SWEEPS; sweep++) {
            let moved = 0;
            for (const h of items) {
                const step = choice.get(h);
                if (!step) continue;
                const own = step.extras.filter((x) => x.catalyst && x.itemHrid === cat).reduce((sum, x) => sum + x.count, 0);
                const u = (own + step.outputs.reduce((sum, o) => sum + o.count * at(o.itemHrid), 0)) / step.net;
                moved = Math.max(moved, Math.abs(u - at(h)));
                use.set(h, u);
            }
            if (moved < 1e-12) break;
        }
        for (const h of items) if (at(h) > 1e-12) per.get(h)[cat] = at(h);
    }
    return { per, at: (h, cat) => per.get(h)?.[cat] || 0, kinds };
}

// How many of each further action, and of each item sold, one action of the row leads to.
function flows(entry, items, choice) {
    const amount = new Map();
    for (const o of entry.outputs) if (o.itemHrid !== COIN) amount.set(o.itemHrid, (amount.get(o.itemHrid) || 0) + o.count);
    const actions = new Map();
    const sold = new Map();
    // Push the amounts through the chosen steps (they shrink: items are lost or sold on the way).
    for (let sweep = 0; sweep < SWEEPS * 4; sweep++) {
        let pushed = false;
        for (const h of [...amount.keys()]) {
            const n = amount.get(h);
            if (n < 1e-12) continue;
            amount.set(h, 0);
            const step = choice.get(h);
            if (!step) {
                sold.set(h, (sold.get(h) || 0) + n);
                continue;
            }
            pushed = true;
            const times = n / step.net;
            actions.set(h, { step, count: (actions.get(h)?.count || 0) + times });
            for (const o of step.outputs) if (o.itemHrid !== COIN) amount.set(o.itemHrid, (amount.get(o.itemHrid) || 0) + o.count * times);
        }
        if (!pushed) break;
    }
    return { actions: [...actions.values()], sold: [...sold].map(([itemHrid, count]) => ({ itemHrid, count })) };
}

// The row as a chain, or null when processing nothing further pays. The
// result is the row with gold, XP and the actions an hour of the whole chain:
// actionsPerHour is the row's own actions per hour of the chain, so a job of N
// of them takes the chain's hours; revenuePerAction values each output at what
// the chain makes of it. single: the row as it was (one step, every output sold).
// caches: a Map shared between rows (the further steps, by tea setup).
export function alchemyChain(entry, who, data, market, caches = new Map(), { xpValue = 0 } = {}) {
    if (!entry?.valid || !(entry.actionsPerHour > 0)) return null;
    const teaKey = entry.teas.join(",");
    if (!caches.has(teaKey)) caches.set(teaKey, new Map());
    const cache = caches.get(teaKey);
    const steps = (h) => stepsFor(h, who, data, market, entry.teas, cache);
    const sellCache = new Map();
    const sell = (h) => {
        if (h === COIN) return 1;
        if (!sellCache.has(h)) sellCache.set(h, entry.outputs.find((o) => o.itemHrid === h)?.price ?? market.sell(h).price ?? 0);
        return sellCache.get(h);
    };
    const items = reachable(entry, steps);
    if (!items.some((h) => steps(h).length)) return null;
    const ownHours = 1 / entry.actionsPerHour;
    const ownCost = entry.costPerAction;
    const v = Math.max(0, xpValue || 0);
    // The rate is gold an hour with the XP at v a point (plain gold when v is 0).
    const singleRate = entry.profitPerHour + v * entry.xpPerAction * entry.actionsPerHour;
    let rate = Math.max(0, singleRate);
    let result = null;
    let last = null;
    for (let round = 0; round < ROUNDS; round++) {
        const choice = choose(items, sell, steps, Math.max(0, rate), entry.teaPerHour, v);
        if (!choice) return null;
        const key = items.map((h) => choice.get(h)?.kind || "").join("|");
        if (key === last) break;
        last = key;
        const f = follow(items, sell, choice);
        const revenue = entry.outputs.reduce((sum, o) => sum + o.count * f.gold(o.itemHrid), 0);
        const hours = ownHours + entry.outputs.reduce((sum, o) => sum + o.count * f.hours(o.itemHrid), 0);
        const xp = entry.xpPerAction + entry.outputs.reduce((sum, o) => sum + o.count * f.xp(o.itemHrid), 0);
        const profitPerHour = (revenue - ownCost) / hours - entry.teaPerHour;
        const scoreRate = profitPerHour + (v * xp) / hours;
        result = { choice, revenue, hours, xp, profitPerHour, scoreRate, f };
        rate = scoreRate;
    }
    if (!result || ![...result.choice.values()].some(Boolean) || !(result.scoreRate > singleRate + 1e-9)) return null;
    const { revenue, hours, xp, profitPerHour, choice, f } = result;
    const flow = flows(entry, items, choice);
    const actionsPerHour = 1 / hours;
    // What continuing an item costs a point of XP: the gold it brings down the
    // chain against selling it, over the XP it gives (negative: it earns).
    const costPerXp = (h) => (f.xp(h) > 0 ? (sell(h) - f.gold(h)) / f.xp(h) : null);
    const further = flow.actions
        .map(({ step, count }) => ({ itemHrid: step.itemHrid, kind: step.kind, name: `${ALCHEMY_KINDS[step.kind].name} ${data.itemDetailMap[step.itemHrid]?.name || step.itemHrid}`, count, hours: count * step.hours, catalyst: step.catalyst, successRate: step.successRate, costPerXp: costPerXp(step.itemHrid), extras: step.extras.map((x) => ({ ...x, count: x.count * count, value: x.value * count })) }))
        .sort((a, b) => b.hours - a.hours);
    // The coins and catalysts the further steps use, per action of the row: inputs of the row (marked further).
    const inputs = entry.inputs.map((i) => ({ ...i }));
    let furtherPaid = 0;
    for (const x of further.flatMap((s) => s.extras)) {
        furtherPaid += x.value;
        const same = inputs.find((i, index) => index > 0 && i.itemHrid === x.itemHrid);
        if (same) {
            same.count += x.count;
            same.value += x.value;
            same.further = (same.further || 0) + x.count;
        } else inputs.push({ itemHrid: x.itemHrid, count: x.count, price: x.price, value: x.value, ...(x.catalyst ? { catalyst: true } : {}), further: x.count });
    }
    // Each output processed further: what the chain makes of one before those coins and catalysts (they are inputs now).
    const g = follow(items, sell, choice, true);
    const outputs = entry.outputs.map((o) => (choice.get(o.itemHrid) ? { ...o, chainValue: g.gold(o.itemHrid), chainHours: f.hours(o.itemHrid) } : o));
    const grossRevenue = revenue + furtherPaid;
    const costPerAction = ownCost + furtherPaid;
    // Catalysts a unit of each item of the chain uses from there on – the row's own item included (the panel's need for what you hold).
    const down = catalystsDown(items, choice);
    const catalystsPerUnit = {};
    const ownNet = entry.inputs[0]?.count || 1;
    const ownCatalysts = {};
    for (const i of entry.inputs.slice(1)) if (i.catalyst) ownCatalysts[i.itemHrid] = (ownCatalysts[i.itemHrid] || 0) + i.count;
    for (const cat of new Set([...down.kinds, ...Object.keys(ownCatalysts)])) {
        const use = ((ownCatalysts[cat] || 0) + entry.outputs.reduce((sum, o) => sum + o.count * down.at(o.itemHrid, cat), 0)) / ownNet;
        if (use > 1e-12) (catalystsPerUnit[entry.action.itemHrid] ||= {})[cat] = use;
    }
    for (const fs of further) if (!catalystsPerUnit[fs.itemHrid] && Object.keys(down.per.get(fs.itemHrid) || {}).length) catalystsPerUnit[fs.itemHrid] = { ...down.per.get(fs.itemHrid) };
    const goldPerDay = profitPerHour * 24;
    const xpPerHour = xp * actionsPerHour;
    return {
        ...entry,
        single: entry,
        outputs,
        inputs,
        actionsPerHour,
        ownActionsPerHour: entry.actionsPerHour,
        revenuePerAction: grossRevenue,
        costPerAction,
        profitPerHour,
        goldPerDay,
        margin: grossRevenue > 0 ? (grossRevenue - costPerAction - entry.teaPerHour * hours) / grossRevenue : null,
        xpPerAction: xp,
        xpPerHour,
        xpPerDay: xpPerHour * 24,
        coinsPerXp: xpPerHour > 0 ? -profitPerHour / xpPerHour : null,
        alchemyChain: {
            share: ownHours / hours,
            further,
            sold: flow.sold.filter((s) => s.count > 1e-9).sort((a, b) => b.count * sell(b.itemHrid) - a.count * sell(a.itemHrid)),
            singleGoldPerDay: entry.goldPerDay,
            singleXpPerDay: entry.xpPerDay,
            xpValue: v,
            furtherPaid,
            catalystsPerUnit,
        },
    };
}
