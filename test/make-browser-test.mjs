// 🔨 Make: the line in the game's item tooltip, the item menu's button (lit
// when making pays), the 🔨 Make tab (the tree of parts, your time, your own
// choices, search, 🛒 and 🚂).
// Usage: node test/make-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks another browser (Chromium).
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
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: 0 });
const INV = "/item_locations/inventory";
const own = (id, count) => ({ hash: `${id}:0`, itemHrid: `/items/${id}`, itemLocationHrid: INV, count, enhancementLevel: 0 });
character.characterItems = character.characterItems.filter((i) => i.itemLocationHrid !== INV);
character.characterItems.push(own("cotton_fabric", 5), own("coin", 5e6));

const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) {
    const vendor = item.sellPrice || 1;
    marketData[item.hrid] = { 0: { a: 3 * vendor, b: 2 * vendor } };
}
marketData["/items/cotton_robe_top"] = { 0: { a: 1e6, b: 5e5 }, 3: { a: 1.5e6, b: 1e6 }, 5: { a: 3e6, b: 2e6 } };
marketData["/items/cotton_fabric"] = { 0: { a: 1000, b: 500 } };
marketData["/items/cotton"] = { 0: { a: 10, b: 5 } };

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">
<div class="Item_actionMenu__x" style="background:#333;padding:4px;width:220px"><div class="Item_name__x">Cotton Robe Top</div><button class="Button_button__x">View Marketplace</button></div>
</div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
  window.showTooltip = (name) => {
    const p = document.createElement("div");
    p.className = "MuiTooltip-popper";
    p.style.cssText = "position:fixed;left:240px;top:10px;background:#222;padding:6px;width:max-content";
    p.innerHTML = '<div class="MuiTooltip-tooltip"><div class="ItemTooltipText_itemTooltipText__x" style="font-size:11px"><div class="ItemTooltipText_name__2JAHA" style="font-size:18px"><span>' + name + '</span></div><div><span>Amount: 1</span></div></div></div>';
    document.body.appendChild(p);
  };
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
new WebSocketServer({ server }).on("connection", (s) => {
    gameSocket = s;
    s.send(JSON.stringify(character));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};
const wait = (page, fn, arg, timeout = 20000) => page.waitForFunction(fn, { timeout }, arg).then(() => true, () => false);

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, protocolTimeout: 300000, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
const rows = () => [...document.querySelectorAll(".mwia-make-row")].map((r) => `${r.querySelector(".mwia-make-choice").textContent.trim()} ${r.querySelector("b").textContent}`).join(" | ");
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");

    // The item menu: a lit 🔨 button (the robe sells for 1M, made for far less).
    const lit = await wait(page, () => document.querySelector(".mwia-make-menu.mwia-make-worth")?.textContent.includes("Make or buy"), null, 60000);
    check("item menu: 🔨 Make or buy, lit", lit, await page.evaluate(() => document.querySelector(".mwia-make-menu")?.outerHTML || document.querySelector(".Item_actionMenu__x").outerHTML));
    const menuText = await page.evaluate(() => document.querySelector(".mwia-make-menu small")?.textContent);
    check("item menu: buy 1M · make ✓ (materials + time)", /^buy 1(\.00)?M · make [^ ]+ ✓ \(.+ \+ .+ for .+\)$/.test(menuText || ""), menuText);

    // The game's own tooltip: one line added.
    await page.evaluate(() => window.showTooltip("Cotton Robe Top"));
    check("tooltip: one 🔨 line with the ✓ make badge", await wait(page, () => document.querySelector(".MuiTooltip-popper .mwia-make-tip .mwia-make-yes")));
    const tipText = await page.evaluate(() => document.querySelector(".MuiTooltip-popper .mwia-make-tip").textContent);
    const sizes = await page.evaluate(() => {
        const tip = document.querySelector(".MuiTooltip-popper .mwia-make-tip");
        return { line: getComputedStyle(tip).fontSize, amount: getComputedStyle(tip.parentElement.querySelector("span:not(.mwia-make-yes)")).fontSize, inBox: tip.parentElement.className };
    });
    const widths = await page.evaluate(() => {
        const box = document.querySelector(".MuiTooltip-popper .ItemTooltipText_itemTooltipText__x");
        const tip = box.querySelector(".mwia-make-tip");
        const before = (tip.style.display = "none", box.getBoundingClientRect().width);
        tip.style.display = "";
        return { before, after: box.getBoundingClientRect().width, lines: Math.round(tip.getBoundingClientRect().height / parseFloat(getComputedStyle(tip).lineHeight)) };
    });
    check("tooltip: the line doesn't widen it (it wraps)", Math.abs(widths.before - widths.after) < 0.5 && widths.lines > 1, JSON.stringify(widths));
    check("tooltip: in the text box, at the size of its lines", sizes.line === "11px" && /itemTooltipText/.test(sizes.inBox), JSON.stringify(sizes));
    check("tooltip: the time's worth in coins", /^🔨 buy .+ · make .+ \(.+ \+ .+ for \d+ s\)/.test(tipText), tipText);
    await page.evaluate(() => window.showTooltip("Milk"));
    await new Promise((r) => setTimeout(r, 600));
    check("tooltip: nothing on a gathered item (no recipe)", await page.evaluate(() => [...document.querySelectorAll(".MuiTooltip-popper")][1].querySelector(".mwia-make-tip") === null));
    // Out of reach (Bamboo Robe Bottoms: Tailoring 44, you have 20): how many levels short, and what it would cost there.
    await page.evaluate(() => window.showTooltip("Bamboo Robe Bottoms"));
    check("tooltip: a locked recipe says how many levels short, priced at that level", await wait(page, () => /^🔨 🔒 \d+ levels short · buy .+ · make .+ \(/.test([...document.querySelectorAll(".MuiTooltip-popper .mwia-make-tip")].pop()?.textContent || "")), await page.evaluate(() => [...document.querySelectorAll(".MuiTooltip-popper .mwia-make-tip")].pop()?.textContent));
    // ❤ A food: HP per second of its cooldown (not the 30 s it heals over) and per coin at the ask (3 × vendor 50 here).
    check("tooltip: no ❤ line on what restores nothing", await page.evaluate(() => [...document.querySelectorAll(".MuiTooltip-popper")][1].querySelector(".mwia-food-tip") === null));
    await page.evaluate(() => window.showTooltip("Marsberry Cake"));
    await wait(page, () => [...document.querySelectorAll(".MuiTooltip-popper")].pop().querySelector(".mwia-food-tip"));
    const food = await page.evaluate(() => { const p = [...document.querySelectorAll(".MuiTooltip-popper")].pop(); const f = p.querySelector(".mwia-food-tip"); const m = p.querySelector(".mwia-make-tip"); return { text: f?.textContent, beforeMake: !m || !!(f.compareDocumentPosition(m) & Node.DOCUMENT_POSITION_FOLLOWING) }; });
    check("tooltip: a food's HP per second of cooldown and per coin, above the 🔨 line", food.text === "❤ 5.0 HP/s · 2.0 HP/coin" && food.beforeMake, JSON.stringify(food));
    await page.screenshot({ path: path.join(shotDir, "make-1-menu-tooltip.png") });

    // The production window: the line and 🔨 Plan with the window's count.
    await page.evaluate(() => {
        const w = document.createElement("div");
        w.className = "modal";
        w.innerHTML = '<div class="SkillActionDetail_regularComponent__y"><div class="SkillActionDetail_name__y">Cotton Robe Top</div><div class="SkillActionDetail_maxActionCountInput__y"><input type="text" value="4"></div><div class="SkillActionDetail_buttonsContainer__y"><button>Add Queue</button></div></div>';
        document.body.appendChild(w);
    });
    check("action window: the 🔨 line above the buttons", await wait(page, () => document.querySelector(".SkillActionDetail_buttonsContainer__y")?.previousElementSibling?.matches(".mwia-make-action") && !!document.querySelector(".mwia-make-action .mwia-make-yes")));
    await page.screenshot({ path: path.join(shotDir, "make-0-window.png") });
    await page.click(".mwia-make-plan");
    check("🔨 Plan: the tab with the window's count", await wait(page, () => document.querySelector('.mwia-tab.mwia-active')?.dataset.tab === "make" && document.querySelector("[data-make-count]")?.value === "4"));
    // The robe is now the plan's job: the window's 🍵 box picks its teas for gold and says so;
    // set to "as the Skilling tab", the tab's focus again.
    const teaHead = () => page.evaluate(() => document.querySelector(".modal .mwia-guide-box")?.textContent.replace(/\s+/g, " ") || "");
    // The Skilling tab set to XP only: a plan's job still gets teas for gold.
    await page.click('[data-tab="skilling"]');
    await page.waitForSelector('[data-setting="skillingGold"]', { timeout: 60000 });
    await page.evaluate(() => { const r = document.querySelector('[data-setting="skillingGold"]'); r.value = "0"; r.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.click('[data-tab="make"]');
    check("🍵 in the window: the plan's job, teas for gold", await wait(page, () => /🔨 plan: gold/.test(document.querySelector(".modal .mwia-guide-head")?.textContent || ""), null, 30000), await teaHead());
    check("the Make tab: 🍵 Teas for gold (this plan) by default", await page.$eval("[data-make-teas]", (el) => el.value) === "gold");
    await page.select("[data-make-teas]", "tab");
    check("…as the Skilling tab: the window's box follows the tab again", await wait(page, () => { const h = document.querySelector(".modal .mwia-guide-head")?.textContent || ""; return /🍵/.test(h) && !/🔨 plan/.test(h); }, null, 30000), await teaHead());
    // What each was worked out for (the box's tap text): the tab's XP, against the plan's gold.
    const why = () => page.evaluate(() => document.querySelector(".modal .mwia-guide-head")?.title.split("\n")[0] || "");
    const xpWhy = await why();
    await page.select("[data-make-teas]", "gold");
    await wait(page, () => /🔨 plan: gold/.test(document.querySelector(".modal .mwia-guide-head")?.textContent || ""), null, 30000);
    const goldWhy = await why();
    check("…worked out for the tab's XP focus, the plan's for gold", / · XP$/.test(xpWhy) && / · gold \(🔨 plan\)$/.test(goldWhy), `tab: ${xpWhy} | plan: ${goldWhy}`);
    check("…and back to gold", await wait(page, () => /🔨 plan: gold/.test(document.querySelector(".modal .mwia-guide-head")?.textContent || ""), null, 30000), await teaHead());
    await page.screenshot({ path: path.join(shotDir, "make-0b-plan-teas.png") });
    // One setup for the plan: the setup of each skill with more than one job and what it costs, and the window's box advises it.
    await page.select("[data-make-teas]", "one");
    await wait(page, () => !!document.querySelector(".mwia-make-onetea"), null, 30000);
    const oneLine = await page.evaluate(() => document.querySelector(".mwia-make-onetea")?.textContent.replace(/\s+/g, " ").trim() || "");
    const tailoring = /^🍵 Tailoring: .+ · (\+.+ \(\d+\.\d%\) against each job its own teas|.+ cheaper than each job its own teas|the same as each job its own)$/.test(oneLine);
    check("one setup: the Make tab names the skill's setup and its cost against each job its own", tailoring || /No skill has more than one job/.test(oneLine), oneLine);
    if (tailoring) check("…and the window's 🍵 box advises the plan's one setup", await wait(page, () => /🔨 plan: one setup/.test(document.querySelector(".modal .mwia-guide-head")?.textContent || ""), null, 30000), await teaHead());
    check("…kept with the plan", await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("mwia-make:")).some((k) => JSON.parse(localStorage.getItem(k)).teas === "one")));
    await page.screenshot({ path: path.join(shotDir, "make-0c-one-setup.png") });
    await page.select("[data-make-teas]", "gold");
    await wait(page, () => /🔨 plan: gold/.test(document.querySelector(".modal .mwia-guide-head")?.textContent || ""), null, 30000);
    // The Skilling tab back to gold for the rest.
    await page.click('[data-tab="skilling"]');
    await page.waitForSelector('[data-setting="skillingGold"]', { timeout: 60000 });
    await page.evaluate(() => { const r = document.querySelector('[data-setting="skillingGold"]'); r.value = "100"; r.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.click('[data-tab="make"]');
    await page.evaluate(() => {
        document.querySelector(".modal").remove();
        document.querySelector(".mwia-panel").classList.add("mwia-hidden");
        const input = document.querySelector("[data-make-count]");
        input.value = "1";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    // The button: into the 🔨 Make tab.
    await page.click(".mwia-make-menu");
    check("the tab opens with the robe", await wait(page, () => document.querySelector('.mwia-tab.mwia-active')?.dataset.tab === "make" && document.querySelector(".mwia-make-target")?.textContent.includes("Cotton Robe Top")));
    check("your time from the Skilling list", await wait(page, () => /\/day – /.test(document.querySelector(".mwia-make-time")?.textContent || "")));

    // Time free: everything made down to the cotton.
    await page.evaluate(() => {
        const input = document.querySelector("[data-make-time]");
        input.value = "0";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    check("time free: robe, fabric and cotton made/gathered", await wait(page, rows => document.querySelectorAll(".mwia-make-choice.mwia-make-made").length === 3), null);
    let r = await page.evaluate(rows);
    check("tree order", r === "make Cotton Robe Top | make Cotton Fabric | gather Cotton", r);
    const fabric = await page.evaluate(() => document.querySelectorAll(".mwia-make-row")[1].textContent);
    const held = await page.evaluate(() => ({ part: document.querySelectorAll(".mwia-make-row")[1].querySelector(".mwia-make-part")?.textContent, wrong: [...document.querySelectorAll(".mwia-make-row.mwia-make-done")].filter((r) => !r.querySelector(".mwia-make-have")).length }));
    check("what you have of a part is marked; a ✓ only on one you have all of", held.part === "have 5" && held.wrong === 0, JSON.stringify(held));
    check("fabric: 16 wanted, 5 held, 11 actions", /16 have 5/.test(fabric) && /11 actions/.test(fabric), fabric);
    // Two Tailoring jobs now (robe and fabric): one setup for the plan names Tailoring's and what it costs.
    await page.select("[data-make-teas]", "one");
    await wait(page, () => /^🍵 Tailoring: /.test(document.querySelector(".mwia-make-onetea")?.textContent.trim() || ""), null, 30000);
    const twoJobs = await page.evaluate(() => document.querySelector(".mwia-make-onetea")?.textContent.replace(/\s+/g, " ").trim() || "");
    check("one setup, two Tailoring jobs: the setup and its cost against each job its own", /^🍵 Tailoring: .+ · (\+.+ \(\d+\.\d%\) against each job its own teas|.+ cheaper than each job its own teas|the same as each job its own)$/.test(twoJobs) && !/Gathering|Foraging/.test(twoJobs), twoJobs);
    await page.screenshot({ path: path.join(shotDir, "make-2b-one-setup.png") });
    await page.select("[data-make-teas]", "gold");
    await wait(page, () => !document.querySelector(".mwia-make-onetea"), null, 10000);

    // "On top of what you have": 1 Cotton Fabric planned too – off, the 5 held count towards it; on, it is made on top.
    const fabricRow = () => document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || "";
    await page.evaluate(() => {
        const input = document.querySelector(".mwia-make-search");
        input.value = "cotton fabric";
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait(page, () => [...document.querySelectorAll(".mwia-make-hit")].some((b) => /^Cotton Fabric/.test(b.textContent)));
    await page.evaluate(() => [...document.querySelectorAll(".mwia-make-hit")].find((b) => /^Cotton Fabric/.test(b.textContent)).click());
    check("a second target: fabric 17 wanted (16 + 1), 5 held, 12 actions", await wait(page, () => /17 have 5/.test(document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || "")), await page.evaluate(fabricRow));
    check("the toggle, off by default, says what you have", await page.evaluate(() => { const box = document.querySelector('[data-make-extra="1"]'); return !!box && !box.checked && /on top of the 5 you have/.test(box.closest("label").textContent); }));
    await page.evaluate(() => document.querySelector('[data-make-extra="1"]').click());
    check("on top: 1 more made than without it – 22 wanted (16 + 1 + the 5 held), 17 actions", await wait(page, () => /22 have 5/.test(document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || "") && /17 actions/.test(document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || "")), await page.evaluate(fabricRow));
    await page.evaluate(() => {
        document.querySelector('[data-action="make-remove"][data-index="1"]').click();
        const input = document.querySelector(".mwia-make-search");
        input.value = "";
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    check("the fabric target removed again", await wait(page, () => document.querySelectorAll(".mwia-make-target").length === 1));
    await page.screenshot({ path: path.join(shotDir, "make-2-free.png") });

    // Time dear: only the robe made (you asked for it), its parts bought.
    await page.evaluate(() => {
        const input = document.querySelector("[data-make-time]");
        input.value = "1b/h"; // per day without the "/h"
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    check("your time shown per day", await wait(page, () => document.querySelector("[data-make-time]")?.value === "24.00B" && /a day, set by you/.test(document.querySelector(".mwia-make-time").textContent)), await page.$eval(".mwia-make-time", (n) => `${n.querySelector("input").value} ${n.textContent}`));
    check("time dear: the parts bought", await wait(page, () => document.querySelectorAll(".mwia-make-choice.mwia-make-made").length === 1));
    r = await page.evaluate(rows);
    check("only the robe and its fabric listed", r === "make Cotton Robe Top | buy Cotton Fabric", r);

    // A big purchase: only the lowest ask is known until the order book is read; then what is for sale under
    // what making costs is bought and the rest made, with the most to pay in the cart.
    const count = (n) => page.evaluate((v) => { const i = document.querySelector('[data-make-count="0"]'); i.value = String(v); i.dispatchEvent(new Event("change", { bubbles: true })); }, n);
    const fabricBook = async (asks) => {
        gameSocket.send(JSON.stringify({ type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: "/items/cotton_fabric", orderBooks: [{ asks, bids: [] }] } }));
        await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
        await new Promise((res) => setTimeout(res, 200));
    };
    const fabricText = () => page.evaluate(() => document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || "");
    await count(2000);
    check("a big purchase says 'at least', and offers the order book", await wait(page, () => /Check order book · Cotton Fabric \(1 of 1\)/.test(document.querySelector(".mwia-make .mwia-book-check")?.textContent || "") && /at least/.test(document.querySelector(".mwia-make-sum")?.textContent || "")), `${await fabricText()} / ${await page.evaluate(() => document.querySelector(".mwia-make-sum")?.textContent)}`);
    await page.screenshot({ path: path.join(shotDir, "make-2c-unread.png") });
    await fabricBook([{ price: 1000, quantity: 10000 }, { price: 2000, quantity: 5000 }, { price: 900000000, quantity: 90000 }]);
    await count(2001);
    check("with the book: 15,000 bought at most at what making costs, the rest made", await wait(page, () => { const t = document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.closest(".mwia-make-row")?.textContent || ""; return /^buy \+ make/.test(t.trim()) && /buy 15,000 at ≤ \S+ = 20\.0?0?M\s*→ make 1[67],\d{3}: /.test(t); }), await fabricText());
    check("…within the phone's width", await page.evaluate(() => [...document.querySelectorAll(".mwia-make-todo")].every((n) => n.getBoundingClientRect().right <= innerWidth)));
    check("…no more 'at least'", await page.evaluate(() => !/at least/.test(document.querySelector(".mwia-make-sum").textContent) && /Counted up the order books/.test(document.querySelector(".mwia-make .mwia-book-check")?.textContent || "")));
    await page.screenshot({ path: path.join(shotDir, "make-2d-split.png") });
    await page.evaluate(() => document.querySelector('[data-action="make-cart"]').click());
    const inCart = () => page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^mwia-cart:/.test(k)) return JSON.parse(localStorage.getItem(k)).items["/items/cotton_fabric::0"] || null; return null; });
    await wait(page, () => Object.keys(localStorage).some((k) => /^mwia-cart:/.test(k) && /cotton_fabric/.test(localStorage.getItem(k))));
    const entry = await inCart();
    check("🛒 gets the part to buy and the most to pay", entry?.quantity === 15000 && entry.price > 2000 && entry.price < 900000000, JSON.stringify(entry));
    // The cart emptied again (🛒 → Empty the cart, twice).
    await page.evaluate(() => {
        document.querySelector(".mwia-cart-icon").click();
        for (let i = 0; i < 2; i++) document.querySelector('.mwia-cart-panel [data-cart="clear"]')?.click();
        document.querySelector('.mwia-cart-panel [data-cart="close"]')?.click();
    });
    await fabricBook([{ price: 1000, quantity: 1e9 }]);
    await count(1);
    await wait(page, () => document.querySelectorAll(".mwia-make-choice.mwia-make-made").length === 1);

    // Your own choice: make the fabric anyway.
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_fabric"]');
    check("your choice: fabric made (•)", await wait(page, () => document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.textContent === "make •"));
    r = await page.evaluate(rows);
    check("its cotton comes in (bought at that time value)", r === "make Cotton Robe Top | make • Cotton Fabric | buy Cotton", r);
    // Round the choices: make • → buy • → the advisor's buy → make • again; each one a button you can tap.
    const fabricChoice = () => page.evaluate(() => { const b = document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]'); return b ? `${b.tagName} ${b.textContent}` : ""; });
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_fabric"]');
    check("your choice: buy (•), still a button", await wait(page, () => { const b = document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]'); return b?.tagName === "BUTTON" && b.textContent === "buy •"; }), await fabricChoice());
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_fabric"]');
    check("…a tap gives it back to the advisor (buy, no •)", await wait(page, () => { const b = document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]'); return b?.tagName === "BUTTON" && b.textContent === "buy"; }), await fabricChoice());
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_fabric"]');
    check("…and made again (•)", await wait(page, () => document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_fabric"]')?.textContent === "make •"), await fabricChoice());
    // The item planned itself: made → buy • → made again.
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_robe_top"]');
    check("the robe: your buy (•), a button", await wait(page, () => { const b = document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_robe_top"]'); return b?.tagName === "BUTTON" && b.textContent === "buy •"; }));
    await page.click('.mwia-make-choice[data-hrid="/items/cotton_robe_top"]');
    check("…a tap and it is made again", await wait(page, () => document.querySelector('.mwia-make-choice[data-hrid="/items/cotton_robe_top"]')?.textContent === "make"));
    r = await page.evaluate(rows);
    check("back as it was", r === "make Cotton Robe Top | make • Cotton Fabric | buy Cotton", r);

    // 🛒: the cotton in the advisor's cart.
    await page.click('[data-action="make-cart"]');
    const cart = await page.evaluate(() => {
        const key = Object.keys(localStorage).find((k) => k.startsWith("mwia-cart:"));
        return key ? localStorage.getItem(key) : "";
    });
    check("🛒: 22 cotton in the cart", /\/items\/cotton::0/.test(cart) && /"quantity":22/.test(cart), cart.slice(0, 200));

    // Search: items with a recipe and house rooms.
    await page.focus(".mwia-make-search");
    await page.keyboard.type("works");
    check("search finds the Workshop", await wait(page, () => [...document.querySelectorAll(".mwia-make-hit")].some((b) => b.textContent.includes("Workshop"))));
    await page.evaluate(() => [...document.querySelectorAll(".mwia-make-hit")].find((b) => b.textContent.includes("Workshop")).click());
    check("a house room target", await wait(page, () => [...document.querySelectorAll(".mwia-make-target")].some((t) => t.textContent.includes("Workshop") && t.querySelector("input"))));
    await page.screenshot({ path: path.join(shotDir, "make-3-plan.png"), fullPage: true });
    {
        // The same plan on an iPhone.
        const desk = page.viewport();
        await page.setViewport({ width: 390, height: 844 });
        await new Promise((r) => setTimeout(r, 300));
        await (await page.$(".mwia-make"))?.screenshot({ path: path.join(shotDir, "make-3-plan-mobile.png") });
        await page.setViewport(desk);
        await new Promise((r) => setTimeout(r, 300));
    }

    // +N: the robe at +5 – bought ready, bought at +3 or +0 and enhanced, or made and enhanced.
    await page.evaluate(() => {
        const input = document.querySelector("[data-make-level]");
        input.value = "5";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    check("+5: the routes, cheapest marked and taken", await wait(page, () => document.querySelectorAll(".mwia-make-route").length === 4 && document.querySelector(".mwia-make-route.mwia-make-cheapest.mwia-make-chosen")));
    const routes = await page.evaluate(() => [...document.querySelectorAll(".mwia-make-route")].map((b) => b.dataset.key).join(","));
    check("+5 at your time 1B/h: buying it at +5 first", routes.startsWith("buy,") && routes.split(",").sort().join() === "buy,buy0,from+3,make", routes);
    await page.click('.mwia-make-route[data-key="make"]');
    check("your route: make & enhance (•), the robe in the tree again", await wait(page, () => document.querySelector('.mwia-make-route.mwia-make-chosen')?.dataset.key === "make" && /•/.test(document.querySelector(".mwia-make-route.mwia-make-chosen").textContent) && [...document.querySelectorAll(".mwia-make-row b")].some((b) => b.textContent === "Cotton Robe Top")));
    check("how it is enhanced, and ⚒ Enhance waiting for the item", await page.evaluate(() => /Enhance \+0 → \+5: ~[\d,]+ attempts \(.+\) a unit/.test(document.querySelector(".mwia-make-target").textContent) && document.querySelector('[data-action="make-enhance"]')?.disabled === true));
    await page.screenshot({ path: path.join(shotDir, "make-5-plus.png"), fullPage: true });
    await page.evaluate(() => window.showTooltip("Cotton Robe Top +5"));
    check("tooltip of a +5: the cheapest way", await wait(page, () => /^🔨 \+5: buy 3(\.00)?M · /.test([...document.querySelectorAll(".MuiTooltip-popper .mwia-make-tip")].pop()?.textContent || "")));
    await page.evaluate(() => {
        const input = document.querySelector("[data-make-level]");
        input.value = "0";
        input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    check("back to +0: no routes", await wait(page, () => !document.querySelector(".mwia-make-route")));

    // 🚂: the plan train starts with the parts first.
    await page.click('[data-action="make-train"]');
    check("🚂 starts the plan train", await wait(page, () => /1\/\d+ · /.test(document.querySelector(".mwia-train:not(.mwia-hidden)")?.textContent || "")));
    const train = await page.evaluate(() => document.querySelector(".mwia-train")?.textContent || "");
    check("the train makes the fabric first", /1\/2 · Cotton Fabric ×11/.test(train), train.replace(/\s+/g, " ").slice(0, 300));
    await page.screenshot({ path: path.join(shotDir, "make-4-train.png") });
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
