// 💎 One-offs (src/one-offs.js): expensive items made one or a few at a time,
// enhanced first when that pays, sold at what they really sell for.
// Usage: node test/one-offs-test.mjs
import { askShare, checkedJob, oneOffJobs, recentMarket, sellPrice } from "../src/one-offs.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const TAILOR = { type: "/action_types/tailoring" };
const CRAFT = { type: "/action_types/crafting" };
const make = (cash, hours, action = TAILOR) => ({ make: { action, cash, hours, gather: false, inputs: [] }, locked: null });
const costs = {
    "/items/robe": make(10e6, 0.5),
    "/items/charm": make(40e6, 0.01, CRAFT),
    "/items/slow": make(5e6, 30),
    "/items/cheap": make(0.2e6, 0.1),
    "/items/locked": { make: null, locked: { short: 3 } },
};
// The robe +5 costs 4M more to enhance, in an hour.
const enhance = () => (start, target) => (target === 5 ? { cost: 4e6, hours: 1, attempts: 30, protections: 0, protect: null } : null);
const markets = {
    "/items/robe#0": { ask: 12e6, bid: 11e6, usualAsk: 12.5e6, salePrice: 11.8e6, sold: 3 },
    "/items/robe#5": { ask: 30e6, bid: 20e6, usualAsk: 28e6, salePrice: 27e6, sold: 0.5 },
    "/items/charm#0": { ask: 47e6, bid: 42e6, usualAsk: 47e6, salePrice: 46e6, sold: 2 },
    "/items/slow#0": { ask: 50e6, bid: 40e6, usualAsk: 50e6, salePrice: 50e6, sold: 5 },
    "/items/cheap#0": { ask: 0.5e6, salePrice: 0.5e6, sold: 100 },
    "/items/locked#0": { ask: 90e6, salePrice: 90e6, sold: 5 },
};
const market = (hrid, level) => markets[`${hrid}#${level}`] || null;
const items = [
    { itemHrid: "/items/robe", levels: [0, 5] },
    { itemHrid: "/items/charm", levels: [0] },
    { itemHrid: "/items/slow", levels: [0] },
    { itemHrid: "/items/cheap", levels: [0] },
    { itemHrid: "/items/locked", levels: [0] },
];
const run = (o = {}) => oneOffJobs({ items, costs: (h) => costs[h], enhance, market, coins: 100e6, timeValue: 0, ...o });

{
    check("sold at the least of ask, usual ask and what it sold for", sellPrice({ ask: 12e6, usualAsk: 12.5e6, salePrice: 11.8e6 }).price === 11.8e6);
    check("a bid above that: the bid", sellPrice({ ask: 12e6, bid: 12.2e6, salePrice: 11.8e6 }).from === "bid");
    check("Sell at bid: only the bid", sellPrice({ ask: 12e6, bid: 11e6 }, "bid").price === 11e6 && sellPrice({ ask: 12e6 }, "bid") === null);
}

{
    const r = run();
    const names = r.jobs.map((j) => `${j.itemHrid}+${j.level}`);
    check("the robe at +5 (made, then enhanced) beats it at +0: one row an item", names.includes("/items/robe+5") && !names.includes("/items/robe+0"), names.join());
    const robe = r.jobs.find((j) => j.itemHrid === "/items/robe");
    // 27M × 0.96 = 25.92M − 14M = 11.92M; half a sale a day → 1.
    check("robe +5: 14M in, 25.92M back after tax, 1 (half a sale a day)", robe.cash === 14e6 && Math.abs(robe.net - 25.92e6) < 1 && robe.count === 1 && robe.limit === "sales", JSON.stringify({ cash: robe.cash, net: robe.net, count: robe.count, limit: robe.limit }));
    check("a recipe out of your reach and a cheap item are left out", !names.some((n) => n.includes("locked") || n.includes("cheap")));
    // However long it takes: 30 h of making is listed (your time free here) – yours to weigh.
    const slow = r.jobs.find((j) => j.itemHrid === "/items/slow");
    check("30 h to make is listed all the same, with its hours", slow?.hours === 30 && slow.count === 5 && slow.jobHours === 150, JSON.stringify(slow && { hours: slow.hours, count: slow.count, jobHours: slow.jobHours }));
    // At 1M/h: 48M − 5M − 30M = 13M a unit still beats skilling; at 2M/h it doesn't.
    check("…weighed against your skilling over those hours", run({ timeValue: 1e6 }).jobs.some((j) => j.itemHrid === "/items/slow") && !run({ timeValue: 2e6 }).jobs.some((j) => j.itemHrid === "/items/slow"));
    const charm = r.jobs.find((j) => j.itemHrid === "/items/charm");
    // 46M × 0.96 = 44.16M − 40M = 4.16M a unit, 2 a day, 80M of 100M: 2.
    check("charm: 2 (a day of sales, within 80% of the coins)", charm?.count === 2 && Math.abs(charm.total - 8.32e6) < 1, JSON.stringify(charm && { count: charm.count, total: charm.total }));
    check("best first", r.jobs[0].total >= r.jobs[r.jobs.length - 1].total);
}

