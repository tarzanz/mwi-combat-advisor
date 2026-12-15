// 🧭 The live chance in a Labyrinth room, on a line under the game's progress bar: a skilling
// room's worked out from the game's labyrinth_room_progress, a fight's simulated (in a worker of
// its own) from the battle messages – first the room's chance from the last check, then the
// fight as it stands; "a fresh try" when starting over does better; gone when the room is.
// Usage: node test/labyrinth-live-browser-test.mjs <screenshot-dir>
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

const skilling = { roomType: "/labyrinth_room_types/skilling", skillHrid: "/skills/cooking", recommendedLevel: 30 };
const fight = { roomType: "/labyrinth_room_types/combat", monsterHrid: "/monsters/giant_scorpion", recommendedLevel: 1 };
const lab = (room, x) => ({ characterID: 1, isActive: true, currentFloor: 1, startedAt: "2026-12-15T07:44:51.349Z", pathData: JSON.stringify([{ x, y: 0 }]), roomData: [[{ roomType: "", recommendedLevel: 0, isCleared: true }, x === 1 ? room : null, x === 2 ? room : null, null], [null, null, null, null], [null, null, null, null], [null, null, null, null]], teaCrateItemHrid: "", coffeeCrateItemHrid: "", foodCrateItemHrid: "" });
const character = fixtureCharacter();
character.characterActions = [{ id: 9, actionHrid: "/actions/labyrinth/labyrinth", hasMaxCount: false, isDone: false, ordinal: 0 }];
character.labyrinth = lab(skilling, 1);

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };

