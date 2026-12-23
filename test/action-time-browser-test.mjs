// ⏱ Job times: by the running job's name (its cycle from the game's progress
// bar) how long it has left and when it is done, and in the queue's list each
// job's time and clock – an alchemy job without a count by the items you have,
// a production job by its materials, any other as ∞, the clocks after it unknown – and the whole queue.
// Usage: node test/action-time-browser-test.mjs <screenshot-dir>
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
character.characterSkills.push({ skillHrid: "/skills/alchemy", level: 60, experience: clientData.levelExperienceTable[60] });
character.characterItems.push({ hash: "heal", itemHrid: "/items/heal", itemLocationHrid: "/item_locations/inventory", count: 20, enhancementLevel: 0 });
const first = (type, fn) => Object.values(clientData.actionDetailMap).filter((a) => a.type === type && a.function === fn).sort((a, b) => a.levelRequirement.level - b.levelRequirement.level)[0].hrid;
const MILK = first("/action_types/milking", "/action_functions/gathering");
const FORAGE = first("/action_types/foraging", "/action_functions/gathering");
const COOK = first("/action_types/cooking", "/action_functions/production");
character.characterActions = [
    { id: 1, actionHrid: MILK, hasMaxCount: true, maxCount: 100, currentCount: 20, isDone: false, ordinal: 0 },
    { id: 2, actionHrid: "/actions/alchemy/transmute", primaryItemHash: "1::/item_locations/inventory::/items/heal::0", hasMaxCount: false, isDone: false, ordinal: 1 },
    { id: 3, actionHrid: FORAGE, hasMaxCount: false, isDone: false, ordinal: 2 },
    { id: 4, actionHrid: COOK, hasMaxCount: true, maxCount: 50, currentCount: 0, isDone: false, ordinal: 3 },
];
let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const hasInfinity = (rows) => rows.some((r) => r.includes("∞"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const header = `<div class="Header_currentAction__x" style="width:360px"><div class="Header_actionName__x">Milking (80)</div>
  <div class="ProgressBar_progressBar__x" style="--duration: 6; position:relative; height:12px; background:#333"><div class="ProgressBar_active__x" style="transform: scaleX(0.5); transform-origin:left; height:12px; background:#7a5"></div><div class="ProgressBar_text__x">6s</div></div></div>`;
const queue = `<div class="QueuedActions_queuedActionsEditMenu__x" style="position:absolute;left:0;top:80px;background:#222"><div class="QueuedActions_actions__x" style="display:flex;flex-direction:column">
  <div class="QueuedActions_action__x" style="display:flex;align-items:center;gap:6px"><span>⋮⋮</span><div style="flex:1"><div>#2 Transmute: Heal</div><div>Repeat ∞ times</div></div><button>🗑</button></div><div class="QueuedActions_action__x" style="display:flex;align-items:center;gap:6px"><span>⋮⋮</span><div style="flex:1"><div>#3 Foraging</div><div>Gather ∞ times</div></div><button>🗑</button></div><div class="QueuedActions_action__x" style="display:flex;align-items:center;gap:6px"><span>⋮⋮</span><div style="flex:1"><div>#4 Cooking</div><div>Cook 50 times</div></div><button>🗑</button></div></div></div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">${header}${queue}</div>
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
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 420, height: 700, deviceScaleFactor: 2 });
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.waitForFunction(() => document.querySelector(".mwia-eta") && document.querySelectorAll(".mwia-eta-row").length === 2, { timeout: 15000 }).catch(() => null);
    const got = await page.evaluate(() => ({ head: document.querySelector(".mwia-eta")?.textContent || "", rows: [...document.querySelectorAll(".mwia-eta-row")].map((r) => r.textContent), total: document.querySelector(".mwia-eta-total")?.textContent || "" }));
    // 80 left at a 6 s cycle, half of it gone; efficiency only shortens it: between 3 s and 8 min.
    check("by the running job: its time left and clock (not when all is done: a job without a count follows)", /^⏱ \d+m · \d\d:\d\d$/.test(got.head), got.head);
    const minutes = /^⏱ (\d+)m/.exec(got.head)?.[1];
    check("its cycle from the game's progress bar (80 × 6 s at most)", minutes !== undefined && Number(minutes) <= 8 && Number(minutes) >= 1, got.head);
    check("an alchemy job without a count: by the 20 you have", /^⏱ ~\d+m · (tomorrow )?\d\d:\d\d · 20 held$/.test(got.rows[0] || ""), got.rows[0]);
    check("a job without a count: no line (the game says ∞ itself)", got.rows.length === 2 && !hasInfinity(got.rows), JSON.stringify(got.rows));
    check("after it: the job's time, its clock unknown", /^⏱ \d+(m|h \d\dm)$/.test(got.rows[1] || ""), got.rows[1]);
    check("the queue: what is known + ∞", /^⏱ \d+(m|h \d\dm) \+ ∞$/.test(got.total), got.total);
    const own = await page.evaluate(() => [...document.querySelectorAll(".mwia-eta-row")].every((r) => { const col = r.parentElement; const row = col.parentElement.getBoundingClientRect(); const b = r.getBoundingClientRect(); const lines = [...col.children].filter((c) => c !== r).map((c) => c.getBoundingClientRect()); return lines.every((l) => b.top >= l.bottom - 1 && b.left >= l.left - 1) && b.right <= row.right + 1; }));
    check("each time on a line of its own under its job's text, inside the row", own);
    const widths = await page.evaluate(() => { const menu = document.querySelector(".QueuedActions_queuedActionsEditMenu__x"); const w = menu.getBoundingClientRect().width; document.querySelectorAll(".mwia-eta-row").forEach((r) => (r.style.display = "none")); const without = menu.getBoundingClientRect().width; document.querySelectorAll(".mwia-eta-row").forEach((r) => (r.style.display = "")); return { w, without }; });
    check("the list keeps the game's own width (the times don't widen it)", Math.abs(widths.w - widths.without) < 1, JSON.stringify(widths));
    await page.screenshot({ path: path.join(shotDir, "action-times.png") });
    // The job without a count ends: now the whole queue has a clock.
    sockets.forEach((so) => so.send(JSON.stringify({ type: "actions_updated", endCharacterActions: [{ ...character.characterActions[2], isDone: true }] })));
    await page.evaluate(() => [...document.querySelectorAll(".QueuedActions_action__x")][1].remove());
    await page.waitForFunction(() => /all \d\d:\d\d$/.test(document.querySelector(".mwia-eta")?.textContent || "") && /^⏱ All done/.test(document.querySelector(".mwia-eta-total")?.textContent || ""), { timeout: 8000 }).catch(() => null);
    const after = await page.evaluate(() => ({ head: document.querySelector(".mwia-eta")?.textContent || "", rows: [...document.querySelectorAll(".mwia-eta-row")].map((r) => r.textContent), total: document.querySelector(".mwia-eta-total")?.textContent || "" }));
    check("without it: when all is done, by the running job and under the list", /· all (tomorrow )?\d\d:\d\d$/.test(after.head) && /^⏱ All done (tomorrow )?\d\d:\d\d \(\d+(m|h \d\dm)\)$/.test(after.total) && /^⏱ \d+(m|h \d\dm) · (tomorrow )?\d\d:\d\d$/.test(after.rows[1] || ""), JSON.stringify(after));
    // The cooking job without a count: by its materials.
    const cook = clientData.actionDetailMap[COOK];
    const stock = [...cook.inputItems.map((i) => ({ itemHrid: i.itemHrid, count: i.count * 40 })), ...(cook.upgradeItemHrid ? [{ itemHrid: cook.upgradeItemHrid, count: 40 }] : [])];
    sockets.forEach((so) => {
        so.send(JSON.stringify({ type: "items_updated", endCharacterItems: stock.map((i, n) => ({ id: 90000 + n, hash: `cook${n}`, itemLocationHrid: "/item_locations/inventory", enhancementLevel: 0, ...i })) }));
        so.send(JSON.stringify({ type: "actions_updated", endCharacterActions: [{ ...character.characterActions[3], hasMaxCount: false, maxCount: 0 }] }));
    });
    await page.waitForFunction(() => / times$/.test([...document.querySelectorAll(".mwia-eta-row")][1]?.textContent || ""), { timeout: 8000 }).catch(() => null);
    const made = await page.evaluate(() => ({ row: [...document.querySelectorAll(".mwia-eta-row")][1]?.textContent || "", total: document.querySelector(".mwia-eta-total")?.textContent || "" }));
    const times = Number(/ · (\d+) times$/.exec(made.row)?.[1]);
    check("a production job without a count: by the materials you have (for 40, more with Artisan), the queue's clock known", /^⏱ ~\d+(s|m|h \d\dm) · /.test(made.row) && times >= 40 && times < 60 && /^⏱ All done/.test(made.total), JSON.stringify(made));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
