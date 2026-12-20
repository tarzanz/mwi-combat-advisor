// 🧮 Tiers: one kind of item (Melee Charm, Brush, …) in every tier the game has
// (Trainee … Grandmaster, Cheese … Holy), at each +level, priced – so a better
// +level of a cheaper tier can be weighed against a dearer tier at a lower one.
// What an item gives at +N is the game's: base + enhancement bonus × the
// game's multiplier for +N (enhancementLevelTotalBonusMultiplierTable). Pure:
// the prices come in as a function.

// The game's tier ladders: the first word of an item's name.
export const LADDERS = [
    ["Trainee", "Basic", "Advanced", "Expert", "Master", "Grandmaster"],
    ["Cheese", "Verdant", "Azure", "Burble", "Crimson", "Rainbow", "Holy", "Celestial"],
    ["Wooden", "Birch", "Cedar", "Purpleheart", "Ginkgo", "Redwood", "Arcane"],
    ["Rough", "Reptile", "Gobo", "Beast", "Umbral"],
    ["Cotton", "Linen", "Bamboo", "Silk", "Radiant"],
    ["Small", "Medium", "Large", "Giant"],
];
const LADDER_OF = new Map(LADDERS.flatMap((ladder, i) => ladder.map((word) => [word, i])));

// The kind an equipment item is: its slot, its ladder and its name without the tier word
// ("Advanced Melee Charm" → "Melee Charm"); null for an item outside the ladders (Vision Helmet).
export function familyKey(item) {
    const type = item?.equipmentDetail?.type;
    const words = String(item?.name || "").trim().split(/\s+/);
    if (!type || words.length < 2 || !LADDER_OF.has(words[0])) return null;
    return `${type}|${LADDER_OF.get(words[0])}|${words.slice(1).join(" ")}`;
}

// The stats a +level adds to: { key: { base, bonus } } (numbers only, from combat and non-combat).
export function enhancedStats(item) {
    const e = item?.equipmentDetail || {};
    const out = {};
    for (const [stats, bonuses] of [
        [e.combatStats, e.combatEnhancementBonuses],
        [e.noncombatStats, e.noncombatEnhancementBonuses],
    ]) {
        for (const [key, bonus] of Object.entries(bonuses || {})) {
            if (!(Number(bonus) > 0)) continue;
            const base = Number(stats?.[key]);
            out[key] = { base: Number.isFinite(base) ? base : 0, bonus: Number(bonus) };
        }
    }
    return out;
}

// Every kind with at least two tiers that can be enhanced: key -> { key, name, type, tiers: [item…] by item level }.
export function itemFamilies(data) {
    const byKey = new Map();
    for (const item of Object.values(data?.itemDetailMap || {})) {
        const key = familyKey(item);
        if (!key || !item.enhancementCosts?.length || !Object.keys(enhancedStats(item)).length) continue;
        if (!byKey.has(key)) byKey.set(key, { key, name: key.split("|")[2], type: item.equipmentDetail.type, tiers: [] });
        byKey.get(key).tiers.push(item);
    }
    const out = new Map();
    for (const [key, f] of byKey) {
        if (f.tiers.length < 2) continue;
        const ladder = LADDERS[LADDER_OF.get(tierName(f.tiers[0]))];
        f.tiers.sort((a, b) => ladder.indexOf(tierName(a)) - ladder.indexOf(tierName(b)));
        f.range = `${tierName(f.tiers[0])}–${tierName(f.tiers[f.tiers.length - 1])}`;
        out.set(key, f);
    }
    return out;
}

// The family's stats a +level adds to, the most shared first: [key…].
export function familyStats(family) {
    const count = new Map();
    for (const item of family.tiers) for (const key of Object.keys(enhancedStats(item))) count.set(key, (count.get(key) || 0) + 1);
    return [...count.keys()].sort((a, b) => count.get(b) - count.get(a));
}

// What the item gives of stat at +level.
export function statAt(item, stat, level, multipliers) {
    const s = enhancedStats(item)[stat];
    if (!s) return 0;
    return s.base + s.bonus * (Number(multipliers?.[level]) || 0);
}

// The tier's word: "Advanced Melee Charm" → "Advanced".
export const tierName = (item) => String(item?.name || "").trim().split(/\s+/)[0];

// The +levels to show: +0, every +level anyone sells of any tier, and what you
// have (extra); none sold above +0 → +1 … +5 (enhanced yourself).
export function familyLevels(family, hasAsk, extra = [], max = 20) {
    const levels = new Set([0, ...extra.filter((l) => l >= 0 && l <= max)]);
    for (const item of family.tiers) for (let level = 1; level <= max; level++) if (hasAsk(item.hrid, level)) levels.add(level);
    if (levels.size === 1) for (let level = 1; level <= 5; level++) levels.add(level);
    return [...levels].sort((a, b) => a - b);
}

const EPS = 1e-9;
const atLeast = (a, b) => a >= b - EPS * Math.max(1, Math.abs(b));

// The matrix: cells[tier][column] = { hrid, level, stat, price, over } where price is
// price(hrid, level) (null: no price), over = its cost over the cheapest cell that gives at
// least as much (1: nothing gives as much for less – the frontier). Returns { cells, levels }.
export function tierMatrix(family, { stat, levels, multipliers, price }) {
    const cells = family.tiers.map((item) =>
        levels.map((level) => {
            const p = price(item.hrid, level);
            return { hrid: item.hrid, level, stat: statAt(item, stat, level, multipliers), price: p && Number.isFinite(p.cost) && p.cost > 0 ? p : null, over: null };
        }),
    );
    const priced = cells.flat().filter((c) => c.price);
    for (const c of priced) {
        let cheapest = Infinity;
        for (const o of priced) if (atLeast(o.stat, c.stat) && o.price.cost < cheapest) cheapest = o.price.cost;
        c.over = c.price.cost / cheapest;
    }
    return { cells, levels };
}

export const onFrontier = (cell) => !!cell?.price && cell.over <= 1 + 1e-9;

// For a picked cell: the cheapest cell overall that gives at least as much (null when it is itself),
// and in each other tier the cheapest cell that does: [{ tier index, cell | null }].
export function sameOrMore(matrix, pick) {
    const all = matrix.cells.flat().filter((c) => c.price);
    let best = null;
    for (const c of all) if (c !== pick && atLeast(c.stat, pick.stat) && (!best || c.price.cost < best.price.cost)) best = c;
    const cheaper = best && (!pick.price || best.price.cost < pick.price.cost) ? best : null;
    const byTier = matrix.cells.map((row, tier) => {
        let found = null;
        for (const c of row) if (c.price && c !== pick && atLeast(c.stat, pick.stat) && (!found || c.price.cost < found.price.cost)) found = c;
        return { tier, cell: found };
    });
    return { cheaper, byTier };
}

// A stat by its key: "meleeExperience" → "Melee Experience".
export const statLabel = (key) =>
    String(key)
        .replace(/([a-z])([A-Z])/g, "$1 $2")
        .replace(/^./, (c) => c.toUpperCase());

// Fractions as percent (0.035 → "3.5%"), the rest as numbers ("12.4").
export function statText(value, percent) {
    if (!percent) return (Math.round(value * 10) / 10).toLocaleString("en-US");
    const p = value * 100;
    return `${p < 10 ? (Math.round(p * 100) / 100).toString() : (Math.round(p * 10) / 10).toString()}%`;
}
// A stat is a fraction when every tier's top value stays under 3.
export const isPercent = (family, stat, multipliers) => family.tiers.every((item) => statAt(item, stat, 20, multipliers) < 3);
