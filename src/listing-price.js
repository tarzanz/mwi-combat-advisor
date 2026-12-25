// Prices to offer when listing an item on the market: matching the best offer,
// just in front of the next wall in the order book, or the best price that
// sells within 1, 8 or 24 hours (buys, for a buy listing) – worked out from the
// order book, how the best offer moved in the week's hours (laid on today's) and
// how many buyers take an hour now. Pure:
// the window in the game is in listing-price-ui.js.

import { MIN_HOURS, SPIKE, median, quantile } from "./price-history.js";

// A price level holding at least this share of everything others have listed
// on that side (within the tradable range) is a wall worth stopping in front of.
export const WALL_SHARE = 0.2;

// Others' price levels on one side, best first: your own listings taken out,
// and only what lies within the tradable range.
export function otherLevels(levels, own = [], range = null, side = "sell") {
    const mine = new Map();
    for (const listing of own) mine.set(listing.price, (mine.get(listing.price) || 0) + listing.quantity);
    return levels
        .map((level) => ({ price: level.price, quantity: level.quantity - (mine.get(level.price) || 0) }))
        .filter((level) => level.quantity > 0 && (!range || (level.price >= range.min && level.price <= range.max)))
        .sort((a, b) => (side === "sell" ? a.price - b.price : b.price - a.price));
}

// The first level holding WALL_SHARE of all, with what lies in front of it.
export function findWall(levels) {
    const total = levels.reduce((sum, level) => sum + level.quantity, 0);
    let ahead = 0;
    for (const level of levels) {
        if (total > 0 && level.quantity >= WALL_SHARE * total) return { price: level.price, quantity: level.quantity, ahead, total };
        ahead += level.quantity;
    }
    return null;
}

// Where a price stands among others' levels: how many are offered at a better
// price (cheaper when selling, higher when buying) and how many at the same.
export function standing(price, levels, side = "sell") {
    let better = 0;
    let same = 0;
    for (const level of levels) {
        if (level.price === price) same += level.quantity;
        else if (side === "sell" ? level.price < price : level.price > price) better += level.quantity;
    }
    return { better, same };
}

// The horizons: by then, a CONFIDENCE chance that at least FILLED of the quantity has gone.
export const HORIZONS = [1, 8, 24];
export const CONFIDENCE = 0.75;
export const FILLED = 0.7;
// A past stretch of H hours counts when at least this share of its hours has prices…
export const COVERAGE = 0.5;
// …and a horizon needs at least this many such stretches to say anything.
export const MIN_WINDOWS = 12;
// Being first in line now sells at once only at a price buyers have paid lately:
// not above this quantile of the week's lowest asks (not below 1 − it of its best bids).
export const USUAL_TOP = 0.9;
// A stretch's weight halves for every HALF_LIFE hours it lies back: the market of the
// last two days counts most, the week's start still a little.
export const HALF_LIFE = 48;
// What is taken an hour now: the hours' mean with this half-life, against the week's
// mean – the stretches' trading is scaled by it (kept within VOLUME_SCALE and its inverse).
export const VOLUME_HALF_LIFE = 24;
export const VOLUME_SCALE = 3;
// Moves depend on where the offer stands: a stretch that started as far above
// (or below) its day's median as the offer is now counts fully, one a share
// SIMILAR further off about half as much (a Gaussian; SIMILAR_FLOOR keeps every
// stretch a little weight). A peak then isn't read as a new level.
export const SIMILAR = 0.02;
const SIMILAR_FLOOR = 0.05;
// Selling within BID_FROM hours or longer goes down to the best bid only when that is at most
// BID_DROP under the lowest ask: thinly traded items have their bid 5–15% down, and there the
// price is first in line instead (the bid is offered beside it).
export const BID_DROP = 0.02;
export const BID_FROM = 8;

// What one hour's trading took from one side, as a function of the hour's
// record. The file's v counts every trade of the hour; its average price p
// tells which side they hit – near the ask, buyers took sell listings; near the
// bid, sellers filled buy listings. Hours are capped as in soldPerDay.
function takenIn(hours, side) {
    const count = (r) => (Number.isFinite(r.v) ? r.v : 0);
    const cap = SPIKE * (median(hours.filter((r) => r.sold && count(r) > 0).map((r) => [count(r), 1])) ?? 0);
    return (r) => {
        if (!r?.sold) return 0;
        const askShare = r.a > r.b && Number.isFinite(r.p) ? Math.min(1, Math.max(0, (r.p - r.b) / (r.a - r.b))) : 0.5;
        return Math.min(count(r), cap) * (side === "sell" ? askShare : 1 - askShare);
    };
}

