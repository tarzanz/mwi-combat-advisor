// End-to-end check in a real Firefox: a fake game page + fake game socket,
// the built userscript injected first, then the panel is driven like a user would.
// Usage: node test/browser-test.mjs <marketplace.json> <screenshot-dir> [mwitools.user.js]
// MOBILE=1 runs it at iPhone size (390×844) with a touch screen's "(hover: none)".
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [marketFile, shotDir, mwitoolsFile] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
// The simulator repo has no level table; a synthetic one like the game's lets "Count levels" work.
clientData.levelExperienceTable ??= Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
// The game's guild trials (the simulator's data has the trial monsters, not the trials).
clientData.guildTrialDetailMap ??= {
    "/guild_combat/swarm": { hrid: "/guild_combat/swarm", name: "Trial Swarm", kind: "combat", monsterHrids: ["/monsters/trial_beetle", "/monsters/trial_dragonfly", "/monsters/trial_wasp", "/monsters/trial_firefly"], sortIndex: 5 },
    "/guild_combat/chameleon": { hrid: "/guild_combat/chameleon", name: "Trial Chameleon", kind: "combat", monsterHrids: ["/monsters/trial_chameleon"], sortIndex: 2 },
};
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");
const MOBILE = !!process.env.MOBILE;
const TOUCH_STUB = `<script>{ const real = window.matchMedia.bind(window);
  window.matchMedia = (q) => (q === "(hover: none)" ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : real(q)); }</script>`;

