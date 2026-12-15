// 💎 One-offs in the Skilling tab: an expensive item made a few at a time,
// enhanced first when that pays, priced from what it sold for lately (a recent
// rise marked ⚡), and 🔨 into the Make tab.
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
new WebSocketServer({ server }).on("connection", (s) => s.send(JSON.stringify(character)));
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
    await page.click('[data-tab="skilling"]');
    await page.waitForSelector(".mwia-skill-row", { timeout: 60000 });
    await page.select('[data-setting="skillingSkill"]', "tailoring");
    check("💎 One-offs under Best now", await wait(page, () => {
        const h = [...document.querySelectorAll(".mwia-panel h3")].map((x) => x.textContent);
        return h.indexOf("💎 One-offs") === h.indexOf("Best now") + 1;
    }, null, 60000), await page.evaluate(() => [...document.querySelectorAll(".mwia-panel h3")].map((x) => x.textContent).join(" | ")));
    check("…worked out after the list shows, then filled in", await wait(page, () => !document.querySelector(".mwia-oneoffs.mwia-pending") && !!document.querySelector(".mwia-oneoffs .mwia-row"), null, 60000));
    console.log("worked out in", await page.$eval(".mwia-oneoffs", (s) => s.dataset.ms), "ms");
    const row = await page.evaluate(() => {
        const r = document.querySelector(".mwia-oneoffs .mwia-row");
        return r && { name: r.querySelector(".mwia-row-name").textContent, num: r.querySelector(".mwia-row-num").textContent, line: r.querySelector(".mwia-oneoff-more summary").textContent, button: { ...r.querySelector('[data-action="oneoff-plan"]')?.dataset } };
    });
    check("a row for the robe: name ×count, +profit", /^Cotton Robe Top( \+5)? ×\d+$/.test(row?.name || "") && /^\+[\d.]+[kMB]?$/.test(row?.num || ""), JSON.stringify(row) + " " + (await page.evaluate(() => document.querySelector(".mwia-oneoffs")?.textContent.replace(/\s+/g, " "))));
    if (!row) throw new Error("no row");
    check("…its second line: skill · in · sells ⚡ (a recent rise) · time", /^Tailoring · [\d.]+[kMB]? in · sells [\d.]+[kMB]? ⚡ · \d+ (s|min|h)/.test(row?.line || ""), row?.line);
    // Sold over the last ~10–20 hours (the recent rise), never above the ask now.
    const sells = Number((row?.line || "").match(/sells ([\d.]+)M/)?.[1]);
    check("…priced from what it sold for lately (3.5M / 9.4M), not the week's (2.8M / 7.5M)", row?.name.includes("+5") ? Math.abs(sells - 9.38) < 0.1 : Math.abs(sells - 3.5) < 0.05, String(sells));
    await page.click(".mwia-oneoffs .mwia-oneoff-more summary");
    const detail = await page.$eval(".mwia-oneoffs .mwia-oneoff-more", (d) => d.textContent.replace(/\s+/g, " "));
    check("tap: how it is made, sold, and against skilling", /🔨 Made for .+ in .+\./.test(detail) && /💰 Sells for .+ \(prices of the last \d+ h\)\. About [\d.]+ sell a day/.test(detail) && /⚡ \d+% above its week – perhaps a short-lived shortage\./.test(detail) && /more than .+ \(.+\/h\) in the same time/.test(detail), detail);
    if (row?.name.includes("+5")) check("…+5: the enhancing attempts", /⚒ \+0 → \+5: ~\d+ attempts/.test(detail), detail);
    // For gold, not a skill: the same row whichever skill the tab shows (Enhancing too).
    for (const other of ["foraging", "enhancing"]) {
        await page.select('[data-setting="skillingSkill"]', other);
        check(`…the same row with ${other} picked`, await wait(page, (name) => document.querySelector(".mwia-oneoffs .mwia-row-name")?.textContent === name, row.name, 60000), await page.evaluate(() => document.querySelector(".mwia-oneoffs")?.textContent.slice(0, 120)));
    }
    await page.select('[data-setting="skillingSkill"]', "tailoring");
    await wait(page, () => !!document.querySelector(".mwia-oneoffs .mwia-oneoff-more"), null, 60000);
    await page.evaluate(() => { const d = document.querySelector(".mwia-oneoffs .mwia-oneoff-more"); if (!d.open) d.querySelector("summary").click(); });
    const fits = await page.evaluate(() => { const s = document.querySelector(".mwia-oneoffs"); return s.scrollWidth <= s.clientWidth + 1; });
    check("the section fits its width", fits);
    await page.evaluate(() => document.querySelector(".mwia-oneoffs").scrollIntoView());
    await page.screenshot({ path: path.join(shotDir, `oneoffs-1${process.env.MOBILE ? "-mobile" : ""}.png`) });

    // 🏠: the one-off as a line in Now, opening Skilling.
    await page.click('[data-tab="home"]');
    check("🏠 Now: a 💎 line for the one-off", await wait(page, (name) => [...document.querySelectorAll(".mwia-home-line")].some((l) => l.textContent.includes("💎") && l.textContent.includes(`One-off: ${name}`) && l.dataset.tab === "skilling"), row.name, 60000), await page.evaluate(() => [...document.querySelectorAll(".mwia-home-line")].map((l) => l.textContent).join(" | ")));
    await page.screenshot({ path: path.join(shotDir, `oneoffs-0-home${process.env.MOBILE ? "-mobile" : ""}.png`) });
    await page.evaluate(() => [...document.querySelectorAll(".mwia-home-line")].find((l) => l.textContent.includes("💎")).click());
    await wait(page, () => !!document.querySelector('.mwia-oneoffs [data-action="oneoff-plan"]'), null, 60000);

    // 🔨: into the Make tab, made on top of what you have, at the +level by making and enhancing.
    await page.click('.mwia-oneoffs [data-action="oneoff-plan"]');
    check("🔨 opens the Make tab with the robe and the count", await wait(page, (n) => document.querySelector(".mwia-tab.mwia-active")?.dataset.tab === "make" && document.querySelector(".mwia-make-target")?.textContent.includes("Cotton Robe Top") && document.querySelector("[data-make-count]")?.value === n, row?.button?.count), await page.evaluate(() => document.querySelector(".mwia-make-target")?.textContent.replace(/\s+/g, " ")));
    check("…on top of what you have", await page.evaluate(() => !!document.querySelector("[data-make-extra]")?.checked));
    if (row?.button?.level === "5") check("…+5 by make & enhance", await page.evaluate(() => /make & enhance .*✓|make & enhance/.test(document.querySelector(".mwia-make-chosen")?.textContent || "")), await page.evaluate(() => document.querySelector(".mwia-make-chosen")?.textContent));
    await page.screenshot({ path: path.join(shotDir, `oneoffs-2-make${process.env.MOBILE ? "-mobile" : ""}.png`) });
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
