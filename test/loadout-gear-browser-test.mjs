// 👕 The gear of a skill's loadout in the game's Loadouts panel, in a real browser: the 👕 button in
// the Cooking job's window (only there because a better spatula lies in the bag) opens the Cooking
// loadout as the game's own components do; its tool slot is red, a slot something for sale pays back
// in is yellow; a tap on the red one makes the right +level glow in the game's picker; once swapped,
// the red and the button go. The panel's markup is the game's own (its class names and texts, 2026-12-28).
// Usage: BROWSER_PATH=<chromium> node test/loadout-gear-browser-test.mjs [screenshot-dir]
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { CART_SHIM } from "./cart-shim.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const INV = "/item_locations/inventory";
const TOOL = "/item_locations/cooking_tool";
const character = fixtureCharacter();
character.characterActions = [];
const bag = (hash, itemHrid, enhancementLevel, count = 1) => ({ hash, itemHrid, itemLocationHrid: INV, enhancementLevel, count });
character.characterItems.push(bag("s0", "/items/cheese_spatula", 0), bag("s1", "/items/azure_spatula", 0), bag("s2", "/items/azure_spatula", 2));
character.characterItems.find((i) => i.itemHrid === "/items/coin").count = 5e8;
const wear = (hrid, level = 0) => `1::${INV}::${hrid}::${level}`;
const empty = { abilityMap: {}, foodItemHrids: [null, null, null], drinkItemHrids: [null, null, null] };
const cooking = (tool) => ({ id: 7, name: "Cooking", actionTypeHrid: "/action_types/cooking", isDefault: true, ordinal: 2, wearableMap: { [TOOL]: tool }, ...empty });
character.characterLoadoutMap = {
    3: { id: 3, name: "All Skills", actionTypeHrid: "", isDefault: true, ordinal: 1, wearableMap: { [TOOL]: wear("/items/azure_spatula", 2) }, ...empty },
    7: cooking(wear("/items/cheese_spatula")),
};

