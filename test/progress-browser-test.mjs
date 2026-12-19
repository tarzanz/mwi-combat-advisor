// 📊 Progress tab end to end: a real Pi (pi/server.mjs) with 40 days of points,
// a page linked to it; the tab reads them, shows what you own and the total
// level with their change, two charts with a crosshair, the skills table, the
// range buttons; the page's own point is taken and reaches the Pi. At phone
// size (MOBILE=1) the tabs sit at the bottom of the panel.
// Usage: node test/progress-browser-test.mjs <screenshot-dir>
// BROWSER_PATH picks the browser (Chromium).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { DAY, HOUR } from "../src/progress.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const mobile = !!process.env.MOBILE;
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");
const character = fixtureCharacter();
// Ahead of the Pi's made-up series in every skill's XP, as a character who played on would be:
// a point with less XP than one before it is taken for one from a device cut off from the game, and dropped.
for (const s of character.characterSkills) s.experience = Math.max(Number(s.experience) || 0, 5e6);
const CHAR = String(character.character.id);
const marketData = {};
for (const item of Object.values(clientData.itemDetailMap)) marketData[item.hrid] = { 0: { a: 3 * (item.sellPrice || 1), b: 2 * (item.sellPrice || 1) } };

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script>
<style>body{background:#0b0e1a;color:#ddd;font-family:sans-serif;margin:0}</style></head><body><div id="root"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url.startsWith("/?")) {
        res.setHeader("content-type", "text/html");
        res.end(page_html);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ marketData, timestamp: Math.floor(Date.now() / 3600000) * 3600 + 360 }));
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (socket) => socket.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

