// 📊 Progress: how your levels and what you own grow over time. Pure – the
// points are taken by progress-ui.js (an hour apart while the game is open)
// and kept on the Pi (pi/progress-store.mjs) and, the last ones, in the browser.
//
// A point: { at, lv: { skill: level }, xp: { skill: experience }, w: { coins,
// inv, eq, list } } – skills by their short name (attack, milking …), worth in
// coins at the best bid (what selling now would give; the vendor's price where
// that is more or nobody bids), split into coins, the inventory, what you wear
// and what your market orders hold. The bid is the usual one from the price
// history (usualBid), not the bid of that very minute: an expensive +N item
// whose bid is gone for a few hours would otherwise fall to the +0 bid and take
// hundreds of millions with it.

export const HOUR = 3600 * 1000;
export const DAY = 24 * HOUR;
export const POINT_EVERY_MS = HOUR;
const MAX_SKILLS = 40;
const COIN = "/items/coin";
const INVENTORY = "/item_locations/inventory";

const short = (hrid) => String(hrid || "").split("/").pop();

const medianOf = (values) => {
    const list = [...values].sort((a, b) => a - b);
    const mid = list.length >> 1;
    return list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2;
};

// The usual best bid of an item from its hours in the price history (the Pi's,
// merged into the browser's; recentHours over a week: [{ hour, b }], NaN where
// nobody bid): the median of the week's bids, else the bid now. A week keeps
// what you own steady – one hour's odd bid, or a day without one, hardly moves it.
export function usualBid(hours, current = 0) {
    const bids = (hours || []).map((h) => h.b).filter((b) => Number.isFinite(b) && b > 0);
    if (bids.length) return medianOf(bids);
    return current > 0 ? current : 0;
}

// What an item is worth a unit: the best bid at its +level (else at +0 for an
// enhanced one nobody bids on), or the vendor's price when that is more.
export function unitValue(itemHrid, level, { bidOf, vendorOf }) {
    if (itemHrid === COIN) return 1;
    // The market file says -1 where nobody bids: that is no bid, so an enhanced item falls back to +0's.
    const own = bidOf(itemHrid, level);
    const bid = own > 0 ? own : level ? bidOf(itemHrid, 0) : 0;
    return Math.max(bid > 0 ? bid : 0, vendorOf(itemHrid) || 0);
}

// A point from the game's character data: skills, items (every location) and market orders.
export function pointFrom({ skills = [], items = [], listings = [], now = Date.now(), bidOf, vendorOf }) {
    const lv = {};
    const xp = {};
    for (const s of skills) {
        const name = short(s.skillHrid);
        if (!name || name === "total_level") continue;
        lv[name] = Number(s.level) || 0;
        xp[name] = Math.round(Number(s.experience) || 0);
    }
    const w = { coins: 0, inv: 0, eq: 0, list: 0 };
    const value = (hrid, level, count) => unitValue(hrid, level, { bidOf, vendorOf }) * count;
    for (const i of items) {
        const count = Number(i.count) || 0;
        if (!(count > 0)) continue;
        if (i.itemHrid === COIN) w.coins += count;
        else if (i.itemLocationHrid === INVENTORY) w.inv += value(i.itemHrid, Number(i.enhancementLevel) || 0, count);
        else w.eq += value(i.itemHrid, Number(i.enhancementLevel) || 0, count);
    }
    for (const l of listings) {
        const left = Math.max(0, (Number(l.orderQuantity) || 0) - (Number(l.filledQuantity) || 0));
        const level = Number(l.enhancementLevel) || 0;
        // A sell order holds the items not sold yet; a buy order the coins not spent yet.
        if (l.isSell) w.list += value(l.itemHrid, level, left);
        else w.list += left * (Number(l.price) || 0);
        // What filled and waits to be collected.
        w.list += Number(l.unclaimedCoinCount) || 0;
        if (Number(l.unclaimedItemCount) > 0) w.list += value(l.itemHrid, level, Number(l.unclaimedItemCount));
    }
    for (const k of Object.keys(w)) w[k] = Math.round(w[k]);
    return { at: now, lv, xp, w };
}

export const totalLevel = (p) => Object.values(p?.lv || {}).reduce((a, b) => a + b, 0);
export const worth = (p) => (p?.w ? p.w.coins + p.w.inv + p.w.eq + p.w.list : 0);

const isCount = (v) => Number.isFinite(v) && v >= 0 && v < 1e15;
export function validPoint(p) {
    if (!p || typeof p !== "object" || !Number.isFinite(p.at) || !p.lv || !p.xp || !p.w) return false;
    const skills = Object.keys(p.lv);
    if (!skills.length || skills.length > MAX_SKILLS || !skills.every((k) => /^[a-z_]{1,40}$/.test(k) && isCount(p.lv[k]) && isCount(p.xp[k] ?? 0))) return false;
    return ["coins", "inv", "eq", "list"].every((k) => isCount(p.w[k]));
}

