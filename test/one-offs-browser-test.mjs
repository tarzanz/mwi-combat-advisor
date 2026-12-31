// 💎 One-offs, a tab of its own: an expensive item made a few at a time,
// enhanced first when that pays, priced from what it sold for lately (a recent
// rise marked ⚡), 🔨 into the Make tab – and 📒 followed: the Make plan's
// count, the parts bought for it, what it sold for against what was expected.
// Usage: node test/one-offs-browser-test.mjs <screenshot-dir>  (MOBILE=1: 390 px)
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
// The robe: 3.6M listed now, it sold for 2.8M over the week and 3.5M the last 12 hours; at +5 7.5M → 9.4M.
const ROBE = "/items/cotton_robe_top";
marketData[ROBE] = { 0: { a: 3.6e6, b: 3e6 }, 5: { a: 9.6e6, b: 8e6 } };
// 16 fabric at 100k: the robe costs about 1.6M to make – a one-off, not a batch.
marketData["/items/cotton_fabric"] = { 0: { a: 1e5, b: 9e4 } };
marketData["/items/cotton"] = { 0: { a: 6e4, b: 5e4 } };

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
const sockets = [];
new WebSocketServer({ server }).on("connection", (s) => {
    sockets.push(s);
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
try {
    const page = await browser.newPage();
    await page.setViewport(process.env.MOBILE ? { width: 390, height: 844, deviceScaleFactor: 2 } : { width: 1300, height: 900 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data");

    // A week of hours: the robe sold 1 an hour (+5: 1 every 2 hours), dearer the last 12 hours.
    const seeded = await page.evaluate(async (id) => {
        const open = () => new Promise((resolve, reject) => {
            const req = indexedDB.open("mwia-price-history", 1);
            req.onupgradeneeded = () => { const db = req.result; db.createObjectStore("hourly", { keyPath: "hour" }); db.createObjectStore("daily", { keyPath: "day" }); db.createObjectStore("meta"); };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        const db = await open();
        const tx = db.transaction(["hourly", "meta"], "readwrite");
        const nowHour = Math.floor(Date.now() / 3600000) - 1;
        let n = 0;
        for (let age = 7 * 24 - 1; age >= 0; age--) {
            const up = age < 12 ? 1.25 : 1;
            const p0 = 2.8e6 * up, p5 = 7.5e6 * up;
            tx.objectStore("hourly").put({ hour: nowHour - age, a: new Float32Array([p0 * 1.05, p5 * 1.05]), b: new Float32Array([p0 * 0.9, p5 * 0.9]), p: new Float32Array([p0, age % 2 ? NaN : p5]), v: new Float32Array([1, age % 2 ? 0 : 1]), sold: true });
            n++;
        }
        tx.objectStore("meta").put(["/items/cotton_robe_top", "/items/cotton_robe_top+5"], "items");
        // Your time set by hand, as in the Make tab: dear enough that the fabric is bought (gathering the
        // cotton for it would be almost free here), so the robe costs ~1.6M.
        localStorage.setItem("mwia-make:" + id, JSON.stringify({ targets: [], overrides: {}, time: 1e8 }));
        await new Promise((r) => (tx.oncomplete = r));
        db.close();
        return n;
    }, character.character.id);
    check("history seeded", seeded === 168, String(seeded));
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data");

    await page.click(".mwia-launcher");
    await page.click('[data-tab="oneoffs"]');
    const send = async (message) => {
        await page.evaluate(() => { window.lastType = undefined; });
        for (const socket of sockets) socket.send(JSON.stringify(message));
        await page.waitForFunction((type) => window.lastType === type, {}, message.type);
    };
    const tab = async (name) => {
        await page.click(`[data-tab="${name}"]`);
        await new Promise((r) => setTimeout(r, 200));
    };
    check("💎 its own tab: Worth making now", await wait(page, () => [...document.querySelectorAll(".mwia-panel h3")].some((x) => x.textContent === "💎 Worth making now"), null, 60000), await page.evaluate(() => [...document.querySelectorAll(".mwia-panel h3")].map((x) => x.textContent).join(" | ")));
    check("…nothing followed yet: how it works", await page.evaluate(() => !document.querySelector(".mwia-oneoff-log") && /follows it here \(📒\)/.test(document.querySelector(".mwia-oneoffs-tab")?.textContent || "")));
    check("…worked out after the tab shows, then filled in", await wait(page, () => !document.querySelector(".mwia-oneoffs.mwia-pending") && !!document.querySelector(".mwia-oneoffs .mwia-row"), null, 60000));
    console.log("worked out in", await page.$eval(".mwia-oneoffs", (s) => s.dataset.ms), "ms");
    const row = await page.evaluate(() => {
        const r = document.querySelector(".mwia-oneoffs .mwia-row");
        return r && { name: r.querySelector(".mwia-row-name").textContent, num: r.querySelector(".mwia-row-num").textContent, line: r.querySelector(".mwia-oneoff-more summary").textContent, button: { ...r.querySelector('[data-action="oneoff-plan"]')?.dataset } };
    });
    check("a row for the robe: name ×count, +profit", /^Cotton Robe Top( \+5)? ×\d+$/.test(row?.name || "") && /^\+[\d.]+[kMB]?$/.test(row?.num || ""), JSON.stringify(row) + " " + (await page.evaluate(() => document.querySelector(".mwia-oneoffs")?.textContent.replace(/\s+/g, " "))));
    if (!row) throw new Error("no row");
    const level = Number(row.button.level) || 0;
    check("…its second line: skill · in · sells ⚡ (a recent rise) · time", /^Tailoring · [\d.]+[kMB]? in · sells [\d.]+[kMB]? ⚡ · \d+ (s|min|h)/.test(row?.line || ""), row?.line);
    // Sold over the last ~10–20 hours (the recent rise), never above the ask now.
    const sells = Number((row?.line || "").match(/sells ([\d.]+)M/)?.[1]);
    check("…priced from what it sold for lately (3.5M / 9.4M), not the week's (2.8M / 7.5M)", level ? Math.abs(sells - 9.38) < 0.1 : Math.abs(sells - 3.5) < 0.05, String(sells));
    await page.click(".mwia-oneoffs .mwia-oneoff-more summary");
    const detail = await page.$eval(".mwia-oneoffs .mwia-oneoff-more", (d) => d.textContent.replace(/\s+/g, " "));
    check("tap: how it is made, sold, and against skilling", /🔨 Made for .+ in .+\./.test(detail) && /💰 Sells for .+ \(prices of the last \d+ h\)\. \d+ sold in 7 d \(≈[\d.]+ a day\)(, ~[\d.]+ of them at the sellers' price)?, so \d+ take ~.+ – waiting asks for a \d+% margin, it has \d+%\./.test(detail) && /⚡ \d+% above its week – perhaps a short-lived shortage\./.test(detail) && /more than .+ \(.+\/day\) in the same time/.test(detail), detail);
    check("…what the best bid would lose only behind the tap", !/📉|sellers' price/.test(row.line), row.line);
    if (level) check("…+5: the enhancing attempts", /⚒ \+0 → \+5: ~\d+ attempts/.test(detail), detail);
    const fits = await page.evaluate(() => { const s = document.querySelector(".mwia-oneoffs-tab"); return s.scrollWidth <= s.clientWidth + 1; });
    check("the tab fits its width", fits);
    await page.screenshot({ path: path.join(shotDir, `oneoffs-1${process.env.MOBILE ? "-mobile" : ""}.png`) });
    // 🔍 Is it really worth it: one tap an order book, until the ones that decide it are read.
    await page.evaluate(() => { window.opened = []; window.MWITools = { shopping: { ready: true, openMarketplace: (hrid, lvl) => { window.opened.push(`${hrid}#${lvl || 0}`); return true; } } }; });
    const askOf = (hrid, lvl) => marketData[hrid][lvl]?.a;
    const bookFor = (hrid, lvl, asks) => send({ type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: hrid, orderBooks: lvl ? { 0: { asks: [], bids: [] }, [lvl]: { asks, bids: [] } } : [{ asks, bids: [] }] } });
    let taps = 0;
    for (; taps < 6 && (await page.$('.mwia-oneoffs [data-action="oneoff-check"]:not([disabled])')); taps++) {
        await page.evaluate(() => document.querySelector('.mwia-oneoffs [data-action="oneoff-check"]').click());
        const [hrid, lvl] = (await page.evaluate(() => window.opened.at(-1) || "")).split("#");
        if (!hrid) break;
        // The fabric is cheap for one only: the rest costs fifty times as much.
        await bookFor(hrid, Number(lvl), hrid === "/items/cotton_fabric" ? [{ price: 1e5, quantity: 1 }, { price: 5e6, quantity: 1000 }] : [{ price: askOf(hrid, Number(lvl)), quantity: 1e6 }]);
        await wait(page, () => !document.querySelector(".mwia-panel").classList.contains("mwia-hidden"), null, 6000);
        if (!taps) await page.screenshot({ path: path.join(shotDir, "oneoffs-1b-check.png") });
    }
    const opened = await page.evaluate(() => window.opened);
    check("🔍 opens what it sells for first, then the fabric", opened[0] === `${ROBE}#${level}` && opened.includes("/items/cotton_fabric#0"), opened.join());
    const verdict = await page.evaluate(() => document.querySelector(".mwia-oneoffs .mwia-row").textContent.replace(/\s+/g, " "));
    const said = verdict.match(/(✓ Worth it|✗ Not worth it now): ([+−][\d.]+[kMB]?) \(said (\+[\d.]+[kMB]?)\)/);
    check("…all read: worth it or not, against what the list said", !!said && said[2] !== said[3], verdict);
    check("…and that is the row's figure now", (await page.$eval(".mwia-oneoffs .mwia-row .mwia-row-num", (n) => n.textContent)).replace(/^[✓✗] /, "") === said?.[2]);
    check("…the button is done, and the row fits", await page.evaluate(() => { const r = document.querySelector(".mwia-oneoffs .mwia-row"); return r.querySelector('[data-action="oneoff-check"]').disabled && r.scrollWidth <= r.clientWidth + 1; }));
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: path.join(shotDir, "oneoffs-1c-checked.png") });
    await page.setViewport(process.env.MOBILE ? { width: 390, height: 844, deviceScaleFactor: 2 } : { width: 1300, height: 900 });
    for (const hrid of ["/items/cotton_fabric", "/items/cotton"]) await bookFor(hrid, 0, [{ price: askOf(hrid, 0), quantity: 1e9 }]);
    await page.evaluate(() => { delete window.MWITools; });
    // Not in the Skilling tab any more.
    await tab("skilling");
    await page.waitForSelector(".mwia-skill-row", { timeout: 60000 });
    check("…and gone from the Skilling tab", await page.evaluate(() => !document.querySelector(".mwia-oneoffs")));

    // The Make tab set to one tea setup for the plan: the list is worked out again, its best each with one setup for its
    // own chain – the robe still listed (with its setup if its chain has two jobs of a skill) or said to drop out.
    await tab("make");
    await page.waitForSelector("[data-make-teas]", { timeout: 60000 });
    await page.select("[data-make-teas]", "one");
    await tab("oneoffs");
    check("one setup: the list worked out again", await wait(page, () => !document.querySelector(".mwia-oneoffs.mwia-pending") && !!document.querySelector(".mwia-oneoffs") && !/Couldn't work them out/.test(document.querySelector(".mwia-oneoffs").textContent), null, 60000), await page.evaluate(() => document.querySelector(".mwia-oneoffs")?.textContent));
    const oneText = await page.evaluate(() => document.querySelector(".mwia-oneoffs")?.textContent.replace(/\s+/g, " ") || "");
    check("…the robe still there, or said to drop out with one setup", /Cotton Robe Top/.test(oneText) && (!!(await page.$(".mwia-oneoffs .mwia-row")) || /🍵 Not with one tea setup: .*Cotton Robe Top/.test(oneText)), oneText);
    console.log("worked out with one setup in", await page.$eval(".mwia-oneoffs", (s) => s.dataset.ms), "ms");
    await tab("make");
    await page.select("[data-make-teas]", "gold");
    await tab("oneoffs");
    await wait(page, () => !document.querySelector(".mwia-oneoffs.mwia-pending") && !!document.querySelector(".mwia-oneoffs .mwia-row"), null, 60000);
    await tab("skilling");
    await page.waitForSelector(".mwia-skill-row", { timeout: 60000 });

    // 🏠: a 💎 tile among Earn's four, and the one-off as a line in Now, opening the tab.
    await tab("home");
    check("🏠 Now: a 💎 line for the one-off", await wait(page, (name) => [...document.querySelectorAll(".mwia-home-line")].some((l) => l.textContent.includes("💎") && l.textContent.includes(`One-off: ${name}`) && l.dataset.tab === "oneoffs"), row.name, 60000), await page.evaluate(() => [...document.querySelectorAll(".mwia-home-line")].map((l) => l.textContent).join(" | ")));
    const tile = await page.evaluate(() => { const t = document.querySelector('.mwia-home-tile[data-tab="oneoffs"]'); const g = t?.closest(".mwia-home-grid"); return t && { text: t.querySelector(".mwia-home-s").textContent, four: g.classList.contains("mwia-home-grid4"), row: new Set([...g.children].map((c) => Math.round(c.getBoundingClientRect().top))).size }; });
    check("…the 💎 tile: the best one-off, Earn in one row of four", /^\+[\d.]+[kMB]?$/.test(tile?.text || "") && tile.four && tile.row === 1, JSON.stringify(tile));
    await page.screenshot({ path: path.join(shotDir, `oneoffs-0-home${process.env.MOBILE ? "-mobile" : ""}.png`) });
    await page.evaluate(() => [...document.querySelectorAll(".mwia-home-line")].find((l) => l.textContent.includes("💎")).click());
    await wait(page, () => !!document.querySelector('.mwia-oneoffs [data-action="oneoff-plan"]'), null, 60000);

    // 🔨: into the Make tab, made on top of what you have, at the +level by making and enhancing – and followed.
    await page.click('.mwia-oneoffs [data-action="oneoff-plan"]');
    check("🔨 opens the Make tab with the robe and the count", await wait(page, (n) => document.querySelector(".mwia-tab.mwia-active")?.dataset.tab === "make" && document.querySelector(".mwia-make-target")?.textContent.includes("Cotton Robe Top") && document.querySelector("[data-make-count]")?.value === n, row?.button?.count), await page.evaluate(() => document.querySelector(".mwia-make-target")?.textContent.replace(/\s+/g, " ")));
    check("…on top of what you have", await page.evaluate(() => !!document.querySelector("[data-make-extra]")?.checked));
    check("…📒 followed", await page.evaluate(() => /📒 followed/.test(document.querySelector(".mwia-make-target")?.textContent || "")));
    if (level) check("…+5 by make & enhance", await page.evaluate(() => /make & enhance/.test(document.querySelector(".mwia-make-chosen")?.textContent || "")), await page.evaluate(() => document.querySelector(".mwia-make-chosen")?.textContent));
    await page.screenshot({ path: path.join(shotDir, `oneoffs-2-make${process.env.MOBILE ? "-mobile" : ""}.png`) });
    // You make just one to see how it goes: the plan's count is the one followed.
    await page.evaluate(() => { const n = document.querySelector("[data-make-count]"); n.value = "1"; n.dispatchEvent(new Event("change", { bubbles: true })); });
    // Fabric bought for it by order (at 120k, 100k expected).
    await send({ type: "market_listings_updated", endMarketListings: [{ id: 5001, itemHrid: "/items/cotton_fabric", enhancementLevel: 0, isSell: false, price: 120000, orderQuantity: 10, filledQuantity: 10, createdTimestamp: new Date().toISOString() }] });

    await tab("oneoffs");
    const going = await page.evaluate(() => {
        const sec = document.querySelector(".mwia-oneoff-log:not(.mwia-oneoff-done)");
        const r = sec?.querySelector(".mwia-row");
        if (!r) return null;
        r.querySelector("details").open = true;
        return { h: sec.querySelector("h3").textContent, name: r.querySelector(".mwia-row-name").textContent, num: r.querySelector(".mwia-row-num").textContent, line: r.querySelector("summary").textContent, detail: r.querySelector("details").textContent.replace(/\s+/g, " "), first: sec === document.querySelector(".mwia-oneoffs-tab section") };
    });
    check("📒 On the go, first in the tab: the robe ×1 (the plan's count), ≈ expected", going?.h === "📒 On the go" && going.first && /^Cotton Robe Top( \+5)? ×1$/.test(going.name) && /^≈ \+[\d.]+[kMB]?$/.test(going.num) && /^🔨 in the making/.test(going.line), JSON.stringify(going));
    check("…what was expected, 💎's count against yours", /Expected .+: .+ a unit in, .+ sells for .+ a unit after tax/.test(going?.detail || "") && (row.button.count === "1" || going.detail.includes(`💎 said ×${row.button.count}; the plan makes 1.`)), going?.detail);
    check("…the fabric bought for it since", /🛒 Bought for it since: 10 Cotton Fabric – 1\.20?M \(expected 1[\d.]*M\)/.test(going?.detail || ""), going?.detail);

    // Made: ready to sell – on the tab and in 🏠 Now.
    const robeItem = (count) => ({ type: "items_updated", endCharacterItems: [{ itemHrid: ROBE, itemLocationHrid: INV, count, enhancementLevel: level, hash: `1::${INV}::${ROBE}::${level}` }] });
    await send(robeItem(1));
    await tab("home");
    check("🏠 Now: 💰 ready to sell", await wait(page, () => [...document.querySelectorAll(".mwia-home-line")].some((l) => /Ready to sell: Cotton Robe Top/.test(l.textContent) && l.dataset.tab === "oneoffs")), await page.evaluate(() => [...document.querySelectorAll(".mwia-home-line")].map((l) => l.textContent).join(" | ")));
    await tab("oneoffs");
    check("…and on the row", await page.evaluate(() => /^💰 ready – you have 1: list it/.test(document.querySelector(".mwia-oneoff-log summary")?.textContent || "")), await page.evaluate(() => document.querySelector(".mwia-oneoff-log summary")?.textContent));

    // 💰 List: the advisor closes; the robe on the marketplace, a sell listing for 1, priced one step under
    // others' lowest ask (an item selling 24+ a day would get the <8h price, as Sell all tests).
    check("…💰 on the row to list it", await page.evaluate(() => !!document.querySelector('.mwia-oneoff-log [data-action="oneoff-sell"]')));
    const ask = level ? 9.6e6 : 3.6e6;
    await page.evaluate((lvl, ask) => {
        document.body.insertAdjacentHTML("beforeend", '<div id="market" style="width:360px"></div>');
        const sellWindow = () => {
            const enh = lvl ? `<div>Enhancement Level</div><input class="enh" value="${lvl}">` : "";
            document.body.insertAdjacentHTML("beforeend", `<div class="listing-modal Modal_modalContainer__3B80m" style="position:fixed;top:40px;left:20px;z-index:99;width:300px;background:#111;padding:8px"><div class="MarketplacePanel_header__yahJo">Sell Listing</div>
                <div><svg><use href="/sprites/items.svg#cotton_robe_top"></use></svg></div>${enh}<div>Tradable range: ${lvl ? "7M – 12M" : "2.5M – 4.5M"}</div><div>Price (Best Sell Offer: <span class="MarketplacePanel_bestPrice__x">${ask}</span>)</div>
                <div class="MarketplacePanel_priceInputs__x"><button>Min</button><button>-</button><div class="field">${ask}</div><button>+</button><button>Max</button></div>
                <div>Quantity (You Have: 1)</div><div class="MarketplacePanel_quantityInputs__x"><button>1</button><input class="qty" value=""><button>Max</button></div>
                <button>Post Sell Listing</button></div>`);
            const field = document.querySelector(".listing-modal .field");
            const [priceMin, minus, plus, priceMax] = document.querySelectorAll(".listing-modal .MarketplacePanel_priceInputs__x button");
            const value = () => Number(field.firstChild.nodeValue.replace(/\s/g, ""));
            const set = (v) => (field.firstChild.nodeValue = String(v));
            const STEP = 50000;
            minus.onclick = () => set(Math.ceil(value() / STEP) * STEP - STEP);
            plus.onclick = () => set(Math.floor(value() / STEP) * STEP + STEP);
            priceMin.onclick = () => set(lvl ? 7e6 : 2.5e6);
            priceMax.onclick = () => set(lvl ? 12e6 : 4.5e6);
            const qty = document.querySelector(".listing-modal .qty");
            document.querySelector(".listing-modal .MarketplacePanel_quantityInputs__x button:last-child").onclick = () => (qty.value = "1");
        };
        // No game React here: the marketplace opens through MWITools' API, as on a page with it.
        window.MWITools = { shopping: { openMarketplace: (hrid, level) => {
            window.openedMarket = `${hrid}#${level}`;
            document.getElementById("market").innerHTML = '<div class="MarketplacePanel_marketplacePanel__x" style="width:360px;height:300px"><div style="display:flex"><button id="new-sell">+ New Sell Listing</button>' +
                '<div class="MarketplacePanel_currentItem__x"><svg width="40" height="40"><use href="/sprites/items.svg#cotton_robe_top"></use></svg></div><button>+ New Buy Listing</button></div></div>';
            document.getElementById("new-sell").onclick = sellWindow;
            return true;
        } } };
    }, level, ask);
    await page.click('.mwia-oneoff-log [data-action="oneoff-sell"]');
    check("💰: the advisor closes, the robe's marketplace at its +level", await wait(page, (want) => window.openedMarket === want && document.querySelector(".mwia-panel")?.closest(".mwia-hidden"), `${ROBE}#${level}`, 4000), await page.evaluate(() => window.openedMarket));
    // Others list at the ask (and one more above it); the game sends the book once the item is open.
    const books = { [level]: { asks: [{ price: ask, quantity: 2 }, { price: ask * 1.05, quantity: 3 }], bids: [{ price: ask * 0.8, quantity: 1 }] } };
    await send({ type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: ROBE, orderBooks: level ? { 0: { asks: [], bids: [] }, ...books } : [books[0]] } });
    await wait(page, () => /Post Sell Listing/.test(document.querySelector(".listing-modal .mwia-listprice-note")?.textContent || ""), null, 10000);
    const listed = await page.evaluate(() => ({
        note: document.querySelector(".listing-modal .mwia-listprice-note")?.textContent.replace(/\s+/g, " ").trim(),
        qty: document.querySelector(".listing-modal .qty")?.value,
        price: Number(document.querySelector(".listing-modal .field")?.firstChild.nodeValue),
    }));
    // Both sell under 24 a day (+0: 167 in the week, +5: 84): one step under the lowest ask.
    const under = listed.price === ask - 50000 && /^List at [\d.]+M – one step under the lowest ask \([\d.]+M\), first in line\. \+[\d.]+[kM] a unit after tax/.test(listed.note || "");
    check("…a sell listing for 1, one step under the lowest ask, with what a unit gives", listed.qty === "1" && under, JSON.stringify(listed));
    await page.screenshot({ path: path.join(shotDir, `oneoffs-2b-list${process.env.MOBILE ? "-mobile" : ""}.png`) });
    await page.evaluate(() => {
        document.querySelector(".listing-modal")?.remove();
        document.getElementById("market").innerHTML = "";
    });
    await page.click(".mwia-launcher");

    // Sold: listed at a price, filled; the item gone.
    const price = level ? 9.2e6 : 3.4e6;
    await send({ type: "market_listings_updated", endMarketListings: [{ id: 5002, itemHrid: ROBE, enhancementLevel: level, isSell: true, price, orderQuantity: 1, filledQuantity: 1, createdTimestamp: new Date().toISOString() }] });
    await send(robeItem(0));
    await tab("oneoffs");
    const done = await page.evaluate(() => {
        const sec = document.querySelector(".mwia-oneoff-done");
        const r = sec?.querySelector(".mwia-row");
        if (!r) return null;
        r.querySelector("details").open = true;
        return { going: !!document.querySelector(".mwia-oneoff-log:not(.mwia-oneoff-done)"), h: sec.querySelector("h3").textContent, sum: sec.querySelector(".mwia-oneoff-sum")?.textContent, num: r.querySelector(".mwia-row-num").textContent, line: r.querySelector("summary").textContent, detail: r.querySelector("details").textContent.replace(/\s+/g, " ") };
    });
    check("📒 How they went: sold, the real result", done && !done.going && done.h === "📒 How they went" && /^[+−][\d.]+[kMB]?$/.test(done.num) && /^✓ sold 1 for [\d.]+M · /.test(done.line), JSON.stringify(done));
    check("…against the expected, and why", /^1 sold: [+−][\d.]+[kMB]? real against \+[\d.]+[kMB]? expected/.test(done?.sum || "") && /💰 Sold 1 for .+ after tax \(expected .+\)\./.test(done.detail) && /= [+−][\d.]+[kMB]? on 1 sold, expected \+[\d.]+[kMB]? \(sale [+−].+, parts −.+\)\./.test(done.detail), done?.detail);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-oneoff-log") || "null"));
    check("…kept (and synced) with what its parts cost", kept?.jobs?.length === 1 && kept.jobs[0].done && kept.jobs[0].end === "sold" && kept.jobs[0].final?.paid === 1.2e6, JSON.stringify(kept?.jobs?.[0]?.final));
    await page.evaluate(() => document.querySelector(".mwia-oneoff-done")?.scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, `oneoffs-3-followed${process.env.MOBILE ? "-mobile" : ""}.png`) });
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
