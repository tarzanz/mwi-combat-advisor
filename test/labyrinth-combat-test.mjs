// The Pi's nightly Labyrinth combat analyses (dist/pi-labyrinth-combat.mjs, built from
// pi/labyrinth-combat-entry.js): run for the test character as the Pi runs it – a request,
// the game data gzipped, a market file – and the result read back.
//   node test/labyrinth-combat-test.mjs        (after npm run build)
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { buildProfile } from "../src/profile.js";
import { lastDue, openLabyrinthCombat } from "../pi/labyrinth-combat-store.mjs";
import { fixtureCharacter } from "./fixture-character.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const data = {};
for (const f of readdirSync(path.join(root, "engine/data"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(root, "engine/data", f), "utf8"));
data.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));

const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-labcombat-"));
const charDir = path.join(dir, "1");
const rawDir = path.join(dir, "raw", "2026-11-15");
mkdirSync(charDir, { recursive: true });
mkdirSync(rawDir, { recursive: true });
const dataFile = path.join(dir, "game-data.json.gz");
writeFileSync(dataFile, gzipSync(JSON.stringify({ hash: "test", data })));
// A market where a few things are for sale.
const market = { timestamp: 1794776760, marketData: { "/items/cheese_sword": { 0: { a: 2000, b: 1500 } }, "/items/cheese_spear": { 0: { a: 2500, b: 2000 } }, "/items/cheese_mace": { 0: { a: 2600, b: 2000 } } } };
writeFileSync(path.join(rawDir, "1794776760.json.gz"), gzipSync(JSON.stringify(market)));

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const profile = buildProfile(character, items, data);
const request = {
    character: { id: 1, name: "TestMage" },
    at: 1234,
    version: "test",
    // The second is the same loadout: the check picks the first for every room, but the second is marked for
    // the Labyrinth (buildFor) and has its style, so only the second is built.
    setups: [{ id: "equipped", name: "Equipped now", profile }, { id: "lab", name: "Lab copy", profile }],
    buildFor: ["lab"],
    crates: { coffee: null, food: null },
    settings: { accuracy: "fast", budget: 100000, spending: "all" },
    who: null,
};
writeFileSync(path.join(charDir, "request.json"), JSON.stringify(request));

const started = Date.now();
execFileSync(process.execPath, ["--max-old-space-size=384", path.join(root, "dist/pi-labyrinth-combat.mjs"), charDir, dataFile, path.join(dir, "raw")], { stdio: "inherit", env: { ...process.env, MWIA_LAB_COMBAT_WORKERS: "2" } });
const ms = Date.now() - started;
const result = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
console.log(`ran in ${ms} ms`);

check("the result is whole and for the request", result.done === true && result.stage === "done" && result.requestAt === 1234 && result.character === "TestMage" && result.dataHash === "test", JSON.stringify({ done: result.done, stage: result.stage, requestAt: result.requestAt }));
check("Check the rooms: all ten monsters with a curve", result.lab?.monsters?.length === 10 && result.lab.monsters.every((m) => m.curve.length > 3 && m.setupName === "Equipped now"), String(result.lab?.monsters?.length));
check("What should I improve: changes measured", result.improve?.candidates?.length > 5 && result.improve.candidates.every((c) => Number.isFinite(c.levels)), String(result.improve?.candidates?.length));
const build = result.builds?.find((b) => b.setupId === "lab");
check("Build a loadout for the one marked for the Labyrinth – not for the picked one of the same style", result.builds?.length === 1 && build?.style === "magic" && build.build && Array.isArray(build.build.picks) && build.build.after.length > 0 && !build.build.profile, JSON.stringify(result.builds?.map((b) => ({ id: b.setupId, style: b.style, error: b.error, picks: b.build?.picks?.length }))));
const setup = build?.build?.setup;
const abilityHrids = (setup?.abilities || []).filter(Boolean).map((a) => a.hrid);
check("the build says the loadout as built: gear, abilities, their order and every ability's triggers", !!setup && Object.keys(setup.equipment).length > 0 && abilityHrids.length > 0 && setup.order.every((h) => abilityHrids.includes(h)) && abilityHrids.every((h) => Array.isArray(setup.abilityTriggers[h])), JSON.stringify(setup && { abilities: abilityHrids, order: setup.order, triggers: Object.keys(setup.abilityTriggers) }));
check("the order and triggers were tuned from measured rooms (the abilities' casts counted)", build?.build?.tuning?.rounds >= 1 && build.build.tuning.casts > 0, JSON.stringify(build?.build?.tuning));
const tuned = build?.build?.picks?.filter((p) => p.kind === "abilityOrder" || p.kind === "trigger") || [];
console.log(`picks: ${(build?.build?.picks || []).map((p) => p.kind + ":" + (p.hrid || p.order?.join(">") || "")).join(", ") || "none"}; tested ${build?.build?.tested}`);
check("a tuned order or trigger, if any, is a whole change", tuned.every((p) => p.levels >= 0.5 && (p.kind === "abilityOrder" ? p.order.length > 1 : Array.isArray(p.triggers) && p.triggers.every((t) => t.conditionHrid && t.dependencyHrid))), JSON.stringify(tuned));
check("the market file's time is kept", result.pricesAt === 1794776760000);
const progress = JSON.parse(readFileSync(path.join(charDir, "progress.json"), "utf8"));
check("progress written", ["check", "improve", "build"].includes(progress.stage) && progress.total > 0, JSON.stringify(progress));
check("the run says its threads and saved its simulated rooms beside the character", result.workers === 2 && result.cache?.kept === 0 && result.cache.saved > 100 && existsSync(path.join(dir, "sim-cache.json.gz")), JSON.stringify({ workers: result.workers, cache: result.cache }));

