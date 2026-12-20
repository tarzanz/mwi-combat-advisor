// 🧮 Tiers tab: the Melee Charm you wear in all its tiers at each +level sold (the matrix),
// the cell you wear picked, a tapped cell lighting up what gives as much for less, a kind
// found by name, the stat chips, the choice kept (synced), ~ for a +level enhanced yourself,
// and the matrix at phone size (390 px: the first column stays, the rest scrolls).
// Usage: node test/tiers-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks another browser (Chromium).
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { statAt, statText } from "../src/tiers.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

// Melee 60: Expert (75) and up out of reach. An Advanced Melee Charm +2 worn.
const character = fixtureCharacter();
character.characterSkills.find((s) => s.skillHrid === "/skills/melee").level = 60;
character.characterItems.push({ hash: "charm1", itemHrid: "/items/advanced_melee_charm", itemLocationHrid: "/item_locations/charm", enhancementLevel: 2, count: 1 });

// Only these sell (the trainee charm doesn't, so no charm can be enhanced yourself here). Each
// tier's ask under what making it from the tier below costs, so every charm cell is bought ready.
const marketData = {
    "/items/basic_melee_charm": { 0: { a: 800e3, b: 700e3 } },
    "/items/advanced_melee_charm": { 0: { a: 6e6, b: 5e6 }, 3: { a: 22e6, b: 20e6 }, 7: { a: 50e6, b: 45e6 } },
    "/items/expert_melee_charm": { 0: { a: 40e6, b: 35e6 }, 5: { a: 45e6, b: 40e6 } },
    "/items/master_melee_charm": { 0: { a: 190e6, b: 180e6 } },
    "/items/grandmaster_melee_charm": { 0: { a: 560e6, b: 500e6 } },
    // Brushes: Cheese +5 for 50M, far over enhancing a 1k one yourself with cheap cheese and logs.
    "/items/cheese_brush": { 0: { a: 1000, b: 500 }, 5: { a: 50e6, b: 1e6 } },
    "/items/holy_brush": { 0: { a: 1.2e6, b: 1e6 } },
    "/items/cheese": { 0: { a: 10, b: 5 } },
    "/items/log": { 0: { a: 10, b: 5 } },
};

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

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
new WebSocketServer({ server }).on("connection", (s) => s.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const wait = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, { timeout }, arg).then(() => true, () => false);

