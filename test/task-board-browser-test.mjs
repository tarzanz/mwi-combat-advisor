// The Task Board in a real browser: three task cards as the game draws them (Cooking - Donut,
// Milking - Cow, Defeat - Fly). The production and gathering cards get a box with the time
// left, what to buy, what it sells for, the reward and the balance; 🛒 puts the missing
// materials in the 🛒 cart straight from the card's line; a quests_updated
// moves the progress. The combat card checks the loadouts against the Fly by itself, says
// whether to fight or reroll and keeps the check across a reload; with the switch above the
// list off, a new fight waits for a tap.
// Usage: BROWSER_PATH=<chromium> node test/task-board-browser-test.mjs [screenshot-dir]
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
// A Task Shop with one chest for tokens.
clientData.taskShopItemDetailMap = { "/task_shop_items/cache": { hrid: "/task_shop_items/cache", itemHrid: "/items/small_meteorite_cache", cost: { itemHrid: "/items/task_token", count: 10 }, sortIndex: 1 } };
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const rewards = (coins, tokens) => JSON.stringify([{ itemHrid: "/items/coin", count: coins }, { itemHrid: "/items/task_token", count: tokens }]);
const quest = (id, over) => ({ id, characterID: 1, category: "/quest_category/random_task", status: "/quest_status/in_progress", currentCount: 0, ...over });
const donut = quest(101, { type: "/quest_type/action", actionHrid: "/actions/cooking/donut", goalCount: 200, currentCount: 20, itemRewardsJSON: rewards(5000, 2) });
const cow = quest(102, { type: "/quest_type/action", actionHrid: "/actions/milking/cow", goalCount: 300, itemRewardsJSON: rewards(3000, 1) });
const fly = quest(103, { type: "/quest_type/monster", monsterHrid: "/monsters/fly", goalCount: 50, itemRewardsJSON: rewards(4000, 2) });

const character = fixtureCharacter();
character.characterItems.push({ hash: "egg", itemHrid: "/items/egg", itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count: 100 });
character.characterQuests = [donut, cow, fly, { id: 5, category: "/quest_category/tutorial", status: "/quest_status/claimed" }];

const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) {
    const vendor = item.sellPrice || 1;
    marketData[item.hrid] = { 0: { a: 3 * vendor, b: 2.5 * vendor } };
}
marketData["/items/small_meteorite_cache"] = { 0: { a: 20000, b: 18000 } };

// The card as the game's RandomTask component draws it.
const card = (q, title) => `<div class="RandomTask_randomTask__3B9fA"><div class="RandomTask_progressBar__VLCZF"></div><div class="RandomTask_content__VVQva">
  <div class="RandomTask_taskInfo__1uasf"><div class="RandomTask_action__3eC6o"><div class="RandomTask_name__1hl1b">${title}</div></div>
  <div class="RandomTask_progress__x1">Progress: <span class="cur">${q.currentCount}</span> / ${q.goalCount}</div><div class="RandomTask_rewards__YZk7D">Rewards:</div></div>
  <div class="RandomTask_buttonsContainer__32ypF"><button>Reroll</button><button>Go</button></div></div></div>`;
const board = `<div id="board" style="width:380px">${card(donut, "Cooking - Donut")}${card(cow, "Milking - Cow")}${card(fly, "Defeat - Fly Z1")}</div>`;

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<script>
  window.MWITools = { shopping: { ready: true, cart: [],
    getCartItem(hrid, level) { return this.cart.find((i) => i.itemHrid === hrid && i.enhancementLevel === level) || null; },
    addToCart(list) { for (const i of list) { const had = this.getCartItem(i.itemHrid, i.enhancementLevel); if (had) had.quantity += i.quantity; else this.cart.push({ ...i }); } return { ok: true }; } } };
