// 📒 How your one-offs really went: each job you started from 💎 One-offs (or
// chose to follow from 🔨 Make) is kept with what was expected when you started
// it – a unit's cost, its sale price after tax, its hours, the parts to buy –,
// and what happened: your sell orders for the item at its +level placed since
// (what they sold for), and your buy orders for its parts filled since (what
// you paid, the job ledger's purchases). The count is the 🔨 Make plan's while
// the item is in it: you may make 1 where 💎 said 8.
//
// The real result: what it sold for, less what it cost – the parts you bought
// for it at what you paid, the rest (parts you had, teas, enhancing) at the
// expected prices. Pure: the listings, purchases and storage come from one-offs-ui.js.

import { MARKET_TAX } from "./skilling.js";

// Kept: the latest jobs (the synced document stays small).
export const MAX_JOBS = 25;
// A sell order placed this long before the job started still counts (clocks differ).
const SLACK_MS = 5 * 60 * 1000;

export const emptyLog = () => ({ jobs: [] });

const pk = (hrid) => `${hrid}::0`;

// A job started now. quote: 💎's (or worked out for the item) { itemHrid, level,
// cash, net, sell: { price, from }, hours, count }; parts: [[hrid, a unit, price]];
// timeValue: coins an hour of your time then.
export function newJob(quote, { char, now = Date.now(), count = null, parts = [], timeValue = 0, from = "oneoffs", since = null }) {
    return {
        id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        char: String(char),
        item: quote.itemHrid,
        level: Number(quote.level) || 0,
        at: since ?? now,
        count: Math.max(1, Number(count ?? quote.count) || 1),
        suggested: from === "oneoffs" ? quote.count : null,
        from,
        unit: { cash: quote.cash, net: quote.net, price: quote.sell?.price ?? null, priceFrom: quote.sell?.from ?? null, hours: quote.hours, tv: timeValue },
        parts: parts.filter(([, n]) => n > 0).map(([hrid, n, price]) => [hrid, round(n), price ?? null]),
        sells: {},
        done: null,
        end: null,
    };
}

const round = (n) => Math.round(n * 1e4) / 1e4;

export function addJob(log, job) {
    log.jobs.push(job);
    const all = [...log.jobs].sort((a, b) => a.at - b.at);
    // The oldest finished go first; jobs still running stay.
    while (all.length > MAX_JOBS) {
        const i = all.findIndex((j) => j.done);
        all.splice(i >= 0 ? i : 0, 1);
    }
    log.jobs = all;
    return job;
}

export const findJob = (log, char, item, level) => log.jobs.find((j) => !j.done && j.char === String(char) && j.item === item && j.level === (Number(level) || 0)) || null;

// When the game says an order was placed (a timestamp or a date string), else null.
export function placedAt(listing) {
    const raw = listing.createdTimestamp ?? listing.createdAt ?? listing.created;
    const time = typeof raw === "number" ? (raw < 1e12 ? raw * 1000 : raw) : Date.parse(raw ?? "");
    return Number.isFinite(time) ? time : null;
}

export const soldOf = (job) => Object.values(job.sells).reduce((s, o) => s + o.n, 0);

// Your sell orders as the game lists them (this character's): the ones for a
// running job's item at its +level placed since it started are its sales –
// each order to the oldest job still selling. Returns whether a job changed.
export function noteSells(log, char, listings, now = Date.now()) {
    let changed = false;
    const mine = log.jobs.filter((j) => j.char === String(char)).sort((a, b) => a.at - b.at);
    for (const l of listings || []) {
        if (!l?.isSell || l.id === undefined || l.id === null) continue;
        const id = String(l.id);
        const level = Number(l.enhancementLevel) || 0;
        const filled = Number(l.filledQuantity) || 0;
        let job = mine.find((j) => j.sells[id]);
        if (!job) {
            if (!(filled > 0)) continue;
            const placed = placedAt(l);
            job = mine.find((j) => !j.done && j.item === l.itemHrid && j.level === level && (placed === null || placed >= j.at - SLACK_MS) && soldOf(j) < j.count);
            if (!job) continue;
        }
        const was = job.sells[id];
        const price = Number(l.price) || 0;
        // What it fetched: at its price, the tax off – or the coins waiting to be collected, when more (sold to a higher bid).
        const net = Math.max(was?.net || 0, filled * price * (1 - MARKET_TAX), Number(l.unclaimedCoinCount) || 0);
        if (was && was.n === filled && was.net === net) continue;
        job.sells[id] = { n: filled, net: Math.round(net), at: was && was.n === filled ? was.at : now };
        if (!job.done && soldOf(job) >= job.count) {
            job.done = Math.max(...Object.values(job.sells).map((o) => o.at));
            job.end = "sold";
        }
        changed = true;
    }
    return changed;
}

