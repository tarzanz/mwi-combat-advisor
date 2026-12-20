// Your settings shared between two devices through the Pi (pi/server.mjs, run
// here): a newly linked device takes the Pi's (Skilling's XP/gold focus) and
// keeps what only suits it (accuracy, the skill shown); a change on one device
// reaches the other – the focus slider, the items you keep, the inventory's sort.
// (Waits are generous: the Pi may be busy with its own runs.)
// Usage: node test/prefs-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks the browser (Chromium).
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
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
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2 * (item.sellPrice || 1) } };

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(200)) if (await fn()) return true;
    return false;
};

const inventory = `<div class="Inventory_items__6SXv0"><div class="Inventory_itemGrid__20YAH" style="display:flex"><div class="Item_itemContainer__x"><div class="Item_item__x Item_clickable__x"><svg width="30" height="30"><use href="/sprites/items.svg#egg"></use></svg><div class="Item_count__x">5</div></div></div></div></div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">${inventory}</div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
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
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (socket) => socket.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// The Pi, with a focus set earlier on another device.
const KEY = "pi-key-".repeat(5);
const PI_PORT = 20000 + Math.floor(Math.random() * 20000);
const piUrl = `http://127.0.0.1:${PI_PORT}`;
const piData = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-prefs-pi-"));
const pi = spawn("node", [path.join(root, "pi/server.mjs")], { env: { ...process.env, MWIA_KEY: KEY, MWIA_DATA: piData, PORT: String(PI_PORT), MWIA_MARKET_URL: `${origin}/game_data/marketplace.json`, MWIA_ORIGINS: origin, MWIA_ORDERS: "1" }, stdio: "ignore" });
const auth = { Authorization: `Bearer ${KEY}` };
check("the Pi runs", await until(async () => !!(await fetch(piUrl + "/status").then((r) => r.json()).catch(() => null))?.newest, 8000));
const piPrefs = () => fetch(`${piUrl}/prefs`, { headers: auth }).then((r) => r.json()).then((j) => j.prefs);
const seeded = await fetch(`${piUrl}/prefs`, { method: "POST", headers: { ...auth, "Content-Type": "application/json" }, body: JSON.stringify({ prefs: { v: { "s.skillingGold": 30 }, at: { "s.skillingGold": Date.now() - 3600000 } } }) }).then((r) => r.json());
check("the Pi takes settings", seeded.ok && seeded.prefs.v["s.skillingGold"] === 30, JSON.stringify(seeded));
const link = `${origin}/#mwia-pi=${Buffer.from(JSON.stringify({ u: piUrl, k: KEY })).toString("base64url")}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
const errors = [];
async function device(seed, { hangDatabase = false } = {}) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    // A browser whose database never opens (Safari now and then): the price history can't load.
    if (hangDatabase) await page.evaluateOnNewDocument(() => { indexedDB.open = () => ({}); });
    page.on("pageerror", (e) => errors.push(String(e)));
    // The 📈 plan's and the Labyrinth's uploads would start the Pi's heavy runs (slow on a small machine): not part of this test.
    await page.setRequestInterception(true);
    page.on("request", (req) => (/\/(snapshot|labyrinth|combat-plan)/.test(new URL(req.url()).pathname) && req.url().startsWith(piUrl) ? req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST" }, body: "{}" }) : req.continue()));
    await page.setViewport({ width: 1200, height: 900 });
    if (seed) {
        await page.goto(origin + "/?seed");
        await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 60000 });
        await page.evaluate((seed) => Object.entries(seed).forEach(([k, v]) => localStorage.setItem(k, v)), seed);
    }
    await page.goto(link);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 60000 });
    return page;
}
const settingsOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("mwia-settings") || "{}"));
const focus = (page) => page.evaluate(() => document.querySelector('[data-setting="skillingGold"]')?.value);
const comeBack = (page) => page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
async function openSkilling(page) {
    await page.click(".mwia-launcher");
    await page.waitForSelector('[data-tab="skilling"]');
    await page.click('[data-tab="skilling"]');
    return until(() => focus(page));
}

try {
    // Device A had its own settings before it was linked: the Pi's lead.
    const a = await device({ "mwia-settings": JSON.stringify({ skillingGold: 80, accuracy: "high", skillingSkill: "milking" }), "mwia-keep": JSON.stringify(["/items/egg#0"]) });
    check("A takes the Pi's focus on linking", await until(async () => (await settingsOf(a)).skillingGold === 30), JSON.stringify(await settingsOf(a)));
    const sa = await settingsOf(a);
    check("A keeps what suits only it (accuracy, the skill shown)", sa.accuracy === "high" && sa.skillingSkill === "milking", JSON.stringify(sa));
    let p = await piPrefs();
    check("what the Pi lacked comes from A (the items kept); A's own stay off the Pi", JSON.stringify(p.v.keep) === '["/items/egg#0"]' && !("s.accuracy" in p.v) && !("s.skillingSkill" in p.v) && p.v["s.skillingGold"] === 30 && p.v.invSort === "bid", JSON.stringify(p.v));

    // Device B, new: gets it all.
    const b = await device(null);
    check("B gets the focus and the items kept", await until(async () => (await settingsOf(b)).skillingGold === 30 && (await b.evaluate(() => localStorage.getItem("mwia-keep"))) === '["/items/egg#0"]'));
    check("B shows the Pi's focus", (await openSkilling(b)) && (await focus(b)) === "30", await focus(b));

    // A moves the slider: the Pi gets it a few seconds later, B on coming back to the page.
    check("A's Skilling tab", await openSkilling(a));
    await a.$eval('[data-setting="skillingGold"]', (input) => { input.value = "60"; input.dispatchEvent(new Event("change", { bubbles: true })); });
    check("the Pi has A's new focus", await until(async () => Number((await piPrefs()).v["s.skillingGold"]) === 60));
    await wait(5500);
    await comeBack(b);
    check("B takes it, and its slider shows it", await until(async () => Number((await settingsOf(b)).skillingGold) === 60 && (await focus(b)) === "60"), JSON.stringify({ s: (await settingsOf(b)).skillingGold, f: await focus(b) }));
    await b.screenshot({ path: path.join(shotDir, "prefs-b-skilling.png") });

    // B turns the inventory's sort off: A follows.
    await b.click(".mwia-launcher"); // the panel away
    await b.click('[data-inv-sort="off"]');
    check("the Pi has B's sort", await until(async () => (await piPrefs()).v.invSort === "off"));
    await wait(5500);
    await comeBack(a);
    check("A's inventory follows", await until(() => a.evaluate(() => localStorage.getItem("mwia-inv-sort") === "off" && document.querySelector('.mwia-inv-sort [data-inv-sort="off"]')?.classList.contains("mwia-on"))));

    // A plans Cotton Fabric in the 🔨 Make tab: B has it too (per character, "makePlan.<id>").
    const charKey = `mwia-make:${character.character.id}`;
    if (await a.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await a.click(".mwia-launcher");
    await a.click('[data-tab="make"]');
    await a.waitForSelector(".mwia-make-search", { timeout: 15000 });
    await a.type(".mwia-make-search", "Cotton Fabric");
    await a.waitForSelector('.mwia-make-hit[data-hrid="/items/cotton_fabric"]', { timeout: 10000 });
    await a.click('.mwia-make-hit[data-hrid="/items/cotton_fabric"]');
    check("the Pi has A's Make plan", await until(async () => (await piPrefs()).v[`makePlan.${character.character.id}`]?.targets?.[0]?.hrid === "/items/cotton_fabric"), JSON.stringify((await piPrefs()).v[`makePlan.${character.character.id}`]));
    await wait(5500);
    await comeBack(b);
    check("B gets A's Make plan", await until(() => b.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.targets?.[0]?.hrid === "/items/cotton_fabric", charKey)));
    if (await b.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await b.click(".mwia-launcher");
    await b.click('[data-tab="make"]');
    check("B's Make tab shows it", await until(() => b.evaluate(() => /Cotton Fabric/.test(document.querySelector(".mwia-make-targets")?.innerText || ""))));

    p = await piPrefs();
    check("A's accuracy never reached the Pi", !("s.accuracy" in p.v));

    // Device C, whose database never opens: its settings still come from the Pi (the price history is given up after 10 s).
    const c = await device(null, { hangDatabase: true });
    check("C, without its price history, still gets the focus and the Make plan", await until(async () => Number((await settingsOf(c)).skillingGold) === 60 && (await c.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null")?.targets?.[0]?.hrid, charKey)) === "/items/cotton_fabric", 45000), JSON.stringify(await settingsOf(c)));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
    pi.kill();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