</script><script src="/advisor.user.js"></script><script>${CART_SHIM}</script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">Tasks${board}</div>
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
let gameSocket = null;
new WebSocketServer({ server }).on("connection", (socket) => {
    gameSocket = socket;
    socket.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const summaryText = (page, i) => page.evaluate((i) => document.querySelectorAll(".mwia-task-box")[i]?.querySelector("summary")?.innerText || "", i);
const boxText = (page, i) => page.evaluate((i) => document.querySelectorAll('[class*="RandomTask_randomTask__"]')[i]?.querySelector(".mwia-task-box")?.innerText || "", i);
const shot = async (page, name) => shotDir && page.screenshot({ path: path.join(shotDir, name), fullPage: true });

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"], protocolTimeout: 900000 });
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 1400 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => /MWI Advisor/.test(m.text()) && console.log("console:", m.text().slice(0, 300)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");
    await page.waitForFunction(() => document.querySelectorAll(".mwia-task-box").length === 3, { timeout: 20000 });

    let text = await summaryText(page, 0);
    const cartLabel = await page.evaluate(() => document.querySelector(".mwia-task-box .mwia-task-row > [data-task-cart]")?.textContent || "");
    check("donut: the cart on the card's line, with what the missing materials cost", /2,940/.test(cartLabel), cartLabel);
    check("donut: one line – time, cost and net", /⏱ 15 min · Cost 3,240 · Net [+−]/.test(text) && text.trim().split("\n").length === 1, text);
    const balance = await page.evaluate(() => document.querySelector(".mwia-task-box b.mwia-ok, .mwia-task-box b.mwia-bad")?.textContent || "");
    check("the balance is coloured", /^[+−]/.test(balance), balance);
    await page.evaluate(() => document.querySelector(".mwia-task-box details summary").click());
    text = await boxText(page, 0);
    check("the breakdown: actions, sales, reward, eggs you have, materials", /180 actions · Sell/.test(text) && /Reward 5,000 \+ 2 🎟/.test(text) && /Egg/.test(text) && /have 100/.test(text) && /Sugar/.test(text) && /Sell \(ask/.test(text), text);
    check("a task token is valued from the Task Shop", /Small Meteorite Cache/.test(text), text);
    text = await boxText(page, 1);
    check("cow: gathering needs nothing bought", /⏱ 23 min · Net \+/.test(text) && !/Cost/.test(text), text);
    await shot(page, "task-board.png");

    // 🛒 the missing materials: 180 of each less what you have (100 eggs).
    await page.evaluate(() => document.querySelector(".mwia-task-box summary").click());
    await page.evaluate(() => document.querySelector(".mwia-task-box .mwia-task-row > [data-task-cart]").click());
    await page.waitForFunction(() => /Cart:/.test(document.querySelector(".mwia-task-box")?.innerText || ""), { timeout: 5000 });
    const cart = await page.evaluate(() => window.cart.map((i) => [i.itemHrid, i.quantity]));
    const want = { "/items/egg": 80, "/items/wheat": 180, "/items/sugar": 720 };
    check("🛒 puts what you lack in the cart", cart.length === 3 && cart.every(([h, q]) => want[h] === q), JSON.stringify(cart));

    // The game moves the progress.
    gameSocket.send(JSON.stringify({ type: "quests_updated", endCharacterQuests: [{ ...donut, currentCount: 120 }] }));
    await page.$eval('[class*="RandomTask_randomTask__"] .cur', (n) => (n.textContent = "120"));
    await page.waitForFunction(() => /⏱ 6 min/.test(document.querySelector(".mwia-task-box summary")?.innerText || ""), { timeout: 5000 }).catch(() => {});
    check("a quests_updated moves the count (80 left: 6 min)", /⏱ 6 min/.test(await summaryText(page, 0)), await summaryText(page, 0));

    // The combat card: checked by itself.
    const bar = await page.evaluate(() => ({ text: document.querySelector(".mwia-task-bar")?.innerText || "", on: document.querySelector(".mwia-task-bar [data-task-auto]")?.checked, before: !!document.querySelector(".mwia-task-bar + #board") }));
    check("the switch above the list, on", bar.on === true && /Check fights automatically/.test(bar.text) && bar.before, JSON.stringify(bar));
    const t0 = Date.now();
    await page.waitForFunction(() => document.querySelectorAll(".mwia-task-box")[2]?.querySelector("summary"), { timeout: 600000, polling: 1000 });
    console.log(`the combat check took ${((Date.now() - t0) / 1000).toFixed(1)} s (after the cart and progress steps)`);
    text = await summaryText(page, 2);
    check("fly: the verdict on one line", /^(✅|⚠️) Equipped now · \d+ min · [+−]/.test(text.trim()) && text.trim().split("\n").length === 1, text);
    await page.evaluate(() => document.querySelectorAll(".mwia-task-box")[2].querySelector("summary").click());
    text = await boxText(page, 2);
    check("fly: tapped, the loadouts with their zone and Check again", /Equipped now · .*(Fly|Smelly Planet)/.test(text) && /Check again/.test(text), text);
    await shot(page, "task-board-fight.png");

    // A reload: the check is still there.
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data");
    await page.waitForFunction(() => document.querySelectorAll(".mwia-task-box").length === 3, { timeout: 20000 });
    text = await boxText(page, 2);
    check("after a reload the check is kept", /Equipped now · /.test(text) && !/Check my loadouts/.test(text), text);

    // A reroll keeps the task's id: the new monster is checked again by itself.
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-task-checks") || "{}")["103"]?.key);
    const rerolled = { ...fly, monsterHrid: "/monsters/rat", goalCount: 40 };
    gameSocket.send(JSON.stringify({ type: "quests_updated", endCharacterQuests: [rerolled] }));
    await page.evaluate(() => {
        const card = document.querySelectorAll('[class*="RandomTask_randomTask__"]')[2];
        card.querySelector('[class*="RandomTask_name__"]').textContent = "Defeat - Jerry";
        card.querySelector('[class*="RandomTask_progress__"]').innerHTML = 'Progress: <span class="cur">0</span> / 40';
    });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("mwia-task-checks") || "{}")["103"]?.key?.includes("/monsters/rat"), { timeout: 120000, polling: 1000 }).catch(() => {});
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-task-checks") || "{}")["103"]?.key);
    check("a reroll is checked again by itself", /fly/.test(before || "") && /rat\|40(\|\d+)?$/.test(after || ""), `${before} → ${after}; box: ${await boxText(page, 2)}; bar: ${await page.evaluate(() => document.querySelector(".mwia-task-bar")?.innerText)}`);
    text = await summaryText(page, 2);
    check("the rerolled card shows the new check", /Equipped now · /.test(text), await boxText(page, 2));

    // Switched off: a new fight task waits for a tap.
    await page.evaluate(() => document.querySelector(".mwia-task-bar [data-task-auto]").click());
    check("the switch is kept off", (await page.evaluate(() => localStorage.getItem("mwia-task-auto"))) === "0");
    const gnat = quest(104, { type: "/quest_type/monster", monsterHrid: "/monsters/fly", goalCount: 30, itemRewardsJSON: rewards(1000, 1) });
    gameSocket.send(JSON.stringify({ type: "quests_updated", endCharacterQuests: [gnat] }));
    await page.$eval("#board", (el, html) => el.insertAdjacentHTML("beforeend", html), card(gnat, "Defeat - Fly"));
    await new Promise((r) => setTimeout(r, 4000));
    text = await boxText(page, 3);
    check("switched off: a new fight shows only the button", /^⚔ Check my loadouts [(]30 kills[)]$/.test(text.trim()), text);
    await page.evaluate(() => document.querySelectorAll(".mwia-task-box")[3].querySelector("[data-task-check]").click());
    await page.waitForFunction(() => document.querySelectorAll(".mwia-task-box")[3]?.querySelector("summary"), { timeout: 600000, polling: 1000 });
    check("a tap checks it", /Equipped now · /.test(await summaryText(page, 3)), await boxText(page, 3));

    // A discarded task loses its box.
    gameSocket.send(JSON.stringify({ type: "quests_updated", endCharacterQuests: [{ ...cow, status: "/quest_status/discarded" }] }));
    await page.waitForFunction(() => document.querySelectorAll(".mwia-task-box").length === 3, { timeout: 5000 }).catch(() => {});
    check("a discarded task has no box", (await page.$$(".mwia-task-box")).length === 3);
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} failure(s)` : "all passed");
process.exit(failures ? 1 : 0);
