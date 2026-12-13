// The 📚 library of players: what a profile or a trial loadout gives, the classes, merging, the
// record as a fighter, and the Pi's store.
// Usage: node test/allies-test.mjs

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { allyFromLoadout, allyFromProfile, allyProfile, classLabel, mergeAllies } from "../src/allies.js";
import { openAlliesStore } from "../pi/allies-store.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const read = (f) => JSON.parse(readFileSync(new URL(`../engine/data/${f}.json`, import.meta.url), "utf8"));
const data = { itemDetailMap: read("itemDetailMap"), abilityDetailMap: read("abilityDetailMap") };
const at = (slot) => `/item_locations/${slot}`;
const wear = (map) => Object.fromEntries(Object.entries(map).map(([slot, [hrid, enh]]) => [slot, { itemLocationHrid: at(slot), itemHrid: hrid, enhancementLevel: enh, count: 1 }]));
const skills = (levels) => Object.entries(levels).map(([s, level]) => ({ skillHrid: "/skills/" + s, level }));

const healer = allyFromProfile({
    sharableCharacter: { name: "Healy" },
    characterSkills: skills({ stamina: 60, intelligence: 70, attack: 40, defense: 50, melee: 10, ranged: 10, magic: 80, foraging: 90 }),
    wearableItemMap: wear({ main_hand: ["/items/birch_water_staff", 5], off_hand: ["/items/tome_of_healing", 3] }),
    equippedAbilities: [{ abilityHrid: "/abilities/quick_aid", level: 10, slotNumber: 1 }, { abilityHrid: "/abilities/revive", level: 1, slotNumber: 0 }],
    characterHouseRoomMap: { a: { houseRoomHrid: "/house_rooms/library", level: 3 } },
    characterAchievements: [{ achievementHrid: "/achievements/x", isCompleted: true }],
}, data, 1000);
check("profile: name, combat levels, worn gear with +levels, abilities in their slots (special in 0)", healer.name === "Healy" && healer.levels.magic === 80 && !("foraging" in healer.levels) && healer.worn.equipment.main_hand.enhancementLevel === 5 && healer.worn.abilities[0].hrid === "/abilities/revive" && healer.worn.abilities[1].hrid === "/abilities/quick_aid" && healer.house["/house_rooms/library"] === 3, JSON.stringify(healer).slice(0, 300));
check("class: a staff and heals – magic · support", classLabel(healer) === "magic · support" && healer.combatLevel > 0, classLabel(healer));

const tank = allyFromLoadout({
    sharableCharacter: { name: "Tanky" },
    hasLoadout: true,
    actionTypeHrid: "/action_types/combat",
    wearableItemMap: wear({ main_hand: ["/items/cheese_sword", 8], off_hand: ["/items/cheese_buckler", 12] }),
    equippedAbilities: [{ abilityHrid: "/abilities/provoke", level: 20, slotNumber: 1 }],
    abilityCombatTriggersMap: { "/abilities/provoke": [{ dependencyHrid: "/combat_trigger_dependencies/self", conditionHrid: "/combat_trigger_conditions/current_hp", comparatorHrid: "/combat_trigger_comparators/greater_than_equal", value: 1 }] },
}, data, 2000);
check("trial loadout: its gear, abilities and triggers; a sword, a buckler and Provoke – melee · tank", tank.loadout.equipment.off_hand.enhancementLevel === 12 && tank.loadout.abilityTriggers["/abilities/provoke"].length === 1 && classLabel(tank) === "melee · tank" && tank.levels === undefined, classLabel(tank));
check("a non-combat loadout or none: nothing kept", allyFromLoadout({ sharableCharacter: { name: "X" }, hasLoadout: false }, data) === null && allyFromLoadout({ sharableCharacter: { name: "X" }, hasLoadout: true, actionTypeHrid: "/action_types/foraging" }, data) === null);
// Skilling gear is told by the armour: a weapon often stays on (2026-12-13: "man kan ju ha vapen på sig när man kör skilling").
const skillingArmour = Object.values(data.itemDetailMap).filter((i) => ["head", "body", "legs", "feet"].includes(i.equipmentDetail?.type?.split("/").pop()) && Object.values(i.equipmentDetail.noncombatStats || {}).some((v) => v > 0) && !Object.values(i.equipmentDetail.combatStats || {}).some((v) => v > 0));
const piece = (slot) => skillingArmour.find((i) => i.equipmentDetail.type.endsWith("/" + slot))?.hrid;
const skiller = allyFromProfile({ sharableCharacter: { name: "Picker" }, characterSkills: skills({ foraging: 100, magic: 50 }), wearableItemMap: wear({ main_hand: ["/items/birch_water_staff", 0], body: [piece("body"), 0], legs: [piece("legs"), 0] }), equippedAbilities: [] }, data);
check("skilling armour with a staff on: magic · skilling, and not used as a fighter", classLabel(skiller) === "magic · skilling" && allyProfile(skiller, { levels: {}, equipment: {}, abilities: [] }) === null, classLabel(skiller) + " " + piece("body") + " " + piece("legs"));

