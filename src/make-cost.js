// 🔨 Make or buy: what an item costs bought at the lowest ask against made
// yourself, and how far down its recipe it pays to make the parts.
//
// Your time isn't free: an hour spent making a part is an hour not spent on
// your best skilling (the top of the Skilling tab), so a made unit costs its
// materials and teas, less what else the action gives (rare drops, essences,
// the extra of Gourmet), plus its hours at that rate (timeValue, coins an
// hour). Each part is made only when that comes to less than its ask – the
// parts' parts first, so the choice runs all the way down the chain.
//
// Pure: who (skillingCharacter), data (client data), market (marketPricer).

import { evaluateAction, skillingActions, teaSetups, unlockLevel, usableTeas } from "./skilling.js";
import { SAFETY_Z, inputUse } from "./job-materials.js";
import { dropSpread, gatherCount, makeCount } from "./plan-train.js";

export const COIN = "/items/coin";

// Every item an action of the skilling skills gives: item -> [action].
const sourcesCache = new WeakMap();
export function makeSources(data) {
    let sources = sourcesCache.get(data);
    if (sources) return sources;
    sources = new Map();
    for (const action of skillingActions(data)) {
        const made = action.outputItems?.length ? action.outputItems.map((o) => o.itemHrid) : (action.dropTable || []).map((d) => d.itemHrid);
        for (const hrid of new Set(made)) {
            if (!sources.has(hrid)) sources.set(hrid, []);
            sources.get(hrid).push(action);
        }
    }
    sourcesCache.set(data, sources);
    return sources;
}

// True when an item has a production recipe (gathered items don't count: Milk is "made" by milking).
export const hasRecipe = (data, itemHrid) => (makeSources(data).get(itemHrid) || []).some((a) => a.function === "/action_functions/production");

// The jobs of a plan's chain: every action that makes or gathers an item the
// goals need, down through the recipes (made or bought – the teas don't decide
// which here, so the tea advice can follow from it). items: the goals' items.
export function planActions(data, items) {
    const sources = makeSources(data);
    const actions = new Set();
    const seen = new Set();
    const walk = (itemHrid) => {
        if (seen.has(itemHrid) || itemHrid === COIN) return;
        seen.add(itemHrid);
        for (const action of sources.get(itemHrid) || []) {
            actions.add(action.hrid);
            if (action.function !== "/action_functions/production") continue;
            for (const input of action.inputItems || []) walk(input.itemHrid);
            if (action.upgradeItemHrid) walk(action.upgradeItemHrid);
        }
    };
    items.forEach(walk);
    return actions;
}