// What the cells should say: the game's stat at each +level.
const items = clientData.itemDetailMap;
const mult = clientData.enhancementLevelTotalBonusMultiplierTable;
const pct = (hrid, level) => statAt(items[hrid], "meleeExperience", level, mult);
const adv7 = pct("/items/advanced_melee_charm", 7);
const exp5 = pct("/items/expert_melee_charm", 5);
if (!(exp5 >= adv7)) throw new Error(`the test wants Expert +5 (${exp5}) to give at least Advanced +7 (${adv7})`);

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, protocolTimeout: 300000, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
const cell = (tier, level) => `.mwia-tiers-grid tr:nth-child(${tier + 2}) .mwia-tiers-cell[data-cell$="#${level}"]`;
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1100, height: 900, deviceScaleFactor: 1 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");
    await page.evaluate(() => document.querySelector(".mwia-launcher").click());
    await page.click('[data-tab="tiers"]');
    check("the tab: the matrix of the kind you wear", await wait(page, () => !!document.querySelector(".mwia-tiers-grid") && /Melee Charm/.test(document.querySelector(".mwia-tiers h3")?.textContent || ""), null, 90000), await page.evaluate(() => document.querySelector(".mwia-body")?.textContent.slice(0, 300)));
    const grid = await page.evaluate(() => ({
        head: [...document.querySelectorAll(".mwia-tiers-grid tr:first-child th")].map((th) => th.textContent).join(" "),
        rows: [...document.querySelectorAll(".mwia-tiers-grid tr:not(:first-child) > th")].map((th) => th.textContent),
    }));
    check("columns: +0, each +level sold, the +2 you wear", grid.head.trim() === "+0 +2 +3 +5 +7", grid.head);
    check("rows: the six tiers, from Expert 🔒 (Melee 60)", grid.rows.join(",") === "Trainee,Basic,Advanced,Expert🔒,Master🔒,Grandmaster🔒", grid.rows.join(","));
    const text = (sel) => page.$eval(sel, (el) => el.textContent.replace(/\s+/g, " ").trim());
    check("a cell: its cost and what it gives", (await text(cell(2, 3))) === `22M${statText(pct("/items/advanced_melee_charm", 3), true)}`, await text(cell(2, 3)));
    check("no price: –", (await text(cell(0, 0))).startsWith("–"));
    // Yours picked: nobody sells Advanced +2, the cheapest with as much is Advanced +3.
    check("the cell you wear: picked, marked •", await page.$eval(cell(2, 2), (b) => b.classList.contains("mwia-tiers-pick") && b.textContent.includes("•")));
    const yoursLine = await text(".mwia-tiers-answer");
    check("…and the cheapest that gives as much", /Advanced Melee Charm \+2 · [\d.]+% Melee Experience · no price/.test(yoursLine) && /💡 Advanced Melee Charm \+3 gives [\d.]+% for 22M/.test(yoursLine), yoursLine);
    check("colours: Expert +5 nothing gives as much for less, Advanced +7 a little over it", await page.evaluate((a, b) => document.querySelector(a).classList.contains("mwia-tiers-front") && document.querySelector(b).classList.contains("mwia-tiers-near"), cell(3, 5), cell(2, 7)));
    await page.screenshot({ path: path.join(shotDir, "tiers-1-desktop.png") });

    // Tap Advanced +7: Expert +5 gives as much for less, and lights up.
    await page.click(cell(2, 7));
    await wait(page, (sel) => document.querySelector(sel)?.classList.contains("mwia-tiers-pick"), cell(2, 7));
    const line = await text(".mwia-tiers-answer");
    check("a tapped cell: what gives as much for less, by how much", /💡 Expert Melee Charm \+5 gives [\d.]+% for 45M \(−10%\)/.test(line), line);
    check("…lit in the matrix", await page.$eval(cell(3, 5), (b) => b.classList.contains("mwia-tiers-eq")));
    await page.click(cell(3, 5));
    await wait(page, (sel) => document.querySelector(sel)?.classList.contains("mwia-tiers-pick"), cell(3, 5));
    check("the frontier: ✓ nothing gives as much for less", /✓ Nothing gives as much for less/.test(await text(".mwia-tiers-answer")));

    // Another kind by name: Brush, its stats as chips; a stat chosen is kept.
    await page.type(".mwia-tiers-search", "brush");
    check("search: the kind by name with its tiers", await wait(page, () => /Brush Cheese–/.test(document.querySelector(".mwia-tiers-hit")?.textContent || "")));
    await page.click(".mwia-tiers-hit");
    check("…its matrix", await wait(page, () => /^🧮 Brush/.test(document.querySelector(".mwia-tiers h3")?.textContent || "")));
    const chips = await page.$$eval(".mwia-tiers-stats .mwia-tiers-chip", (c) => c.map((x) => x.textContent));
    check("…its stats to weigh, speed first", chips[0] === "Milking Speed" && chips.length >= 2, chips.join(", "));
    await page.evaluate(() => [...document.querySelectorAll(".mwia-tiers-stats .mwia-tiers-chip")][1].click());
    await wait(page, () => document.querySelectorAll(".mwia-tiers-stats .mwia-tiers-chip")[1]?.classList.contains("mwia-tiers-on"));
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-tiers") || "null"));
    check("the kind and the stat kept (synced as tiersView)", kept?.family === "/equipment_types/milking_tool|1|Brush" && kept.stats?.[kept.family]?.toLowerCase() === chips[1]?.replace(/\s+/g, "").toLowerCase(), JSON.stringify(kept));
    await page.evaluate(() => document.querySelector(".mwia-tiers-stats .mwia-tiers-chip").click());
    // Cheese Brush +5: enhanced yourself from a 1k one beats the 50M ask.
    const cheese5 = cell(0, 5);
    check("~ a +level enhanced yourself, under the ask", await wait(page, (sel) => /^~/.test(document.querySelector(sel)?.textContent || ""), cheese5), await page.evaluate((sel) => document.querySelector(sel)?.textContent, cheese5));
    await page.click(cheese5);
    await wait(page, (sel) => document.querySelector(sel)?.classList.contains("mwia-tiers-pick"), cheese5);
    const route = await text(".mwia-tiers-answer");
    check("…the tap says how (Make's route)", /buy \+0 & enhance/.test(route), route);

    // Back to yours with its chip; at phone size the matrix scrolls within the panel.
    await page.click('.mwia-tiers-mine [data-family="/equipment_types/charm|0|Melee Charm"]');
    await wait(page, () => /Melee Charm/.test(document.querySelector(".mwia-tiers h3")?.textContent || ""));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 500));
    const phone = await page.evaluate(() => {
        const s = document.querySelector(".mwia-tiers-scroll");
        const first = document.querySelector(".mwia-tiers-grid tr:nth-child(2) > th");
        return { page: document.documentElement.scrollWidth, body: document.querySelector(".mwia-body").scrollWidth, bodyW: document.querySelector(".mwia-body").clientWidth, sticky: getComputedStyle(first).position, inside: s.getBoundingClientRect().right <= 390 };
    });
    check("phone: the panel doesn't widen (the matrix scrolls in its box)", phone.page <= 390 && phone.body <= phone.bodyW && phone.inside, JSON.stringify(phone));
    check("phone: the tier column stays put", phone.sticky === "sticky");
    await page.screenshot({ path: path.join(shotDir, "tiers-2-phone.png") });
    check("no page errors", errors.length === 0, errors.join(" | "));
} catch (error) {
    console.log("FAIL test threw — " + (error.stack || error));
    failures++;
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "all checks passed");
process.exit(failures ? 1 : 0);
