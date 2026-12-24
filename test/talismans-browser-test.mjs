// Talismans on a phone: the Overview's belt slots, a slotted talisman's change picked up from the game's
// message, and the Upgrades tab's 🔮 table of modifiers.
// Usage: node test/talismans-browser-test.mjs <screenshot-dir>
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
for (const [table, rows] of Object.entries(JSON.parse(readFileSync(path.join(root, "test/fixtures/patch-2026-12-24.json"), "utf8")))) Object.assign((clientData[table] ||= {}), rows);
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");
const character = fixtureCharacter();
character.characterItems.push({ hash: "belt", itemHrid: "/items/talisman_belt", itemLocationHrid: "/item_locations/belt", count: 1, enhancementLevel: 0 });
const talisman = { id: 7, slotIndex: 0, talismanTypeHrid: "/talisman_types/combat", modifiers: [{ hrid: "/talisman_modifiers/magic_damage", grade: 2 }] };
character.characterTalismans = [talisman];
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2 * (item.sellPrice || 1) } };
let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const pageHtml = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif">
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;
const files = {
    "/": ["text/html", pageHtml],
    "/advisor.user.js": ["text/javascript", userscript],
    "/client-data.json": ["application/json", JSON.stringify(clientData)],
    "/game_data/marketplace.json": ["application/json", JSON.stringify({ marketData, timestamp: Math.floor(Date.now() / 1000) })],
};
const server = http.createServer((req, res) => {
    const file = files[req.url.split("?")[0]];
    if (!file) return void res.writeHead(404).end();
    res.writeHead(200, { "content-type": file[0] }).end(file[1]);
});
let game = null;
new WebSocketServer({ server }).on("connection", (socket) => {
    game = socket;
    socket.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await puppeteer.launch({ browser: "chrome", executablePath: process.env.BROWSER_PATH || "/usr/bin/chromium-browser", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
const text = (page) => page.$eval(".mwia-body", (n) => n.innerText);
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.click(".mwia-launcher");
    await page.waitForSelector(".mwia-panel:not(.mwia-hidden) .mwia-home-tile", { timeout: 10000 });
    await page.click('[data-tab="overview"]');
    await page.waitForSelector(".mwia-grid", { timeout: 10000 });
    const before = await text(page);
    check("Overview: the belt and its empty slot", /Belt\s+Talisman Belt/.test(before) && /🔮 1\s+empty slot/.test(before), before.slice(0, 900));

    game.send(JSON.stringify({ type: "talismans_updated", endCharacterTalismans: [{ ...talisman, slotIndex: 1 }], deletedTalismanIds: [] }));
    await page.waitForFunction(() => window.lastType === "talismans_updated", { timeout: 5000 });
    await page.click('[data-tab="home"]');
    await page.click('[data-tab="overview"]');
    const after = await text(page);
    check("a talisman put in: its modifiers and grades", /🔮 1\s+Magic Damage G2/.test(after), after.slice(0, 900));

    await page.click('[data-tab="upgrades"]');
    await page.select('[data-setting="accuracy"]', "fast");
    await page.click('[data-action="talismans"]');
    await page.waitForSelector(".mwia-talisman", { timeout: 240000 });
    const shown = await page.evaluate(() => {
        const body = document.querySelector(".mwia-body");
        const table = document.querySelector(".mwia-talisman").closest("table");
        table.previousElementSibling.previousElementSibling.scrollIntoView();
        return { text: body.innerText, rows: table.querySelectorAll(".mwia-talisman").length, wide: table.getBoundingClientRect().right <= innerWidth && body.scrollWidth <= body.clientWidth + 1 };
    });
    check("🔮 the modifiers, G1 and G6, and what a new talisman gives on average", shown.rows >= 1 && shown.rows <= 12 && /a new talisman \(one random modifier, G1–G3\) gives [+-]?[\d.]+%/.test(shown.text) && /Basic Talisman Core: /.test(shown.text), shown.text.slice(-1500));
    check("no other style's modifiers", !/Melee Damage|Ranged Damage/.test(shown.text));
    check("it fits an iPhone's width", shown.wide);
    await page.screenshot({ path: path.join(shotDir, "talismans.png") });
    check("no page errors", !errors.length, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
if (failures) {
    console.log(`${failures} FAILED`);
    process.exit(1);
}
console.log("All passed");
process.exit(0);