const server = http.createServer((req, res) => {
    if (req.url === "/") {
        res.setHeader("content-type", "text/html");
        res.end(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${MOBILE ? TOUCH_STUB : ""}<script src="/advisor.user.js"></script>${mwitoolsFile ? '<script src="/gm-shim.js"></script><script src="/mwitools.user.js"></script>' : ""}</head>
          <body style="background:#0b0e1a;color:#ddd;font-family:sans-serif"><h1>Fake game</h1>
          <script>
            const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
            const data = JSON.parse(xhr.responseText);
            window.localStorageUtil = { getInitClientData: () => data };
            const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
            ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
          </script></body></html>`);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url === "/gm-shim.js") {
        // Minimal stand-ins for the userscript-manager functions the Shopping List script uses.
        res.setHeader("content-type", "text/javascript");
        res.end(`(() => {
          const get = (k, d) => { const v = localStorage.getItem("gm:" + k); return v === null ? d : JSON.parse(v); };
          const set = (k, v) => localStorage.setItem("gm:" + k, JSON.stringify(v));
          const list = () => Object.keys(localStorage).filter((k) => k.startsWith("gm:")).map((k) => k.slice(3));
          Object.assign(window, {
            GM_getValue: get, GM_setValue: set, GM_listValues: list,
            GM_deleteValue: (k) => localStorage.removeItem("gm:" + k),
            GM_getValues: (keys) => Object.fromEntries((Array.isArray(keys) ? keys : Object.keys(keys)).map((k) => [k, get(k, Array.isArray(keys) ? undefined : keys[k])])),
            GM_setValues: (o) => Object.entries(o).forEach(([k, v]) => set(k, v)),
            GM_deleteValues: (ks) => ks.forEach((k) => localStorage.removeItem("gm:" + k)),
            GM_addValueChangeListener: () => 0, GM_notification: () => {},
            GM_info: { script: { name: "MWITools", version: "test" }, scriptHandler: "Violentmonkey" },
            GM_addStyle: (css) => { const s = document.createElement("style"); s.textContent = css; (document.head || document.documentElement).appendChild(s); return s; },
            GM_xmlhttpRequest: (o) => { fetch(o.url).then((r) => r.text()).then((t) => o.onload?.({ status: 200, responseText: t, response: t })).catch((e) => o.onerror?.(e)); },
            unsafeWindow: window,
          });
          window.GM = { xmlHttpRequest: (o) => new Promise((res) => window.GM_xmlhttpRequest({ ...o, onload: (r) => { o.onload?.(r); res(r); } })) };
        })();`);
    } else if (req.url === "/mwitools.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(readFileSync(mwitoolsFile));
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(readFileSync(marketFile));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
const wss = new WebSocketServer({ server });
let gameSocket = null;
wss.on("connection", (socket) => {
    gameSocket = socket;
    socket.send(JSON.stringify(fixtureCharacter()));
    // A later equipment change, to check incremental updates are applied.
    setTimeout(() => socket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [{ hash: "h7", itemHrid: "/items/linen_gloves", itemLocationHrid: "/item_locations/hands", enhancementLevel: 0, count: 1 }] })), 300);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;
if (process.env.SERVE_ONLY) {
    console.log(url);
    await new Promise(() => {}); // keep serving for manual debugging
}

let failures = 0;
const document_has_progress = (text) => /Testing upgrades|Simulating zones/.test(text);
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error" && !/favicon/.test(m.location()?.url || "")) errors.push(m.text() + " " + (m.location()?.url || "")); });
    page.on("console", (m) => { if (/\[MWI Advisor\] guild/.test(m.text())) console.log("   page: " + m.text()); });
    await page.setViewport(MOBILE ? { width: 390, height: 844 } : { width: 1300, height: 1000 });
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "items_updated", { timeout: 10000 });
    check("game still receives its messages through the hook", true);

    if (mwitoolsFile) {
        // MWITools shows a one-time welcome overlay over the whole page; a real player has dismissed it long ago.
        await page.waitForSelector(".mwi-performance-backdrop", { timeout: 15000 }).catch(() => {});
        await page.evaluate(() => document.querySelector(".mwi-performance-backdrop")?.parentElement?.remove());
    }
    if (MOBILE) {
        // Dragging the launcher moves it and must not open the panel.
        const before = await page.$eval(".mwia-launcher", (n) => n.getBoundingClientRect().toJSON());
        await page.mouse.move(before.x + 10, before.y + 10);
        await page.mouse.down();
        await page.mouse.move(before.x - 60, before.y - 200, { steps: 6 });
        await page.mouse.up();
        const after = await page.$eval(".mwia-launcher", (n) => n.getBoundingClientRect().toJSON());
        const opened = await page.$eval(".mwia-panel", (n) => !n.classList.contains("mwia-hidden"));
        const saved = await page.evaluate(() => localStorage.getItem("mwia-launcher-pos"));
        check("launcher can be dragged without opening the panel", Math.abs(after.y - (before.y - 210)) < 3 && !opened && !!saved, `${before.y} → ${after.y}, opened ${opened}`);
    }
    const launcher = await page.$eval(".mwia-launcher", (n) => n.getBoundingClientRect().toJSON());
    check("launcher is a small round button, still easy to tap", launcher.width >= 36 && launcher.width <= 44 && launcher.height === launcher.width, `${launcher.width}×${launcher.height}`);
    await page.click(".mwia-launcher");
    // 🏠 It opens on the start page: every panel a tile, the tabs icons only.
    await page.waitForSelector(".mwia-panel:not(.mwia-hidden) .mwia-home-tile", { timeout: 10000 });
    const home = await page.evaluate(() => ({
        tiles: [...document.querySelectorAll(".mwia-home-tile")].map((t) => t.dataset.tab),
        tabs: [...document.querySelectorAll(".mwia-tab")].map((t) => t.textContent.trim()),
        active: document.querySelector(".mwia-tab.mwia-active")?.dataset.tab,
    }));
    check("🏠 opens on the start page: a tile for every panel, the tabs icons only", home.active === "home" && home.tiles.length === 14 && home.tabs.length === 15 && home.tabs.every((t) => t.length <= 3), JSON.stringify(home));
    const iphone = page.viewport();
    await page.setViewport({ width: 390, height: 660 });
    await new Promise((r) => setTimeout(r, 300));
    const fits = await page.evaluate(() => {
        const body = document.querySelector(".mwia-body");
        const tabs = document.querySelector(".mwia-tabs");
        return { body: body.scrollHeight - body.clientHeight, tabs: tabs.scrollWidth - tabs.clientWidth };
    });
    if (MOBILE) check("🏠 on an iPhone (390×660): every tile and tab without scrolling", fits.body <= 1 && fits.tabs <= 1, JSON.stringify(fits));
    await page.screenshot({ path: path.join(shotDir, "00-home.png") });
    await page.setViewport(iphone);
    await page.click('.mwia-home-tile[data-tab="overview"]');
    await page.waitForFunction(() => document.querySelector(".mwia-tab.mwia-active")?.dataset.tab === "overview", { timeout: 5000 });
    check("🏠 a tile opens its panel", true);
    await page.waitForSelector(".mwia-panel:not(.mwia-hidden) .mwia-grid", { timeout: 10000 });
    if (MOBILE) {
        const fit = await page.evaluate(() => {
            const box = document.querySelector(".mwia-panel").getBoundingClientRect();
            return { left: box.left, right: box.right, top: box.top, bottom: box.bottom, w: innerWidth, h: innerHeight, scroll: document.documentElement.scrollWidth };
        });
        check("phone: panel fills the screen without sideways scrolling", fit.left === 0 && fit.top === 0 && fit.right === fit.w && fit.bottom === fit.h && fit.scroll <= fit.w, JSON.stringify(fit));
    }
    const overview = await page.$eval(".mwia-body", (n) => n.innerText);
    check("overview shows levels", /Magic\s+21/.test(overview));
    check("overview reflects items_updated (Linen Gloves on hands)", /Hands\s+Linen Gloves/.test(overview));
    check("overview has tips", /Tips for your character/.test(overview));
    check("overview shows the total level and the next pouch", /Total level \d+/.test(overview) && /unlocks the Medium Pouch|unlocks the \w+ Pouch/.test(overview), overview.split("\n").find((l) => /levels to/.test(l)));
    check("overview suggests training an untrained style", /Ranged is only level 1/.test(overview));
    await page.screenshot({ path: path.join(shotDir, "1-overview.png") });

    await page.click('[data-tab="zones"]');
    await page.select('[data-setting="accuracy"]', "fast");
    await page.click('[data-action="zones"]');
    await page.waitForSelector(".mwia-reco", { timeout: 120000 });
    const zones = await page.$eval(".mwia-body", (n) => n.innerText);
    check("zone recommendation shown", /Recommendation:/.test(zones), zones.split("\n").find((l) => l.startsWith("Recommendation")));
    await page.screenshot({ path: path.join(shotDir, "2-zones.png") });
    if (MOBILE) {
        const card = await page.$eval(".mwia-wide tbody tr", (row) => ({
            display: getComputedStyle(row).display,
            title: row.querySelector(".mwia-card-title")?.textContent.trim(),
            labels: [...row.cells].map((c) => c.dataset.label),
        }));
        check("phone: zone table shows cards with labels", card.display === "grid" && !!card.title && card.labels.includes("Profit/day"), JSON.stringify(card));
        await page.click(".mwia-wide span[title]");
        const tipText = await page.$eval(".mwia-tip-pop", (n) => n.textContent).catch(() => null);
        check("phone: tapping a hint shows its text", !!tipText && tipText.length > 5, tipText);
        await page.screenshot({ path: path.join(shotDir, "2b-zones-tip.png") });
        await page.mouse.click(200, 300);
        check("phone: next tap hides the hint", !(await page.$(".mwia-tip-pop")));
    }

    await page.click('[data-tab="upgrades"]');
    await page.$eval('[data-setting="budget"]', (n) => { n.focus(); n.select(); });
    await page.keyboard.type("1,5M");
    await page.keyboard.press("Tab");
    const budgetShown = await page.$eval('[data-setting="budget"]', (n) => n.value);
    const budgetSaved = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-settings")).budget);
    check("budget accepts 1,5M", budgetShown === "1.5M" && budgetSaved === 1500000, `${budgetShown} / ${budgetSaved}`);
    const t0 = Date.now();
    await page.click('[data-action="upgrades"]');
    await page.waitForFunction(() => document.querySelector(".mwia-body")?.innerText.includes("Recommended shopping list") && !document.querySelector(".mwia-progress"), { timeout: 300000 });
    const upgrades = await page.$eval(".mwia-body", (n) => n.innerText);
    console.log(`upgrade analysis took ${((Date.now() - t0) / 1000).toFixed(1)} s in the browser`);
    check("shopping list rendered", /Total one-time cost/.test(upgrades));
    check("combined effect verified", /Everything combined/.test(upgrades));
    // The same analysis again comes from the runs kept in the browser (IndexedDB).
    const firstTook = Date.now() - t0;
    const tAgain = Date.now();
    await page.click('[data-action="upgrades"]');
    await page.waitForFunction(() => document.querySelector(".mwia-body")?.innerText.includes("Recommended shopping list") && !document.querySelector(".mwia-progress"), { timeout: 300000 });
    const againTook = Date.now() - tAgain;
    const again = await page.$eval(".mwia-body", (n) => n.innerText);
    const listOf = (text) => text.slice(text.indexOf("Recommended shopping list"), text.indexOf("Total one-time cost"));
    check("analysing again is quick and gives the same list", againTook < firstTook / 3 && listOf(again) === listOf(upgrades), `${(firstTook / 1000).toFixed(1)} s, then ${(againTook / 1000).toFixed(1)} s`);
    check("the old localStorage cache is gone", await page.evaluate(() => localStorage.getItem("mwia-sim-cache") === null));
    // The plan's drinks and food are kept per zone for the game's combat window.
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-combat-setups") || "{}"));
    const savedZone = Object.values(saved)[0];
    const planDrink = /Drink (.+?) (in an empty slot|instead of)/.exec(upgrades)?.[1];
    check("plan's drinks and food saved for the combat window", savedZone && (!planDrink || savedZone.drinks.some((h) => clientData.itemDetailMap[h]?.name === planDrink)) && savedZone.food.includes("/items/donut") && savedZone.perHour["/items/donut"] > 0 && savedZone.encountersPerHour > 0,
        JSON.stringify(saved).slice(0, 300) + " plan drink " + planDrink);
    check("owned gloves not suggested again", !/Linen Gloves[^\n]*you own it/.test(upgrades));
    // On a phone the column names are card labels (CSS), not text.
    const headers = MOBILE ? await page.$$eval(".mwia-wide td", (cells) => cells.map((c) => c.dataset.label).join("|")) : upgrades;
    check("coin rates shown per day", /profit [^\n]*\/day/.test(upgrades) && /Extra cost\/day/.test(headers));
    check("confidence column shown", /Sure/.test(upgrades) && /\d+%/.test(upgrades));
    check("enhanced gear listed", /\+\d+\s/.test(upgrades.slice(upgrades.indexOf("Equipment\n"))));
    const headings = await page.$$eval(".mwia-body h3", (hs) => hs.map((h) => h.textContent));
    check("house rooms tested", headings.includes("House") && /(Mystical Study|Armory|Library|Gym|Dojo|Archery Range|Dining Room)\s+lvl 0 → 1/.test(upgrades));
    check("more skill levels shown with the time to get there", /More levels \(not for sale\)/.test(upgrades) && /Magic\s+21 → 26/.test(upgrades) && /\d+(\.\d)? (h|days|min)/.test(upgrades.slice(upgrades.indexOf("More levels"))));
    check("ability order section", /Ability order/.test(upgrades));
    check("triggers section", /\nTriggers\n/.test(upgrades), upgrades.slice(upgrades.indexOf("\nTriggers\n"), upgrades.indexOf("\nTriggers\n") + 200));
    check("what you take off is kept, not sold", !/selling your/.test(upgrades) && !/\*/.test(upgrades.slice(upgrades.indexOf("Equipment\n"), upgrades.indexOf("Abilities\n"))));
    check("gear you can enhance yourself is offered", /🔨 enhance yourself/.test(upgrades) || /enhance it to \+\d+ yourself/.test(upgrades));
    console.log(upgrades.slice(upgrades.indexOf("Zone:"), upgrades.indexOf("Equipment\n")));
    await page.screenshot({ path: path.join(shotDir, "3-upgrades.png"), fullPage: false });
    await page.evaluate(() => [...document.querySelectorAll(".mwia-body h3")].find((h) => h.textContent === "Ability order")?.scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, "3b-house-levels.png"), fullPage: false });
    // On a phone's cards an item's +level stands right after its name, in the title and in Replaces.
    if (!MOBILE) await page.setViewport({ width: 390, height: 844 });
    const plus = await page.$$eval(".mwia-wide td .mwia-enh", (spans) => spans.filter((s) => s.offsetParent).map((s) => {
        const range = document.createRange();
        range.selectNodeContents(s.previousSibling);
        const name = [...range.getClientRects()].filter((r) => r.width > 1).pop();
        const at = s.getBoundingClientRect();
        const sameLine = Math.abs(at.top - name.top) < 6;
        return { title: !!s.closest(".mwia-card-title"), text: s.parentElement.textContent.trim().slice(0, 40), ok: !sameLine || at.left - name.right < 12 };
    }));
    check("phone: the +level stands next to the item's name", plus.some((p) => p.title) && plus.every((p) => p.ok), JSON.stringify(plus.filter((p) => !p.ok).slice(0, 4)) + " of " + plus.length);
    await page.evaluate(() => document.querySelector(".mwia-card-title .mwia-enh")?.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: path.join(shotDir, "3c-cards-phone.png") });
    if (!MOBILE) await page.setViewport({ width: 1300, height: 1000 });
    if (MOBILE) {
        const overflow = await page.$eval(".mwia-body", (n) => ({ scroll: n.scrollWidth, client: n.clientWidth }));
        check("phone: upgrade tables fit the width", overflow.scroll <= overflow.client + 1, JSON.stringify(overflow));
    }
    await page.$eval(".mwia-body", (n) => n.scrollTo(0, 99999));
    await page.screenshot({ path: path.join(shotDir, "4-upgrades-tables.png") });
    // XP–Gold slider: re-rates instantly without simulating again.
    const setFocus = (v) => page.$eval('[data-setting="goldWeight"]', (n, value) => { n.value = String(value); n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); }, v);
    await setFocus(100);
    const goldText = await page.$eval(".mwia-body", (n) => n.innerText);
    check("slider at gold re-rates the list without a new run", /Gold only/.test(goldText) && /profit\/day/.test(goldText.slice(goldText.indexOf("Recommended shopping list"))) && !document_has_progress(goldText));
    check("gold focus: plan has no costly XP drink", !/Drink Wisdom Coffee/.test(goldText));
    await setFocus(50);
    check("mixed focus label", /50% XP · 50% gold/.test(await page.$eval(".mwia-focus-text", (n) => n.textContent)));
    await page.screenshot({ path: path.join(shotDir, "6-focus.png") });
    await setFocus(0);
    await page.click('[data-tab="zones"]');
    check("zones tab has the slider and profit column", await page.$eval(".mwia-body", (n) => !!n.querySelector('[data-setting="goldWeight"]') && (/Match/.test(n.innerText) || !!n.querySelector('td[data-label="Match"]'))));
    await page.click('[data-tab="upgrades"]');

    // Count levels: re-rates without a new run, labels in levels.
    await page.$eval('[data-setting="countLevels"]', (n) => { n.checked = true; n.dispatchEvent(new Event("change", { bubbles: true })); });
    const levelText = await page.$eval(".mwia-body", (n) => n.innerText);
    const levelLine = levelText.split("\n").find((l) => l.startsWith("Zone:")) || "";
    check("count levels re-rates in levels/day without a new run", /Now: \d+\.\d\d Levels\/day/.test(levelLine) && !document_has_progress(levelText), levelLine);
    await page.$eval('[data-setting="countLevels"]', (n) => { n.checked = false; n.dispatchEvent(new Event("change", { bubbles: true })); });

    if (mwitoolsFile) {
        const ready = await page.waitForFunction(() => window.MWITools?.shopping?.ready, { timeout: 30000 }).then(() => true).catch(() => false);
        check("MWITools shopping API present and ready", ready, await page.evaluate(() => JSON.stringify({ api: !!window.MWITools?.shopping, ready: window.MWITools?.shopping?.ready })));
        const buttons = await page.$$eval(".mwia-plan .mwia-cart-btn", (b) => b.map((x) => x.title));
        check("cart buttons shown", buttons.length > 0, buttons[0]);
        await page.click(".mwia-plan .mwia-cart-btn");
        await page.waitForFunction(() => /Shopping cart: /.test(document.querySelector(".mwia-notice")?.textContent || ""), { timeout: 15000 });
        const notice1 = await page.$eval(".mwia-notice", (n) => n.textContent);
        await page.click('.mwia-body p .mwia-cart-btn');
        await page.waitForFunction((prev) => { const t = document.querySelector(".mwia-notice")?.textContent || ""; return t !== prev && /Shopping cart: /.test(t); }, { timeout: 15000 }, notice1);
        const notice2 = await page.$eval(".mwia-notice", (n) => n.textContent);
        // An enhanced item from the equipment table.
        const enhancedBtn = await page.$$eval(".mwia-wide .mwia-cart-btn", (b) => b.findIndex((x) => / \+\d+/.test(x.title)));
        if (enhancedBtn >= 0) {
            await page.evaluate((i) => document.querySelectorAll(".mwia-wide .mwia-cart-btn")[i].click(), enhancedBtn);
            await page.waitForFunction((prev) => (document.querySelector(".mwia-notice")?.textContent || "") !== prev, { timeout: 15000 }, notice2);
        }
        const notice3 = await page.$eval(".mwia-notice", (n) => n.textContent);
        console.log("   " + [notice1, notice2, notice3].join("\n   "));
        const cart = await page.evaluate(() => window.MWITools.shopping.getCartItems().map((i) => `${i.itemHrid}+${i.enhancementLevel}:${i.quantity}`));
        console.log("   cart: " + cart.join(", "));
        check("pouch in cart once with quantity 1", cart.filter((c) => c.startsWith("/items/small_pouch+")).length === 1 && cart.includes("/items/small_pouch+0:1"));
        check("mana food for a day in cart", cart.some((c) => /^\/items\/[a-z_]*(gummy|yogurt)\+0:\d{2,}$/.test(c)));
        check("enhanced item keeps its level", enhancedBtn < 0 || cart.some((c) => /\+[1-9]\d*:1$/.test(c)));
        await page.screenshot({ path: path.join(shotDir, "5-cart.png") });
    } else {
        // Without MWITools the advisor's own 🛒 cart takes it (since v0.98.0): cart-browser-test checks that.
    }
    // Abilities & triggers only: no gear, house rooms or consumables, and a good deal quicker.
    const t1 = Date.now();
    await page.click('[data-action="upgrades-abilities"]');
    await page.waitForFunction(() => document.querySelector(".mwia-body")?.innerText.includes("Only abilities and triggers were tested") && !document.querySelector(".mwia-progress"), { timeout: 300000 });
    const abilitiesOnly = await page.$eval(".mwia-body", (n) => n.innerText);
    const onlyHeadings = await page.$$eval(".mwia-body h3", (hs) => hs.map((h) => h.textContent));
    console.log(`abilities & triggers took ${((Date.now() - t1) / 1000).toFixed(1)} s in the browser`);
    check("abilities & triggers only: abilities, order and triggers, no gear or food", ["Abilities", "Ability order", "Triggers"].every((h) => onlyHeadings.includes(h)) && !["Equipment", "House", "Food", "Drinks"].some((h) => onlyHeadings.includes(h)), onlyHeadings.join(", "));
    check("abilities & triggers only: nothing to buy but abilities", !/Buy [^\n]* in (Head|Body|Legs|Feet|Hands|Weapon|Pouch)/.test(abilitiesOnly));
    await page.evaluate(() => [...document.querySelectorAll(".mwia-body h3")].find((h) => h.textContent === "Triggers")?.scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, "4b-triggers.png") });
    // Reading the game's trigger window: says so when none is open, else lists its parts (nothing is changed).
    await page.click('[data-action="trigger-window"]');
    check("trigger window: none open is said", /No Combat Triggers window is open/.test(await page.$eval(".mwia-notice", (n) => n.textContent)));
    await page.evaluate(() => {
        const box = document.createElement("div");
        box.className = "Modal_modal__x";
        box.innerHTML = `<div class="CombatTriggersSetting_title">Combat Triggers</div>
          <div class="CombatTriggersSetting_condition"><select class="CombatTriggerSelect_a"><option value="/combat_trigger_dependencies/all_enemies">Enemies' Total</option></select>
          <select><option value="/combat_trigger_conditions/number_of_active_units"># of Active Units</option></select>
          <select><option value="/combat_trigger_comparators/greater_than_equal">&gt;=</option></select><input type="number" value="3"><button>🗑</button></div>
          <button>+ Condition</button><button>Reset Default</button><button>Save</button>`;
        document.body.appendChild(box);
    });
    // A bar in the window itself reads it (a tap on the 🧭 panel would close the game's window).
    await page.waitForSelector(".Modal_modal__x .mwia-trig-bar .mwia-trig-read", { timeout: 3000 });
    // Without the game's React behind it the bar can't tell whose window it is, and offers no ▶ Fill in.
    check("trigger window: says when it can't tell whose window it is", /Can't tell which ability or food/.test(await page.$eval(".mwia-trig-line", (n) => n.textContent)) && !(await page.$(".mwia-trig-fill")));
    await page.click(".Modal_modal__x .mwia-trig-read");
    await page.waitForFunction(() => /trigger window: div/.test(document.querySelector(".mwia-notice")?.textContent || ""), { timeout: 5000 });
    const barStatus = await page.$eval(".mwia-trig-status", (n) => n.textContent);
    check("trigger window: a bar inside it reads it and says where the text is", /Copied|Not copied/.test(barStatus), barStatus);
    const report = await page.$eval(".mwia-notice", (n) => n.textContent);
    check("trigger window: its dropdowns, value and buttons are read", /trigger window: div\.CombatTriggersSetting_title/.test(report) && /options: \/combat_trigger_dependencies\/all_enemies=Enemies' Total/.test(report) && /input \(type=number value=3/.test(report) && /"Save"/.test(report), report.slice(0, 400));
    await page.evaluate(() => document.querySelector(".Modal_modal__x").remove());
    // Fight as Ranged: a bow or crossbow is put first on the shopping list, zones are simulated with it.
    await page.click('[data-tab="zones"]');
    await page.select('[data-setting="combatStyle"]', "ranged");
    await page.click('[data-action="zones"]');
    await page.waitForSelector(".mwia-reco", { timeout: 120000 });
    const rangedZones = await page.$eval(".mwia-body", (n) => n.innerText);
    check("ranged: zones simulated with a ranged weapon", /Simulated with (Wooden|Birch|Cedar) (Bow|Crossbow)/.test(rangedZones), rangedZones.split("\n").find((l) => l.startsWith("Simulated with")));
    await page.click('[data-tab="upgrades"]');
    await page.click('[data-action="upgrades"]');
    await page.waitForFunction(() => document.querySelector(".mwia-body")?.innerText.includes("Recommended shopping list") && !document.querySelector(".mwia-progress"), { timeout: 300000 });
    const rangedUpgrades = await page.$eval(".mwia-body", (n) => n.innerText);
    check("ranged: the plan has a weapon for the style (the starter, or a better one in its place)", /Buy a (Wooden|Birch|Cedar) (Bow|Crossbow) and enhance it|(Buy|Equip) (Wooden|Birch|Cedar) (Bow|Crossbow)[^\n]*to fight as Ranged|Buy (Wooden|Birch|Cedar) (Bow|Crossbow)[^\n]* in (Weapon|Two-hand)/.test(rangedUpgrades),
        rangedUpgrades.slice(rangedUpgrades.indexOf("Recommended shopping list"), rangedUpgrades.indexOf("Recommended shopping list") + 300));
    check("ranged: a better bow replaces the staff you wear, not the starter", !/replaces Wooden (Bow|Crossbow)/.test(rangedUpgrades));
    await page.screenshot({ path: path.join(shotDir, "7-ranged.png") });
    // The combat page's food and drink slots: red for what the analysis doesn't use, green in the picker for what it does.
    {
        const setups = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-combat-setups") || "{}"));
        const fighting = fixtureCharacter().characterActions[0].actionHrid;
        const setup = setups[fighting] || Object.values(setups).sort((a, b) => b.at - a.at)[0];
        const right = [...setup.drinks, ...setup.food].filter(Boolean);
        const wrongFood = Object.values(clientData.itemDetailMap).find((i) => i.categoryHrid === "/item_categories/food" && !right.includes(i.hrid)).hrid;
        const icon = (hrid) => `<svg><use href="#${hrid.split("/").pop()}"></use></svg>`; // no sprite file to load
        await page.evaluate((html) => {
            document.querySelector(".mwia-panel").classList.add("mwia-hidden");
            document.body.insertAdjacentHTML("beforeend", html);
        }, `<div id="combatpage"><div class="title"><span>Combat</span> <span>?</span></div>
            <div class="consumables"><div class="label">Consumables</div><div class="row" style="display:flex;gap:4px">
            <div class="slot" style="width:60px;height:60px">${icon("/items/donut")}<span>300</span></div><div class="slot" style="width:60px;height:60px">${icon(wrongFood)}</div></div></div></div>`);
        await new Promise((r) => setTimeout(r, 900));
        const marks = await page.$$eval("#combatpage .slot", (list) => list.map((n) => n.dataset.mwiaTea || ""));
        check("combat slots: food the advice doesn't use glows red, the advised one doesn't", marks[0] === (right.includes("/items/donut") ? "" : "wrong") && marks[1] === "wrong", `${JSON.stringify(marks)} for ${right}`);
        const choices = [...new Set([...right, wrongFood, "/items/apple_gummy"])];
        await page.evaluate((html) => document.body.insertAdjacentHTML("beforeend", html),
            `<div class="ItemSelector_menu__x" id="cpicker"><div class="ItemSelector_itemList__y">${choices.map((hrid) => `<div class="ItemSelector_itemContainer__z" data-hrid="${hrid}">${icon(hrid)}</div>`).join("")}</div></div>`);
        await new Promise((r) => setTimeout(r, 900));
        const green = await page.$$eval("#cpicker [data-mwia-tea=right]", (list) => list.map((n) => n.dataset.hrid));
        const expected = right.filter((hrid) => hrid !== "/items/donut");
        check("combat picker: the advised drinks and food not in a slot glow green", JSON.stringify(green.sort()) === JSON.stringify([...expected].sort()), `${green} vs ${expected}`);
        await page.screenshot({ path: path.join(shotDir, "7b-combat-slots.png") });
        await page.evaluate(() => { document.getElementById("cpicker").remove(); document.getElementById("combatpage").remove(); document.querySelector(".mwia-panel").classList.remove("mwia-hidden"); });
    }
    // A saved combat loadout: the combat tabs work from it, "Equipped now" goes back to what you wear.
    await page.select('[data-setting="combatStyle"]', "current");
    const at = (type) => "/item_locations/" + type;
    gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: {
        4: { name: "Mage kit", actionTypeHrid: "/action_types/combat", isDefault: true, ordinal: 0,
            wearableMap: { [at("main_hand")]: `1::${at("main_hand")}::/items/birch_water_staff::0`, [at("head")]: `1::${at("head")}::/items/cheese_helmet::0`, [at("ring")]: `1::${at("ring")}::/items/ring_of_regeneration::0` },
            foodItemHrids: ["/items/donut"], drinkItemHrids: [], abilityMap: { 1: "/abilities/water_strike" } },
    } }));
    await page.click('[data-tab="overview"]');
    await page.waitForFunction(() => document.querySelector('.mwia-body [data-setting="combatGear"]'), { timeout: 5000 });
    const withLoadout = await page.$eval(".mwia-body", (n) => n.innerText);
    check("loadout: the overview works from the default combat loadout", /Working from your loadout Mage kit/.test(withLoadout) && /Body\s+empty/.test(withLoadout) && /Head\s+Cheese Helmet/.test(withLoadout), withLoadout.slice(0, 400));
    check("loadout: gear it names that you don't have is flagged", /Not in your inventory[^\n]*Ring of Regeneration/i.test(withLoadout));
    await page.screenshot({ path: path.join(shotDir, "8-loadout.png") });
    await page.click('[data-tab="zones"]');
    await page.click('[data-action="zones"]');
    await page.waitForSelector(".mwia-reco", { timeout: 120000 });
    check("loadout: zones are simulated with it", /Working from your loadout Mage kit/.test(await page.$eval(".mwia-body", (n) => n.innerText)));
    await page.click('[data-tab="overview"]');
    await page.select('[data-setting="combatGear"]', "equipped");
    const worn = await page.$eval(".mwia-body", (n) => n.innerText);
    check("loadout: Equipped now shows what you wear", !/Working from your loadout/.test(worn) && /Body\s+Cotton Robe Top/.test(worn));
    // 🩹 Healer: you with teammates (copies of you in a loadout), ranked by the HP you heal into the party.
    await page.click('[data-tab="upgrades"]');
    await page.select('[data-setting="role"]', "healer");
    await page.waitForSelector('[data-setting="healerMates"]', { timeout: 5000 });
    check("healer: teammates and their loadout to pick, no XP/gold focus", !!(await page.$('[data-setting="healerMatesGear"]')) && !(await page.$('[data-setting="goldWeight"]')));
    await page.select('[data-setting="healerMates"]', "2");
    await page.select('[data-setting="zone"]', "/actions/combat/smelly_planet#0");
    await page.select('[data-setting="accuracy"]', "fast");
    await page.click('[data-action="upgrades-abilities"]');
    await page.waitForFunction(() => /Now you heal|Your loadout heals nothing/.test(document.querySelector(".mwia-body")?.innerText || "") && !document.querySelector(".mwia-progress"), { timeout: 600000 });
    const healerText = await page.$eval(".mwia-body", (n) => n.innerText);
    check("healer: the party's zone, your healing, the party's XP and deaths", /with 2 teammates\. Now you heal [\d,]+ HP\/h into the party/.test(healerText) && /party gets [\d.,kMB]+ XP\/day in all/.test(healerText), healerText.slice(healerText.indexOf("Zone:"), healerText.indexOf("Zone:") + 300));
    // The test mage (Intelligence 17) can't read a party heal (Quick Aid needs 20); Minor Heal heals only you – not counted.
    const healerList = healerText.slice(healerText.indexOf("Recommended shopping list"), healerText.indexOf("Abilities\n"));
    check("healer: a loadout that heals nothing is told so; a heal on yourself isn't advised", /heals nothing yet/.test(healerText) && !/Minor Heal/.test(healerList), healerList.slice(0, 300));
    await page.screenshot({ path: path.join(shotDir, "9-healer.png") });
    await page.select('[data-setting="role"]', "damage");
    check("healer: back to damage, the focus returns", !!(await page.$('[data-setting="goldWeight"]')) && !(await page.$('[data-setting="healerMates"]')));
    // 🏰 Guild trials: where to sign up (from the sign-ups the game sent), the running tier, the cheapest credits.
    const week = "2026-12-11T00:00:00Z";
    const member = (id, trial) => ({ characterID: id, status: "joined", signedUpSkillingTrialHrid: trial, signupWeekStartAt: week });
    gameSocket.send(JSON.stringify({ type: "guild_updated", guild: { id: 9, currentWeekStartAt: week, currentTrialsData: "{}" }, guildWeeklyTrialSet: { skillHrids: ["/guild_skilling/foraging", "/guild_skilling/milking"], combatHrids: [] }, guildBuildingLevelMap: {} }));
    gameSocket.send(JSON.stringify({ type: "guild_characters_updated", guildCharacterMap: { 2: member(2, "/guild_skilling/foraging"), 3: member(3, "/guild_skilling/foraging"), 4: member(4, "/guild_skilling/milking") },
        guildSharableCharacterMap: { 2: { name: "A" }, 3: { name: "B" }, 4: { name: "C" } }, guildTrialSignupLevelMap: { 2: { skillingTrialLevel: 30 }, 3: { skillingTrialLevel: 30 }, 4: { skillingTrialLevel: 30 } } }));
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<div id="guildpanel"><div class="GuildPanel_trialsTab__a"><div class="GuildPanel_trialsInfo__b">Each character can sign up…</div></div><div class="GuildPanel_shopTab__c"></div></div>'));
    await page.waitForFunction(() => /Sign up for/.test(document.querySelector(".mwia-guild-trials")?.textContent || ""), { timeout: 10000 });
    const guildShort = await page.$eval(".mwia-guild-trials", (n) => n.innerText);
    await page.evaluate(() => (document.querySelector(".mwia-guild-trials details").open = true));
    const guildText = await page.$eval(".mwia-guild-trials", (n) => n.innerText);
    check("guild: one line with where to sign up, both trials' points without and with you on a tap", /Sign up for (Foraging|Milking): \+\d+ points/.test(guildShort) && !/Others/.test(guildShort) && /Foraging/.test(guildText) && /Milking/.test(guildText) && /Others/.test(guildText), guildText.slice(0, 400));
    // 👥 The guild's plan: B, signed up for foraging, is a far better milker (the 📚 library's levels) – moved there.
    gameSocket.send(JSON.stringify({ type: "profile_shared", profile: { sharableCharacter: { name: "B" }, characterSkills: [{ skillHrid: "/skills/milking", level: 95 }, { skillHrid: "/skills/foraging", level: 12 }, { skillHrid: "/skills/melee", level: 20 }], wearableItemMap: {}, equippedAbilities: [] } }));
    await new Promise((r) => setTimeout(r, 1500));
    await page.evaluate(() => { document.querySelector(".mwia-guild-trials details").open = true; document.querySelector(".mwia-guild-plan")?.click(); });
    await page.waitForFunction(() => /👥 Guild:/.test(document.querySelector(".mwia-guild-trials")?.textContent || ""), { timeout: 20000 });
    const planText = await page.$eval(".mwia-guild-trials", (n) => n.innerText);
    check("👥 guild plan: B moved from foraging to milking, the guild's points before and after", /B: Foraging → Milking \+\d+/.test(planText) && /👥 Guild: \d+ → \d+ points with 1 move/.test(planText), planText.slice(planText.indexOf("👥"), planText.indexOf("👥") + 300));
    gameSocket.send(JSON.stringify({ type: "new_guild_skilling", trialHrid: "/guild_skilling/foraging", tier: 1, currentWorkValue: 0, participantIds: [2, 3], successRate: 0.5, progressPerAction: 50, doubleProgressChance: 0, actionTimeMs: 5000 }));
    await new Promise((r) => setTimeout(r, 1500));
    gameSocket.send(JSON.stringify({ type: "guild_skilling_updated", trialHrid: "/guild_skilling/foraging", tier: 1, currentWorkValue: 3000, participantIds: [2, 3], successRate: 0.5, progressPerAction: 50, doubleProgressChance: 0, actionTimeMs: 5000 }));
    await page.waitForFunction(() => /next tier in/.test(document.querySelector(".mwia-guild-trials")?.textContent || ""), { timeout: 10000 });
    check("guild: the running tier with its end at the pace seen", /Foraging tier 1/.test(await page.$eval(".mwia-guild-trials", (n) => n.innerText)));
    await page.waitForFunction(() => /Cheapest credits/.test(document.querySelector(".mwia-guild-shop")?.textContent || ""), { timeout: 15000 });
    await page.evaluate(() => document.querySelectorAll(".mwia-guild-shop details").forEach((d) => (d.open = true)));
    const shopText = await page.$eval(".mwia-guild-shop", (n) => n.innerText);
    check("guild shop: one line a colour – the cheapest item and its coins a credit", /Green: \S.* [\d.,]+k?/.test(shopText) && /White: /.test(shopText), shopText.slice(0, 400));
    // The shrine buff tiles: the coins under the one the guild's shrine lets you raise, nothing under the rest.
    gameSocket.send(JSON.stringify({ type: "guild_updated", guild: { id: 9, currentWeekStartAt: week, currentTrialsData: "{}" }, guildWeeklyTrialSet: { skillHrids: ["/guild_skilling/foraging", "/guild_skilling/milking"], combatHrids: [] }, guildBuildingLevelMap: { "/guild_shrines/scholar": 1 } }));
    const shrineData = await page.evaluate(() => ({ has: !!document.querySelector(".mwia-guild-shop") }));
    const tile = (name, domain) => `<div class="GuildPanel_guildTile__t"><div class="GuildPanel_tileName__n">${name}</div><div class="GuildPanel_tileIcon__i"></div><div class="GuildPanel_tileBottom__b">${domain}<div>Lv. 0 / ${name.includes("Scholar") ? 1 : 0}</div></div></div>`;
    await page.evaluate((html) => document.querySelector(".GuildPanel_shopTab__c").insertAdjacentHTML("beforeend", html), tile("Shrine of Scholar", "Combat") + tile("Shrine of Force", "Combat"));
    const hasShrines = !!clientData.guildBuffDetailMap;
    if (hasShrines) {
        await page.waitForFunction(() => document.querySelector(".GuildPanel_guildTile__t .mwia-buff-cost"), { timeout: 70000 });
        const notes = await page.$$eval(".GuildPanel_guildTile__t", (tiles) => tiles.map((t) => t.querySelector(".mwia-buff-cost")?.textContent || ""));
        check("shrine tiles: coins under the one you can raise, nothing under the rest", /^≈[\d.,]+[kMB]?$|^credits ✓$/.test(notes[0]) && notes[1] === "", JSON.stringify(notes));
    } else console.log("   shrine tiles: the engine's data has no shrines – not checked", shrineData.has);
    // The game's exchange window for a colour: under its description a credits field, the cheapest whole items for it and a button.
    await page.evaluate(() => document.getElementById("guildpanel").insertAdjacentHTML("beforeend", '<div class="Modal_modal__x" id="gx"><div>Green Guild Credit</div><div class="GuildPanel_exchangeModalContent__y"><div class="GuildPanel_creditDescription__d">Guild currency…</div><div class="GuildPanel_exchangeRow__r">Select Item</div></div></div>'));
    await page.waitForFunction(() => document.querySelector(".mwia-guild-exchange .mwia-gx-act, .mwia-guild-exchange .mwia-gx-credits"), { timeout: 10000 });
    const exchangeText = await page.$eval(".mwia-guild-exchange", (n) => n.innerText);
    const placed = await page.$eval(".mwia-guild-exchange", (n) => n.previousElementSibling?.className || "");
    check("guild exchange window: under the description, credits → whole items and their coins, a button", /credits: .+ · [\d.,]+[kMB]?/.test(exchangeText) && /creditDescription/.test(placed) && !!(await page.$(".mwia-gx-act")), exchangeText + " / " + placed);
    await page.$eval(".mwia-gx-credits", (n) => { n.focus(); n.select(); });
    await page.keyboard.type("50");
    await new Promise((r) => setTimeout(r, 2500)); // a render or two: the field keeps what was typed
    const after50 = await page.$eval(".mwia-guild-exchange", (n) => n.innerText);
    check("guild exchange window: what is typed stays, the items follow it", (await page.$eval(".mwia-gx-credits", (n) => n.value)) === "50" && after50 !== exchangeText, after50);
    const actLabel = await page.$eval(".mwia-gx-act", (n) => n.textContent);
    if (actLabel.startsWith("🛒")) {
        await page.click(".mwia-gx-act");
        await page.waitForFunction(() => /In the 🛒 cart|Couldn't/.test(document.querySelector(".mwia-gx-act")?.textContent || ""), { timeout: 5000 });
        check("guild exchange window: 🛒 puts the items in the cart", /In the 🛒 cart/.test(await page.$eval(".mwia-gx-act", (n) => n.textContent)));
    }
    if (await page.$(".mwia-gx-pick")) {
        await page.click(".mwia-gx-pick");
        await page.waitForFunction(() => /cheapest/.test(document.querySelector(".mwia-guild-exchange")?.textContent || ""), { timeout: 5000 });
        check("guild exchange window: another item picked on a tap, back to the cheapest offered", true);
    }
    await page.screenshot({ path: path.join(shotDir, "10b-exchange.png") });
    // The game's window for a shrine buff: under its costs, what the credits you lack cost and the button.
    await page.evaluate(() => { document.getElementById("gx").remove(); document.getElementById("guildpanel").insertAdjacentHTML("beforeend", '<div class="Modal_modal__x" id="gb"><div>Shrine of Scholar</div><div>Combat</div><div>Level 0 → Level 1</div><div class="GuildPanel_costs__k">Cost</div><button>Upgrade</button></div>'); });
    await page.waitForFunction(() => /Credits you lack|You have the credits/.test(document.querySelector(".mwia-guild-buff")?.textContent || ""), { timeout: 10000 });
    const buffText = await page.$eval(".mwia-guild-buff", (n) => n.innerText);
    check("shrine buff window: what the credits you lack cost, whole items, and a button", /Credits you lack: ≈[\d.,]+[kMB]? \(.+\)/.test(buffText) && !!(await page.$(".mwia-guild-buff .mwia-gx-act")), buffText);
    await page.evaluate(() => document.getElementById("gb").remove());
    // The planner: + raises a buff's target, the tokens and the credits for all of it, one button.
    await page.evaluate(() => (document.querySelector(".mwia-guild-planner").open = true));
    await page.click('.mwia-gp-step[data-d="1"]');
    await page.waitForFunction(() => /tokens/.test(document.querySelector(".mwia-guild-planner")?.textContent || ""), { timeout: 5000 });
    const plannerText = await page.$eval(".mwia-guild-planner", (n) => n.innerText);
    check("shrine planner: a level planned on +, its tokens against yours and the credits for it", /Lv\.0 → 1/.test(plannerText) && /400 guild tokens \(you have [\d,]+\)/.test(plannerText) && /≈[\d.,]+[kMB]? to get/.test(plannerText) && !!(await page.$(".mwia-guild-planner .mwia-gx-act")), plannerText);
    check("shrine planner: the plan is kept (and shared through the Pi)", (await page.evaluate(() => localStorage.getItem("mwia-shrine-plan"))) === JSON.stringify({ "/guild_buffs/scholar_combat": 1 }) || /scholar/.test(await page.evaluate(() => localStorage.getItem("mwia-shrine-plan") || "")), await page.evaluate(() => localStorage.getItem("mwia-shrine-plan")));
    // More levels than the tokens held (the test mage has none): a warning.
    check("shrine planner: a warning when the guild tokens won't cover the plan", /⚠ 400 guild tokens/.test(plannerText) && /400 short/.test(plannerText), plannerText);
    check("shrine planner: step by step – each colour's credits, what to exchange and whether you hold it, then the levels to buy", /1\. Credits/.test(plannerText) && /Blue 0 \/ [\d,]+: exchange [\d,]+ .+ → [\d,]+ 🛒 buy [\d,]+/.test(plannerText) && /2\. Buy the levels/.test(plannerText) && /Scholar combat Lv\.0 → 1/.test(plannerText) && !!(await page.$(".mwia-guild-planner .mwia-gp-open[data-buff]")), plannerText);
    // Holding the items: the colour can be exchanged – Exchange ▸ opens the game's window for it with the amount in.
    const blueItem = /Blue 0 \/ [\d,]+: exchange ([\d,]+) (.+?) →/.exec(plannerText);
    const blueHrid = Object.values(clientData.itemDetailMap).find((i) => i.name === blueItem?.[2])?.hrid;
    if (blueHrid) {
        gameSocket.send(JSON.stringify({ type: "items_updated", endCharacterItems: [{ id: 99901, characterID: 1, itemLocationHrid: "/item_locations/inventory", itemHrid: blueHrid, enhancementLevel: 0, count: Number(blueItem[1].replace(/,/g, "")), hash: "1::/item_locations/inventory::" + blueHrid + "::0" }] }));
        // A stand-in for the game's exchange window: its item picker opens a list, a tap picks, then the count field.
        await page.evaluate((hrid, itemNameText) => {
            const id = hrid.split("/").pop();
            window.openBlueModal = () => {
                document.getElementById("guildpanel").insertAdjacentHTML("beforeend", `<div class="Modal_modal__x" id="gx2"><div>Blue Guild Credit</div><div class="GuildPanel_exchangeModalContent__y"><div class="GuildPanel_creditDescription__d">Guild currency…</div><div class="GuildPanel_exchangeRow__r"><div class="ItemSelector_itemSelector__s" id="gxsel">Select Item</div></div><div id="gxpreview"></div></div></div>`);
                const sel = document.getElementById("gxsel");
                sel.addEventListener("click", () => {
                    if (document.getElementById("gxmenu")) return document.getElementById("gxmenu").remove();
                    document.body.insertAdjacentHTML("beforeend", `<div class="ItemSelector_menu__m" id="gxmenu"><div class="ItemSelector_itemContainer__c"><div class="Item_itemContainer__o"><div><div class="Item_item__i Item_clickable__k" id="gxother"><svg><use href="#cheese"></use></svg></div></div></div></div><div class="ItemSelector_itemContainer__c"><div class="Item_itemContainer__o" id="gxouter"><div><div class="Item_item__i Item_clickable__k" id="gxpick"><svg><use href="#${id}"></use></svg></div></div></div></div></div>`);
                    // As in the game: the outer container takes no tap, only the inner clickable item.
                    document.getElementById("gxouter").addEventListener("click", (e) => e.target.id === "gxouter" && (window.__gxOuterOnly = true));
                    document.getElementById("gxpick").addEventListener("click", () => {
                        sel.innerHTML = `<svg><use href="#${id}"></use></svg>`;
                        document.getElementById("gxmenu").remove();
                        document.querySelector("#gx2 .GuildPanel_exchangeRow__r").insertAdjacentHTML("beforeend", '<div class="GuildPanel_inputContainer__q"><input id="gxcount" value="1"></div>');
                        document.getElementById("gxcount").addEventListener("input", (e) => (document.getElementById("gxpreview").textContent = `You give: ${Number(e.target.value).toLocaleString("en-US")} ${itemNameText}`));
                    });
                });
            };
            document.querySelector(".GuildPanel_shopTab__c").insertAdjacentHTML("beforeend", '<div class="GuildPanel_guildTile__t" id="bluetile" onclick="openBlueModal()"><div class="GuildPanel_tileName__n">Blue Guild Credit</div><div class="GuildPanel_tileBottom__b">0</div></div>');
        }, blueHrid, blueItem[2]);
        await page.waitForFunction(() => document.querySelector('.mwia-guild-planner .mwia-gp-open[data-colour="/items/blue_guild_credit"]'), { timeout: 70000 }).catch(async (e) => {
            console.log("   planner now: " + (await page.$eval(".mwia-guild-planner", (n) => n.innerText)) + " / held: " + JSON.stringify(blueItem) + " " + blueHrid);
            throw e;
        });
        // (the advisor's own panel lies over that part of the fake page, so the button is tapped directly)
        await page.$eval('.mwia-guild-planner .mwia-gp-open[data-colour="/items/blue_guild_credit"]', (b) => b.click());
        await page.waitForFunction(() => /tap Exchange|isn't|wasn't|couldn't|check the count/.test(document.querySelector("#gx2 .mwia-guild-exchange")?.textContent || ""), { timeout: 10000 }).catch(async (e) => {
            console.log("   exchange window now: " + (await page.evaluate(() => (document.getElementById("gx2")?.innerText || "no window") + " | tiles: " + [...document.querySelectorAll('.GuildPanel_shopTab__c [class*="GuildPanel_guildTile"]')].map((t) => t.querySelector('[class*="GuildPanel_tileName"]')?.textContent).join(",") + " | fn " + typeof window.openBlueModal + " | open btns " + document.querySelectorAll(".mwia-gp-open").length)));
            throw e;
        });
        const handText = await page.$eval("#gx2 .mwia-guild-exchange", (n) => n.innerText);
        const filled = await page.evaluate(() => ({ item: document.querySelector("#gxsel use")?.getAttribute("href"), count: document.getElementById("gxcount")?.value }));
        check("shrine planner: Exchange ▸ opens the colour's window and fills in the item and the count (Exchange is yours)", /In hand/.test(handText) && /✓ tap Exchange/.test(handText) && filled.item === "#" + blueHrid.split("/").pop() && filled.count === blueItem[1].replace(/,/g, ""), handText + " " + JSON.stringify(filled));
        await page.evaluate(() => document.getElementById("gx2")?.remove());
    } else console.log("   shrine planner: no blue item to hold – Exchange ▸ not checked");
    await page.screenshot({ path: path.join(shotDir, "10c-planner.png") });
    // Made by you where that is cheaper (the 🔨 Make tab's sums): its 🔨 Make puts the item into that tab.
    const makeButton = await page.$(".mwia-guild-make");
    console.log(`   guild credits: ${makeButton ? "a credit is cheapest made" : "every credit cheapest bought"} for the test mage`);
    if (makeButton) {
        const madeName = await page.evaluate((b) => b.closest("td").innerText.split(" (")[0].split(" · ").pop(), makeButton);
        await makeButton.click();
        await page.waitForFunction(() => document.querySelector(".mwia-tab.mwia-active")?.dataset.tab === "make", { timeout: 5000 });
        check("guild shop: 🔨 Make opens the Make tab with the item", (await page.$eval(".mwia-body", (n) => n.innerText)).length > 0, madeName);
    }
    await page.screenshot({ path: path.join(shotDir, "10-guild.png") });
    await page.evaluate(() => document.getElementById("guildpanel").remove());
    // 🩹 Trial healer: the week's combat trial, the team fitted to how it went, and the changes ranked by how far the party gets.
    const trialWeek = "2026-12-11T00:00:00Z";
    const combatMember = (id) => ({ characterID: id, status: "joined", signedUpCombatTrialHrid: "/guild_combat/swarm", signupWeekStartAt: trialWeek });
    gameSocket.send(JSON.stringify({ type: "guild_updated", guild: { id: 9, currentWeekStartAt: trialWeek, currentTrialsData: JSON.stringify({ combat: { status: "completed", parties: { "/guild_combat/swarm": { highestTier: 0, nextTierProgress: 0.02, budgetRemainingMs: 3600000 - 30000, done: true } } } }) }, guildWeeklyTrialSet: { skillHrids: [], combatHrids: ["/guild_combat/swarm"] }, guildBuildingLevelMap: {} }));
    gameSocket.send(JSON.stringify({ type: "guild_characters_updated", guildCharacterMap: { 1: combatMember(1), 2: combatMember(2), 3: combatMember(3) }, guildSharableCharacterMap: { 1: { name: "TestMage" }, 2: { name: "A" }, 3: { name: "B" } }, guildTrialSignupLevelMap: {} }));
    // 📚 A member's profile opened in the game: kept, classed, said so in the game's window.
    await page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<div id="profilewin"><div class="SharableProfile_header__h">A</div></div>'));
    gameSocket.send(JSON.stringify({ type: "profile_shared", profile: { sharableCharacter: { name: "A" }, characterSkills: [{ skillHrid: "/skills/magic", level: 30 }, { skillHrid: "/skills/stamina", level: 25 }, { skillHrid: "/skills/intelligence", level: 25 }, { skillHrid: "/skills/defense", level: 20 }, { skillHrid: "/skills/attack", level: 15 }], wearableItemMap: { a: { itemLocationHrid: "/item_locations/main_hand", itemHrid: "/items/birch_water_staff", enhancementLevel: 2 } }, equippedAbilities: [{ abilityHrid: "/abilities/water_strike", level: 5, slotNumber: 1 }] } }));
    await page.waitForFunction(() => /📚 Saved: magic/.test(document.querySelector(".mwia-ally-saved")?.textContent || ""), { timeout: 10000 });
    check("📚 a profile opened is kept and classed – said in the game's window", true);
    await page.evaluate(() => document.getElementById("profilewin").remove());
    await page.click('[data-tab="trial"]');
    await page.waitForFunction(() => /Trial Swarm/.test(document.querySelector(".mwia-body")?.innerText || ""), { timeout: 10000 });
    check("trial healer: the party – you, A from the 📚 library, the rest copies", /Party 3: you, 1 from 📚 \(1 magic\), 1 copies of/.test(await page.$eval(".mwia-body", (n) => n.innerText)), (await page.$eval(".mwia-body", (n) => n.innerText)).slice(0, 700));
    // Worked out on the Pi only (test/trial-healer-pi-browser-test.mjs): without one the tab says so.
    check("trial healer: without a Pi it says where it is worked out", /Worked out on your Pi – link it first/.test(await page.$eval(".mwia-body", (n) => n.innerText)) && !(await page.$('[data-action="trial-analyze"]')));
    await page.screenshot({ path: path.join(shotDir, "11-trial-healer.png") });
    // 📚 Log next: a button over the Members tab opens the next member not in the library through the game's
    // own "view profile"; once it is kept, the window is closed again.
    await page.evaluate(() => {
        let root = document.getElementById("root");
        if (!root) { root = document.createElement("div"); root.id = "root"; document.body.appendChild(root); }
        window.__viewed = [];
        window.__closed = 0;
        const app = { handleViewProfile: (name) => window.__viewed.push(name), handleCloseSharableProfile: () => window.__closed++ };
        root._reactRootContainer = { current: { stateNode: app, child: null, sibling: null, return: null } };
        document.body.insertAdjacentHTML("beforeend", '<div id="memberstab" class="GuildPanel_membersTab__m"><div class="GuildPanel_membersTableContainer__t">members…</div></div>');
    });
    // (B was logged with its skilling levels above; A only with combat ones – logged again for its skills)
    await page.waitForFunction(() => /Log next: A · 1 left/.test(document.querySelector(".mwia-log-members")?.textContent || ""), { timeout: 10000 }).catch(async (e) => {
        console.log("   members bar: " + (await page.evaluate(() => document.querySelector(".mwia-log-members")?.textContent || "none")));
        throw e;
    });
    check("📚 Log next: the members not in the library counted, the button lit", true);
    await page.$eval(".mwia-log-next", (b) => b.click());
    check("📚 Log next: the game asked for A's profile", (await page.evaluate(() => window.__viewed.join())) === "A");
    gameSocket.send(JSON.stringify({ type: "profile_shared", profile: { sharableCharacter: { name: "A" }, characterSkills: [{ skillHrid: "/skills/magic", level: 30 }, { skillHrid: "/skills/foraging", level: 40 }], wearableItemMap: {}, equippedAbilities: [] } }));
    await page.waitForFunction(() => window.__closed > 0 && /All members logged/.test(document.querySelector(".mwia-log-members")?.textContent || ""), { timeout: 10000 });
    check("📚 Log next: A kept with its skills, the window closed again, everyone logged", true);
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} FAILED` : "ALL PASSED");
process.exitCode = failures ? 1 : 0;
