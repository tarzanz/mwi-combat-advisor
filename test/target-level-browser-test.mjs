// 🎯 A level to reach in the game's action window: typing it fills in the
// count box with the actions it takes (and shows how long they run), without it
// the level the count reaches; the level is kept per skill and a later window
// offers to fill it in again.
// Usage: node test/target-level-browser-test.mjs <screenshot-dir>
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
const table = Array.from({ length: 201 }, (_, level) => 50 * level * level);
clientData.levelExperienceTable = table;
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");
const character = fixtureCharacter();
const milking = character.characterSkills.find((s) => s.skillHrid === "/skills/milking");
milking.experience = table[milking.level] + 1000;
character.characterActions = [];
const milk = Object.values(clientData.actionDetailMap).filter((a) => a.type === "/action_types/milking" && a.function === "/action_functions/gathering").sort((a, b) => a.levelRequirement.level - b.levelRequirement.level)[0];
const xp = milk.experienceGain.value; // no wisdom in the fixture
const target = milking.level + 5;
const need = Math.ceil((table[target] - milking.experience) / xp);

let failures = 0;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game"></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
  window.openPanel = (name) => {
    document.querySelector(".modal")?.remove();
    const modal = document.createElement("div");
    modal.className = "modal";
    modal.style.cssText = "position:absolute;left:0;top:0;width:360px";
    modal.innerHTML = '<div class="SkillActionDetail_regularComponent__y" style="display:flex;flex-direction:column"><div class="SkillActionDetail_name__y">' + name + '</div>' +
      '<div class="SkillActionDetail_maxActionCountInput__y"><input type="text" value="∞"></div>' +
      '<div class="SkillActionDetail_buttonsContainer__y"><button class="start">Start</button><button class="queue">Add to Queue</button></div></div>';
    document.body.appendChild(modal);
  };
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
new WebSocketServer({ server }).on("connection", (socket) => socket.send(JSON.stringify(character)));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 400, height: 600, deviceScaleFactor: 2 });
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await wait(600);
    // The line is in before the window is first drawn: the buttons never move under a finger.
    const atOnce = await page.evaluate(async (name) => {
        window.openPanel(name);
        await new Promise((r) => requestAnimationFrame(r));
        return !!document.querySelector(".modal .mwia-target");
    }, milk.name);
    check("the line is in before the window is drawn", atOnce);
    await page.waitForSelector(".modal .mwia-target input", { timeout: 5000 }).catch(() => null);
    const placed = await page.evaluate(() => {
        const line = document.querySelector(".modal .mwia-target");
        const buttons = document.querySelector(".modal .SkillActionDetail_buttonsContainer__y");
        return line && { before: !!(line.compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING), placeholder: line.querySelector("input").placeholder, out: line.querySelector(".mwia-target-out").textContent };
    });
    check("a level field above the window's buttons, the next level as its hint", placed?.before && placed.placeholder === String(milking.level + 1) && placed.out === "", JSON.stringify(placed));

    await page.type(".modal .mwia-target input", String(target));
    await page.waitForFunction((n) => document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input").value === String(n), { timeout: 3000 }, need).catch(() => null);
    const filled = await page.evaluate(() => ({ count: document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input").value, out: document.querySelector(".modal .mwia-target-out").textContent, kept: localStorage.getItem("mwia-target-levels") }));
    check("typing the level fills in the actions it takes", filled.count === String(need), `${JSON.stringify(filled)} vs ${need}`);
    check("with how long they run", /^⏱ \d+(s|m|h \d\dm|d \d+h)$/.test(filled.out), filled.out);
    check("the level is kept per skill", JSON.parse(filled.kept || "{}").milking === target, filled.kept);
    await page.screenshot({ path: path.join(shotDir, "target-level.png") });

    // Without a level: where the count in the box takes you.
    await page.evaluate(() => { const i = document.querySelector(".modal .mwia-target input"); i.value = ""; i.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.evaluate((n) => { const i = document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input"); i.value = String(n); i.dispatchEvent(new Event("input", { bubbles: true })); }, need - 1);
    // (the line still shows the level of the count before for up to a tick)
    await page.waitForFunction((t) => (document.querySelector(".modal .mwia-target-out")?.textContent || "").startsWith(`→ Lv ${t - 1}`), { timeout: 3000 }, target).catch(() => null);
    const reach = await page.$eval(".modal .mwia-target-out", (n) => n.textContent);
    check("without a level: the level the count reaches (one short of it)", new RegExp(`^→ Lv ${target - 1}\\.9 · ⏱ `).test(reach), reach);

    // A later window: the kept level offers to fill in the count.
    await page.evaluate((t) => localStorage.setItem("mwia-target-levels", JSON.stringify({ milking: t })), target);
    await page.evaluate((name) => window.openPanel(name), milk.name);
    await page.waitForSelector(".modal .mwia-target-fill", { timeout: 5000 }).catch(() => null);
    const offer = await page.evaluate(() => ({ field: document.querySelector(".modal .mwia-target input")?.value, fill: document.querySelector(".modal .mwia-target-fill")?.textContent, count: document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input").value }));
    check("a later window has the level and a button with the count, not filled in by itself", offer.field === String(target) && offer.fill === need.toLocaleString("en-US") && offer.count === "∞", JSON.stringify(offer));
    await page.click(".modal .mwia-target-fill");
    await page.waitForFunction((n) => document.querySelector(".modal .SkillActionDetail_maxActionCountInput__y input").value === String(n), { timeout: 3000 }, need).catch(() => null);
    check("its button fills it in", await page.$eval(".modal .SkillActionDetail_maxActionCountInput__y input", (i) => i.value) === String(need));
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
