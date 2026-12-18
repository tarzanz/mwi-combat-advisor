// 🧭 The line in the game's ability tooltip, in a real browser: Water Strike's damage a cast against
// the queued fight (Fly), Heal's HP a cast with its min–max, for what you wear; with the Loadouts
// panel showing a loadout with a magic coffee, its name and a higher magic damage; nothing in an
// item's tooltip. The game's tooltip is a stand-in (an MUI popper with the lines the game shows).
// Usage: BROWSER_PATH=<chromium> node test/spell-tip-browser-test.mjs [screenshot-dir]
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir] = process.argv.slice(2);
const MOBILE = !!process.env.MOBILE;
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

// The fixture's mage knows Heal too, and has a loadout "Healer" with a Super Magic Coffee.
const character = fixtureCharacter();
character.characterAbilities.push({ abilityHrid: "/abilities/heal", level: 25, experience: 7500, slotNumber: 2 });
character.characterItems.push({ hash: "smc", itemHrid: "/items/super_magic_coffee", itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count: 50 });
const worn = character.characterItems.filter((i) => i.itemLocationHrid !== "/item_locations/inventory");
const wearableMap = Object.fromEntries(worn.map((i) => [i.itemLocationHrid, `1::${i.itemLocationHrid}::${i.itemHrid}::0`]));
character.characterLoadoutMap = {
    1: { name: "Healer", actionTypeHrid: "/action_types/combat", ordinal: 1, wearableMap, abilityMap: { 1: "/abilities/heal", 2: "/abilities/water_strike" }, foodItemHrids: [null, null, null], drinkItemHrids: ["/items/super_magic_coffee", null, null] },
};

// The game's ability tooltip as far as the line needs it: a name, Level, Cooldown, MP Cost, Effect.
const abilityTip = (name, level, effect) => `<div class="MuiPopper-root MuiTooltip-popper" style="position:absolute;top:60px;left:10px;width:${MOBILE ? 330 : 420}px"><div class="MuiTooltip-tooltip" style="background:#b8bfe8;color:#000;padding:8px;font-size:15px">
  <div class="AbilityTooltip_name" style="font-size:18px">${name}</div><div>Level: ${level}</div><div>Total Experience: 7 500</div>
  <div style="border-top:1px solid #000;margin-top:4px">Description: Casts it</div><div>Cooldown: 15s</div><div>Cast Time: 0,5s</div><div>MP Cost: 60 MP</div>
  <div><span>Effect:</span> ${effect}</div></div></div>`;
const itemTip = `<div class="MuiPopper-root MuiTooltip-popper"><div class="MuiTooltip-tooltip"><div>Donut</div><div>Amount: 3</div></div></div>`;
const panel = `<div id="loadouts"><div>Loadouts</div><button>View All Loadouts</button><button>Delete Loadout</button>
  <div><span>Name</span><span>Healer</span><button>Edit</button></div><button>Equip Loadout</button>
  <div>Abilities</div><div><svg width="40" height="40"><use href="/static/media/abilities_sprite.svg#heal"></use></svg></div><div><svg width="40" height="40"><use href="/static/media/abilities_sprite.svg#water_strike"></use></svg></div>
  <div>Consumables</div><div><svg width="40" height="40"><use href="/static/media/items_sprite.svg#super_magic_coffee"></use></svg></div></div>`;

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">Fake game</div><div id="panel"></div><div id="tips"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

const server = http.createServer((req, res) => {
    const send = (type, body) => {
        res.setHeader("content-type", type);
        res.end(body);
    };
    if (req.url === "/") send("text/html", page_html);
    else if (req.url === "/advisor.user.js") send("text/javascript", userscript);
    else if (req.url.startsWith("/game_data/marketplace.json")) send("application/json", JSON.stringify({ marketData: {} }));
    else if (req.url === "/client-data.json") send("application/json", JSON.stringify(clientData));
    else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (socket) => socket.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const shot = async (page, name) => shotDir && page.screenshot({ path: path.join(shotDir, name), fullPage: true });
const tipText = (page) => page.$eval(".mwia-spell-tip", (n) => n.innerText).catch(() => "");
const show = async (page, html) => {
    await page.$eval("#tips", (el, h) => (el.innerHTML = h), html);
    await page.waitForFunction(() => /\d/.test(document.querySelector(".mwia-spell-tip")?.innerText || ""), { timeout: 30000 }).catch(() => {});
    return tipText(page);
};
const magic = (text) => Number(text.match(/Magic dmg ([\d,]+)/)?.[1]?.replace(/,/g, "") || 0);

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"] });
try {
    const page = await browser.newPage();
    await page.setViewport(MOBILE ? { width: 390, height: 844 } : { width: 1000, height: 700 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");

    let text = await show(page, abilityTip("Water Strike", 6, "Deals 10HP+51,3% water damage."));
    check("Water Strike: damage a cast against the queued fight, with the hit chance", /≈ [\d,]+ dmg a cast vs Fly \(\d+ % hit\)/.test(text), text);
    check("…for what you wear, with its magic damage", /what you wear · Magic dmg \d+/.test(text), text);
    const after = await page.$eval(".mwia-spell-tip", (line) => line.previousElementSibling?.textContent.trim().startsWith("Effect:"));
    check("…right after the Effect line", after);
    const worn = magic(text);

    text = await show(page, abilityTip("Heal", 25, "Heals self for 37HP+55,8% magic damage."));
    const m = text.match(/≈ ([\d,]+) HP a cast \(([\d,]+)–([\d,]+)\)/);
    const [avg, min, max] = (m || []).slice(1).map((v) => Number(v.replace(/,/g, "")));
    check("Heal: HP a cast with min–max", !!m && min === 38 && Math.abs(avg - (min + max) / 2) <= 1 && Math.abs(max - Math.round(37.2 + 0.558 * worn)) <= 1, text);
    await shot(page, `spell-tip${MOBILE ? "-mobile" : ""}.png`);

    // The Loadouts panel shows Healer: its coffee raises the magic damage, and the heal with it.
    await page.$eval("#panel", (el, h) => (el.innerHTML = h), panel);
    await page.$eval("#tips", (el) => (el.innerHTML = ""));
    text = await show(page, abilityTip("Heal", 25, "Heals self for 37HP+55,8% magic damage."));
    check("with the Loadouts panel open, its loadout and its drinks", /^Healer · Magic dmg/m.test(text.split("\n").pop()) && magic(text) > worn, `${text} (worn ${worn})`);
    const healed = Number(text.match(/≈ ([\d,]+) HP/)?.[1]?.replace(/,/g, "") || 0);
    check("…and a bigger heal", healed > avg, `${healed} vs ${avg}`);

    await page.$eval("#tips", (el, h) => (el.innerHTML = h), itemTip);
    await new Promise((r) => setTimeout(r, 800));
    check("an item's tooltip gets no line", !(await page.$(".mwia-spell-tip")));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
