// 💎 One-offs: an expensive item made one or a few at a time – and, if it
// pays, enhanced to a +level before it is sold – when its price now leaves
// more than your skilling would earn in the same hours.
//
// The parts are made or bought as 🔨 Make has it (your time at your best
// skilling's gold an hour); the item is sold at the least of its ask now, its
// usual ask and what it has actually sold for this week, the tax off. Only
// items that sell (sales seen in the price history) count: a big buy must come
// back. How many: what your coins and a day of its sales to buyers (askShare)
// allow, and no more than would cost you a sliver of your coins if the price fell
// and the batch went to the best bid instead. However long it
// takes – weeks of making the parts – it is listed when it beats your skilling
// over that time; the time is shown and the choice is yours. Waiting for buyers
// isn't free: the price may fall or others list under you meanwhile, so each
// day it is expected to take to sell asks for a little more margin.
//
// Pure: costs (makeCosts), enhance (selfEnhanceCosts per item) and market are passed in.

import { MARKET_TAX } from "./skilling.js";
import { COIN, buyUp } from "./make-cost.js";

export const ONE_OFF = {
    // Cheaper items are the Skilling list's: made by the batch.
    minCost: 1e6,
    // Of your coins, at most this share goes into one job.
    coinShare: 0.8,
    // The batch sold to the best bid instead may lose at most this share of your coins (a single one is always allowed).
    lossShare: 0.02,
    // Make no more than this many days of its sales (listed: those to buyers at the sellers' price).
    salesDays: 1,
    // Sold a day at least, to the bids too (fewer: you may wait a week for a buyer).
    minSold: 0.2,
    // The price must clear the cost by this share of it (or by the price's usual swing).
    minMargin: 0.05,
    // …and by this much more for each day the batch is expected to take to sell.
    waitMargin: 0.02,
    // A price lifted lately (a shortage, see recentMarket): half the batch, sold while it lasts.
    spikeShare: 0.5,
    shown: 5,
};

// items: [{ itemHrid, levels: [+levels the market has, 0 included] }]
// costs(itemHrid) -> makeCosts' row; enhance(itemHrid) -> (start, target) -> { cost, hours, … } | null
// market(itemHrid, level) -> { ask, bid, usualAsk, sold (a day, null: unknown), soldWeek (how many the week's
//   hours told, for the text), askShare (of those sold, how many buyers took from sellers: askShare below;
//   null: all), usualBid, salePrice, swing, spike,
//   window (hours the prices were read over) } – usualAsk and salePrice over recentMarket's window
// sellAt "ask" | "bid"; coins; timeValue: coins an hour of your time;
// skill: "/action_types/…" or null (all).
// Returns { jobs (best first), outOfReach (the best one your coins can't pay for, or null) }.
export function oneOffJobs({ items, costs, enhance, market, sellAt = "ask", coins = 0, timeValue = 0, skill = null, options = {} }) {
    const o = { ...ONE_OFF, ...options };
    const jobs = [];
    const missed = [];
    for (const { itemHrid, levels } of items) {
        // Cheap test first: no level of it sells for the least it could cost.
        const quotes = levels.map((level) => ({ level, m: market(itemHrid, level) })).map((q) => ({ ...q, sell: sellPrice(q.m, sellAt) })).filter((q) => q.sell && q.sell.price * (1 - MARKET_TAX) >= o.minCost);
        if (!quotes.length) continue;
        const base = costs(itemHrid);
        const make = base?.make;
        if (!make || base.locked || make.gather || !(make.cash > 0)) continue;
        if (skill && make.action.type !== skill) continue;
        let lookup = null;
        for (const { level, m, sell } of quotes) {
            if (!(m.sold >= o.minSold)) continue;
            const net = sell.price * (1 - MARKET_TAX);
            if (net <= make.cash) continue;
            let e = null;
            if (level > 0) {
                lookup ||= enhance(itemHrid);
                e = lookup(0, level);
                if (!e) continue;
            }
            const cash = make.cash + (e?.cost || 0);
            if (cash < o.minCost) continue;
            const hours = make.hours + (e?.hours || 0);
            const margin = (net - cash) / net;
            const profit = net - cash - hours * timeValue;
            if (!(profit > 0)) continue;
            const byCoins = Math.floor((coins * o.coinShare) / cash + 1e-9);
            // Listed, only the sales to buyers are yours to get; what others dump on the bids isn't.
            const rate = sellAt === "bid" ? m.sold : m.sold * Math.max(MIN_ASK_SHARE, m.askShare ?? 1);
            const bySales = Math.max(1, Math.floor(rate * o.salesDays * (m.spike ? o.spikeShare : 1) + 1e-9));
            // What a unit loses if it goes to the best bid after all (nobody bids: all it cost).
            const bid = m.bid > 0 ? m.bid : m.usualBid > 0 ? m.usualBid : 0;
            const risk = Math.max(0, cash - bid * (1 - MARKET_TAX));
            const byLoss = risk > 0 ? Math.max(1, Math.floor((coins * o.lossShare) / risk + 1e-9)) : Infinity;
            const count = Math.min(byCoins, bySales, byLoss);
            // Out of reach: what it would make – with the coins for them, a batch within the loss allowed, or one.
            const reach = risk <= o.lossShare * cash ? bySales : 1;
            // The days the batch takes to sell, each a little more margin.
            const sellDays = (count >= 1 ? count : reach) / rate;
            const need = Math.max(o.minMargin, m.swing || 0) + o.waitMargin * sellDays;
            if (margin < need) continue;
            const job = { itemHrid, level, action: make.action, make, enhance: e, cash, hours, sell, net, sold: m.sold, rate, risk, sellDays, soldWeek: m.soldWeek ?? null, margin, need, profit, gain: net - cash, teaUnlock: !!make.teaUnlock, spike: m.spike || null, window: m.window ?? null };
            if (count < 1) {
                // Your coins are what stops it: the most it would give with them.
                const n = reach;
                missed.push({ ...job, count: n, total: n * profit, needs: n * cash });
                continue;
            }
            const limit = count === byCoins ? "coins" : count === bySales ? "sales" : "loss";
            jobs.push({ ...job, count, total: count * profit, spend: count * cash, jobHours: count * hours, limit });
        }
    }
    const best = bestPerItem(jobs);
    const out = bestPerItem(missed);
    return { jobs: best, missed: out, outOfReach: reachFor(best, out) };
}