{
    const r = run({ coins: 24e6 });
    const robe = r.jobs.find((j) => j.itemHrid === "/items/robe");
    check("24M: the charm (40M) is out of reach, the robe +5 (14M) fits", !r.jobs.some((j) => j.itemHrid === "/items/charm") && robe?.count === 1);
    check("…and the charm isn't named: it would give less than the robe", r.outOfReach === null);
    // (Time at 2M/h, so the slow 5M one doesn't pay.)
    const poor = run({ coins: 10e6, timeValue: 2e6 });
    check("10M: nothing fits; the best out of reach is named with what it needs (the robe +5, 14M)", !poor.jobs.length && poor.outOfReach?.itemHrid === "/items/robe" && poor.outOfReach.needs === 14e6, JSON.stringify(poor.outOfReach && { item: poor.outOfReach.itemHrid, needs: poor.outOfReach.needs }));
}

{
    // Time at 10M/h: the robe +5 (1.5 h) gives 11.92M − 15M < 0; the charm (36 s) still pays.
    const r = run({ timeValue: 10e6 });
    check("your time counted: the robe no longer beats skilling, the charm does", !r.jobs.some((j) => j.itemHrid === "/items/robe") && r.jobs.some((j) => j.itemHrid === "/items/charm"), r.jobs.map((j) => j.itemHrid).join());
}

{
    // Too little turnover: under a fifth of a sale a day.
    markets["/items/charm#0"] = { ...markets["/items/charm#0"], sold: 0.1 };
    check("an item hardly anyone buys is left out", !run().jobs.some((j) => j.itemHrid === "/items/charm"));
    markets["/items/charm#0"] = { ...markets["/items/charm#0"], sold: null };
    check("…and one whose sales aren't known", !run().jobs.some((j) => j.itemHrid === "/items/charm"));
    // A thin margin (under 5%) is left out.
    markets["/items/charm#0"] = { ask: 41.5e6, salePrice: 41.5e6, sold: 2 };
    check("a margin under 5% is left out", !run().jobs.some((j) => j.itemHrid === "/items/charm"));
    // A shortage: 6 sell a day, but the price is up: half a day's batch (and within the coins: 2).
    markets["/items/charm#0"] = { ask: 50e6, bid: 45e6, salePrice: 50e6, sold: 6, spike: 0.2 };
    const charm = run({ coins: 1e9 }).jobs.find((j) => j.itemHrid === "/items/charm");
    check("a price lifted by a shortage: half a day's sales (3)", charm?.count === 3 && charm.spike === 0.2, JSON.stringify(charm && { count: charm.count, spike: charm.spike }));
}