// The same request again (3 threads this time): every room comes from the saved runs, the result is the same.
{
    const again = Date.now();
    execFileSync(process.execPath, ["--max-old-space-size=384", path.join(root, "dist/pi-labyrinth-combat.mjs"), charDir, dataFile, path.join(dir, "raw")], { stdio: "inherit", env: { ...process.env, MWIA_LAB_COMBAT_WORKERS: "3" } });
    const msAgain = Date.now() - again;
    const second = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
    console.log(`again in ${msAgain} ms (first ${ms} ms)`);
    const same = (r) => JSON.stringify({ lab: r.lab, improve: r.improve, builds: r.builds.map(({ reused: _r, ...b }) => b) });
    check("again: the saved rooms are used and nothing changes", second.workers === 3 && second.cache?.kept === result.cache.saved && same(second) === same(result), JSON.stringify({ workers: second.workers, cache: second.cache }));
    check("again: much faster", msAgain < ms / 2, `${msAgain} ms against ${ms} ms`);
    check("again: the build kept, the loadout being as it was (with its key and when it was built)", second.builds.length === 1 && second.builds[0].reused === true && second.builds[0].key === build.key && second.builds[0].builtAt === build.builtAt && !!build.key && build.builtAt > 0, JSON.stringify(second.builds.map((b) => [b.setupId, b.reused, b.key, b.builtAt])));
    // A snapshot of another script version or game patch is dropped.
    const snapshot = JSON.parse(gunzipSync(readFileSync(path.join(dir, "sim-cache.json.gz"))).toString("utf8"));
    writeFileSync(path.join(dir, "sim-cache.json.gz"), gzipSync(JSON.stringify({ ...snapshot, generation: "older" })));
    execFileSync(process.execPath, ["--max-old-space-size=384", path.join(root, "dist/pi-labyrinth-combat.mjs"), charDir, dataFile, path.join(dir, "raw")], { stdio: "inherit", env: { ...process.env, MWIA_LAB_COMBAT_WORKERS: "2" } });
    const third = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
    check("a saved cache of another generation isn't used", third.cache?.kept === 0 && same(third) === same(result), JSON.stringify(third.cache));
    // ▶ on the Pi (full): every loadout built again.
    writeFileSync(path.join(charDir, "request.json"), JSON.stringify({ ...request, full: true }));
    execFileSync(process.execPath, ["--max-old-space-size=384", path.join(root, "dist/pi-labyrinth-combat.mjs"), charDir, dataFile, path.join(dir, "raw")], { stdio: "inherit", env: { ...process.env, MWIA_LAB_COMBAT_WORKERS: "2" } });
    const fourth = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
    check("full: built again", fourth.builds.length === 1 && !fourth.builds[0].reused && fourth.builds[0].builtAt > build.builtAt && JSON.stringify(fourth.builds[0].build) === JSON.stringify(build.build), JSON.stringify(fourth.builds.map((b) => [b.reused, b.builtAt])));
    // A loadout changed (other gear): its build isn't kept.
    const { buildKey } = await import("../src/labyrinth-combat.js");
    const settingsOf = { ...request.settings };
    const changed = { ...request.setups[1], profile: { ...profile, equipment: { ...profile.equipment, head: { hrid: "/items/cotton_hat", enhancementLevel: 0 } } } };
    const levelled = { ...request.setups[1], profile: { ...profile, levels: { ...profile.levels, magic: (profile.levels.magic || 1) + 3 } } };
    check("build key: other gear makes another, higher levels don't", buildKey(changed, settingsOf, request.crates, "magic") !== buildKey(request.setups[1], settingsOf, request.crates, "magic") && buildKey(levelled, settingsOf, request.crates, "magic") === buildKey(request.setups[1], settingsOf, request.crates, "magic"));
    writeFileSync(path.join(charDir, "request.json"), JSON.stringify(request));
}

