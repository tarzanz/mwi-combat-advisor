// What a stack in the inventory is worth and the order to show them in, most
// first (pure; inventory-sort.js draws it). Like MWITools' inventory sort:
// by the bids (what selling now gives) or the asks (what buying it again costs).

export const SORT_MODES = ["bid", "ask", "off"];
const COIN = "/items/coin";

// A unit's worth. bid: the best bid at its +level (else at +0, for an enhanced
// one nobody bids on), or the vendor's price when that is more. ask: the lowest
// ask at its +level (or the vendor's price when more), else as bid.
export function unitWorth(itemHrid, level, mode, { entryOf, vendorOf }) {
    if (itemHrid === COIN) return 1;
    const entry = entryOf(itemHrid, level) || null;
    const vendor = Number(vendorOf(itemHrid)) || 0;
    if (mode === "ask" && entry?.a > 0) return Math.max(entry.a, vendor);
    const bid = entry?.b > 0 ? entry.b : level ? Math.max(0, Number(entryOf(itemHrid, 0)?.b) || 0) : 0;
    return Math.max(bid, vendor);
}

// The rank of each row ({ value, favorite }, in the game's order): favourites
// first (as the game keeps them), then the most worth, ties as the game had them.
export function sortRanks(rows) {
    const order = rows.map((row, index) => ({ index, value: Number(row.value) || 0, favorite: !!row.favorite }));
    order.sort((a, b) => Number(b.favorite) - Number(a.favorite) || b.value - a.value || a.index - b.index);
    const ranks = new Array(rows.length);
    order.forEach((row, rank) => (ranks[row.index] = rank));
    return ranks;
}

// The inventory's stacks: "hrid::level" -> count (items elsewhere, worn or listed, aren't in it).
export function inventoryCounts(items) {
    const counts = new Map();
    for (const i of items || []) {
        if (i?.itemLocationHrid !== "/item_locations/inventory" || !(i.count > 0)) continue;
        const key = `${i.itemHrid}::${Number(i.enhancementLevel) || 0}`;
        counts.set(key, (counts.get(key) || 0) + i.count);
    }
    return counts;
}

// What the whole inventory is worth.
export function inventoryWorth(counts, mode, prices) {
    let total = 0;
    for (const [key, count] of counts) {
        const [hrid, level] = key.split("::");
        total += unitWorth(hrid, Number(level) || 0, mode, prices) * count;
    }
    return Math.round(total);
}
