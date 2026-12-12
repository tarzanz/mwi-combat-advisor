// The Labyrinth attempt log: what changed in a room between two of the game's messages
// (won, lost, shrouded), which loadout the automation puts on for a room, and the summary.
// Usage: node test/labyrinth-log-test.mjs
// And the game's Labyrinth states kept whole for the Pi (labyrinth-states.js).
const stored = new Map();
globalThis.localStorage = { getItem: (k) => (stored.has(k) ? stored.get(k) : null), setItem: (k, v) => stored.set(k, String(v)), removeItem: (k) => stored.delete(k) };
const { addAttempts, attemptSummary, attemptsForPi, attemptsSentToPi, failsOf, labyrinthAttempts, roomLoadoutId, roomOutcomes, slim, startLabyrinthLog, xpFor, xpGains, xpOf } = await import("../src/labyrinth-log.js");
const { installSocketHook } = await import("../src/game-state.js");
const { recordState, statesForPi, statesSentToPi, stateContext } = await import("../src/labyrinth-states.js");

let failures = 0;
const check = (name, ok, detail = "") => { console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : "")); if (!ok) failures++; };

const cyclops = (extra = {}) => ({ roomType: "/labyrinth_room_types/combat", monsterHrid: "/monsters/cyclops", recommendedLevel: 30, ...extra });
const milking = (extra = {}) => ({ roomType: "/labyrinth_room_types/skilling", skillHrid: "/skills/milking", recommendedLevel: 31, ...extra });
const lab = (rooms, extra = {}) => ({ characterID: 1, isActive: true, currentFloor: 1, startedAt: "t0", shroudCount: 4, roomData: [rooms, [null, null]], ...extra });

check("fails: the room's fail-something fields", failsOf({ failCount: 2, recommendedLevel: 30 }) === 2 && failsOf({ recommendedLevel: 30 }) === 0);

let out = roomOutcomes(lab([cyclops(), milking()]), lab([cyclops({ failCount: 2 }), milking({ isCleared: true })]));
check("two fails and a skilling room cleared", out.length === 3 && out.filter((x) => x.outcome === "loss").map((x) => x.fails).join() === "1,2" && out.find((x) => x.outcome === "win")?.col === 1, JSON.stringify(out.map((x) => [x.col, x.outcome, x.fails])));

out = roomOutcomes(lab([cyclops({ failCount: 2 }), milking()]), lab([cyclops({ failCount: 2, isCleared: true }), milking()]));
check("won after two fails", out.length === 1 && out[0].outcome === "win" && out[0].fails === 2 && out[0].failsBefore === 2);

out = roomOutcomes(lab([cyclops(), milking()]), lab([cyclops({ isCleared: true }), milking()], { shroudCount: 3 }));
check("cleared as a shroud went: shrouded", out.length === 1 && out[0].outcome === "shroud");

out = roomOutcomes(lab([cyclops(), milking()]), lab([cyclops({ isCleared: true }), milking({ isCleared: true })], { shroudCount: 3 }));
check("two cleared, one shroud: can't be told", out.length === 2 && out.every((x) => x.outcome === "cleared"));

out = roomOutcomes(lab([cyclops({ failCount: 1 }), milking()]), lab([{ roomType: "", recommendedLevel: 0, isCleared: true }, milking()]));
check("a cleared room sent without its monster: won, as the room it was", out.length === 1 && out[0].outcome === "win" && out[0].room.monsterHrid === "/monsters/cyclops" && out[0].room.recommendedLevel === 30 && out[0].fails === 1, JSON.stringify(out));
check("a room that turns into another, or loses its monster uncleared: nothing", roomOutcomes(lab([cyclops()]), lab([milking({ isCleared: true })])).length === 0 && roomOutcomes(lab([cyclops()]), lab([{ roomType: "" }])).length === 0);

check("nothing across floors or runs, or for rooms seen for the first time",
    roomOutcomes(lab([cyclops()]), lab([cyclops({ isCleared: true })], { currentFloor: 2 })).length === 0
    && roomOutcomes(lab([cyclops()]), lab([cyclops({ isCleared: true })], { startedAt: "t1" })).length === 0
    && roomOutcomes(lab([null, null]), lab([cyclops({ isCleared: true }), milking()])).length === 0
    && roomOutcomes(lab([cyclops({ isCleared: true })]), lab([cyclops({ isCleared: true })])).length === 0);

const setting = { labyrinthLoadoutMilking: 689019, labyrinthLoadoutCyclops: 689018, labyrinthLoadoutFrostSniper: 691780, labyrinthTeaCrateHrid: "" };
check("the loadout chosen for a room", roomLoadoutId(setting, cyclops()) === 689018 && roomLoadoutId(setting, milking()) === 689019
    && roomLoadoutId(setting, { monsterHrid: "/monsters/frost_sniper" }) === 691780 && roomLoadoutId(setting, { monsterHrid: "/monsters/mimic" }) === null);

