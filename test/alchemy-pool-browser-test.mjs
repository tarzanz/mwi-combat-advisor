// Items that transmute alike as one Skilling row (the ten level-20 books): the
// row, its buy from the cheapest asks of the books read (one Buy Listing price
// for all), the members still to read, 🛒 Materials with each book and its
// price, and ⛓ Run chain with every book bought.
// Usage: node test/alchemy-pool-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks the browser (Firefox by default, or Chromium).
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
character.characterSkills.push({ skillHrid: "/skills/alchemy", level: 60, experience: clientData.levelExperienceTable[60] });
character.characterItems.push({ hash: "heal", itemHrid: "/items/heal", itemLocationHrid: "/item_locations/inventory", count: 20, enhancementLevel: 0 });
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2 * (item.sellPrice || 1) } };
const ASKS = { cleave: 900, impale: 950, heal: 1000, sweep: 1100, aqua_arrow: 1200, flame_arrow: 1300, flame_blast: 1400, ice_spear: 1500, rain_of_arrows: 1600 };
for (const [b, a] of Object.entries(ASKS)) marketData[`/items/${b}`] = { 0: { a, b: Math.round(a * 0.9) } };
marketData["/items/toxic_pollen"] = { 0: { a: 32000, b: 30000 } }; // what makes it pay

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;
const sockets = [];
const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url.startsWith("/?")) {
        res.setHeader("content-type", "text/html");
        res.end(page_html);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ marketData, timestamp: Math.floor(Date.now() / 1000) }));
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (socket) => {
    sockets.push(socket);
    socket.send(JSON.stringify(character));
});
const sendAll = (m) => sockets.forEach((s) => s.readyState === 1 && s.send(JSON.stringify(m)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;
const book = (id, asks) => ({ type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: `/items/${id}`, orderBooks: [{ asks: asks.map(([price, quantity]) => ({ price, quantity })), bids: [{ price: 800, quantity: 5 }] }] } });

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
const ROW = '.mwia-skill-row[data-hrid="/actions/alchemy/transmute#pool:/items/aqua_arrow"]';
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 900, height: 1400 });
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    // Two books read on the market: Cleave 30 at 900 then dear, Impale 100 from 950.
    sendAll(book("cleave", [[900, 30], [1150, 2000]]));
    sendAll(book("impale", [[950, 40], [1000, 60]]));
    await wait(300);
    await page.click(".mwia-launcher");
    await page.waitForSelector('[data-tab="skilling"]');
    await page.click('[data-tab="skilling"]');
    await page.waitForSelector('[data-setting="skillingSkill"]', { timeout: 20000 });
    await page.select('[data-setting="skillingSkill"]', "alchemy");
    const found = await page.waitForSelector(ROW, { timeout: 30000 }).then(() => true, () => false);
    if (!found && (await page.$('[data-action="skilling-all"]'))) await page.click('[data-action="skilling-all"]');
    check("one row for the ten level-20 books", await page.waitForSelector(ROW, { timeout: 20000 }).then(() => true, () => false), await page.$$eval(".mwia-skill-row", (r) => r.map((x) => x.dataset.hrid).filter((h) => /transmute/.test(h)).slice(0, 8).join(" ")));
    const names = await page.$$eval(".mwia-skill-row", (r) => r.map((x) => x.querySelector("summary")?.textContent || ""));
    check("named for its cheapest book, no row for each book", names.some((n) => /Transmute Cleave & 9 alike/.test(n)) && !names.some((n) => /Transmute (Heal|Impale)\b(?! &)/.test(n)), names.filter((n) => /Transmute/.test(n)).slice(0, 5).join(" | "));
    await page.$eval(`${ROW} summary`, (s) => s.click());
    await page.waitForSelector(`${ROW} .mwia-skill-detail`, { timeout: 5000 }).catch(() => null);
    const detail = await page.$eval(`${ROW} .mwia-skill-detail`, (n) => n.textContent).catch(() => "");
    check("the buy: the cheapest of the books read, one Buy Listing price", /of 10 alike, the cheapest first: [\d,]+ (Cleave|Impale)/.test(detail) && /a Buy Listing of each at/.test(detail), detail.match(/To buy:[^.]*\./)?.[0] || detail.slice(0, 300));
    check("what you have counts (the 20 Heal), the books not read are named", /read the order book of [^–]*Heal/.test(detail), detail.match(/read the order book[^)]*\)/)?.[0] || "");
    await page.$eval(ROW, (r) => r.scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, "alchemy-pool-row.png"), fullPage: false });
    // 🛒 Materials: each book with its price.
    await page.$eval(`${ROW} [data-action="skilling-cart"]`, (b) => b.click());
    await wait(400);
    const cart = await page.evaluate(() => {
        const k = Object.keys(localStorage).find((x) => x.startsWith("mwia-cart:"));
        return Object.values(JSON.parse(localStorage.getItem(k) || "{}").items || {}).filter((e) => !e.deleted).map((e) => [e.itemHrid.split("/").pop(), e.quantity, e.price || 0]);
    });
    const prices = new Set(cart.filter(([i]) => i !== "catalyst_of_transmutation" && i !== "prime_catalyst").map(([, , p]) => p));
    check("🛒: the books with their quantities and one price", cart.some(([i]) => i === "cleave") && cart.some(([i]) => i === "impale") && prices.size === 1 && [...prices][0] >= 950, JSON.stringify(cart));
    // ⛓ Run chain: every book bought goes in.
    const spec = await page.$eval(`${ROW} [data-action="alchemy-chain"]`, (b) => JSON.parse(b.dataset.chain)).catch(() => null);
    const steps = (spec?.steps || []).map((s) => s.itemHrid.split("/").pop());
    check("⛓ Run chain: the books bought and the ones you have are steps", ["cleave", "impale", "heal"].every((b) => steps.includes(b)), steps.join());
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
