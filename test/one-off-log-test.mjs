// 📒 One-offs followed (src/one-off-log.js): a job started from 💎, its sales
// (your sell orders since), the parts bought for it (your buy orders since), and
// the real result against the expected.
// Usage: node test/one-off-log-test.mjs
import { MAX_JOBS, addJob, boughtFor, emptyLog, findJob, finish, newJob, noteSells, outcome, reopen, soldOf, totals, validLog } from "../src/one-off-log.js";
import { oneOffQuote } from "../src/one-offs.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const near = (a, b, eps = 1) => Math.abs(a - b) <= eps;

const T0 = Date.UTC(2026, 11, 15, 12);
const H = 3600e3;
const CHARM = "/items/basic_brewing_charm";
// 💎 said 8: 10M in a unit, sells 12.5M (12M after tax), 2 h.
const quote = { itemHrid: CHARM, level: 0, cash: 10e6, net: 12e6, sell: { price: 12.5e6, from: "sold" }, hours: 2, count: 8 };
const parts = [["/items/holy_milk", 50, 100e3], ["/items/star_fragment", 2, 1e6]];

const log = emptyLog();
const job = addJob(log, newJob(quote, { char: 7, now: T0, count: 1, parts, timeValue: 1e6 }));
check("started with the plan's count, 💎's kept", job.count === 1 && job.suggested === 8 && job.unit.cash === 10e6 && job.unit.net === 12e6 && job.parts.length === 2, JSON.stringify(job));
check("found by character, item and level", findJob(log, 7, CHARM, 0) === job && !findJob(log, 8, CHARM, 0) && !findJob(log, 7, CHARM, 1));

// Parts: buy orders filled since it started count up to what it needs; one before doesn't.
const purchases = {
    a: { key: "/items/holy_milk::0", filled: 30, cost: 30 * 120e3, at: T0 + H },
    b: { key: "/items/holy_milk::0", filled: 40, cost: 40 * 110e3, at: T0 + 2 * H }, // 20 of it needed
    old: { key: "/items/star_fragment::0", filled: 5, cost: 5e6, at: T0 - 2 * H },
    other: { key: "/items/cheese::0", filled: 100, cost: 1e6, at: T0 + H },
};
let bought = boughtFor(log.jobs, purchases).get(job.id);
const milk = bought.find((b) => b.hrid === "/items/holy_milk");
check("parts bought since: up to what it needs, oldest first", bought.length === 1 && milk.qty === 50 && near(milk.paid, 30 * 120e3 + 20 * 110e3) && near(milk.planned, 50 * 100e3), JSON.stringify(bought));

// Nothing sold yet.
let r = outcome(job, bought);
check("nothing sold: no profit yet", r.sold === 0 && r.profit === 0 && r.planned === 0);

// A sell order for it placed after it started fills (a buy and another item's sell don't count).
const listings = [
    { id: 11, itemHrid: CHARM, enhancementLevel: 0, isSell: true, price: 12e6, orderQuantity: 1, filledQuantity: 1, createdTimestamp: new Date(T0 + 5 * H).toISOString() },
    { id: 12, itemHrid: CHARM, enhancementLevel: 0, isSell: false, price: 9e6, orderQuantity: 1, filledQuantity: 1 },
    { id: 13, itemHrid: "/items/cheese", enhancementLevel: 0, isSell: true, price: 10, orderQuantity: 5, filledQuantity: 5 },
    { id: 14, itemHrid: CHARM, enhancementLevel: 0, isSell: true, price: 15e6, orderQuantity: 1, filledQuantity: 1, createdTimestamp: new Date(T0 - 5 * H).toISOString() },
];
check("its sale is noted", noteSells(log, 7, listings, T0 + 6 * H) && soldOf(job) === 1 && job.sells["11"] && !job.sells["14"], JSON.stringify(job.sells));
check("sold its count: done", job.done === T0 + 6 * H && job.end === "sold");
check("another character's listings don't count", !noteSells(log, 8, [{ ...listings[0], id: 99 }], T0 + 7 * H));
check("seen again: nothing new", !noteSells(log, 7, listings, T0 + 8 * H));

bought = boughtFor(log.jobs, purchases).get(job.id);
r = outcome(job, bought);
// Cost: 10M less the milk at its expected 5M plus what was paid (5.8M) = 10.8M; sold 12M·0.96 = 11.52M.
check("the real result: sale less the cost (bought parts at what you paid)", near(r.cost, 10.8e6) && near(r.soldNet, 12e6 * 0.96) && near(r.profit, 11.52e6 - 10.8e6), JSON.stringify(r));
check("…against the expected, and why", near(r.planned, 2e6) && near(r.diff.sale, 11.52e6 - 12e6) && near(r.diff.parts, -0.8e6), JSON.stringify(r.diff));

// Collected coins worth more than its price (sold to a higher bid).
const log2 = emptyLog();
const j2 = addJob(log2, newJob(quote, { char: 7, now: T0, count: 2, parts }));
noteSells(log2, 7, [{ id: 21, itemHrid: CHARM, isSell: true, price: 11e6, orderQuantity: 2, filledQuantity: 1, unclaimedCoinCount: 12.2e6, createdTimestamp: T0 + H }], T0 + 2 * H);
check("the coins waiting count when more than the price says", j2.sells["21"].net === 12.2e6 && !j2.done, JSON.stringify(j2.sells));
noteSells(log2, 7, [{ id: 21, itemHrid: CHARM, isSell: true, price: 11e6, orderQuantity: 2, filledQuantity: 2, unclaimedCoinCount: 0, createdTimestamp: T0 + H }], T0 + 3 * H);
check("…kept when collected, and more sold: done", j2.sells["21"].n === 2 && j2.sells["21"].net === Math.round(2 * 11e6 * 0.96) && j2.done === T0 + 3 * H, JSON.stringify(j2.sells));