{
    // Waiting for buyers asks for more margin: 2% a day the batch takes to sell.
    // A hat: 4.96M in, sells 5.90M → 5.664M after tax, 12.4% margin.
    costs["/items/hat"] = make(4.96e6, 0.05);
    const hatRun = (sold) => {
        markets["/items/hat#3"] = { ask: 6e6, usualAsk: 6e6, salePrice: 5.9e6, sold, soldWeek: { n: Math.round(sold * 7), days: 7 } };
        return oneOffJobs({ items: [{ itemHrid: "/items/hat", levels: [3] }], costs: (h) => costs[h], enhance: () => () => ({ cost: 0, hours: 0 }), market, coins: 100e6, timeValue: 0 }).jobs[0];
    };
    const hat = hatRun(2 / 7);
    // 1 takes 3.5 days: 5% + 7% = 12% needed, 12.4% there.
    check("2 sold a week: 1 takes 3.5 days, needs 12% – it has 12.4%", hat && hat.count === 1 && Math.abs(hat.sellDays - 3.5) < 1e-9 && Math.abs(hat.need - 0.12) < 1e-9 && hat.soldWeek.n === 2, JSON.stringify(hat && { count: hat.count, sellDays: hat.sellDays, need: hat.need, margin: hat.margin }));
    // 1.4 a week: 5 days, 15% needed.
    check("…1.4 a week: 5 days to sell asks for 15%, left out", !hatRun(0.2));
    check("a robe +5 selling half a day: 2 days, still in (needs 9%, has 46%)", Math.abs(run().jobs.find((j) => j.itemHrid === "/items/robe")?.need - 0.09) < 1e-9);
}

{
    // Hours, oldest first; 2 sold an hour at 100 for the week, the last 6 hours 12 sold at 130.
    const rows = [];
    for (let h = 0; h < 168; h++) rows.push({ hour: h, a: h >= 162 ? 135 : 105, b: 95, p: h >= 162 ? 130 : 100, v: 2, sold: true });
    const m = recentMarket(rows);
    check("a busy item: the price over the last hours (10 sales → 6 h, the least)", m.hours === 6 && m.salePrice === 130 && m.usualAsk === 135, JSON.stringify(m));
    check("…30% above its week: a spike", Math.abs(m.spike - 0.3) < 1e-9, String(m.spike));
    const slow = rows.map((r) => ({ ...r, v: r.hour % 24 === 0 ? 1 : 0, p: r.hour % 24 === 0 ? 100 : NaN }));
    const s = recentMarket(slow);
    check("a slow item: the whole week (7 sales seen)", s.hours === 168 && s.salePrice === 100 && s.spike === null, JSON.stringify(s));
    check("no sales: null", recentMarket(rows.map((r) => ({ ...r, sold: false }))) === null);
}

// How many: no more than may lose 2% of the coins at the best bid, and only the sales to buyers.
{
    // A key: 1.9M in, sells 2.3M; at the bid 1.95M × 0.96 = 1.872M, 28k lost a unit.
    costs["/items/key"] = make(1.9e6, 0.001);
    const keyRun = (m = {}, o = {}) => {
        markets["/items/key#0"] = { ask: 2.3e6, bid: 1.95e6, usualAsk: 2.3e6, salePrice: 2.3e6, sold: 1000, ...m };
        return oneOffJobs({ items: [{ itemHrid: "/items/key", levels: [0] }], costs: (h) => costs[h], enhance, market, coins: 380e6, timeValue: 0, ...o });
    };
    const small = keyRun().jobs[0];
    check("little lost at the bid: 80% of the coins (160)", small.count === 160 && small.limit === "coins" && Math.abs(small.risk - 28e3) < 1, JSON.stringify({ count: small.count, limit: small.limit, risk: small.risk }));
    // Bid 1.8M: 1.728M, 172k lost a unit; 2% of 380M = 7.6M → 44.
    const deep = keyRun({ bid: 1.8e6 }).jobs[0];
    check("172k lost a unit at the bid: 44, at most 7.6M (2% of 380M)", deep.count === 44 && deep.limit === "loss" && deep.risk * deep.count <= 7.6e6, JSON.stringify({ count: deep.count, limit: deep.limit }));
    check("a bid over the cost: nothing to lose", keyRun({ bid: 2.1e6 }).jobs[0].risk === 0 && keyRun({ bid: 2.1e6 }).jobs[0].count === 160);
    check("nobody bids now: the week's usual bid", keyRun({ bid: null, usualBid: 1.8e6 }).jobs[0].count === 44);
    check("…nobody at all: one or a few, all it cost at stake (4)", keyRun({ bid: null }).jobs[0].count === 4);
    check("a single one is always allowed", keyRun({ bid: 1e6 }, { coins: 10e6 }).jobs[0].count === 1);
    // A quarter of 400 sales to buyers: 100 a day, 1 day to sell them.
    const bids = keyRun({ sold: 400, askShare: 0.25 }).jobs[0];
    check("only the sales to buyers count: 100 of 400 a day", bids.count === 100 && bids.limit === "sales" && Math.abs(bids.sellDays - 1) < 1e-9 && Math.abs(bids.need - 0.07) < 1e-9, JSON.stringify({ count: bids.count, days: bids.sellDays, need: bids.need }));
    const atBid = keyRun({ bid: 2.2e6, sold: 100, askShare: 0.25 }, { sellAt: "bid" }).jobs[0];
    check("Sell at bid: every sale counts", atBid.count === 100 && atBid.risk === 0, JSON.stringify({ count: atBid.count }));
    // Out of reach (1.9M, 2M coins): a deep bid names one, a near one a day's sales.
    check("out of reach: a day's sales when the bid is near, else one", keyRun({ sold: 10 }, { coins: 2e6 }).outOfReach.count === 10 && keyRun({ sold: 10, bid: 1.8e6 }, { coins: 2e6 }).outOfReach.count === 1);
}

