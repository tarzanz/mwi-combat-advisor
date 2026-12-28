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

// ----- the charts' numbers ------------------------------------------------------

// The combat skills (the rest are skilling), for the skills chart's filter.
export const COMBAT_SKILLS = ["stamina", "intelligence", "attack", "defense", "melee", "ranged", "magic"];

// A level with decimals from the game's XP table (table[level] = the XP it starts at):
// 96.4 is level 96 and 40% of the way to 97. Without a table, the level as it is.
export function fractionalLevel(table, xp, level = 0) {
    if (!Array.isArray(table) || table.length < 3 || !Number.isFinite(xp)) return level;
    let lo = 1;
    let hi = table.length - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (table[mid] <= xp) lo = mid;
        else hi = mid - 1;
    }
    if (lo >= table.length - 1) return lo;
    return lo + (xp - table[lo]) / Math.max(1, table[lo + 1] - table[lo]);
}

// How fast a skill goes while it is trained: the XP an hour of its last job, read from the points –
// a range's XP a day also counts the hours spent on other things. The newest stretch between two
// points at half the best pace of the last two weeks or more (a few XP on the side, from a
// Labyrinth room, isn't a job), and of the stretches in a row there the fastest: those at the
// ends hold only part of the job. { perHour, at (when it ended) } or null.
const PACE_DAYS = 14;
const PACE_MIN_MS = 20 * 60 * 1000;
export function lastPace(points, skill) {
    const list = [];
    for (let i = 1; i < (points || []).length; i++) {
        const xp = points[i].xp[skill] - points[i - 1].xp[skill];
        const ms = points[i].at - points[i - 1].at;
        if (ms >= PACE_MIN_MS) list.push({ at: points[i].at, perHour: xp > 0 ? (xp / ms) * HOUR : 0 });
    }
    const since = points?.length ? points[points.length - 1].at - PACE_DAYS * DAY : 0;
    const recent = list.filter((s) => s.at >= since);
    const from = recent.some((s) => s.perHour > 0) ? recent : list;
    const floor = Math.max(0, ...from.map((s) => s.perHour)) / 2;
    if (!(floor > 0)) return null;
    let i = from.length - 1;
    while (from[i].perHour < floor) i--;
    const at = from[i].at;
    let perHour = 0;
    for (; i >= 0 && from[i].perHour >= floor; i--) perHour = Math.max(perHour, from[i].perHour);
    return { perHour, at };
}

// Each skill over a list of points: { skill, level, frac (the way to the next level, null without the table), gain (levels with decimals in the range),
// xp, perDay, pace (lastPace), nextIn (ms of training to the next level at that pace, null when it isn't known) },
// most levels gained first. all: every point there is, for the pace of a skill the range doesn't hold.
export function skillProgress(points, table, all = points) {
    if (!points?.length) return [];
    const from = points[0];
    const to = points[points.length - 1];
    const days = Math.max((to.at - from.at) / DAY, 0);
    return Object.keys(to.lv)
        .map((skill) => {
            const now = fractionalLevel(table, to.xp[skill], to.lv[skill]);
            const start = fractionalLevel(table, from.xp[skill] ?? to.xp[skill], from.lv[skill] ?? to.lv[skill]);
            const xp = (to.xp[skill] || 0) - (from.xp[skill] ?? to.xp[skill] ?? 0);
            const perDay = days > 0 ? xp / days : 0;
            const next = Array.isArray(table) ? table[to.lv[skill] + 1] : undefined;
            const pace = lastPace(all, skill);
            const nextIn = pace && Number.isFinite(next) ? Math.max(0, ((next - to.xp[skill]) / pace.perHour) * HOUR) : null;
            return { skill, level: to.lv[skill], frac: Array.isArray(table) ? now - Math.floor(now) : null, gain: now - start, xp, perDay, pace, nextIn };
        })
        .sort((x, y) => y.gain - x.gain || y.level - x.level);
}

// The level-ups between points, newest day first: [{ day: start of the day (local), ups: [{ skill, from, to }] }].
export function levelUps(points) {
    const byDay = new Map();
    for (let i = 1; i < (points || []).length; i++) {
        const before = points[i - 1].lv;
        const after = points[i].lv;
        const d = new Date(points[i].at);
        const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
        for (const skill of Object.keys(after)) {
            if (!(after[skill] > (before[skill] ?? after[skill]))) continue;
            if (!byDay.has(day)) byDay.set(day, new Map());
            const ups = byDay.get(day);
            const seen = ups.get(skill);
            ups.set(skill, { skill, from: seen ? seen.from : before[skill] + 1, to: after[skill] });
        }
    }
    return [...byDay.entries()].sort((a, b) => b[0] - a[0]).map(([day, ups]) => ({ day, ups: [...ups.values()] }));
}

// Price gaps: where what you own falls more than 12% and is back within 5% inside a day – an item
// valued far too low for a while (its bid gone), not something you lost. { ats: Set of the points'
// times, stretches: [[from, to]] }.
export function priceGaps(points) {
    const ats = new Set();
    const stretches = [];
    if (!points?.length) return { ats, stretches };
    let ref = worth(points[0]);
    for (let i = 1; i < points.length; i++) {
        const value = worth(points[i]);
        if (value < ref * 0.88) {
            let j = i + 1;
            while (j < points.length && points[j].at - points[i].at < DAY && worth(points[j]) < ref * 0.95) j++;
            if (j < points.length && points[j].at - points[i].at < DAY) {
                stretches.push([points[i].at, points[j - 1].at]);
                for (let k = i; k < j; k++) ats.add(points[k].at);
                i = j - 1;
                continue;
            }
        }
        ref = value;
    }
    return { ats, stretches };
}
