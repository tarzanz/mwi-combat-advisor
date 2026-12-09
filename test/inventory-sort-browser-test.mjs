// The inventory sorted by worth: a row above the game's inventory (Bid · Ask ·
// Off), each stack's worth on it, each category's in its heading, the most worth
// first within a category (favourites first), kept across a reload.
// Usage: node test/inventory-sort-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks another browser (Chromium).
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const character = fixtureCharacter();
const INV = "/item_locations/inventory";
const own = (id, count, level = 0) => ({ hash: `${id}:${level}`, itemHrid: `/items/${id}`, itemLocationHrid: INV, count, enhancementLevel: level });
character.characterItems = character.characterItems.filter((i) => i.itemLocationHrid !== INV);
character.characterItems.push(own("cheese", 50), own("linen_fabric", 268), own("egg", 3), own("milk", 1000), own("cheese_sword", 1, 3), own("coin", 1234567));

const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) {
    const vendor = item.sellPrice || 1;
    marketData[item.hrid] = { 0: { a: 3 * vendor, b: 2.5 * vendor } };
}
marketData["/items/milk"] = { 0: { a: 100, b: 5 } }; // at the asks milk is worth the most

// The game's inventory: a grid a category, a heading, the tiles (class names with hashes, as the game's).
const tile = (id, count, extra = "") => `<div class="Item_itemContainer__x7kH1"><div class="Item_item__2De2O Item_clickable__3viV6" data-id="${id}"><div class="Item_iconContainer__5z7j4"><svg><use href="/sprites/items.svg#${id}"></use></svg></div>${extra}<div class="Item_count__1HVvv">${count}</div></div></div>`;
const grid = (label, tiles) => `<div class="Inventory_itemGrid__20YAH" style="display:flex;flex-wrap:wrap;gap:4px"><div class="Inventory_label__XEOAx" style="flex-basis:100%"><button class="Inventory_categoryButton__35s1x">${label}</button></div>${tiles}</div>`;
const inventory = `<div class="Inventory_inventory__17CH2"><div class="Inventory_items__6SXv0">${grid("Currencies", tile("coin", "1.2M"))}${grid("Resources", tile("cheese", 50) + tile("linen_fabric", 268) + tile("egg", 3, '<div class="Item_markBadges__x"><img alt="Favorite"></div>') + tile("milk", "1K"))}${grid("Equipment", tile("cheese_sword", 1, '<div class="Item_enhancementLevel__x">+3</div>'))}</div></div>
<div id="elsewhere" style="display:flex;gap:4px;margin-top:8px">${tile("heal", 1, '<div class="Item_markBadges__x"><img alt="Locked" style="width:14px;height:14px"></div>')}${tile("holy_sword", 1)}${tile("linen_fabric", 5)}</div>
<div class="Item_actionMenu__x" style="background:#333;padding:4px;width:200px"><div class="Item_name__x">Holy Sword</div><button>View Marketplace</button></div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script>
<style>.Item_itemContainer__x7kH1{width:64px;height:64px;background:#2a3050}.Item_item__2De2O{display:grid;width:64px;height:64px}.Item_count__1HVvv{grid-area:1/1;align-self:end;justify-self:end}.Item_enhancementLevel__x{grid-area:1/1;align-self:start;justify-self:start}.Item_iconContainer__5z7j4{grid-area:1/1;place-self:center}.Item_iconContainer__5z7j4 svg{width:40px;height:40px}.Item_enhancementLevel__x{font-size:11px;padding:1px 3px}.Item_markBadges__x{grid-area:1/1;align-self:end;justify-self:start;font-size:9px}.Item_markBadges__x img{width:12px;height:12px}</style></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">${inventory}</div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

let socket = null;
const server = http.createServer((req, res) => {
    if (req.url === "/") {
        res.setHeader("content-type", "text/html");
        res.end(page_html);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ marketData }));
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (s) => {
    socket = s;
    s.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };
const wait = (page, fn, arg) => page.waitForFunction(fn, { timeout: 10000 }, arg).then(() => true, () => false);

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
// The Resources tiles left to right, as drawn; each tile's worth label.
const shown = () => {
    const g = [...document.querySelectorAll('[class*="Inventory_itemGrid"]')][1];
    return [...g.querySelectorAll("[data-id]")].sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left || a.getBoundingClientRect().top - b.getBoundingClientRect().top).map((t) => t.dataset.id).join(",");
};
const labels = () => Object.fromEntries([...document.querySelectorAll("[data-id]")].map((t) => [t.dataset.id, t.querySelector(".mwia-inv-value")?.textContent || ""]));
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");

    check("a row above the inventory, Bid on by default", await wait(page, () => document.querySelector(".mwia-inv-sort")?.nextElementSibling?.matches('[class*="Inventory_items"]') && document.querySelector('.mwia-inv-sort [data-inv-sort="bid"]').classList.contains("mwia-on")));
    check("worth on the tiles", await wait(page, () => document.querySelector('[data-id="linen_fabric"] .mwia-inv-value')?.textContent === "16k"));
    let l = await page.evaluate(labels);
    check("each stack at the bids (vendor-priced floor, +0 bid for an enhanced one)", l.cheese === "1k" && l.milk === "5k" && l.egg === "8" && l.cheese_sword === "360" && l.coin === "1.2M", JSON.stringify(l));
    let order = await page.evaluate(shown);
    check("the most worth first, the favourite before all", order === "egg,linen_fabric,milk,cheese", order);
    const head = await page.evaluate(() => [...document.querySelectorAll(".mwia-inv-cat")].map((c) => c.textContent).join("|"));
    check("each category's worth in its heading", head === "1.23M|22.1k|360", head);
    const total = await page.evaluate(() => document.querySelector(".mwia-inv-total").textContent);
    check("all of it in the row", total === "all 1.26M at the bids", total);
    const apart = await page.evaluate(() => {
        const v = document.querySelector('[data-id="cheese_sword"] .mwia-inv-value').getBoundingClientRect();
        const lv = document.querySelector('[data-id="cheese_sword"] [class*="Item_enhancementLevel"]').getBoundingClientRect();
        const tile = document.querySelector('[data-id="cheese_sword"]').getBoundingClientRect();
        return v.left >= lv.right && tile.right - v.right < 4 && v.top - tile.top < 4;
    });
    check("the worth in the top right corner, clear of the +level", apart);
    await page.screenshot({ path: path.join(shotDir, "invsort-1-bid.png") });

    // More cheese comes: it moves up.
    socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [own("cheese", 5000)] }));
    check("new counts re-sort", await wait(page, () => document.querySelector('[data-id="cheese"] .mwia-inv-value')?.textContent === "100k"));
    order = await page.evaluate(shown);
    check("cheese now first after the favourite", order === "egg,cheese,linen_fabric,milk", order);

    await page.click('[data-inv-sort="ask"]');
    check("Ask: worth at the asks", await wait(page, () => document.querySelector('[data-id="milk"] .mwia-inv-value')?.textContent === "100k" && /at the asks/.test(document.querySelector(".mwia-inv-total").textContent)));
    order = await page.evaluate(shown);
    check("Ask re-sorts", order === "egg,cheese,milk,linen_fabric" || order === "egg,milk,cheese,linen_fabric", order);

    await page.click('[data-inv-sort="off"]');
    check("Off: the game's order and no labels", await wait(page, () => !document.querySelector(".mwia-inv-value, .mwia-inv-cat")));
    order = await page.evaluate(shown);
    check("the game's order back", order === "cheese,linen_fabric,egg,milk", order);
    await page.screenshot({ path: path.join(shotDir, "invsort-2-off.png") });

    await page.click('[data-inv-sort="bid"]');
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data");
    check("the choice is kept across a reload", await wait(page, () => document.querySelector('.mwia-inv-sort [data-inv-sort="bid"]')?.classList.contains("mwia-on") && !!document.querySelector(".mwia-inv-value")));
    await page.click('[data-inv-sort="off"]');
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data");
    await new Promise((r) => setTimeout(r, 800));
    check("Off kept too", await page.evaluate(() => document.querySelector('.mwia-inv-sort [data-inv-sort="off"]')?.classList.contains("mwia-on") && !document.querySelector(".mwia-inv-value")));
    // The level an item needs, bottom left, everywhere: red when you don't have it, past the lock badge; the menu says what is missing.
    await page.waitForFunction(() => document.querySelectorAll("#elsewhere .mwia-lvl").length === 2, { timeout: 5000 }).catch(() => null);
    const lv = await page.evaluate(() => {
        const at = (id) => document.querySelector(`[data-id="${id}"] .mwia-lvl`);
        const heal = at("heal");
        const lock = document.querySelector('[data-id="heal"] [class*="Item_markBadges"]').getBoundingClientRect();
        return { sword: at("cheese_sword")?.textContent, swordShort: at("cheese_sword")?.classList.contains("mwia-lvl-short"), heal: heal?.textContent, healShort: heal?.classList.contains("mwia-lvl-short"), clear: heal ? heal.getBoundingClientRect().left >= lock.right - 1 : false, holy: at("holy_sword")?.textContent, fabric: !!at("linen_fabric"), menu: document.querySelector(".mwia-lvl-why")?.textContent || "" };
    });
    check("gear and books show the level they need; none on a material", lv.sword === "1" && !lv.swordShort && lv.heal === "20" && lv.holy === "80" && !lv.fabric, JSON.stringify(lv));
    check("red when you don't have it, past the game's lock badge", lv.healShort && lv.clear, JSON.stringify(lv));
    check("the item's menu says what is missing", /^🔒 Needs Melee 80 – you have 1$/.test(lv.menu), lv.menu);
    await page.screenshot({ path: path.join(shotDir, "item-levels.png") });
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
