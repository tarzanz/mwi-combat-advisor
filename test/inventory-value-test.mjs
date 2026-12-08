import assert from "node:assert/strict";
import { inventoryCounts, inventoryWorth, sortRanks, unitWorth } from "../src/inventory-value.js";

const book = {
    "/items/a::0": { a: 120, b: 100 },
    "/items/b::0": { a: -1, b: -1 },
    "/items/c::0": { a: 1000, b: 800 },
    "/items/c::5": { a: 9000, b: -1 },
};
const prices = { entryOf: (h, l) => book[`${h}::${l}`] || null, vendorOf: (h) => ({ "/items/b": 30, "/items/a": 5 })[h] || 0 };

assert.equal(unitWorth("/items/coin", 0, "bid", prices), 1);
assert.equal(unitWorth("/items/a", 0, "bid", prices), 100);
assert.equal(unitWorth("/items/a", 0, "ask", prices), 120);
assert.equal(unitWorth("/items/b", 0, "bid", prices), 30, "nobody bids: the vendor's price");
assert.equal(unitWorth("/items/b", 0, "ask", prices), 30, "no ask: as bid");
assert.equal(unitWorth("/items/c", 5, "bid", prices), 800, "enhanced, no bid at +5: the +0 bid");
assert.equal(unitWorth("/items/c", 5, "ask", prices), 9000);
assert.equal(unitWorth("/items/x", 0, "bid", prices), 0);

assert.deepEqual(sortRanks([{ value: 5 }, { value: 50 }, { value: 5 }, { value: 1, favorite: true }]), [2, 1, 3, 0], "favourites first, then most worth, ties in the game's order");

const counts = inventoryCounts([
    { itemHrid: "/items/a", itemLocationHrid: "/item_locations/inventory", count: 10 },
    { itemHrid: "/items/c", enhancementLevel: 5, itemLocationHrid: "/item_locations/inventory", count: 1 },
    { itemHrid: "/items/c", itemLocationHrid: "/item_locations/body", count: 1 },
    { itemHrid: "/items/coin", itemLocationHrid: "/item_locations/inventory", count: 777 },
]);
assert.deepEqual([...counts], [["/items/a::0", 10], ["/items/c::5", 1], ["/items/coin::0", 777]], "worn items aren't counted");
assert.equal(inventoryWorth(counts, "bid", prices), 1000 + 800 + 777);
assert.equal(inventoryWorth(counts, "ask", prices), 1200 + 9000 + 777);
console.log("inventory-value: all passed");
import { tinyCoins } from "../src/format.js";
assert.deepEqual([950, 6000, 9540, 92500, 645000, 999700, 1234000, 7590000, 23200000, 180000000, 999.6e6, 2.1e9].map(tinyCoins), ["950", "6k", "9.5k", "93k", "645k", "1M", "1.2M", "7.6M", "23M", "180M", "1B", "2.1B"]);
console.log("tinyCoins: passed");