// How many an hour are taken from the sell listings (side "sell") or the buy
// listings ("buy"), from the week's hours: { hours, perHour, recent, scale },
// or null with too few hours. recent: the same with the newest hours counting
// most (VOLUME_HALF_LIFE); scale: recent / perHour, within VOLUME_SCALE.
export function takenPerHour(hours, side = "sell") {
    const sold = hours.filter((r) => r.sold);
    if (sold.length < MIN_HOURS) return null;
    const take = takenIn(sold, side);
    const newest = sold[sold.length - 1].hour;
    let taken = 0;
    let weighted = 0;
    let weights = 0;
    for (const r of sold) {
        const t = take(r);
        const w = 0.5 ** ((newest - r.hour) / VOLUME_HALF_LIFE);
        taken += t;
        weighted += w * t;
        weights += w;
    }
    const perHour = taken / sold.length;
    const recent = weighted / weights;
    const scale = perHour > 0 ? Math.min(VOLUME_SCALE, Math.max(1 / VOLUME_SCALE, recent / perHour)) : 1;
    return { hours: sold.length, perHour, recent, scale };
}

// The highest price (lowest, when buying) at which at least FILLED of
// `quantity` goes within `horizon` hours with a CONFIDENCE chance.
//
// The past is read as moves, not as prices: every past stretch of `horizon`
// hours says how others' best offer moved from where it stood at its start
// (+3% after two hours, −1% after five …), and those moves are laid on the
// best offer now – so a market that has fallen since is not priced at the
// week's old level. Newer stretches count more (HALF_LIFE). In a stretch a
// price is first in line in the hours others' moved offer is worse than it
// (level: half an hour), and it sells when those hours' trading – what was
// taken from that side then, times how much more or less is traded now than
// over the week (taken.scale) – covers FILLED of the quantity. A price better
// than everyone's now is first in line in the first hour too, if it is within
// the week's usual prices (USUAL_TOP).
//
// Never past the other side: a sell listing at or under the best bid fills
// those buy orders at once – at your price, not theirs – so the best bid
// (cross) is the floor (the best ask the ceiling, buying); at that price the
// orders there (crossLevels, best first, from the order book) are taken at
// once and the rest waits first in line.
//
// When no price makes it (too many for the trading, or a market running away)
// the answer is first in line – one step past the best offer – with slow: true
// and hoursAll, about how long all of it takes at the recent pace.
//
// hours: recentHours(…), oldest first; best: others' best offer now. Returns
// When only the best bid makes it and that is too far down (BID_DROP), it is first in line
// too: slow: true, why: "bid" and bid: { price, instant, off (−0.08: 8% under the ask) }.
// { price, under (one step past price), chance, windows, need (hours first in
// line it takes), instant (taken at once from the other side), slow, hoursAll }
// or { price: null, why }.
export function horizonPrice({ side, hours, horizon, quantity = 1, best = null, levels = [], range = null, taken = null, cross = null, crossLevels = [] }) {
    const sell = side === "sell";
    const key = sell ? "a" : "b";
    const better = (x, y) => (sell ? x < y : x > y); // x draws the other side's traders before y
    const need = FILLED * quantity;
    const perHour = taken?.perHour > 0 ? taken.perHour : 0;
    const scale = taken?.scale || 1;
    const hoursNeed = perHour ? need / (perHour * scale) : 0;
    if (!hours.length) return { price: null, why: "history", windows: 0 };
    const byHour = new Map(hours.map((r) => [r.hour, r]));
    const newest = hours[hours.length - 1].hour;
    // The offer now: others' best, else the newest hour's; a best far past
    // anything of the last day (one odd listing) counts as the day's extreme.
    const day = hours.filter((r) => newest - r.hour < 24 && r[key] > 0).map((r) => r[key]);
    let anchor = best > 0 ? best : [...hours].reverse().find((r) => r[key] > 0)?.[key];
    if (!(anchor > 0)) return { price: null, why: "history", windows: 0 };
    if (day.length) anchor = sell ? Math.min(anchor, Math.max(...day)) : Math.max(anchor, Math.min(...day));
    const take = takenIn(hours, side);
    // Where an offer stood against the median of the day before it (log share), null with too few hours.
    const dayMedian = (hour) => {
        const seen = [];
        for (let k = 1; k <= 24; k++) {
            const r = byHour.get(hour - k);
            if (r?.[key] > 0) seen.push([r[key], 1]);
        }
        return seen.length >= 8 ? median(seen) : null;
    };
    const standNow = (() => {
        const m = dayMedian(newest + 1);
        return m ? Math.log(anchor / m) : null;
    })();
    const likeNow = (r0) => {
        if (standNow === null) return 1;
        const m = dayMedian(r0.hour);
        if (!m) return 0.2;
        return Math.exp(-0.5 * ((Math.log(r0[key] / m) - standNow) / SIMILAR) ** 2) + SIMILAR_FLOOR;
    };
    // Each past stretch: its weight, and per hour [k, others' offer as a share of the start's, taken].
    const windows = [];
    for (const r0 of hours) {
        if (!(r0[key] > 0) || r0.hour + horizon > newest) continue;
        const path = [];
        for (let k = 1; k <= horizon; k++) {
            const r = byHour.get(r0.hour + k);
            if (r) path.push([k, r[key] > 0 ? r[key] / r0[key] : sell ? Infinity : 0, take(r) * scale]);
        }
        if (path.length >= Math.max(1, COVERAGE * horizon)) windows.push({ w: 0.5 ** ((newest - r0.hour) / HALF_LIFE) * likeNow(r0), path, stretch: horizon / path.length });
    }
    if (windows.length < MIN_WINDOWS) return { price: null, why: "history", windows: windows.length };
    const total = windows.reduce((sum, x) => sum + x.w, 0);
    const inRange = (price) => !range || (price >= range.min && price <= range.max);
    // The other side: reaching it trades at once (at your price), so no price past its best.
    const crossing = (price) => cross > 0 && (sell ? price <= cross : price >= cross);
    const allowed = (price) => price > 0 && inRange(price) && !(cross > 0 && (sell ? price < cross : price > cross));
    // One step, as far as the known prices tell it: their smallest gap.
    const known = [...new Set([...hours.map((r) => r[key]), ...levels.map((level) => level.price), anchor].filter((p) => p > 0))].sort((x, y) => x - y);
    const gap = Math.min(...known.slice(1).map((price, i) => price - known[i]));
    const past = Number.isFinite(gap) ? (sell ? anchor - gap : anchor + gap) : anchor;
    // Candidates: the prices seen and listed, the offer now moved as the stretches moved, the other side's best.
    const prices = new Set(known);
    // A moved offer goes to the nearest price seen on the safe side (those are prices the game takes) when one is within 1%.
    const snap = (v) => {
        let found = null;
        for (const p of known) if (sell ? p <= v : p >= v) found = sell ? p : (found ?? p);
        return found !== null && Math.abs(found / v - 1) <= 0.01 ? found : Math.round(v);
    };
    for (const x of windows) for (const [, rel] of x.path) if (Number.isFinite(rel) && rel > 0) prices.add(snap(anchor * rel));
    if (cross > 0) prices.add(cross);
    const candidates = [...prices].filter((price) => allowed(price) && (sell ? price <= anchor * 1.5 : price >= anchor / 1.5)).map((price) => ({ price, under: false }));
    if (allowed(past) && better(past, anchor)) candidates.push({ price: anchor, under: true, at: past });
    const value = (c) => c.at ?? c.price;
    candidates.sort((x, y) => (sell ? value(y) - value(x) : value(x) - value(y)));
    const top = quantile(hours.map((r) => [r[key], 1]), sell ? USUAL_TOP : 1 - USUAL_TOP);
    const usual = (price) => top === null || !better(top, price);
    const instantAt = (price) => (crossing(price) ? crossLevels.filter((level) => (sell ? level.price >= price : level.price <= price)).reduce((sum, level) => sum + level.quantity, 0) : 0);
    const chanceOf = (c) => {
        const price = value(c);
        const firstNow = crossing(price) || (better(price, anchor) && usual(price));
        const instant = Math.min(quantity, instantAt(price));
        // Others' listings in front of this price in the book now: what is taken goes to them first.
        const ahead = levels.reduce((sum, level) => sum + (better(level.price, price) ? level.quantity : level.price === price ? level.quantity / 2 : 0), 0);
        let ok = 0;
        for (const x of windows) {
            let sold = 0;
            let gone = 0;
            for (const [k, rel, t] of x.path) {
                const other = anchor * rel;
                const front = firstNow && k === 1 ? 1 : better(other, price) ? 0 : Math.abs(other - price) <= 1e-9 * price ? 0.5 : 1;
                const free = Math.max(0, Math.min(t, gone + t - ahead));
                gone += t;
                sold += front * free;
            }
            // Without trading numbers any hour first in line counts, as before.
            const goes = perHour ? instant + sold * x.stretch >= need : instant >= need || sold > 0 || (firstNow && x.path.length > 0);
            if (goes) ok += x.w;
        }
        return { chance: ok / total, instant };
    };
    let bid = null;
    for (const c of candidates) {
        const { chance, instant } = chanceOf(c);
        if (chance >= CONFIDENCE && sell && horizon >= BID_FROM && crossing(value(c)) && value(c) < anchor * (1 - BID_DROP) - 1e-9 * anchor) {
            bid = { price: value(c), instant, off: value(c) / anchor - 1 };
            break;
        }
        if (chance >= CONFIDENCE) return { price: c.price, under: c.under, chance, windows: windows.length, need: hoursNeed, instant };
    }
    // Nothing makes it: first in line, said to be slow.
    const first = candidates.find((c) => c.under) || candidates.find((c) => !better(anchor, value(c)));
    // The tradable range leaves nothing near the ask: the bid after all.
    if (bid && (!first || crossing(value(first)))) return { price: bid.price, under: false, chance: chanceOf({ price: bid.price }).chance, windows: windows.length, need: hoursNeed, instant: bid.instant };
    if (!first) return { price: null, why: "none", windows: windows.length, need: hoursNeed };
    const { chance, instant } = chanceOf(first);
    const hoursAll = perHour ? Math.max(0, quantity - instant) / (perHour * scale) : null;
    return { price: first.price, under: first.under, chance, windows: windows.length, need: hoursNeed, instant, slow: true, hoursAll, why: bid ? "bid" : hoursNeed > horizon ? "quantity" : "none", ...(bid && { bid }) };
}

