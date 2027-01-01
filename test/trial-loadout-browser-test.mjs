// 🩹 The Trial healer's advice in the game's Loadouts panel, in a real browser: a made-up result of
// the Pi's (Minor Heal first instead of last) for the loadout picked in the tab colours that loadout's
// ability slots – amber while in another slot –, a tap on a slot makes the right ability glow in the
// game's picker, and the slots turn green once the loadout is changed. ⚔ Fights turns it off.
// Usage: BROWSER_PATH=<chromium> node test/trial-loadout-browser-test.mjs [screenshot-dir]
import { readFileSync, readdirSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { WebSocketServer } from "ws";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const [shotDir] = process.argv.slice(2);
const dataDir = path.join(root, "engine/data");
const clientData = {};
for (const f of readdirSync(dataDir)) clientData[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));
clientData.levelExperienceTable ??= Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
const SWARM = "/guild_combat/swarm";
clientData.guildTrialDetailMap ??= {};
clientData.guildTrialDetailMap[SWARM] ??= { hrid: SWARM, name: "Trial Swarm", kind: "combat", monsterHrids: ["/monsters/trial_beetle"], sortIndex: 1 };
const userscript = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js"), "utf8");

// The healer's loadout: Heal, Quick Aid, Minor Heal. The advice: Minor Heal, Heal, Quick Aid.
const A = (id) => "/abilities/" + id;
const NOW = [A("heal"), A("quick_aid"), A("minor_heal")];
const WANT = [A("minor_heal"), A("heal"), A("quick_aid")];
const character = fixtureCharacter();
character.characterAbilities.push(...NOW.map((abilityHrid) => ({ abilityHrid, level: 5, experience: 2000, slotNumber: 0 })));
const worn = character.characterItems.filter((i) => i.itemLocationHrid !== "/item_locations/inventory");
const wearableMap = Object.fromEntries(worn.map((i) => [i.itemLocationHrid, `1::${i.itemLocationHrid}::${i.itemHrid}::0`]));
const healer = (order) => ({ name: "Healer", actionTypeHrid: "/action_types/combat", ordinal: 2, wearableMap, abilityMap: { 1: "", ...Object.fromEntries(order.map((h, i) => [i + 2, h])) }, foodItemHrids: [null, null, null], drinkItemHrids: [null, null, null] });
character.characterLoadoutMap = {
    1: { name: "Magic", actionTypeHrid: "/action_types/combat", isDefault: true, ordinal: 1, wearableMap, abilityMap: { 1: "", 2: A("water_strike") }, foodItemHrids: [null, null, null], drinkItemHrids: [null, null, null] },
    2: healer(NOW),
};
character.characterActions = [];

// The Pi's result: the order heals a third more in every run.
const trialRun = (healing) => ({ trial: { cleared: 0, progress: 0.01, score: 0.01, points: 2, seconds: 100, fights: 1, healing, hps: healing / 100, selfHealing: 0, selfHps: 0, deaths: 2, youDied: 1, repeats: 8 }, hours: 0.03, deaths: 1, healing, xp: {}, xpTotal: 0, loot: 0, cost: 0, profit: 0, consumables: {} });
const resultFor = (input) => {
    const runs = [1000, 1010, 990, 1005, 995].map(trialRun);
    const better = [1330, 1340, 1320, 1335, 1325].map(trialRun);
    const order = { kind: "abilityOrder", slot: "abilityOrder", hrid: WANT.join(">"), order: WANT, was: NOW, cost: 0, owned: true, replaces: null, id: 1, runs: better, result: { ...trialRun(1330), partyDeaths: 0, partyXp: 0 } };
    return { at: Date.now(), finishedAt: Date.now(), ms: 1000, sig: "x", repeats: 8, tested: 1, trial: input.trial, raw: { zone: { name: "Trial Swarm", trial: input.zone.trial, mates: 1 }, hours: 1, seedsPerRound: 5, scope: "all", role: "trial", emptyAbilitySlots: [], starter: null, baseProfile: input.you, base: { ...trialRun(1000), levels: 0, kills: {}, partyDeaths: 0, partyXp: 0 }, baseRuns: runs, telemetry: null, candidates: [order], fromPi: true } };
};
let result = null;