{
    const row = (hour, p, v = 10, a = 200, b = 100) => ({ hour, a, b, p, v, sold: true });
    check("askShare: sold at the ask, all to buyers", askShare([row(1, 200), row(2, 200)]) === 1);
    check("…at the bid, none", askShare([row(1, 100), row(2, 100)]) === 0);
    check("…between them, by where the average lies", Math.abs(askShare([row(1, 125), row(2, 125)]) - 0.25) < 1e-9);
    check("…the last one bought and the next ask dearer: still bought at the ask", askShare([row(1, NaN, NaN, 200, 100), row(2, 200, 1, 400, 100)]) === 1);
    check("…no ask left: bought", askShare([row(1, 200, 1, NaN, 100)]) === 1);
    check("…one huge hour at the bid counts for three usual ones", Math.abs(askShare([row(1, 200), row(2, 200), row(3, 200), row(4, 100, 10000)]) - 0.5) < 1e-9);
    check("…no sales: null", askShare([row(1, NaN, NaN)]) === null && askShare([]) === null);
}

// 🔍 The batch counted up the order books.
{
    const job = { count: 2, cash: 10e6, hours: 1, total: 2 * (15e6 * 0.96 - 10e6 - 1e6), enhance: null };
    const row = (need, have, cost) => ({ itemHrid: "/items/part", need, have, cost: { cost } });
    const sell = { price: 15e6, from: "ask" };
    const same = checkedJob(job, { tree: { cash: 20e6, hours: 2, rows: [] }, sell, timeValue: 1e6 });
    check("the same prices up the book: what the job said", Math.abs(same.total - job.total) < 1 && same.worth && Math.abs(same.dearer) < 1);
    const dear = checkedJob(job, { tree: { cash: 30e6, hours: 2, rows: [] }, sell, timeValue: 1e6 });
    check("dearer up the book: not worth it", !dear.worth && Math.abs(dear.dearer - 10e6) < 1, JSON.stringify(dear));
    const held = checkedJob(job, { tree: { cash: 10e6, hours: 2, rows: [row(100, 500, 1e5)] }, sell, timeValue: 1e6 });
    check("parts you hold count at what they cost to get, no more than are used", Math.abs(held.total - same.total) < 1, JSON.stringify(held));
    const plus = { ...job, cash: 14e6, enhance: { cost: 4e6, hours: 0 } };
    const e = checkedJob(plus, { tree: { cash: 20e6, hours: 2, rows: [] }, materials: [{ itemHrid: "/items/x", count: 10, price: 1e5, asks: [{ price: 1e5, quantity: 5 }, { price: 3e5, quantity: 50 }] }], sell, timeValue: 1e6 });
    check("the enhancing materials up their book too", Math.abs(e.cost - (20e6 + 2e6 + 8e6 + 5 * 2e5)) < 1, JSON.stringify(e));
    check("nothing says what it sells for: not worth it", !checkedJob(job, { tree: { cash: 1, hours: 0, rows: [] }, sell: null }).worth);
}

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