// One row per item, its best +level, best first.
function bestPerItem(list) {
    const seen = new Set();
    return [...list].sort((a, b) => b.total - a.total).filter((j) => !seen.has(j.itemHrid) && seen.add(j.itemHrid));
}

// The one your coins can't pay for, when it would give more than the best you can.
const reachFor = (jobs, missed) => (missed[0] && (!jobs.length || missed[0].total > jobs[0].total) ? missed[0] : null);

// One item at a +level made (and enhanced) once, whatever it gives – for a job
// you follow from 🔨 Make: what it costs, sells for and takes. null when it
// can't be made or nothing says what it sells for.
export function oneOffQuote({ itemHrid, level = 0, costs, enhance, market, sellAt = "ask", timeValue = 0 }) {
    const m = market(itemHrid, level);
    const sell = sellPrice(m, sellAt);
    const make = costs(itemHrid)?.make;
    if (!sell || !make || !(make.cash > 0)) return null;
    const e = level > 0 ? enhance(itemHrid)(0, level) : null;
    if (level > 0 && !e) return null;
    const cash = make.cash + (e?.cost || 0);
    const hours = make.hours + (e?.hours || 0);
    const net = sell.price * (1 - MARKET_TAX);
    return { itemHrid, level, action: make.action, make, enhance: e, cash, hours, sell, net, sold: m.sold ?? null, profit: net - cash - hours * timeValue, gain: net - cash, count: 1 };
}

// A job counted with the order books: what the whole batch really costs and gives.
// tree: treeByBook's for the batch (what you hold of the parts used first, counted at what it costs to get);
// materials: what enhancing the batch takes, [{ itemHrid, count – still to buy –, price – as counted in the job –, asks – or null }];
// sell: sellPrice with the book's own best ask and bid.
// -> { total – over your skilling, as job.total –, cost, net (a unit), dearer – how much the batch costs over what the job said –, short }
export function checkedJob(job, { tree, materials = [], sell, timeValue = 0 }) {
    const n = job.count;
    const held = tree.rows.reduce((sum, r) => sum + (r.itemHrid === COIN ? 0 : Math.min(r.need, r.have) * (r.cost.cost || 0)), 0);
    let cost = tree.cash + tree.hours * timeValue + held;
    let cash = tree.cash;
    if (job.enhance) {
        cost += n * (job.enhance.cost + job.enhance.hours * timeValue);
        cash += n * job.enhance.cost;
        for (const m of materials) {
            if (!m.asks || !(m.count > 0)) continue;
            const up = buyUp(m.asks, m.count);
            const more = Math.max(0, up.cost + (m.count - up.count) * (up.last ?? m.price) - m.count * m.price);
            cost += more;
            cash += more;
        }
    }
    const net = sell ? sell.price * (1 - MARKET_TAX) : 0;
    const total = n * net - cost;
    return { total, cost, cash, net, sell, dearer: cost - n * (job.cash + job.hours * timeValue), worth: total > 0 };
}

