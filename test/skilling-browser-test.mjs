// End-to-end check of the Skilling tab: a fake game page with the client data,
// a fake socket that sends a character with buffs and teas, and a mock market.
// Usage: node test/skilling-browser-test.mjs <screenshot-dir>
// MOBILE=1 runs it at iPhone size (390×844). BROWSER_PATH picks another browser (Chromium).
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { NEAR_LEVELS, PLAN_MODES, RISKY_MARGIN, heldStock, levelProgress, liquidityRating, marketPricer, rankSkilling, skillingCharacter, usableTeas } from "../src/skilling.js";
import { rankUpgrades, toolTiers } from "../src/skilling-upgrades.js";
import { shortCoins } from "../src/format.js";
import { CART_SHIM } from "./cart-shim.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
// The real client ships the XP table; the simulator's data does not.
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
// The real client ships category names; the simulator's data does not.
clientData.actionCategoryDetailMap = {};
for (const action of Object.values(clientData.actionDetailMap)) {
    const last = action.category.split("/").pop();
    clientData.actionCategoryDetailMap[action.category] = { hrid: action.category, name: last.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) };
}
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const character = fixtureCharacter();
character.characterSkills = character.characterSkills.map((s) => ({ ...s, experience: clientData.levelExperienceTable[s.level] + 10 }));
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: clientData.levelExperienceTable[20] + 10 });
// A Large Pouch: two drink slots in every skill. Total level 800 is enough for a Giant Pouch (3 slots).
character.characterItems.push({ hash: "pouch", itemHrid: "/items/large_pouch", itemLocationHrid: "/item_locations/pouch", count: 1, enhancementLevel: 0 });
character.characterSkills.push({ skillHrid: "/skills/total_level", level: 800 });
// Tools: a Cheese Needle worn (Tailoring 20 allows an Azure Needle), Azure Shears in the inventory.
character.characterItems.push({ hash: "needle", itemHrid: "/items/cheese_needle", itemLocationHrid: "/item_locations/tailoring_tool", count: 1, enhancementLevel: 0 });
character.characterItems.push({ hash: "shears", itemHrid: "/items/azure_shears", itemLocationHrid: "/item_locations/inventory", count: 1, enhancementLevel: 0 });
// Enhancing and Alchemy, levelled by paying for it.
character.characterSkills.push({ skillHrid: "/skills/enhancing", level: 30, experience: clientData.levelExperienceTable[30] + 10 });
character.characterSkills.push({ skillHrid: "/skills/alchemy", level: 28, experience: clientData.levelExperienceTable[28] + 10 });
const FORAGING = "/action_types/foraging";
character.actionTypeDrinkSlotsMap = { ...character.actionTypeDrinkSlotsMap, [FORAGING]: [{ itemHrid: "/items/wisdom_tea" }, null, null] };
character.equipmentActionTypeBuffsMap = { [FORAGING]: [{ typeHrid: "/buff_types/action_speed", flatBoost: 0.15, ratioBoost: 0 }] };
character.houseActionTypeBuffsMap = { [FORAGING]: [{ typeHrid: "/buff_types/efficiency", flatBoost: 0.03, ratioBoost: 0 }] };
// The game's own copy of the tea buffs; the tab adds teas itself, so these must not count twice.
character.consumableActionTypeBuffsMap = { [FORAGING]: [{ typeHrid: "/buff_types/wisdom", flatBoost: 0.12, ratioBoost: 0 }] };

// Market: every item at three times its vendor price, best bid at 2.5 times (a
// spread within WIDE_SPREAD, so listings are valued at the ask).
// Nobody bids on Cotton Fabric; nobody sells Gathering Tea.
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) {
    const vendor = item.sellPrice || 1;
    marketData[item.hrid] = { 0: { a: 3 * vendor, b: item.hrid === "/items/cotton_fabric" ? -1 : 2.5 * vendor } };
}
marketData["/items/gathering_tea"] = { 0: { a: -1, b: 10 } };
// Nobody sells Super or Ultra level teas: the lists stay within your levels + 3 (a level tea unlocks jobs above
// your level – skilling-test checks that; here the plain +3 teas are for sale, Tailoring Tea cheaply).
for (const item of Object.values(clientData.itemDetailMap)) if (/^\/items\/(super|ultra)_\w+_tea$/.test(item.hrid) && (item.consumableDetail?.buffs || []).some((b) => /_level$/.test(b.typeHrid))) marketData[item.hrid] = { 0: { a: -1, b: 10 } };
// Cheap Efficiency and Tailoring Tea: a third tea slot pays for itself.
marketData["/items/efficiency_tea"] = { 0: { a: 2, b: 1 } };
marketData["/items/tailoring_tea"] = { 0: { a: 2, b: 1 } };
marketData["/items/artisan_tea"] = { 0: { a: 2, b: 1 } };
// Enhancing Essence nearly worthless: Enhancing sells its +levels here (decomposing them is checked on its own).
marketData["/items/enhancing_essence"] = { 0: { a: 2, b: 1 } };
// Tailoring Essence too: the tailoring products sell (decomposing them into essence is checked in Node).
marketData["/items/tailoring_essence"] = { 0: { a: 2, b: 1 } };
// Cotton Boots sell for 2% more than their materials cost: a thin margin.
const bootsCost = clientData.actionDetailMap["/actions/tailoring/cotton_boots"].inputItems.reduce((sum, i) => sum + i.count * marketData[i.itemHrid][0].a, 0);
marketData["/items/cotton_boots"] = { 0: { a: Math.round((bootsCost * 1.02) / 0.96), b: Math.round(bootsCost) } };

const items = (c) => new Map(c.characterItems.map((i) => [i.hash, i]));
// No +level is for sale or bought in this market: an enhanced item sells at its +0 bid (a floor), after tax.
const resale = (hrid) => ({ price: marketData[hrid][0].b * 0.96, source: "lower", level: 0, floor: marketData[hrid][0].b * 0.96, sold: null });
const ownedOf = (c) => (hrid) => heldStock(c, items(c), hrid).inventory;
const market = (sellAt) => marketPricer((hrid) => marketData[hrid]?.[0], clientData, sellAt);
const books = new Map();
// No price history in the test browser: every market is rated thin.
const planFor = (c, { mode = "away", sellAt = "ask" } = {}) => {
    const have = (hrid) => heldStock(c, items(c), hrid).inventory;
    return { ...PLAN_MODES[mode], stock: (a) => heldStock(c, items(c), a.outputItems?.[0]?.itemHrid), book: (a) => books.get(a.outputItems?.[0]?.itemHrid) || null, coins: have("/items/coin"), have, sellAt, liquidity: (a) => (a.outputItems?.[0]?.itemHrid === "/items/coin" ? { rating: "stable", known: true, coin: true } : liquidityRating(null)), inputMarket: (hrid) => ({ liquidity: liquidityRating(null), book: books.get(hrid) || null }) };
};
const expectRank = (c, options) => rankSkilling(skillingCharacter(c, items(c), clientData), clientData, market(options.sellAt || "ask"), { plan: planFor(c, options), leveling: { resale, owned: ownedOf(c) }, ...options });

// The item on top of the Enhancing list (all-gold focus) is in the inventory, so ▶ can put it in the slot.
const topEnhance = expectRank(character, { skill: "enhancing", goldWeight: 1 }).available[0];
character.characterItems.push({ hash: "enh", itemHrid: topEnhance.action.itemHrid, itemLocationHrid: "/item_locations/inventory", count: 1, enhancementLevel: 0 });
// Its +1 has a lone listing far above anything, with nobody bidding: it must not count.
const LONE = topEnhance.action.itemHrid;
marketData[LONE] = { ...marketData[LONE], 1: { a: 1e9, b: -1 } };

// The best tailoring item: 5 in the inventory, 3 on a sell order, and an order
// book where some buy orders pay above break-even and some don't.
// The best Tailoring job within your level (not one a Tailoring Tea unlocks): the ledger checks swap in Artisan Tea,
// which would shut a tea-unlocked job out, as in the game.
const topTailoring = rankSkilling(skillingCharacter(character, items(character), clientData), clientData, market("ask"), { skill: "tailoring" }).available.find((e) => !e.unlockTea && !e.current.locked);
const PRODUCT = topTailoring.action.outputItems[0].itemHrid;
character.characterItems.push({ hash: "stock", itemHrid: PRODUCT, itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count: 5 });
character.myMarketListings = [{ id: 1, itemHrid: PRODUCT, enhancementLevel: 0, isSell: true, orderQuantity: 10, filledQuantity: 7, status: "/market_order_status/active" }];
const askPrice = marketData[PRODUCT][0].a;
const orderBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: PRODUCT, orderBooks: [{
    asks: [{ price: askPrice, quantity: 40 }],
    bids: [{ price: askPrice, quantity: 60 }, { price: Math.round(askPrice * 0.9), quantity: 30 }, { price: 1, quantity: 1000 }],
}] } };
const coinText = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
// A row's gold: what the planned hours give, so a job shorter than them shows less.
const rowGold = (e) => `${coinText(e.goldPerDay * (e.suggestion?.count && e.fill < 1 ? e.fill : 1))}/day`;

