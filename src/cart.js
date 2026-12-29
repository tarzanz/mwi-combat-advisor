// 🛒 The shopping cart: what to buy, item by item (+level apart), in the order
// you go through it on the marketplace. Pure state – cart-ui.js shows it, fills
// the game's buy windows from it and counts what your buy orders fill.
//
// A cart is { items: { key: entry } } with key "itemHrid::level" and entry
// { itemHrid, level, quantity (still to buy), bought (since it went in), order, at, deleted? }.
// Every change stamps the entry's at, so two devices merge entry by entry
// (the later change wins) through the Pi; a removed entry stays as a tombstone
// for a while so the removal reaches the other devices too.

export const MAX_ITEMS = 300;
const TOMBSTONE_MS = 30 * 24 * 3600 * 1000;

export const cartKey = (itemHrid, level = 0) => `${itemHrid}::${Number(level) || 0}`;
export const emptyCart = () => ({ items: {} });

const live = (entry) => !!entry && !entry.deleted && entry.quantity > 0;

// What is left to buy, in cart order.
export function cartItems(cart) {
    return Object.entries(cart?.items || {})
        .filter(([, e]) => live(e))
        .sort(([ka, a], [kb, b]) => a.order - b.order || (ka < kb ? -1 : 1))
        .map(([key, e]) => ({ key, ...e }));
}

const nextOrder = (cart) => Object.values(cart.items).reduce((max, e) => (live(e) ? Math.max(max, e.order || 0) : max), 0) + 1;

// Adds items: [{ hrid, quantity, enhancementLevel }]. Something already in the
// cart is topped up to the asked amount rather than added again, so pressing a
// button twice does not double the purchase. Returns { added, updated, present, failed }.
export function addItems(cart, items, now = Date.now()) {
    const outcome = { added: [], updated: [], present: [], failed: [] };
    for (const item of items || []) {
        const level = Number(item?.enhancementLevel) || 0;
        const label = { hrid: item?.hrid, enhancementLevel: level };
        const wanted = Math.ceil(Number(item?.quantity) || 0);
        if (typeof item?.hrid !== "string" || !item.hrid.startsWith("/items/") || !(wanted > 0)) {
            outcome.failed.push(label);
            continue;
        }
        const key = cartKey(item.hrid, level);
        const entry = cart.items[key];
        // A price: the Buy Listing price to fill in (a group's cheapest asks, say); a new one replaces it.
        const price = Number(item.price) > 0 ? Math.ceil(Number(item.price)) : null;
        if (live(entry)) {
            const priced = price !== null && price !== entry.price;
            // exact (a 🔨 plan's own count, with its price): a plan worked out again may want fewer.
            const set = item.exact && entry.price > 0 && entry.quantity !== wanted;
            if (entry.quantity >= wanted && !priced && !set) outcome.present.push(label);
            else {
                cart.items[key] = { ...entry, quantity: set ? wanted : Math.max(entry.quantity, wanted), ...(price !== null ? { price } : {}), at: now };
                outcome.updated.push(label);
            }
            continue;
        }
        if (Object.values(cart.items).filter(live).length >= MAX_ITEMS) {
            outcome.failed.push(label);
            continue;
        }
        cart.items[key] = { itemHrid: item.hrid, level, quantity: wanted, bought: 0, order: nextOrder(cart), ...(price !== null ? { price } : {}), at: now };
        outcome.added.push(label);
    }
    return outcome;
}

export function setQuantity(cart, key, quantity, now = Date.now()) {
    const entry = cart.items[key];
    if (!entry) return false;
    const q = Math.max(0, Math.round(Number(quantity) || 0));
    if (q === 0) return removeItem(cart, key, now);
    cart.items[key] = { ...entry, quantity: q, deleted: undefined, at: now };
    return true;
}

export function removeItem(cart, key, now = Date.now()) {
    const entry = cart.items[key];
    if (!entry) return false;
    cart.items[key] = { ...entry, quantity: 0, deleted: true, at: now };
    return true;
}

export function clearCart(cart, now = Date.now()) {
    for (const key of Object.keys(cart.items)) if (!cart.items[key].deleted) removeItem(cart, key, now);
}

