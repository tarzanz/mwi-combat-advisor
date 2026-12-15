// 🔔 The Pi's watch on your one-offs' sell orders (pi/sale-watch.mjs): sold
// (seen filled, or the hourly file's lowest ask above yours), undercut, each once.
// Usage: node test/sale-watch-test.mjs
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { latestOrders, noticeText, openSaleWatch, saleNotices } from "../pi/sale-watch.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const CHARM = "/items/expert_magic_charm";
const T0 = Date.parse("2026-12-15T19:00:00Z");
const M = 60e3;
const job = { id: "j", char: "7", item: CHARM, level: 0, at: T0, done: null };
const seen = (id, at, order, raw = {}) => ({ uid: `${id}-${at}`, at, kind: "seen", order: { id, item: CHARM, level: 0, side: "sell", price: 45e6, quantity: 1, filled: 0, done: false, ...order }, raw: { characterID: 7, createdTimestamp: new Date(at).toISOString(), ...raw } });
const market = (a) => ({ [CHARM]: { 0: { a, b: 42e6 } } });

let orders = latestOrders([seen(1, T0 + 10 * M)]);
check("an open order of a running job: nothing while the ask is yours", saleNotices([job], orders, market(45e6), T0 + 60 * M).length === 0);
check("a file from before it was listed says nothing", saleNotices([job], orders, market(48e6), T0 + 5 * M).length === 0);
let n = saleNotices([job], orders, market(48e6), T0 + 60 * M);
check("the lowest ask above yours: probably sold", n.length === 1 && n[0].kind === "sold" && !n[0].seen && n[0].ask === 48e6, JSON.stringify(n));
check("nobody asks at all: sold", saleNotices([job], orders, market(-1), T0 + 60 * M)[0]?.kind === "sold");
n = saleNotices([job], orders, market(44e6), T0 + 60 * M);
check("a cheaper ask: undercut", n.length === 1 && n[0].kind === "undercut", JSON.stringify(n));
check("…told once", saleNotices([job], orders, market(44e6), T0 + 120 * M, { 1: { kinds: ["undercut"] } }).length === 0);
check("…then sold all the same", saleNotices([job], orders, market(48e6), T0 + 120 * M, { 1: { kinds: ["undercut"] } })[0]?.kind === "sold");
check("sold is told once", saleNotices([job], orders, market(48e6), T0 + 120 * M, { 1: { kinds: ["sold"] } }).length === 0);
check("not a running job's: nothing", saleNotices([{ ...job, done: T0 }], orders, market(48e6), T0 + 60 * M).length === 0 && saleNotices([{ ...job, char: "8" }], orders, market(48e6), T0 + 60 * M).length === 0);
check("an order from before the job: nothing", saleNotices([{ ...job, at: T0 + 60 * M }], orders, market(48e6), T0 + 120 * M).length === 0);

latestOrders([seen(1, T0 + 30 * M, { filled: 1, status: "/market_listing_status/filled" })], orders);
n = saleNotices([job], orders, null, 0);
check("a device saw it filled: sold, without a market file", n.length === 1 && n[0].kind === "sold" && n[0].seen, JSON.stringify(n));
orders = latestOrders([seen(2, T0 + 10 * M), { uid: "g", at: T0 + 40 * M, kind: "gone", order: { id: 2 } }]);
check("gone from the list unfilled (cancelled): nothing", saleNotices([job], orders, market(48e6), T0 + 60 * M).length === 0);

const t = noticeText({ kind: "sold", seen: false, price: 45.28e6, ask: 48e6, level: 0 }, "Expert Magic Charm");
check("the notice's words", t.title === "💎 Expert Magic Charm has probably sold" && t.message.includes("45.3M") && t.message.includes("48M"), JSON.stringify(t));

// The watch with its stores: posts once, remembers it.
const dir = mkdtempSync(path.join(tmpdir(), "sale-watch-"));
const sent = [];
const prefs = { get: () => ({ prefs: { v: { oneOffLog: { jobs: [job, { ...job, id: "j2", level: 2 }] } } } }) };
const live = latestOrders([seen(3, T0 + 10 * M, { level: 2 })]);
const watch = openSaleWatch(dir, { orders: { latest: () => live }, prefs, url: "x", send: async (body) => sent.push(body) });
await watch.check({ [CHARM]: { 2: { a: 50e6 } } }, T0 + 60 * M);
await watch.check();
check("posted once, with the level", sent.length === 1 && sent[0].title === "💎 Expert Magic Charm +2 has probably sold" && sent[0].kind === "sold", JSON.stringify(sent));
const again = openSaleWatch(dir, { orders: { latest: () => live }, prefs, url: "x", send: async (body) => sent.push(body) });
await again.check({ [CHARM]: { 2: { a: 50e6 } } }, T0 + 120 * M);
check("remembered after a restart", sent.length === 1);
const failing = openSaleWatch(mkdtempSync(path.join(tmpdir(), "sale-watch-")), { orders: { latest: () => live }, prefs, url: "x", send: async () => { throw new Error("down"); } });
await failing.check({ [CHARM]: { 2: { a: 50e6 } } }, T0 + 60 * M);
check("a failed post is tried again", failing.status().told === 0);
rmSync(dir, { recursive: true, force: true });

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
