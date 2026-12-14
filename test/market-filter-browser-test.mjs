// The Marketplace's role / level filter: a row over the game's item grid (gear and books only),
// tiles hidden by role, Lv from–to and Can wear, how many it shows, kept across a reload.
// Usage: node test/market-filter-browser-test.mjs <screenshot-dir>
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
const marketData = {};
const tile = (id) => `<div class="Item_itemContainer__x7kH1"><div class="Item_item__2De2O Item_clickable__3viV6" data-id="${id}"><div class="Item_iconContainer__5z7j4"><svg><use href="/sprites/items.svg#${id}"></use></svg></div></div></div>`;
const GEAR = ["royal_fire_robe_top", "tome_of_healing", "rainbow_plate_body", "griffin_bulwark", "gobo_chaps", "cheese_sword", "holy_brush", "ring_of_critical_strike"];
const market = `<div class="MarketplacePanel_marketplacePanel__x"><div class="MarketplacePanel_itemSelection__x"><div class="TabsComponent_tabPanel__x"><div class="MarketplacePanel_marketItems__D4k7e" style="display:flex;flex-wrap:wrap;gap:4px">${GEAR.map(tile).join("")}</div></div></div></div>
<div id="resources" style="display:none"><div class="MarketplacePanel_marketItems__D4k7e" style="display:flex;gap:4px">${["cheese", "milk"].map(tile).join("")}</div></div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script>
<style>.Item_itemContainer__x7kH1{width:64px;height:64px;background:#2a3050}.Item_item__2De2O{display:grid;width:64px;height:64px}.Item_iconContainer__5z7j4{grid-area:1/1;place-self:center}.Item_iconContainer__5z7j4 svg{width:40px;height:40px}</style></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game" style="width:360px">${market}</div>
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
const visible = () => [...document.querySelectorAll('.MarketplacePanel_marketplacePanel__x [data-id]')].filter((t) => t.closest(".Item_itemContainer__x7kH1").style.display !== "none").map((t) => t.dataset.id).join(",");
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");
    check("a row right over the gear grid, All on", await wait(page, () => document.querySelector(".mwia-mkt-filter")?.nextElementSibling?.matches('[class*="MarketplacePanel_marketItems"]') && document.querySelector('[data-mkt-role=""]').classList.contains("mwia-on")));
    check("everything shown at first", (await page.evaluate(visible)) === GEAR.join(","));
    await page.click('[data-mkt-role="magic"]');
    check("Magic: the robe, the healer's tome, the ring", await wait(page, (w) => document.querySelector(".mwia-mkt-count").textContent === "3/8", null), await page.evaluate(visible));
    check("…and only those", (await page.evaluate(visible)) === "royal_fire_robe_top,tome_of_healing,ring_of_critical_strike", await page.evaluate(visible));
    await page.click('[data-mkt-role="tank"]');
    await wait(page, () => document.querySelector('[data-mkt-role="tank"]').classList.contains("mwia-on"));
    await new Promise((r) => setTimeout(r, 400));
    check("Tank: plate, bulwark, ring", (await page.evaluate(visible)) === "rainbow_plate_body,griffin_bulwark,ring_of_critical_strike", await page.evaluate(visible));
    await page.click('[data-mkt-role=""]');
    await page.type('[data-mkt="min"]', "60");
    await new Promise((r) => setTimeout(r, 500));
    check("Lv 60–: what needs 60 or more, and the ring (needs nothing)", (await page.evaluate(visible)) === "royal_fire_robe_top,rainbow_plate_body,griffin_bulwark,holy_brush,ring_of_critical_strike", await page.evaluate(visible));
    await page.click('[data-mkt="min"]', { clickCount: 3 });
    await page.keyboard.press("Backspace");
    await page.click("[data-mkt-wear]");
    await new Promise((r) => setTimeout(r, 500));
    check("Can wear: the level-1 sword, chaps? no (ranged 35), the ring", (await page.evaluate(visible)) === "cheese_sword,ring_of_critical_strike", await page.evaluate(visible));
    await page.screenshot({ path: path.join(shotDir, "market-filter.png") });
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data");
    check("kept across a reload", await wait(page, () => document.querySelector("[data-mkt-wear]")?.classList.contains("mwia-on") && document.querySelector(".mwia-mkt-count")?.textContent === "2/8"));
    check("synced with the settings", await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-market-filter") || "{}").wearable === true));
    await page.evaluate(() => { document.querySelector(".MarketplacePanel_marketplacePanel__x").style.display = "none"; document.getElementById("resources").style.display = ""; document.body.appendChild(document.createElement("i")); });
    await new Promise((r) => setTimeout(r, 600));
    check("no row over Resources, nothing hidden there", await page.evaluate(() => !document.querySelector(".mwia-mkt-filter") && [...document.querySelectorAll("#resources .Item_itemContainer__x7kH1")].every((t) => t.style.display !== "none")));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