// What it sells for, before tax, and why: listed, no higher than its usual ask
// or what it has really sold for this week; or sold now to the best bid.
export function sellPrice(m, sellAt = "ask") {
    if (!m) return null;
    if (sellAt === "bid") return m.bid > 0 ? { price: m.bid, from: "bid" } : null;
    const options = [
        m.ask > 0 && { price: m.ask, from: "ask" },
        m.usualAsk > 0 && { price: m.usualAsk, from: "usual" },
        m.salePrice > 0 && { price: m.salePrice, from: "sold" },
    ].filter(Boolean);
    // Nobody lists it: the usual ask or the sale price; a bid alone is a floor.
    if (!options.length) return m.bid > 0 ? { price: m.bid, from: "bid" } : null;
    const low = options.reduce((a, b) => (b.price < a.price ? b : a));
    return m.bid > low.price ? { price: m.bid, from: "bid" } : low;
}

// The window the price is read over: back from the newest hour until about
// `trades` sales are seen (a busy item: the last hours; a slow one: up to the
// week) – a shortage that lifted the price lately shows, the week's average
// doesn't hide it. rows: one item's hours, oldest first ({ hour, a, b, p, v, sold }
// as recentHours gives them; sold: the file said what sold that hour).
// Returns { hours, trades, salePrice, usualAsk, weekSalePrice, spike } or null
// without sales. spike: the window's sale price over the week's, when it is
// SPIKE_BAND or more above it (a shortage that may not last).
export const RECENT = { trades: 10, minHours: 6, maxHours: 7 * 24, spikeBand: 0.1 };
export function recentMarket(rows, options = {}) {
    const o = { ...RECENT, ...options };
    if (!rows?.length) return null;
    const newest = rows[rows.length - 1].hour;
    const fin = (x) => Number.isFinite(x) && x > 0;
    let trades = 0;
    let start = newest;
    for (let i = rows.length - 1; i >= 0; i--) {
        const r = rows[i];
        if (newest - r.hour >= o.maxHours) break;
        start = r.hour;
        if (r.sold && fin(r.v)) trades += r.v;
        if (trades >= o.trades && newest - r.hour + 1 >= o.minHours) break;
    }
    const inWindow = rows.filter((r) => r.hour >= start && newest - r.hour < o.maxHours);
    const week = rows.filter((r) => newest - r.hour < o.maxHours);
    const salePriceOf = (list) => weightedMedian(list.filter((r) => r.sold && fin(r.v) && fin(r.p)).map((r) => [r.p, r.v]));
    const salePrice = salePriceOf(inWindow);
    if (salePrice === null) return null;
    const weekSalePrice = salePriceOf(week);
    const usualAsk = weightedMedian(inWindow.filter((r) => fin(r.a)).map((r) => [r.a, 1]));
    const up = weekSalePrice > 0 ? salePrice / weekSalePrice - 1 : 0;
    return { hours: newest - start + 1, trades, salePrice, usualAsk, weekSalePrice, spike: up >= o.spikeBand ? up : null };
}

// Of what an item sold, the share buyers took from the sellers' listings – the
// rest was sold to the bids, and a listing of yours gets none of that. An
// hour's file has only its average price: where that lies between the bid and the
// ask says how the hour's sales split. The trades came before the file's ask and
// bid were read and may have moved them, so the hour before counts too (the lower
// ask, the higher bid). A single huge hour counts for at most SPIKE_HOURS of the
// median one. rows as in recentMarket. null without sales.
const SPIKE_HOURS = 3;
// Every hour's average at the bid: still not nothing – the averages are rough.
const MIN_ASK_SHARE = 0.1;
export function askShare(rows) {
    const fin = (x) => Number.isFinite(x) && x > 0;
    const traded = (r) => r.sold && fin(r.v) && fin(r.p);
    const cap = SPIKE_HOURS * (weightedMedian((rows || []).filter(traded).map((r) => [r.v, 1])) ?? 0);
    let all = 0;
    let bought = 0;
    (rows || []).forEach((r, i) => {
        if (!traded(r)) return;
        const near = [r, rows[i - 1]?.hour === r.hour - 1 ? rows[i - 1] : null].filter(Boolean);
        const ask = Math.min(...near.map((x) => x.a).filter(fin));
        const bid = Math.max(...near.map((x) => x.b).filter(fin));
        let share;
        if (!fin(ask)) share = fin(bid) && r.p <= bid ? 0 : 1;
        else if (!fin(bid)) share = 1;
        else if (ask <= bid) share = 0.5; // the price moved past itself: no telling
        else share = Math.min(1, Math.max(0, (r.p - bid) / (ask - bid)));
        const v = Math.min(r.v, cap);
        all += v;
        bought += v * share;
    });
    return all > 0 ? bought / all : null;
}

function weightedMedian(pairs) {
    if (!pairs.length) return null;
    const sorted = [...pairs].sort((a, b) => a[0] - b[0]);
    const half = sorted.reduce((s, [, w]) => s + w, 0) / 2;
    let acc = 0;
    for (const [v, w] of sorted) {
        acc += w;
        if (acc >= half) return v;
    }
    return sorted[sorted.length - 1][0];
}