// costs(itemHrid) -> {
//   itemHrid, ask (null: nobody sells it),
//   make: null | { action, gather, unitCost – coins a unit counting your time, cash – coins a unit
//          (materials bought, teas, less the action's other drops), hours a unit (the parts made too),
//          ownHours, perAction – units an action, xp { skillHrid: xp a unit },
//          inputs [{ itemHrid, count a unit, made }] },
//          teaUnlock – true when only a level tea (not your slots' teas) lets you make it,
//   locked: null | { skillHrid, level – the recipe's requirement, at – the lowest level of yours
//          that unlocks it with the best teas for it, short – at − your level, teas,
//          option – the make option at that level (as make; what it would cost once you get there) }
//          – the recipe nearest your level when none is within reach even with teas,
//   whatIf – true when policy "make" took a locked recipe's option as make,
//   choice "make" | "buy" | null (neither), cost – the chosen one's coins a unit, time counted,
//   gain – ask − make.unitCost (what making saves a unit; < 0: buying is cheaper) }
// options: timeValue (coins an hour of your time), policy(itemHrid) -> "auto" | "make" | "buy",
// teas(action) -> the teas it runs with (default: your slots for its skill),
// dearer: Map itemHrid -> { cost, cash, hours } a unit takes over what is worked out here, as a part (treeByBook).
export function makeCosts(who, data, market, { timeValue = 0, policy = () => "auto", teas = (action) => who.drinks?.[action.type] || [], dearer = null } = {}) {
    const sources = makeSources(data);
    const runs = new Map();
    const run = (action, teaList, level) => {
        const key = `${action.hrid}|${teaList.join(",")}|${level}`;
        if (!runs.has(key)) runs.set(key, evaluateAction(action, who, data, market, teaList, level));
        return runs.get(key);
    };
    const levelOf = (action) => who.levels?.[action.levelRequirement.skillHrid] ?? 1;
    // Tea setups to try when your own teas don't unlock a recipe: every setup of
    // the teas for sale (or in your slots) that fits your slots.
    const setups = new Map();
    const setupsFor = (action) => {
        if (!setups.has(action.type)) {
            const own = who.drinks?.[action.type] || [];
            const candidates = usableTeas(data, action.type).filter((hrid) => market.buy(hrid) !== null || own.includes(hrid));
            setups.set(action.type, teaSetups(data, action.type, Math.max(who.slots?.[action.type] ?? 3, own.length), candidates));
        }
        return setups.get(action.type);
    };
    // A recipe's make option: with your teas when they unlock it; else with the
    // cheapest setup that unlocks it at your level (a level tea); else, locked,
    // at the lowest level any setup unlocks it at.
    const recipe = (action, itemHrid) => {
        const have = levelOf(action);
        const own = teas(action);
        if (unlockLevel(action, who, data, own) <= have) return { option: makeOption(action, itemHrid, own, have) };
        const levels = setupsFor(action).map((teaList) => [teaList, unlockLevel(action, who, data, teaList)]);
        const at = Math.max(have, Math.min(...levels.map(([, l]) => l)));
        let option = null;
        for (const [teaList, l] of levels) {
            if (l > at) continue;
            const o = makeOption(action, itemHrid, teaList, at);
            if (o && (!option || o.unitCost < option.unitCost)) option = o;
        }
        if (at === have) return { option: option && { ...option, teaUnlock: true } };
        const required = action.levelRequirement;
        return { locked: { skillHrid: required.skillHrid, level: required.level, at, short: at - have, teas: option?.teas || [], option, action } };
    };
    const memo = new Map();
    const inProgress = new Set();

    const cost = (itemHrid) => {
        if (memo.has(itemHrid)) return memo.get(itemHrid);
        const ask = itemHrid === COIN ? 1 : market.buy(itemHrid);
        // A recipe that comes back to itself: the inner one is bought.
        if (inProgress.has(itemHrid)) return { itemHrid, ask, make: null, locked: null, choice: ask === null ? null : "buy", cost: ask, gain: null, cycle: true };
        inProgress.add(itemHrid);
        const wanted = itemHrid === COIN ? "buy" : policy(itemHrid) || "auto";
        let make = null;
        let locked = null;
        if (wanted !== "buy") {
            for (const action of sources.get(itemHrid) || []) {
                const r = recipe(action, itemHrid);
                if (r.locked) {
                    const l = r.locked;
                    const better = !locked || l.short < locked.short || (l.short === locked.short && (l.option?.unitCost ?? Infinity) < (locked.option?.unitCost ?? Infinity));
                    if (better) locked = l;
                    continue;
                }
                if (r.option && (!make || r.option.unitCost < make.unitCost)) make = r.option;
            }
        }
        if (make) locked = null;
        // "make" for a recipe out of reach: what it would be at the level that unlocks it.
        const whatIf = !make && wanted === "make" && !!locked?.option;
        if (whatIf) make = locked.option;
        let choice = null;
        if (make && (wanted === "make" || ask === null || make.unitCost < ask)) choice = "make";
        else if (ask !== null) choice = "buy";
        const result = {
            itemHrid,
            ask,
            make,
            locked,
            whatIf,
            choice,
            wanted,
            cost: choice === "make" ? make.unitCost : choice === "buy" ? ask : null,
            gain: make && ask !== null ? ask - make.unitCost : null,
        };
        inProgress.delete(itemHrid);
        memo.set(itemHrid, result);
        return result;
    };

    // One unit made by this action: the action's materials at their own best choice.
    const makeOption = (action, itemHrid, teaList, level) => {
        const r = run(action, teaList, level);
        if (!(r.actionsPerHour > 0)) return null;
        const out = r.outputs.find((o) => o.itemHrid === itemHrid && o.kind === "product");
        if (!out || !(out.count > 0)) return null;
        // What else one action gives, at what it sells for.
        const others = r.outputs.reduce((sum, o) => sum + (o === out ? 0 : o.value), 0);
        let unitCost = 0;
        let cash = 0;
        let partHours = 0;
        const xp = {};
        const inputs = [];
        for (const input of r.inputs) {
            const part = cost(input.itemHrid);
            if (part.choice === null) return null;
            const made = part.choice === "make";
            const more = dearer?.get(input.itemHrid) || { cost: 0, cash: 0, hours: 0 };
            unitCost += (part.cost + more.cost) * input.count;
            cash += ((made ? part.make.cash : part.ask) + more.cash) * input.count;
            partHours += more.hours * input.count;
            if (made) {
                partHours += part.make.hours * input.count;
                for (const [skill, amount] of Object.entries(part.make.xp)) xp[skill] = (xp[skill] || 0) + amount * input.count;
            }
            inputs.push({ itemHrid: input.itemHrid, count: input.count, made });
        }
        const perAction = out.count;
        const teaPerAction = r.teaPerHour / r.actionsPerHour;
        const ownHours = 1 / r.actionsPerHour;
        const skill = action.levelRequirement.skillHrid;
        xp[skill] = (xp[skill] || 0) + r.xpPerAction;
        cash += teaPerAction - others;
        unitCost += teaPerAction - others + ownHours * timeValue;
        const scale = 1 / perAction;
        return {
            action,
            gather: action.function === "/action_functions/gathering",
            unitCost: unitCost * scale,
            cash: cash * scale,
            hours: (ownHours + partHours) * scale,
            ownHours: ownHours * scale,
            perAction,
            actionsPerHour: r.actionsPerHour,
            xp: Object.fromEntries(Object.entries(xp).map(([k, v]) => [k, v * scale])),
            inputs: inputs.map((i) => ({ ...i, count: i.count * scale })),
            teas: r.teas,
            // One action's own: its teas less its other drops, and its XP.
            ownCashPerAction: teaPerAction - others,
            actionXp: r.xpPerAction,
            artisan: r.artisan || 0,
        };
    };

    return cost;
}

