// 🔍 Group finder: combat level as the game works it out, the group zones in the game's data,
// a party list boiled down (empty slots your level fits, their roles), what is kept of the
// lists seen, and which zones and tiers to look at first.
// Usage: node test/party-finder-test.mjs

import { readFileSync } from "node:fs";
import path from "node:path";
import { agoShort, combatLevelFromSkills, combatLevelOf, fitsSlot, keepSeen, partyZones, suggestZones, summarizeList, zoneTierKey } from "../src/party-finder.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const actionDetailMap = JSON.parse(readFileSync(path.join(root, "engine/data/actionDetailMap.json"), "utf8"));

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

// The real character: stamina, intelligence, attack, defense 74, magic 86 → 0.1 × 382 + 0.5 × 86 = 81.2.
check("combat level: the game's formula", combatLevelFromSkills({ stamina: 74, intelligence: 74, attack: 74, defense: 74, melee: 51, ranged: 62, magic: 86 }) === 81);
check("combat level: the server's combat unit first, else the skills", combatLevelOf({ combatUnit: { combatDetails: { combatLevel: 83.7 } } }) === 83 && combatLevelOf({ characterSkills: ["stamina", "intelligence", "attack", "defense"].map((s) => ({ skillHrid: "/skills/" + s, level: 74 })).concat([{ skillHrid: "/skills/magic", level: 86 }]) }) === 81);

const zones = partyZones({ actionDetailMap });
check("group zones: every combat zone a party fits, dungeons with 3 tiers", zones.length === 15 && zones.filter((z) => z.isDungeon).length === 4 && zones.find((z) => z.zoneHrid === "/actions/combat/chimerical_den").tiers.length === 3 && zones.find((z) => z.zoneHrid === "/actions/combat/golem_cave").tiers.length === 6, JSON.stringify(zones.map((z) => [z.zoneHrid, z.tiers.length])));
check("group zones: in the game's order", zones.every((z, i) => i === 0 || (actionDetailMap[zones[i - 1].zoneHrid].sortIndex || 0) <= (actionDetailMap[z.zoneHrid].sortIndex || 0)));

check("a slot: empty and your level within its range", fitsSlot({ minCombatLevel: 70, maxCombatLevel: 90 }, 81) && !fitsSlot({ minCombatLevel: 85, maxCombatLevel: 90 }, 81) && !fitsSlot({ characterID: 5, minCombatLevel: 1, maxCombatLevel: 200 }, 81));

const party = (id, leader, slots) => ({
    party: { id, actionHrid: "/actions/combat/golem_cave", difficultyTier: 2, hasRepeatLimit: false, isPrivate: false, updatedAt: "2026-12-11T10:00:00Z" },
    partySlotMap: Object.fromEntries(slots.map((s, i) => [String(id * 10 + i), { id: id * 10 + i, ...s }])),
    sharableCharacterMap: { [id * 100]: { name: leader } },
});
const list = {
    type: "party_list_updated",
    actionHrid: "/actions/combat/golem_cave",
    difficultyTier: 2,
    partyInfoList: [
        party(1, "Ann", [{ role: "tank", characterID: 100, isLeader: true, minCombatLevel: 1, maxCombatLevel: 200 }, { role: "damage_dealer", minCombatLevel: 70, maxCombatLevel: 90 }, { role: "support", minCombatLevel: 85, maxCombatLevel: 120 }]),
        party(2, "Bo", [{ role: "damage_dealer", characterID: 200, isLeader: true, minCombatLevel: 1, maxCombatLevel: 200 }, { role: "any_role", minCombatLevel: 100, maxCombatLevel: 200 }]),
        party(3, "Cy", [{ role: "damage_dealer", characterID: 300, isLeader: true, minCombatLevel: 1, maxCombatLevel: 200 }, { role: "tank", characterID: 301, minCombatLevel: 1, maxCombatLevel: 200 }]),
    ],
    linkedPartyInfo: null,
};
const s = summarizeList(list, 81, 5000);
check("a list: 3 parties, 1 with room for level 81, as Damage", s.parties === 3 && s.withRoom === 1 && s.roles.join() === "damage_dealer" && s.key === zoneTierKey("/actions/combat/golem_cave", 2) && s.at === 5000, JSON.stringify(s));
const linked = summarizeList({ ...list, linkedPartyInfo: list.partyInfoList[1] }, 81);
check("a list: the party linked in chat isn't counted twice", linked.parties === 3);

const kept = keepSeen({ old: { at: 0 }, [s.key]: { at: 4000, withRoom: 0 } }, s, 6000, 3000);
check("seen: the newest per zone and tier, old ones dropped", !kept.old && kept[s.key].withRoom === 1 && kept[s.key].at === 5000, JSON.stringify(kept));

const zonesNow = [
    { zoneHrid: "/actions/combat/golem_cave", tier: 1, levelsPerDay: 2.1, deathsPerHour: 0 },
    { zoneHrid: "/actions/combat/golem_cave", tier: 2, levelsPerDay: 1.2, deathsPerHour: 2 },
    { zoneHrid: "/actions/combat/twilight_zone", tier: 0, levelsPerDay: 1.8, deathsPerHour: 0 },
    { zoneHrid: "/actions/combat/black_bear", tier: 0, levelsPerDay: 9.9, deathsPerHour: 0 }, // not a group zone
    { zoneHrid: "/actions/combat/jungle_planet", tier: 5, levelsPerDay: 0, deathsPerHour: 30 },
];
const groupNow = zonesNow.filter((z) => zones.some((g) => g.zoneHrid === z.zoneHrid));
const sug = suggestZones(zones, zonesNow);
const keys = sug.map((z) => `${z.zoneHrid.split("/").pop()} ${z.tier}${z.up ? "↑" : ""}`);
check("look first: group zones best alone first, a tier up after one not simulated, nothing that gives nothing", keys[0] === "golem_cave 1" && keys.includes("twilight_zone 0") && keys.includes("twilight_zone 1↑") && !keys.includes("golem_cave 2↑") && !keys.some((k) => /jungle_planet 5/.test(k)) && keys.length <= 8, keys.join(", ") + " / group zones simulated: " + groupNow.length);
check("look first: nothing without the plan's look", suggestZones(zones, null).length === 0);
check("ago: short", agoShort(0, 20000) === "now" && agoShort(0, 4 * 60000) === "4m" && agoShort(0, 3 * 3600000) === "3h");

console.log(failures ? `${failures} failed` : "All checks passed");
process.exit(failures ? 1 : 0);
