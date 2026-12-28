// 🔍 Group finder in the game's Find Party tab: the box with your combat level and the zones to
// look at first (from the ⚔ plan's look at every zone), a tap on one showing that zone's parties
// through the game's own picker – one request – or, without Find Party's component, through the
// game's "go to Find Party"; the parties with an empty slot for your level outlined with its
// role, the rest dimmed; a second tap within 5 s sends nothing.
// Usage: node test/party-finder-browser-test.mjs <screenshot-dir>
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
const character = fixtureCharacter(); // combat level 18 (stamina 14, intelligence 17, attack 12, defense 11, magic 21)
let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail && !ok ? " — " + detail : "")); if (!ok) failures++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const plan = { 1: { result: { settings: { style: "magic" }, phases: [], zonesNow: [
    { zoneHrid: "/actions/combat/golem_cave", tier: 1, levelsPerDay: 2.1, deathsPerHour: 0 },
    { zoneHrid: "/actions/combat/twilight_zone", tier: 0, levelsPerDay: 1.8, deathsPerHour: 0.2 },
    { zoneHrid: "/actions/combat/black_bear", tier: 0, levelsPerDay: 9, deathsPerHour: 0 },
] }, status: null, sent: null } };

const slotOf = (id, role, min, max, who = null, leader = false) => ({ id, role, minCombatLevel: min, maxCombatLevel: max, characterID: who, isLeader: leader, isReady: !!who });
const party = (id, leader, slots) => ({
    party: { id, actionHrid: "/actions/combat/golem_cave", difficultyTier: 1, hasRepeatLimit: false, isPrivate: false, status: "recruiting", updatedAt: "2026-12-11T10:00:00Z" },
    partySlotMap: Object.fromEntries(slots.map((s) => [String(s.id), s])),
    sharableCharacterMap: { [id * 100]: { name: leader } },
});
const listFor = (actionHrid, difficultyTier) => ({
    type: "party_list_updated",
    actionHrid,
    difficultyTier,
    linkedPartyInfo: null,
    partyInfoList: actionHrid === "/actions/combat/golem_cave" ? [
        party(1, "Ann", [slotOf(11, "tank", 1, 200, 100, true), slotOf(12, "damage_dealer", 10, 30), slotOf(13, "support", 40, 90)]),
        party(2, "Bo", [slotOf(21, "damage_dealer", 1, 200, 200, true), slotOf(22, "any_role", 50, 200)]),
    ] : [],
});

