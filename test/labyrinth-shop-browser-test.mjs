// 🛒 The Labyrinth shop and the skip rules, end to end: the browser sends the runs' request to a
// real Pi (the game's skip levels as the highest room tried, the rule, the shop's levels), the Pi
// simulates whole runs, and the tab lists every shop upgrade one level up, by tokens a run per token
// spent, with those the runs can't show apart; the skip rules come with their tokens and treasure
// rooms, and "Use" makes one the rule the skip levels are set by.
// Usage: node test/labyrinth-shop-browser-test.mjs <screenshot-dir>   (MOBILE=1 at iPhone size)
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir = "/tmp"] = process.argv.slice(2);
const MOBILE = !!process.env.MOBILE;
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => 50 * level * level);
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

const character = fixtureCharacter();
for (const s of ["woodcutting", "cheesesmithing", "crafting", "tailoring", "alchemy", "enhancing"]) character.characterSkills.push({ skillHrid: "/skills/" + s, level: 30, experience: 0 });
character.characterInfo = { ...(character.characterInfo || {}), labyrinthTorchCap: 120, labyrinthShroudCap: 6, labyrinthBeaconCap: 5, labyrinthCooldownHours: 72, labyrinthFullAutoLevel: 2, labyrinthSkillingSuccessLevel: 1, labyrinthCombatDamageLevel: 1, labyrinthCriticalRateLevel: 3, labyrinthHighestFloor: 3 };
character.characterSetting = { ...(character.characterSetting || {}), labyrinthFullAutoFloor: 2, labyrinthMaxAttemptsPerRoom: 3, labyrinthSkipMilking: 10, labyrinthSkipCyclops: -5, labyrinthTorchHrid: "/items/basic_torch", labyrinthShroudHrid: "/items/basic_shroud" };
character.characterItems.push({ hash: "tok", itemHrid: "/items/labyrinth_token", itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count: 300 });
character.characterItems.push({ hash: "torch", itemHrid: "/items/basic_torch", itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, count: 200 });
const MONSTERS = ["cyclops", "dryad", "frost_sniper", "giant_mantis", "giant_scorpion", "mimic", "pyre_hunter", "salamander", "shadow_archer", "siren"];
// A check: each monster won all the way to some level, then less and less.
const curve = (half) => [5, 20, 40, 60, 80, 100].map((level) => ({ level, attempts: 40, wins: Math.round(40 * Math.min(1, Math.max(0, 0.5 + (half - level) / 20))) }));
const check0 = { at: Date.now(), monsters: MONSTERS.map((m, i) => ({ hrid: `/monsters/${m}`, setupId: "equipped", setupName: "Equipped now", safe: null, curve: curve(30 + 4 * i) })) };

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">Fake game</div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;
const server = http.createServer((req, res) => {
    if (req.url === "/" || req.url.startsWith("/#") || req.url.startsWith("/?")) {
        res.setHeader("content-type", "text/html");
        res.end(page_html);
    } else if (req.url === "/advisor.user.js") {
        res.setHeader("content-type", "text/javascript");
        res.end(userscript);
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else if (req.url.startsWith("/game_data/marketplace.json")) {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ marketData: {} }));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
new WebSocketServer({ server }).on("connection", (socket) => socket.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const KEY = "pi-key-".repeat(5);
const PI_PORT = 20000 + Math.floor(Math.random() * 20000);
const piUrl = `http://127.0.0.1:${PI_PORT}`;
const piData = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-shop-"));
const pi = spawn("node", [path.join(root, "pi/server.mjs")], { env: { ...process.env, MWIA_KEY: KEY, MWIA_DATA: piData, PORT: String(PI_PORT), MWIA_MARKET_URL: `${origin}/game_data/marketplace.json`, MWIA_ORIGINS: origin, MWIA_ORDERS: "1", MWIA_LOG_REQUESTS: "0", MWIA_LAB_RUNS: "200", MWIA_COMBAT_PLAN_RUNNER: "/dev/null" }, stdio: ["ignore", "ignore", "inherit"] });
for (let k = 0; k < 50 && !(await fetch(piUrl + "/status").then((r) => r.ok).catch(() => false)); k++) await new Promise((r) => setTimeout(r, 100));
const link = `${origin}/#mwia-pi=${Buffer.from(JSON.stringify({ u: piUrl, k: KEY })).toString("base64url")}`;

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"], protocolTimeout: 300000 });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // The heavy Pi jobs the page would start (the 📈 plan, the nightly combat check, the ⚔ plan) are answered here.
    await page.setRequestInterception(true);
    page.on("request", (req) => (/\/(snapshot|labyrinth\/combat|combat-plan)/.test(new URL(req.url()).pathname) && req.url().startsWith(piUrl) ? req.respond({ status: 200, contentType: "application/json", headers: { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type", "Access-Control-Allow-Methods": "GET, POST" }, body: "{}" }) : req.continue()));
    await page.setViewport(MOBILE ? { width: 390, height: 844, isMobile: true, hasTouch: true } : { width: 1200, height: 1000 });
    await page.evaluateOnNewDocument((c) => {
        localStorage.setItem("mwia-laby-check", c);
        localStorage.setItem("mwia-laby-open", JSON.stringify(["*"]));
    }, JSON.stringify(check0));
    await page.goto(link);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.waitForSelector(".mwia-launcher");
    await page.click(".mwia-launcher");
    await page.waitForSelector('[data-tab="labyrinth"]');
    await page.click('[data-tab="labyrinth"]');
    await page.waitForFunction(() => /Labyrinth shop/.test(document.querySelector(".mwia-body")?.textContent || ""), { timeout: 30000 }).catch(() => null);
    const before = await page.$eval(".mwia-body", (n) => n.textContent);
    check("before the runs: every upgrade one level up with its price", /One level up of each/.test(before) && /Torch capacity 1 → 2/.test(before) && /200 tokens/.test(before) && /Critical rate 3 → 4/.test(before) && /Entry cooldown 0 → 1/.test(before) && /800 tokens/.test(before), before.slice(before.indexOf("Labyrinth shop"), before.indexOf("Labyrinth shop") + 600));

    await page.waitForSelector('[data-laby-sec="shop"] [data-action="laby-runs"]:not([disabled])', { timeout: 30000 });
    check("before the runs: the shop says it isn't ranked yet, with its own ▶ Simulate runs", /Not ranked yet/.test(before), before.slice(before.indexOf("Labyrinth shop"), before.indexOf("Labyrinth shop") + 600));
    await page.click('[data-laby-sec="shop"] [data-action="laby-runs"]');
    await page.waitForFunction(() => /tokens a run \(/.test(document.querySelector(".mwia-body")?.textContent || ""), { timeout: 240000 }).catch(() => null);
    const req = JSON.parse(readFileSync(path.join(piData, "labyrinth", "sim", "1", "request.json"), "utf8"));
    check("the request: the game's skip levels as the highest room tried (your level + the value − 1), the rule, the shop", req.skip?.["skill:milking"] === 30 + 10 - 1 && Number.isFinite(req.skip?.["monster:cyclops"]) && req.skip["skill:cooking"] === undefined && req.rule?.target === 0.95 && req.rule?.tries === 3 && req.shop?.TorchCap === 120 && typeof req.combatShop === "object", JSON.stringify({ skip: req.skip, rule: req.rule }));

    const shop = await page.evaluate(() => {
        const sec = document.querySelector('[data-laby-sec="shop"]');
        const rows = sec ? [...sec.querySelectorAll(".mwia-row")].map((r) => r.textContent.replace(/\s+/g, " ").trim()) : [];
        return { text: sec?.textContent.replace(/\s+/g, " ") || "", rows };
    });
    const per = shop.rows.map((r) => Number(/\(([\d.]+) per 100 spent/.exec(r)?.[1])).filter((x) => Number.isFinite(x));
    check("the shop: upgrades ranked by tokens back per 100 spent, best first", per.length >= 1 && per.every((x, i) => i === 0 || x <= per[i - 1]), JSON.stringify(shop.rows));
    check("one level up each, never more", shop.rows.every((r) => !/→/.test(r) || /(\d+) → (\d+)/.test(r) && Number(/(\d+) → (\d+)/.exec(r)[2]) === Number(/(\d+) → (\d+)/.exec(r)[1]) + 1), JSON.stringify(shop.rows));
    check("every upgrade is there: the fourteen of the game's shop", ["Torch capacity", "Shroud capacity", "Beacon capacity", "Entry cooldown", "Full automation", "Skilling speed", "Skilling efficiency", "Skilling success", "Skilling double progress", "Combat damage", "Attack speed", "Cast speed", "Critical rate", "Labyrinth XP"].every((n) => shop.text.includes(n)), shop.text.slice(0, 1500));
    check("those the runs can't show, with why: combat needs the nightly check, the cooldown more runs", /needs What should I improve\?/.test(shop.text) && /worth it when you use every entry/.test(shop.text) && /XP only/.test(shop.text), shop.text.slice(0, 1500));
    check("what you can afford is ticked (300 tokens)", /✓/.test(shop.text));

    const runs = await page.$eval(".mwia-body", (n) => n.textContent);
    check("the skip rules, with tokens, treasure rooms and torches left a run", /Skip rule for the automation/.test(runs) && /95% within 3 tries/.test(runs) && /treasure rooms/.test(runs) && /torches left/.test(runs), runs.slice(runs.indexOf("Skip rule"), runs.indexOf("Skip rule") + 600));
    check("the recorded runs aren't there: no comparison claimed", !/recorded runs? past floor 1/.test(runs));
    await page.evaluate(() => document.querySelector('[data-laby-sec="shop"]')?.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(shotDir, `labyrinth-shop${MOBILE ? "-mobile" : ""}.png`) });
    await page.evaluate(() => [...document.querySelectorAll(".mwia-body p")].find((p) => /Skip rule for the automation/.test(p.textContent))?.scrollIntoView({ block: "start" }));
    await page.screenshot({ path: path.join(shotDir, `labyrinth-rules${MOBILE ? "-mobile" : ""}.png`) });
    // Use a rule: the skip levels' rule in the tab follows.
    const use = await page.$('[data-action="laby-rule"]');
    check("a rule can be used", !!use);
    if (use) {
        const want = await page.evaluate((b) => [b.dataset.target, b.dataset.tries], use);
        await use.click();
        await page.waitForFunction((w) => document.querySelector('[data-setting="labySkipTarget"]')?.value === w[0] && document.querySelector('[data-setting="labySkipTries"]')?.value === w[1], { timeout: 5000 }, want).catch(() => null);
        const got = await page.evaluate(() => [document.querySelector('[data-setting="labySkipTarget"]')?.value, document.querySelector('[data-setting="labySkipTries"]')?.value]);
        check("Use: the rule the skip levels are set by", got[0] === want[0] && got[1] === want[1], JSON.stringify({ want, got }));
    }
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
    pi.kill();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