// Stopped by you: what sold counts; its parts kept.
const log3 = emptyLog();
const j3 = addJob(log3, newJob(quote, { char: 7, now: T0, count: 3, parts }));
noteSells(log3, 7, [{ id: 31, itemHrid: CHARM, isSell: true, price: 12.5e6, orderQuantity: 1, filledQuantity: 1, createdTimestamp: T0 + H }], T0 + 2 * H);
finish(j3, boughtFor(log3.jobs, purchases).get(j3.id), T0 + 4 * H);
r = outcome(j3, []);
check("stopped: done with the parts kept", j3.done === T0 + 4 * H && j3.end === "stopped" && j3.final.kinds === 1, JSON.stringify(j3.final));
check("…the profit on the one sold, the cost a unit", r.sold === 1 && near(r.unitCost, (3 * 10e6 - 50 * 3 * 0 + 0) / 3, 1e6) && near(r.planned, 2e6), JSON.stringify(r));

const listing2 = { id: 32, itemHrid: CHARM, isSell: true, price: 12.5e6, orderQuantity: 1, filledQuantity: 0, createdTimestamp: T0 + 3 * H };
check("stopped: a later sale doesn't count", !noteSells(log3, 7, [{ ...listing2, filledQuantity: 1 }], T0 + 5 * H) && soldOf(j3) === 1);
reopen(j3);
check("↺ followed again: running, its parts no longer frozen", !j3.done && !j3.end && !j3.final);
check("…and the next sale counts", noteSells(log3, 7, [{ ...listing2, filledQuantity: 1 }], T0 + 5 * H) && soldOf(j3) === 2 && !j3.done);
const sold3 = addJob(emptyLog(), newJob(quote, { char: 7, now: T0, count: 1, parts }));
sold3.done = T0;
sold3.end = "sold";
reopen(sold3);
check("a sold-out job isn't reopened", sold3.done === T0 && sold3.end === "sold");

// Two jobs for the same item: an order goes to the older still selling.
const log4 = emptyLog();
const a = addJob(log4, newJob(quote, { char: 7, now: T0, count: 1, parts }));
const b = addJob(log4, newJob(quote, { char: 7, now: T0 + H, count: 1, parts }));
noteSells(log4, 7, [{ id: 41, itemHrid: CHARM, isSell: true, price: 12e6, orderQuantity: 1, filledQuantity: 1, createdTimestamp: T0 + 2 * H }], T0 + 3 * H);
noteSells(log4, 7, [{ id: 42, itemHrid: CHARM, isSell: true, price: 13e6, orderQuantity: 1, filledQuantity: 1, createdTimestamp: T0 + 2 * H }], T0 + 4 * H);
check("orders shared out oldest job first", a.sells["41"] && b.sells["42"] && a.done && b.done);
const shared = boughtFor(log4.jobs, { m: { key: "/items/holy_milk::0", filled: 70, cost: 70e5, at: T0 + 2 * H } });
check("a purchase isn't counted twice", shared.get(a.id)[0].qty === 50 && shared.get(b.id)[0].qty === 20, JSON.stringify([...shared]));
const results = new Map(log4.jobs.map((j) => [j.id, outcome(j, shared.get(j.id))]));
const t = totals(log4.jobs, results);
check("the totals of the done ones", t.jobs === 2 && t.sold === 2 && near(t.planned, 4e6), JSON.stringify(t));

// Kept small; checked when it comes from another device.
const big = emptyLog();
for (let i = 0; i < MAX_JOBS + 5; i++) {
    const j = addJob(big, newJob(quote, { char: 7, now: T0 + i, count: 1, parts }));
    if (i < 3) j.done = T0 + i;
}
check("at most MAX_JOBS, the oldest done ones go first", big.jobs.length === MAX_JOBS && big.jobs.filter((j) => j.done).length === 0, `${big.jobs.length}`);
check("a document from elsewhere is checked", validLog({ jobs: [{ id: "x" }, job] }).jobs.length === 1 && validLog(null) === null && validLog({}) === null);
check("the synced document stays small", JSON.stringify(big).length < 32 * 1024, `${JSON.stringify(big).length} bytes`);

// A quote for any item (followed from 🔨 Make), whatever it gives.
const q = oneOffQuote({
    itemHrid: "/items/robe",
    level: 5,
    costs: () => ({ make: { action: { type: "/action_types/tailoring" }, cash: 10e6, hours: 0.5, inputs: [] } }),
    enhance: () => (s, l) => (l === 5 ? { cost: 4e6, hours: 1 } : null),
    market: () => ({ ask: 13e6, usualAsk: 13e6, salePrice: 12e6, sold: null }),
    timeValue: 2e6,
});
check("a quote for an item at +5, losing or not", q && q.cash === 14e6 && q.hours === 1.5 && near(q.net, 12e6 * 0.96) && q.profit < 0, JSON.stringify(q && { cash: q.cash, net: q.net, profit: q.profit }));

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