// No tank without threat (2026-12-13: qwertywerexcv – crossbow, Arcane Shield, Berserk – was classed tank by the
// "shield" in a ranged off-hand's name); Toughness alone makes none either.
const archer = allyFromLoadout({ sharableCharacter: { name: "Archer" }, hasLoadout: true, actionTypeHrid: "/action_types/combat", wearableItemMap: wear({ two_hand: ["/items/cheese_bow", 3].map((x, i) => (i ? x : Object.keys(data.itemDetailMap).find((h) => /_bow$/.test(h) && data.itemDetailMap[h].equipmentDetail))) }), equippedAbilities: [{ abilityHrid: "/abilities/toughness", level: 24, slotNumber: 1 }] }, data);
check("Toughness alone makes no tank: ranged", classLabel(archer) === "ranged", classLabel(archer));
const bulwarkHrid = Object.keys(data.itemDetailMap).find((h) => /bulwark/.test(h) && data.itemDetailMap[h].equipmentDetail?.combatStats?.threat > 0);
const wall = allyFromLoadout({ sharableCharacter: { name: "Wall" }, hasLoadout: true, actionTypeHrid: "/action_types/combat", wearableItemMap: wear({ two_hand: [bulwarkHrid, 0] }), equippedAbilities: [] }, data);
check("gear with threat (a bulwark): tank", wall.class.roles.includes("tank") && wall.class.v === 3, classLabel(wall) + " " + bulwarkHrid);
// Heal and Minor Heal heal only yourself: no support (2026-12-13: five members classed support for them).
const selfHealer = allyFromLoadout({ sharableCharacter: { name: "Selfie" }, hasLoadout: true, actionTypeHrid: "/action_types/combat", wearableItemMap: wear({ main_hand: ["/items/cheese_sword", 0] }), equippedAbilities: [{ abilityHrid: "/abilities/heal", level: 20, slotNumber: 1 }, { abilityHrid: "/abilities/minor_heal", level: 9, slotNumber: 2 }] }, data);
check("Heal and Minor Heal (self) make no support", classLabel(selfHealer) === "melee", classLabel(selfHealer));

// A profile with no weapon on (hidden equipment, or none): kept, but not used to fight.
const hidden = allyFromProfile({ sharableCharacter: { name: "Hidden" }, characterSkills: skills({ melee: 90 }), wearableItemMap: {}, equippedAbilities: [] }, data);
check("no weapon in the profile: not a fighter", allyProfile(hidden, { levels: {}, equipment: {}, abilities: [] }) === null);

// The same player seen twice: the profile's levels and the loadout's gear together.
const tankProfile = allyFromProfile({ sharableCharacter: { name: "Tanky" }, characterSkills: skills({ stamina: 90, defense: 95, melee: 85 }), wearableItemMap: wear({ main_hand: ["/items/cheese_sword", 1] }), equippedAbilities: [] }, data, 3000);
const merged = mergeAllies([tank], [tankProfile], data);
const t = merged.find((a) => a.name === "Tanky");
check("merged: the profile's levels with the trial loadout's gear, the loadout used to fight", merged.length === 1 && t.levels.defense === 95 && t.loadout.equipment.off_hand.enhancementLevel === 12 && t.worn.equipment.main_hand.enhancementLevel === 1 && classLabel(t) === "melee · tank" && t.at === 3000, JSON.stringify(t).slice(0, 300));

// As a fighter: the record's levels and set on a base for what it lacks; no food or drinks.
const base = { levels: { stamina: 10, intelligence: 10, attack: 10, melee: 10, defense: 10, ranged: 10, magic: 10 }, equipment: { body: { hrid: "/items/x", enhancementLevel: 0 } }, abilities: [null, null, null, null, null], abilityTriggers: {}, consumableTriggers: {}, food: ["/items/donut"], drinks: [], houseRooms: {}, achievements: {}, extraBuffs: [{}], learnedAbilities: {} };
const fighter = allyProfile(t, base);
check("as a fighter: its levels, its set only, no food", fighter.levels.defense === 95 && fighter.levels.magic === 10 && !fighter.equipment.body && fighter.equipment.off_hand.hrid === "/items/cheese_buckler" && fighter.food.length === 0 && fighter.abilityTriggers["/abilities/provoke"] && fighter.extraBuffs.length === 0);

const dir = mkdtempSync(path.join(tmpdir(), "allies-"));
const store = openAlliesStore(dir);
store.add("713560", [healer, tank]);
store.add("713560", [{ ...tank, at: 1500, levels: { stamina: 1 } }]); // older: not taken
const back = store.get("713560").allies;
check("store: an index – a line a name, the newer kept, newest first, no gear in it", back.length === 2 && back[0].name === "Tanky" && back[0].class.roles.includes("tank") && back[0].loadout === true && !back[0].equipment && !("levels" in back[0]), JSON.stringify(back));
const full = store.get("713560", ["Tanky", "Nobody"]).allies;
check("store: whole records by name, the newer one", full.length === 1 && full[0].loadout.equipment.off_hand.enhancementLevel === 12 && full[0].levels === undefined, JSON.stringify(full).slice(0, 200));
const sizeOf = (a) => Buffer.byteLength(readFileSync(path.join(dir, "allies", "713560", Buffer.from(a, "utf8").toString("hex") + ".json.gz")));
check("store: a player is a small gzipped file", sizeOf("Tanky") < 2000 && sizeOf("Healy") < 2000, `${sizeOf("Tanky")} / ${sizeOf("Healy")} bytes`);
check("store: bad character refused", !store.add("../x", []).ok && store.get("../x").allies.length === 0);

console.log(failures ? `${failures} FAILED` : "allies: all passed");
process.exit(failures ? 1 : 0);