// Which loadouts are built, and which build a loadout's box shows (pure).
{
    const { buildsWanted } = await import("../src/labyrinth-combat.js");
    const { labyrinthBuildFor } = await import("../src/labyrinth.js");
    const { cloneProfile } = await import("../src/profile.js");
    const fist = cloneProfile(profile);
    for (const slot of Object.keys(fist.equipment)) if (/hand/.test(slot)) delete fist.equipment[slot]; // a punch: smash
    const setups = [{ id: "7", profile }, { id: "8", profile }, { id: "9", profile: fist }];
    const lab = { monsters: [{ setupId: "7" }, { setupId: "9" }, { setupId: "7" }] };
    const ids = (list) => list.map((s) => s.id).join(",");
    check("built: the check's picks when nothing is marked", ids(buildsWanted(setups, lab, [], data)) === "7,9");
    check("built: a marked loadout stands in for the check's pick of its style, others stay", ids(buildsWanted(setups, lab, ["8"], data)) === "9,8", ids(buildsWanted(setups, lab, ["8"], data)));
    check("built: a pick that is marked itself stays", ids(buildsWanted(setups, lab, ["7", "8"], data)) === "7,9,8");
    // The game's own Labyrinth loadouts count as marked: the plan's Magic (a combat loadout the
    // check picked for one monster) isn't built next to "Magi (lab)" any more.
    const { labyrinthLoadoutIdsOf } = await import("../src/labyrinth.js");
    const character = { characterLoadoutMap: { 7: { name: "Magic", actionTypeHrid: "/action_types/combat" }, 8: { name: "Magi (lab)", actionTypeHrid: "/action_types/labyrinth" }, 11: { name: "Milking", actionTypeHrid: "/action_types/milking" } } };
    const forPi = labyrinthLoadoutIdsOf(character, {});
    check("built: a Labyrinth loadout is sent as marked, unmarked combat and skilling loadouts aren't", JSON.stringify(forPi) === '["8"]', JSON.stringify(forPi));
    check("built: …so the check's Magic of the same style isn't built", ids(buildsWanted(setups, lab, forPi, data)) === "9,8");
    const builds = [{ setupId: "7", setupName: "Magic", style: "magic", build: { setup: { equipment: profile.equipment } } }, { setupId: "9", setupName: "Punch", style: "smash", build: { setup: { equipment: {} } } }];
    const own = labyrinthBuildFor(builds, "7", profile, data);
    const twin = labyrinthBuildFor(builds, "8", profile, data);
    const fists = labyrinthBuildFor(builds, "10", fist, data);
    check("box: a loadout's own build", own.entry?.setupId === "7" && !own.borrowed);
    check("box: a new loadout borrows the build of its style", twin.entry?.setupId === "7" && twin.borrowed === true && fists.entry?.setupId === "9" && fists.borrowed);
    check("box: none of its style, or the profile not loaded yet: none", !labyrinthBuildFor([builds[1]], "8", profile, data).entry && !labyrinthBuildFor(builds, "8", null, data).entry);
}