// The item made by you, its parts as makeCosts chooses (the item itself
// made even when buying it is cheaper): what the tooltip and the item menu
// show. make null when you can't make it (no recipe, or locked: your level).
// worth: making it beats its ask (or nobody sells it).
export function makeQuote(costs, itemHrid) {
    const c = costs(itemHrid);
    const real = c.whatIf ? null : c.make;
    return { itemHrid, ask: c.ask, make: real, locked: c.locked, worth: !!real && (c.ask === null || real.unitCost < c.ask), gain: real ? c.gain : null };
}

// Buying n up an order book: the cheapest asks first, none over cap.
// asks: [{ price, quantity }] -> { count, cost, last – the dearest price paid (null: nothing) }
export function buyUp(asks, n, cap = Infinity) {
    let count = 0;
    let cost = 0;
    let last = null;
    for (const o of [...(asks || [])].filter((x) => x.price > 0 && x.quantity > 0).sort((a, b) => a.price - b.price)) {
        if (count >= n - 1e-9 || o.price > cap) break;
        const take = Math.min(n - count, o.quantity);
        count += take;
        cost += take * o.price;
        last = o.price;
    }
    return { count, cost, last };
}

// A split with less than this share on one side isn't worth two ways of getting it.
export const LEAST_SPLIT = 0.05;

// How an item's missing units are got: { made, bought, cash – for the bought –, cap – the most to pay a unit
// (null: no limit) –, beyond – units wanted past what is listed, priced at the dearest ask –, read – by its
// order book, else all at the lowest ask }. c: makeCosts' answer; asks: the order book's, or null.
export function getUnits(c, short, asks) {
    const canMake = !!c.make && c.wanted !== "buy";
    if (!(short > 0) || (canMake && c.wanted === "make")) return { made: short > 0 ? short : 0, bought: 0, cash: 0, cap: null, beyond: 0, read: false };
    const cap = canMake && !c.whatIf ? Math.floor(c.make.unitCost) : null;
    if (!asks) {
        if (c.choice === "make") return { made: short, bought: 0, cash: 0, cap, beyond: 0, read: false };
        return { made: 0, bought: short, cash: short * (c.ask || 0), cap, beyond: 0, read: false };
    }
    let up = buyUp(asks, short, cap ?? Infinity);
    if (cap !== null) {
        if (up.count < LEAST_SPLIT * short) return { made: short, bought: 0, cash: 0, cap, beyond: 0, read: true };
        const all = buyUp(asks, short);
        // The last few over the cap: bought too, rather than made on their own.
        if (up.count < short && short - up.count < LEAST_SPLIT * short && all.count >= short - 1e-9) return { made: 0, bought: short, cash: all.cost, cap: all.last, beyond: 0, read: true };
        return { made: Math.max(0, short - up.count), bought: up.count, cash: up.cost, cap, beyond: 0, read: true };
    }
    const beyond = Math.max(0, short - up.count);
    return { made: 0, bought: short, cash: up.cost + beyond * (up.last ?? c.ask ?? 0), cap: beyond ? null : up.last, beyond, read: true };
}