const MOBILE = !!process.env.MOBILE;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script><script>${CART_SHIM}</script>
<style>body{background:#0b0e1a;color:#ddd;font-family:sans-serif}</style></head><body>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
  // MWITools' public API: only the market opener is used here.
  // Opening the market shows the game's marketplace panel; the test closes it again.
  window.MWITools = { shopping: { openMarketplace: (hrid, level) => {
    window.marketOpened = hrid + "+" + level;
    setTimeout(() => document.body.insertAdjacentHTML("beforeend", '<div class="MarketplacePanel_marketplacePanel__x" style="position:fixed;inset:0;background:#123">Marketplace</div>'), 200);
    return true;
  }, ready: true, getCartItem: () => null, addToCart: (list) => { (window.cart ||= []).push(...list); return { ok: true }; } } };
  // The game: navigation, skill page with category tabs, action cards, action panel.
  const production = Object.values(data.actionDetailMap).filter((a) => a.function === "/action_functions/production" || a.function === "/action_functions/gathering");
  document.body.insertAdjacentHTML("afterbegin", '<nav id="nav"></nav><div id="skillpage"></div>');
  document.getElementById("nav").innerHTML = '<div class="NavigationBar_navigationLinks__zz">' + ["tailoring", "foraging", "enhancing", "alchemy"].map((s) => '<div class="NavigationBar_navigationLink__abc" data-skill="' + s + '"><svg><use href="/sprites/skills.svg#' + s + '"></use></svg>' + s + '</div>').join("") + '</div>';
  function showSkill(skill, category) {
    const list = production.filter((a) => a.type === "/action_types/" + skill);
    const categories = [...new Set(list.map((a) => a.category))];
    const current = category || categories[0];
    const page = document.getElementById("skillpage");
    page.innerHTML = '<div>' + categories.map((c) => '<button role="tab" aria-selected="' + (c === current) + '" data-cat="' + c + '">' + data.actionCategoryDetailMap[c].name + '</button>').join("") + '</div>' +
      list.filter((a) => a.category === current).map((a) => '<div class="SkillAction_skillAction__x" data-hrid="' + a.hrid + '"><svg><use href="/sprites/items.svg#' + (a.outputItems ? a.outputItems[0].itemHrid : a.hrid).split("/").pop() + '"></use></svg><div class="SkillAction_name__x">' + a.name + '</div></div>').join("");
    page.querySelectorAll("[role=tab]").forEach((b) => b.onclick = () => setTimeout(() => showSkill(skill, b.dataset.cat), 50));
    page.querySelectorAll(".SkillAction_skillAction__x").forEach((c) => c.onclick = () => setTimeout(() => openPanel(data.actionDetailMap[c.dataset.hrid]), 50));
  }
  document.querySelectorAll(".NavigationBar_navigationLink__abc").forEach((l) => l.onclick = () => setTimeout(() => showSkill(l.dataset.skill), 80));
  // The game's own Enhance / Alchemize handlers and their windows (React-like: a component behind the input).
  const gameRoot = document.createElement("div");
  gameRoot.id = "root";
  document.body.appendChild(gameRoot);
  gameRoot["__reactContainer$t"] = { current: { stateNode: {
    handleEnhanceItem: (hash) => { window.enhanceCall = hash; setTimeout(() => levelPanel("enhancing", hash), 50); },
    handleAlchemizeItem: (hash) => { window.alchemyCall = hash; setTimeout(() => levelPanel("alchemy", hash), 50); },
    handleMoveCharacterActionToFront: (id) => { window.moveFront = id; },
    handleMoveCharacterAction: (id, after) => { window.moveAfter = [id, after]; },
  } } };
  function levelPanel(kind, hash) {
    document.querySelector(".lvl")?.remove();
    const box = document.createElement("div");
    box.className = "lvl";
    const tabs = kind === "alchemy" ? ["Coinify", "Decompose", "Transmute", "Unrefine"].map((t) => '<button role="tab" aria-selected="' + (t === "Coinify") + '">' + t + "</button>").join("") : "";
    box.innerHTML = tabs + '<div class="SkillActionDetail_' + kind + 'Component__q"><input type="text"><div class="SkillActionDetail_buttonsContainer__q"><button>Add to Queue</button></div></div>';
    document.body.appendChild(box);
    const comp = { state: { primaryItemHash: hash },
      enhancingMaxLevelChanged: (e) => { window.enhanceTarget = e.target.value; comp.state.enhancingMaxLevel = Number(e.target.value); },
      selectEnhancingItemHandler: (h) => { comp.state.primaryItemHash = h; },
      // Changing the tab empties the slot, as a fresh window would.
      selectAlchemyItemHandler: (h) => { comp.state.primaryItemHash = h; window.alchemyItem = h; },
      maxActionCountChanged: (e) => { window.alchemyCount = e.target.value; },
      unlimitedActionCountClicked: () => { window.alchemyUnlimited = true; },
      // The extra slots, under names like the game's own (the real ones are found by name).
      selectProtectionItemHandler: (h) => { comp.state.protectionItemHash = h; window.protectionItem = h; },
      enhancingProtectionMinLevelChanged: (e) => { comp.state.enhancingProtectionMinLevel = Number(e.target.value); window.protectFrom = e.target.value; } };
    if (!window.noCatalystMethod) comp.selectCatalystItemHandler = (h) => { comp.state.catalystItemHash = h; window.catalystItem = h; };
    // Current builds: no keys on the elements, the component is found from the legacy root.
    if (window.legacyReact) {
      const rootFiber = gameRoot._reactRootContainer._internalRoot.current;
      const compFiber = { stateNode: comp, return: rootFiber };
      compFiber.child = { stateNode: box.querySelector("input"), return: compFiber };
      rootFiber.child = compFiber;
    } else box.querySelector("input")["__reactFiber$t"] = { stateNode: null, return: { stateNode: comp, return: null } };
    box.querySelectorAll("[role=tab]").forEach((b) => b.onclick = () => { box.querySelectorAll("[role=tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b))); window.alchemyTab = b.textContent; comp.state.primaryItemHash = null; });
  }
  function openPanel(action) {
    document.querySelector(".modal")?.remove();
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.innerHTML = '<div class="SkillActionDetail_regularComponent__y"><div class="SkillActionDetail_name__y">' + action.name + '</div>' +
      '<div class="SkillActionDetail_maxActionCountInput__y"><input type="text" value="∞"></div>' +
      '<div class="SkillActionDetail_buttonsContainer__y"><button class="start">Start</button><button class="queue">Add to Queue</button></div></div>';
    document.body.appendChild(modal);
  }
</script></body></html>`;

let sockets = [];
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
const wss = new WebSocketServer({ server });
wss.on("connection", (socket) => {
    sockets.push(socket);
    socket.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
// Rows of the section with this heading ("Best now", "Unlocks soon").
const rows = (page, heading = "Best now") => page.$$eval(".mwia-body section", (sections, title) => [...(sections.find((s) => s.querySelector("h3")?.textContent === title)?.querySelectorAll(".mwia-skill-row") || [])].map((row) => ({
    name: row.querySelector(".mwia-skill-name").childNodes[0].textContent.trim(),
    enh: row.querySelector(".mwia-enh")?.textContent || "",
    sub: row.querySelector(".mwia-skill-name small").textContent,
    gold: row.querySelector(".mwia-skill-nums b").textContent,
    xp: row.querySelector(".mwia-skill-nums .mwia-dim").textContent,
    hint: row.querySelector(".mwia-skill-hint")?.textContent || "",
    warn: row.querySelector(".mwia-warn")?.title || "",
})), heading);
// A click that survives the panel being drawn again between finding the element and
// clicking it ("Node is detached"): found again and clicked, a few times.
const click = async (page, selector) => {
    for (let i = 0; ; i++) {
        try {
            return await page.click(selector);
        } catch (error) {
            if (i >= 4 || !/detached|not clickable|No element found/.test(error.message)) throw error;
            await new Promise((r) => setTimeout(r, 300));
        }
    }
};
const select = async (page, setting, value) => {
    // In one go: page.select finds the menu and then sets it, and the tab may be drawn again in between.
    await page.waitForSelector(`[data-setting="${setting}"]`);
    await page.evaluate((name, v) => {
        const menu = document.querySelector(`[data-setting="${name}"]`);
        menu.value = v;
        menu.dispatchEvent(new Event("change", { bubbles: true }));
    }, setting, value);
    await new Promise((r) => setTimeout(r, 100));
};

try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport(MOBILE ? { width: 390, height: 844 } : { width: 1300, height: 900 });
    // The Focus checks below rank Enhancing and Alchemy by the slider: ⏱ pay back (on by default) is checked on its own.
    await page.evaluateOnNewDocument(() => { if (!localStorage.getItem("mwia-settings")) localStorage.setItem("mwia-settings", JSON.stringify({ skillingPayBack: false })); });
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await click(page, ".mwia-launcher");
    await page.waitForSelector('[data-tab="skilling"]');
    await click(page, '[data-tab="skilling"]');
    await page.waitForSelector(".mwia-skill-row", { timeout: 8000 });

    // All skills, my teas, sell at ask.
    const expected = expectRank(character, { skill: "all", teaMode: "current" });
    const shown = await rows(page);
    check("ranked list shown", shown.length > 0, `${shown.length} rows`);
    check("top rows match the calculation", expected.available.slice(0, 5).every((e, i) => shown[i]?.name === e.action.name && shown[i].gold === rowGold(e)),
        JSON.stringify(shown.slice(0, 3)) + " vs " + expected.available.slice(0, 3).map((e) => `${e.action.name} ${coinText(e.goldPerDay)}`).join(", "));
    check("XP per day shown", shown.every((r) => /XP\/day$/.test(r.xp)));
    const levels = Object.fromEntries(character.characterSkills.map((s) => [s.skillHrid.split("/").pop(), s.level]));
    // Above your level only with a level tea (+3 for sale here), and then marked.
    const tooHigh = shown.filter((r) => { const [skill, level] = r.sub.toLowerCase().split(" "); return !(Number(level) <= (levels[skill] ?? 0) || (Number(level) <= (levels[skill] ?? 0) + 3 && /🍵 needs \w+ Tea/.test(r.sub))); });
    check("only actions within your levels (or a level tea's +3, marked)", tooHigh.length === 0, JSON.stringify(tooHigh.slice(0, 2)));
    check("no woodcutting without the skill", !shown.some((r) => /^Woodcutting/.test(r.sub)));
    await page.screenshot({ path: path.join(shotDir, "skilling-1-all.png") });

    // Foraging: buffs from equipment and house, wisdom tea from the slot (not counted twice).
    await select(page, "skillingSkill", "foraging");
    const foraging = await rows(page);
    const expForaging = expectRank(character, { skill: "foraging", teaMode: "current" });
    check("skill filter shows only that skill", foraging.length > 0 && foraging.every((r) => /^Foraging/.test(r.sub)), foraging.map((r) => r.sub).join(", "));
    const top = expForaging.available[0];
    check("foraging numbers match (speed, efficiency, wisdom tea)", foraging[0].name === top.action.name && foraging[0].gold === `${coinText(top.goldPerDay)}/day` && foraging[0].xp === `${coinText(top.xpPerDay)} XP/day`,
        `${JSON.stringify(foraging[0])} vs ${top.action.name} ${coinText(top.goldPerDay)} ${coinText(top.xpPerDay)}`);
    check("speed and efficiency buffs counted", Math.abs(top.speed - 0.15) < 1e-9 && Math.abs(top.efficiency - top.levelEfficiency - 0.03) < 1e-9 && Math.abs(top.xpPerAction - top.action.experienceGain.value * 1.12) < 1e-9,
        `speed ${top.speed} eff ${top.efficiency} xp ${top.xpPerAction}`);
    check("tea suggestion hint", !top.betterTeas || /with other teas/.test(foraging[0].hint), foraging[0].hint);
    check("no tea nobody sells is suggested", expForaging.available.every((e) => !e.best.result.teas.includes("/items/gathering_tea")));

    // Expanding a row shows the calculation and the tea advice.
    await click(page, ".mwia-skill-row summary");
    const detail = await page.$eval(".mwia-skill-row[open] .mwia-skill-detail", (n) => n.textContent);
    check("tap shows the calculation", /actions\/h/.test(detail) && /Each action gives/.test(detail) && /Wisdom Tea/.test(detail) && /\+15\.0% speed/.test(detail), detail.slice(0, 200));
    const layout = await page.$eval(".mwia-skill-row[open] .mwia-skill-detail", (n) => ({ sections: [...n.querySelectorAll(".mwia-skill-sec")].map((d) => d.querySelector("summary").textContent.trim()), open: n.querySelectorAll(".mwia-skill-sec[open]").length }));
    check("detail is short headings that open", layout.sections.length >= 4 && layout.open === 0 && /^⏱ Speed \d+ actions\/h$/.test(layout.sections[0]) && layout.sections.some((t) => /^🍵 Teas/.test(t)), JSON.stringify(layout));
    check("tap shows the tea advice", /Your teas: Wisdom Tea/.test(detail) && (/Best:/.test(detail) || /already the best/.test(detail)));
    await page.screenshot({ path: path.join(shotDir, "skilling-2-foraging.png") });

    // Unlocks soon, with the time it takes.
    const near = await rows(page, "Unlocks soon");
    const expNear = expForaging.upcoming;
    check("near-unlock list within reach", near.length === expNear.length && near.length > 0 && expNear.every((e) => e.needLevels <= NEAR_LEVELS), `${near.length} vs ${expNear.length}`);
    check("near-unlock shows time to level", /in \d+ levels? · ~[\d.]+ (min|h|days)/.test(near[0]?.sub || ""), near[0]?.sub);

    // Best teas ranking.
    await select(page, "skillingTeas", "best");
    const expBest = expectRank(character, { skill: "foraging", teaMode: "best" });
    // A slow machine takes longer than select's wait to rank with every tea setup.
    await page.waitForFunction((gold) => document.querySelector(".mwia-skill-row .mwia-skill-nums b")?.textContent === gold, { timeout: 5000 }, rowGold(expBest.available[0])).catch(() => null);
    const best = await rows(page);
    check("best-teas ranking matches", best[0].gold === rowGold(expBest.available[0]), `${best[0].gold} vs ${rowGold(expBest.available[0])}`);
    check("best teas earn at least as much", expBest.available[0].profitPerHour >= top.profitPerHour - 1e-6);

    // Thin market: nobody bids on Cotton Fabric.
    await select(page, "skillingTeas", "current");
    await select(page, "skillingSkill", "tailoring");
    const tailoring = await rows(page);
    const fabric = tailoring.find((r) => r.name === "Cotton Fabric");
    check("thin-market warning", !!fabric && /No buy orders for Cotton Fabric/.test(fabric.warn), JSON.stringify(fabric));

    // Selling at the bid changes the prices.
    await select(page, "skillingSellAt", "bid");
    const bid = await rows(page);
    const expBid = expectRank(character, { skill: "tailoring", teaMode: "current", sellAt: "bid" });
    check("sell at bid matches", bid[0].gold === (expBid.available[0].valid ? rowGold(expBid.available[0]) : "–"), `${bid[0].name} ${bid[0].gold} vs ${expBid.available[0].action.name} ${rowGold(expBid.available[0])}`);
    await select(page, "skillingSellAt", "ask");

    // Thin margin (shown in active mode; away leaves it out).
    await select(page, "skillingSellAt", "ask");
    await select(page, "skillingMode", "active");
    const bootsRows = await rows(page);
    const boots = bootsRows.find((r) => r.name === "Cotton Boots");
    await select(page, "skillingMode", "away");
    const expBoots = expectRank(character, { skill: "tailoring" }).available.find((e) => e.action.name === "Cotton Boots");
    check("thin-margin warning", expBoots.margin > 0 && expBoots.margin < RISKY_MARGIN && /Thin margin: a [\d.]+% drop/.test(boots?.warn || ""), `${expBoots.margin} ${JSON.stringify(boots)} (${bootsRows.length} rows: ${bootsRows.map((r) => r.name).join(", ")})`);

    // Sales a day come from the price history; there is no setting for them.
    check("no Max sold/day setting", !(await page.$('[data-setting="skillingSellCap"]')));

    // Crates and caches are worth what they hold.
    const crate = market("ask").sell("/items/small_artisans_crate");
    check("crates valued by their contents", crate.source === "contents" && crate.price > 1000, JSON.stringify(crate));
    const cowbell = market("ask").sell("/items/cowbell");
    check("a cowbell is a tenth of a bag (18% tax)", Math.abs(cowbell.price - (marketData["/items/bag_of_10_cowbells"][0].a * 0.82) / 10) < 1e-6, JSON.stringify(cowbell));

    // How many to make, without the market: an 8 h job less what you hold and have
    // listed, within 10% of the coins (a thin market: no history here).
    await select(page, "skillingSkill", "tailoring");
    const expPlan = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid).suggestion;
    const planRow = (await rows(page)).find((r) => r.name === topTailoring.action.name);
    check("suggestion without the market, less stock and listings", expPlan.known && expPlan.held === 8 && expPlan.liquidity.rating === "thin" && expPlan.count > 0 && planRow?.sub.includes(`🔴 thin market · make ${expPlan.count.toLocaleString("en-US")}`),
        `${JSON.stringify(expPlan && { held: expPlan.held, count: expPlan.count, coins: expPlan.limitedByCoins })} / ${planRow?.sub}`);
    const planNums = await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] summary`, (n) => ({ time: n.querySelector("small .mwia-warn")?.textContent || "", full: n.querySelector(".mwia-skill-full")?.textContent || "", short: !!n.querySelector(".mwia-skill-full.mwia-warn") }));
    const planEntry = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid);
    check("a job short of 8 h: the time marked with what cut it, the gold for the 8 h", expPlan.fill < 0.95 && expPlan.short === "coins" && /^[\d.]+ (h|min) of 8 h – coins$/.test(planNums.time) && planNums.short && planNums.full === `full 8 h: ${coinText(planEntry.goldPerDay)}/day` && planRow.gold === rowGold(planEntry),
        JSON.stringify({ planNums, fill: expPlan.fill, short: expPlan.short, gold: planRow.gold }));
    check("a thin market gets 10% of the coins", expPlan.limitedByCoins && expPlan.batch.toBuy <= 500000 * 0.1 + 1e-6 && expPlan.coinShare === 0.1, JSON.stringify({ toBuy: expPlan.batch.toBuy, share: expPlan.coinShare }));
    const batch = expPlan.batch;
    check("batch cost and profit add up", Math.abs(batch.materials - expPlan.count * topTailoring.costPerAction) < 1e-6 && Math.abs(batch.profit - (batch.revenue - batch.materials - batch.teas)) < 1e-6 && planRow.sub.includes(`${coinText(batch.materials)} in, +${coinText(batch.profit)}`),
        `${planRow.sub} vs ${coinText(batch.materials)} / ${coinText(batch.profit)}`);
    const rich = { ...character, characterItems: [...character.characterItems, { hash: "rich", itemHrid: "/items/coin", itemLocationHrid: "/item_locations/inventory", count: 1e13 }] };
    const richPlan = expectRank(rich, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid).suggestion;
    check("with coins to spare: the planned 8 h less your stock", !richPlan.limitedByCoins && richPlan.count === Math.ceil((Math.floor(8 * topTailoring.actionsPerHour) * topTailoring.mainCount - 8) / topTailoring.mainCount - 1e-9) && richPlan.hours <= 8 + 1e-9,
        JSON.stringify({ count: richPlan.count, hours: richPlan.hours }));

    // Materials in the bag make it dearer or cheaper: the row says which figure is with them and which when buying.
    const bagOf = (count) => ({ hash: "heldmat", itemHrid: topTailoring.action.inputItems[0].itemHrid, itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count });
    const setBag = async (count) => {
        for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [bagOf(count)] }));
        await new Promise((r) => setTimeout(r, 400));
        await select(page, "skillingSkill", "all");
        await select(page, "skillingSkill", "tailoring");
    };
    await setBag(100000);
    const heldNums = await page.$$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] .mwia-skill-full`, (list) => [...list.map((n) => n.textContent), list[0]?.parentElement.querySelector("b").textContent]);
    const amount = (text) => parseFloat(text.replace("−", "-").replace(/,/g, "")) * ({ k: 1e3, M: 1e6, B: 1e9 }[/[kMB](?=\/)/.exec(text)?.[0]] || 1);
    check("with the materials in the bag: 'with what you have', and what buying them gives", heldNums[0] === "with what you have" && /\/day buying$/.test(heldNums[1] || "") && amount(heldNums[1]) < amount(heldNums[2]), JSON.stringify(heldNums));
    await page.screenshot({ path: path.join(shotDir, "skilling-2b-held.png") });
    await setBag(0);

    // An order book seen on the market is shown, but doesn't change the count.
    books.set(PRODUCT, { at: Date.now(), asks: orderBook.marketItemOrderBooks.orderBooks[0].asks, bids: orderBook.marketItemOrderBooks.orderBooks[0].bids });
    for (const socket of sockets) socket.send(JSON.stringify(orderBook));
    await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
    await select(page, "skillingSkill", "all");
    await select(page, "skillingSkill", "tailoring");
    const withBook = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid).suggestion;
    await page.waitForSelector(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] .mwia-skill-detail`, { timeout: 5000 }).catch(async () => console.log("rows shown:", await page.$$eval(".mwia-skill-row", (r) => r.map((x) => x.dataset.hrid + (x.open ? "(open)" : "")).join(" "))));
    const bookDetail = await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] .mwia-skill-detail`, (n) => n.textContent);
    check("order book shown, count unchanged", withBook.count === expPlan.count && withBook.profitableBids === 90 && /On the market .* ago: 90 in buy orders/.test(bookDetail) && /thin market: under 12 hours of prices/.test(bookDetail), bookDetail.slice(0, 300));
    check("materials to buy listed with their markets", /To buy: [\d,]+ .*🔴 thin market \(too little history\) – open it on the market/.test(bookDetail), bookDetail);

    // A material's order book caps the job at what was listed near its lowest ask.
    const material = topTailoring.inputs[0].itemHrid;
    const materialAsk = marketData[material][0].a;
    const listed = Math.ceil(topTailoring.inputs[0].count * 10);
    const materialBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: material, orderBooks: [{ asks: [{ price: materialAsk, quantity: listed }, { price: materialAsk * 2, quantity: 1e6 }], bids: [] }] } };
    books.set(material, { at: Date.now(), asks: materialBook.marketItemOrderBooks.orderBooks[0].asks, bids: [] });
    for (const socket of sockets) socket.send(JSON.stringify(materialBook));
    await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
    await select(page, "skillingSkill", "all");
    await select(page, "skillingSkill", "tailoring");
    const byMaterial = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid).suggestion;
    const cappedDetail = await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] .mwia-skill-detail`, (n) => n.textContent);
    check("a material's order book caps the job", byMaterial.limitedByBook === material && byMaterial.count < expPlan.count && byMaterial.count > 0 && byMaterial.count * topTailoring.inputs[0].count <= listed + 1e-9 + heldStock(character, items(character), material).inventory && new RegExp(`Capped at the .* you can get: ${listed} listed at ≤ `).test(cappedDetail) && /bought up from its lowest ask while the last action still makes/.test(cappedDetail) && cappedDetail.includes(`make ${byMaterial.count.toLocaleString("en-US")}`),
        `${byMaterial.count} / ${cappedDetail.slice(0, 400)}`);
    check("order book survives a reload", await page.evaluate((hrid) => !!JSON.parse(localStorage.getItem("mwia-order-books") || "{}")[hrid], PRODUCT));

    // The market button opens the item on the market (through MWITools' API here).
    const second = expectRank(character, { skill: "tailoring" }).available.find((e) => e.suggestion && e.hrid !== topTailoring.hrid);
    const secondItem = second.action.outputItems[0].itemHrid;
    await page.$eval(`.mwia-skill-row[data-hrid="${second.hrid}"]`, (row) => { row.open = true; });
    await click(page, `.mwia-skill-row[data-hrid="${second.hrid}"] [data-action="skilling-market"]`);
    const opened = await page.evaluate(() => ({ market: window.marketOpened, hidden: document.querySelector(".mwia-panel").classList.contains("mwia-hidden") }));
    check("market button opens the item on the market", opened.market === secondItem + "+0" && opened.hidden, JSON.stringify(opened));
    // Closing the market brings the panel back on the same row, still open.
    await page.waitForSelector('[class*="MarketplacePanel_marketplacePanel"]');
    await new Promise((r) => setTimeout(r, 700));
    check("panel stays hidden while the market is open", await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden")));
    await page.evaluate(() => document.querySelector('[class*="MarketplacePanel_marketplacePanel"]').remove());
    await page.waitForFunction(() => !document.querySelector(".mwia-panel").classList.contains("mwia-hidden"), { timeout: 3000 }).catch(() => null);
    const back = await page.evaluate((hrid) => {
        const row = [...document.querySelectorAll(".mwia-skill-row")].find((r) => r.dataset.hrid === hrid);
        const body = document.querySelector(".mwia-body").getBoundingClientRect();
        const box = row?.getBoundingClientRect();
        return { shown: !document.querySelector(".mwia-panel").classList.contains("mwia-hidden"), open: !!row?.open, inView: !!box && box.top >= body.top - 1 && box.top < body.bottom };
    }, second.hrid);
    check("closing the market brings the panel back on the same open row", back.shown && back.open && back.inView, JSON.stringify(back));

    // Active: half-hour jobs, 20% of the coins on a thin market, thin margins shown.
    await select(page, "skillingMode", "active");
    const expActive = expectRank(character, { skill: "tailoring", mode: "active" }).available;
    const activeRows = await rows(page);
    const activeTop = expActive.find((e) => e.hrid === topTailoring.hrid).suggestion;
    check("active mode plans half-hour jobs", activeTop.plannedHours === 0.5 && activeTop.coinShare === 0.2 && activeRows.find((r) => r.name === topTailoring.action.name)?.sub.includes(`make ${activeTop.count.toLocaleString("en-US")}`), JSON.stringify({ count: activeTop.count }));
    check("active mode shows thin margins", activeRows.some((r) => r.name === "Cotton Boots") && expActive.every((e) => !e.thinMargin));
    check("plan mode is saved", await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-settings")).skillingMode === "active"));
    // Medium: 2 h jobs, 15% of the coins on a thin market, thin margins shown.
    await select(page, "skillingMode", "medium");
    const mediumTop = expectRank(character, { skill: "tailoring", mode: "medium" }).available.find((e) => e.hrid === topTailoring.hrid).suggestion;
    const mediumRows = await rows(page);
    check("medium mode plans 2 h jobs", mediumTop.plannedHours === 2 && mediumTop.coinShare === 0.15 && mediumRows.find((r) => r.name === topTailoring.action.name)?.sub.includes(`make ${mediumTop.count.toLocaleString("en-US")}`) && mediumRows.some((r) => r.name === "Cotton Boots"), JSON.stringify({ count: mediumTop.count }));
    await select(page, "skillingMode", "away");
    const awayRows = await rows(page);
    const awayExp = expectRank(character, { skill: "tailoring" }).available;
    check("away mode leaves thin margins out of the list", !awayRows.some((r) => r.name === "Cotton Boots") && awayExp.find((e) => e.action.name === "Cotton Boots").thinMargin && awayRows.every((r, i) => r.name === awayExp.filter((e) => !e.thinMargin)[i].action.name),
        awayRows.map((r) => r.name).join(", "));
    check("show all mentions the thin margins", /\(\d+ with a thin margin\)/.test(await page.$eval('[data-action="skilling-all"]', (n) => n.textContent).catch(() => "")));

    // The button opens the action in the game with the count filled in.
    await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"]`, (row) => { row.open = true; });
    await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] [data-action="skilling-make"]`, (b) => b.scrollIntoView({ block: "end" }));
    const buttonVisible = await page.$eval(`.mwia-skill-row[data-hrid="${topTailoring.hrid}"] .mwia-skill-buttons`, (n) => n.getBoundingClientRect().height > 0).catch(() => false);
    check("make and market buttons are at the top of the opened row", buttonVisible);
    await page.screenshot({ path: path.join(shotDir, "skilling-5-plan.png") });
    await click(page, `.mwia-skill-row[data-hrid="${topTailoring.hrid}"] [data-action="skilling-make"]`);
    await page.waitForFunction(() => /^\d+$/.test(document.querySelector(".modal input")?.value || ""), { timeout: 6000 }).catch(() => null);
    const filled = await page.evaluate(() => ({ name: document.querySelector(".modal .SkillActionDetail_name__y")?.textContent, value: document.querySelector(".modal input")?.value, hidden: document.querySelector(".mwia-panel").classList.contains("mwia-hidden") }));
    check("make button opens the action with the count", filled.name === topTailoring.action.name && filled.value === String(byMaterial.count) && filled.hidden, JSON.stringify(filled));
    // The action window says which teas to have in the slots, and buys what is missing.
    await page.waitForSelector(".modal .mwia-guide-box", { timeout: 4000 }).catch(() => null);
    const teaAdvice = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid);
    const adviceTeas = teaAdvice.betterTeas ? teaAdvice.best.result.teas : teaAdvice.current.teas;
    const guide = await page.evaluate(() => {
        const box = document.querySelector(".modal .mwia-guide-box");
        return box && { text: box.textContent.replace(/\s+/g, " "), title: box.querySelector(".mwia-guide-head")?.title || "", lines: [...box.querySelectorAll("li")].map((li) => li.className + ":" + li.textContent.replace(/\s+/g, " ").trim()), beforeButtons: (() => {
            // Before the game's buttons, with only the advisor's own boxes (🔨 Make's line) between: which of them is drawn last varies.
            let el = box.nextElementSibling;
            while (el && /(^|\s)mwia-/.test(el.className || "")) el = el.nextElementSibling;
            return !!el?.matches('[class*="buttonsContainer"]');
        })(), cart: !!box.querySelector("[data-guide-cart]") };
    });
    const names = (list) => list.map((hrid) => clientData.itemDetailMap[hrid].name);
    check("action window lists the teas to put in", guide && guide.beforeButtons && names(adviceTeas).every((n) => guide.lines.some((l) => l.startsWith("mwia-guide-add:➕ Put in " + n))) && /2 tea slots \(Large Pouch\)/.test(guide.title) && adviceTeas.length <= 2,
        JSON.stringify(guide) + " vs " + names(adviceTeas));
    // 🎯 The level line counts with the teas the box advises (you queue the job and switch teas after), not the slots'.
    await page.waitForFunction(() => /^→ Lv/.test(document.querySelector(".modal .mwia-target-out")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const target = await page.$eval(".modal .mwia-target-out", (n) => ({ text: n.textContent, title: n.title })).catch(() => null);
    check("🎯 the level line counts with the advised teas", target && target.title === `With the advised teas: ${names(adviceTeas).join(", ") || "none"}`, JSON.stringify(target) + " vs " + names(adviceTeas));
    await page.evaluate(() => (window.cart = []));
    await click(page, ".modal [data-guide-cart]");
    await page.waitForFunction(() => /Cart: added/.test(document.querySelector(".modal .mwia-guide-box")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    const guideCart = await page.evaluate(() => window.cart);
    const guideStatus = await page.$eval(".modal .mwia-guide-status", (n) => n.textContent).catch(() => "");
    // With a count in the box: the materials and teas for it, as many as the job needs.
    const recipe = topTailoring.action.inputItems.map((i) => i.itemHrid);
    check("action window lists the materials for the count", new RegExp(`Materials and teas for ${Number(filled.value).toLocaleString("en-US")}`).test(guide?.text || "") && names(recipe).every((n) => guide.lines.some((l) => l.includes(n))), JSON.stringify(guide?.text));
    const fullRecipe = (hrid) => topTailoring.action.inputItems.find((i) => i.itemHrid === hrid).count * Number(filled.value);
    const held = (hrid) => character.characterItems.filter((i) => i.itemHrid === hrid && !i.enhancementLevel && i.itemLocationHrid === "/item_locations/inventory").reduce((s, i) => s + i.count, 0);
    check("action window puts the teas and materials in the cart", adviceTeas.length > 0 && adviceTeas.every((hrid) => guideCart.some((c) => c.itemHrid === hrid && c.quantity > 0))
        && recipe.every((hrid) => { const c = guideCart.find((x) => x.itemHrid === hrid); const want = fullRecipe(hrid) - held(hrid); return want <= 0 ? !c : c && c.quantity <= want && c.quantity > 0; })
        && /^Cart: added /.test(guideStatus), JSON.stringify(guideCart) + " " + guideStatus);
    await page.screenshot({ path: path.join(shotDir, "skilling-6-opened.png") });
    await page.evaluate(() => document.querySelector(".modal")?.remove());
    await new Promise((r) => setTimeout(r, 600));
    check("the tea box goes with the window", !(await page.$(".mwia-guide-box")));

    // Combat: the zone's window shows the last Upgrades analysis's drinks and food.
    await page.evaluate(() => {
        localStorage.setItem("mwia-combat-setups", JSON.stringify({ "/actions/combat/fly": { drinks: ["/items/attack_coffee", null], food: ["/items/donut"], perHour: { "/items/attack_coffee": 12, "/items/donut": 5 }, encountersPerHour: 300, tier: 0, at: Date.now() - 3 * 3600000 } }));
        openPanel(data.actionDetailMap["/actions/combat/fly"]);
    });
    await page.waitForSelector(".modal .mwia-guide-box", { timeout: 4000 }).catch(() => null);
    const combatGuide = await page.$eval(".modal .mwia-guide-box", (n) => n.textContent.replace(/\s+/g, " ") + " | " + n.querySelector(".mwia-guide-head").title).catch(() => "");
    check("combat window: one head line, only the change listed, the rest in its title", /^☕ Change your slots 1 under a day ?➕ Put in Attack Coffee have 0(?!\d)/.test(combatGuide) && !/Donut 300/.test(combatGuide.split(" | ")[0]) && /analysed 3 h ago/.test(combatGuide) && /➕ Attack Coffee: 0 in inventory, 288 a day/.test(combatGuide) && /✓ Donut: 300 in inventory, 120 a day/.test(combatGuide), combatGuide);
    await page.evaluate(() => (window.cart = []));
    await click(page, ".modal [data-guide-cart]");
    await new Promise((r) => setTimeout(r, 400));
    const combatCart = await page.evaluate(() => window.cart);
    check("combat window buys only what is missing", combatCart.length === 1 && combatCart[0].itemHrid === "/items/attack_coffee" && combatCart[0].quantity === 288, JSON.stringify(combatCart));
    // The hour picker fills in the fights at the analysis's pace, and the cart follows.
    await page.select(".modal select[data-guide-hours]", "8");
    await page.waitForFunction(() => /🛒 8 h/.test(document.querySelector(".modal .mwia-guide-box")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    const fights = await page.evaluate(() => { const select = document.querySelector(".modal select[data-guide-hours]"); return { value: document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input").value, options: select.options.length - 1, picked: select.selectedOptions[0]?.textContent, status: document.querySelector(".modal .mwia-guide-status")?.textContent || "" }; });
    check("the hour picker fills in the fights", fights.value === "2400" && fights.options === 13 && fights.picked === "8 h · 2,400" && fights.status === "", JSON.stringify(fights));
    await page.evaluate(() => (window.cart = []));
    await click(page, ".modal [data-guide-cart]");
    await new Promise((r) => setTimeout(r, 400));
    const hoursCart = await page.evaluate(() => window.cart);
    check("the cart follows the hours picked", hoursCart.length === 1 && hoursCart[0].itemHrid === "/items/attack_coffee" && hoursCart[0].quantity === 96, JSON.stringify(hoursCart));
    await page.screenshot({ path: path.join(shotDir, "skilling-6b-combat.png") });
    // Another tier than the one analysed: no fight counts.
    await page.evaluate(() => document.querySelector(".modal .SkillActionDetail_name__y").insertAdjacentHTML("afterend", '<div class="difficulty"><div role="button">T2</div></div>'));
    await page.waitForFunction(() => !document.querySelector(".modal [data-guide-hours]"), { timeout: 3000 }).catch(() => null);
    const otherTier = await page.$eval(".modal .mwia-guide-box", (n) => n.textContent.replace(/\s+/g, " "));
    check("another tier hides the hour picker", /The advice is for T0/.test(otherTier) && /🛒 1 day/.test(otherTier) && !(await page.$(".modal [data-guide-hours]")), otherTier);
    // A combat loadout picked in the window: compared with its drinks and food (the fight puts it on), not the slots now.
    for (const socket of sockets) socket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { 9: { name: "Fly kit", actionTypeHrid: "/action_types/combat", wearableMap: {}, drinkItemHrids: ["/items/attack_coffee"], foodItemHrids: ["/items/donut"] } } }));
    await new Promise((r) => setTimeout(r, 300));
    await page.evaluate(() => document.querySelector(".modal .SkillActionDetail_name__y").insertAdjacentHTML("afterend", '<select class="loadout"><option>All Skills</option><option selected>Fly kit</option></select>'));
    await page.waitForFunction(() => /vs the Fly kit loadout/.test(document.querySelector(".modal .mwia-guide-box .mwia-guide-head")?.title || ""), { timeout: 4000 }).catch(() => null);
    const withLoadout = await page.$eval(".modal .mwia-guide-box", (n) => n.textContent.replace(/\s+/g, " ") + " | " + n.querySelector(".mwia-guide-head").title).catch(() => "");
    check("a picked loadout: compared with its drinks and food, the source named", /^☕ ✓ Drinks and food/.test(withLoadout) && /MWI Advisor · Fly, analysed 3 h ago · vs the Fly kit loadout/.test(withLoadout) && /✓ Attack Coffee/.test(withLoadout) && /The Fly kit loadout matches the advice/.test(withLoadout), withLoadout);
    await page.evaluate(() => {
        document.querySelector(".modal")?.remove();
        openPanel(data.actionDetailMap["/actions/combat/aqua_planet"]);
    });
    await page.waitForSelector(".modal .mwia-guide-box", { timeout: 4000 }).catch(() => null);
    check("a zone without analysis says how to get advice", /No advice for Aqua Planet yet/.test(await page.$eval(".modal .mwia-guide-box", (n) => n.textContent).catch(() => "")));
    await page.evaluate(() => document.querySelector(".modal")?.remove());
    await click(page, ".mwia-launcher");

    // Making the materials yourself: Linen Fabric from Flax you gather (Foraging 28).
    const linenFabric = expectRank(character, { skill: "tailoring" }).available.find((e) => e.hrid === "/actions/tailoring/linen_fabric");
    const flax = expectRank(character, { skill: "foraging" }).available.find((e) => e.hrid === "/actions/foraging/flax");
    const flaxOut = flax.outputs.find((o) => o.itemHrid === "/items/flax");
    const flaxHours = 1 / (flax.actionsPerHour * flaxOut.count);
    const flaxCost = (flax.teaPerHour / flax.actionsPerHour - (flax.revenuePerAction - flaxOut.value)) / flaxOut.count;
    const linenInput = linenFabric.inputs[0].count;
    const handHours = 1 / linenFabric.actionsPerHour + linenInput * flaxHours;
    const handGold = (linenFabric.revenuePerAction - linenInput * flaxCost - linenFabric.teaPerHour / linenFabric.actionsPerHour) / handHours;
    check("chain gold per hour matches a hand count", linenFabric.chain && Math.abs(linenFabric.chain.profitPerHour - handGold) < 1e-6 * Math.abs(handGold) && Math.abs(linenFabric.chain.craftShare + linenFabric.chain.shares.reduce((sum, sh) => sum + sh.share, 0) - 1) < 1e-9,
        `${linenFabric.chain?.profitPerHour} vs ${handGold}`);
    await page.$eval('.mwia-skill-row[data-hrid="/actions/tailoring/linen_fabric"]', (row) => { row.open = true; });
    const chainText = await page.$eval('.mwia-skill-row[data-hrid="/actions/tailoring/linen_fabric"] .mwia-skill-detail', (n) => [...n.querySelectorAll(".mwia-skill-sec")].find((d) => /Yourself/.test(d.textContent))?.textContent || "");
    // A craft whose items are worth more decomposed (Alchemy) than sold says so, with its own section.
    const recycledRow = expectRank(character, { skill: "tailoring" }).available.find((e) => e.decomposeCraft);
    const recycledHtml = recycledRow && (await page.$eval(`.mwia-skill-row[data-hrid="${recycledRow.hrid}"]`, (row) => { row.open = true; return { hint: [...row.querySelectorAll(".mwia-skill-hint")].map((n) => n.textContent).join(" | "), detail: row.querySelector(".mwia-skill-detail").textContent }; }).catch(() => null));
    if (recycledHtml) {
        check("a craft decomposed instead of sold says 🧪 and what comes back", recycledHtml.hint.includes("🧪 decompose them:") && recycledHtml.detail.includes("🧪 Decompose") && recycledHtml.detail.includes("decomposed, not sold") && recycledHtml.detail.includes(`against ${coinText(recycledRow.decomposeCraft.singleGoldPerDay)}/day selling them`), recycledHtml.hint + " " + recycledHtml.detail.slice(recycledHtml.detail.indexOf("🧪 Decompose"), recycledHtml.detail.indexOf("🧪 Decompose") + 300));
        // With some of the item in the inventory: 🧪 Decompose N opens the Decompose tab with them.
        const product = recycledRow.action.outputItems[0].itemHrid;
        const productItem = (count) => JSON.stringify({ type: "items_updated", endCharacterItems: [{ itemHrid: product, itemLocationHrid: "/item_locations/inventory", count, enhancementLevel: 0, hash: `1::/item_locations/inventory::${product}::0` }] });
        const skillNow = await page.$eval('[data-setting="skillingSkill"]', (n) => n.value);
        for (const socket of sockets) socket.send(productItem(4));
        await new Promise((r) => setTimeout(r, 300));
        await select(page, "skillingSkill", "alchemy");
        await select(page, "skillingSkill", skillNow);
        const craftDec = await page.$eval(`.mwia-skill-row[data-hrid="${recycledRow.hrid}"]`, (row) => { row.open = true; return { button: [...row.querySelectorAll('[data-action="skilling-level"]')].find((b) => b.textContent.startsWith("🧪"))?.textContent || "", hints: [...row.querySelectorAll(".mwia-skill-hint")].map((n) => n.textContent) }; }).catch(() => null);
        check("a craft that decomposes its items: 🧪 Decompose with the ones you have", craftDec?.button === "🧪 Decompose 4" && craftDec.hints.includes("🧪 4 in your inventory to decompose"), JSON.stringify(craftDec));
        for (const socket of sockets) socket.send(productItem(0));
        await new Promise((r) => setTimeout(r, 300));
        await select(page, "skillingSkill", "alchemy");
        await select(page, "skillingSkill", skillNow);
        await page.$eval(`.mwia-skill-row[data-hrid="${recycledRow.hrid}"]`, (row) => { row.open = false; });
    } else console.log(`NOTE no decomposed craft shown${recycledRow ? ` (${recycledRow.hrid} not in view)` : ""}`);
    check("chain shown in the row", chainText.includes(`${coinText(linenFabric.chain.goldPerDay)}/day`) && /Of each hour: \d+% Linen Fabric · \d+% Flax/.test(chainText), chainText.slice(0, 160));

    // 🚂 Train: the chain pays more here, so a train makes Linen Fabric from Flax you gather.
    const trainPlan = linenFabric.chainSuggestion;
    check("chain train planned for the hours", linenFabric.chain.profitPerHour >= linenFabric.profitPerHour && trainPlan?.count > 0 && trainPlan.hours <= 8 + 1e-9 && chainText.includes(`Train ${trainPlan.count.toLocaleString("en-US")}`), JSON.stringify(trainPlan) + " " + chainText.slice(-300));
    await click(page, '.mwia-skill-row[data-hrid="/actions/tailoring/linen_fabric"] [data-action="skilling-train"]');
    await page.waitForSelector(".mwia-train:not(.mwia-hidden) .mwia-train-now", { timeout: 5000 }).catch(() => null);
    const trainText = await page.$eval(".mwia-train", (n) => n.textContent.replace(/\s+/g, " ")).catch(() => "");
    check("train button starts a train that gathers Flax, then makes Linen Fabric", /Linen Fabric ×/.test(trainText) && /Flax/.test(trainText) && trainText.indexOf("Flax") < trainText.lastIndexOf("Linen Fabric"), trainText.slice(0, 400));
    await page.screenshot({ path: path.join(shotDir, "skilling-7-train.png") });
    await page.evaluate(() => { document.querySelector(".modal")?.remove(); document.querySelector(".mwia-train").style.display = "none"; }); // not its class: a turn of the screen draws the panel again
    if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await click(page, ".mwia-launcher");

    // XP focus: the list ranks by XP, and the best teas follow.
    await page.$eval('[data-setting="skillingGold"]', (input) => { input.value = "0"; input.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 100));
    const xpRows = await rows(page);
    const expXp = expectRank(character, { skill: "tailoring", goldWeight: 0 }).available;
    // XP within the coins: a job they keep short counts for its share of the hours.
    const byXp = [...expXp].filter((e) => e.valid).sort((a, b) => b.xpPerDay * (b.suggestion?.fill ?? 1) - a.xpPerDay * (a.suggestion?.fill ?? 1))[0];
    check("XP focus ranks by XP", xpRows[0]?.name === expXp[0].action.name && expXp[0].hrid === byXp.hrid && /XP only/.test(await page.$eval(".mwia-focus-text", (n) => n.textContent)), `${xpRows[0]?.name} vs ${byXp.action.name}`);
    // Count levels: the same XP is worth more levels in a low skill; rows show levels a day.
    await page.$eval('[data-setting="countLevels"]', (n) => { n.checked = true; n.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 100));
    const levelRows = await rows(page);
    const expLevels = expectRank(character, { skill: "tailoring", goldWeight: 0, countLevels: true }).available;
    const levelNums = await page.$$eval(".mwia-skill-nums", (n) => n.map((x) => x.textContent));
    check("count levels: rows rank by levels and show lvl/day", levelRows[0]?.name === expLevels[0].action.name && levelNums.some((t) => /\d\.\d\d lvl\/day/.test(t)) && expLevels[0].levelsPerDay > 0,
        `${levelRows[0]?.name} vs ${expLevels[0].action.name}; ${levelNums[0]}`);
    const allSkills = expectRank(character, { skill: "all", goldWeight: 0, countLevels: true }).available.filter((e) => e.valid);
    // Ranked by the levels the planned job gives: a job your coins keep short counts for its share.
    const toLevels = levelProgress(skillingCharacter(character, items(character), clientData), clientData, true);
    const levelsOf = (e) => toLevels({ skill: e.skill, xpPerDay: e.xpPerDay * (e.suggestion?.fill ?? 1) });
    const most = [...allSkills].sort((a, b) => levelsOf(b) - levelsOf(a))[0];
    check("count levels: the top action gives the most levels, not the most XP", allSkills[0].hrid === most.hrid && allSkills.some((e) => e.xpPerDay > allSkills[0].xpPerDay),
        `${allSkills[0].action.name} ${levelsOf(allSkills[0]).toFixed(2)} lvl/day, ${Math.round(allSkills[0].xpPerDay)} XP/day; most ${most.action.name}`);
    await page.$eval('[data-setting="countLevels"]', (n) => { n.checked = false; n.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 100));
    const foragingXp = expectRank(character, { skill: "foraging", goldWeight: 0 }).available[0];
    check("XP focus picks XP teas", foragingXp.best.result.teas.includes("/items/wisdom_tea"), foragingXp.best.result.teas.join(","));
    await page.$eval('[data-setting="skillingGold"]', (input) => { input.value = "100"; input.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 100));

    // Buy the best teas for the job: a gathering job runs for the hours planned (8 h away).
    await select(page, "skillingSkill", "foraging");
    const forTeas = expectRank(character, { skill: "foraging" }).available[0];
    await page.$eval(`.mwia-skill-row[data-hrid="${forTeas.hrid}"]`, (row) => { row.open = true; });
    await click(page, `.mwia-skill-row[data-hrid="${forTeas.hrid}"] [data-action="skilling-cart"]`);
    await new Promise((r) => setTimeout(r, 300));
    const cart = await page.evaluate(() => window.cart || []);
    const perTea = Math.ceil(PLAN_MODES.away.hours * forTeas.best.result.drinksPerHour);
    check("buy teas puts a day of the best teas in the cart", forTeas.best.result.teas.length > 0 && forTeas.best.result.teas.every((hrid) => cart.some((c) => c.itemHrid === hrid && c.quantity === perTea)),
        `${JSON.stringify(cart)} vs ${forTeas.best.result.teas.join(",")} × ${perTea}`);
    check("cart result is shown", /Shopping cart: added/.test(await page.$eval(".mwia-body", (n) => n.textContent)));

    // ⚡ Quick wins, over every skill: worked out in the background, once.
    await select(page, "skillingSkill", "all");
    const quick = await page.waitForSelector(".mwia-quick", { timeout: 60000 }).catch(() => null);
    check("⚡ quick wins on top of All skills", !!quick && /^⚡ \d+ quick wins? · the first/.test(await quick.evaluate((n) => n.querySelector("summary").textContent)), quick ? await quick.evaluate((n) => n.textContent.slice(0, 200)) : "none");
    if (quick) {
        // The settings changed above, and prices may still come in: worked out again (⏳), then left alone –
        // no ⏳ for 1.5 s on end, within half a minute.
        const settled = await page.waitForFunction(() => {
            const busy = document.querySelector(".mwia-quick summary")?.textContent.includes("⏳") ?? true;
            if (busy || !window.quietSince) window.quietSince = busy ? 0 : Date.now();
            return !busy && Date.now() - window.quietSince > 1500;
        }, { timeout: 30000, polling: 50 }).then(() => true, () => false);
        await page.$eval(".mwia-quick", (n) => { n.open = true; });
        await new Promise((r) => setTimeout(r, 300));
        const wins = await page.$$eval(".mwia-quick .mwia-quick-win", (list) => list.map((n) => n.textContent.replace(/\s+/g, " ").trim()));
        check("⚡ …open, with their payback and what they are worth, and not worked out over and over", wins.length > 0 && wins.every((t) => /worth \+/.test(t)) && settled && (await page.$eval(".mwia-quick", (n) => n.open)), JSON.stringify(wins.slice(0, 5)));
        check("⚡ …within the panel's width", await page.$eval(".mwia-quick", (n) => n.scrollWidth <= n.clientWidth + 1));
        await page.$eval(".mwia-quick", (n) => n.scrollIntoView());
        await page.screenshot({ path: path.join(shotDir, "skilling-6b-quick-wins.png") });
        // …and on an iPhone.
        const size = page.viewport();
        await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
        await new Promise((r) => setTimeout(r, 300));
        await page.$eval(".mwia-quick", (n) => n.scrollIntoView());
        const over = await page.$$eval(".mwia-quick .mwia-row", (rows) => rows.filter((n) => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > innerWidth).length);
        check("⚡ …and on an iPhone's", over === 0, `${over} rows too wide`);
        await page.screenshot({ path: path.join(shotDir, "skilling-6c-quick-wins-iphone.png") });
        await page.setViewport(size);
        await page.$eval(".mwia-quick", (n) => { n.open = false; });
    }

    // Upgrades that pay back, for one skill.
    await select(page, "skillingSkill", "tailoring");
    const equippedNow = {};
    for (const i of character.characterItems) if (i.itemLocationHrid !== "/item_locations/inventory") equippedNow[i.itemLocationHrid] = { itemHrid: i.itemHrid, enhancementLevel: i.enhancementLevel || 0 };
    const ownedNow = {};
    for (const i of character.characterItems) if (i.itemLocationHrid === "/item_locations/inventory") (ownedNow[i.itemHrid] ||= []).push(i.enhancementLevel || 0);
    // Measured on the top of the Skilling list: what you'd make.
    const topOf = (skill, c = character) => expectRank(c, { skill }).available.find((e) => e.valid && e.goldPerDay > 0)?.hrid || null;
    const listingsOf = (hrid) => Object.entries(marketData[hrid] || {}).filter(([, e]) => e.a > 0).map(([level, e]) => ({ enhancementLevel: Number(level), price: e.a, bid: e.b > 0 ? e.b : null })).sort((a, b) => a.price - b.price);
    const bidsOf = (hrid) => Object.entries(marketData[hrid] || {}).filter(([, e]) => e.b > 0).map(([level, e]) => ({ enhancementLevel: Number(level), bid: e.b }));
    const expUpgrades = rankUpgrades(skillingCharacter(character, items(character), clientData), clientData, market("ask"), "tailoring", {
        equipped: equippedNow, owned: ownedNow, houseLevels: {}, gameEquipmentBuffs: character.equipmentActionTypeBuffsMap, listings: listingsOf, bids: bidsOf, actionHrid: topOf("tailoring"),
    });
    const upgradeIntro = await page.$eval(".mwia-upgrade-list", (n) => n.closest("section")?.querySelector("p")?.textContent || "").catch(() => "");
    check("upgrades measured on the top of the list", expUpgrades.base.action.hrid === topOf("tailoring") && upgradeIntro.includes(`the top of the list above (now ${expUpgrades.base.action.name}`), upgradeIntro);
    const sold = expUpgrades.upgrades.find((u) => u.kind === "item" && !u.owned && u.resale > 0);
    check("payback counts selling it again at the bid", sold && Math.abs(sold.paybackDays - (sold.price - sold.resale) / sold.gainPerDay) < 1e-9 && sold.cost < sold.price, JSON.stringify(sold && { p: sold.price, r: sold.resale, d: sold.paybackDays }));
    const upgradeRows = await page.$$eval(".mwia-upgrade", (list) => list.map((n) => n.textContent.replace(/\s+/g, " ").trim()));
    const firstUpgrade = expUpgrades.upgrades[0];
    check("upgrades listed by payback", upgradeRows.length > 0 && upgradeRows[0].startsWith(clientData.itemDetailMap[firstUpgrade.itemHrid]?.name || firstUpgrade.name) && upgradeRows[0].includes(`+${coinText(firstUpgrade.gainPerDay)}/day`),
        `${upgradeRows[0]} vs ${firstUpgrade.itemHrid || firstUpgrade.name} +${coinText(firstUpgrade.gainPerDay)}`);
    check("house room among the upgrades", expUpgrades.upgrades.some((u) => u.kind === "house" && u.name === "Sewing Parlor") && upgradeRows.some((t) => /Sewing Parlor → level 1/.test(t)));
    // Tea slots come from the pouch; a bigger one is an upgrade when the extra tea pays.
    const whoNow = skillingCharacter(character, items(character), clientData);
    check("tea slots follow the pouch", whoNow.slots[FORAGING] === 2 && whoNow.slots["/action_types/tailoring"] === 2, JSON.stringify(whoNow.slots));
    const tailoringUpgrades = rankUpgrades(whoNow, clientData, market("ask"), "tailoring", {
        equipped: equippedNow, owned: ownedNow, houseLevels: {}, listings: listingsOf, bids: bidsOf, actionHrid: topOf("tailoring"),
    });
    const giant = tailoringUpgrades.upgrades.find((u) => u.itemHrid === "/items/giant_pouch");
    const tailoringRows = await page.$$eval(".mwia-upgrade", (list) => list.map((n) => n.textContent.replace(/\s+/g, " ").trim()));
    check("a pouch with another tea slot is an upgrade", giant && giant.extraSlots === 1 && giant.teas.length === 3 && tailoringRows.some((t) => t.startsWith("Giant Pouch") && /\+1 tea slot \(with /.test(t)), JSON.stringify(giant && { gain: giant.gainPerDay, teas: giant.teas }) + " " + tailoringRows.find((t) => /Pouch/.test(t)));
    await click(page, ".mwia-upgrade [data-action=\"skilling-cart\"]");
    await new Promise((r) => setTimeout(r, 300));
    check("upgrade goes to the cart", (await page.evaluate(() => window.cart || [])).some((c) => c.itemHrid === firstUpgrade.itemHrid && c.quantity === 1));
    await select(page, "skillingSkill", "foraging");
    check("gear speed mismatch with the game is pointed out", /action speed here is \+15\.0% by the game but \+0\.0%/.test(await page.$eval(".mwia-body", (n) => n.textContent)));
    await page.screenshot({ path: path.join(shotDir, "skilling-7-upgrades.png") });

    // A buff update from the game shows on the next render.
    await select(page, "skillingSkill", "foraging");
    const faster = { ...character, equipmentActionTypeBuffsMap: { [FORAGING]: [{ typeHrid: "/buff_types/action_speed", flatBoost: 0.5, ratioBoost: 0 }] } };
    for (const socket of sockets) socket.send(JSON.stringify({ type: "equipment_buffs_updated", equipmentActionTypeBuffsMap: faster.equipmentActionTypeBuffsMap }));
    await page.waitForFunction(() => window.lastType === "equipment_buffs_updated");
    await select(page, "skillingSkill", "all");
    await select(page, "skillingSkill", "foraging");
    const updated = await rows(page);
    const expUpdated = expectRank(faster, { skill: "foraging", teaMode: "current" }).available[0];
    check("buff update from the game is used", updated[0].gold === `${coinText(expUpdated.goldPerDay)}/day` && updated[0].gold !== foraging[0].gold, `${updated[0].gold} vs ${coinText(expUpdated.goldPerDay)}`);

    const fit = await page.evaluate(() => ({ scroll: document.querySelector(".mwia-body").scrollWidth, client: document.querySelector(".mwia-body").clientWidth }));
    check("list fits the width", fit.scroll <= fit.client + 1, JSON.stringify(fit));
    await page.screenshot({ path: path.join(shotDir, "skilling-3-updated.png") });
    // The game's Equipment page: a notice under the slots for tools a skill level now allows.
    await page.evaluate(() => {
        document.querySelector(".mwia-panel").classList.add("mwia-hidden");
        const icons = Array.from({ length: 12 }, (_, i) => '<div class="slot"><svg><use href="/sprites/items.svg#x' + i + '"></use></svg></div>').join("");
        document.body.insertAdjacentHTML("beforeend", '<div id="equipment" style="display:grid;grid-template-columns:repeat(5,60px)"><div class="head"><button>View Stats</button></div>' + icons + '</div>');
    });
    await page.waitForSelector("#equipment + .mwia-tool-box", { timeout: 6000 }).catch(() => null);
    const equippedTools = {};
    const ownedTools = {};
    for (const i of character.characterItems) {
        if (i.itemLocationHrid === "/item_locations/inventory") (ownedTools[i.itemHrid] ||= []).push(i.enhancementLevel || 0);
        else equippedTools[i.itemLocationHrid] = { itemHrid: i.itemHrid, enhancementLevel: i.enhancementLevel || 0 };
    }
    const allTools = toolTiers(skillingCharacter(character, items(character), clientData), clientData, market("ask"), { equipped: equippedTools, owned: ownedTools, actionFor: (skill) => topOf(skill) });
    // Only those worth a line: owned and not worn, or more gold or XP a day.
    const expTools = allTools.filter((n) => n.owned || n.gainPerDay > 1 || (!(n.gainPerDay > 0) && n.xpPerDay > 1));
    const toolBox = await page.evaluate(() => { const b = document.querySelector(".mwia-tool-box"); return b && { after: b.previousElementSibling?.id, inside: !!b.closest("#equipment"), open: b.open, summary: b.querySelector("summary")?.textContent.replace(/\s+/g, " ").trim() }; });
    check("the tool notice: after the equipment grid, not in it, one line until opened", toolBox?.after === "equipment" && !toolBox.inside && toolBox.open === false && new RegExp(`^⬆ ${expTools.length} better tools?`).test(toolBox.summary), JSON.stringify(toolBox));
    const toolRows = await page.$$eval(".mwia-tool-box .mwia-tool-list li", (list) => list.map((li) => li.textContent.replace(/\s+/g, " ").trim()));
    const needle = expTools.find((n) => n.itemHrid === "/items/azure_needle");
    check("equipment page lists tools a level now allows", toolRows.length === expTools.length && toolRows.some((r) => r.startsWith("Tailoring lvl 20: Cheese Needle → Azure Needle (lvl 20) · " + coinText(needle.price)))
        && toolRows.some((r) => /^Foraging lvl 28: Azure Shears \(lvl 20\) · in your inventory – equip it/.test(r)) && !expTools.some((n) => n.type === "/equipment_types/tailoring_tool" && n.itemHrid !== "/items/azure_needle") && !toolRows.some((r) => /not better than/.test(r)),
        toolRows.join(" | "));
    check("a tool's gain is worked out on the skill", needle.gainPerDay > 0 && toolRows.some((r) => r.includes(`+${coinText(needle.gainPerDay)}/day, pays back in`)), String(needle.gainPerDay));
    await page.evaluate(() => (window.cart = []));
    await page.evaluate(() => [...document.querySelectorAll(".mwia-tool-box .mwia-tool-list li")].find((li) => /Azure Needle/.test(li.textContent)).querySelector("button").click());
    await page.waitForFunction(() => /Cart: added Azure Needle/.test(document.querySelector(".mwia-tool-box")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    check("a tool goes to the cart", JSON.stringify(await page.evaluate(() => window.cart)) === JSON.stringify([{ itemHrid: "/items/azure_needle", enhancementLevel: 0, quantity: 1 }]));
    await page.evaluate(() => { document.querySelector(".mwia-tool-box").open = true; });
    await page.$eval("#equipment", (n) => n.scrollIntoView()).catch(() => null);
    await page.screenshot({ path: path.join(shotDir, "skilling-9-tools.png") });
    // ✕ hides it until another tool turns up.
    await page.evaluate(() => document.querySelector(".mwia-tool-box .mwia-tool-hide").click());
    await new Promise((r) => setTimeout(r, 900));
    check("✕ hides the tool notice", !(await page.$(".mwia-tool-box")) && !!(await page.evaluate(() => localStorage.getItem("mwia-tool-hidden"))));
    await page.evaluate(() => localStorage.removeItem("mwia-tool-hidden"));
    await page.evaluate(() => document.getElementById("equipment").remove());
    await new Promise((r) => setTimeout(r, 600));
    check("the tool notice goes with the page", !(await page.$(".mwia-tool-box")));
    // Listing windows: price buttons from the order book (no price history in the test browser).
    const fabricBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: "/items/cotton_fabric", orderBooks: [{
        asks: [{ price: 1096, quantity: 9552 }, { price: 1100, quantity: 6082 }, { price: 1120, quantity: 22886 }, { price: 1140, quantity: 90000 }, { price: 1300, quantity: 25 }],
        bids: [{ price: 1040, quantity: 500 }, { price: 1000, quantity: 10000 }, { price: 800, quantity: 10000 }],
    }] } };
    for (const socket of sockets) socket.send(JSON.stringify(fabricBook));
    await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
    // opts: level (the Enhancement Level box), min/max (the price buttons' ends), rangeText (shown in the window or not).
    const openListing = (side, best, price, opts = {}) => page.evaluate((side, best, price, { level = 0, min: low = 984, max: high = 1205, rangeText = true, item = "cotton_fabric" }) => {
        document.querySelector(".listing-modal")?.remove();
        // The game's −/+ move between valid prices: steps of 4 here.
        // Like the game's: a modal container with a close icon first, an Enhancement Level box, coin icons.
        document.body.insertAdjacentHTML("beforeend", `<div class="listing-modal Modal_modalContainer__3B80m"><div class="Modal_modal__x"><div class="MarketplacePanel_header__yahJo">${side} Listing</div>
            <button class="close"><svg><use href="/sprites/misc.svg#close_menu"></use></svg></button>
            <div class="icon"><svg><use href="/sprites/items.svg#${item}"></use></svg><span>1</span></div>
            <div>Enhancement Level</div><div><input class="enh" type="text" value="${level}"></div>${rangeText ? "<div>Tradable range: 984 – 1 205</div>" : ""}<div>Price (Best ${side} Offer: <span class="MarketplacePanel_bestPrice__x">${best} <svg><use href="/sprites/items.svg#coin"></use></svg></span>)</div>
            <div class="MarketplacePanel_inputContainer__x"><div class="MarketplacePanel_priceInputs__x"><button>Min</button><button>-</button><div class="field">${price}</div><button>+</button><button>Max</button></div></div>
            <button>Post ${side} Listing</button></div></div>`);
        const box = document.querySelector(".listing-modal");
        // As in the game, the price is text that only the buttons change.
        const input = box.querySelector(".MarketplacePanel_priceInputs__x .field");
        const [min, minus, plus, max] = box.querySelectorAll(".MarketplacePanel_priceInputs__x button");
        const value = () => Number(input.firstChild.nodeValue.replace(/\s/g, ""));
        const set = (v) => { input.firstChild.nodeValue = String(Math.min(high, Math.max(low, v))).replace(/\B(?=(\d{3})+(?!\d))/g, " "); };
        minus.onclick = () => set(Math.ceil(value() / 4) * 4 - 4);
        plus.onclick = () => set(Math.floor(value() / 4) * 4 + 4);
        min.onclick = () => set(low);
        max.onclick = () => set(high);
    }, side, best, price, opts);
    // The price buttons only: 🧭 Profit (a buy of a material some job in the Skilling list uses) sits apart, above them,
    // and shows or not by whether the Skilling tab has been worked out with such a job yet – checked on its own further down.
    const listingBox = () => page.evaluate(() => ({ buttons: [...document.querySelectorAll(".listing-modal .mwia-listprice-buttons button")].map((b) => `${b.querySelector("b").textContent} ${b.querySelector("small").textContent}`), info: document.querySelector(".listing-modal .mwia-listprice-info")?.textContent || "", price: document.querySelector(".listing-modal .MarketplacePanel_priceInputs__x .field").textContent.replace(/\s/g, "") }));
    await openListing("Sell", "1 096", "1 092");
    await page.waitForSelector(".listing-modal .mwia-listprice button", { timeout: 4000 }).catch(() => null);
    const sellBox = await listingBox();
    check("sell listing shows match and wall; no hours for the horizons", JSON.stringify(sellBox.buttons) === JSON.stringify(["Match 1,096", "Wall < 1,140", "<1h —", "<8h —", "<24h —"]) && /^0 listed cheaper · usual price after 12 h/.test(sellBox.info), JSON.stringify(sellBox));
    await click(page, '.listing-modal [data-listprice="1"]');
    await page.waitForFunction(() => /^38,520 listed cheaper/.test(document.querySelector(".listing-modal .mwia-listprice-info")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    const walled = await listingBox();
    check("wall: one step under the wall", walled.price === "1136" && /^38,520 listed cheaper/.test(walled.info), JSON.stringify(walled));
    await page.screenshot({ path: path.join(shotDir, "skilling-10-listing.png") });
    await click(page, '.listing-modal [data-listprice="0"]');
    await page.waitForFunction(() => /^0 listed cheaper, 9,552 at 1,096/.test(document.querySelector(".listing-modal .mwia-listprice-info")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const matched = await listingBox();
    check("match: steps down to the best offer", matched.price === "1096" && /^0 listed cheaper, 9,552 at 1,096/.test(matched.info), JSON.stringify(matched));
    // A +level: last seen before the books were kept per level, so it asks for the market.
    await page.evaluate(() => { const enh = document.querySelector(".listing-modal input.enh"); enh.value = "3"; enh.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForFunction(() => /open Cotton Fabric \+3 on the market/.test(document.querySelector(".listing-modal .mwia-listprice")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    check("a +level without its order book asks for the market", /open Cotton Fabric \+3 on the market/.test(await page.$eval(".listing-modal .mwia-listprice", (n) => n.textContent)));
    // The game's book per +level, with each level's tradable range (here not shown in the window).
    const levelBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: "/items/cotton_fabric", orderBooks: [
        fabricBook.marketItemOrderBooks.orderBooks[0], { asks: [], bids: [] }, { asks: [], bids: [] },
        { asks: [{ price: 5000, quantity: 1 }, { price: 5100, quantity: 1 }, { price: 5200, quantity: 10 }, { price: 9000, quantity: 50 }], bids: [{ price: 3000, quantity: 2 }] },
    ], priceBandMins: { 0: 984, 3: 4000 }, priceBandMaxs: { 0: 1205, 3: 8000 } } };
    for (const socket of sockets) socket.send(JSON.stringify(levelBook));
    await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
    await openListing("Sell", "5 000", "5 000", { level: 3, min: 4000, max: 8000, rangeText: false });
    await page.waitForFunction(() => document.querySelectorAll(".listing-modal .mwia-listprice-buttons button").length === 5, { timeout: 4000 }).catch(() => null);
    const plusBox = await listingBox();
    // 9,000 lies outside +3's range, so the wall is 5,200 (10 of the 12 in range).
    check("a +level gets its own book and the game's range", JSON.stringify(plusBox.buttons) === JSON.stringify(["Match 5,000", "Wall < 5,200", "<1h —", "<8h —", "<24h —"]) && /^0 listed cheaper, 1 at 5,000/.test(plusBox.info), JSON.stringify(plusBox));
    await click(page, '.listing-modal [data-listprice="1"]');
    await page.waitForFunction(() => document.querySelector(".listing-modal .MarketplacePanel_priceInputs__x .field").textContent.replace(/\s/g, "") === "5196", { timeout: 4000 }).catch(() => null);
    check("+level wall: one step under it", (await listingBox()).price === "5196", JSON.stringify(await listingBox()));
    // The window shows another best price than the book: say the book is old.
    await openListing("Sell", "4 800", "4 800", { level: 3, min: 4000, max: 8000, rangeText: false });
    await page.waitForFunction(() => /isn't the window's/.test(document.querySelector(".listing-modal .mwia-listprice-info")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    check("a book that doesn't match the window says so", /order book's best \(5,000\) isn't the window's/.test((await listingBox()).info), (await listingBox()).info);
    await openListing("Buy", "1 040", "1 044");
    await page.waitForFunction(() => document.querySelectorAll(".listing-modal .mwia-listprice-buttons button").length === 5, { timeout: 4000 }).catch(() => null);
    await click(page, '.listing-modal [data-listprice="1"]');
    // The info line says so before the tap too: wait for the price the tap puts in.
    await page.waitForFunction(() => /^500 bid higher/.test(document.querySelector(".listing-modal .mwia-listprice-info")?.textContent || "") && document.querySelector(".listing-modal .MarketplacePanel_priceInputs__x .field")?.textContent.replace(/\s/g, "") === "1004", { timeout: 4000 }).catch(() => null);
    const buyBox = await listingBox();
    check("buy listing: one step over the bid wall", JSON.stringify(buyBox.buttons) === JSON.stringify(["Match 1,040", "Wall > 1,000", "<1h —", "<8h —", "<24h —"]) && buyBox.price === "1004" && /^500 bid higher/.test(buyBox.info), JSON.stringify(buyBox));
    await page.evaluate(() => document.querySelector(".listing-modal").remove());
    {
        // Buying a material of a job in the Skilling list: 🧭 Profit, the most it may cost with the job's last action keeping 5%.
        await select(page, "skillingSkill", "tailoring");
        const jobs = expectRank(character, { skill: "tailoring" }).available.filter((e) => e.valid && e.suggestion?.inputs.some((i) => i.itemHrid === material));
        const input = jobs[0].suggestion.inputs.find((i) => i.itemHrid === material);
        const limit = Math.floor(input.limitPrice);
        const start = Math.round(materialAsk);
        await openListing("Buy", String(start), String(start), { item: material.split("/").pop(), min: 1, max: 1e7, rangeText: false });
        await page.waitForSelector(".listing-modal .mwia-listprice-limit", { timeout: 4000 }).catch(() => null);
        const profit = await page.$eval(".listing-modal .mwia-listprice-limit", (b) => ({ text: b.textContent, title: b.title })).catch(() => ({ text: "", title: "" }));
        const shortLimit = limit >= 1e4 ? null : limit.toLocaleString("en-US");
        check("🧭 Profit: the material's limit for the top job using it", profit.text.includes(`keeps 5% on ${jobs[0].action.name}`) && (!shortLimit || profit.text.includes(`≤ ${shortLimit}`)) && /listed at or under it now are bought at once|Nobody lists it that cheap now/.test(profit.title), `${limit} ${JSON.stringify(profit)}`);
        await click(page, ".listing-modal .mwia-listprice-limit");
        await page.waitForFunction((limit) => { const p = Number(document.querySelector(".listing-modal .MarketplacePanel_priceInputs__x .field").textContent.replace(/\s/g, "")); return p <= limit && p > limit - 4; }, { timeout: 6000 }, limit).catch(() => null);
        const set = Number((await listingBox()).price);
        check("🧭 Profit: the highest valid price at or under the limit", set <= limit && set > limit - 4, `${set} vs ${limit}`);
        await page.screenshot({ path: path.join(shotDir, "skilling-10b-profit-limit.png") });
        // A sell window has no such button.
        await openListing("Sell", String(start), String(start), { item: material.split("/").pop(), min: 1, max: 1e7, rangeText: false });
        await page.waitForSelector(".listing-modal .mwia-listprice button", { timeout: 4000 }).catch(() => null);
        check("no 🧭 Profit when selling", !(await page.$(".listing-modal .mwia-listprice-limit")));
        await page.evaluate(() => document.querySelector(".listing-modal").remove());
    }
    // A listing window laid out differently: found by its Post button, and says what it couldn't read.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<div class="odd-modal"><div>Sell Listing</div><div><input value="1 000"></div><button>Post Sell Listing</button></div>'));
    await page.waitForSelector(".odd-modal .mwia-listprice", { timeout: 4000 }).catch(() => null);
    check("an unreadable listing window says why", /can't read this window: no price box found/.test(await page.$eval(".odd-modal .mwia-listprice", (n) => n.textContent).catch(() => "")));
    await page.evaluate(() => document.querySelector(".odd-modal").remove());

    // Tea slots on a skill page: the first Tailoring job in the queue decides which teas are right.
    const TAILORING = "/action_types/tailoring";
    const teaSlotsMap = { ...character.actionTypeDrinkSlotsMap, [FORAGING]: character.actionTypeDrinkSlotsMap[FORAGING], [TAILORING]: [{ itemHrid: "/items/wisdom_tea" }, null] };
    for (const socket of sockets) socket.send(JSON.stringify({ type: "action_type_consumable_slots_updated", actionTypeDrinkSlotsMap: teaSlotsMap }));
    await page.waitForFunction(() => window.lastType === "action_type_consumable_slots_updated");
    const foragingJob = Object.values(clientData.actionDetailMap).find((a) => a.type === FORAGING).hrid;
    const queue = [{ id: 901, actionHrid: foragingJob, ordinal: 1 }, { id: 902, actionHrid: topTailoring.hrid, ordinal: 2 }];
    for (const socket of sockets) socket.send(JSON.stringify({ type: "actions_updated", endCharacterActions: queue }));
    await page.waitForFunction(() => window.lastType === "actions_updated");
    const teaEntry = expectRank({ ...character, actionTypeDrinkSlotsMap: teaSlotsMap }, { skill: "tailoring" }).available.find((e) => e.hrid === topTailoring.hrid);
    const rightTeas = teaEntry.betterTeas ? teaEntry.best.result.teas : teaEntry.current.teas;
    const icon = (hrid) => `<svg><use href="/sprites/items.svg#${hrid.split("/").pop()}"></use></svg>`;
    await page.evaluate((wisdom) => {
        document.querySelector(".mwia-panel").classList.add("mwia-hidden");
        document.body.insertAdjacentHTML("beforeend", `<div id="teapage"><div class="title"><span>Tailoring</span> <span>?</span></div><div style="height:300px"></div>
            <div class="consumables"><div class="label">Consumables</div><div class="row" style="display:flex;gap:4px">
            <div class="slot" style="width:60px;height:60px">${wisdom}<span>52</span></div><div class="slot" style="width:60px;height:60px"></div><div class="slot" style="width:60px;height:60px">Require Bigger Pouch</div></div></div></div>`);
    }, icon("/items/wisdom_tea"));
    await new Promise((r) => setTimeout(r, 800));
    const slotMarks = () => page.$$eval("#teapage .slot", (list) => list.map((n) => n.dataset.mwiaTea || ""));
    const marks = await slotMarks();
    const wisdomRight = rightTeas.includes("/items/wisdom_tea");
    const missingTeas = rightTeas.filter((hrid) => hrid !== "/items/wisdom_tea");
    check("a slot with the wrong tea glows red, an empty one when a tea is missing", marks[0] === (wisdomRight ? "" : "wrong") && marks[1] === (missingTeas.length ? "wrong" : "") && marks[2] === "",
        `${JSON.stringify(marks)} for ${rightTeas.join(",")}`);
    // The game's tea picker: the right teas glow green; ones you don't have get a cart line.
    const pickerTeas = usableTeas(clientData, TAILORING);
    await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html),
        `<div class="ItemSelector_menu__12sEM" id="picker"><div class="ItemSelector_itemList__Qa5lq"><div class="ItemSelector_itemContainer__3olqe"><div>Remove</div></div>${pickerTeas.map((hrid) => `<div class="ItemSelector_itemContainer__3olqe" data-hrid="${hrid}">${icon(hrid)}<span>9</span></div>`).join("")}</div></div>`);
    await new Promise((r) => setTimeout(r, 800));
    const green = await page.$$eval("#picker [data-mwia-tea=right]", (list) => list.map((n) => n.dataset.hrid || "remove"));
    check("the right teas glow green in the picker", JSON.stringify(green.sort()) === JSON.stringify([...missingTeas].sort()) && missingTeas.length > 0, `${green} vs ${missingTeas}`);
    const haveTea = (hrid) => heldStock(character, items(character), hrid).inventory;
    const lacking = rightTeas.filter((hrid) => haveTea(hrid) <= 0);
    const teaNote = await page.$eval("#picker .mwia-tea-note", (n) => n.textContent.replace(/\s+/g, " ")).catch(() => "");
    check("missing teas are named in the picker", lacking.length > 0 && teaNote.includes(`Missing for ${topTailoring.action.name}`) && lacking.every((hrid) => teaNote.includes(clientData.itemDetailMap[hrid].name)), teaNote);
    await page.screenshot({ path: path.join(shotDir, "skilling-11-teas.png") });
    await page.evaluate(() => (window.cart = []));
    await click(page, "#picker [data-tea-cart]");
    await page.waitForFunction(() => /Cart: added/.test(document.querySelector("#picker .mwia-tea-note")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    const perTeaDay = Math.ceil(24 * teaEntry.current.drinksPerHour);
    const teaCart = await page.evaluate(() => window.cart);
    check("a day of the right teas goes to the cart", rightTeas.every((hrid) => haveTea(hrid) >= perTeaDay || teaCart.some((c) => c.itemHrid === hrid && c.quantity === perTeaDay - haveTea(hrid))) && teaCart.length === rightTeas.filter((hrid) => haveTea(hrid) < perTeaDay).length,
        `${JSON.stringify(teaCart)} × ${perTeaDay}`);
    // 🛒 More…: the times open over the picker without making it larger; one buys only what is missing for that long.
    const pickerHeight = () => page.$eval("#picker", (n) => n.getBoundingClientRect().height);
    await page.evaluate(() => (window.cart = []));
    await click(page, "#picker [data-tea-more]");
    await page.waitForSelector("#picker .mwia-tea-more", { timeout: 3000 }).catch(() => null);
    const openHeight = await pickerHeight();
    const times = await page.$$eval("#picker .mwia-tea-more button", (list) => list.map((b) => b.textContent));
    check("🛒 More… offers 2, 3, 5 and 7 d", times.join() === "2 d,3 d,5 d,7 d", times.join());
    // As narrow as the game's picker on a phone: the line doesn't widen it, the times fit in it.
    const narrow = await page.evaluate(() => {
        const picker = document.getElementById("picker");
        picker.style.cssText = "display:inline-block;border:2px solid #446";
        picker.firstElementChild.style.width = "206px";
        const width = picker.getBoundingClientRect();
        const more = picker.querySelector(".mwia-tea-more").getBoundingClientRect();
        return { width: width.width, over: more.right - width.right };
    });
    check("the picker keeps its width on a phone and the times fit in it", narrow.width === 210 && narrow.over <= 0, JSON.stringify(narrow));
    await page.screenshot({ path: path.join(shotDir, "skilling-11b-more-teas.png") });
    await page.evaluate(() => { const picker = document.getElementById("picker"); picker.style.cssText = ""; picker.firstElementChild.style.width = ""; });
    await click(page, "#picker .mwia-tea-more button:first-child");
    await page.waitForFunction(() => /Cart: /.test(document.querySelector("#picker .mwia-tea-note")?.textContent || "") && !document.querySelector("#picker .mwia-tea-more"), { timeout: 3000 }).catch(() => null);
    const moreCart = await page.evaluate(() => window.cart);
    const perTea2d = Math.ceil(48 * teaEntry.current.drinksPerHour);
    const short2d = rightTeas.filter((hrid) => haveTea(hrid) < perTea2d);
    check("2 d puts what is missing for two days in the cart", moreCart.length === short2d.length && short2d.every((hrid) => moreCart.some((c) => c.itemHrid === hrid && c.quantity === perTea2d - haveTea(hrid))), `${JSON.stringify(moreCart)} × ${perTea2d}`);
    await click(page, "#picker [data-tea-more]");
    await page.waitForSelector("#picker .mwia-tea-more", { timeout: 3000 }).catch(() => null);
    await page.evaluate(() => document.querySelector("#teapage .title").click());
    await page.waitForFunction(() => !document.querySelector("#picker .mwia-tea-more"), { timeout: 3000 }).catch(() => null);
    check("a tap beside the times closes them, and they never made the picker taller", !(await page.$("#picker .mwia-tea-more")) && (await pickerHeight()) === openHeight, `${openHeight} vs ${await pickerHeight()}`);
    // Plenty of every right tea: nothing is missing, 🛒 More… is still there.
    const stocked = rightTeas.map((hrid, i) => ({ id: 99000 + i, characterID: character.character?.id, itemLocationHrid: "/item_locations/inventory", itemHrid: hrid, enhancementLevel: 0, count: 100000, hash: `tea-stock-${i}` }));
    const teaItems = (count) => stocked.map((item) => ({ ...item, count }));
    for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: teaItems(100000) }));
    await new Promise((r) => setTimeout(r, 800));
    const plenty = await page.$eval("#picker .mwia-tea-note", (n) => ({ text: n.textContent, more: !!n.querySelector("[data-tea-more]"), day: !!n.querySelector("[data-tea-cart]") })).catch(() => null);
    check("with over a day of every tea only 🛒 More… is left", !!plenty?.more && !plenty.day && !/Missing|Left/.test(plenty.text), JSON.stringify(plenty));
    const openTimes = async () => {
        await click(page, "#picker [data-tea-more]");
        await page.waitForSelector("#picker .mwia-tea-more", { timeout: 3000 }).catch(() => null);
        return page.$$eval("#picker .mwia-tea-more button", (list) => list.map((b) => b.textContent + (b.disabled ? " off" : "")));
    };
    const ticked = await openTimes();
    check("enough of every tea for a week: the times are ticked off", ticked.join() === "2 d ✓ off,3 d ✓ off,5 d ✓ off,7 d ✓ off", ticked.join());
    await page.evaluate(() => document.querySelector("#teapage .title").click());
    await page.waitForFunction(() => !document.querySelector("#picker .mwia-tea-more"), { timeout: 3000 }).catch(() => null);
    // Plenty of one right tea, short of the others: only the others are bought.
    for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: stocked.map((item, i) => ({ ...item, count: i ? 0 : 100000 })) }));
    await new Promise((r) => setTimeout(r, 800));
    await page.evaluate(() => (window.cart = []));
    await openTimes();
    await click(page, "#picker .mwia-tea-more button:first-child");
    await page.waitForFunction(() => window.cart.length > 0, { timeout: 3000 }).catch(() => null);
    const othersCart = await page.evaluate(() => window.cart);
    const shortOthers = rightTeas.slice(1).filter((hrid) => haveTea(hrid) < perTea2d);
    check("a tea you have plenty of is not bought with the others", shortOthers.length > 0 && othersCart.length === shortOthers.length && shortOthers.every((hrid) => othersCart.some((c) => c.itemHrid === hrid && c.quantity === perTea2d - haveTea(hrid))), `${JSON.stringify(othersCart)}, plenty of ${rightTeas[0]}`);
    for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: teaItems(0) }));
    await new Promise((r) => setTimeout(r, 800));
    await page.evaluate(() => document.getElementById("picker").remove());
    // Another layout of the picker: found by its "Remove" choice.
    await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html),
        `<div id="picker2"><div class="list"><div class="item"><div>Remove</div></div>${pickerTeas.map((hrid) => `<div class="item" data-hrid="${hrid}">${icon(hrid)}</div>`).join("")}</div></div>`);
    await new Promise((r) => setTimeout(r, 800));
    const green2 = await page.$$eval("#picker2 [data-mwia-tea=right]", (list) => list.map((n) => n.dataset.hrid || "remove"));
    check("a picker without the game's classes is found too", JSON.stringify(green2.sort()) === JSON.stringify([...missingTeas].sort()), `${green2}`);
    await page.evaluate(() => document.getElementById("picker2").remove());
    // Nothing queued for the skill: the Tailoring job last open in an action window decides.
    for (const socket of sockets) socket.send(JSON.stringify({ type: "actions_updated", endCharacterActions: [{ ...queue[1], isDone: true }] }));
    await new Promise((r) => setTimeout(r, 800));
    check("no Tailoring job in the queue: the job opened lately decides", !!(await page.$("#teapage [data-mwia-tea]")));
    // A Consumables row the script can't read says so.
    await page.evaluate(() => { document.querySelector("#teapage .row").remove(); });
    await page.waitForSelector("#teapage .mwia-tea-note", { timeout: 3000 }).catch(() => null);
    check("an unreadable tea row says why", /can't mark the teas – no tea slots/.test(await page.$eval("#teapage .mwia-tea-note", (n) => n.textContent).catch(() => "")));
    await page.evaluate(() => document.getElementById("teapage").remove());

    // Enhancing: one row per item at the target that suits the focus, worked out like the Node calculation.
    await click(page, ".mwia-launcher");
    await page.waitForSelector('[data-tab="skilling"]');
    await click(page, '[data-tab="skilling"]');
    await select(page, "skillingSkill", "enhancing");
    const settingsNow = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("[data-setting]")].map((n) => [n.dataset.setting, n.value])));
    const leveling = (skill) => expectRank(character, { skill, teaMode: settingsNow.skillingTeas, sellAt: settingsNow.skillingSellAt, mode: settingsNow.skillingMode, goldWeight: Number(settingsNow.skillingGold) / 100 });
    const enhancing = await rows(page);
    const expEnh = leveling("enhancing").available;
    check("Enhancing lists items with a target", enhancing.length > 0 && expEnh.slice(0, 3).every((e, i) => enhancing[i]?.name === e.action.name && enhancing[i].gold === `${coinText(e.goldPerDay)}/day` && enhancing[i].xp === `${coinText(e.xpPerDay)} XP/day`),
        JSON.stringify(enhancing.slice(0, 2)) + " vs " + expEnh.slice(0, 2).map((e) => `${e.action.name} +${e.target} ${coinText(e.goldPerDay)} ${coinText(e.xpPerDay)}`).join(", "));
    check("Enhancing rows show coins per XP", /item level \d+ · (protect from \+\d+ · )?[\d.,]+ coins\/XP/.test(enhancing[0]?.sub || ""), enhancing[0]?.sub);
    const guarded = expEnh.find((e) => e.protect);
    const guardedRow = guarded && enhancing.find((r) => r.name === guarded.action.name);
    check("a protected row says from which +level", !guarded || (guardedRow && guardedRow.sub.includes(`protect from +${guarded.protect.from}`)), JSON.stringify(guardedRow));
    // The first row that sells its +level (another may decompose it; then its detail compares with that floor, below).
    const sellRow = enhancing[expEnh.findIndex((e) => !e.finish)];
    if (sellRow) check("an enhanced item no one buys is valued at a lower +level's bid", /valued at the \+0 bid/.test(sellRow.warn || ""), sellRow.warn);
    // A row that decomposes its +target (worth more than the +0 bid it would sell for) says so.
    const decomposing = expEnh.findIndex((e) => e.finish);
    check("a row that decomposes its +target says 🧪 decompose", decomposing < 0 || enhancing[decomposing]?.enh === `→ +${expEnh[decomposing].target} 🧪 decompose`, JSON.stringify(enhancing[decomposing]));
    // A lone listing nobody buys from stays a cost, not a fortune.
    const loneRow = enhancing.find((r) => r.name === clientData.itemDetailMap[LONE].name);
    check("a lone +level listing without buyers isn't counted", !!loneRow && /^−/.test(loneRow.gold) && enhancing.every((r) => /^−/.test(r.gold)), JSON.stringify(loneRow));
    await click(page, ".mwia-skill-row summary");
    const enhDetail = await page.$eval(".mwia-skill-row[open] .mwia-skill-detail", (n) => n.textContent);
    if (expEnh[0].finish) {
        check("decomposing: compared with selling at the +0 bid nobody bids above", enhDetail.includes(`then decomposed instead of sold`) && enhDetail.includes(`selling it at the +0 bid (nobody bids for +${expEnh[0].target})`), enhDetail.slice(enhDetail.indexOf("Each +"), enhDetail.indexOf("Each +") + 400));
        check("decomposing: the hours split between both skills", /of each hour \d+% is enhancing and \d+% decomposing/.test(enhDetail));
    }
    if (expEnh[0].protect) check("Enhancing detail: protections per +level", enhDetail.includes(`uses up one ${clientData.itemDetailMap[expEnh[0].protect.itemHrid].name}`) && /\(protection\) @/.test(enhDetail), enhDetail.slice(0, 600));
    check("Enhancing detail: odds, attempts, every target", /attempts per \+\d+/.test(enhDetail) && /A failure (below \+\d+ )?drops the item to \+0/.test(enhDetail) && /\+1: [\d.,]+ attempts/.test(enhDetail) && /suits your Focus/.test(enhDetail), enhDetail.slice(0, 300));
    await page.screenshot({ path: path.join(shotDir, "skilling-12-enhancing.png") });
    // Upgrades that pay back: measured on the top row, its XP worth the coins per XP it costs there.
    for (const skill of ["enhancing", "alchemy"]) {
        await select(page, "skillingSkill", skill);
        const topRow = leveling(skill).available.find((e) => e.valid);
        const xpPrice = Math.max(0, topRow.coinsPerXp);
        const exp = rankUpgrades(skillingCharacter(character, items(character), clientData), clientData, market(settingsNow.skillingSellAt), skill, {
            equipped: equippedNow, owned: ownedNow, houseLevels: {}, gameEquipmentBuffs: character.equipmentActionTypeBuffsMap, listings: listingsOf, bids: bidsOf, actionHrid: topRow.hrid, leveling: { resale, owned: ownedOf(character), xpPrice },
        });
        const section = await page.$$eval("section", (list) => list.find((n) => n.querySelector("h3")?.textContent === "Upgrades that pay back")?.textContent.replace(/\s+/g, " ") || "");
        const upRows = await page.$$eval(".mwia-upgrade", (list) => list.map((n) => n.textContent.replace(/\s+/g, " ").trim()));
        const first = exp.upgrades[0];
        const firstName = first && (first.kind === "house" ? first.name : clientData.itemDetailMap[first.itemHrid].name);
        check(`${skill}: upgrades measured on the top row`, exp.base?.action.hrid === topRow.hrid && section.includes(`measured on the top of the list above (now ${exp.base.action.name}`) && /picked again with the upgrade/.test(section), section.slice(0, 300));
        check(`${skill}: upgrades listed by payback, worth in gold and XP`, !!first && upRows[0]?.includes(firstName) && (xpPrice > 0 ? upRows[0].includes(`worth +${coinText(first.gainPerDay)}/day (`) : upRows[0].includes(`+${coinText(first.gainPerDay)}/day`)),
            `${upRows[0]} vs ${firstName} ${coinText(first?.gainPerDay ?? 0)}`);
        await page.$eval(".mwia-upgrade-list", (n) => n.closest("section").scrollIntoView());
        await page.screenshot({ path: path.join(shotDir, `skilling-12b-${skill}-upgrades.png`) });
    }
    await select(page, "skillingSkill", "enhancing");
    // ⏱ Pay back: ranked by XP over the job's hours and the hours your best gold job takes to earn its cost back.
    {
        const toggle = () => page.$eval('[data-setting="skillingPayBack"]', (n) => { n.checked = !n.checked; n.dispatchEvent(new Event("change", { bubbles: true })); });
        check("⏱ pay back: off here, the switch shown for Enhancing", (await page.$('[data-setting="skillingPayBack"]')) !== null && !(await page.$eval('[data-setting="skillingPayBack"]', (n) => n.checked)));
        await toggle();
        await page.waitForFunction(() => document.querySelector(".mwia-skill-row small")?.textContent.includes("⏱"), { timeout: 20000 }).catch(() => null);
        const paid = await page.$$eval(".mwia-skill-row", (list) => list.map((r) => ({ sub: r.querySelector("small")?.textContent.replace(/\s+/g, " ") || "", eff: [...r.querySelectorAll(".mwia-skill-nums span")].map((n) => n.textContent).find((t) => t.startsWith("⏱")) || null })));
        const value = (t) => { const m = /⏱ ([\d.]+)([kMB]?) XP\/day/.exec(t || ""); return m ? Number(m[1]) * ({ k: 1e3, M: 1e6, B: 1e9 }[m[2]] || 1) : null; };
        const rate = await page.$eval('[data-setting="skillingPayBack"]', (n) => n.closest("label").textContent.replace(/\s+/g, " "));
        const effs = paid.map((r) => value(r.eff)).filter((v) => v !== null);
        check("⏱ pay back: every row says the time to earn it back, ranked by XP over all the time", paid.length > 0 && paid.every((r) => /⏱ (\+[\d.]+ (min|h) .+\/h|saves|pays itself|beats)/.test(r.sub)) && effs.every((v, i) => i === 0 || effs[i - 1] >= v * 0.995), `${rate} · ` + paid.slice(0, 4).map((r) => `${r.sub.split("·").pop()} ${r.eff}`).join(" | "));
        check("⏱ pay back: the rate from your best gold job, the Focus slider set aside", /\/day – \w+/.test(rate) && (await page.$eval('[data-setting="skillingGold"]', (n) => n.disabled)), rate);
        const heading = await page.$$eval("section", (list) => list.find((n) => n.querySelector("h3")?.textContent === "Best now")?.querySelector("p")?.textContent || "");
        check("⏱ pay back: the list says how it is ranked", /⏱ Ranked by XP over all your time/.test(heading), heading);
        await page.screenshot({ path: path.join(shotDir, "skilling-12c-enhancing-payback.png") });
        await toggle();
        await page.waitForFunction(() => !document.querySelector(".mwia-skill-row small")?.textContent.includes("⏱"), { timeout: 20000 }).catch(() => null);
        check("⏱ pay back off: the Focus ranks again", !(await page.$eval('[data-setting="skillingGold"]', (n) => n.disabled)) && !(await page.$eval(".mwia-skill-row small", (n) => n.textContent)).includes("⏱"));
    }
    // XP only: a higher target and more XP a day than all gold.
    await page.evaluate(() => { const r = document.querySelector('[data-setting="skillingGold"]'); r.value = "0"; r.dispatchEvent(new Event("change", { bubbles: true })); });
    await new Promise((r) => setTimeout(r, 300));
    const xpOnly = await rows(page);
    const expEnhXp = expectRank(character, { skill: "enhancing", teaMode: settingsNow.skillingTeas, sellAt: settingsNow.skillingSellAt, goldWeight: 0 }).available[0];
    check("XP focus picks more XP at a higher cost", xpOnly[0]?.name === expEnhXp.action.name && expEnhXp.xpPerDay >= expEnh[0].xpPerDay && expEnhXp.goldPerDay <= expEnh[0].goldPerDay, `${xpOnly[0]?.name} vs ${expEnhXp.action.name}`);
    await page.evaluate((v) => { const r = document.querySelector('[data-setting="skillingGold"]'); r.value = v; r.dispatchEvent(new Event("change", { bubbles: true })); }, settingsNow.skillingGold);
    await new Promise((r) => setTimeout(r, 300));
    // ▶ Enhance puts the item (from the inventory) in the game's slot and sets the target.
    const enhRow = expEnh.find((e) => e.action.itemHrid === topEnhance.action.itemHrid);
    await page.evaluate((hrid) => [...document.querySelectorAll(".mwia-skill-row")].find((r) => r.dataset.hrid === hrid).open = true, enhRow.hrid);
    await page.evaluate((hrid) => [...document.querySelectorAll(".mwia-skill-row")].find((r) => r.dataset.hrid === hrid).querySelector('[data-action="skilling-level"]').click(), enhRow.hrid);
    await page.waitForFunction(() => window.enhanceTarget !== undefined, { timeout: 15000 }).catch(() => null);
    const enhCall = await page.evaluate(() => ({ hash: window.enhanceCall, target: window.enhanceTarget }));
    check("▶ Enhance opens the item with the target", enhCall.hash === `1::/item_locations/inventory::${topEnhance.action.itemHrid}::0` && enhCall.target === String(enhRow.target), JSON.stringify(enhCall));
    // The game's Enhancing window then gets the tea box for that item and target.
    await page.waitForSelector(".lvl .mwia-guide-box", { timeout: 3000 }).catch(() => null);
    const enhBox = await page.$eval(".lvl .mwia-guide-box", (n) => `${n.querySelector(".mwia-guide-head")?.dataset.for || ""} | ${n.textContent}`).catch(() => "");
    check("Enhancing window: tea box for the item and target", /🍵/.test(enhBox) && enhBox.includes(`${topEnhance.action.name} → +${enhRow.target}`), enhBox.slice(0, 200));

    // Under the window: the plan for that item. 🎲 simulates (saying so first), a row shows
    // what it takes against what you have, ▶ sets the target in the window.
    await page.waitForSelector(".lvl .mwia-plan-box [data-plan-run]", { timeout: 3000 }).catch(() => null);
    const planIntro = await page.$eval(".lvl .mwia-plan-box", (n) => n.textContent).catch(() => "");
    check("Enhancing window: plan box with 🎲 for the item", /🎯 Enhancing plan/.test(planIntro) && planIntro.includes(topEnhance.action.name) && /🎲 Simulate \+1 … \+20/.test(planIntro), planIntro.slice(0, 200));
    // Watched from before the click: a quick simulation is over before the test could ask.
    await page.evaluate(() => {
        window.sawBusy = false;
        new MutationObserver(() => (window.sawBusy ||= !!document.querySelector(".lvl .mwia-plan-busy"))).observe(document.body, { childList: true, subtree: true });
    });
    await click(page, ".lvl .mwia-plan-box [data-plan-run]");
    check("🎲 says it is simulating before it starts", await page.waitForFunction(() => window.sawBusy, { timeout: 3000 }).then(() => true, () => false));
    await page.waitForSelector(".lvl .mwia-plan-row", { timeout: 30000 }).catch(() => null);
    const planRows = await page.$$eval(".lvl .mwia-plan-row > summary", (list) => list.map((n) => [...n.children].map((c) => c.textContent)));
    check("plan: a row per target with typical and bad-luck cost and time", planRows.length === 20 && planRows[0][0] === "+1" && planRows.slice(0, 5).every((r) => r.length === 5 && r[2] && r[4]), JSON.stringify(planRows.slice(0, 3)));
    const planNote = await page.$eval(".lvl .mwia-plan-box", (n) => n.textContent.replace(/\s+/g, " "));
    check("plan: odds, an attempt's cost and what your coins carry", /Success per attempt: \+0 [\d.]+%/.test(planNote) && /s and [\d.,]+[kMB]? an attempt/.test(planNote) && /coins and what you have: (\+\d+|not even the next level) typically/.test(planNote), planNote.slice(0, 400));
    await page.evaluate(() => document.querySelectorAll(".lvl .mwia-plan-row > summary")[2].click());
    await new Promise((r) => setTimeout(r, 900));
    const rowText = await page.$eval(".lvl .mwia-plan-row[open]", (n) => n.textContent.replace(/\s+/g, " ")).catch(() => "");
    check("an open row lists the materials against what you have, and stays open", /have [\d,]+/.test(rowText) && /(short|to spare)/.test(rowText) && /▶ Set \+3/.test(rowText), rowText.slice(0, 300));
    if (MOBILE) await page.evaluate(() => document.querySelector(".lvl .mwia-plan-box").scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, "skilling-enhance-plan.png"), fullPage: !MOBILE });
    await page.evaluate(() => { window.enhanceTarget = undefined; document.querySelector(".lvl .mwia-plan-row[open] [data-plan-set]").click(); });
    await page.waitForFunction(() => window.enhanceTarget !== undefined, { timeout: 3000 }).catch(() => null);
    const planSet = await page.evaluate(() => ({ target: window.enhanceTarget, status: document.querySelector(".lvl .mwia-plan-box .mwia-guide-status")?.textContent || "" }));
    await new Promise((r) => setTimeout(r, 600));
    const planStatus = await page.$eval(".lvl .mwia-plan-box", (n) => n.textContent).catch(() => "");
    check("▶ Set +3 sets the window's target", planSet.target === "3" && /Target \+3 set/.test(planStatus), JSON.stringify(planSet));

    // 🧪 Decompose N × +target: a row that decomposes its +target, with some of them in the inventory,
    // gets a button that opens Decompose with all of them (counted again on the click).
    const decRow = expEnh.find((e) => e.finish);
    if (decRow) {
        const plusItem = (count) => JSON.stringify({ type: "items_updated", endCharacterItems: [{ itemHrid: decRow.action.itemHrid, itemLocationHrid: "/item_locations/inventory", count, enhancementLevel: decRow.target, hash: `1::/item_locations/inventory::${decRow.action.itemHrid}::${decRow.target}` }] });
        for (const socket of sockets) socket.send(plusItem(3));
        await new Promise((r) => setTimeout(r, 300));
        await page.evaluate(() => document.querySelector(".lvl")?.remove());
        if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden")).catch(() => false)) await click(page, ".mwia-launcher");
        await select(page, "skillingSkill", "alchemy");
        await select(page, "skillingSkill", "enhancing");
        const decInfo = await page.evaluate((h) => {
            const r = [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h);
            if (!r) return null;
            r.open = true;
            const b = [...r.querySelectorAll('[data-action="skilling-level"]')].find((x) => x.textContent.startsWith("🧪"));
            return { button: b?.textContent || "", hints: [...r.querySelectorAll(".mwia-skill-hint")].map((n) => n.textContent) };
        }, decRow.hrid);
        check("a row that decomposes its +target: 🧪 Decompose with the ones you have", decInfo?.button === `🧪 Decompose 3 × +${decRow.target}` && decInfo.hints.includes(`🧪 3 × +${decRow.target} in your inventory to decompose`), JSON.stringify(decInfo));
        await page.screenshot({ path: path.join(shotDir, "skilling-12c-enhance-decompose.png") });
        // Two more made since the list was drawn: the click takes all five.
        for (const socket of sockets) socket.send(plusItem(5));
        await new Promise((r) => setTimeout(r, 300));
        await page.evaluate(() => { for (const k of ["alchemyCall", "alchemyItem", "alchemyCount"]) window[k] = undefined; });
        await page.evaluate((h) => [...[...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h).querySelectorAll('[data-action="skilling-level"]')].find((x) => x.textContent.startsWith("🧪")).click(), decRow.hrid);
        await page.waitForFunction(() => window.alchemyCount !== undefined && document.querySelector('.lvl [aria-selected="true"]')?.textContent === "Decompose", { timeout: 10000 }).catch(() => null);
        const decSt = await page.evaluate(() => ({ call: window.alchemyCall, item: window.alchemyItem, tab: document.querySelector('.lvl [aria-selected="true"]')?.textContent, count: window.alchemyCount }));
        const plusHash = `1::/item_locations/inventory::${decRow.action.itemHrid}::${decRow.target}`;
        check("🧪 Decompose opens the +target on the Decompose tab with all you hold", decSt.call === plusHash && decSt.item === plusHash && decSt.tab === "Decompose" && decSt.count === "5", JSON.stringify(decSt));
        for (const socket of sockets) socket.send(plusItem(0));
        await new Promise((r) => setTimeout(r, 300));
        await page.evaluate(() => document.querySelector(".lvl")?.remove());
    } else console.log("NOTE no enhancing row decomposes its +target");

    // Alchemy: coinify, decompose and transmute, with the odds.
    await click(page, ".mwia-launcher");
    await page.waitForSelector(".mwia-skill-row");
    await select(page, "skillingSkill", "alchemy");
    const alchemy = await rows(page);
    const expAlc = leveling("alchemy").available;
    // Like the other skills, a row shows what the planned hours give (the job is short of coins here), with the full rate under it.
    const alcDay = (e) => (e.suggestion?.count ? e.plannedGoldPerDay : e.goldPerDay);
    check("Alchemy lists item actions, with what the planned hours give", alchemy.length > 0 && expAlc.slice(0, 3).every((e, i) => alchemy[i]?.name === e.action.name && alchemy[i].gold === `${coinText(alcDay(e))}/day`) && expAlc.some((e) => e.suggestion?.count && e.fill < 1),
        JSON.stringify(alchemy.slice(0, 2)) + " vs " + expAlc.slice(0, 2).map((e) => `${e.action.name} ${coinText(alcDay(e))}`).join(", "));
    check("Alchemy rows show the success rate", /% success/.test(alchemy[0]?.sub || ""), alchemy[0]?.sub);
    // A row whose outputs are worth more processed further (a chain) says what comes next, and its detail shows it.
    const chained = expAlc.findIndex((e) => e.alchemyChain);
    if (chained >= 0 && chained < alchemy.length) {
        const e = expAlc[chained];
        const hints = await page.evaluate((h) => [...[...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h).querySelectorAll(".mwia-skill-hint")].map((n) => n.textContent), e.hrid);
        check("a chain row says what it processes next", hints.some((t) => t.startsWith(`⛓ then ${e.alchemyChain.further[0].name}`)), `${hints.join(" | ")} vs ${e.alchemyChain.further[0].name}`);
        const detail = await page.evaluate((h) => { const r = [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h); r.open = true; return r.querySelector(".mwia-skill-detail").textContent; }, e.hrid);
        const chainBtn = await page.evaluate((h) => { const b = [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h).querySelector('[data-action="alchemy-chain"]'); return b ? JSON.parse(b.dataset.chain) : null; }, e.hrid);
        check("…with ⛓ Run chain: the row's item and every further step", chainBtn && chainBtn.steps[0].itemHrid === e.action.itemHrid && chainBtn.steps.length === 1 + e.alchemyChain.further.length, JSON.stringify(chainBtn));
        check("…and its detail the further steps, against selling it all", detail.includes("⛓ Further") && detail.includes(`against ${coinText(e.alchemyChain.singleGoldPerDay)}/day and `) && detail.includes("XP/day selling all it gives") && detail.includes("processed further; sells for"), detail.slice(detail.indexOf("⛓ Further"), detail.indexOf("⛓ Further") + 300));
        await page.evaluate((h) => { [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h).open = false; }, e.hrid);
    } else console.log("NOTE no chain row among the shown alchemy rows");
    const above = expAlc.find((e) => e.requiredLevel > e.effectiveLevel);
    check("an item above your level has lower odds", !above || above.successRate < above.baseRate * (1 + above.catalyst.bonus + above.successBuff) - 1e-9, above ? `${above.action.name} ${above.successRate}` : "none");
    // ▶ Coinify with an item you have (Donut): the tab, the item and the count.
    const clickLevel = async (hrid) => {
        await page.evaluate(() => { for (const k of ["alchemyCall", "alchemyItem", "alchemyCount"]) window[k] = undefined; document.querySelector(".mwia-notice")?.remove(); });
        if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden")).catch(() => false)) await click(page, ".mwia-launcher");
        await page.evaluate((h) => { const r = [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h); r.open = true; r.querySelector('[data-action="skilling-level"]').click(); }, hrid);
    };
    const lvlState = () => page.evaluate(() => ({ call: window.alchemyCall, tab: document.querySelector('.lvl [aria-selected="true"]')?.textContent, item: window.alchemyItem, count: window.alchemyCount, notice: document.querySelector(".mwia-notice")?.textContent }));
    const donut = expAlc.find((e) => e.action.hrid === "/actions/alchemy/coinify#/items/donut");
    await click(page, '[data-action="skilling-all"]');
    await new Promise((r) => setTimeout(r, 200));
    check("an item you have is always listed", !!donut && (await rows(page)).some((r) => r.name === donut.action.name), donut?.action.name);
    if (donut) {
        await clickLevel(donut.hrid);
        await page.waitForFunction(() => window.alchemyCount !== undefined, { timeout: 5000 }).catch(() => null);
        const st = await lvlState();
        check("▶ Coinify opens the item you have on the Coinify tab with the count", st.call === "1::/item_locations/inventory::/items/donut::0" && st.tab === "Coinify" && st.count === String(donut.suggestion?.count ?? 0), JSON.stringify(st));
    }
    // ▶ Transmute: the tab changes (which empties the slot), and the item is put back.
    const trans = expAlc.find((e) => e.action.hrid === "/actions/alchemy/transmute#/items/donut");
    if (trans) {
        await clickLevel(trans.hrid);
        await page.waitForFunction(() => window.alchemyItem !== undefined, { timeout: 5000 }).catch(() => null);
        const st = await lvlState();
        check("▶ Transmute switches the tab and puts the item back", st.tab === "Transmute" && st.item === "1::/item_locations/inventory::/items/donut::0", JSON.stringify(st));
    }
    // Without the item: the page opens and it says to buy it first.
    const notOwned = expAlc.find((e) => heldStock(character, items(character), e.action.itemHrid).inventory === 0);
    await clickLevel(notOwned.hrid);
    await page.waitForFunction(() => /buy it first/.test(document.querySelector(".mwia-notice")?.textContent || ""), { timeout: 8000 }).catch(() => null);
    check("▶ without the item opens the page and says to buy it first", /buy it first/.test((await lvlState()).notice || ""), JSON.stringify(await lvlState()));
    // The notice lists what each step found, is in view, and has a button that copies it.
    const noticeNow = () => page.evaluate(() => ({ diag: document.querySelector(".mwia-notice .mwia-notice-diag")?.textContent || "", copy: document.querySelector(".mwia-notice [data-action=\"copy-notice\"]")?.textContent || "", top: document.querySelector(".mwia-body").scrollTop }));
    const stepsShown = await noticeNow();
    check("▶ notice lists the steps", /not in the inventory/.test(stepsShown.diag) && /no item/.test(stepsShown.diag) && /opened the Alchemy page/.test(stepsShown.diag), stepsShown.diag);
    check("▶ notice is in view", stepsShown.top === 0, String(stepsShown.top));
    await click(page, ".mwia-notice [data-action=\"copy-notice\"]");
    await page.waitForFunction(() => !/📋/.test(document.querySelector(".mwia-notice [data-action=\"copy-notice\"]")?.textContent || "📋"), { timeout: 3000 }).catch(() => null);
    const copied = await noticeNow();
    check("📋 Copy copies the notice (or says how)", /✓ Copied|Select the text/.test(copied.copy), copied.copy);
    // The Alchemy window (Transmute tab, Donut in the slot) has its tea box too.
    if (trans) {
        await page.waitForSelector(".lvl .mwia-guide-box", { timeout: 3000 }).catch(() => null);
        const alcBox = await page.$eval(".lvl .mwia-guide-box", (n) => `${n.querySelector(".mwia-guide-head")?.dataset.for || ""} | ${n.textContent}`).catch(() => "");
        check("Alchemy window: tea box for the tab's action and item", /🍵/.test(alcBox) && alcBox.includes("Transmute Donut"), alcBox.slice(0, 200));
    }
    // A ▶ that breaks on the way shows what went wrong, instead of nothing.
    if (trans) {
        await page.evaluate(() => {
            window.realQuery = Document.prototype.querySelectorAll;
            Document.prototype.querySelectorAll = function (selector) {
                if (/alchemyComponent/.test(selector)) throw new Error("test failure");
                return window.realQuery.call(this, selector);
            };
        });
        await clickLevel(trans.hrid);
        await page.waitForFunction(() => /test failure/.test(document.querySelector(".mwia-notice")?.textContent || ""), { timeout: 5000 }).catch(() => null);
        await page.evaluate(() => { Document.prototype.querySelectorAll = window.realQuery; });
        const broke = await page.evaluate(() => ({ text: document.querySelector(".mwia-notice")?.textContent || "", shown: !document.querySelector(".mwia-panel").classList.contains("mwia-hidden") }));
        check("a ▶ that throws shows the error with the panel", /Transmute[^]*failed: test failure/.test(broke.text) && broke.shown && /📋 Copy/.test(broke.text), JSON.stringify(broke));
        await page.evaluate(() => document.querySelector(".lvl")?.remove());
    }
    // A userscript sandbox hides the game's React keys on the elements: the notice says where the script runs…
    if (trans) {
        await page.evaluate(() => { const root = document.getElementById("root"); window.reactKey = root["__reactContainer$t"]; delete root["__reactContainer$t"]; });
        await clickLevel(trans.hrid);
        await page.waitForFunction(() => /no handler/.test(document.querySelector(".mwia-notice")?.textContent || ""), { timeout: 8000 }).catch(() => null);
        const hidden = await page.evaluate(() => document.querySelector(".mwia-notice .mwia-notice-diag")?.textContent || "");
        check("no React on the page: the notice says where the script runs", /react: no handler \(roots 0/.test(hidden) && /window own/.test(hidden) && /#root found, react keys 0/.test(hidden), hidden);
        // …and React seen through the sandbox's wrappedJSObject still opens the window.
        await page.evaluate(() => { document.getElementById("root").wrappedJSObject = { "__reactContainer$t": window.reactKey }; });
        await clickLevel(trans.hrid);
        await page.waitForFunction(() => window.alchemyCall !== undefined, { timeout: 5000 }).catch(() => null);
        const st = await lvlState();
        check("React seen only as wrappedJSObject still opens the window", st.call === "1::/item_locations/inventory::/items/donut::0", JSON.stringify(st));
        await page.evaluate(() => { const root = document.getElementById("root"); delete root.wrappedJSObject; root["__reactContainer$t"] = window.reactKey; document.querySelector(".lvl")?.remove(); });
        // As the game is built now: only #root._reactRootContainer, no React keys on any element.
        await page.evaluate(() => {
            const root = document.getElementById("root");
            root._reactRootContainer = { _internalRoot: { current: { stateNode: window.reactKey.current.stateNode } } };
            delete root["__reactContainer$t"];
            window.legacyReact = true;
            window.alchemyCall = window.alchemyCount = undefined;
        });
        await clickLevel(trans.hrid);
        await page.waitForFunction(() => window.alchemyCount !== undefined && window.alchemyItem !== undefined, { timeout: 15000 }).catch(() => null);
        const legacy = await lvlState();
        check("legacy React root: the item goes in and the count is set", legacy.call === "1::/item_locations/inventory::/items/donut::0" && legacy.item === legacy.call && legacy.tab === "Transmute" && legacy.count === String(trans.suggestion?.count ?? 0) && !legacy.notice, JSON.stringify(legacy));
        await page.evaluate(() => { const root = document.getElementById("root"); delete root._reactRootContainer; root["__reactContainer$t"] = window.reactKey; window.legacyReact = false; document.querySelector(".lvl")?.remove(); });
    }

    // The catalyst (Alchemy) and the protection (Enhancing) the row counts on go in too, when you have them.
    {
        const pressLevel = async (data) => {
            await page.evaluate(() => { for (const k of ["catalystItem", "protectionItem", "protectFrom", "alchemyCount", "enhanceTarget"]) window[k] = undefined; document.querySelector(".lvl")?.remove(); });
            if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await click(page, ".mwia-launcher");
            await page.evaluate((d) => {
                const b = document.createElement("button");
                b.id = "slot-test";
                b.dataset.action = "skilling-level";
                Object.assign(b.dataset, d);
                document.querySelector(".mwia-body").appendChild(b);
                b.click();
            }, data);
            await new Promise((r) => setTimeout(r, 2500));
        };
        const reopenNotice = async () => {
            if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await click(page, ".mwia-launcher");
            await new Promise((r) => setTimeout(r, 300));
            return page.evaluate(() => document.querySelector(".mwia-notice")?.textContent || "");
        };
        const CATALYST = "/items/catalyst_of_transmutation";
        const transmute = { kind: "alchemy", item: "/items/donut", label: "Transmute", value: "7", catalyst: CATALYST };
        await pressLevel(transmute);
        const noCatalyst = await reopenNotice();
        check("catalyst you don't have: the window opens, the notice says to buy it", /couldn't put Catalyst Of Transmutation in as the catalyst/.test(noCatalyst) && /catalyst not in the inventory at \+0/.test(noCatalyst), noCatalyst);
        // lastType may already say items_updated (an earlier message): cleared, so the wait is for this one.
        await page.evaluate(() => { window.lastType = undefined; });
        for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [{ itemHrid: CATALYST, itemLocationHrid: "/item_locations/inventory", count: 50, enhancementLevel: 0, hash: "1::/item_locations/inventory::" + CATALYST + "::0" }] }));
        await page.waitForFunction(() => window.lastType === "items_updated");
        await pressLevel(transmute);
        // The window opens, the count goes in, then the slot: slow on a busy machine – wait for the slot.
        await page.waitForFunction(() => window.catalystItem !== undefined, { timeout: 10000 }).catch(() => null);
        const withCatalyst = await page.evaluate(() => ({ catalyst: window.catalystItem, count: window.alchemyCount, hidden: document.querySelector(".mwia-panel").classList.contains("mwia-hidden") }));
        check("catalyst you have goes in the slot with the item and count", withCatalyst.catalyst === "1::/item_locations/inventory::" + CATALYST + "::0" && withCatalyst.count === "7" && withCatalyst.hidden, JSON.stringify(withCatalyst) + (withCatalyst.catalyst ? "" : " " + (await reopenNotice())));
        await page.evaluate(() => { window.noCatalystMethod = true; });
        await pressLevel(transmute);
        const noMethod = await reopenNotice();
        check("no catalyst method: the notice lists the window's methods", /no catalyst method \(methods: .*selectAlchemyItemHandler/.test(noMethod), noMethod);
        await page.evaluate(() => { window.noCatalystMethod = false; document.querySelector(".lvl")?.remove(); });
        // Enhancing: protection from +3 with a copy of the item (one in the inventory).
        await pressLevel({ kind: "enhance", item: LONE, value: "8", protect: LONE, protectFrom: "3" });
        await page.waitForFunction(() => window.protectFrom !== undefined, { timeout: 10000 }).catch(() => null);
        const guarded = await page.evaluate(() => ({ item: window.protectionItem, from: window.protectFrom, target: window.enhanceTarget }));
        check("protection: the item and the +level go in", guarded.item === `1::/item_locations/inventory::${LONE}::0` && guarded.from === "3" && guarded.target === "8", JSON.stringify(guarded) + (guarded.from ? "" : " " + (await reopenNotice())));
        await page.evaluate(() => { document.querySelector(".lvl")?.remove(); document.getElementById("slot-test")?.remove(); });
        // Decomposing an enhanced item: the copy at that +level goes in.
        await page.evaluate(() => { window.lastType = undefined; });
        for (const socket of sockets) socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [{ itemHrid: LONE, itemLocationHrid: "/item_locations/inventory", count: 2, enhancementLevel: 3, hash: `1::/item_locations/inventory::${LONE}::3` }] }));
        await page.waitForFunction(() => window.lastType === "items_updated");
        await page.evaluate(() => { window.alchemyItem = undefined; });
        await pressLevel({ kind: "alchemy", item: LONE, level: "3", label: "Decompose", value: "2" });
        await page.waitForFunction(() => window.alchemyCount !== undefined, { timeout: 10000 }).catch(() => null);
        const plusItem = await page.evaluate(() => ({ item: window.alchemyItem, count: window.alchemyCount }));
        check("▶ Decompose of a +3: that copy goes in", plusItem.item === `1::/item_locations/inventory::${LONE}::3` && plusItem.count === "2", JSON.stringify(plusItem));
        await page.evaluate(() => { document.querySelector(".lvl")?.remove(); document.getElementById("slot-test")?.remove(); });
    }
    await page.evaluate(() => document.querySelector(".lvl")?.remove());

    // Tea slots on the Enhancing page: the first Enhancing job in the queue (its item and target) decides.
    const ENH = "/action_types/enhancing";
    const enhSlots = { ...teaSlotsMap, [ENH]: [{ itemHrid: "/items/wisdom_tea" }, null] };
    for (const socket of sockets) socket.send(JSON.stringify({ type: "action_type_consumable_slots_updated", actionTypeDrinkSlotsMap: enhSlots }));
    await page.waitForFunction(() => window.lastType === "action_type_consumable_slots_updated");
    const enhJob = { id: 903, actionHrid: "/actions/enhancing/enhance", primaryItemHash: `1::/item_locations/inventory::${LONE}::0`, enhancingMaxLevel: 5, ordinal: 1 };
    for (const socket of sockets) socket.send(JSON.stringify({ type: "actions_updated", endCharacterActions: [enhJob] }));
    await page.waitForFunction(() => window.lastType === "actions_updated");
    const enhHrid = `/actions/enhancing/enhance#${LONE}`;
    const enhAdvice = expectRank({ ...character, actionTypeDrinkSlotsMap: enhSlots }, { skill: "enhancing", teaMode: settingsNow.skillingTeas, sellAt: settingsNow.skillingSellAt, mode: settingsNow.skillingMode, goldWeight: Number(settingsNow.skillingGold) / 100, leveling: { resale, owned: ownedOf(character), fixed: { hrid: enhHrid, target: 5 } } }).available.find((e) => e.hrid === enhHrid);
    const enhRight = enhAdvice.betterTeas ? enhAdvice.best.result.teas : enhAdvice.current.teas;
    await page.evaluate((wisdom) => {
        document.querySelector(".mwia-panel").classList.add("mwia-hidden");
        document.body.insertAdjacentHTML("beforeend", `<div id="enhpage"><div class="title"><span>Enhancing</span> <span>?</span></div>
            <div class="consumables"><div class="label">Consumables</div><div class="row" style="display:flex;gap:4px">
            <div class="slot" style="width:60px;height:60px">${wisdom}<span>52</span></div><div class="slot" style="width:60px;height:60px"></div><div class="slot" style="width:60px;height:60px">Require Bigger Pouch</div></div></div></div>`);
    }, icon("/items/wisdom_tea"));
    await new Promise((r) => setTimeout(r, 900));
    const enhMarks = await page.$$eval("#enhpage .slot", (list) => list.map((n) => n.dataset.mwiaTea || ""));
    const enhMissing = enhRight.filter((hrid) => hrid !== "/items/wisdom_tea");
    check("Enhancing page: slots marked for the queued item and target", enhAdvice.target === 5 && enhMarks[0] === (enhRight.includes("/items/wisdom_tea") ? "" : "wrong") && enhMarks[1] === (enhMissing.length ? "wrong" : "") && enhMarks[2] === "",
        `${JSON.stringify(enhMarks)} for ${enhRight.join(",")} (+${enhAdvice.target})`);
    const enhTitles = await page.$$eval("#enhpage .slot[data-mwia-tea]", (list) => list.map((n) => n.title));
    check("…named with the target", enhTitles.filter((x) => x.startsWith("Not for")).every((x) => x.includes("→ +5")), JSON.stringify(enhTitles));
    await page.evaluate(() => document.getElementById("enhpage").remove());

    // Market tab: an order behind a wall of cheaper offers gets ⛔ and a red dot on 🧭.
    {
        const WALL_ITEM = marketData["/items/lumber"]?.[0]?.a ? "/items/lumber" : Object.keys(marketData).find((h) => marketData[h][0]?.a > 100);
        const price = marketData[WALL_ITEM][0].a;
        const wallListing = { id: 77, itemHrid: WALL_ITEM, enhancementLevel: 0, isSell: true, price, orderQuantity: 100, filledQuantity: 0, status: "/market_order_status/active" };
        for (const socket of sockets) socket.send(JSON.stringify({ type: "market_listings_updated", endMarketListings: [wallListing] }));
        const wallBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: WALL_ITEM, orderBooks: [{
            asks: [{ price: Math.round(price * 0.9), quantity: 500 }, { price, quantity: 100 }, { price: Math.round(price * 1.2), quantity: 400 }], bids: [] }] } };
        for (const socket of sockets) socket.send(JSON.stringify(wallBook));
        await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
        await page.waitForFunction(() => document.querySelector(".mwia-launcher")?.classList.contains("mwia-has-alert"), { timeout: 5000 }).catch(() => {});
        check("market: a red dot on 🧭 for an order behind a wall", await page.$eval(".mwia-launcher", (n) => n.classList.contains("mwia-has-alert")));
        if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await click(page, ".mwia-launcher");
        await click(page, '[data-tab="market"]');
        await page.waitForFunction(() => /Your orders/.test(document.querySelector(".mwia-body")?.innerText || ""), { timeout: 10000 });
        let text = await page.$eval(".mwia-body", (n) => n.innerText);
        const name = clientData.itemDetailMap[WALL_ITEM].name;
        check("market: the order shows ⛔ with how much is in front", new RegExp(`${name}[\\s\\S]*⛔ 500 cheaper first – 56% of the offer`).test(text), text.slice(0, 600));
        const productName = clientData.itemDetailMap[PRODUCT].name;
        const sellPart = () => text.slice(text.indexOf("Sell from your inventory"));
        // 5 boots are worth under 10k: shown under "Show all".
        check("market: small amounts wait behind Show all", !new RegExp(`${productName}\\s+×5\\s`).test(sellPart()) && /Show all \(\d+ under 10(\.0)?k\)/.test(sellPart()), sellPart().slice(0, 300));
        await click(page, '[data-action="market-all"]');
        text = await page.$eval(".mwia-body", (n) => n.innerText);
        check("market: inventory to sell lists the product with advice", new RegExp(`${productName}\\s+×5\\s`).test(sellPart()) && /(Sell now|List) at/.test(sellPart()), sellPart().slice(0, 400));
        const keepIndex = await page.$$eval('[data-action="market-keep"]', (buttons, hrid) => buttons.findIndex((b) => b.dataset.item === hrid), PRODUCT);
        await page.evaluate((i) => document.querySelectorAll('[data-action="market-keep"]')[i].click(), keepIndex);
        text = await page.$eval(".mwia-body", (n) => n.innerText);
        const keep = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-keep") || "[]"));
        check("market: 📌 keeps an item out of the list", !new RegExp(`${productName}\\s+×5\\s`).test(sellPart()) && /Kept, not offered/.test(text) && keep.includes(PRODUCT + "#0"), JSON.stringify(keep));
        await page.screenshot({ path: path.join(shotDir, `skilling-9-market${process.env.MOBILE ? "-mobile" : ""}.png`) });
        // The order fills: the dot goes away.
        for (const socket of sockets) socket.send(JSON.stringify({ type: "market_listings_updated", endMarketListings: [{ ...wallListing, filledQuantity: 100, isDone: true }] }));
        await page.waitForFunction(() => !document.querySelector(".mwia-launcher")?.classList.contains("mwia-has-alert"), { timeout: 5000 }).catch(() => {});
        check("market: the dot goes once the order is filled", !(await page.$eval(".mwia-launcher", (n) => n.classList.contains("mwia-has-alert"))));
    }

    {
        // Job results in the game's Loot & XP Log: a Tailoring job whose advice was kept as it began, using materials
        // from a buy order; a Decompose with a catalyst used once per success; one still running.
        const job = topTailoring;
        const input = job.inputs[0];
        const output = job.outputs.find((o) => o.kind === "product") || job.outputs[0];
        const send = async (message) => {
            await page.evaluate(() => { window.lastType = undefined; });
            for (const socket of sockets) socket.send(JSON.stringify(message));
            await page.waitForFunction((type) => window.lastType === type, {}, message.type);
        };
        // A patient buy order under every ask: filled at its own price. (One at or over the asks that fills as
        // soon as it is seen took listings at once, priced up the order book – job-ledger.js noteFills.)
        await send({ type: "market_listings_updated", endMarketListings: [{ id: 4242, itemHrid: input.itemHrid, enhancementLevel: 0, isSell: false, price: 20, orderQuantity: 1000, filledQuantity: 1000 }] });
        await send({ type: "actions_updated", endCharacterActions: [{ id: 900, actionHrid: job.hrid, hasMaxCount: true, maxCount: 4, currentCount: 0, ordinal: -1 }] });
        await page.waitForFunction(() => !!JSON.parse(localStorage.getItem("mwia-jobs") || "{}").forecasts?.["900"], { timeout: 5000 }).catch(() => null);
        const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-jobs") || "{}").forecasts?.["900"]?.forecast || null);
        check("the advice is kept as a job is queued", kept?.name === job.action.name && kept.inputs.some((i) => i.itemHrid === input.itemHrid && Math.abs(i.count - input.count) < 1e-9) && JSON.parse(await page.evaluate(() => localStorage.getItem("mwia-jobs"))).forecasts["900"].settled === false, JSON.stringify(kept)?.slice(0, 200));
        // A loadout puts Artisan Tea in as the job starts: the advice is worked out again at its first action.
        await send({ type: "action_type_consumable_slots_updated", actionTypeDrinkSlotsMap: { "/action_types/tailoring": [{ itemHrid: "/items/artisan_tea" }, null, null] } });
        await send({ type: "action_completed", endCharacterAction: { id: 900, actionHrid: job.hrid, hasMaxCount: true, maxCount: 4, currentCount: 1, ordinal: -1 }, endCharacterItems: [] });
        await page.waitForFunction(() => JSON.parse(localStorage.getItem("mwia-jobs") || "{}").forecasts?.["900"]?.settled === true, { timeout: 5000 }).catch(() => null);
        const settled = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-jobs") || "{}").forecasts?.["900"] || null);
        const settledInput = settled?.forecast?.inputs.find((i) => i.itemHrid === input.itemHrid);
        check("…and worked out again at its first action, with the teas then", settled?.settled === true && settled.forecast.teas.includes("/items/artisan_tea") && settledInput && settledInput.count < input.count - 1e-9, JSON.stringify(settled)?.slice(0, 300));
        // It ends; the next one (903) runs.
        await send({ type: "actions_updated", endCharacterActions: [{ id: 900, actionHrid: job.hrid, isDone: true }, { id: 903, actionHrid: job.hrid, hasMaxCount: true, maxCount: 5, currentCount: 2, ordinal: -1 }] });
        // A decomposable item, its catalyst used on 8 of 10 tries.
        const decomposable = Object.values(clientData.itemDetailMap).find((d) => d.isTradable && d.alchemyDetail?.decomposeItems?.length && !(d.alchemyDetail.bulkMultiplier > 1));
        const out = decomposable.alchemyDetail.decomposeItems[0];
        // Jobs that end after the buy order above was seen filling (it can't be what an earlier job used).
        const t0 = Math.floor(Date.now() / 1000) * 1000;
        const iso = (ms) => new Date(ms).toISOString();
        const lootLog = [
            { startTime: iso(t0), endTime: iso(t0 + 600000), characterActionId: 911, actionHrid: "/actions/alchemy/decompose", primaryItemHash: `1::/item_locations/inventory::${decomposable.hrid}::0`, secondaryItemHash: "1::/item_locations/inventory::/items/catalyst_of_decomposition::0", actionCount: 10, drops: { [`${out.itemHrid}::0`]: 8 * out.count, "/items/alchemy_essence::0": 1 }, xpGains: {} },
            { startTime: iso(t0 + 600000), endTime: iso(t0 + 660000), characterActionId: 900, actionHrid: job.hrid, primaryItemHash: "", secondaryItemHash: "", actionCount: 4, drops: { [`${output.itemHrid}::0`]: 4 * output.count }, xpGains: {} },
            // Running: the game gives it an end too (its latest action).
            { startTime: iso(t0 + 660000), endTime: iso(t0 + 690000), characterActionId: 903, actionHrid: job.hrid, primaryItemHash: "", secondaryItemHash: "", actionCount: 2, drops: { [`${output.itemHrid}::0`]: 2 * output.count }, xpGains: {} },
            // A fight: two hours, coins, a drop and XP.
            { startTime: iso(t0 - 7200000), endTime: iso(t0), characterActionId: 880, actionHrid: "/actions/combat/fly", primaryItemHash: "", secondaryItemHash: "", actionCount: 500, drops: { "/items/coin::0": 10000, "/items/cotton::0": 50 }, xpGains: { "/skills/magic": 6000, "/skills/stamina": 2000 } },
        ];
        await send({ type: "loot_log_updated", lootLog });
        // The game's log page: newest first, each card with its start in local time.
        await page.evaluate((starts) => {
            const pad = (n) => String(n).padStart(2, "0");
            const stamp = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
            // Firefox in English shows "11/30/2026, 5:05:43 PM" (a narrow no-break space before PM); a Swedish phone the other form.
            const english = (ms) => new Date(ms).toLocaleString("en-US");
            const cards = starts.map((ms, i) => `<div class="card" data-i="${i}"><div>Some job</div><div>Start Time: ${i % 2 ? english(ms) : stamp(ms)}</div><div>Duration: 1m</div><div class="drops"></div></div>`).reverse().join("");
            document.body.insertAdjacentHTML("beforeend", `<div class="loot-page" style="position:fixed;top:0;left:0;right:0;bottom:0;overflow:auto;z-index:5;background:#000;color:#fff"><div>Loot &amp; XP Log</div><button>Refresh</button>${cards}</div>`);
        }, lootLog.map((e) => Date.parse(e.startTime)));
        await page.waitForFunction(() => document.querySelectorAll(".loot-page .card .mwia-jobline").length === 4 && document.querySelector(".loot-page .mwia-combat-sum"), { timeout: 5000 }).catch(() => null);
        const all = await page.evaluate(() => [...document.querySelectorAll(".loot-page .card")].sort((a, b) => a.dataset.i - b.dataset.i).map((card) => {
            const details = card.querySelector(".mwia-jobline details");
            if (details) details.open = true;
            return card.querySelector(".mwia-jobline")?.textContent.replace(/\s+/g, " ") || "";
        }));
        const lines = all.slice(0, 3);
        const fight = all[3];
        const summary = await page.evaluate(() => {
            const sum = document.querySelector(".loot-page .mwia-combat-sum");
            if (sum?.querySelector("details")) sum.querySelector("details").open = true;
            return sum ? { text: sum.textContent.replace(/\s+/g, " "), first: sum.nextElementSibling?.classList.contains("card") } : null;
        });
        check("Loot & XP Log: a fight gets its line – loot, XP and both a day", /^🧭 (loot )?\+[\d.,kMB]+ · [\d.,kMB]+\/day · 8,000 XP · 96\.0k XP\/day/i.test(fight) && /Loot: 10,000 Coin/.test(fight) && /Food and drinks (≈|not counted)/.test(fight) && /Magic 6,000 · Stamina 2,000/.test(fight), fight);
        check("…and the log's fights together above the jobs", summary?.first && /Fights in this log: \+[\d.,kMB]+ · [\d.,kMB]+\/day · 8,000 XP · 96\.0k XP\/day/.test(summary.text) && /Magic 72\.0k · Stamina 24\.0k XP/.test(summary.text) && /1 fight over 2 h 0 min/.test(summary.text), JSON.stringify(summary));
        const inputName = clientData.itemDetailMap[input.itemHrid].name;
        check("Loot & XP Log: a 🧭 line under each skilling job", lines.length === 3 && lines.every((l) => l.startsWith("🧭")), JSON.stringify(lines));
        check("…against the advice kept as it began, materials at what you paid", /margin -?[\d.]+% \([\d.-]+% expected\)/.test(lines[1]) && lines[1].includes("Expected for these 4 actions:") && !lines[1].includes("worked out now") && new RegExp(`Used: ${(4 * settledInput.count).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${inputName} × 20 = [\\d.,k]+ \\(all at what you paid\\)`).test(lines[1]) && lines[1].includes("The advice counted on Artisan Tea."), lines[1]);
        check("…Decompose: the item, its coins and a catalyst per success", lines[0].includes(`10 ${decomposable.name} ×`) && /8 Catalyst Of Decomposition ×/i.test(lines[0]) && /Coin/.test(lines[0]), lines[0]);
        check("…a job still running: its result so far", /^🧭 so far: [+−]/.test(lines[2]) && lines[2].includes("Still running") && lines[2].includes(`Used: ${(2 * settledInput.count).toLocaleString("en-US", { maximumFractionDigits: 1 })} ${inputName}`), lines[2]);
        // What the kept results used of the material (they use up your purchases).
        const usedOf = (stored, hrid) => Object.values(stored?.history || {}).reduce((sum, h) => sum + (h.used || []).filter(([key]) => key === `${hrid}::0`).reduce((s2, [, q]) => s2 + q, 0), 0);
        let stored = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-jobs") || "null"));
        check("…results kept for the ended jobs only, the lot used by them", Object.keys(stored?.reports || {}).length === 2 && stored.purchases["4242"]?.filled === 1000 && Math.abs(usedOf(stored, input.itemHrid) - 4 * settledInput.count) < 1e-6, JSON.stringify(stored?.history));
        await page.screenshot({ path: path.join(shotDir, "skilling-11-lootlog.png") });
        const line = (i) => page.evaluate((i) => document.querySelector(`.loot-page .card[data-i="${i}"] .mwia-jobline`)?.textContent.replace(/\s+/g, " ") || "", i);
        // It ends: until the log is fetched again, the line says so.
        await send({ type: "actions_updated", endCharacterActions: [{ id: 903, actionHrid: job.hrid, isDone: true }] });
        await page.waitForFunction(() => /ended – tap Refresh/.test(document.querySelector('.loot-page .card[data-i="2"] .mwia-jobline')?.textContent || ""), { timeout: 4000 }).catch(() => null);
        check("…once it ends: 'ended – tap Refresh'", /^🧭 ended – tap Refresh:/.test(await line(2)), await line(2));
        // Fetched again: the whole job, its lots used now.
        lootLog[2] = { ...lootLog[2], endTime: iso(t0 + 720000), actionCount: 5, drops: { [`${output.itemHrid}::0`]: 5 * output.count } };
        await send({ type: "loot_log_updated", lootLog });
        await page.waitForFunction(() => /Expected for these 5 actions/.test(document.querySelector('.loot-page .card[data-i="2"] .mwia-jobline')?.textContent || ""), { timeout: 4000 }).catch(() => null);
        const whole = await line(2);
        stored = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-jobs") || "null"));
        check("…fetched again: the whole job, lots used once", whole.includes("Expected for these 5 actions") && !/so far|ended – tap/.test(whole) && Object.keys(stored.reports).length === 3 && Math.abs(usedOf(stored, input.itemHrid) - 9 * settledInput.count) < 1e-6, `${whole.slice(0, 200)} ${JSON.stringify(stored.history)}`);
        // An entry that changed after its result (worked out from an older look): again, its lots given back first.
        lootLog[2] = { ...lootLog[2], endTime: iso(t0 + 750000), actionCount: 6, drops: { [`${output.itemHrid}::0`]: 6 * output.count } };
        await send({ type: "loot_log_updated", lootLog });
        await page.waitForFunction(() => /Expected for these 6 actions/.test(document.querySelector('.loot-page .card[data-i="2"] .mwia-jobline')?.textContent || ""), { timeout: 4000 }).catch(() => null);
        stored = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-jobs") || "null"));
        check("…with how earlier jobs like it went", /Earlier jobs like this: 1 – margin -?[\d.]+% \([\d.]+% expected\), −?[\d.,kMB]+\/day, [+−][\d.,kMB]+ in all\./.test(await line(2)), await line(2));
        check("…a result that no longer matches its entry is worked out again", (await line(2)).includes("Expected for these 6 actions") && Math.abs(usedOf(stored, input.itemHrid) - 10 * settledInput.count) < 1e-6, JSON.stringify(stored.history));
        await page.evaluate(() => document.querySelector(".loot-page").remove());
    }

    // 🔁 Loop: an enhancing row that decomposes its +target loops over the +0 you hold – one job each,
    // counted as the game confirms them, then 🧪 Decompose of the +target. The panel opens nothing by itself.
    const loopRow = expEnh.find((e) => e.finish);
    if (loopRow) {
        const item = loopRow.action.itemHrid;
        const plus = loopRow.target;
        const own = character.characterItems.find((i) => i.itemHrid === item && i.itemLocationHrid === "/item_locations/inventory" && !i.enhancementLevel);
        const zeroHash = own?.hash || `1::/item_locations/inventory::${item}::0`;
        const plusHash = `1::/item_locations/inventory::${item}::${plus}`;
        const gameHash = (level) => `1::/item_locations/inventory::${item}::${level}`;
        const sendAll = async (message) => { for (const socket of sockets) socket.send(JSON.stringify(message)); await new Promise((r) => setTimeout(r, 300)); };
        const stock = (hash, level, count) => ({ itemHrid: item, itemLocationHrid: "/item_locations/inventory", count, enhancementLevel: level, hash });
        await sendAll({ type: "items_updated", endCharacterItems: [stock(zeroHash, 0, 3)] });
        await page.evaluate(() => { document.querySelector(".lvl")?.remove(); document.querySelector(".mwia-notice")?.remove(); window.enhanceCall = window.enhanceTarget = undefined; });
        if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden")).catch(() => false)) await click(page, ".mwia-launcher");
        await click(page, '[data-tab="skilling"]');
        await select(page, "skillingSkill", "alchemy");
        await select(page, "skillingSkill", "enhancing");
        const loopButton = await page.evaluate((h) => { const r = [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h); if (!r) return null; r.open = true; return r.querySelector('[data-action="enhance-loop"]')?.textContent || ""; }, loopRow.hrid);
        check("a row that decomposes its +target: 🔁 Loop with the +0 you hold", loopButton === "🔁 Loop 3", loopButton);
        await page.evaluate((h) => [...document.querySelectorAll(".mwia-skill-row")].find((x) => x.dataset.hrid === h).querySelector('[data-action="enhance-loop"]').click(), loopRow.hrid);
        await page.waitForFunction(() => window.enhanceTarget !== undefined, { timeout: 5000 }).catch(() => null);
        await new Promise((r) => setTimeout(r, 300));
        const panel = () => page.evaluate(() => { const p = document.querySelector(".mwia-loop"); return p ? { shown: !p.classList.contains("mwia-hidden"), title: p.querySelector(".mwia-train-head b")?.textContent, now: p.querySelector(".mwia-train-now")?.textContent, buttons: [...p.querySelectorAll("[data-loop]")].map((b) => b.textContent).filter((t) => !/^[▾▸✕➖]$/.test(t)), text: p.textContent } : null; });
        let lp = await panel();
        const first = await page.evaluate(() => ({ hash: window.enhanceCall, target: window.enhanceTarget, marked: !!document.querySelector(".lvl .mwia-loop-target") }));
        check("🔁 Loop opens the first +0 with the target, its Add to queue outlined", first.hash === gameHash(0) && first.target === String(plus) && first.marked, JSON.stringify(first));
        check("…and a panel: 0 of 3 queued, ▶ Next", lp?.shown && lp.title === `🔁 ${clientData.itemDetailMap[item].name} → +${plus} 🧪` && lp.now === "0/3 queued" && lp.buttons.join() === `▶ Next ${clientData.itemDetailMap[item].name}`, JSON.stringify(lp));
        await page.screenshot({ path: path.join(shotDir, "skilling-13-loop-queue.png") });
        // Add to queue twice while the window stays open: two jobs on the +0 stack.
        const job = (id, extra = {}) => ({ id, actionHrid: "/actions/enhancing/enhance", primaryItemHash: gameHash(0), enhancingMaxLevel: plus, isDone: false, ...extra });
        await sendAll({ type: "actions_updated", endCharacterActions: [job(7001), job(7002)] });
        lp = await panel();
        check("…the jobs the game confirms are counted", lp.now === "2/3 queued", lp.now);
        // ➖ shrinks the panel to a 🧪 icon with the progress; it follows the game, and a tap opens the panel again.
        const icon = () => page.evaluate(() => { const b = document.querySelector(".mwia-loop-icon"); return b ? { shown: !b.classList.contains("mwia-hidden"), count: b.querySelector(".mwia-loop-count")?.textContent, alert: b.classList.contains("mwia-has-alert"), panel: !document.querySelector(".mwia-loop").classList.contains("mwia-hidden") } : null; });
        check("no 🧪 icon while the panel is open", (await icon())?.shown === false);
        await click(page, '.mwia-loop [data-loop="minimize"]');
        check("➖ shrinks the panel to a 🧪 icon with the progress", JSON.stringify(await icon()) === JSON.stringify({ shown: true, count: "2/3", alert: false, panel: false }), JSON.stringify(await icon()));
        if (MOBILE) await page.screenshot({ path: path.join(shotDir, "skilling-13a-loop-icon.png") });
        await sendAll({ type: "actions_updated", endCharacterActions: [job(7003)] });
        lp = await panel();
        check("…all queued: no ▶, waiting for the jobs", lp.now === "All 3 queued · 3 still in the queue" && lp.buttons.length === 0 && !(await page.$(".lvl .mwia-loop-target")), JSON.stringify(lp));
        // They end at the target: the +0 gone, three at +target.
        await sendAll({ type: "items_updated", endCharacterItems: [stock(zeroHash, 0, 0), stock(plusHash, plus, 3)] });
        await sendAll({ type: "actions_updated", endCharacterActions: [job(7001, { isDone: true }), job(7002, { isDone: true }), job(7003, { isDone: true })] });
        const iconWaiting = JSON.stringify({ shown: true, count: `+${plus}`, alert: true, panel: false });
        for (let i = 0; i < 25 && JSON.stringify(await icon()) !== iconWaiting; i++) await new Promise((r) => setTimeout(r, 200));
        check("…the icon follows the game, and has a dot when the +target waits", JSON.stringify(await icon()) === iconWaiting, JSON.stringify(await icon()));
        await click(page, ".mwia-loop-icon");
        check("…a tap on it opens the panel again", JSON.stringify(await icon()) === JSON.stringify({ shown: false, count: `+${plus}`, alert: true, panel: true }), JSON.stringify(await icon()));
        lp = await panel();
        check("…all done: 🧪 Decompose the +target", lp.now === `3 × +${plus} ready to decompose` && lp.buttons.join() === `🧪 Decompose 3 × +${plus}` && /3 jobs done/.test(lp.text), JSON.stringify(lp));
        await page.screenshot({ path: path.join(shotDir, "skilling-13b-loop-decompose.png") });
        await page.evaluate(() => { for (const k of ["alchemyCall", "alchemyItem", "alchemyCount"]) window[k] = undefined; document.querySelector('.mwia-loop [data-loop="decompose"]').click(); });
        await page.waitForFunction(() => window.alchemyCount !== undefined, { timeout: 15000 }).catch(() => null);
        await new Promise((r) => setTimeout(r, 300));
        const dec = await page.evaluate(() => ({ call: window.alchemyCall, tab: document.querySelector('.lvl [aria-selected="true"]')?.textContent, count: window.alchemyCount, marked: !!document.querySelector(".lvl .mwia-loop-target") }));
        check("…🧪 opens Decompose with the three, its buttons outlined", dec.call === plusHash && dec.tab === "Decompose" && dec.count === "3" && dec.marked, JSON.stringify(dec));
        await sendAll({ type: "actions_updated", endCharacterActions: [{ id: 7010, actionHrid: "/actions/alchemy/decompose", primaryItemHash: gameHash(plus), maxCount: 3, isDone: false }] });
        lp = await panel();
        check("…the decompose queued ends the loop: 🛒 the next round", lp.now === `🧪 Decompose of 3 × +${plus} queued` && lp.buttons.join() === "🛒 3 more", JSON.stringify(lp));
        // Kept over a reload of the page's data.
        const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mwia-loop:")).map((k) => JSON.parse(localStorage.getItem(k))));
        check("…kept in the browser", stored.length === 1 && stored[0].queued === 3 && stored[0].decompose?.count === 3, JSON.stringify(stored));
        await click(page, '.mwia-loop [data-loop="end"]');
        check("✕ ends the loop, no icon either", await page.$eval(".mwia-loop", (n) => n.classList.contains("mwia-hidden")) && (await icon())?.shown === false);
        await sendAll({ type: "actions_updated", endCharacterActions: [{ id: 7010, actionHrid: "/actions/alchemy/decompose", primaryItemHash: gameHash(plus), isDone: true }] });
        await sendAll({ type: "items_updated", endCharacterItems: [stock(plusHash, plus, 0), stock(zeroHash, 0, own?.count || 0)] });
        await page.evaluate(() => document.querySelector(".lvl")?.remove());
    } else console.log("NOTE no enhancing row decomposes its +target: no loop tested");

    // 🔍 Read order books: each tap opens the next material of the top Alchemy
    // jobs on the market and comes back as soon as its order book has come.
    {
        const send = async (message) => { for (const socket of sockets) socket.send(JSON.stringify(message)); await new Promise((r) => setTimeout(r, 300)); };
        await page.evaluate(() => document.querySelectorAll('[class*="MarketplacePanel_marketplacePanel"]').forEach((n) => n.remove()));
        if (await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden"))) await click(page, ".mwia-launcher");
        await click(page, '[data-tab="skilling"]');
        await select(page, "skillingSkill", "all");
        await select(page, "skillingSkill", "alchemy");
        const bookBtn = () => page.evaluate(() => {
            const b = document.querySelector('.mwia-book-check [data-action="book-check"]');
            return b ? { item: b.dataset.item, level: b.dataset.level, text: b.textContent } : { done: document.querySelector(".mwia-book-check")?.textContent || null };
        });
        const first = await bookBtn();
        const firstAt = first.text?.match(/\((\d+) of (\d+)\)/);
        check("🔍 Read order books: a button for the next material of the top Alchemy jobs to read", !!first.item && !!firstAt && Number(firstAt[1]) <= Number(firstAt[2]), JSON.stringify(first));
        if (first.item) {
            await page.evaluate(() => { window.marketOpened = undefined; });
            await click(page, '.mwia-book-check [data-action="book-check"]');
            const opened = await page.evaluate(() => ({ market: window.marketOpened, hidden: document.querySelector(".mwia-panel").classList.contains("mwia-hidden") }));
            check("…the tap opens it on the market", opened.market === `${first.item}+${first.level}` && opened.hidden, JSON.stringify(opened));
            await new Promise((r) => setTimeout(r, 500));
            check("…and waits there for its order book", await page.$eval(".mwia-panel", (n) => n.classList.contains("mwia-hidden")));
            const ask = marketData[first.item]?.[0]?.a || 100;
            await send({ type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: first.item, orderBooks: { [Number(first.level) || 0]: { asks: [{ price: ask, quantity: 1e6 }], bids: [] } } } });
            await page.waitForFunction(() => !document.querySelector(".mwia-panel").classList.contains("mwia-hidden"), { timeout: 3000 }).catch(() => null);
            const next = await bookBtn();
            const shown = await page.$eval(".mwia-panel", (n) => !n.classList.contains("mwia-hidden"));
            check("…back once the book has come, on to the next material", shown && next.item !== first.item && (next.item ? Number(next.text.match(/\((\d+) of/)?.[1]) === Number(firstAt?.[1]) + 1 : /✓ Order books read/.test(next.done || "")), JSON.stringify(next));
            await page.screenshot({ path: path.join(shotDir, "skilling-14-read-order-books.png") });
            await page.evaluate(() => document.querySelectorAll('[class*="MarketplacePanel_marketplacePanel"]').forEach((n) => n.remove()));
        }
        // Catalysts: the cart and How many both buy enough for 90% of jobs.
        const withCatalyst = await page.evaluate(() => {
            for (const row of document.querySelectorAll(".mwia-skill-row")) {
                const detail = row.querySelector(".mwia-skill-detail")?.textContent || "";
                const m = detail.match(/([\d,]+) (Catalyst[^·(]*?) 🔴[^·]*?\(enough in 90% of jobs; ≈([\d,]+) are used on average/);
                if (!m) continue;
                const cart = row.querySelector('[data-action="skilling-cart"][data-job]');
                const items = cart ? JSON.parse(cart.dataset.teas || "[]") : [];
                const name = m[2].trim().toLowerCase().replace(/ /g, "_");
                return { hrid: row.dataset.hrid, toBuy: Number(m[1].replace(/,/g, "")), used: Number(m[3].replace(/,/g, "")), quantity: items.find((i) => i.hrid === "/items/" + name)?.quantity ?? null, text: m[0] };
            }
            return null;
        });
        if (withCatalyst) {
            check("catalysts: How many buys enough for 90% of jobs, the cart the same", withCatalyst.toBuy === withCatalyst.quantity && withCatalyst.toBuy >= withCatalyst.used, JSON.stringify(withCatalyst));
        } else console.log("NOTE no alchemy row buys a catalyst: catalyst count not tested");
        // Focus per skill: the slider sets the picked skill's own focus; All skills keeps the shared one.
        const focusState = () => page.evaluate(() => ({ value: document.querySelector('[data-setting="skillingGold"]').value, label: document.querySelector(".mwia-focus").textContent.replace(/\s+/g, " ").trim(), saved: JSON.parse(localStorage.getItem("mwia-settings") || "{}") }));
        const shared = (await focusState()).value;
        await page.$eval('[data-setting="skillingFocusPerSkill"]', (b) => { b.checked = true; b.dispatchEvent(new Event("change", { bubbles: true })); });
        await new Promise((r) => setTimeout(r, 100));
        const other = shared === "0" ? "100" : "0";
        await page.$eval('[data-setting="skillingGold"]', (input, v) => { input.value = v; input.dispatchEvent(new Event("change", { bubbles: true })); }, other);
        await new Promise((r) => setTimeout(r, 100));
        const alchemyFocus = await focusState();
        await select(page, "skillingSkill", "all");
        const allFocus = await focusState();
        await select(page, "skillingSkill", "alchemy");
        const backFocus = await focusState();
        check("focus per skill: Alchemy keeps its own focus, All skills the shared one",
            alchemyFocus.saved.skillingFocusPerSkill === true && alchemyFocus.saved.skillingGoldBySkill?.alchemy === Number(other) && String(alchemyFocus.saved.skillingGold) === shared && /^Focus \(Alchemy\)/.test(alchemyFocus.label) && allFocus.value === shared && /^Focus \(the rest\)/.test(allFocus.label) && backFocus.value === other,
            JSON.stringify({ shared, alchemyFocus: [alchemyFocus.value, alchemyFocus.label], allFocus: [allFocus.value, allFocus.label], backFocus: backFocus.value }));
        await page.$eval('[data-setting="skillingFocusPerSkill"]', (b) => { b.checked = false; b.dispatchEvent(new Event("change", { bubbles: true })); });
        await new Promise((r) => setTimeout(r, 100));
        check("focus per skill off: the shared focus again", (await focusState()).value === shared);
    }

    // ⛓ Run chain: the panel fills the queue with the chain's items (∞), keeps the endless job last, and the inventory gets its dots.
    {
        const FA = "/items/flame_arrow";
        const HEAL = "/items/heal";
        const POLLEN = "/items/toxic_pollen";
        const RING = "/items/ring_of_rare_find";
        const inv = (itemHrid, count, level = 0) => ({ itemHrid, itemLocationHrid: "/item_locations/inventory", count, enhancementLevel: level, hash: `1::/item_locations/inventory::${itemHrid}::${level}` });
        const sendAll = async (msg) => {
            await page.evaluate(() => { window.lastType = undefined; });
            for (const socket of sockets) socket.send(JSON.stringify(msg));
            await page.waitForFunction((t) => window.lastType === t, {}, msg.type);
            await new Promise((r) => setTimeout(r, 150));
        };
        // The queue the tests above left: gone.
        await sendAll({ type: "actions_updated", endCharacterActions: Array.from({ length: 1000 }, (_, id) => ({ id, isDone: true })) });
        const reserve = { id: 9000, actionHrid: "/actions/foraging/asteroid_belt", hasMaxCount: false, isDone: false, ordinal: 0 };
        await sendAll({ type: "character_info_updated", characterInfo: { characterID: 1, actionQueueCap: 5 } });
        await sendAll({ type: "items_updated", endCharacterItems: [inv(FA, 766), inv(POLLEN, 3), inv(RING, 1, 4)] });
        await sendAll({ type: "actions_updated", endCharacterActions: [reserve] });
        await sendAll({ type: "loadouts_updated", characterLoadoutMap: { 7: { name: "Magic", useExactEnhancement: true, wearableMap: { "/item_locations/ring": `1::/item_locations/inventory::${RING}::4` } } } });
        const spec = { title: "Transmute Flame Arrow", steps: [{ itemHrid: FA, kind: "transmute", catalyst: null, catalysts: { "/items/catalyst_of_transmutation": 0.76 } }, { itemHrid: HEAL, kind: "transmute", catalyst: null }], sold: [POLLEN], count: 766 };
        await page.evaluate((json) => {
            for (const k of ["alchemyCall", "alchemyUnlimited", "alchemyTab", "moveFront", "moveAfter"]) window[k] = undefined;
            const b = document.createElement("button");
            b.dataset.action = "alchemy-chain";
            b.dataset.chain = json;
            b.id = "chain-start";
            document.querySelector(".mwia-panel .mwia-body").appendChild(b);
        }, JSON.stringify(spec));
        await page.evaluate(() => document.getElementById("chain-start").click());
        await page.waitForFunction(() => window.alchemyUnlimited === true, { timeout: 8000 }).catch(() => null);
        const started = await page.evaluate(() => ({ call: window.alchemyCall, tab: document.querySelector('.lvl [aria-selected="true"]')?.textContent, unlimited: window.alchemyUnlimited, panel: document.querySelector(".mwia-achain")?.textContent || "", aside: document.querySelector(".mwia-achain").classList.contains("mwia-hidden") && !document.querySelector(".mwia-achain-icon").classList.contains("mwia-hidden") }));
        check("⛓ the window is open: the panel steps aside to its icon (it covered the item slot)", started.aside, JSON.stringify(started.aside));
        check("⛓ Run chain: the panel, and Transmute Flame Arrow opened without a count", started.call === `1::/item_locations/inventory::${FA}::0` && started.tab === "Transmute" && started.unlimited && /⛓ Transmute Flame Arrow/.test(started.panel) && /1 to queue now/.test(started.panel) && /Asteroid Belt \(kept last\)/i.test(started.panel) && /Catalyst Of Transmutation: 50 · what you hold of the chain uses ~\d+ – \d+ short/.test(started.panel) && /🛒 \d+/.test(started.panel), JSON.stringify(started).slice(0, 600));
        // Queued behind the running endless job: one tap starts it first.
        await sendAll({ type: "actions_updated", endCharacterActions: [{ id: 9001, actionHrid: "/actions/alchemy/transmute", primaryItemHash: `1::/item_locations/inventory::${FA}::0`, hasMaxCount: false, isDone: false, ordinal: 1 }] });
        check("⛓ the job queued: the panel is back", await page.evaluate(() => !document.querySelector(".mwia-achain").classList.contains("mwia-hidden")));
        const order = await page.evaluate(() => [...document.querySelectorAll('.mwia-achain [data-achain="order"]')].map((b) => b.textContent));
        await page.evaluate(() => document.querySelector('.mwia-achain [data-achain="order"]').click());
        const moved = await page.evaluate(() => window.moveFront);
        check("⇅: the chain job goes before the running endless job, in the tap", order.length === 1 && /Start Flame Arrow before Asteroid Belt/i.test(order[0]) && moved === 9001, JSON.stringify({ order, moved }));
        // The books come, queued after the endless job: ⇅ puts it after the last chain job.
        await sendAll({ type: "items_updated", endCharacterItems: [inv(HEAL, 12)] });
        const healBtn = await page.evaluate(() => document.querySelector('.mwia-achain [data-achain="open"]')?.textContent || "");
        await sendAll({ type: "actions_updated", endCharacterActions: [{ id: 9001, actionHrid: "/actions/alchemy/transmute", primaryItemHash: `1::/item_locations/inventory::${FA}::0`, hasMaxCount: false, isDone: false, ordinal: -1 }, { id: 9002, actionHrid: "/actions/alchemy/transmute", primaryItemHash: `1::/item_locations/inventory::${HEAL}::0`, hasMaxCount: false, isDone: false, ordinal: 2 }] });
        await page.evaluate(() => document.querySelector('.mwia-achain [data-achain="order"]').click());
        const after = await page.evaluate(() => window.moveAfter);
        check("the next item to queue, then ⇅ puts the endless job last", /Transmute Heal ∞/.test(healBtn) && JSON.stringify(after) === "[9000,9002]", JSON.stringify({ healBtn, after }));
        // The inventory: 🟢 loadout gear, 🟣 chain items, 🟠 what it makes.
        await page.evaluate((items) => {
            const grid = document.createElement("div");
            grid.className = "Inventory_itemGrid__t";
            grid.innerHTML = items.map(([id, level]) => `<div class="Item_itemContainer__t"><div class="Item_item__t Item_clickable__t" data-id="${id}"><div class="Item_iconContainer__t"><svg><use href="/sprites/items.svg#${id}"></use></svg></div>${level ? `<div class="Item_enhancementLevel__t">+${level}</div>` : ""}<div class="Item_count__t">1</div></div></div>`).join("");
            document.body.appendChild(grid);
        }, [["flame_arrow", 0], ["toxic_pollen", 0], ["ring_of_rare_find", 4], ["heal", 0], ["cheese", 0]]);
        await page.waitForFunction(() => document.querySelectorAll(".Inventory_itemGrid__t .mwia-dot").length >= 4, { timeout: 5000 }).catch(() => null);
        const dots = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll(".Inventory_itemGrid__t [data-id]")].map((t) => [t.dataset.id, [...t.querySelectorAll(".mwia-dot")].map((d) => d.className.replace(/mwia-dot /, "")).join()])));
        check("inventory dots: 🟢 loadout gear, 🟣 the chain's items, 🟠 what it makes, none on the rest", dots.flame_arrow === "mwia-dot-alchemy" && dots.heal === "mwia-dot-alchemy" && dots.toxic_pollen === "mwia-dot-sell" && dots.ring_of_rare_find === "mwia-dot-keep" && dots.cheese === "", JSON.stringify(dots));
        // Ended: what you still have stays marked; the panel is gone.
        await page.evaluate(() => document.querySelector('.mwia-achain [data-achain="end"]').click());
        await sendAll({ type: "items_updated", endCharacterItems: [{ ...inv(HEAL, 0) }] });
        // The dots are drawn again a moment after the items change (slower on a busy machine).
        await page.waitForFunction(() => !document.querySelector('.Inventory_itemGrid__t [data-id="heal"] .mwia-dot'), { timeout: 5000 }).catch(() => null);
        const left = await page.evaluate(() => ({ hidden: document.querySelector(".mwia-achain").classList.contains("mwia-hidden"), fa: document.querySelector('.Inventory_itemGrid__t [data-id="flame_arrow"] .mwia-dot')?.className || "", heal: document.querySelector('.Inventory_itemGrid__t [data-id="heal"] .mwia-dot')?.className || "" }));
        check("ended: the panel goes, what you still have stays marked (none once used up)", left.hidden && /alchemy/.test(left.fa) && left.heal === "", JSON.stringify(left));
        await page.evaluate(() => document.querySelector(".Inventory_itemGrid__t")?.remove());
    }

    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