const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) {
    const price = (item.sellPrice || 1) * (item.categoryHrid === "/item_categories/food" ? 60 : 3);
    marketData[item.hrid] = { 0: { a: price, b: 0.95 * price } };
}

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  .LoadoutsPanel_setup__q { width: 330px; padding: 10px; background: #1f2440 } .LoadoutsPanel_playerModel__q { display: grid; grid-template-columns: repeat(5, 58px); grid-auto-rows: 58px; gap: 4px }
  .ItemSelector_itemContainer__q, .ItemSelector_empty__q { box-sizing: border-box; width: 58px; height: 58px; border: 1px solid #99f; font-size: 11px }
</style>
<script>window.MWITools = { shopping: { ready: true, cart: [], getCartItem(h, l) { return this.cart.find((i) => i.itemHrid === h && i.enhancementLevel === l) || null; }, addToCart(list) { this.cart.push(...list); return { ok: true }; } } };</script>
<script src="/advisor.user.js"></script><script>${CART_SHIM}</script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif;margin:0"><div id="root"><div class="GamePage_gamePage__q"><div id="main"></div></div></div><div id="popper"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  window.calls = [];
  const icon = (hrid) => '<svg width="36" height="36"><use href="/static/media/items_sprite.svg#' + hrid.split("/").pop() + '"></use></svg>';
  const cells = [["Back", 1, 1], ["Head", 1, 2], ["Trinket", 1, 3], ["Necklace", 1, 5], ["Main Hand", 2, 1], ["Body", 2, 2], ["Off Hand", 2, 3], ["Earrings", 2, 5], ["Hands", 3, 1], ["Legs", 3, 2], ["Pouch", 3, 3], ["Ring", 3, 5], ["Feet", 4, 2], ["Belt", 4, 3], ["Charm", 4, 5],
    ["Milking Tool", 6, 1], ["Foraging Tool", 6, 2], ["Wood-Cutting Tool", 6, 3], ["Cheese-Smithing Tool", 6, 4], ["Crafting Tool", 6, 5], ["Tailoring Tool", 7, 1], ["Cooking Tool", 7, 2], ["Brewing Tool", 7, 3], ["Alchemy Tool", 7, 4], ["Enhancing Tool", 7, 5]];
  const loadouts = ${JSON.stringify({ 3: "All Skills", 7: "Cooking" })};
  const tools = { 3: "/items/azure_spatula", 7: "/items/cheese_spatula" };
  window.tools = tools;
  const main = document.getElementById("main");
  window.showLoadout = (id) => {
    main.innerHTML = '<div class="CharacterManagement_characterManagement__q"><div class="LoadoutsPanel_loadoutsPanel__q"><h1>Loadouts</h1><div class="LoadoutsPanel_navButtons__q"><button>View All Loadouts</button><button>Delete Loadout</button></div>' +
      '<div class="LoadoutsPanel_details__q"><div class="LoadoutsPanel_metadata__q">Name<svg width="16" height="16"><use href="/static/media/skills_sprite.svg#cooking"></use></svg>' + loadouts[id] + '<button>Edit</button></div>' +
      '<div class="LoadoutsPanel_metadata__q"><label id="default"><span><input type="checkbox"></span><span>Set as the default loadout for ' + loadouts[id] + '</span></label></div>' +
      '<div class="LoadoutsPanel_setup__q"><div class="LoadoutsPanel_buttonsContainer__q"><button>Import Current Setup</button><button>Equip Loadout</button></div>' +
      '<div class="LoadoutsPanel_equipment__q"><div class="LoadoutsPanel_label__q">Equipment</div><div class="LoadoutsPanel_playerModel__q">' +
      cells.map(([name, row, column]) => '<div style="grid-row-start:' + row + ';grid-column-start:' + column + '"><div class="ItemSelector_itemSelector__q">' +
        (name === "Cooking Tool" ? '<div class="ItemSelector_itemContainer__q">' + icon(tools[id]) + '<div>20</div></div>' : '<div class="ItemSelector_empty__q"><div class="ItemSelector_label__q">' + name + '</div></div>') + '</div></div>').join("") +
      '</div></div><div class="LoadoutsPanel_consumables__q"><div class="LoadoutsPanel_label__q">Consumables</div></div></div></div></div></div>';
  };
  document.addEventListener("click", (e) => {
    const cell = e.target.closest(".LoadoutsPanel_playerModel__q > div");
    if (!cell) return;
    document.getElementById("popper").innerHTML = '<div class="ItemSelector_menu__q"><div class="ItemSelector_itemList__q"><div class="ItemSelector_removeButton__q">Remove</div>' +
      [["azure_spatula", ""], ["azure_spatula", "+2"]].map(([id, plus]) => '<div class="ItemSelector_itemContainer__q">' + icon("/items/" + id) + '<div>' + plus + '</div></div>').join("") + '</div></div>';
  });
  window.showJob = () => { main.innerHTML = '<div class="SkillActionDetail_regularComponent__q"><div class="SkillActionDetail_name__q">Donut</div><div class="SkillActionDetail_maxActionCountInput__q"><input type="text" value="∞"></div><div class="SkillActionDetail_buttonsContainer__q"><button>Start</button></div></div>'; };
  // The game's components, as its bundle has them (2026-12-28): the page, My Stuff's tabs, the Loadouts tab.
  const fiber = (stateNode, child = null) => ({ stateNode, child, sibling: null, return: null });
  const panel = { characterLoadoutSelected: (id) => { calls.push(["loadout", id]); showLoadout(id); } };
  const stuff = fiber({ props: { createLoadoutHandler() {} }, handleTabChanged: (key) => { calls.push(["tab", key]); setTimeout(() => (stuff.child = fiber(panel)), 150); } });
  // …and once more, in the column a phone hides: telling that one shows nothing.
  const hidden = document.createElement("div");
  hidden.style.display = "none";
  document.body.appendChild(hidden);
  const twin = fiber({ props: { createLoadoutHandler() {} }, handleTabChanged: (key) => calls.push(["hidden tab", key]) }, { ...fiber(hidden), type: "div" });
  twin.sibling = fiber({ characterLoadoutSelected: (id) => calls.push(["hidden loadout", id]) }, { ...fiber(hidden), type: "div" });
  const other = fiber({ props: {}, handleTabChanged: (key) => calls.push(["wrong tabs", key]) });
  other.child = twin; // met before the one on screen
  const app = fiber({ handleGoToNavTarget: (where) => { calls.push(["nav", where]); setTimeout(() => (other.sibling = stuff), 150); } }, other);
  document.getElementById("root")._reactRootContainer = { current: app };
  window.ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

const server = http.createServer((req, res) => {
    const send = (type, body) => (res.setHeader("content-type", type), res.end(body));
    if (req.url === "/") send("text/html", page_html);
    else if (req.url === "/advisor.user.js") send("text/javascript", userscript);
    else if (req.url.startsWith("/game_data/marketplace.json")) send("application/json", JSON.stringify({ marketData }));
    else if (req.url === "/client-data.json") send("application/json", JSON.stringify(clientData));
    else ((res.statusCode = 404), res.end());
});
let gameSocket = null;
new WebSocketServer({ server }).on("connection", (socket) => {
    gameSocket = socket;
    socket.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (!ok && detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"] });
let page = null;
const shot = async (name) => shotDir && page.screenshot({ path: path.join(shotDir, name), fullPage: true });
try {
    page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => /MWI Advisor/.test(m.text()) && console.log("  page:", m.text().slice(0, 300)));
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.waitForFunction(() => window.lastType === "init_character_data");
    const text = (selector) => page.$eval(selector, (n) => n.innerText).catch(() => "");
    const marks = () => page.$$eval(".LoadoutsPanel_playerModel__q > div", (list) => Object.fromEntries(list.filter((n) => n.dataset.mwiaSlot).map((n) => [n.querySelector("use")?.getAttribute("href").split("#")[1] || n.innerText.trim(), n.dataset.mwiaSlot])));

    await page.evaluate(() => showJob());
    await page.waitForSelector(".mwia-gear-open", { timeout: 60000 });
    check("the Cooking window has a small button: something of yours to swap in", /Cooking: 1 to swap/.test(await text(".mwia-gear-open")), await text(".mwia-gear-open"));
    await shot("loadout-gear-window.png");
    await page.click(".mwia-gear-open");
    await page.waitForSelector(".LoadoutsPanel_playerModel__q", { timeout: 5000 });
    const calls = await page.evaluate(() => window.calls);
    check("it opens the loadout: My Stuff, Loadouts, Cooking (by number)", JSON.stringify(calls) === '[["nav","my stuff"],["tab","loadouts"],["loadout",7]]', JSON.stringify(calls));

    await page.waitForSelector('[data-mwia-slot="wrong"]', { timeout: 60000 });
    let seen = await marks();
    check("the spatula is red, and only that", seen.cheese_spatula === "wrong" && Object.values(seen).filter((v) => v === "wrong").length === 1, JSON.stringify(seen));
    const yellow = Object.entries(seen).filter(([, v]) => v === "buy").map(([k]) => k);
    check("an empty slot something for sale pays back in is yellow", yellow.length > 0, JSON.stringify(seen));
    const box = await text(".mwia-gear-box");
    check("the box names both", /Cooking tool: Azure Spatula \+2/.test(box) && /worth buying/.test(box) && /back in/.test(box), box);
    const place = await page.evaluate(() => { const b = document.querySelector(".mwia-gear-box"); return { under: b.previousElementSibling?.className, wide: document.documentElement.scrollWidth }; });
    check("…right under the gear, no wider than the phone", /LoadoutsPanel_equipment/.test(place.under) && place.wide <= 390, JSON.stringify(place));
    await shot("loadout-gear.png");

    await page.click(".mwia-gear-box [data-gear-cart]");
    await page.waitForFunction(() => /Cart:/.test(document.querySelector(".mwia-gear-box")?.innerText || ""), { timeout: 5000 });
    check("🛒 puts the piece in the cart", (await page.evaluate(() => window.cart?.length || 0)) === 1);

    await page.evaluate(() => document.querySelector('[data-mwia-slot="wrong"]').click());
    await page.waitForSelector('#popper [data-mwia-slot="advised"]', { timeout: 5000 });
    const glow = await page.$$eval('#popper [data-mwia-slot="advised"]', (list) => list.map((n) => n.innerText.trim()));
    check("in the picker only the +2 glows", glow.join() === "+2", glow.join());
    await shot("loadout-gear-picker.png");

    // Swapped: the game says so, and the panel shows it.
    await page.evaluate(() => { document.getElementById("popper").innerHTML = ""; tools[7] = "/items/azure_spatula"; showLoadout(7); });
    gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { ...character.characterLoadoutMap, 7: cooking(wear("/items/azure_spatula", 2)) } }));
    const busy = () => page.$eval(".mwia-gear-box", (n) => n.innerText.includes("⏳")).catch(() => false);
    await new Promise((r) => setTimeout(r, 3500));
    check("a change waits a few seconds before it is worked out: the slot is right at once, the rest ⏳", (await busy()) && !(await page.$('[data-mwia-slot="wrong"]')));
    await page.waitForFunction(() => document.querySelector(".mwia-gear-box") && !document.querySelector('[data-mwia-slot="wrong"]') && !/to swap/.test(document.querySelector(".mwia-gear-box").innerText) && !/⏳/.test(document.querySelector(".mwia-gear-box").innerText), { timeout: 60000 }).catch(() => {});
    seen = await marks();
    check("swapped: no red left, the yellow stays", !Object.values(seen).includes("wrong") && Object.values(seen).includes("buy"), JSON.stringify(seen) + (await text(".mwia-gear-box")));
    // A combat loadout changed: nothing to work out.
    gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { ...character.characterLoadoutMap, 7: cooking(wear("/items/azure_spatula", 2)), 9: { id: 9, name: "Fight", actionTypeHrid: "/action_types/combat", isDefault: true, ordinal: 3, wearableMap: {}, ...empty } } }));
    await new Promise((r) => setTimeout(r, 1500));
    check("a combat loadout changed sets nothing going", !(await busy()));
    await page.evaluate(() => showJob());
    await page.waitForSelector(".mwia-guide-box", { timeout: 10000 });
    await new Promise((r) => setTimeout(r, 1200));
    check("…and the button is gone", !(await page.$(".mwia-gear-open")));
    // Nobody ticked it as the default: said in the window, and the game's tick box outlined.
    const send = (more) => gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { ...character.characterLoadoutMap, 7: { ...cooking(wear("/items/azure_spatula", 2)), ...more } } }));
    send({ isDefault: false });
    await page.waitForSelector(".mwia-gear-default", { timeout: 10000 }).catch(() => {});
    check("a loadout that isn't the default is told of in the job's window", /Cooking loadout isn't the default for Cooking/.test(await text(".mwia-gear-default")), await text(".mwia-gear-default"));
    await shot("loadout-default-window.png");
    await page.evaluate(() => showLoadout(7));
    await page.waitForSelector("#default[data-mwia-slot]", { timeout: 10000 }).catch(() => {});
    check("…in the loadout the game's tick box is outlined", !!(await page.$("#default[data-mwia-slot=buy]")) && /Not the default for Cooking/.test(await text(".mwia-gear-box")), await text(".mwia-gear-box"));
    await shot("loadout-default.png");
    // Its own teas: the 🍵 box sends you to the loadout.
    send({ drinkItemHrids: ["/items/wisdom_tea", null, null] });
    await page.waitForFunction(() => !document.querySelector("#default[data-mwia-slot]"), { timeout: 10000 }).catch(() => {});
    check("…ticked: gone", !(await page.$("#default[data-mwia-slot]")));
    await page.evaluate(() => showJob());
    await page.waitForSelector(".mwia-gear-teas", { timeout: 10000 }).catch(() => {});
    check("the 🍵 box takes out the loadout's tea and says where", /Take out Wisdom Tea/.test(await text(".mwia-guide-box")) && /Change them in the Cooking loadout/.test(await text(".mwia-gear-teas")), await text(".mwia-guide-box"));
    await shot("loadout-teas-window.png");

    // The Skilling list counts Cooking in its loadout: other clothes on change nothing.
    const cookingGold = async () => {
        await page.evaluate(() => document.querySelector(".mwia-launcher").click());
        await page.evaluate(() => document.querySelector('[data-tab="skilling"]').click());
        await page.waitForFunction(() => [...document.querySelectorAll(".mwia-skill-row")].some((n) => /cooking/.test(n.dataset.hrid)), { timeout: 20000 });
        const out = await page.$$eval(".mwia-skill-row", (list) => Object.fromEntries(list.filter((n) => /\/cooking\//.test(n.dataset.hrid)).map((n) => [n.dataset.hrid, n.querySelector(".mwia-skill-nums b").textContent])));
        await page.evaluate(() => document.querySelector(".mwia-panel [data-action='close']")?.click());
        return out;
    };
    const before = await cookingGold();
    gameSocket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [bag("s2", "/items/azure_spatula", 2, 0), { hash: "w9", itemHrid: "/items/azure_spatula", itemLocationHrid: TOOL, enhancementLevel: 2, count: 1 }] }));
    await new Promise((r) => setTimeout(r, 800));
    const after = await cookingGold();
    check("the Skilling list doesn't change with the clothes on", Object.keys(before).length > 0 && JSON.stringify(before) === JSON.stringify(after), `${JSON.stringify(before)} vs ${JSON.stringify(after)}`);
    check("no page errors", !errors.length, errors.join("; "));
} catch (error) {
    check("the test ran to its end", false, String(error));
    await shot("loadout-gear-failed.png").catch(() => {});
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} FAILED` : "All passed");
process.exit(failures ? 1 : 0);