// Actions for n of an item. sure: enough about nine times in ten (Gourmet and drops are chance), else on average.
function actionsFor(m, itemHrid, n, sure) {
    if (!(n > 0)) return 0;
    const average = Math.ceil(n / m.perAction - 1e-9);
    if (!sure || !m.action) return average;
    if (m.gather) {
        const drop = (m.action.dropTable || []).find((d) => d.itemHrid === itemHrid);
        const base = drop && dropSpread(drop);
        if (!(base?.mean > 0)) return average;
        return gatherCount(n, { mean: m.perAction, variance: base.variance * (m.perAction / base.mean) ** 2 });
    }
    const each = (m.action.outputItems || []).find((o) => o.itemHrid === itemHrid)?.count || 1;
    return makeCount(n, each, Math.max(0, m.perAction / each - 1));
}

// planTree with the order books: how much dearer a part bought up its book is goes into what is made of it.
// costsWith(dearer) -> makeCosts' answer; asksOf(itemHrid) -> the asks of a fresh order book, or null.
export function treeByBook(costsWith, demand, have, { asksOf, ...options } = {}) {
    let costs = costsWith(null);
    let tree = planTree(costs, demand, have, { ...options, asksOf });
    for (let i = 0; i < 2; i++) {
        const dearer = new Map();
        for (const row of tree.rows) {
            if (!(row.short > 0) || !row.got?.read) continue;
            const { got, cost: c, short } = row;
            const a = (of) => (got.made * (c.make?.[of] || 0)) / short; // the made ones' part of a unit
            const bought = got.cash / short;
            const cost = bought + a("unitCost") - (c.cost ?? bought + a("unitCost"));
            if (!(cost > 1e-6 * bought)) continue;
            const made = c.choice === "make";
            dearer.set(row.itemHrid, { cost, cash: bought + a("cash") - (made ? c.make.cash : c.ask || 0), hours: a("hours") - (made ? c.make.hours : 0) });
        }
        if (!dearer.size) break;
        costs = costsWith(dearer);
        tree = planTree(costs, demand, have, { ...options, asksOf });
    }
    return { costs, tree };
}