// Moves an item one place up (-1) or down (+1) in the cart.
export function moveItem(cart, key, direction, now = Date.now()) {
    const list = cartItems(cart);
    const at = list.findIndex((e) => e.key === key);
    const other = list[at + direction];
    if (at < 0 || !other) return false;
    const mine = list[at];
    cart.items[mine.key] = { ...cart.items[mine.key], order: other.order, at: now };
    cart.items[other.key] = { ...cart.items[other.key], order: mine.order, at: now };
    if (mine.order === other.order) cart.items[mine.key].order += direction;
    return true;
}

// The item after (step 1) or before (step -1) key in cart order, round the end;
// the first when key isn't in the cart.
export function stepFrom(cart, key, step = 1) {
    const list = cartItems(cart);
    if (!list.length) return null;
    const at = list.findIndex((e) => e.key === key);
    if (at < 0) return list[0].key;
    return list[(at + step + list.length) % list.length].key;
}

// What your buy orders filled while the page watched counts as bought.
// listings: the game's orders – a full list (on login) is only seen, not
// counted: what filled meanwhile may be older than the cart, or counted on
// another device already –, or the changed ones as they come; seen:
// { orderId: filled } as returned last time.
// Returns { seen, bought: [{ key, quantity, done }] } and takes it off the cart.
export function noteFills(cart, listings, seen = {}, { full = false, now = Date.now() } = {}) {
    const next = { ...seen };
    const bought = new Map();
    for (const listing of listings || []) {
        if (!listing || listing.isSell || listing.id === undefined || listing.id === null) continue;
        const id = String(listing.id);
        const filled = Number(listing.filledQuantity) || 0;
        const before = next[id];
        next[id] = Math.max(filled, before ?? 0);
        if (full) continue;
        const delta = filled - (before ?? 0);
        if (!(delta > 0)) continue;
        const key = cartKey(listing.itemHrid, listing.enhancementLevel);
        if (!live(cart.items[key])) continue;
        bought.set(key, (bought.get(key) || 0) + delta);
    }
    const out = [];
    for (const [key, quantity] of bought) {
        const entry = cart.items[key];
        const left = Math.max(0, entry.quantity - quantity);
        cart.items[key] = { ...entry, quantity: left, bought: (entry.bought || 0) + quantity, at: now, ...(left ? {} : { deleted: true }) };
        out.push({ key, quantity, done: left === 0 });
    }
    // Orders long gone needn't be remembered: keep the last 200.
    const ids = Object.keys(next);
    if (ids.length > 200) for (const id of ids.slice(0, ids.length - 200)) delete next[id];
    return { seen: next, bought: out };
}

const validEntry = (key, e) =>
    e && typeof e === "object" && typeof e.itemHrid === "string" && e.itemHrid.startsWith("/items/") && e.itemHrid.length <= 100
    && key === cartKey(e.itemHrid, e.level) && Number.isFinite(e.quantity) && e.quantity >= 0 && Number.isFinite(e.at) && Number.isFinite(e.order ?? 0);

// Two carts entry by entry: the later change wins. Old tombstones are dropped.
export function mergeCarts(a, b, now = Date.now()) {
    const items = {};
    for (const cart of [a, b]) {
        for (const [key, e] of Object.entries(cart?.items || {})) {
            if (!validEntry(key, e)) continue;
            if (!items[key] || e.at > items[key].at) items[key] = { itemHrid: e.itemHrid, level: Number(e.level) || 0, quantity: Math.round(e.quantity), bought: Number(e.bought) || 0, order: Number(e.order) || 0, ...(Number(e.price) > 0 ? { price: Math.ceil(Number(e.price)) } : {}), at: e.at, ...(e.deleted ? { deleted: true } : {}) };
        }
    }
    for (const [key, e] of Object.entries(items)) if (!live(e) && now - e.at > TOMBSTONE_MS) delete items[key];
    return { items };
}

// The cost at the cheapest asks: { total, priced, unpriced }.
export function cartCost(cart, askOf) {
    let total = 0;
    let unpriced = 0;
    let priced = 0;
    for (const e of cartItems(cart)) {
        const ask = askOf(e.itemHrid, e.level);
        if (ask > 0) {
            total += ask * e.quantity;
            priced++;
        } else unpriced++;
    }
    return { total, priced, unpriced };
}