// The Pi, with 40 days of points: milking a level a day, coins up 1M a day; the last 10 days hourly.
const piData = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-progress-pi-"));
mkdirSync(path.join(piData, "progress"));
const now = Date.now();
const synthetic = (t) => {
    const days = (t - (now - 40 * DAY)) / DAY;
    return { at: Math.round(t), lv: { milking: 30 + Math.floor(days), attack: 20, foraging: 25 + Math.floor(days / 4) }, xp: { milking: Math.round(days * 50000), attack: 1000, foraging: Math.round(days * 9000) }, w: { coins: Math.round(100e6 + days * 1e6), inv: 20e6, eq: 5e6, list: 1e6 } };
};
const lines = [];
for (let t = now - 40 * DAY; t < now - 2 * HOUR; t += t < now - 10 * DAY ? DAY : HOUR) lines.push(JSON.stringify(synthetic(t)));
writeFileSync(path.join(piData, "progress", `${CHAR}.jsonl`), lines.join("\n") + "\n");
const KEY = "pi-key-".repeat(5);
const PI_PORT = 20000 + Math.floor(Math.random() * 20000);
const piUrl = `http://127.0.0.1:${PI_PORT}`;
const pi = spawn("node", [path.join(root, "pi/server.mjs")], { env: { ...process.env, MWIA_KEY: KEY, MWIA_DATA: piData, PORT: String(PI_PORT), MWIA_MARKET_URL: `${origin}/game_data/marketplace.json`, MWIA_ORIGINS: origin, MWIA_ORDERS: "1" }, stdio: process.env.PI_LOG ? ["ignore", "inherit", "inherit"] : "ignore" });
let piUp = false;
for (let k = 0; k < 80 && !piUp; k++) {
    piUp = !!(await fetch(piUrl + "/status").then((r) => r.json()).catch(() => null))?.newest;
    if (!piUp) await wait(100);
}
check("the Pi runs", piUp);
const link = `${origin}/?x#mwia-pi=${Buffer.from(JSON.stringify({ u: piUrl, k: KEY })).toString("base64url")}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const firefox = /firefox/.test(executablePath);
const browser = await puppeteer.launch({ browser: firefox ? "firefox" : "chrome", executablePath, headless: true, args: firefox ? [] : ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // The 📈 plan's and the Labyrinth's uploads would start the Pi's heavy planners: not part of this test.
    await page.setRequestInterception(true);
    page.on("request", (req) => (/\/(snapshot|labyrinth|combat-plan)/.test(new URL(req.url()).pathname) && req.url().startsWith(piUrl) ? req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST" }, body: "{}" }) : req.continue()));
    await page.setViewport(mobile ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1300, height: 900 });
    page.on("console", (m) => m.type() === "error" && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
    // This browser took its last point half an hour ago (the same series), so it takes none now.
    await page.goto(origin + "/?seed");
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await wait(300);
    const recent = synthetic(now - 30 * 60 * 1000);
    await page.evaluate((c, local) => localStorage.setItem("mwia-progress:" + c, local), CHAR, JSON.stringify({ points: [recent], sentUpTo: recent.at }));
    await page.goto(link);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 }).catch(() => console.log("no init: " + errors.join(" | ")));
    await wait(4500);
    await page.evaluate(() => document.querySelector(".mwia-launcher").click());
    await page.evaluate(() => document.querySelector('[data-tab="progress"]').click());
    // The first sync with the Pi (history, orders, jobs, Labyrinth, settings, cart, then progress) can take a while on a slow machine.
    await page.waitForFunction(() => document.querySelectorAll(".mwia-pchart").length === 2, { timeout: 45000 }).catch(() => {});
    const view = () => page.evaluate(() => ({
        heroes: [...document.querySelectorAll(".mwia-progress-heroes > div")].map((d) => d.textContent.replace(/\s+/g, " ").trim()),
        charts: document.querySelectorAll(".mwia-pchart").length,
        rows: [...document.querySelectorAll(".mwia-progress-table")].at(-1)?.innerText || "",
        parts: document.querySelector(".mwia-progress-table")?.innerText || "",
        on: document.querySelector(".mwia-progress-on")?.textContent,
        text: document.querySelector(".mwia-progress")?.textContent || "",
    }));
    let v = await view();
    check("the tab reads the Pi's points: two charts", v.charts === 2, JSON.stringify(v));
    check("7 days by default: what you own ~+7M, the total level ~+7 (milking a level a day, foraging one in four)", v.on === "7 days" && /^What you own ?1\d\d\.\dM ?\+(6\.9\d|7\.0\d)M \(\+4\.\d%\) in (6\.9|7\.0) days/.test(v.heroes[0]) && /^Total level ?\d+ ?\+(7|8|9) in (6\.9|7\.0) days/.test(v.heroes[1]), JSON.stringify(v.heroes));
    check("skills table: milking first, its levels and XP a day; idle skills in one line", /Milking\t\d+\t\+(6|7)\t3[45]\dk\t50\.0k/.test(v.rows) && /No XP in .*Attack 20/.test(v.rows), v.rows);
    check("what you own split: coins, inventory, worn, market orders", /Coins\t1\d\d\.\dM\t\+(6\.9\d|7\.0\d)M/.test(v.parts) && /Inventory\t20\.0M\t±0/.test(v.parts) && /Market orders/.test(v.parts), v.parts);
    check("the note says where the older points come from", /older points come from your Pi/.test(v.text));

    // The crosshair: over the middle of the first chart.
    const plot = await page.$(".mwia-pchart .mwia-pchart-plot");
    const box = await plot.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await wait(150);
    const tip = await page.$eval(".mwia-pchart .mwia-pchart-tip", (t) => (t.classList.contains("mwia-hidden") ? null : t.textContent));
    check("hover: the crosshair reads the value, the moment and the change since the start", /^1\d\d\.\dM .*· \+3\.\d\dM since the start/.test(tip || ""), tip);
    await page.screenshot({ path: path.join(shotDir, `progress${mobile ? "-mobile" : ""}.png`) });

    await page.evaluate(() => document.querySelector('[data-progress-range="all"]').click());
    await wait(200);
    v = await view();
    check("All: the 40 days", v.on === "All" && /\+(39\.\d\d|40\.\d)M/.test(v.heroes[0]) && /in (39|40) days/.test(v.heroes[0]), JSON.stringify(v.heroes));

    if (mobile) {
        const tabs = await page.$eval(".mwia-tabs", (t) => ({ bottom: t.getBoundingClientRect().bottom, top: t.getBoundingClientRect().top, body: document.querySelector(".mwia-body").getBoundingClientRect().top }));
        check("phone: the tabs at the bottom, under the body", tabs.bottom > 844 - 8 && tabs.top > tabs.body, JSON.stringify(tabs));
    }
    // Without a recent point the page takes its own about 20 s after the game loads, panel closed, and sends it to the Pi.
    await page.evaluate((c) => localStorage.removeItem("mwia-progress:" + c), CHAR);
    await page.goto(origin + "/?again");
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    let onPi = null;
    // The point is taken ~20 s after the game loads and goes once the first sync with the Pi has said it takes points.
    for (let k = 0; k < 300; k++) {
        onPi = await fetch(`${piUrl}/progress?character=${CHAR}`, { headers: { Authorization: `Bearer ${KEY}` } }).then((r) => r.json());
        if (onPi.points.some((p) => p.at > now)) break;
        await wait(500);
    }
    const mine = onPi.points.find((p) => p.at > now);
    if (!mine) console.log("now:", now, "newest on the Pi:", onPi.points.slice(-3).map((p) => p.at - now), "local points:", await page.evaluate((c) => JSON.stringify(JSON.parse(localStorage.getItem("mwia-progress:" + c) || "{}").points?.map((p) => p.at)), CHAR));
    if (!mine) console.log("local:", await page.evaluate((c) => localStorage.getItem("mwia-progress:" + c)?.slice(-120) + " | pi=" + localStorage.getItem("mwia-pi")?.slice(0, 40), CHAR), "pi points:", onPi.points.length, "last:", onPi.points.at(-1)?.at - now);
    check("this page's point reaches the Pi, with the character's skills and coins", mine && mine.lv.milking === character.characterSkills.find((s) => s.skillHrid === "/skills/milking")?.level && mine.w.coins >= 0 && Object.keys(mine.lv).length >= 5, JSON.stringify(mine));
    check("the browser keeps its own points", await page.evaluate((c) => JSON.parse(localStorage.getItem("mwia-progress:" + c) || "{}").points?.length >= 1, CHAR));

    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    pi.kill();
    server.close();
}
if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All progress browser checks passed");