// The tree of a plan: demand of items (Map hrid -> count), followed down
// through what is made, with what you have used first. costs as makeCosts.
// Returns { rows: [{ itemHrid, depth, need, have, short, choice, actions,
// cost }], buy: Map hrid -> count, hours, cash, xp {skill: xp}, unpriced: [hrid] }.
// The rows are in tree order (each made item followed by its parts); an item
// in more than one place is listed once, where it is first needed, with the
// total. have(hrid) – what you hold.
// margin: counts to make and buy cover Artisan's random savings as the action
// window does (job-materials.js: 99.9 %, never more than the full recipe) –
// what you actually get and run; without it, the mean (a unit's cost). The parts made get a margin for
// Gourmet's luck too, so what is made of them doesn't run out (actionsFor).
// about: Set of items wanted as a round number (an item goal): made to that on average – a few more or
// less do, and a margin there would ask for more parts than the count you typed.
// asksOf(hrid) -> the asks of its order book, or null: with them each row's missing units are split between
// the ones for sale under what making costs and the ones made (row.got, getUnits; a row made in part has
// choice "make", its actions are for that part, and buy holds the rest).
export function planTree(costs, demand, have = () => 0, { margin = false, about = new Set(), asksOf = () => null } = {}) {
    // An order book may say to make some of what the lowest ask says to buy.
    const mayMake = (c) => c.choice === "make" || (!!c.make && c.wanted !== "buy" && !!asksOf(c.itemHrid));
    // Consumers first, so each item knows its total before it is made.
    const order = [];
    const seen = new Set();
    const depth = new Map();
    const visit = (hrid, d) => {
        if (!depth.has(hrid) || depth.get(hrid) > d) depth.set(hrid, d);
        if (seen.has(hrid)) return;
        seen.add(hrid);
        const c = costs(hrid);
        if (mayMake(c)) for (const input of c.make.inputs) visit(input.itemHrid, d + 1);
        order.push(hrid);
    };
    for (const hrid of demand.keys()) visit(hrid, 0);
    // Each item's use: the mean, its spread from Artisan, and the full recipe's count (the most it can take).
    const wanted = new Map([...demand].map(([hrid, n]) => [hrid, { mean: n, variance: 0, most: n }]));
    const add = (hrid, mean, variance = 0, most = mean) => {
        const w = wanted.get(hrid) || { mean: 0, variance: 0, most: 0 };
        wanted.set(hrid, { mean: w.mean + mean, variance: w.variance + variance, most: w.most + most });
    };
    const needOf = (w) => (!w ? 0 : margin ? Math.max(0, Math.min(Math.ceil(w.most - 1e-9), Math.ceil(w.mean + SAFETY_Z * Math.sqrt(w.variance) - 1e-9))) : w.mean);
    const rows = new Map();
    const buy = new Map();
    const xp = {};
    let hours = 0;
    let cash = 0;
    const unpriced = [];
    for (const hrid of [...order].reverse()) {
        const c = costs(hrid);
        const need = needOf(wanted.get(hrid));
        const held = hrid === COIN ? 0 : Math.max(0, have(hrid) || 0);
        const short = Math.max(0, need - held);
        const got = getUnits(c, short, hrid === COIN ? null : asksOf(hrid));
        const row = { itemHrid: hrid, depth: depth.get(hrid) || 0, need, have: held, short, choice: got.made > 0 ? "make" : got.bought > 0 ? "buy" : c.choice, cost: c, got };
        if (row.choice === "make") {
            const m = c.make;
            const goalOnly = about.has(hrid) && wanted.get(hrid).most <= (demand.get(hrid) || 0);
            row.actions = actionsFor(m, hrid, got.made, margin && !goalOnly);
            const units = row.actions * m.perAction;
            if (margin && m.action) for (const use of inputUse(m.action, m.artisan)) add(use.hrid, use.mean * row.actions, use.variance * row.actions, use.most * row.actions);
            else for (const input of m.inputs) add(input.itemHrid, input.count * units);
            const own = row.actions / m.actionsPerHour;
            hours += own;
            row.hours = own;
            const skill = m.action.levelRequirement.skillHrid;
            // The action's own XP and teas less other drops; the parts count theirs in their own rows.
            xp[skill] = (xp[skill] || 0) + m.actionXp * row.actions;
            cash += m.ownCashPerAction * row.actions;
        }
        if (got.bought > 0) {
            if (c.ask === null && hrid !== COIN) unpriced.push(hrid);
            buy.set(hrid, got.bought);
            cash += got.cash;
        }
        rows.set(hrid, row);
    }
    // Tree order: depth-first from the demand.
    const listed = [];
    const placed = new Set();
    const walk = (hrid) => {
        if (placed.has(hrid)) return;
        placed.add(hrid);
        const row = rows.get(hrid);
        listed.push(row);
        if (row.choice === "make") for (const input of row.cost.make.inputs) walk(input.itemHrid);
    };
    for (const hrid of demand.keys()) walk(hrid);
    return { rows: listed, buy, hours, cash, xp, unpriced };
}

// An item at +level: the ways to it, cheapest first, counting your time.
// - "buy": bought at +level;
// - "from+k": bought at a lower +k and enhanced yourself from there;
// - "buy0" / "make": the +0 bought or made (base: costs(itemHrid), its parts at
//   their best choice) and enhanced yourself from +0.
// askAt(level) -> the lowest ask at that +level or null; enhance(start, target)
// -> selfEnhanceCosts' lookup ({ cost, hours, attempts, protections, protect,
// teas, drinks, materials } or null). Each route: { key, kind, start, item –
// coins for the item it starts from, cash – coins in all a unit, hours, total –
// cash + hours at timeValue, enhance }. Returns { routes, best }.
export function plusRoutes({ level, base, askAt, enhance, timeValue = 0 }) {
    const routes = [];
    const add = (route) => routes.push({ ...route, total: route.cash + route.hours * timeValue });
    const top = askAt(level);
    if (top !== null && top > 0) add({ key: "buy", kind: "buy", start: level, item: top, cash: top, hours: 0, enhance: null });
    for (let start = 0; start < level; start++) {
        const e = enhance(start, level);
        if (!e) continue;
        if (start === 0) {
            if (base?.ask !== null && base?.ask !== undefined) add({ key: "buy0", kind: "buy-enhance", start: 0, item: base.ask, cash: base.ask + e.cost, hours: e.hours, enhance: e });
            if (base?.make) add({ key: "make", kind: "make-enhance", start: 0, item: base.make.cash, cash: base.make.cash + e.cost, hours: base.make.hours + e.hours, enhance: e });
        } else {
            const ask = askAt(start);
            if (ask !== null && ask > 0) add({ key: `from+${start}`, kind: "buy-enhance", start, item: ask, cash: ask + e.cost, hours: e.hours, enhance: e });
        }
    }
    routes.sort((a, b) => a.total - b.total);
    return { routes, best: routes[0] || null };
}