const header = `<div class="Header_currentAction__x" style="width:390px"><div class="Header_actionName__x">Labyrinth - Cooking Lv.30</div><div class="Header_secondaryInfo__x"></div>
  <div class="Header_progressBarAndButton__x" style="display:flex;gap:6px"><div class="Header_progressBarContainer__x" style="flex:1"><div class="ProgressBar_progressBar__x" style="position:relative; height:16px; background:#333"><div class="ProgressBar_active__x" style="transform: scaleX(0.25); transform-origin:left; height:16px; background:#7a5"></div><div class="ProgressBar_text__x" style="position:absolute;top:0">25% - 1m 30s</div></div></div><button>Stop</button></div>
  <div class="Header_lootContainer__x"></div></div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">${header}</div>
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
    } else if (req.url === "/client-data.json") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify(clientData));
    } else {
        res.statusCode = 404;
        res.end();
    }
});
const sockets = [];
new WebSocketServer({ server }).on("connection", (socket) => {
    sockets.push(socket);
    socket.send(JSON.stringify(character));
});
const send = (msg) => sockets.forEach((so) => so.send(JSON.stringify(msg)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
const line = (page) => page.evaluate(() => {
    const el = document.querySelector(".mwia-laby-live");
    if (!el) return null;
    const bar = document.querySelector('[class*="Header_progressBarAndButton"]').getBoundingClientRect();
    const box = document.querySelector('[class*="Header_currentAction"]').getBoundingClientRect();
    const b = el.getBoundingClientRect();
    return { text: el.textContent, cls: el.className, title: el.title, under: b.top >= bar.bottom - 1, fits: b.right <= box.right + 1 && b.left >= box.left - 1 };
});
const waitLine = (page, re, ms = 15000) => page.waitForFunction((src) => new RegExp(src).test(document.querySelector(".mwia-laby-live")?.textContent || ""), { timeout: ms }, re.source).catch(() => null);
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 390, height: 500, deviceScaleFactor: 2 });
    // The last check: 60% of the scorpion rooms won at level 1.
    await page.evaluateOnNewDocument(() => localStorage.setItem("mwia-laby-check", JSON.stringify({ at: Date.now(), monsters: [{ hrid: "/monsters/giant_scorpion", setupId: "equipped", setupName: "Equipped now", safe: null, curve: [{ level: 1, wins: 6, attempts: 10 }, { level: 10, wins: 0, attempts: 10 }] }] })));
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });

    // A skilling room: 16 successes needed (1190 work, 79 a success), 20 actions of 6 s, 43.6% each.
    const now = Date.now();
    send({ type: "labyrinth_room_progress", currentProgress: 0, successRate: 0.436, efficiency: 0.1, doubleProgressChance: 0.05, progressPerAction: 79, targetLevel: 0, actionTimeMs: 6000, timeoutAt: new Date(now + 120000).toISOString(), targetWorkValue: 1190, currentWorkValue: 0, currentEnhLevel: 0, actionCounter: 0 });
    await waitLine(page, /to clear/);
    const a = await line(page);
    check("skilling: the chance from the start, under the progress bar", /^🧭 1% to clear · 16 successes in 20 actions$/.test(a?.text || "") && a.under && a.fits, JSON.stringify(a));
    await page.screenshot({ path: path.join(shotDir, "labyrinth-live-skilling.png") });
    // Going well: 7 successes in 5 actions (553 work) – 9 more in 15.
    send({ type: "labyrinth_room_progress", currentProgress: 0.46, successRate: 0.436, efficiency: 0.1, doubleProgressChance: 0.05, progressPerAction: 79, targetLevel: 0, actionTimeMs: 6000, timeoutAt: new Date(now + 120000).toISOString(), targetWorkValue: 1190, currentWorkValue: 553, currentEnhLevel: 0, actionCounter: 5 });
    await waitLine(page, /9 successes in 15 actions/);
    const b = await line(page);
    check("skilling: as it goes – more done, a better chance", /^🧭 \d+% to clear · 9 successes in 15 actions$/.test(b?.text || "") && Number(/(\d+)%/.exec(b.text)[1]) > 1, JSON.stringify(b));
    // Going badly at an easy room: 10 to go in 5 actions where a fresh try clears 90%+ – start over.
    send({ type: "labyrinth_room_progress", currentProgress: 0.1, successRate: 0.9, efficiency: 0.1, doubleProgressChance: 0, progressPerAction: 100, targetLevel: 0, actionTimeMs: 6000, timeoutAt: new Date(now + 30000).toISOString(), targetWorkValue: 1200, currentWorkValue: 200, currentEnhLevel: 0, actionCounter: 15 });
    await waitLine(page, /fresh try/);
    const c = await line(page);
    check("skilling: a fresh try when starting over does better", /^🧭 0% to clear · 10 successes in 5 actions · ↻ a fresh try \d+%$/.test(c?.text || "") && /mwia-laby-bad/.test(c.cls), JSON.stringify(c));

    // A fight: the room changes, then the battle starts – the check's chance first, then the simulation.
    send({ type: "labyrinth_updated", labyrinth: lab(fight, 2) });
    send({ type: "new_battle", battleId: 7, combatStartTime: new Date().toISOString(), wave: 0, players: [{ character: { id: 1 }, currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 500, maxManapoints: 500 }], monsters: [{ hrid: "/monsters/giant_scorpion", currentHitpoints: 400, maxHitpoints: 400 }] });
    await waitLine(page, /to win/, 8000);
    const d = await line(page);
    check("fight: a chance at once", /^🧭 ~?\d+% to win/.test(d?.text || ""), JSON.stringify(d));
    await waitLine(page, /^🧭 \d+% to win · (you die|time runs out)/, 60000);
    const e = await line(page);
    check("fight: simulated from where it stands", /^🧭 \d+% to win · (you die in|time runs out in) \d+%/.test(e?.text || "") && /fights simulated from here/.test(e.title), JSON.stringify(e));
    await page.screenshot({ path: path.join(shotDir, "labyrinth-live-fight.png") });
    // The monster nearly dead: the chance goes up.
    send({ type: "battle_updated", battleId: 7, pMap: { 0: { cHP: 950, mHP: 1000, cMP: 400, mMP: 500 } }, mMap: { 0: { cHP: 8, mHP: 400 } } });
    await page.waitForFunction(() => /^🧭 (9\d|100)% to win/.test(document.querySelector(".mwia-laby-live")?.textContent || ""), { timeout: 60000 }).catch(() => null);
    const f = await line(page);
    check("fight: the monster at 2% – nearly sure", /^🧭 (9\d|100)% to win/.test(f?.text || ""), JSON.stringify(f));
    // The fight won: the line goes.
    send({ type: "battle_updated", battleId: 7, pMap: {}, mMap: { 0: { cHP: 0, mHP: 400 } } });
    await page.waitForFunction(() => !document.querySelector(".mwia-laby-live"), { timeout: 5000 }).catch(() => null);
    check("fight: gone when it is over", (await line(page)) === null);
    // Out of the Labyrinth: nothing.
    send({ type: "labyrinth_updated", labyrinth: { ...lab(fight, 2), isActive: false } });
    await page.waitForFunction(() => !document.querySelector(".mwia-laby-live"), { timeout: 5000 }).catch(() => null);
    check("no line outside the Labyrinth", (await line(page)) === null);
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