// The parts each job bought: purchases ({ uid: { key: "hrid::level", filled, cost, at } },
// the job ledger's) filled since a job started (and before it was done), oldest
// job first, each part up to what the job needs; a purchase used by one job
// isn't another's. Returns Map job id -> [{ hrid, qty, paid, planned }].
export function boughtFor(jobs, purchases) {
    const lots = Object.values(purchases || {})
        .filter((p) => p.filled > 0 && p.key)
        .map((p) => ({ key: p.key, at: p.at, left: p.filled, unit: p.cost / p.filled }))
        .sort((a, b) => a.at - b.at);
    const out = new Map();
    for (const job of [...jobs].sort((a, b) => a.at - b.at)) {
        const list = [];
        for (const [hrid, perUnit, price] of job.parts) {
            let need = perUnit * job.count;
            let qty = 0;
            let paid = 0;
            for (const lot of lots) {
                if (need <= 1e-9) break;
                if (lot.key !== pk(hrid) || lot.left <= 1e-9 || lot.at < job.at - SLACK_MS || (job.done && lot.at > job.done)) continue;
                const take = Math.min(need, lot.left);
                lot.left -= take;
                need -= take;
                qty += take;
                paid += take * lot.unit;
            }
            if (qty > 0) list.push({ hrid, qty, paid, planned: qty * (price ?? lot0(paid, qty)) });
        }
        out.set(job.id, list);
    }
    return out;
}
const lot0 = (paid, qty) => paid / qty;

// How a job went: { sold, soldNet, cost, bought, paid, plannedBought, profit,
// planned, diff: { sale, parts } } – the profit on the units sold so far
// (each at the job's cost a unit); planned: what was expected for those units.
// bought: boughtFor's list for it (frozen in job.final once it is done).
export function outcome(job, bought = []) {
    const f = job.final;
    const sold = Math.min(soldOf(job), job.count);
    const allSold = soldOf(job);
    const soldNet = allSold > 0 ? (Object.values(job.sells).reduce((s, o) => s + o.net, 0) * sold) / allSold : 0;
    const paid = f ? f.paid : bought.reduce((s, b) => s + b.paid, 0);
    const plannedBought = f ? f.planned : bought.reduce((s, b) => s + b.planned, 0);
    const kinds = f ? f.kinds : bought.length;
    const cost = job.unit.cash * job.count - plannedBought + paid;
    const unitCost = cost / job.count;
    const profit = soldNet - unitCost * sold;
    const planned = (job.unit.net - job.unit.cash) * sold;
    return {
        sold,
        soldNet,
        cost,
        unitCost,
        paid,
        plannedBought,
        kinds,
        profit,
        planned,
        // Where the difference came from: the sale price, what the bought parts cost.
        diff: { sale: soldNet - job.unit.net * sold, parts: -(paid - plannedBought) * (sold / job.count) },
    };
}

// Done: sold out (noteSells), or stopped by you – what sold counts.
export function finish(job, bought, now = Date.now(), end = "stopped") {
    if (job.done) return;
    job.done = now;
    job.end = end;
    freeze(job, bought);
}
// Followed again (✓ pressed too soon): its sales from now on count.
export function reopen(job) {
    if (!job.done || job.end === "sold") return;
    job.done = null;
    job.end = null;
    delete job.final;
}
// Done jobs keep what their parts cost (the ledger's purchases are dropped after a month).
export function freeze(job, bought = []) {
    if (job.final) return;
    job.final = { paid: Math.round(bought.reduce((s, b) => s + b.paid, 0)), planned: Math.round(bought.reduce((s, b) => s + b.planned, 0)), kinds: bought.length };
}

// The done jobs of a character together: { jobs, profit, planned, sold }.
export function totals(jobs, results) {
    const done = jobs.filter((j) => j.done && results.get(j.id)?.sold > 0);
    const sum = (f) => done.reduce((s, j) => s + f(results.get(j.id)), 0);
    return { jobs: done.length, profit: sum((r) => r.profit), planned: sum((r) => r.planned), sold: sum((r) => r.sold) };
}

// The synced document as it comes from another device, checked.
export function validLog(doc) {
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.jobs)) return null;
    const jobs = doc.jobs.filter((j) => j && typeof j.id === "string" && typeof j.item === "string" && Number.isFinite(j.at) && j.unit && typeof j.sells === "object" && Array.isArray(j.parts));
    return { jobs: jobs.slice(-MAX_JOBS) };
}
