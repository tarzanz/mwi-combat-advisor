// 🛒 The cart: topping up rather than doubling, order and moves, what buy
// orders fill (only as the page watches), stepping on, two devices merged
// through the Pi, and the Pi's store.
// Usage: node test/cart-test.mjs

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { addItems, cartCost, cartItems, cartKey, clearCart, emptyCart, mergeCarts, moveItem, noteFills, removeItem, setQuantity, stepFrom } from "../src/cart.js";
import { openCartStore } from "../pi/cart-store.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const names = (cart) => cartItems(cart).map((e) => `${e.itemHrid.split("/").pop()}${e.level ? "+" + e.level : ""}:${e.quantity}`).join(",");

const cart = emptyCart();
let out = addItems(cart, [{ hrid: "/items/catalyst_of_transmutation", quantity: 120 }, { hrid: "/items/cheese", quantity: 50.2 }, { hrid: "/items/cheese_sword", quantity: 1, enhancementLevel: 5 }], 1000);
check("added: three items, quantities rounded up, +levels apart", out.added.length === 3 && names(cart) === "catalyst_of_transmutation:120,cheese:51,cheese_sword+5:1", names(cart));
out = addItems(cart, [{ hrid: "/items/cheese", quantity: 30 }, { hrid: "/items/catalyst_of_transmutation", quantity: 200 }, { hrid: "/items/cheese_sword", quantity: 1 }, { hrid: "nope", quantity: 3 }, { hrid: "/items/egg", quantity: 0 }], 2000);
check("again: topped up, not doubled; less is left alone; +0 is another item", out.present.length === 1 && out.updated.length === 1 && out.added.length === 1 && out.failed.length === 2 && names(cart) === "catalyst_of_transmutation:200,cheese:51,cheese_sword+5:1,cheese_sword:1", names(cart));

moveItem(cart, cartKey("/items/cheese_sword", 0), -1, 3000);
moveItem(cart, cartKey("/items/cheese_sword", 0), -1, 3000);
check("moved up twice", names(cart) === "catalyst_of_transmutation:200,cheese_sword:1,cheese:51,cheese_sword+5:1", names(cart));
check("the first can't go up", !moveItem(cart, cartKey("/items/catalyst_of_transmutation"), -1));
check("stepping: next, round the end, before, and the first for an unknown key", stepFrom(cart, cartKey("/items/cheese")) === cartKey("/items/cheese_sword", 5) && stepFrom(cart, cartKey("/items/cheese_sword", 5)) === cartKey("/items/catalyst_of_transmutation") && stepFrom(cart, cartKey("/items/catalyst_of_transmutation"), -1) === cartKey("/items/cheese_sword", 5) && stepFrom(cart, "x") === cartKey("/items/catalyst_of_transmutation"));

setQuantity(cart, cartKey("/items/cheese"), 40, 4000);
check("quantity set", cartItems(cart).find((e) => e.itemHrid === "/items/cheese").quantity === 40);
setQuantity(cart, cartKey("/items/cheese_sword", 0), 0, 4000);
check("quantity 0 takes it out", !names(cart).includes("cheese_sword:"), names(cart));

// Buy orders: a login's full list is only seen; what fills after counts.
const listing = (id, item, filled, extra = {}) => ({ id, itemHrid: `/items/${item}`, enhancementLevel: 0, isSell: false, orderQuantity: 500, filledQuantity: filled, ...extra });
let r = noteFills(cart, [listing(1, "catalyst_of_transmutation", 80), listing(2, "cheese", 5)], {}, { full: true, now: 5000 });
check("login: fills seen, nothing counted", r.bought.length === 0 && r.seen[1] === 80 && names(cart).startsWith("catalyst_of_transmutation:200"));
r = noteFills(cart, [listing(1, "catalyst_of_transmutation", 130), listing(3, "cheese", 12), listing(4, "cheese", 3, { isSell: true }), listing(5, "egg", 9)], r.seen, { now: 6000 });
check("as it comes: the new fills of buy orders come off (not sell orders, not items outside the cart)", r.bought.length === 2 && names(cart) === "catalyst_of_transmutation:150,cheese:28,cheese_sword+5:1", names(cart) + " " + JSON.stringify(r.bought));
r = noteFills(cart, [listing(3, "cheese", 12)], r.seen, { now: 6500 });
check("the same fill again counts once", r.bought.length === 0);
r = noteFills(cart, [listing(3, "cheese", 60)], r.seen, { now: 7000 });
check("all bought: done and out of the cart, what was bought kept", r.bought[0]?.done && !names(cart).includes("cheese:") && cart.items[cartKey("/items/cheese")].bought === 60, JSON.stringify(cart.items[cartKey("/items/cheese")]));

