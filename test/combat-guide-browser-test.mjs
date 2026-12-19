// The combat window's drinks-and-food box: the source of the advice (⚔ plan or Upgrades analysis), and a
// combat loadout picked in the window compared instead of the slots now (the fight puts it on).
// Usage: node test/combat-guide-browser-test.mjs <screenshot-dir>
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
character.actionTypeFoodSlotsMap = { "/action_types/combat": [{ itemHrid: "/items/peach_yogurt" }, { itemHrid: "/items/blackberry_donut" }, null] };
character.actionTypeDrinkSlotsMap = { "/action_types/combat": [{ itemHrid: "/items/wisdom_coffee" }, null, null] };
character.characterLoadoutMap = { 5: { name: "Magic", actionTypeHrid: "/action_types/combat", wearableMap: {}, drinkItemHrids: ["/items/wisdom_coffee", null, null], foodItemHrids: ["/items/peach_yogurt", "/items/marsberry_donut", null] }, 6: { name: "All Skills", actionTypeHrid: null, wearableMap: {}, drinkItemHrids: [null], foodItemHrids: [null] } };
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2 * (item.sellPrice || 1) } };
let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const ZONE = "/actions/combat/jungle_planet";
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
  window.openPanel = (name, loadout) => {
    document.querySelector(".modal")?.remove();
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = '<div class="SkillActionDetail_regularComponent__y"><div class="SkillActionDetail_name__y">' + name + '</div>' +
      (loadout ? '<select><option>All Skills</option><option' + (loadout === "Magic" ? " selected" : "") + '>Magic</option></select>' : "") +
      '<div class="SkillActionDetail_maxActionCountInput__y"><input type="text" value="∞"></div>' +
      '<div class="SkillActionDetail_buttonsContainer__y"><button class="start">Start</button><button class="queue">Add to Queue</button></div></div>';
    document.body.appendChild(modal);
  };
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
        res.end(JSON.stringify({ marketData, timestamp: Math.floor(Date.now() / 1000) }));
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
const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--renderer-process-limit=1"] });
// The box's text, then the head line's title (what the advice rests on).
const box = (page) => page.$eval(".modal .mwia-guide-box", (n) => n.textContent.replace(/\s+/g, " ") + " | " + (n.querySelector(".mwia-guide-head")?.title || "")).catch(() => "");
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 420, height: 900 });
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    // What the ⚔ plan left: Wisdom Coffee; Peach Yogurt and Marsberry Donut.
    await page.evaluate((zone) => localStorage.setItem("mwia-combat-setups", JSON.stringify({ [zone]: { drinks: ["/items/wisdom_coffee"], food: ["/items/peach_yogurt", "/items/marsberry_donut"], perHour: {}, encountersPerHour: 100, tier: 0, at: Date.now() - 600000, source: "plan" } })), ZONE);
    await page.evaluate(() => openPanel("Jungle Planet", null));
    await page.waitForSelector(".modal .mwia-guide-box", { timeout: 8000 }).catch(() => null);
    const slots = await box(page);
    check("the source is named: the ⚔ plan", /^☕ Change your slots/.test(slots) && /\| ⚔ Plan · Jungle Planet, analysed less than an hour ago/.test(slots), slots);
    check("no loadout picked: against your slots now (Blackberry Donut out, Marsberry in)", /Put in Marsberry Donut/.test(slots) && /Take out Blackberry Donut/.test(slots) && /Set your slots as listed/.test(slots), slots);
    const height = await page.$eval(".modal .mwia-guide-box", (n) => n.getBoundingClientRect().height);
    check("the box stays short: a head line, the changes, the picker with 🛒", height < 120, String(height));
    await page.screenshot({ path: path.join(shotDir, "combat-guide-slots.png") });
    await page.evaluate(() => openPanel("Jungle Planet", "Magic"));
    await page.waitForFunction(() => /vs the Magic loadout/.test(document.querySelector(".modal .mwia-guide-box .mwia-guide-head")?.title || ""), { timeout: 8000 }).catch(() => null);
    const picked = await box(page);
    check("the Magic loadout picked: against its drinks and food – nothing to change", /vs the Magic loadout/.test(picked) && /^☕ ✓ Drinks and food/.test(picked) && !/Put in|Take out/.test(picked) && /The Magic loadout matches the advice/.test(picked), picked);
    await page.evaluate(() => openPanel("Jungle Planet", "All Skills"));
    await new Promise((r) => setTimeout(r, 800));
    const anyType = await box(page);
    check("a loadout for any action (All Skills) isn't one: your slots", !/vs the/.test(anyType) && /Take out Blackberry Donut/.test(anyType), anyType);
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
