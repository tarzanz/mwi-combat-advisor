// End-to-end check of the price history: seeds ten days of prices into the
// script's IndexedDB, then checks the box in a fake marketplace, the warning in
// the Skilling tab, and that a fresh market file is recorded.
// Usage: node test/price-history-browser-test.mjs <screenshot-dir>
// MOBILE=1 runs it at iPhone size. BROWSER_PATH picks another browser (Chromium).
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { shortCoins } from "../src/format.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const character = fixtureCharacter();
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: 0 });

// Market now: three times the vendor price. Linen Boots' history sits 30% lower,
// so it sells above its usual price now.
const ITEM = "/items/linen_boots";
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: item.sellPrice || 1 } };
// Linen Boots +3 has its own market and history.
marketData[ITEM][3] = { a: 9500, b: 8000 };
// Linen Fabric: asks at 1,000, two hours in eight at 1,040; 100 traded an hour at 990.
const FABRIC = "/items/linen_fabric";
marketData[FABRIC] = { 0: { a: 1040, b: 960, p: 990, v: 100 } };
const askNow = marketData[ITEM][0].a;
const usualAsk = Math.round(askNow / 1.3);
const usualBid = marketData[ITEM][0].b;
let fileTimestamp = 1700000000;

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script>
<style>body{background:#0b0e1a;color:#ddd;font-family:sans-serif}</style></head><body>
<div id="market" style="width:360px"></div>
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
        res.end(JSON.stringify({ marketData, timestamp: fileTimestamp }));
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
const wss = new WebSocketServer({ server });
const sockets = [];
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
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport(process.env.MOBILE ? { width: 390, height: 844 } : { width: 1300, height: 900 });
    await page.goto(url);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });

    // Ten days of history, a point every 2 hours, ending an hour ago.
    const seeded = await page.evaluate(async ({ item, usualAsk, usualBid }) => {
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
        // Linen Boots: one odd ask of 1B. Linen Gloves: only the last 18 hours, every hour – enough hours, too few days.
        for (let age = 10 * 24; age >= 0; age -= age < 18 ? 1 : 2) {
            const hour = nowHour - age;
            const fabric = hour % 8 < 2 ? 1040 : 1000;
            tx.objectStore("hourly").put({ hour, a: new Float32Array([age === 100 ? 1e9 : usualAsk, age < 18 ? 500 : NaN, 9000, fabric]), b: new Float32Array([usualBid, age < 18 ? 400 : NaN, 8000, 960]),
                p: new Float32Array([usualAsk, NaN, NaN, 990]), v: new Float32Array([age % 24 < 12 ? 6 : 2, NaN, NaN, 100]), sold: true });
            n++;
        }
        tx.objectStore("meta").put([item, "/items/linen_gloves", item + "+3", "/items/linen_fabric"], "items");
        await new Promise((r) => (tx.oncomplete = r));
        db.close();
        return n;
    }, { item: ITEM, usualAsk, usualBid });
    check("history seeded", seeded > 100, `${seeded} points`);
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });

    // Opening the Skilling tab fetches prices, which are recorded too.
    await page.click(".mwia-launcher");
    await page.click('[data-tab="skilling"]');
    await page.waitForSelector(".mwia-skill-row", { timeout: 8000 });
    await page.select('[data-setting="skillingSkill"]', "tailoring");
    await new Promise((r) => setTimeout(r, 300));
    // Linen Boots' price is capped at its usual one, which leaves a thin margin: Away lists it under Show all.
    await page.$eval('[data-action="skilling-all"]', (b) => b.click()).catch(() => null);
    await page.waitForSelector('.mwia-skill-row[data-hrid="/actions/tailoring/linen_boots"]', { timeout: 8000 }).catch(() => null);
    const warn = await page.$eval('.mwia-skill-row[data-hrid="/actions/tailoring/linen_boots"] .mwia-skill-name .mwia-warn', (n) => n.title).catch(() => "");
    const bootsRow = await page.evaluate(() => { const r = document.querySelector('.mwia-skill-row[data-hrid="/actions/tailoring/linen_boots"]'); return r ? r.querySelector(".mwia-skill-name")?.textContent.slice(0, 120) + " | warns: " + [...r.querySelectorAll(".mwia-warn")].map((w) => w.title || w.textContent).join(" / ") : "no Linen Boots row; rows: " + [...document.querySelectorAll(".mwia-skill-row")].map((x) => x.dataset.hrid.split("/").pop()).join(","); });
    check("Skilling warns when the selling price is above usual", /Linen Boots sells 30% above its usual price \(7-day median /.test(warn), warn || bootsRow);
    const recorded = await page.evaluate(() => new Promise((resolve) => {
        const req = indexedDB.open("mwia-price-history", 1);
        req.onsuccess = () => {
            const tx = req.result.transaction(["meta"], "readonly");
            const get = tx.objectStore("meta").get("last");
            get.onsuccess = () => resolve(get.result);
        };
    }));
    check("fresh market file recorded", recorded === fileTimestamp, String(recorded));
    // The new hour is stored as changes from the old full hour before it (a key record on a new day).
    const storedNow = await page.evaluate(() => new Promise((resolve) => {
        const req = indexedDB.open("mwia-price-history", 1);
        req.onsuccess = () => {
            const tx = req.result.transaction(["hourly", "meta"], "readonly");
            const all = tx.objectStore("hourly").getAll();
            const items = tx.objectStore("meta").get("items");
            tx.oncomplete = () => {
                const last = all.result[all.result.length - 1];
                const before = all.result[all.result.length - 2];
                resolve({ idx: last.idx ? last.idx.length : null, count: last.count, key: last.key, newDay: Math.floor(last.hour / 24) !== Math.floor(before.hour / 24), oldFormat: !before.idx });
            };
        };
    }));
    check("new hours are stored as changes after old full ones", storedNow.idx !== null && storedNow.oldFormat && storedNow.key === storedNow.newDay, JSON.stringify(storedNow));

    // The marketplace: the open item's usual price, trend and chart.
    await page.click(".mwia-header [data-action=close]");
    await page.evaluate(() => {
        // Like the game: a tab that scrolls, in it a column as high as the tab whose order book takes what is left
        // (and scrolls itself, so it can shrink to nothing); the item icon sits between the sell and buy buttons in one row.
        document.getElementById("market").innerHTML = '<div class="MarketplacePanel_marketplacePanel__x" style="width:360px;height:420px"><div class="TabPanel_tabPanel__x" style="height:100%;overflow:auto"><div class="MarketplacePanel_marketListings__x" style="height:100%;display:flex;flex-direction:column">' +
            '<div class="MarketplacePanel_infoContainer__x"><div>Tradable range: 1200 – 1470</div><div class="row" style="display:flex;justify-content:space-between;align-items:center;width:60%;margin:auto"><button>+ New Sell Listing</button>' +
            '<div class="MarketplacePanel_currentItem__x" style="width:60px"><svg width="40" height="40"><use href="/sprites/items.svg#linen_boots"></use></svg>2084</div><button>+ New Buy Listing</button></div></div>' +
            '<div class="MarketplacePanel_orderBook__x" style="flex-grow:1;overflow:auto"><div style="height:600px">order book</div></div></div></div></div>';
    });
    await page.waitForSelector(".mwia-history", { timeout: 4000 }).catch(() => null);
    await page.waitForFunction(() => /Ask/.test(document.querySelector(".mwia-history")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const box = await page.$eval(".mwia-history-medians", (n) => n.textContent.replace(/\s+/g, " ").trim()).catch(() => "");
    check("marketplace shows the usual price: the 7- and 30-day medians and what sells a day", box.startsWith(`Median 7 d: ask ${shortCoins(usualAsk)}, bid ${shortCoins(usualBid)} · 30 d: ask ${shortCoins(usualAsk)}, bid ${shortCoins(usualBid)} · sold ≈`) && /sold ≈\d+ a day/.test(box), box);
    const placed = await page.evaluate(() => {
        const box = document.querySelector(".mwia-history");
        return { width: box.getBoundingClientRect().width, height: box.getBoundingClientRect().height, inRow: !!box.closest(".row"), beforeRow: !!box.nextElementSibling?.querySelector(".row") };
    });
    check("box sits above the button row, full width", placed.width >= 340 && !placed.inRow && placed.beforeRow, JSON.stringify(placed));
    check("box is only as tall as its content in a column layout", placed.height < 260, JSON.stringify(placed));
    // Folded: one summary line; the table and chart open under it.
    const folded = await page.$eval(".mwia-history", (n) => ({ sum: n.querySelector(".mwia-history-sum")?.textContent.replace(/\s+/g, " ").trim(), height: n.getBoundingClientRect().height, open: n.querySelector("details").open }));
    check("folded box: a summary line and little height", !folded.open && folded.height < 110 && folded.sum === `Ask ${shortCoins(askNow)} +30% above → · Bid ${shortCoins(usualBid)} +0% usual → · swings ±0%`, JSON.stringify(folded));
    await page.click(".mwia-history-more summary");
    await page.waitForFunction(() => document.querySelectorAll(".mwia-history polyline").length === 2, { timeout: 4000 }).catch(() => null);
    check("marketplace chart drawn when unfolded", await page.$$eval(".mwia-history polyline", (lines) => lines.length === 2) && await page.$eval(".mwia-history details", (d) => d.open));
    // The order book keeps its room under the unfolded box: the tab scrolls down to it.
    const layout = await page.evaluate(() => {
        const tab = document.querySelector(".TabPanel_tabPanel__x");
        const book = document.querySelector(".MarketplacePanel_orderBook__x");
        tab.scrollTop = 9999;
        const out = { scrolled: tab.scrollTop, book: book.getBoundingClientRect().height, seen: tab.getBoundingClientRect().bottom - book.getBoundingClientRect().top };
        tab.scrollTop = 0;
        return out;
    });
    check("unfolded: the tab scrolls past the box to the orders", layout.scrolled > 0 && layout.book >= 260 && layout.seen >= 250, JSON.stringify(layout));
    check("an odd ask is left out and told", /1 odd price left out \(1\.00B\)/.test(await page.$eval(".mwia-history", (n) => n.textContent)));
    // The crosshair: the moment under the pointer, and the medians again when it leaves.
    const chart = await page.$eval(".mwia-history-chart", (n) => { const r = n.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, w: r.width }; });
    await page.mouse.move(chart.x + chart.w * 0.3, chart.y);
    const pointed = await page.$eval(".mwia-history", (n) => ({ text: n.querySelector(".mwia-history-medians").textContent, cross: n.querySelector(".mwia-history-cross").getBoundingClientRect().left, height: n.querySelector(".mwia-history-cross").getBoundingClientRect().height }));
    check("pointing at the chart tells that moment", new RegExp(`^[A-Z][a-z]{2} \\d{1,2}, \\d\\d:\\d\\d · ask ${shortCoins(usualAsk)} · bid ${shortCoins(usualBid)} · sold \\d+ that hour$`).test(pointed.text) && Math.abs(pointed.cross - (chart.x + chart.w * 0.3)) < 4 && pointed.height > 70, JSON.stringify(pointed));
    await page.screenshot({ path: path.join(shotDir, "history-1-crosshair.png") });
    await page.mouse.move(chart.x + 5, 5);
    check("leaving the chart brings the medians back", await page.$eval(".mwia-history", (n) => /^Median 7 d/.test(n.querySelector(".mwia-history-medians").textContent) && n.querySelector(".mwia-history-cross").hidden));
    // What sold a day, as bars under the prices on the same dates, the most at the side.
    const volume = await page.$eval(".mwia-history", (n) => ({ bars: n.querySelectorAll(".mwia-history-volume rect").length, most: n.querySelector(".mwia-history-vol-scale span")?.textContent, heights: [...n.querySelectorAll(".mwia-history-volume rect")].map((r) => Number(r.getAttribute("height"))) }));
    check("volume bars under the chart", volume.bars > 20 && /^\d+\/d$/.test(volume.most || "") && Math.max(...volume.heights) > 17 && Math.min(...volume.heights) < 10, JSON.stringify({ ...volume, heights: volume.heights.slice(0, 6) }));
    // Axes: the highest price at the top and the lowest at the bottom, dates along the bottom.
    const axes = await page.$eval(".mwia-history", (n) => ({ y: [...n.querySelectorAll(".mwia-history-y span")].map((s) => s.textContent), x: [...n.querySelectorAll(".mwia-history-x span")].map((s) => s.textContent), yTop: n.querySelector(".mwia-history-y span")?.getBoundingClientRect().top, yBottom: n.querySelector(".mwia-history-y span:last-child")?.getBoundingClientRect().top }));
    check("chart: prices up the side, dates along the bottom", axes.y[0] === shortCoins(askNow) && axes.y[1] === shortCoins(usualBid) && axes.yTop < axes.yBottom && axes.x.length === 3 && axes.x.every((d) => /^[A-Z][a-z]{2} \d{1,2}$/.test(d)), JSON.stringify(axes));
    await page.screenshot({ path: path.join(shotDir, "history-1-market.png") });
    // Export: prepare, then copy the CSV.
    await browser.defaultBrowserContext().overridePermissions(url, ["clipboard-read", "clipboard-write", "clipboard-sanitized-write"]).catch(() => null);
    await page.click(".mwia-history-data summary");
    await page.click('.mwia-history [data-history-export="prepare"]');
    await page.waitForSelector('.mwia-history [data-history-export="copy"]', { timeout: 4000 }).catch(() => null);
    const ready = await page.$eval(".mwia-history-export", (n) => n.textContent.replace(/\s+/g, " ")).catch(() => "");
    check("export prepared", /\d+ items · \d+ hours · 0 days · \d+ kB/.test(ready), ready);
    await page.click('.mwia-history [data-history-export="copy"]');
    await page.waitForFunction(() => /Copied|Could not copy/.test(document.querySelector(".mwia-history")?.textContent || ""), { timeout: 3000 }).catch(() => null);
    const copied = await page.evaluate(() => navigator.clipboard.readText().catch((e) => "error " + e.message));
    check("export copies the CSV", copied.startsWith("# MWI Advisor price history") && copied.includes(",hours,sold_mean,sold_hours,sold_price\n") && copied.includes(`,linen_boots,${usualAsk},${usualBid}`) && /\nhour,\d{4}-\d\d-\d\dT\d\d,linen_gloves,500,400\n/.test(copied), copied.slice(0, 200));
    await page.click('.mwia-history [data-range="365"]');
    await new Promise((r) => setTimeout(r, 600));
    check("1-year view", await page.$eval('.mwia-history [data-range="365"]', (b) => b.classList.contains("mwia-active")));

    check("the range is kept, to sync", (await page.evaluate(() => localStorage.getItem("mwia-chart-range"))) === "365");

    // A +level: its own prices and history, from the "+3" on the icon.
    await page.evaluate(() => {
        document.querySelector('[class*="MarketplacePanel_currentItem"]').innerHTML = '<svg><use href="/sprites/items.svg#linen_boots"></use></svg><div><span>+3</span></div><span>2084</span>';
    });
    await page.waitForFunction(() => /\+3/.test(document.querySelector(".mwia-history-head")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const plus = await page.$eval(".mwia-history", (n) => ({ head: n.querySelector(".mwia-history-head")?.textContent.replace(/\s+/g, " "), sum: n.querySelector(".mwia-history-sum")?.textContent.replace(/\s+/g, " ").trim() })).catch(() => ({}));
    check("the next item starts folded", await page.$eval(".mwia-history", (n) => !n.querySelector("details").open && !n.classList.contains("mwia-history-open")));
    check("a +level shows its own prices", /Usual price \+3/.test(plus.head || "") && plus.sum?.startsWith(`Ask ${shortCoins(9500)} +6% usual`) && plus.sum.includes(`Bid ${shortCoins(8000)} +0% usual`), JSON.stringify(plus));

    // An item with enough hours but not two days shows preliminary numbers.
    await page.evaluate(() => {
        document.querySelector('[class*="MarketplacePanel_currentItem"]').innerHTML = '<svg><use href="/sprites/items.svg#linen_gloves"></use></svg> Linen Gloves';
    });
    await page.waitForFunction(() => /preliminary/.test(document.querySelector(".mwia-history")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const prelim = await page.$eval(".mwia-history", (n) => n.textContent.replace(/\s+/g, " ")).catch(() => "");
    check("enough hours but too few days: preliminary numbers", /preliminary · ready in about 1\.3 days/.test(prelim) && /Preliminary: 12 h ✓ · 0\.7 of 2 days · ready in about 1\.3 days\./.test(prelim) && /Ask 1,728 \+246% above/.test(prelim) && /Median 7 d: ask 500, bid 400/.test(prelim) && /Only \d+ h over 0\.\d days/.test(prelim), prelim.slice(0, 300));
    await page.screenshot({ path: path.join(shotDir, "history-2-preliminary.png") });

    // Another item without history says it is still collecting.
    await page.evaluate(() => {
        document.querySelector('[class*="MarketplacePanel_currentItem"]').innerHTML = '<svg><use href="/sprites/items.svg#cotton"></use></svg> Cotton';
    });
    await page.waitForFunction(() => /collecting/.test(document.querySelector(".mwia-history")?.textContent || ""), { timeout: 4000 }).catch(() => null);
    const collecting = await page.$eval(".mwia-history", (n) => n.textContent).catch(() => "");
    check("an item with little history says it is collecting", /collecting: 1 of 12 h · 0\.0 of 2 days · ready in about 2 days and 11 more h with the game open/.test(collecting), collecting.slice(0, 120));

    // A sell listing window: the prices that sell within 1, 8 and 24 h, from the hours above and the order book.
    const fabricBook = { type: "market_item_order_books_updated", marketItemOrderBooks: { itemHrid: FABRIC, orderBooks: [{ asks: [{ price: 1040, quantity: 50 }, { price: 1080, quantity: 500 }], bids: [{ price: 960, quantity: 100 }] }] } };
    for (const socket of sockets) socket.send(JSON.stringify(fabricBook));
    await page.waitForFunction(() => window.lastType === "market_item_order_books_updated");
    await page.evaluate(() => {
        // Like the game's window (steps of 10 here, the range shortened and run on into the next label as in the game's text), at phone width.
        document.body.insertAdjacentHTML("beforeend", `<div class="listing-modal Modal_modalContainer__3B80m" style="position:fixed;top:40px;left:50px;z-index:99;width:280px;background:#111;padding:8px"><div class="MarketplacePanel_header__yahJo">Sell Listing</div>
            <div><svg><use href="/sprites/items.svg#linen_fabric"></use></svg></div><div>Tradable range: 900 – 1.2K</div><div>Price (Best Sell Offer: <span class="MarketplacePanel_bestPrice__x">1 040</span>)</div>
            <div class="MarketplacePanel_priceInputs__x"><button>Min</button><button>-</button><div class="field">1 040</div><button>+</button><button>Max</button></div>
            <div>Quantity (You Have: 20)</div><div><button>1</button><input class="qty" value="20"><button>Max</button></div>
            <button>Post Sell Listing</button></div>`);
        const input = document.querySelector(".listing-modal .field");
        const [, minus, plus] = document.querySelectorAll(".listing-modal .MarketplacePanel_priceInputs__x button");
        const value = () => Number(input.firstChild.nodeValue.replace(/\s/g, ""));
        const set = (v) => (input.firstChild.nodeValue = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
        minus.onclick = () => set(Math.ceil(value() / 10) * 10 - 10);
        plus.onclick = () => set(Math.floor(value() / 10) * 10 + 10);
    });
    const listing = () => page.evaluate(() => ({
        buttons: [...document.querySelectorAll(".listing-modal .mwia-listprice button")].map((b) => `${b.querySelector("b").textContent} ${b.querySelector("small").textContent}`),
        titles: [...document.querySelectorAll(".listing-modal .mwia-listprice button")].map((b) => b.title),
        price: document.querySelector(".listing-modal .field").textContent.replace(/\s/g, ""),
    }));
    await page.waitForFunction(() => document.querySelectorAll(".listing-modal .mwia-listprice button").length === 5, { timeout: 4000 }).catch(() => null);
    const horizons = await listing();
    // The ask stands at 1,040, a peak: in the hours that started there it was back at 1,000 the next hour.
    check("listing window: match, wall and the prices for 1, 8 and 24 h", JSON.stringify(horizons.buttons) === JSON.stringify(["Match 1,040", "Wall < 1,080", "<1h 1,000", "<8h 1,040", "<24h 1,040"]), JSON.stringify(horizons.buttons));
    check("a horizon says what it rests on", /^At 1,000\. A 75% chance that 70% of 20 sells within 1 h – it did in \d+% of \d+ past stretches of 1 h, the newest counting most\. Buyers take about \d+ an hour .*laid on today's/.test(horizons.titles[2]), horizons.titles[2]);
    const rows = await page.$eval(".listing-modal .mwia-listprice-buttons", (n) => new Set([...n.children].map((b) => Math.round(b.getBoundingClientRect().top))).size);
    check("five buttons fit one row at phone width", rows === 1, `${rows} rows`);
    await page.screenshot({ path: path.join(shotDir, "history-3-listing.png") });
    await page.click('.listing-modal [data-listprice="2"]');
    await page.waitForFunction(() => document.querySelector(".listing-modal .field").textContent.replace(/\s/g, "") === "1000", { timeout: 4000 }).catch(() => null);
    check("<1h: stepped to its price", (await listing()).price === "1000", (await listing()).price);
    // On a phone too the tap only fills in the price: no text over the window's Post button. ⓘ says why, in short, above the box.
    await page.evaluate(() => { window.realMatch = window.matchMedia; window.matchMedia = (q) => (/hover: none/.test(q) ? { matches: true } : window.realMatch(q)); });
    await page.click('.listing-modal [data-listprice="2"]');
    await new Promise((r) => setTimeout(r, 900));
    check("a tap on a price opens no text over the window", !(await page.$(".mwia-tip-pop")));
    await page.waitForSelector(".listing-modal .mwia-listprice-why", { timeout: 4000 }).catch(() => null);
    await page.click(".listing-modal .mwia-listprice-why").catch(() => null);
    const tipNow = await page.evaluate(() => { const t = document.querySelector(".mwia-tip-pop"); const box = document.querySelector(".listing-modal .mwia-listprice").getBoundingClientRect(); return t && { text: t.textContent, over: t.getBoundingClientRect().bottom <= box.top + 1 || t.getBoundingClientRect().top <= 9 }; });
    check("ⓘ says why in short, not under the box", !!tipNow && /^<1h: sold in time in \d+% of the past week's 1 h stretches\. Buyers take about [\d,]+ an hour\.$/.test(tipNow.text) && tipNow.over, JSON.stringify(tipNow));
    await page.screenshot({ path: path.join(shotDir, "history-3b-why.png") });
    await page.evaluate(() => { window.matchMedia = window.realMatch; });
    // 2,000 is far more than buyers take in a day: first in line, with how long all of it takes;
    // in 24 h only the best bid (960) would do, 8% down – first in line there too, the bid a button of its own.
    await page.evaluate(() => (document.querySelector(".listing-modal .qty").value = "2000"));
    await page.waitForFunction(() => document.querySelectorAll(".listing-modal .mwia-slow").length === 4, { timeout: 4000 }).catch(() => null);
    const tooMany = await listing();
    const slow = await page.$$eval(".listing-modal .mwia-slow", (n) => n.map((s) => s.textContent));
    check("too many to sell in time: first in line, and about how long", JSON.stringify(tooMany.buttons.slice(2)) === JSON.stringify(["<1h < 1,040", "<8h < 1,040", "<24h < 1,040", "Bid 960"]) && slow.length === 4 && slow.slice(0, 2).every((s) => /^≈\d+ h$/.test(s)) && slow[3] === "−8%" && /^2,000 is more than buyers take in 8 h at any price: first in line, one step under the best offer \(1,040\)\. All 2,000 take about \d+ h/.test(tooMany.titles[3]) && /^Only the best bid \(960, −8%\) is 75% sure within 24 h/.test(tooMany.titles[4]) && /^Sell to the buy orders now: the best bid, 960, −8% against the lowest ask\. 100 of 2,000 go at once, the rest is first in line\./.test(tooMany.titles[5]), JSON.stringify({ tooMany, slow }));
    const slowRows = await page.$eval(".listing-modal .mwia-listprice-buttons", (n) => ({ rows: new Set([...n.children].map((b) => Math.round(b.getBoundingClientRect().top))).size, fits: [...n.children].every((b) => b.scrollWidth <= b.clientWidth + 1) && n.scrollWidth <= n.clientWidth + 1 }));
    check("with the bid's button: at most two rows, nothing cut", slowRows.rows <= 2 && slowRows.fits, JSON.stringify(slowRows));
    await page.screenshot({ path: path.join(shotDir, "history-4-slow.png") });
    await page.click('.listing-modal [data-listprice="3"]');
    await page.waitForFunction(() => document.querySelector(".listing-modal .field").textContent.replace(/\s/g, "") === "1030", { timeout: 4000 }).catch(() => null);
    check("a slow price is still put in: one step under the best offer", (await listing()).price === "1030", (await listing()).price);
    await page.evaluate(() => document.querySelector(".listing-modal").remove());

    // Sell all · 8 h price: an item's menu → its marketplace → a new sell listing → Max → the <8h price.
    await page.evaluate(() => {
        // Like the game: the item gets Item_selected and its menu opens in a popover elsewhere in the page.
        document.body.insertAdjacentHTML("beforeend", `<div class="Inventory_items__x" style="position:fixed;top:10px;right:10px"><div class="Item_itemContainer__x"><div class="Item_item__x Item_clickable__x" id="fabric-item"><svg width="30" height="30"><use href="/sprites/items.svg#linen_fabric"></use></svg><div class="Item_count__x">20</div></div></div></div>`);
        const item = document.getElementById("fabric-item");
        const sellWindow = () => {
            document.body.insertAdjacentHTML("beforeend", `<div class="listing-modal Modal_modalContainer__3B80m" style="position:fixed;top:40px;left:50px;z-index:99;width:280px;background:#111;padding:8px"><div class="MarketplacePanel_header__yahJo">Sell Listing</div>
                <div><svg><use href="/sprites/items.svg#linen_fabric"></use></svg></div><div>Tradable range: 900 – 1.2K</div><div>Price (Best Sell Offer: <span class="MarketplacePanel_bestPrice__x">1 040</span>)</div>
                <div class="MarketplacePanel_priceInputs__x"><button>Min</button><button>-</button><div class="field">1 040</div><button>+</button><button>Max</button></div>
                <div>Quantity (You Have: 20)</div><div class="MarketplacePanel_quantityInputs__x"><button>1</button><input class="qty" value="1"><button>Max</button></div>
                <button>Post Sell Listing</button></div>`);
            const field = document.querySelector(".listing-modal .field");
            const [priceMin, minus, plus, priceMax] = document.querySelectorAll(".listing-modal .MarketplacePanel_priceInputs__x button");
            const value = () => Number(field.firstChild.nodeValue.replace(/\s/g, ""));
            const set = (v) => (field.firstChild.nodeValue = String(v).replace(/\B(?=(\d{3})+(?!\d))/g, " "));
            minus.onclick = () => set(Math.ceil(value() / 10) * 10 - 10);
            plus.onclick = () => set(Math.floor(value() / 10) * 10 + 10);
            priceMin.onclick = () => set(900);
            priceMax.onclick = () => set(1200);
            const qty = document.querySelector(".listing-modal .qty");
            document.querySelector(".listing-modal .MarketplacePanel_quantityInputs__x button:last-child").onclick = () => (qty.value = "20");
        };
        item.onclick = () => {
            item.classList.add("Item_selected__x");
            document.body.insertAdjacentHTML("beforeend", `<div class="MuiPopper-root" style="position:fixed;top:60px;right:10px;width:200px;background:#222"><div class="Item_actionMenu__x"><div class="Item_itemInfo__x"><span class="Item_count__x">20</span><span class="Item_name__x"> Linen Fabric </span><span class="Item_enhancementLevel__x"></span></div>
                <button class="Button_button__x Button_fullWidth__x" id="view-market">View Marketplace</button><button class="Button_button__x Button_fullWidth__x">Link To Chat</button></div></div>`);
            document.getElementById("view-market").onclick = () => {
                window.viewedMarket = Date.now();
                document.querySelector(".MuiPopper-root").remove();
                item.classList.remove("Item_selected__x");
                document.getElementById("market").innerHTML = '<div class="MarketplacePanel_marketplacePanel__x" style="width:360px;height:400px"><div style="display:flex"><button id="new-sell">+ New Sell Listing</button>' +
                    '<div class="MarketplacePanel_currentItem__x"><svg width="40" height="40"><use href="/sprites/items.svg#linen_fabric"></use></svg></div><button>+ New Buy Listing</button></div></div>';
                document.getElementById("new-sell").onclick = sellWindow;
            };
        };
    });
    await page.click("#fabric-item");
    await page.waitForSelector(".Item_actionMenu__x .mwia-quicksell", { timeout: 4000 }).catch(() => null);
    const menu = await page.$$eval(".Item_actionMenu__x button", (b) => b.map((x) => ({ text: x.textContent, cls: x.className })));
    check("the item menu has Sell all · 8 h price just under View Marketplace, in the game's button style", menu[1]?.text === "🧭 Sell all · 8 h price" && menu[0]?.text === "View Marketplace" && menu[1].cls.startsWith(menu[0].cls), JSON.stringify(menu));
    await page.click(".mwia-quicksell");
    // The game sends the fresh order book after the marketplace opens the item.
    await page.waitForFunction(() => window.viewedMarket, { timeout: 4000 }).catch(() => null);
    for (const socket of sockets) socket.send(JSON.stringify(fabricBook));
    await page.waitForFunction(() => /Post Sell Listing/.test(document.querySelector(".listing-modal .mwia-listprice-note")?.textContent || ""), { timeout: 10000 }).catch(() => null);
    const sold = await page.evaluate(() => ({
        note: document.querySelector(".listing-modal .mwia-listprice-note")?.textContent.replace(/\s+/g, " ").trim(),
        qty: document.querySelector(".listing-modal .qty")?.value,
        price: document.querySelector(".listing-modal .field")?.textContent.replace(/\s/g, ""),
        menuGone: !document.querySelector(".Item_actionMenu__x"),
    }));
    check("Sell all: the marketplace, a new sell listing, Max and the <8h price filled in", sold.menuGone && sold.qty === "20" && sold.price === "1040" && sold.note === "Sell all 20 at 1,040. Check and tap Post Sell Listing.", JSON.stringify(sold));
    await page.screenshot({ path: path.join(shotDir, "history-5-sell-all.png") });
    await page.evaluate(() => document.querySelector(".listing-modal").remove());

    // Closing the market removes the box.
    await page.evaluate(() => (document.getElementById("market").innerHTML = ""));
    await new Promise((r) => setTimeout(r, 800));
    check("box goes with the market", !(await page.$(".mwia-history")));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