// Kept compact: after the first, a point holds only the skills whose level or
// XP changed since the point before it (d: 1); a skill that hasn't moved for
// weeks isn't written again. expandPoints carries the rest forward, in the
// order the points were written.
export function compactPoints(points) {
    let prev = null;
    return points.map((p) => {
        if (!prev) {
            prev = p;
            return { at: p.at, lv: { ...p.lv }, xp: { ...p.xp }, w: p.w };
        }
        const lv = {};
        const xp = {};
        for (const k of Object.keys(p.lv)) if (p.lv[k] !== prev.lv[k]) lv[k] = p.lv[k];
        for (const k of Object.keys(p.xp)) if (p.xp[k] !== prev.xp[k]) xp[k] = p.xp[k];
        prev = p;
        return { at: p.at, d: 1, lv, xp, w: p.w };
    });
}
export const compactPoint = (p, prev) => (prev ? compactPoints([prev, p])[1] : compactPoints([p])[0]);
export function expandPoints(list) {
    let prev = null;
    const out = [];
    for (const c of list || []) {
        if (!c || typeof c !== "object" || !c.lv || !c.xp) continue;
        const full = c.d && prev ? { at: c.at, lv: { ...prev.lv, ...c.lv }, xp: { ...prev.xp, ...c.xp }, w: c.w } : { at: c.at, lv: { ...c.lv }, xp: { ...c.xp }, w: c.w };
        prev = full;
        out.push(full);
    }
    return out;
}

// Points taken from what a device had while cut off from the game (another
// device logged in, a phone asleep) are behind: XP never goes down, so a point
// with less XP in some skill than a point before it is dropped.
export function dropStale(points) {
    const best = {};
    const out = [];
    for (const p of [...(points || [])].sort((a, b) => a.at - b.at)) {
        const behind = Object.entries(p.xp || {}).some(([skill, xp]) => Number.isFinite(xp) && xp < (best[skill] ?? -Infinity));
        if (behind) continue;
        for (const [skill, xp] of Object.entries(p.xp || {})) if (Number.isFinite(xp)) best[skill] = Math.max(best[skill] ?? -Infinity, xp);
        out.push(p);
    }
    return out;
}

// Fewer points the older they get (points behind the game dropped first): every hour's last for hourlyDays, then every day's last.
export function thinPoints(points, now = Date.now(), { hourlyDays = 14 } = {}) {
    const byKey = new Map();
    for (const p of dropStale(points)) {
        const key = now - p.at <= hourlyDays * DAY ? `h${Math.floor(p.at / HOUR)}` : `d${Math.floor(p.at / DAY)}`;
        byKey.set(key, p);
    }
    return [...byKey.values()].sort((a, b) => a.at - b.at);
}

// Two lists of points as one: each moment once.
export function mergePoints(a, b) {
    const byAt = new Map();
    for (const p of [...(a || []), ...(b || [])]) if (validPoint(p)) byAt.set(p.at, p);
    return [...byAt.values()].sort((x, y) => x.at - y.at);
}

// What changed between the first point at or after since and the last one:
// { from, to, worth: { now, change, parts: { key: { now, change } } }, total: { now, change },
//   skills: [{ skill, level, levels, xp, perDay }] (most XP gained first), days }. null without a point.
export function summarize(points, since = 0) {
    const list = (points || []).filter((p) => p.at >= since);
    if (!list.length) return null;
    const from = list[0];
    const to = list[list.length - 1];
    const days = Math.max((to.at - from.at) / DAY, 0);
    const parts = {};
    for (const k of ["coins", "inv", "eq", "list"]) parts[k] = { now: to.w[k], change: to.w[k] - from.w[k] };
    const skills = Object.keys(to.lv)
        .map((skill) => {
            const xp = (to.xp[skill] || 0) - (from.xp[skill] ?? to.xp[skill] ?? 0);
            return { skill, level: to.lv[skill], levels: to.lv[skill] - (from.lv[skill] ?? to.lv[skill]), xp, perDay: days > 0 ? xp / days : 0 };
        })
        .sort((x, y) => y.xp - x.xp || y.level - x.level);
    return { from, to, days, worth: { now: worth(to), change: worth(to) - worth(from), parts }, total: { now: totalLevel(to), change: totalLevel(to) - totalLevel(from) }, skills };
}

// Round axis steps: about count ticks from lo to hi.
// integer: whole steps only (levels).
export function niceTicks(lo, hi, count = 3, { integer = false } = {}) {
    if (!(hi > lo)) {
        const pad = Math.abs(lo) * 0.01 || 1;
        lo -= pad;
        hi += pad;
    }
    const raw = (hi - lo) / Math.max(1, count);
    const mag = 10 ** Math.floor(Math.log10(raw));
    const factors = integer ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
    const step = Math.max(integer ? 1 : 0, factors.map((f) => f * mag).find((s) => s >= raw) || 10 * mag);
    const start = Math.floor(lo / step) * step;
    const ticks = [];
    for (let v = start; v <= hi + step * 0.5; v += step) ticks.push(Math.round(v / step) * step);
    if (ticks[ticks.length - 1] < hi) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
}
