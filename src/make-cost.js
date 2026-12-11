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

import { evaluateAction, skillingActions } from "./skilling.js";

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

// costs(itemHrid) -> {
//   itemHrid, ask (null: nobody sells it),
//   make: null | { action, gather, unitCost – coins a unit counting your time, cash – coins a unit
//          (materials bought, teas, less the action's other drops), hours a unit (the parts made too),
//          ownHours, perAction – units an action, xp { skillHrid: xp a unit },
//          inputs [{ itemHrid, count a unit, made }] },
//   locked: null | { skillHrid, level } – the best recipe your level doesn't reach yet,
//   choice "make" | "buy" | null (neither), cost – the chosen one's coins a unit, time counted,
//   gain – ask − make.unitCost (what making saves a unit; < 0: buying is cheaper) }
// options: timeValue (coins an hour of your time), policy(itemHrid) -> "auto" | "make" | "buy",
// teas(action) -> the teas it runs with (default: your slots for its skill).
export function makeCosts(who, data, market, { timeValue = 0, policy = () => "auto", teas = (action) => who.drinks?.[action.type] || [] } = {}) {
    const sources = makeSources(data);
    const runs = new Map();
    const run = (action) => {
        if (!runs.has(action.hrid)) runs.set(action.hrid, evaluateAction(action, who, data, market, teas(action)));
        return runs.get(action.hrid);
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
                const required = action.levelRequirement;
                if ((who.levels?.[required.skillHrid] ?? 1) < required.level) {
                    if (!locked || required.level < locked.level) locked = { skillHrid: required.skillHrid, level: required.level, action };
                    continue;
                }
                const option = makeOption(action, itemHrid);
                if (option && (!make || option.unitCost < make.unitCost)) make = option;
            }
        }
        if (make) locked = null;
        let choice = null;
        if (make && (wanted === "make" || ask === null || make.unitCost < ask)) choice = "make";
        else if (ask !== null) choice = "buy";
        const result = {
            itemHrid,
            ask,
            make,
            locked,
            choice,
            cost: choice === "make" ? make.unitCost : choice === "buy" ? ask : null,
            gain: make && ask !== null ? ask - make.unitCost : null,
        };
        inProgress.delete(itemHrid);
        memo.set(itemHrid, result);
        return result;
    };

    // One unit made by this action: the action's materials at their own best choice.
    const makeOption = (action, itemHrid) => {
        const r = run(action);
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
            unitCost += part.cost * input.count;
            cash += (made ? part.make.cash : part.ask) * input.count;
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
    return { itemHrid, ask: c.ask, make: c.make, locked: c.locked, worth: !!c.make && (c.ask === null || c.make.unitCost < c.ask), gain: c.gain };
}

// The tree of a plan: demand of items (Map hrid -> count), followed down
// through what is made, with what you have used first. costs as makeCosts.
// Returns { rows: [{ itemHrid, depth, need, have, short, choice, actions,
// cost }], buy: Map hrid -> count, hours, cash, xp {skill: xp}, unpriced: [hrid] }.
// The rows are in tree order (each made item followed by its parts); an item
// in more than one place is listed once, where it is first needed, with the
// total. have(hrid) – what you hold.
export function planTree(costs, demand, have = () => 0) {
    // Consumers first, so each item knows its total before it is made.
    const order = [];
    const seen = new Set();
    const depth = new Map();
    const visit = (hrid, d) => {
        if (!depth.has(hrid) || depth.get(hrid) > d) depth.set(hrid, d);
        if (seen.has(hrid)) return;
        seen.add(hrid);
        const c = costs(hrid);
        if (c.choice === "make") for (const input of c.make.inputs) visit(input.itemHrid, d + 1);
        order.push(hrid);
    };
    for (const hrid of demand.keys()) visit(hrid, 0);
    const wanted = new Map(demand);
    const add = (hrid, n) => wanted.set(hrid, (wanted.get(hrid) || 0) + n);
    const rows = new Map();
    const buy = new Map();
    const xp = {};
    let hours = 0;
    let cash = 0;
    const unpriced = [];
    for (const hrid of [...order].reverse()) {
        const c = costs(hrid);
        const need = wanted.get(hrid) || 0;
        const held = hrid === COIN ? 0 : Math.max(0, have(hrid) || 0);
        const short = Math.max(0, need - held);
        const row = { itemHrid: hrid, depth: depth.get(hrid) || 0, need, have: held, short, choice: c.choice, cost: c };
        if (c.choice === "make") {
            const m = c.make;
            row.actions = Math.ceil(short / m.perAction - 1e-9);
            const units = row.actions * m.perAction;
            for (const input of m.inputs) add(input.itemHrid, input.count * units);
            const own = row.actions / m.actionsPerHour;
            hours += own;
            row.hours = own;
            const skill = m.action.levelRequirement.skillHrid;
            // The action's own XP and teas less other drops; the parts count theirs in their own rows.
            xp[skill] = (xp[skill] || 0) + m.actionXp * row.actions;
            cash += m.ownCashPerAction * row.actions;
        } else if (short > 0) {
            if (c.ask === null && hrid !== COIN) unpriced.push(hrid);
            buy.set(hrid, short);
            cash += short * (c.ask || 0);
        }
        rows.set(hrid, row);
    }
    // Tree order: depth-first from the demand.
    const listed = [];
    const placed = new Set();
    const walk = (hrid) => {
        if (placed.has(hrid)) return;
        placed.add(hrid);
        listed.push(rows.get(hrid));
        const c = costs(hrid);
        if (c.choice === "make") for (const input of c.make.inputs) walk(input.itemHrid);
    };
    for (const hrid of demand.keys()) walk(hrid);
    return { rows: listed, buy, hours, cash, xp, unpriced };
}