const icon = (sprite, id) => `<svg width="40" height="40"><use href="/static/media/${sprite}_sprite.svg#${id}"></use></svg>`;
const slot = (hrid) => `<div class="Loadouts_slotWrap"><div class="slot" data-test="${hrid.split("/").pop()}">${icon("abilities", hrid.split("/").pop())}</div></div>`;
const panel = (name, order) => `
  <div>Loadouts</div><div><button>View All Loadouts</button><button>Delete Loadout</button></div>
  <div><span>Name</span><span>${name}</span><button>Edit</button></div>
  <div><button>Import Current Setup</button><button>Equip Loadout</button></div>
  <div class="Loadouts_grid"><div class="Loadouts_label">Equipment</div><div class="slot">…</div>
  <div class="Loadouts_label">Abilities</div><div class="Loadouts_slotWrap"><div class="slot">Special Ability</div></div>${order.map(slot).join("")}
  <div class="Loadouts_label">Consumables</div></div>`;
const picker = `<div class="ItemSelector_menu" style="display:flex;gap:4px;margin-top:8px"><div class="slot">Remove</div>${[...NOW, A("water_strike")].map((h) => `<div class="slot" data-pick="${h.split("/").pop()}">${icon("abilities", h.split("/").pop())}</div>`).join("")}</div>`;
const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>.slot { width: 44px; height: 44px; border: 1px solid #556; font-size: 9px } .Loadouts_grid { display: grid; grid-template-columns: repeat(5, 50px); gap: 4px } .Loadouts_label { grid-column: 1 / -1 }</style>
<script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="game">Fake game<div id="loadouts" style="width:360px">${panel("Healer", NOW)}</div><div id="picker"></div></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  ws.onmessage = (e) => { window.lastType = JSON.parse(e.data).type; };
</script></body></html>`;

const marketData = Object.fromEntries(Object.values(clientData.itemDetailMap).map((i) => [i.hrid, { 0: { a: 3 * (i.sellPrice || 1), b: 2.5 * (i.sellPrice || 1) } }]));
const readBody = (req) => new Promise((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
const server = http.createServer(async (req, res) => {
    const json = (value) => { res.setHeader("content-type", "application/json"); res.setHeader("access-control-allow-origin", "*"); res.end(JSON.stringify(value)); };
    const u = new URL(req.url, "http://x");
    if (u.pathname === "/") { res.setHeader("content-type", "text/html"); return res.end(page_html); }
    if (u.pathname === "/advisor.user.js") { res.setHeader("content-type", "text/javascript"); return res.end(userscript); }
    if (u.pathname === "/client-data.json") return json(clientData);
    if (u.pathname === "/game_data/marketplace.json") return json({ marketData });
    if (u.pathname === "/pi/history") return json({ epoch: 1, itemsFrom: 0, items: [], hours: [], days: [], status: { trialHealer: true } });
    if (u.pathname === "/pi/trial-healer" && req.method === "POST") { result ||= resultFor(JSON.parse(await readBody(req)).input); return json({ ok: true }); }
    if (u.pathname === "/pi/trial-healer") return json({ status: {}, result: result && result.at > Number(u.searchParams.get("since") || 0) ? result : null });
    res.statusCode = 404;
    res.end();
});
const week = "2026-12-11T00:00:00Z";
const member = (id) => ({ characterID: id, status: "joined", signedUpCombatTrialHrid: SWARM, signupWeekStartAt: week });
let gameSocket = null;
new WebSocketServer({ server }).on("connection", (socket) => {
    gameSocket = socket;
    socket.send(JSON.stringify(character));
    socket.send(JSON.stringify({ type: "guild_updated", guild: { id: 9, currentWeekStartAt: week, currentTrialsData: "{}" }, guildWeeklyTrialSet: { skillHrids: [], combatHrids: [SWARM] }, guildBuildingLevelMap: {} }));
    socket.send(JSON.stringify({ type: "guild_characters_updated", guildCharacterMap: { 1: member(1), 2: member(2) }, guildSharableCharacterMap: { 1: { name: "TestMage" }, 2: { name: "B" } }, guildTrialSignupLevelMap: {} }));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/`;

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };
const browser = await puppeteer.launch({ executablePath: process.env.BROWSER_PATH || "/usr/bin/chromium-browser", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
try {
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => /MWI Advisor/.test(m.text()) && console.log("   page: " + m.text().slice(0, 300)));
    const boxText = () => page.$eval(".mwia-loadout-box", (n) => n.innerText).catch(() => "");
    const waitBox = (re, gone = false, timeout = 15000) => page.waitForFunction((src, no) => { const text = document.querySelector(".mwia-loadout-box")?.innerText || ""; return text && new RegExp(src).test(text) !== no; }, { timeout }, re, gone).then(() => true, () => false);
    const marks = () => page.$$eval("#loadouts [data-test]", (els) => Object.fromEntries(els.map((el) => [el.dataset.test, el.closest("[data-mwia-slot]")?.dataset.mwiaSlot || el.querySelector("[data-mwia-slot]")?.dataset.mwiaSlot || ""])));
    const glowing = () => page.$$eval("#picker [data-pick]", (els) => els.filter((el) => el.closest("[data-mwia-slot]") || el.querySelector("[data-mwia-slot]")).map((el) => el.dataset.pick));
    const shot = (name) => shotDir && page.screenshot({ path: path.join(shotDir, name) });
    await page.evaluateOnNewDocument((pi) => {
        if (localStorage.getItem("mwia-pi")) return;
        localStorage.setItem("mwia-pi", JSON.stringify({ url: pi, key: "k" }));
        localStorage.setItem("mwia-settings", JSON.stringify({ trialGear: "2", trialAuto: true }));
    }, `${url}pi`);
    await page.goto(url);

    check("the healer's loadout gets the 🩹 box with the order", await waitBox("In this order: Minor Heal → Heal → Quick Aid", false, 90000), await boxText());
    check("…for the trial, on by itself", /Trial healer/.test(await boxText()) && /Trial Swarm/.test(await boxText()) && (await page.$eval('[data-loadout-purpose="trial"]', (b) => b.getAttribute("aria-pressed"))) === "true", await boxText());
    let now = await marks();
    check("abilities in another slot than advised are amber", Object.values(now).every((v) => v === "moved"), JSON.stringify(now));
    await shot("trial-loadout.png");

    // The first slot tapped: the ability that belongs there glows in the game's picker.
    await page.click('#loadouts [data-test="heal"]');
    await page.$eval("#picker", (el, html) => (el.innerHTML = html), picker);
    await page.waitForFunction(() => document.querySelector("#picker [data-mwia-slot]"), { timeout: 5000 }).catch(() => null);
    check("the picker shows the ability for the slot tapped", JSON.stringify(await glowing()) === '["minor_heal"]', JSON.stringify(await glowing()));
    await shot("trial-loadout-picker.png");
    await page.$eval("#picker", (el) => (el.innerHTML = ""));

    // Half way: a slot holding something not advised is red, those in place green.
    await page.$eval("#loadouts", (el, html) => (el.innerHTML = html), panel("Healer", [WANT[0], A("water_strike"), WANT[2]]));
    await page.waitForFunction(() => document.querySelector('#loadouts [data-mwia-slot="wrong"]'), { timeout: 5000 }).catch(() => null);
    now = await marks();
    check("right is green, an ability not advised red", now.minor_heal === "right" && now.quick_aid === "right" && now.water_strike === "wrong", JSON.stringify(now));

    // The loadout saved as advised: all green.
    gameSocket.send(JSON.stringify({ type: "loadouts_updated", characterLoadoutMap: { ...character.characterLoadoutMap, 2: healer(WANT) } }));
    await page.$eval("#loadouts", (el, html) => (el.innerHTML = html), panel("Healer", WANT));
    check("changed as advised, the box says so", await waitBox("Everything as the 🩹 advice says"), await boxText());
    now = await marks();
    check("…and every slot is green", Object.values(now).every((v) => v === "right"), JSON.stringify(now));

    // ⚔ Fights: no 🩹 advice, kept; 🩹 brings it back.
    await page.click('[data-loadout-purpose="fights"]');
    check("⚔ Fights takes the 🩹 advice away", (await waitBox("Trial healer", true)) && Object.values(await marks()).every((v) => !v), await boxText());
    check("…and is kept", (await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-loadout-purpose"))["2"])) === "fights");
    await page.click('[data-loadout-purpose="trial"]');
    check("🩹 Trial brings it back", await waitBox("Trial healer"), await boxText());

    // Another loadout: no 🩹 choice.
    await page.$eval("#loadouts", (el, html) => (el.innerHTML = html), panel("Magic", [A("water_strike")]));
    check("another loadout has no 🩹 choice", (await waitBox("Build Magic for")) && !(await page.$('[data-loadout-purpose="trial"]')), await boxText());
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