check("cost at the cheapest asks, the unpriced counted apart", JSON.stringify(cartCost(cart, (h, l) => (h === "/items/catalyst_of_transmutation" ? 2000 : l ? null : 5))) === JSON.stringify({ total: 300000, priced: 1, unpriced: 1 }));

// Two devices: the later change wins, entry by entry; a removal reaches the other too.
const phone = mergeCarts(cart, null);
const desk = mergeCarts(cart, null);
setQuantity(phone, cartKey("/items/catalyst_of_transmutation"), 99, 8000);
removeItem(desk, cartKey("/items/cheese_sword", 5), 8100);
addItems(desk, [{ hrid: "/items/egg", quantity: 7 }], 8200);
setQuantity(desk, cartKey("/items/catalyst_of_transmutation"), 10, 7900);
const both = mergeCarts(phone, desk, 9000);
check("merged: the phone's later quantity, the desk's removal and new item", names(both) === "catalyst_of_transmutation:99,egg:7", names(both));
check("merged both ways alike", JSON.stringify(mergeCarts(desk, phone, 9000)) === JSON.stringify(both));
check("old removals are dropped after a month", !mergeCarts(both, null, 8100 + 31 * 24 * 3600 * 1000).items[cartKey("/items/cheese_sword", 5)]);
check("a malformed entry is left out", !mergeCarts({ items: { "x::0": { itemHrid: "x", quantity: 1, at: 1 }, [cartKey("/items/egg")]: { itemHrid: "/items/egg", level: 0, quantity: "a", at: 1 } } }, null).items["x::0"]);
clearCart(both, 9500);
check("emptied", cartItems(both).length === 0 && Object.values(both.items).every((e) => e.deleted));

// The Pi's store: merges, keeps over a restart, refuses what isn't a cart.
const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-cart-"));
let store = openCartStore(dir);
let put = store.put({ character: "123", cart: phone });
check("Pi: a device's cart taken", put.ok && put.changed && names(put.cart) === names(phone));
put = store.put({ character: "123", cart: desk });
check("Pi: the next device gets both merged", put.ok && names(put.cart) === "catalyst_of_transmutation:99,egg:7", names(put.cart));
check("Pi: the same again changes nothing", store.put({ character: "123", cart: desk }).changed === false);
store = openCartStore(dir);
check("Pi: kept over a restart, per character", names(store.get("123").cart) === "catalyst_of_transmutation:99,egg:7" && cartItems(store.get("456").cart).length === 0);
check("Pi: not a cart, or a strange character, refused", !store.put({ character: "123", cart: [] }).ok && !store.put({ character: "../x", cart: phone }).ok && !store.put({ cart: phone }).ok);

{
    const c = emptyCart();
    addItems(c, [{ hrid: "/items/egg", quantity: 855 }]);
    addItems(c, [{ hrid: "/items/egg", quantity: 240, price: 110, exact: true }]);
    check("a plan's price comes on what is there already", cartItems(c)[0].price === 110 && cartItems(c)[0].quantity === 855);
    addItems(c, [{ hrid: "/items/egg", quantity: 200, price: 110, exact: true }]);
    check("…and a plan that wants fewer sets it", cartItems(c)[0].quantity === 200);
    addItems(c, [{ hrid: "/items/egg", quantity: 100, price: 110 }]);
    check("others only top up", cartItems(c)[0].quantity === 200);
}

if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All cart checks passed");
