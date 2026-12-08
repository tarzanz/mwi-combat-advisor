// Items that transmute alike as one row: the groups, the row (its cheapest
// member), and the buy from the cheapest asks of all of them.
// Usage: node test/alchemy-pool-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { alchemyActions, evaluateAlchemy, isPoolHrid, transmutePools } from "../src/alchemy.js";
import { marketPricer, poolBuys, suggestCount } from "../src/skilling.js";
import { booksToCheck } from "../src/book-check.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, "engine/data");
const data = {};
for (const f of readdirSync(dataDir)) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };

const BOOKS = ["aqua_arrow", "cleave", "flame_arrow", "flame_blast", "heal", "ice_spear", "impale", "rain_of_arrows", "sweep", "toxic_pollen"].map((b) => `/items/${b}`);
const pools = transmutePools(data);
check("the ten level-20 books are one group", JSON.stringify(pools.get("/items/heal")?.members) === JSON.stringify([...BOOKS].sort()));
check("an item alone isn't a group", !pools.has("/items/swamp_essence") || pools.get("/items/swamp_essence").members.length > 1);

// The market: books from 900 (Cleave) up; Toxic Pollen dear; the rest at 3× / 2.5× the vendor.
const marketData = {};
for (const item of Object.values(data.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2.5 * (item.sellPrice || 1) } };
const asks = { cleave: 900, impale: 950, heal: 1000, sweep: 1100, aqua_arrow: 1200, flame_arrow: 1300, flame_blast: 1400, ice_spear: 1500, rain_of_arrows: 1600, toxic_pollen: 32000 };
for (const [b, a] of Object.entries(asks)) marketData[`/items/${b}`] = { 0: { a, b: a * 0.9 } };
delete marketData["/items/sweep"]; // nobody sells Sweep
marketData["/items/toxic_pollen"] = { 0: { a: 32000, b: 30000 } }; // what makes it pay
const market = marketPricer((hrid) => marketData[hrid]?.[0], data, "bid");
const actions = alchemyActions(data, market);
const rows = actions.filter((a) => a.kind === "transmute" && a.pool?.includes("/items/heal"));
check("one transmute row for the group, none for each book", rows.length === 1 && !actions.some((a) => a.hrid === "/actions/alchemy/transmute#/items/heal") && isPoolHrid(rows[0].hrid));
const row = rows[0];
check("the row is its cheapest member's, named for the group", row.itemHrid === "/items/cleave" && /^Transmute Cleave & 9 alike$/.test(row.name), row.name);
check("the members for sale, cheapest first", row.pool[0] === "/items/cleave" && row.pool[1] === "/items/impale" && !row.pool.includes("/items/sweep") && row.pool.length === 9, row.pool.join());
check("the id doesn't follow the cheapest", row.hrid === "/actions/alchemy/transmute#pool:/items/aqua_arrow");
check("coinify and decompose stay one row an item", actions.some((a) => a.hrid === "/actions/alchemy/coinify#/items/heal" || a.hrid === "/actions/alchemy/decompose#/items/heal"));

const who = { levels: { "/skills/alchemy": 60 }, buffs: { "/action_types/alchemy": [] }, drinks: {}, slots: { "/action_types/alchemy": 1 }, concentration: 1 };
const entry = evaluateAlchemy(row, who, data, market, []);
const input = entry.inputs[0];
check("the input: priced at the cheapest ask, every member with its ask", input.price === 900 && input.pool.length === 9 && input.poolAsks.find((m) => m.itemHrid === "/items/impale").ask === 950);

// poolBuys: the cheapest asks of all, one price for all members.
const merged = [
    { itemHrid: "/items/cleave", price: 900, quantity: 50 },
    { itemHrid: "/items/impale", price: 950, quantity: 80 },
    { itemHrid: "/items/cleave", price: 960, quantity: 100 },
    { itemHrid: "/items/heal", price: 1000, quantity: 500 },
];
const buys = poolBuys(merged, 200, { itemHrid: "/items/cleave", price: 900 });
check("the cheapest 200: 120 Cleave (50 + 70), 80 Impale, at the last ask taken", JSON.stringify(buys.map((b) => [b.itemHrid.split("/").pop(), b.quantity, b.price])) === JSON.stringify([["cleave", 120], ["impale", 80]].map(([i, q]) => [i, q, 960])), JSON.stringify(buys));
const past = poolBuys(merged.slice(0, 2), 200, { itemHrid: "/items/cleave", price: 900 });
check("past the books read: the rest to the cheapest member", past.find((b) => b.itemHrid === "/items/cleave").quantity === 120 && past.find((b) => b.itemHrid === "/items/impale").quantity === 80, JSON.stringify(past));

// suggestCount: what you have of any member counts; the books of the members read are one.
const now = Date.now();
const books = {
    "/items/cleave": { at: now - 60000, asks: [{ price: 900, quantity: 30 }, { price: 1150, quantity: 1000 }], bids: [] },
    "/items/impale": { at: now - 60000, asks: [{ price: 950, quantity: 40 }, { price: 1000, quantity: 60 }], bids: [] },
};
const held = { "/items/heal": 20, "/items/flame_arrow": 5 };
const s = suggestCount(entry, {
    stock: { inventory: 0, listed: 0, listings: [] },
    hours: 1,
    coins: 1e12,
    have: (hrid, level = 0) => (level ? 0 : held[hrid] || 0),
    inputMarket: (hrid) => ({ liquidity: { rating: "stable", known: true }, book: books[hrid] || null }),
    now,
});
const si = s.inputs.find((i) => i.pool);
const need = Math.ceil(si.perAction * s.count - 25 - 1e-9);
check("what you have of any member is used first", si.toBuy === Math.max(0, need), `${si.toBuy} vs ${need}`);
const bought = Object.fromEntries((si.buys || []).map((b) => [b.itemHrid.split("/").pop(), b.quantity]));
check("bought cheapest first across the books read", bought.cleave >= 30 && bought.impale >= 1 && (si.toBuy <= 30 || bought.impale > 0), JSON.stringify(si.buys));
check("the members not read but cheap enough are to read", si.unread.includes("/items/heal") && !si.unread.includes("/items/toxic_pollen") && si.poolRead.length === 2, JSON.stringify(si.unread));
const check2 = booksToCheck([{ valid: true, hrid: row.hrid, action: row, suggestion: s }], (h) => books[h] || null, now);
check("🔍 Read order books goes through the group's members", check2.materials.some((m) => m.itemHrid === "/items/heal" && !m.fresh) && check2.materials.some((m) => m.itemHrid === "/items/cleave" && m.fresh), JSON.stringify(check2.materials.map((m) => m.itemHrid)));

console.log(failures ? `${failures} check(s) failed` : "All alchemy-pool checks passed");
process.exit(failures ? 1 : 0);