// What a route buys for count units besides the item it starts from: the
// enhancing materials, protections and teas over its expected attempts
// (rounded up), as [{ itemHrid, count, price }] (coins left out: they're spent, not bought).
export function routeMaterials(route, count = 1) {
    const e = route?.enhance;
    if (!e) return [];
    const out = new Map();
    const add = (itemHrid, n, price) => {
        if (!itemHrid || itemHrid === COIN || !(n > 0)) return;
        const had = out.get(itemHrid) || { itemHrid, count: 0, price };
        had.count += n;
        out.set(itemHrid, had);
    };
    for (const m of e.materials || []) add(m.itemHrid, m.count * e.attempts * count, m.price);
    if (e.protect) add(e.protect.itemHrid, e.protections * count, e.protect.price);
    for (const tea of e.teas || []) add(tea, e.drinks * count, null);
    return [...out.values()].map((m) => ({ ...m, count: Math.ceil(m.count - 1e-9) }));
}

// One tea setup a skill for all of a plan's jobs of that skill – no swapping teas
// between the jobs of a long queue. For each skill with more than one job, the
// setup (of those that unlock all its jobs) that makes the whole plan cheapest:
// its coins and your time, with the make/buy choices each setup gives; a setup
// that leaves a part it would make locked (so it would run with other teas) is
// passed over. teas(action): each job's own (for gold) – the base, and what the
// other skills keep. demand: Map itemHrid -> count; policy as makeCosts'.
// Returns { byType: { actionType: [teas] }, teas(action), total, base, cost (total − base, + = dearer) }.
export function oneTeaSetup({ who, data, market, timeValue = 0, policy = () => "auto", teas, demand }) {
    const run = (teasOf) => {
        const tree = planTree(makeCosts(who, data, market, { timeValue, policy, teas: teasOf }), demand);
        return { total: tree.cash + tree.hours * timeValue, tree };
    };
    const base = run(teas);
    const jobs = base.tree.rows.filter((r) => r.choice === "make" && !r.cost.whatIf && r.actions > 0).map((r) => r.cost.make.action);
    const byType = {};
    const chosen = (action) => byType[action.type] || teas(action);
    for (const type of new Set(jobs.map((a) => a.type))) {
        const ofType = jobs.filter((a) => a.type === type);
        if (ofType.length < 2) continue;
        const mine = who.drinks?.[type] || [];
        const candidates = usableTeas(data, type).filter((hrid) => market.buy(hrid) !== null || mine.includes(hrid));
        let best = null;
        for (const setup of teaSetups(data, type, who.slots?.[type] ?? 3, candidates)) {
            if (!ofType.every((a) => unlockLevel(a, who, data, setup) <= (who.levels?.[a.levelRequirement.skillHrid] ?? 1))) continue;
            const r = run((action) => (action.type === type ? setup : chosen(action)));
            const same = (list) => list.length === setup.length && list.every((hrid) => setup.includes(hrid));
            if (r.tree.rows.some((row) => row.choice === "make" && row.actions > 0 && row.cost.make.action.type === type && !same(row.cost.make.teas || []))) continue;
            if (!best || r.total < best.total - 1e-6) best = { setup, total: r.total };
        }
        if (best) byType[type] = best.setup;
    }
    const total = Object.keys(byType).length ? run(chosen).total : base.total;
    return { byType, teas: chosen, total, base: base.total, cost: total - base.total };
}