// How others' best offer has moved over the last day: the newest hour's
// against the median of the hours 20–28 back (null without both).
export function dayMove(hours, side = "sell") {
    const key = side === "sell" ? "a" : "b";
    if (!hours.length) return null;
    const newest = hours[hours.length - 1].hour;
    const now = [...hours].reverse().find((r) => r[key] > 0 && newest - r.hour < 3)?.[key];
    const then = median(hours.filter((r) => r[key] > 0 && newest - r.hour >= 20 && newest - r.hour <= 28).map((r) => [r[key], 1]));
    return now > 0 && then > 0 ? now / then - 1 : null;
}

// The suggestions for a listing window. side: "sell" | "buy"; book: { asks, bids } or null;
// own: your listings on that side [{ price, quantity }] (ownOther: on the other side); best: the best offer the game shows;
// range: { min, max } (the tradable range) or null; summary: the item's price summary or null;
// hours: the item's recent hours (recentHours) and quantity: how many you list, for the horizons.
// Each suggestion: { kind, price (null: none – see why), step (-1/+1: one price step past
// price), capped ("min"/"max" when the range cuts it), ... }.
export function listingPrices({ side, book = null, own = [], ownOther = [], best = null, range = null, summary = null, hours = [], quantity = 1 }) {
    const sell = side === "sell";
    const levels = otherLevels(book ? (sell ? book.asks : book.bids) : [], own, range, side);
    const clamp = (price) => {
        if (range && price > range.max) return { price: range.max, capped: "max" };
        if (range && price < range.min) return { price: range.min, capped: "min" };
        return { price, capped: null };
    };
    const out = [];
    if (best > 0) out.push({ kind: "match", ...clamp(best), step: 0 });
    const wall = findWall(levels);
    if (wall) out.push({ kind: "wall", price: wall.price, capped: null, step: sell ? -1 : 1, wall });
    // Others' best: from the book without your own listings, else the window's.
    const othersBest = book ? (levels[0]?.price ?? null) : best;
    const taken = takenPerHour(hours, side);
    // The other side's offers (your own out): reaching them trades at once.
    const crossLevels = book ? otherLevels(sell ? book.bids : book.asks, ownOther, range, sell ? "buy" : "sell") : [];
    const lastHour = [...hours].reverse().find((r) => r[sell ? "b" : "a"] > 0);
    const cross = book ? (crossLevels[0]?.price ?? null) : (lastHour?.[sell ? "b" : "a"] ?? null);
    for (const horizon of HORIZONS) {
        const h = horizonPrice({ side, hours, horizon, quantity, best: othersBest, levels, range, taken, cross, crossLevels });
        out.push({ kind: "horizon", horizon, ...h, capped: null, step: h.under ? (sell ? -1 : 1) : 0 });
    }
    // A horizon only the best bid makes, too far down for it: the bid as a choice of its own.
    const bid = out.find((s) => s.bid)?.bid;
    if (bid) out.push({ kind: "bid", ...bid, capped: null, step: 0 });
    const history = summary && summary.hours7 >= MIN_HOURS ? summary[sell ? "a" : "b"] : null;
    return { levels, suggestions: out, usual: history?.med7 ?? null, hours: summary?.hours7 ?? 0, taken, quantity, cross, move: dayMove(hours, side) };
}