const page_html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><script src="/advisor.user.js"></script></head>
<body style="background:#1b1f35;color:#fff;font:14px sans-serif"><div id="root"><div id="tab" style="width:380px"></div></div>
<script>
  const xhr = new XMLHttpRequest(); xhr.open("GET", "/client-data.json", false); xhr.send();
  const data = JSON.parse(xhr.responseText);
  window.localStorageUtil = { getInitClientData: () => data };
  window.calls = [];
  const ws = new WebSocket("ws://" + location.host + "/fake/api.milkywayidle.com/ws");
  // The game's Find Party: its pickers' component and the list it renders.
  const rootFiber = { stateNode: null, child: null, return: null, sibling: null };
  const finder = { state: { actionHrid: "", difficultyTier: 0 }, renderPartyList() {},
    setState(update, done) { Object.assign(this.state, update); if (done) done(); } };
  finder.handleViewPartyList = () => { window.calls.push("view " + finder.state.actionHrid + " " + finder.state.difficultyTier); ws.send(JSON.stringify({ type: "view_party_list", viewPartyListData: { actionHrid: finder.state.actionHrid, difficultyTier: finder.state.difficultyTier } })); };
  window.mountFinder = (hrid, tier) => {
    document.getElementById("tab").innerHTML = '<div class="FindParty_findParty__x"><div class="FindParty_optionsContainer__x">[Select Zone] [T0]</div><div class="FindParty_partyList__x"></div></div>';
    rootFiber.child = { stateNode: finder, child: null, sibling: null, return: rootFiber };
    if (hrid) { finder.state = { actionHrid: hrid, difficultyTier: tier }; finder.handleViewPartyList(); }
  };
  window.unmountFinder = () => { rootFiber.child = null; };
  rootFiber.stateNode = { handleGoToFindParty: (hrid, tier) => { window.calls.push("go " + hrid + " " + tier); window.mountFinder(hrid, tier); } };
  document.getElementById("root")._reactRootContainer = { current: rootFiber };
  const roleName = { any_role: "Any Role", damage_dealer: "Damage", support: "Support", tank: "Tank" };
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    window.lastType = m.type;
    if (m.type !== "party_list_updated") return;
    document.querySelector(".FindParty_partyList__x").innerHTML = m.partyInfoList.map((p) => {
      const leader = Object.values(p.partySlotMap).find((s) => s.isLeader);
      const name = p.sharableCharacterMap[leader.characterID].name;
      const slots = Object.values(p.partySlotMap).map((s) => '<div class="FindParty_partySlot__x ' + (s.characterID ? "FindParty_ready__x" : "FindParty_empty__x") + '" style="padding:4px;margin:2px;border:1px solid #556"><div class="FindParty_firstRow__x"><div class="FindParty_role__x">' + roleName[s.role] + '</div></div><div class="FindParty_secondRow__x">' + (s.characterID ? p.sharableCharacterMap[s.characterID]?.name || "?" : "Lv." + s.minCombatLevel + "-" + s.maxCombatLevel) + '</div></div>').join("");
      return '<div class="FindParty_party__x" style="margin:6px 0;padding:4px;background:#252a4a"><div class="FindParty_partyName__x">' + name + "'s party</div><div class=\\"FindParty_partyOptions__x\\">Combat Zone: Golem Cave · T1</div><div class=\\"FindParty_partySlots__x\\" style=\\"display:flex\\">" + slots + "</div></div>";
    }).join("");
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
const sockets = [];
new WebSocketServer({ server }).on("connection", (socket) => {
    sockets.push(socket);
    socket.send(JSON.stringify(character));
    socket.on("message", (raw) => {
        const m = JSON.parse(String(raw));
        if (m.type === "view_party_list") socket.send(JSON.stringify(listFor(m.viewPartyListData.actionHrid, m.viewPartyListData.difficultyTier)));
    });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${server.address().port}`;

const executablePath = process.env.BROWSER_PATH || "/usr/bin/firefox";
const browser = await puppeteer.launch({ browser: "chrome", executablePath, headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => { if (/MWI Advisor/.test(m.text())) console.log("console:", m.text()); });
    await page.setViewport({ width: 400, height: 900, deviceScaleFactor: 2 });
    await page.evaluateOnNewDocument((kept) => localStorage.setItem("mwia-combat-plan", kept), JSON.stringify(plan));
    await page.goto(origin);
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.evaluate(() => window.mountFinder());
    await page.waitForSelector(".mwia-pf-box", { timeout: 10000 }).catch(() => null);
    const box = await page.evaluate(() => document.querySelector(".mwia-pf-box")?.innerText || "");
    const chips = await page.$$eval(".mwia-pf-box .mwia-pf-chips:not(.mwia-pf-all *) .mwia-pf-chip", (b) => b.map((x) => x.innerText.replace(/\s+/g, " ").trim()));
    check("the box sits above Find Party, with your combat level", /Group finder/.test(box) && /Your combat level 18/.test(box) && (await page.evaluate(() => document.querySelector(".mwia-pf-box")?.nextElementSibling?.className.includes("FindParty_findParty"))), box.slice(0, 200));
    check("look first: group zones best alone first, a tier up after each, no zone a party can't fight in", /^Golem Cave T1/.test(chips[0] || "") && chips.some((c) => /^Golem Cave T2 ↑/.test(c)) && chips.some((c) => /^Twilight Zone T0/.test(c)) && !chips.some((c) => /Bear/i.test(c)), JSON.stringify(chips));
    check("every group zone and tier under All group zones", (await page.$$eval(".mwia-pf-all .mwia-pf-row", (r) => r.length)) === 15);

    // A tap on Golem Cave T1: the picker's own request, the list marked.
    await page.click('.mwia-pf-box .mwia-pf-chip[data-pf-zone="/actions/combat/golem_cave"][data-pf-tier="1"]');
    await page.waitForFunction(() => document.querySelectorAll(".mwia-pf-tag").length === 2, { timeout: 8000 }).catch(() => null);
    const calls = await page.evaluate(() => window.calls);
    check("one tap, one list request, through Find Party's picker", calls.join() === "view /actions/combat/golem_cave 1", calls.join());
    const cards = await page.$$eval(".FindParty_party__x", (c) => c.map((x) => ({ mark: x.dataset.mwiaParty || "", tag: x.querySelector(".mwia-pf-tag")?.textContent || "", fit: [...x.querySelectorAll(".FindParty_partySlot__x")].map((s) => s.dataset.mwiaSlotFit || "") })));
    check("a party with an empty slot for level 18 outlined, the slot and its role named", cards[0]?.mark === "fit" && /Room for you \(level 18\): Damage/.test(cards[0].tag) && cards[0].fit.join() === ",1,", JSON.stringify(cards[0]));
    check("a party without one dimmed", cards[1]?.mark === "nofit" && /No empty slot for level 18/.test(cards[1].tag), JSON.stringify(cards[1]));
    await page.waitForFunction(() => /✓1/.test(document.querySelector('.mwia-pf-chip[data-pf-zone="/actions/combat/golem_cave"][data-pf-tier="1"]')?.innerText || ""), { timeout: 5000 }).catch(() => null);
    const after = await page.evaluate(() => document.querySelector(".mwia-pf-box")?.innerText || "");
    check("the box says what was seen here, and the zone's button ✓1", /Golem Cave T1: 1 of 2 parties have room for you/.test(after) && /✓1/.test(await page.$eval('.mwia-pf-chip[data-pf-zone="/actions/combat/golem_cave"][data-pf-tier="1"]', (b) => b.innerText)), after.slice(0, 300));
    check("what was seen is kept in the browser", await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-party-seen") || "{}")["/actions/combat/golem_cave|1"]?.withRoom === 1));
    await page.screenshot({ path: path.join(shotDir, "party-finder.png"), fullPage: true });

    // A second tap at once sends nothing.
    await page.click('.mwia-pf-box .mwia-pf-chip[data-pf-zone="/actions/combat/twilight_zone"][data-pf-tier="0"]');
    await wait(500);
    check("a second tap within 5 s sends nothing and says why", (await page.evaluate(() => window.calls.length)) === 1 && /Wait a few seconds/.test(await page.evaluate(() => document.querySelector(".mwia-pf-box")?.innerText || "")));

    // Without Find Party's component: the game's "go to Find Party".
    await wait(5000);
    await page.evaluate(() => window.unmountFinder());
    await page.evaluate(() => { const d = document.querySelector(".mwia-pf-all"); if (d) d.open = true; });
    await page.click('.mwia-pf-all .mwia-pf-chip[data-pf-zone="/actions/combat/twilight_zone"][data-pf-tier="0"]');
    await page.waitForFunction(() => window.calls.length >= 3, { timeout: 5000 }).catch(() => null);
    const calls2 = await page.evaluate(() => window.calls);
    check("without the picker: the game's go-to-Find-Party, which asks for the list", calls2.slice(1).join() === "go /actions/combat/twilight_zone 0,view /actions/combat/twilight_zone 0", calls2.join());
    await page.waitForFunction(() => /Twilight Zone T0: 0 of 0/.test(document.querySelector(".mwia-pf-box")?.innerText || ""), { timeout: 5000 }).catch(() => null);
    check("an empty list: nothing with room, the box says so", /Twilight Zone T0: 0 of 0/.test(await page.evaluate(() => document.querySelector(".mwia-pf-box")?.innerText || "")));

    // With the ⚔ plan's group simulation: ranked by your share in a duo or trio, against your best alone.
    const plan2 = structuredClone(plan);
    plan2[1].result.partyNow = [
        { zoneHrid: "/actions/combat/golem_cave", tier: 1, size: 2, levelsPerDay: 2.0, xpPerHour: 20000, lootPerHour: 50000, deathsPerHour: 0 },
        { zoneHrid: "/actions/combat/golem_cave", tier: 1, size: 3, levelsPerDay: 1.7, xpPerHour: 17000, lootPerHour: 40000, deathsPerHour: 0 },
        { zoneHrid: "/actions/combat/golem_cave", tier: 3, size: 3, levelsPerDay: 9.5, xpPerHour: 90000, lootPerHour: 200000, deathsPerHour: 0.5 },
    ];
    await page.evaluateOnNewDocument((kept) => localStorage.setItem("mwia-combat-plan", kept), JSON.stringify(plan2));
    await page.reload();
    await page.waitForFunction(() => window.lastType === "init_character_data", { timeout: 10000 });
    await page.evaluate(() => window.mountFinder());
    await page.waitForSelector(".mwia-pf-box", { timeout: 10000 }).catch(() => null);
    const box2 = await page.evaluate(() => document.querySelector(".mwia-pf-box")?.innerText || "");
    if (!box2) console.log("DEBUG", await page.evaluate(() => "lastType=" + window.lastType + " launcher=" + !!document.querySelector(".mwia-launcher") + " plan=" + (localStorage.getItem("mwia-combat-plan") || "").slice(0, 80)));
    const chips2 = await page.$$eval(".mwia-pf-box > .mwia-pf-chips .mwia-pf-chip", (b) => b.map((x) => ({ text: x.innerText.replace(/\s+/g, " ").trim(), better: !!x.querySelector(".mwia-pf-better") })));
    check("with the group simulation: what a party gives you, against your best alone", /Where a party gives you the most/.test(box2) && /your best alone: Black Bear T0, 9\.0/i.test(box2), box2.slice(0, 400));
    check("…each zone and tier at its better size, best first, green where it beats alone", /^Golem Cave T3 9\.5\/d trio/.test(chips2[0]?.text || "") && chips2[0].better && /^Golem Cave T1 2\.0\/d duo/.test(chips2[1]?.text || "") && !chips2[1].better && chips2.length === 2, JSON.stringify(chips2));

    // Your fights: a trio fight, its log entry kept with the party's size.
    const t0 = Date.now();
    const partyMsg = (status) => ({ type: "party_updated", partyInfo: { party: { id: 5, status, actionHrid: "/actions/combat/golem_cave", difficultyTier: 3 }, partySlotMap: { 1: { characterID: 1, isLeader: true }, 2: { characterID: 2 }, 3: { characterID: 3 } }, sharableCharacterMap: {} } });
    sockets.forEach((so) => so.send(JSON.stringify(partyMsg("battling"))));
    await wait(1500);
    const t1 = Date.now();
    sockets.forEach((so) => so.send(JSON.stringify(partyMsg("recruiting"))));
    await wait(300);
    sockets.forEach((so) => so.send(JSON.stringify({ type: "loot_log_updated", lootLog: [{ characterActionId: 1, actionHrid: "/actions/combat/golem_cave", startTime: new Date(t0 + 300).toISOString(), endTime: new Date(t1 - 100).toISOString(), actionCount: 3, drops: { "/items/coin::0": 30 }, xpGains: { "/skills/magic": 50 } }] })));
    await page.waitForFunction(() => (JSON.parse(localStorage.getItem("mwia-fights") || "{}")["1"]?.fights || []).length === 1, { timeout: 8000 }).catch(() => null);
    const kept = await page.evaluate(() => JSON.parse(localStorage.getItem("mwia-fights") || "{}")["1"]?.fights?.[0] || null);
    check("a fight in a party is kept with the party's size and tier", kept && kept.size === 3 && kept.tier === 3 && kept.zoneHrid === "/actions/combat/golem_cave" && kept.extra.actionCount === 3, JSON.stringify(kept));
    await page.waitForFunction(() => /Your fights/.test(document.querySelector(".mwia-pf-box")?.innerText || ""), { timeout: 5000 }).catch(() => null);
    await page.evaluate(() => { const d = document.querySelector(".mwia-pf-fights"); if (d) d.open = true; });
    await wait(300);
    const row = await page.evaluate(() => document.querySelector(".mwia-pf-fights tr:nth-child(2)")?.innerText.replace(/\s+/g, " ") || "");
    check("…shown with its XP and loot a day against the simulation's trio", /Golem Cave T3 trio/.test(row) && /\(sim 2\.2M\)/.test(row) && /\(sim 4\.8M/.test(row), row);
    await page.screenshot({ path: path.join(shotDir, "party-finder-group.png"), fullPage: true });
    check("no page errors", errors.length === 0, errors.join(" | "));
} finally {
    await browser.close();
    server.close();
}
console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
