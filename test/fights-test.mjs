// Your fights: party sessions from the game's party messages, the log's fights with the party
// each was fought in, merging, the Pi's store, and what the simulation said for a fight.
// Usage: node test/fights-test.mjs

import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fightRecords, mergeFights, partyFighting, simulatedFor, sizeName, trackSessions, validFight } from "../src/fights.js";
import { openFightsStore } from "../pi/fights-store.mjs";
import { suggestGroupZones, partyZones } from "../src/party-finder.js";
import { readFileSync } from "node:fs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const H = 3600000;
const party = (status, size, tier = 2, id = 7) => ({ party: { id, status, actionHrid: "/actions/combat/golem_cave", difficultyTier: tier }, partySlotMap: Object.fromEntries(Array.from({ length: 3 }, (_, i) => [i, { characterID: i < size ? 100 + i : null }])) });

check("a party fighting: zone, tier, members", JSON.stringify(partyFighting(party("battling", 3))) === JSON.stringify({ partyId: 7, zoneHrid: "/actions/combat/golem_cave", tier: 2, size: 3 }) && partyFighting(party("recruiting", 3)) === null && partyFighting(null) === null);
let s = trackSessions([], party("recruiting", 2), 0);
s = trackSessions(s, party("battling", 3), 1 * H);
s = trackSessions(s, party("battling", 3), 1.5 * H); // the same fight: nothing new
s = trackSessions(s, party("battling", 2), 2 * H); // one left: a new session
s = trackSessions(s, null, 3 * H);
check("sessions: opened when the fight starts, a new one when the party changes, closed when it stops", s.length === 2 && s[0].start === 1 * H && s[0].end === 2 * H && s[0].size === 3 && s[1].start === 2 * H && s[1].end === 3 * H && s[1].size === 2, JSON.stringify(s));

const log = [
    { actionHrid: "/actions/combat/golem_cave", startTime: new Date(1.1 * H).toISOString(), endTime: new Date(1.9 * H).toISOString(), drops: { "/items/coin::0": 1000 }, xpGains: { "/skills/magic": 500 }, characterActionId: 9, partyID: 7 },
    { actionHrid: "/actions/combat/smelly_planet", startTime: new Date(4 * H).toISOString(), endTime: new Date(5 * H).toISOString(), drops: {}, xpGains: {}, characterActionId: 10 },
    { actionHrid: "/actions/combat/smelly_planet", startTime: new Date(6 * H).toISOString(), endTime: null, drops: {}, xpGains: {} }, // still going
    { actionHrid: "/actions/milking/cow", startTime: new Date(0).toISOString(), endTime: new Date(H).toISOString() },
];
const f = fightRecords(log, s, [{ id: 10, difficultyTier: 1 }], 7 * H);
check("fights: finished combat only, the party's size and tier, the job's tier when solo", f.length === 2 && f[0].size === 3 && f[0].tier === 2 && Math.abs(f[0].hours - 0.8) < 1e-9 && f[1].size === 1 && f[1].tier === 1, JSON.stringify(f.map((x) => [x.zoneHrid, x.size, x.tier, x.hours])));
check("fights: the entry's other fields kept to learn from", f[0].extra.partyID === 7 && f[0].extra.characterActionId === 9 && f[0].xp["/skills/magic"] === 500);
check("fights: valid, merged newest first by key", f.every(validFight) && mergeFights([f[1]], [f[0], f[1]]).map((x) => x.size).join() === "1,3" && !validFight({ key: "x" }));

const store = openFightsStore(mkdtempSync(path.join(tmpdir(), "mwia-fights-")));
const a = store.add("713560", f);
const again = store.add("713560", f);
check("store: kept, the same again not written twice, read back newest first", a.ok && a.accepted === 2 && again.accepted === 0 && store.get("713560").fights.length === 2 && store.get("713560").fights[0].start > store.get("713560").fights[1].start);
check("store: a bad character or list refused", !store.add("../x", f).ok && !store.add("1", "nope").ok && store.get("../x").fights.length === 0);

const zonesNow = [{ zoneHrid: "/actions/combat/golem_cave", tier: 2, levelsPerDay: 1.5, xpPerHour: 9000 }, { zoneHrid: "/actions/combat/black_bear", tier: 0, levelsPerDay: 2.0 }];
const partyNow = [
    { zoneHrid: "/actions/combat/golem_cave", tier: 2, size: 2, levelsPerDay: 1.6, xpPerHour: 9500 },
    { zoneHrid: "/actions/combat/golem_cave", tier: 2, size: 3, levelsPerDay: 1.4, xpPerHour: 8000 },
    { zoneHrid: "/actions/combat/golem_cave", tier: 4, size: 3, levelsPerDay: 2.4, xpPerHour: 15000 },
];
check("what the simulation said: the fight's zone, tier and party size", simulatedFor(f[0], zonesNow, partyNow).xpPerHour === 8000 && simulatedFor({ ...f[0], tier: 4, size: 2 }, zonesNow, partyNow) === null && simulatedFor({ ...f[0], tier: 2, size: 1 }, zonesNow, partyNow).xpPerHour === 9000 && simulatedFor({ ...f[0], tier: null }, zonesNow, partyNow) === null);
check("names: solo, duo, trio", sizeName(1) === "solo" && sizeName(2) === "duo" && sizeName(3) === "trio");

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const zones = partyZones({ actionDetailMap: JSON.parse(readFileSync(path.join(root, "engine/data/actionDetailMap.json"), "utf8")) });
const g = suggestGroupZones(zones, partyNow, zonesNow);
check("look first with the group simulation: each zone and tier at its better size, best first, against your best alone", g.list.length === 2 && g.list[0].tier === 4 && g.list[0].best.size === 3 && g.list[0].beats && g.list[1].best.size === 2 && !g.list[1].beats && g.soloBest.zoneHrid === "/actions/combat/black_bear" && g.list[1].solo.xpPerHour === 9000, JSON.stringify(g));

console.log(failures ? `${failures} failed` : "All checks passed");
process.exit(failures ? 1 : 0);
