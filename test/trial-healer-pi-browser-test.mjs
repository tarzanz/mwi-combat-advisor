// 🩹 The Trial healer on the Pi, end to end: the page sends what the analysis starts from (you, the
// party, the week's trial) once it has the trial, the Pi's store runs the real runner on it
// (dist/pi-trial-healer.mjs, a quick setting), and the tab shows the result as the Pi's; a changed
// loadout is sent again.
// Usage: BROWSER_PATH=<chromium> node test/trial-healer-pi-browser-test.mjs <marketplace.json> [screenshot-dir]
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";
import { openTrialHealer } from "../pi/trial-healer-store.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [marketFile, shotDir] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable ??= Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
clientData.guildTrialDetailMap ??= { "/guild_combat/swarm": { hrid: "/guild_combat/swarm", name: "Trial Swarm", kind: "combat", monsterHrids: ["/monsters/trial_beetle", "/monsters/trial_dragonfly", "/monsters/trial_wasp", "/monsters/trial_firefly"], sortIndex: 5 } };
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

// The Pi: its store with the real runner, quick (2 attempts a run, 2 runs, abilities only).
const piData = mkdtempSync(path.join(tmpdir(), "mwia-thpi-"));
mkdirSync(path.join(piData, "labyrinth", "combat"), { recursive: true });
writeFileSync(path.join(piData, "labyrinth", "combat", "game-data.json.gz"), gzipSync(JSON.stringify({ hash: "test", data: clientData })));
mkdirSync(path.join(piData, "raw", "2026-12-14"), { recursive: true });
writeFileSync(path.join(piData, "raw", "2026-12-14", "1.json.gz"), gzipSync(readFileSync(marketFile)));
Object.assign(process.env, { MWIA_TRIAL_HEALER_REPEATS: "2", MWIA_TRIAL_HEALER_SEEDS: "2", MWIA_TRIAL_HEALER_SCOPE: "abilities", MWIA_TRIAL_HEALER_WORKERS: "1" });
const piLog = [];
const store = openTrialHealer(piData, { gaps: { settleMs: 500 }, checkMs: 300, memory: () => null, log: (...a) => piLog.push(a.join(" ")) });
const posts = [];

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#0b0e1a;color:#ddd;font-family:sans-serif"><h1>Fake game</h1><script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
const server = http.createServer(async (req, res) => {
    const json = (code, value) => { res.statusCode = code; res.setHeader("content-type", "application/json"); res.setHeader("access-control-allow-origin", "*"); res.end(JSON.stringify(value)); };
    const u = new URL(req.url, "http://x");
    if (req.url === "/") { res.setHeader("content-type", "text/html"); return res.end(page_html); }
    if (req.url === "/advisor.user.js") { res.setHeader("content-type", "text/javascript"); return res.end(userscript); }
    if (req.url === "/client-data.json") return json(200, clientData);
    if (req.url.startsWith("/game_data/marketplace.json")) { res.setHeader("content-type", "application/json"); return res.end(readFileSync(marketFile)); }
    if (u.pathname === "/pi/history") return json(200, { epoch: 1, itemsFrom: 0, items: [], hours: [], days: [], status: { trialHealer: true } });
    if (u.pathname === "/pi/trial-healer" && req.method === "POST") {
        const body = JSON.parse(await readBody(req));
        posts.push(body);
        return json(200, store.put(body));
    }
    if (u.pathname === "/pi/trial-healer") return json(200, store.get(u.searchParams.get("character"), u.searchParams.get("since")));
    res.statusCode = 404;
    res.end();
});
let gameSocket = null;
const trialWeek = "2026-12-11T00:00:00Z";
const combatMember = (id) => ({ characterID: id, status: "joined", signedUpCombatTrialHrid: "/guild_combat/swarm", signupWeekStartAt: trialWeek });
new WebSocketServer({ server }).on("connection", (socket) => {
    gameSocket = socket;
    socket.send(JSON.stringify(fixtureCharacter()));
    socket.send(JSON.stringify({ type: "guild_updated", guild: { id: 9, currentWeekStartAt: trialWeek, currentTrialsData: JSON.stringify({ combat: { status: "completed", parties: { "/guild_combat/swarm": { highestTier: 0, nextTierProgress: 0.02, budgetRemainingMs: 3600000 - 30000, done: true } } } }) }, guildWeeklyTrialSet: { skillHrids: [], combatHrids: ["/guild_combat/swarm"] }, guildBuildingLevelMap: {} }));
    socket.send(JSON.stringify({ type: "guild_characters_updated", guildCharacterMap: { 1: combatMember(1), 2: combatMember(2) }, guildSharableCharacterMap: { 1: { name: "TestMage" }, 2: { name: "B" } }, guildTrialSignupLevelMap: {} }));
    // The trial's Stats: your healing as the game counts it (on yourself too), 300 HP in its 30 s.
    socket.send(JSON.stringify({ type: "guild_trial_stats_updated", guildId: 9, guildTrialStatList: [{ characterId: 1, trialHrid: "/guild_combat/swarm", damageDealt: 50, healingDone: 300, premitigatedDamageTaken: 900, workDone: 0 }] }));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };
const executablePath = process.env.BROWSER_PATH || "/usr/bin/chromium-browser";
const browser = await puppeteer.launch({ executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--renderer-process-limit=1", "--disable-gpu"] });
const body = (page) => page.$eval(".mwia-body", (n) => n.innerText).catch(() => "");
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => /MWI Advisor/.test(m.text()) && console.log("   page: " + m.text().slice(0, 300)));
    await page.evaluateOnNewDocument((pi) => localStorage.setItem("mwia-pi", JSON.stringify({ url: pi, key: "k" })), `${url}pi`);
    await page.goto(url);
    const sent = await new Promise((resolve) => {
        const t0 = Date.now();
        const tick = () => (posts.length ? resolve(posts[0]) : Date.now() - t0 > 90000 ? resolve(null) : setTimeout(tick, 200));
        tick();
    });
    check("the page sends the Trial healer's input once it has the trial", !!sent && sent.input?.zone?.trial?.participants === 2 && sent.input.zone.mates.length === 1 && sent.input.trial?.name === "Trial Swarm" && !!sent.input.you?.equipment && typeof sent.sig === "string", JSON.stringify(sent)?.slice(0, 300));
    // The store runs it once it settled; the page reads it back.
    const done = await new Promise((resolve) => {
        const t0 = Date.now();
        const tick = () => (store.get(sent.character.id).result ? resolve(true) : Date.now() - t0 > 300000 ? resolve(false) : setTimeout(tick, 500));
        tick();
    });
    check("the Pi works it out with the real runner", done, piLog.join(" | "));
    await page.click(".mwia-launcher");
    await page.click('[data-tab="trial"]');
    const shown = await page.waitForFunction(() => /🥧/.test(document.querySelector(".mwia-body")?.innerText || "") && /you heal [\d.,]+ HP into the others/.test(document.querySelector(".mwia-body")?.innerText || ""), { timeout: 60000 }).then(() => true, () => false);
    const text = await body(page);
    check("the tab shows the Pi's analysis without Analyze", shown, text.slice(0, 900));
    check("…short: Auto, ▶ Run on the Pi and when (no local Analyze)", /Auto/.test(text) && /▶ Run on the Pi/.test(text) && /🥧 just now/.test(text) && !(await page.$('[data-action="trial-analyze"]')), text.slice(0, 900));
    const fit = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-trial-calibration") || "null"));
    check("the copies fitted to the week's finished trial on their own (shared through the Pi)", fit && fit.trialHrid === "/guild_combat/swarm" && fit.damage > 0 && fit.taken > 0, JSON.stringify(fit));
    check("…with your healing in it as the game's Stats count it, and the fitted run's with yourself", fit?.target?.hps === 10 && typeof fit?.got?.hpsAll === "number" && fit.got.hpsAll >= fit.got.hps, JSON.stringify(fit));
    check("…and sent with the fit", (posts[posts.length - 1]?.input?.zone?.mates?.[0]?.extraBuffs || []).length > 0, JSON.stringify(posts[posts.length - 1]?.input?.zone?.mates?.[0]?.extraBuffs));
    if (shotDir) await page.screenshot({ path: path.join(shotDir, "trial-healer-pi.png") });
    // A level up: the input changes and is sent again (asked now here, to skip the 5-minute spacing).
    gameSocket.send(JSON.stringify({ type: "skills_updated", endCharacterSkills: [{ skillHrid: "/skills/magic", level: 60, experience: 999999 }] }));
    await new Promise((r) => setTimeout(r, 500));
    await page.waitForSelector('[data-action="trial-pi-now"]:not([disabled])', { timeout: 60000 });
    await page.click('[data-action="trial-pi-now"]');
    const again = await new Promise((resolve) => {
        const t0 = Date.now();
        const tick = () => (posts.length >= 2 ? resolve(posts[posts.length - 1]) : Date.now() - t0 > 20000 ? resolve(null) : setTimeout(tick, 200));
        tick();
    });
    check("▶ sends a changed level to the Pi with a new signature", !!again && again.sig !== sent.sig && again.now === true, again ? `${sent.sig} → ${again.sig}` : "not sent");
    // Auto off: kept (synced), and a change isn't sent on its own.
    // (Re-queried and clicked in the page: the tab re-renders when the Pi answers.)
    await page.waitForFunction(() => {
        const box = document.querySelector('[data-setting="trialAuto"]');
        if (box?.checked) box.click();
        return JSON.parse(localStorage.getItem("mwia-settings") || "{}").trialAuto === false;
    }, { timeout: 10000 }).catch(() => null);
    const autoOff = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-settings") || "{}").trialAuto);
    check("Auto can be turned off (kept with the settings)", autoOff === false, String(autoOff));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
    store.stop();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
