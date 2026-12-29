// 🛒 The cart in a fake game page: the 🛒 button and its count, the list (order,
// quantity, cost), ▶ Buy opening the marketplace through the game's own handler,
// the bar at the bottom of the marketplace, a buy window's quantity filled in,
// the cart's items marked in the market's list, what a buy order fills coming
// off, the bar moving on when an item is all bought – and the cart shared with
// another device through the Pi (pi/server.mjs, run here).
// Usage: node test/cart-browser-test.mjs <screenshot-dir>
// MOBILE=1 runs it at iPhone size. BROWSER_PATH picks the browser (Chromium).
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { addItems, cartItems, emptyCart } from "../src/cart.js";
import { shortCoins } from "../src/format.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");
const character = fixtureCharacter();
character.myMarketListings = [{ id: 7, itemHrid: "/items/cheese", enhancementLevel: 0, isSell: false, orderQuantity: 100, filledQuantity: 40 }];
const CHAR = String(character.character.id);

const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: item.sellPrice || 1 } };
marketData["/items/cheese"][0] = { a: 50, b: 40 };
marketData["/items/egg"][0] = { a: 20, b: 15 };
marketData["/items/milk"][0] = { a: 10, b: 8 };

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The game page: a React root whose handler opens an item on the marketplace (as the game's does).
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script>
<style>body{background:#0b0e1a;color:#ddd;font-family:sans-serif;margin:0}</style></head><body>
<div id="root"><div id="market"></div></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  window.opened = [];
  const tile = (item) => '<div class="Item_itemContainer__x" data-item="' + item + '"><div class="Item_item__x"><svg width="40" height="40"><use href="/sprites/items.svg#' + item + '"></use></svg></div></div>';
  window.showMarket = (item) => {
    document.getElementById("market").innerHTML = '<div class="MarketplacePanel_marketplacePanel__x" style="width:360px;height:500px;padding:8px">' +
      '<div class="MarketplacePanel_marketItems__x" style="display:flex;gap:4px">' + ["cheese", "egg", "milk", "apple"].map(tile).join("") + '</div>' +
      (item ? '<div class="MarketplacePanel_currentItem__x" style="width:60px"><svg width="40" height="40"><use href="/sprites/items.svg#' + item + '"></use></svg></div><button>Buy</button>' : "") + '</div>';
  };
  document.getElementById("root")._reactRootContainer = { current: { stateNode: { handleGoToMarketplace: (hrid, level) => { window.opened.push(hrid + "|" + level); window.showMarket(hrid.split("/").pop()); } }, child: null } };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url.startsWith("/?")) {
        res.setHeader("content-type", "text/html");
        res.end(page_html);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ marketData, timestamp: Math.floor(Date.now() / 3600000) * 3600 + 360 }));
    } else if (req.url === "/sprites/items.svg") {
        res.setHeader("content-type", "image/svg+xml");
        res.end(`<svg xmlns="http://www.w3.org/2000/svg">${["cheese", "egg", "milk", "apple"].map((id, i) => `<symbol id="${id}" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="${["#f2c25b", "#eee", "#9cf", "#e55"][i]}"/></symbol>`).join("")}</svg>`);
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
const sockets = [];
new WebSocketServer({ server }).on("connection", (socket) => {
    sockets.push(socket);
    socket.send(JSON.stringify(character));
});
const sendAll = (message) => sockets.forEach((socket) => socket.readyState === 1 && socket.send(JSON.stringify(message)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// The Pi.
const KEY = "pi-key-".repeat(5);
const PI_PORT = 20000 + Math.floor(Math.random() * 20000);
const piUrl = `http://127.0.0.1:${PI_PORT}`;
const piData = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-cart-pi-"));
const pi = spawn("node", [path.join(root, "pi/server.mjs")], { env: { ...process.env, MWIA_KEY: KEY, MWIA_DATA: piData, PORT: String(PI_PORT), MWIA_MARKET_URL: `${origin}/game_data/marketplace.json`, MWIA_ORIGINS: origin, MWIA_ORDERS: "1" }, stdio: "ignore" });
let piUp = false;
for (let k = 0; k < 80 && !piUp; k++) {
    piUp = !!(await fetch(piUrl + "/status").then((r) => r.json()).catch(() => null))?.newest;
    if (!piUp) await wait(100);
}
check("the Pi runs", piUp);
const piCart = () => fetch(`${piUrl}/cart?character=${CHAR}`, { headers: { Authorization: `Bearer ${KEY}` } }).then((r) => r.json());
const link = `${origin}/#mwia-pi=${Buffer.from(JSON.stringify({ u: piUrl, k: KEY })).toString("base64url")}`;

// What this browser had in the cart before: three items (Cheese has a buy order already 40 filled).
const seeded = emptyCart();
addItems(seeded, [{ hrid: "/items/cheese", quantity: 120 }, { hrid: "/items/egg", quantity: 30, price: 18 }, { hrid: "/items/milk", quantity: 5 }], Date.now() - 60000);

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // The price history's database is cut off when the page is loaded again in the middle of a write: not what is tested here.
    page.on("console", (m) => { if ((m.type() === "error" || m.type() === "warn") && !/Failed to load resource|price history/.test(m.text())) errors.push(m.text()); });
    await page.setViewport(process.env.MOBILE ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1300, height: 900 });
    await page.goto(origin + "/?seed");
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await wait(300);
    await page.evaluate((key, cart) => localStorage.setItem(key, cart), `mwia-cart:${CHAR}`, JSON.stringify(seeded));
    await page.goto(link);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector(".mwia-cart-icon .mwia-loop-count")?.textContent === "3", { timeout: 5000 }).catch(() => {});
    check("the 🛒 button shows how many items wait", await page.$eval(".mwia-cart-icon", (b) => !b.classList.contains("mwia-hidden") && b.querySelector(".mwia-loop-count").textContent === "3").catch(() => false), await page.evaluate(() => JSON.stringify({ icon: document.querySelector(".mwia-cart-icon")?.outerHTML, keys: Object.keys(localStorage), cart: localStorage.getItem("mwia-cart:1"), seen: localStorage.getItem("mwia-cart-seen:1") })) + errors.join(" | "));

    // The cart reaches the Pi by itself (after the first sync).
    let onPi = null;
    for (let k = 0; k < 60; k++) {
        onPi = await piCart();
        if (cartItems(onPi.cart).length === 3) break;
        await wait(250);
    }
    check("the cart is on the Pi", cartItems(onPi.cart).length === 3, JSON.stringify(onPi));

    // Another device adds Apple and takes Milk out; the panel opening fetches it.
    const other = JSON.parse(JSON.stringify(onPi.cart));
    other.items["/items/milk::0"] = { ...other.items["/items/milk::0"], quantity: 0, deleted: true, at: Date.now() };
    addItems(other, [{ hrid: "/items/apple", quantity: 8 }], Date.now());
    const posted = await fetch(`${piUrl}/cart`, { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ character: CHAR, cart: other }) }).then((r) => r.json());
    check("the other device's cart merged on the Pi", posted.ok && cartItems(posted.cart).map((e) => e.itemHrid).join() === "/items/cheese,/items/egg,/items/apple");
    await page.evaluate(() => { const h = document.querySelector(".mwia-cart-icon"); h.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await page.waitForFunction(() => document.querySelectorAll(".mwia-cart-list li").length === 3 && /Apple/.test(document.querySelector(".mwia-cart-list").textContent), { timeout: 8000 }).catch(() => {});
    const rows = await page.$$eval(".mwia-cart-list li", (lis) => lis.map((li) => `${li.querySelector(".mwia-cart-name").textContent}:${li.querySelector(".mwia-cart-qty").value}:${li.querySelector(".mwia-cart-cost").textContent}`));
    check("the panel: the other device's change is here, with the cost at the asks", rows.join() === `Cheese:120:~${shortCoins(6000)},Egg:30:max 18,Apple:8:` + rows[2]?.split(":")[2] && !/Milk/.test(rows.join()), rows.join());
    check("the panel says it is shared through the Pi", await page.$eval(".mwia-cart-panel", (p) => /Shared through your Pi/.test(p.textContent)));
    await page.screenshot({ path: path.join(shotDir, `cart-panel${process.env.MOBILE ? "-mobile" : ""}.png`) });

    // Order and quantity.
    await page.click('.mwia-cart-list li:nth-child(3) [data-cart="up"]');
    await page.$eval(".mwia-cart-list li:nth-child(1) .mwia-cart-qty", (input) => { input.value = "100"; input.dispatchEvent(new Event("change", { bubbles: true })); });
    const after = await page.$$eval(".mwia-cart-list li", (lis) => lis.map((li) => `${li.querySelector(".mwia-cart-name").textContent}:${li.querySelector(".mwia-cart-qty").value}`).join());
    check("moved up, quantity changed", after === "Cheese:100,Apple:8,Egg:30", after);

    // ▶ Buy: the game's own handler opens Cheese; the panel closes, the bar shows it.
    await page.click('.mwia-cart-panel [data-cart="open"].mwia-cart-btn');
    await wait(400);
    check("▶ Buy opens the first item through the game's handler", (await page.evaluate(() => window.opened.join())) === "/items/cheese|0");
    const bar = () => page.$eval(".mwia-cart-bar", (b) => (getComputedStyle(b).display === "none" ? null : { text: b.textContent.replace(/\s+/g, " ").trim(), flash: b.classList.contains("mwia-cart-bar-flash") })).catch(() => null);
    let b = await bar();
    check("the bar: Cheese first, 1 of 3, how many and the cost", (b?.text || "").includes(`1/3 Cheese 100 to buy · ~${shortCoins(5000)}`) && (await page.$eval(".mwia-cart-panel", (p) => p.classList.contains("mwia-hidden"))), JSON.stringify(b));
    check("the bar has the item's icon, from the game's sprite", (await page.$eval(".mwia-cart-bar .mwia-cart-bar-icon use", (u) => u.getAttribute("href")).catch(() => null)) === "/sprites/items.svg#cheese");
    // A long name on a phone's width: the name is cut, never how many.
    const fits = await page.evaluate(() => {
        const bar = document.querySelector(".mwia-cart-bar");
        const name = bar.querySelector(".mwia-cart-bar-name"), qty = bar.querySelector(".mwia-cart-bar-qty");
        const [text, width] = [name.textContent, bar.style.width];
        name.textContent = "Basic Tailoring Charm of a very long name indeed";
        bar.style.width = "370px";
        const box = bar.querySelector(".mwia-cart-bar-item").getBoundingClientRect();
        const out = { cut: name.scrollWidth > name.clientWidth, whole: qty.scrollWidth <= qty.clientWidth, inside: qty.getBoundingClientRect().right <= box.right };
        name.textContent = text;
        bar.style.width = width;
        return out;
    });
    check("a long name is cut, the quantity stays whole", fits.cut && fits.whole && fits.inside, JSON.stringify(fits));
    const marked = await page.$$eval(".mwia-cart-target", (els) => els.map((e) => e.dataset.item).join());
    check("the cart's items marked in the market's list", marked === "cheese,egg,apple", marked);

    // The game's Buy Now window: the quantity comes from the cart.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", `<div class="buy-modal MarketplacePanel_modalContent__x" style="position:fixed;top:60px;left:40px;width:280px;background:#111;padding:8px;z-index:99"><div class="MarketplacePanel_header__x">Buy Now</div>
      <div><svg><use href="/sprites/items.svg#cheese"></use></svg></div><div>Quantity</div><div class="MarketplacePanel_quantityInputs__x"><input class="qty" value="1"></div><button>Buy</button></div>`));
    await wait(500);
    check("the buy window gets the cart's quantity and says so", (await page.$eval(".buy-modal .qty", (i) => i.value)) === "100" && /100 from your cart/.test(await page.$eval(".buy-modal .mwia-cart-note", (n) => n.textContent).catch(() => "")));
    await page.$eval(".buy-modal .qty", (i) => { i.value = "60"; });
    await wait(400);
    check("what you type after stays", (await page.$eval(".buy-modal .qty", (i) => i.value)) === "60");
    if (!process.env.MOBILE) await page.screenshot({ path: path.join(shotDir, "cart-market.png") });
    await page.evaluate(() => document.querySelector(".buy-modal").remove());

    // The old order fills 40 more (seen at login at 40, so 40 count), then a new one fills the rest.
    sendAll({ type: "market_listings_updated", endMarketListings: [{ id: 7, itemHrid: "/items/cheese", enhancementLevel: 0, isSell: false, orderQuantity: 100, filledQuantity: 80 }] });
    await wait(400);
    b = await bar();
    check("a fill comes off: 60 Cheese left", /Cheese 60 to buy/.test(b?.text || ""), JSON.stringify(b));
    sendAll({ type: "market_listings_updated", endMarketListings: [{ id: 8, itemHrid: "/items/cheese", enhancementLevel: 0, isSell: false, orderQuantity: 60, filledQuantity: 60 }] });
    await wait(400);
    b = await bar();
    const barIcons = await page.$$eval(".mwia-cart-bar .mwia-cart-bar-icon use", (list) => list.map((u) => u.getAttribute("href").split("#")[1]));
    check("all bought: the bar stays on Cheese with a ✓, Apple next", b?.flash && /✓ Cheese all boughtNext ▶/.test(b.text) && barIcons.join() === "cheese,apple" && (await page.evaluate(() => window.opened.length)) === 1, JSON.stringify(b));
    await wait(9000);
    check("…and stays there until you tap", /✓ Cheese/.test((await bar())?.text || ""));
    await page.screenshot({ path: path.join(shotDir, "cart-done.png") });
    await page.click(".mwia-cart-bar .mwia-cart-bar-item");
    await wait(300);
    b = await bar();
    check("the tap opens Apple; 1 of 2 now", (await page.evaluate(() => window.opened.at(-1))) === "/items/apple|0" && /1\/2 Apple 8 to buy/.test(b?.text || ""), JSON.stringify(b));
    await page.click('.mwia-cart-bar [data-cartbar="next"]');
    await wait(300);
    check("▶ steps to the next item (Egg) and opens it", (await page.evaluate(() => window.opened.at(-1))) === "/items/egg|0" && /2\/2 Egg/.test((await bar())?.text || ""));
    if (process.env.MOBILE) await page.screenshot({ path: path.join(shotDir, "cart-market-mobile.png") });
    check("a most to pay shows in the bar, amber when the lowest ask is over it", /max 18/.test((await bar())?.text || "") && (await page.$eval(".mwia-cart-bar .mwia-cart-max", (n) => n.classList.contains("mwia-cart-over"))) === (3 * (clientData.itemDetailMap["/items/egg"].sellPrice || 1) > 18), (await bar())?.text);
    // A Buy Listing window for an item with a price in the cart (a group's cheapest asks): quantity and price filled in.
    await page.evaluate(() => {
        document.body.insertAdjacentHTML("beforeend", `<div class="listing-modal Modal_modalContainer__x" style="position:fixed;top:60px;left:40px;width:300px;background:#111;padding:8px;z-index:99"><div class="MarketplacePanel_header__x">Buy Listing</div>
          <div><svg><use href="/sprites/items.svg#egg"></use></svg></div><div>Tradable range: 10 – 30</div><div>Price (Best Buy Offer: <span class="MarketplacePanel_bestPrice__x">15</span>)</div>
          <div class="MarketplacePanel_priceInputs__x"><button>Min</button><button>-</button><input class="price" value="16"><button>+</button><button>Max</button></div>
          <div>Quantity (You Can Afford: 2632)</div><div class="MarketplacePanel_quantityInputs__x"><button>1</button><input class="qty" value="1"><button>Max</button></div>
          <button>Post Buy Listing</button></div>`);
        const input = document.querySelector(".listing-modal .price");
        const [, minus, plus] = document.querySelectorAll(".listing-modal .MarketplacePanel_priceInputs__x button");
        minus.onclick = () => (input.value = String(Number(input.value) - 1));
        plus.onclick = () => (input.value = String(Number(input.value) + 1));
    });
    await page.waitForFunction(() => document.querySelector(".listing-modal .price").value === "18" && document.querySelector(".listing-modal .qty").value === "30", { timeout: 5000 }).catch(() => null);
    const listing = await page.evaluate(() => ({ price: document.querySelector(".listing-modal .price").value, qty: document.querySelector(".listing-modal .qty").value, note: document.querySelector(".listing-modal .mwia-cart-note")?.textContent || "" }));
    check("a Buy Listing gets the cart's quantity and price", listing.price === "18" && listing.qty === "30" && /30 at 18 from your cart/.test(listing.note), JSON.stringify(listing));
    if (!process.env.MOBILE) await page.screenshot({ path: path.join(shotDir, "cart-listing.png") });
    await page.evaluate(() => document.querySelector(".listing-modal").remove());
    check("the 🛒 count follows", (await page.$eval(".mwia-cart-icon .mwia-loop-count", (s) => s.textContent)) === "2");

    // The purchase reaches the Pi.
    for (let k = 0; k < 40; k++) {
        onPi = await piCart();
        if (!cartItems(onPi.cart).some((e) => e.itemHrid === "/items/cheese")) break;
        await wait(250);
    }
    check("what was bought is off the cart on the Pi too", cartItems(onPi.cart).map((e) => e.itemHrid).join() === "/items/apple,/items/egg", JSON.stringify(cartItems(onPi.cart).map((e) => e.itemHrid)));

    // Over a reload: kept, and the bar hides off the marketplace.
    await page.goto(origin + "/");
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await wait(500);
    check("kept over a reload; no bar off the marketplace", (await page.$eval(".mwia-cart-icon .mwia-loop-count", (s) => s.textContent)) === "2" && (await bar()) === null);
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    pi.kill();
    server.close();
}
if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All cart browser checks passed");