const at = 1000;
const summary = attemptSummary([
    { type: "combat", what: "cyclops", level: 30, outcome: "loss", at, predicted: { win: 0.4 } },
    { type: "combat", what: "cyclops", level: 32, outcome: "win", at: at + 1, predicted: { win: 0.6 } },
    { type: "combat", what: "cyclops", level: 33, outcome: "shroud", at: at + 2 },
    { type: "skilling", what: "milking", level: 31, outcome: "win", at: at + 3, predicted: null },
]);
const c = summary[0];
check("summary per room type", summary.length === 2 && c.what === "cyclops" && c.tries === 2 && c.wins === 1 && c.shrouds === 1 && c.won === 0.5 && Math.abs(c.predicted - 0.5) < 1e-9 && c.minLevel === 30 && c.maxLevel === 32
    && summary[1].predicted === null && summary[1].won === 1, JSON.stringify(summary));

// The states for the Pi: each kept once, with what you had; they wait until the Pi has them.
const character = {
    character: { id: 1 },
    characterSkills: [{ skillHrid: "/skills/milking", level: 62 }, { skillHrid: "/skills/magic", level: 69 }],
    characterInfo: { labyrinthTorchCap: 100, labyrinthShroudCap: 4, coins: 5 },
    characterSetting: { labyrinthLoadoutCyclops: 689018, labyrinthMaxAttempts: 1, chatSound: true, labyrinthObject: { a: 1 } },
    characterItems: [
        { itemHrid: "/items/basic_torch", itemLocationHrid: "/item_locations/inventory", count: 240 },
        { itemHrid: "/items/advanced_shroud", itemLocationHrid: "/item_locations/inventory", count: 3 },
        { itemHrid: "/items/basic_tea_crate", itemLocationHrid: "/item_locations/inventory", count: 2 },
        { itemHrid: "/items/cheese", itemLocationHrid: "/item_locations/inventory", count: 9 },
    ],
};
const ctx = stateContext(character);
check("what you had: levels, the shop, the Labyrinth settings, the supplies", ctx.levels.milking === 62 && ctx.shop.TorchCap === 100 && ctx.shop.coins === undefined && ctx.setting.labyrinthMaxAttempts === 1 && ctx.setting.chatSound === undefined && ctx.setting.labyrinthObject === undefined
    && ctx.supplies.basic_torch === 240 && ctx.supplies.advanced_shroud === 3 && ctx.supplies.basic_tea_crate === 2 && ctx.supplies.cheese === undefined, JSON.stringify(ctx));
check("states: no run before any run is nothing to keep", recordState({ characterID: 1, isActive: false }, character, true, 1) === false && statesForPi().length === 0);
const first = lab([cyclops(), milking()], { torchCount: 100 });
check("states: a run's state is kept, the same again is not", recordState(first, character, true, 2) === true && recordState(JSON.parse(JSON.stringify(first)), character, false, 3) === false && statesForPi().length === 1);
recordState(lab([cyclops({ failCount: 1 }), milking()], { torchCount: 99 }), character, false, 4);
recordState({ characterID: 1, isActive: false }, character, false, 5);
const waiting = statesForPi();
check("states: every change waits for the Pi, whole, with what you had", waiting.length === 3 && waiting[0].uid.startsWith("1|t0|") && waiting[0].uid !== waiting[1].uid && waiting[0].late === true && waiting[1].late === false
    && waiting[1].labyrinth.torchCount === 99 && waiting[1].labyrinth.roomData[0][0].failCount === 1 && waiting[1].levels.magic === 69 && waiting[2].labyrinth.isActive === false && waiting.every((x) => x.chars === undefined), JSON.stringify(waiting.map((x) => x.uid)));
statesSentToPi([waiting[0].uid, waiting[1].uid]);
check("states: what the Pi has leaves the queue, also after a reload", statesForPi().length === 1 && JSON.parse(stored.get("mwia-laby-states")).queue.length === 1);
check("states: a state too big isn't kept", recordState({ characterID: 1, isActive: true, roomData: [], junk: "x".repeat(70000) }, character) === false && statesForPi().length === 1);

// Attempts the Pi has are kept here in short: the gear, shop and loadout's contents stay on the Pi.
const full = (uid, extra = {}) => ({ uid, at: Date.now(), floor: 1, row: 0, col: 0, type: "combat", what: "cyclops", level: 30, outcome: "win", fails: 0, levels: { magic: 69 },
    loadout: { id: "7", name: "Magic", gear: { body: "/items/x+5" }, abilities: ["/abilities/a"], food: [], drinks: [] }, worn: { body: "/items/x+5" }, crates: { tea: null }, shop: { TorchCap: 100 },
    predicted: { win: 0.8, how: "check", best: "7", forChosen: true, curve: [1, 2, 3] }, run: "t9", ...extra });