// The store: the game's data and a request in, a run at once (no result yet), the nightly schedule.
{
    const piDir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-labcombat-pi-"));
    mkdirSync(path.join(piDir, "raw", "2026-11-15"), { recursive: true });
    writeFileSync(path.join(piDir, "raw", "2026-11-15", "1794776760.json.gz"), gzipSync(JSON.stringify(market)));
    let clock = Date.UTC(2026, 10, 15, 14, 0);
    const logs = [];
    const store = openLabyrinthCombat(piDir, { log: (line) => logs.push(line), hour: 3, checkMs: 0, busy: () => false, now: () => clock, runner: path.join(root, "dist/pi-labyrinth-combat.mjs"), workers: 2, dueMs: 0, gaps: { settleMs: 60000 } });
    check("store: a request needs loadouts with profiles", !store.put({ request: { character: { id: 9 }, setups: [] } }).ok && !store.put({ request: { character: { id: "../x" }, setups: request.setups } }).ok);
    check("store: data that isn't the game's is refused", !store.putData(gzipSync(JSON.stringify({ hash: "x", data: {} }))).ok && !store.putData(Buffer.from("nope")).ok);
    const before = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 555 } });
    check("store: a request without the game's data waits for it", before.ok && before.character === "9" && before.dataHash === null && before.started === false, JSON.stringify(before));
    const took = store.putData(gzipSync(JSON.stringify({ hash: "h1", data })));
    check("store: the game's data taken, and the waiting character starts", took.ok && took.dataHash === "h1" && store.get(9).status.queued === false, JSON.stringify(took));
    await store.idle();
    let got = store.get(9);
    check("store: worked out in a process of its own, read back", got.result?.done === true && got.result.requestAt === 555 && got.result.lab.monsters.length === 10 && got.status.error === null && got.status.ms === 0 && got.dataHash === "h1", JSON.stringify(got.status) + logs.join(" | "));
    // A new request is kept for the night; the next due time is 03:00 UTC.
    const later = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 666 } });
    check("store: a new request without Auto's run waits (no nightly run any more)", later.ok && later.started === false && store.get(9).status.requestAt === 666 && store.get(9).status.next === null, JSON.stringify(store.get(9).status));
    clock = Date.UTC(2026, 10, 16, 3, 5);
    store.tick();
    store.tickDue();
    check("store: nothing at night", !store.get(9).status.queued && !store.get(9).status.running && store.get(9).result.requestAt === 555);
    clock = Date.UTC(2026, 10, 22, 14, 0);
    store.tick();
    check("store: a week on, not in the daytime", !store.get(9).status.queued && store.get(9).result.requestAt === 555);
    clock = Date.UTC(2026, 10, 15, 14, 0) + 3600 * 1000; // back: the rest of the test as it was
    // Auto: a changed loadout runs once settled – but not within 6 h of the last run.
    const ran = store.get(9).status.at;
    const auto = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 666 }, sig: "s2", loadout: "l2" });
    check("store: Auto's run of a changed loadout waits for 6 h after the last one", auto.due >= Date.UTC(2026, 10, 15, 14, 0) + 6 * 3600 * 1000 - 60000 && store.get(9).status.startsAt === auto.due, JSON.stringify({ due: auto.due, ran }));
    store.tickDue();
    check("store: …not before", !store.get(9).status.running && store.get(9).result.requestAt === 555);
    clock = auto.due + 1000;
    store.tickDue();
    await store.idle();
    got = store.get(9);
    check("store: …then run with the newest request", got.result?.requestAt === 666 && got.result.done && !got.status.queued, JSON.stringify(got.status));
    const asked = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 777 }, now: true });
    await store.idle();
    check("store: asked for now, it runs now", asked.started === true && store.get(9).result?.requestAt === 777);
    // A week after the last run, at night: worked out again (the prices have moved).
    const last = store.get(9).status.at;
    clock = Date.UTC(2026, 10, 23, 3, 10);
    store.tick();
    await store.idle();
    check("store: a week on, at night: again for the prices", store.get(9).status.at > last, JSON.stringify(store.get(9).status));
    // A game patch: worked out again, settled and not within 6 h of the last run.
    const patchedAt = store.get(9).status.at;
    store.putData(gzipSync(JSON.stringify({ hash: "h2", data })));
    const startsAt = store.get(9).status.startsAt;
    check("store: a patch queues a run, 6 h after the last", startsAt >= clock + 6 * 3600 * 1000 - 120000, JSON.stringify(store.get(9).status));
    store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 888 }, sig: "s5", loadout: "l5" });
    check("store: …a loadout changed while it waits doesn't put it off", store.get(9).status.startsAt === startsAt, JSON.stringify(store.get(9).status));
    clock = startsAt + 1000;
    store.tickDue();
    await store.idle();
    check("store: …and runs it", store.get(9).status.at > patchedAt);
    const ranAt = clock;
    clock += 7 * 3600 * 1000;
    const levels = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 889 }, sig: "s6", loadout: "l5" });
    check("store: levels alone wait a day after the last run", levels.due === ranAt + 24 * 3600 * 1000, JSON.stringify({ due: levels.due, ranAt }));
    const undone = store.put({ request: { ...request, character: { id: 9, name: "Nine" }, at: 890 }, sig: "s5", loadout: "l5" });
    check("store: …changed back, nothing to run", undone.due === null && !store.get(9).status.queued);
    check("lastDue: today's hour once passed, else yesterday's", lastDue(Date.UTC(2026, 0, 2, 2), 3) === Date.UTC(2026, 0, 1, 3) && lastDue(Date.UTC(2026, 0, 2, 3), 3) === Date.UTC(2026, 0, 2, 3));
}

if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All checks passed");
