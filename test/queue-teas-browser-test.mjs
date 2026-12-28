// 🍵 Jobs in the queue whose loadout holds the wrong teas, in a real browser on a phone's width: the small
// glowing button by the running job, the loadout it opens with its teas red and green, the game's picker,
// and the way back to the job from an action window. The markup is the game's own (class names, 2026-12-28).
// Usage: BROWSER_PATH=<chromium> node test/queue-teas-browser-test.mjs [screenshot-dir]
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
character.characterActions = [
    { id: 1, actionHrid: "/actions/milking/cow", ordinal: 0, characterLoadoutID: 3 },
    { id: 2, actionHrid: "/actions/cooking/donut", ordinal: 1, characterLoadoutID: 7, hasMaxCount: true, maxCount: 5000, currentCount: 0 },
    { id: 3, actionHrid: "/actions/cooking/cupcake", ordinal: 2, characterLoadoutID: 7, hasMaxCount: true, maxCount: 3000, currentCount: 0 },
];
const bag = (hash, itemHrid, enhancementLevel, count = 1) => ({ hash, itemHrid, itemLocationHrid: INV, enhancementLevel, count });
character.characterItems.push(bag("s0", "/items/cheese_spatula", 0), bag("s1", "/items/azure_spatula", 0), bag("s2", "/items/azure_spatula", 2), bag("t1", "/items/wisdom_tea", 0, 500), bag("t2", "/items/gourmet_tea", 0, 500), bag("t3", "/items/efficiency_tea", 0, 500), bag("t4", "/items/cooking_tea", 0, 500), bag("t5", "/items/super_cooking_tea", 0, 500), bag("t6", "/items/woodcutting_tea", 0, 500));
character.characterItems.find((i) => i.itemHrid === "/items/coin").count = 5e8;
const wear = (hrid, level = 0) => `1::${INV}::${hrid}::${level}`;
const empty = { abilityMap: {}, foodItemHrids: [null, null, null], drinkItemHrids: [null, null, null] };
const cooking = (tool, drinks = ["/items/woodcutting_tea", null, null]) => ({ id: 7, name: "Cooking", actionTypeHrid: "/action_types/cooking", isDefault: true, ordinal: 2, wearableMap: { [TOOL]: tool }, ...empty, drinkItemHrids: drinks });
character.characterLoadoutMap = {
    3: { id: 3, name: "All Skills", actionTypeHrid: "", isDefault: true, ordinal: 1, wearableMap: { [TOOL]: wear("/items/azure_spatula", 2) }, ...empty },
    7: cooking(wear("/items/azure_spatula", 2)),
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
<body style="background:#1b1f35;color:#fff;font:14px sans-serif;margin:0"><div id="root"><div class="GamePage_gamePage__q">
<div class="Header_currentAction__q" style="width:205px;padding:6px"><div class="Header_actionName__q" style="display:flex;gap:4px;width:100%;height:24px"><div class="Header_icon__q">🥛</div><div class="Header_displayName__q" style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex-shrink:1">A job with quite a long name</div></div><div class="Header_progressBarAndButton__q">12.0s <button id="stop" onclick="window.stopped = true">Stop</button></div></div>
<div class="NavigationBar_navigationLink__q" id="nav"><svg width="20" height="20"><use href="/static/media/skills_sprite.svg#cooking"></use></svg></div><div id="main"></div></div></div><div id="popper"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  window.calls = [];
  const icon = (hrid) => '<svg width="36" height="36"><use href="/static/media/items_sprite.svg#' + hrid.split("/").pop() + '"></use></svg>';
  const cells = [["Back", 1, 1], ["Head", 1, 2], ["Trinket", 1, 3], ["Necklace", 1, 5], ["Main Hand", 2, 1], ["Body", 2, 2], ["Off Hand", 2, 3], ["Earrings", 2, 5], ["Hands", 3, 1], ["Legs", 3, 2], ["Pouch", 3, 3], ["Ring", 3, 5], ["Feet", 4, 2], ["Belt", 4, 3], ["Charm", 4, 5],
    ["Milking Tool", 6, 1], ["Foraging Tool", 6, 2], ["Wood-Cutting Tool", 6, 3], ["Cheese-Smithing Tool", 6, 4], ["Crafting Tool", 6, 5], ["Tailoring Tool", 7, 1], ["Cooking Tool", 7, 2], ["Brewing Tool", 7, 3], ["Alchemy Tool", 7, 4], ["Enhancing Tool", 7, 5]];
  const loadouts = ${JSON.stringify({ 3: "All Skills", 7: "Cooking" })};
  const tools = { 3: "/items/azure_spatula", 7: "/items/azure_spatula" };
  window.teas = ["/items/woodcutting_tea"];
  window.tools = tools;
  const main = document.getElementById("main");
  window.showLoadout = (id) => {
    const teas = window.teas;
    main.innerHTML = '<div class="CharacterManagement_characterManagement__q"><div class="LoadoutsPanel_loadoutsPanel__q"><h1>Loadouts</h1><div class="LoadoutsPanel_navButtons__q"><button>View All Loadouts</button><button>Delete Loadout</button></div>' +
      '<div class="LoadoutsPanel_details__q"><div class="LoadoutsPanel_metadata__q">Name<svg width="16" height="16"><use href="/static/media/skills_sprite.svg#cooking"></use></svg>' + loadouts[id] + '<button>Edit</button></div>' +
      '<div class="LoadoutsPanel_metadata__q"><label id="default"><span><input type="checkbox"></span><span>Set as the default loadout for ' + loadouts[id] + '</span></label></div>' +
      '<div class="LoadoutsPanel_setup__q"><div class="LoadoutsPanel_buttonsContainer__q"><button>Import Current Setup</button><button>Equip Loadout</button></div>' +
      '<div class="LoadoutsPanel_equipment__q"><div class="LoadoutsPanel_label__q">Equipment</div><div class="LoadoutsPanel_playerModel__q">' +
      cells.map(([name, row, column]) => '<div style="grid-row-start:' + row + ';grid-column-start:' + column + '"><div class="ItemSelector_itemSelector__q">' +
        (name === "Cooking Tool" ? '<div class="ItemSelector_itemContainer__q">' + icon(tools[id]) + '<div>20</div></div>' : '<div class="ItemSelector_empty__q"><div class="ItemSelector_label__q">' + name + '</div></div>') + '</div></div>').join("") +
      '</div></div><div class="LoadoutsPanel_consumables__q"><div class="LoadoutsPanel_label__q">Consumables</div>' + [0, 1, 2].map((n) => '<div class="ConsumableSlot_consumableSlotContainer__q" data-n="' + n + '"><div class="ItemSelector_itemSelector__q">' + (teas[n] ? '<div class="ItemSelector_itemContainer__q">' + icon(teas[n]) + '</div>' : n ? '<div class="ConsumableSlot_locked__q">Require<br>Bigger<br>Pouch</div>' : '<div class="ItemSelector_empty__q">Drink</div>') + '</div></div>').join("") + '</div></div></div></div></div>';
  };
  document.addEventListener("click", (e) => {
    if (e.target.closest("#nav")) main.innerHTML = '<div class="SkillAction_skillAction__q" id="card"><div class="SkillAction_name__q">Donut</div></div>';
    if (e.target.closest("#card")) showJob();
    const cell = e.target.closest(".ConsumableSlot_consumableSlotContainer__q");
    if (!cell) return;
    document.getElementById("popper").innerHTML = '<div class="ItemSelector_menu__q"><div class="ItemSelector_itemList__q"><div class="ItemSelector_removeButton__q">Remove</div>' +
      ["wisdom_tea", "gourmet_tea", "efficiency_tea", "cooking_tea", "super_cooking_tea", "woodcutting_tea"].map((id) => '<div class="ItemSelector_itemContainer__q" data-id="' + id + '">' + icon("/items/" + id) + '</div>').join("") + '</div></div>';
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
    const teaMarks = () => page.$$eval(".ConsumableSlot_consumableSlotContainer__q", (list) => list.map((n) => n.dataset.mwiaSlot || ""));
    const send = (drinks) => gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { ...character.characterLoadoutMap, 7: cooking(wear("/items/azure_spatula", 2), drinks) } }));

    // The button: small, by the running job, only the icon on a phone; Stop below it stays Stop.
    await page.waitForSelector(".mwia-queue-fix", { timeout: 60000 });
    const size = await page.$eval(".mwia-queue-fix", (n) => { const r = n.getBoundingClientRect(); const c = document.querySelector(".Header_currentAction__q").getBoundingClientRect(); return { w: r.width, h: r.height, inside: r.right <= c.right + 1, title: n.title }; });
    check("a small button by the running job: the queued Cooking jobs' loadout has other teas", size.w < 44 && size.h <= 24 && size.inside && /Cooking: other teas for Donut, Cupcake/.test(size.title), JSON.stringify(size));
    await shot("queue-teas-button.png");
    await page.click("#stop");
    check("…the game's Stop below it is still tapped", (await page.evaluate(() => window.stopped === true && !window.calls.length)));

    // A tap: the loadout, its tea red.
    await page.click(".mwia-queue-fix");
    await page.waitForSelector(".LoadoutsPanel_consumables__q", { timeout: 5000 });
    check("a tap opens the loadout", JSON.stringify((await page.evaluate(() => window.calls)).at(-1)) === '["loadout",7]');
    await page.waitForFunction(() => /🍵 Teas/.test(document.querySelector(".mwia-gear-box")?.innerText || ""), { timeout: 30000 });
    check("the wrong tea is red, the locked slots unmarked", JSON.stringify(await teaMarks()) === '["wrong","",""]', JSON.stringify(await teaMarks()));
    const box = await text(".mwia-gear-box");
    check("the box says for which jobs, and what to change", /Donut \+ Cupcake/.test(box) && /➖ Woodcutting Tea/.test(box) && /➕/.test(box), box);
    await new Promise((r) => setTimeout(r, 1500));
    check("…and it is scrolled to: the teas are on the screen", await page.$eval(".LoadoutsPanel_consumables__q", (n) => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 60; }));
    await shot("queue-teas-loadout.png");
    await page.evaluate(() => document.querySelector(".ConsumableSlot_consumableSlotContainer__q").click());
    await page.waitForSelector('#popper [data-mwia-slot="advised"]', { timeout: 5000 });
    const glow = await page.$$eval('#popper [data-mwia-slot="advised"]', (list) => list.map((n) => n.dataset.id));
    check("in the picker the right tea glows, and only that", glow.length === 1 && glow[0] !== "woodcutting_tea", glow.join());
    await shot("queue-teas-picker.png");

    // Put in: green, and the button goes.
    await page.evaluate((id) => { document.getElementById("popper").innerHTML = ""; window.teas = ["/items/" + id]; showLoadout(7); }, glow[0]);
    send([`/items/${glow[0]}`, null, null]);
    await page.waitForFunction(() => !document.querySelector(".mwia-queue-fix") && document.querySelector(".ConsumableSlot_consumableSlotContainer__q")?.dataset.mwiaSlot === "right", { timeout: 10000 }).catch(() => {});
    check("the right tea is green, the button gone", JSON.stringify(await teaMarks()) === '["right","",""]' && !(await page.$(".mwia-queue-fix")) && /✓ Teas/.test(await text(".mwia-gear-box")), JSON.stringify(await teaMarks()) + (await text(".mwia-gear-box")));
    await shot("queue-teas-right.png");

    // From an action window: the loadout and back, the count as it was.
    send(["/items/woodcutting_tea", null, null]);
    await page.evaluate(() => { window.teas = ["/items/woodcutting_tea"]; showJob(); document.querySelector(".SkillActionDetail_maxActionCountInput__q input").value = "777"; });
    await page.waitForSelector(".mwia-gear-teas", { timeout: 15000 });
    check("the window's 🍵 box counts the other job in the queue", /with 1 in the queue/.test(await text(".mwia-guide-box")), await text(".mwia-guide-box"));
    await shot("queue-teas-window.png");
    await page.evaluate(() => document.querySelector(".mwia-gear-teas").click());
    await page.waitForSelector(".mwia-gear-back", { timeout: 10000 });
    check("a small way back to the job", /Donut/.test(await text(".mwia-gear-back")));
    await page.evaluate(() => document.querySelector(".mwia-gear-back").click());
    await page.waitForFunction(() => document.querySelector(".SkillActionDetail_maxActionCountInput__q input")?.value === "777", { timeout: 8000 }).catch(() => {});
    check("…the window again, with the count typed", (await page.$eval(".SkillActionDetail_maxActionCountInput__q input", (n) => n.value).catch(() => "none")) === "777");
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