const s1 = slim(full("a"));
check("slim: what the tab uses, no gear or shop", s1.slim && s1.loadout.name === "Magic" && !s1.loadout.gear && !s1.worn && !s1.shop && !s1.crates && s1.predicted.win === 0.8 && s1.predicted.forChosen === true && !s1.predicted.curve && s1.levels.magic === 69 && slim(s1) === s1, JSON.stringify(s1));
addAttempts([full("p1|x"), full("p2|x")]);
check("slim: unsent attempts are kept whole", attemptsForPi().length === 2 && attemptsForPi().every((a) => a.worn && !a.slim));
attemptsSentToPi(["p1|x"]);
const kept = JSON.parse(stored.get("mwia-laby-attempts")).list;
check("slim: what the Pi took is kept in short, the rest whole", kept.find((a) => a.uid === "p1|x")?.slim === true && !kept.find((a) => a.uid === "p1|x").worn && kept.find((a) => a.uid === "p2|x")?.worn && attemptsForPi().length === 1);
addAttempts([full("pc|x")], { fromPi: true });
check("slim: another device's attempt from the Pi comes in short", labyrinthAttempts().find((a) => a.uid === "pc|x")?.slim === true && attemptsForPi().length === 1);
check("slim: the summary is the same in short", JSON.stringify(attemptSummary([full("q")]).map(({ last, ...x }) => x)) === JSON.stringify(attemptSummary([slim(full("q"))]).map(({ last, ...x }) => x)));

// ---------- XP per room ----------
const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());
check("xp: every skill's experience, the gains only", JSON.stringify(xpOf({ characterSkills: [{ skillHrid: "/skills/milking", experience: 10 }, { skillHrid: "/skills/total_level", experience: 99 }] })) === '{"milking":10}'
    && JSON.stringify(xpGains({ milking: 10, magic: 5 }, { milking: 25.5, magic: 5, cooking: 3 })) === '{"milking":15.5}');
check("xp: a room's part – a skilling room its skill, a combat room its combat skills", JSON.stringify(xpFor({ type: "skilling", what: "milking" }, { milking: 5, magic: 2 })) === '{"milking":5}'
    && same(xpFor({ type: "combat", what: "cyclops" }, { milking: 5, magic: 2, stamina: 1 }), { magic: 2, stamina: 1 }) && xpFor({ type: "skilling", what: "cooking" }, { milking: 5 }) === null);

// The game's messages through the socket hook: XP before the room's state, and after it.
const win = { WebSocket: class { constructor(url) { this.url = url; this.handlers = []; } addEventListener(t, fn) { this.handlers.push(fn); } } };
installSocketHook(win);
const socket = new win.WebSocket("wss://api.milkywayidle.com/ws");
const send = (msg) => socket.handlers.forEach((fn) => fn({ data: JSON.stringify(msg) }));
const skills = (milking, magic) => [{ skillHrid: "/skills/milking", level: 62, experience: milking }, { skillHrid: "/skills/magic", level: 69, experience: magic }, { skillHrid: "/skills/stamina", level: 50, experience: 1000 }];
const run = (rooms) => ({ characterID: 1, isActive: true, currentFloor: 1, startedAt: "xp", shroudCount: 4, roomData: [rooms, [null, null]] });
startLabyrinthLog({ predict: () => null });
send({ type: "init_character_data", character: { id: 1 }, characterSkills: skills(100, 500), characterItems: [], characterSetting: {}, characterInfo: {}, labyrinth: run([cyclops(), milking()]) });
// The milking room: its XP comes first, then the state with it cleared.
send({ type: "skills_updated", endCharacterSkills: [{ skillHrid: "/skills/milking", level: 62, experience: 340 }] });
send({ type: "labyrinth_updated", labyrinth: run([cyclops(), milking({ isCleared: true })]) });
// The Cyclops: lost once (no XP), then won – its XP comes after the state.
send({ type: "labyrinth_updated", labyrinth: run([cyclops({ failCount: 1 }), milking({ isCleared: true })]) });
send({ type: "labyrinth_updated", labyrinth: run([cyclops({ failCount: 1, isCleared: true }), milking({ isCleared: true })]) });
send({ type: "skills_updated", endCharacterSkills: [{ skillHrid: "/skills/magic", level: 69, experience: 620 }, { skillHrid: "/skills/stamina", level: 50, experience: 1040 }] });
const ofRun = labyrinthAttempts().filter((a) => a.run === "xp");
const milked = ofRun.find((a) => a.what === "milking");
const won = ofRun.find((a) => a.what === "cyclops" && a.outcome === "win");
const lost = ofRun.find((a) => a.what === "cyclops" && a.outcome === "loss");
check("xp: XP that came before the room's state goes to that room", JSON.stringify(milked?.xp) === '{"milking":240}', JSON.stringify(milked));
check("xp: XP that came after goes to the room just won (combat skills), not to the lost try", same(won?.xp, { magic: 120, stamina: 40 }) && !lost?.xp, JSON.stringify([won?.xp, lost?.xp]));
const sum = attemptSummary(ofRun);
check("xp: the summary's XP per cleared room", sum.find((x) => x.what === "milking")?.xpPerWin === 240 && sum.find((x) => x.what === "cyclops")?.xpPerWin === 160, JSON.stringify(sum.map((x) => [x.what, x.xpPerWin])));
check("xp: kept in short", slim(won).xp?.magic === 120);
check("xp: the states for the Pi carry every skill's XP", statesForPi().some((x) => x.xp?.milking === 340));

if (failures) {
    console.log(`${failures} failed`);
    process.exit(1);
}
console.log("all passed");
