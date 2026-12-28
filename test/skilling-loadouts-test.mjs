// Every job in the gear of its loadout, whatever is worn (src/skilling-loadouts.js): the same list in
// any clothes, the same numbers as wearing the loadout, a pouch for its own skills only.
// Usage: node test/skilling-loadouts-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { evaluateAction, marketPricer, rankSkilling, skillingCharacter, whoFor } from "../src/skilling.js";
import { enhanceRates } from "../src/enhancing.js";
import { itemSkillBuffs } from "../src/skilling-upgrades.js";
import { loadoutsNotDefault, whoByLoadout } from "../src/skilling-loadouts.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const data = {};
for (const f of readdirSync(path.join(root, "engine/data"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(root, "engine/data", f), "utf8"));
let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const INV = "/item_locations/inventory";
const at = (slot) => `/item_locations/${slot}`;
const own = [["cooking_tool", "azure_spatula", 2], ["cooking_tool", "cheese_spatula", 0], ["milking_tool", "holy_brush", 5], ["milking_tool", "cheese_brush", 0], ["enhancing_tool", "rainbow_enhancer", 4], ["enhancing_tool", "cheese_enhancer", 0], ["body", "tailors_top", 0], ["body", "foragers_top", 8], ["pouch", "guzzling_pouch", 0], ["pouch", "small_pouch", 0]];
// The game's equipment buffs for what is worn, as it sends them.
const dressed = (worn) => {
    const items = new Map(own.map(([slot, name, enhancementLevel]) => [name, { itemHrid: `/items/${name}`, enhancementLevel, itemLocationHrid: worn.includes(name) ? at(slot) : INV, count: 1 }]));
    const character = fixtureCharacter();
    character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 100, experience: 1e8 }, { skillHrid: "/skills/enhancing", level: 60, experience: 1e6 }, { skillHrid: "/skills/alchemy", level: 60, experience: 1e6 });
    character.characterSkills.find((s) => s.skillHrid === "/skills/foraging").level = 100;
    character.equipmentActionTypeBuffsMap = Object.fromEntries(["milking", "foraging", "cooking", "brewing", "tailoring", "enhancing", "alchemy"].map((skill) => [`/action_types/${skill}`, own.filter(([, name]) => worn.includes(name)).flatMap(([, name, level]) => itemSkillBuffs(`/items/${name}`, level, skill, data).buffs)]));
    const wear = (names) => Object.fromEntries(own.filter(([, name]) => names.includes(name)).map(([slot, name, level]) => [at(slot), `1::${INV}::/items/${name}::${level}`]));
    character.characterLoadoutMap = {
        1: { name: "All Skills", actionTypeHrid: "", isDefault: true, wearableMap: wear(["azure_spatula", "holy_brush", "rainbow_enhancer", "foragers_top", "small_pouch"]) },
        2: { name: "Tailoring", actionTypeHrid: "/action_types/tailoring", isDefault: true, wearableMap: wear(["tailors_top", "guzzling_pouch"]) },
        3: { name: "Old brush", actionTypeHrid: "/action_types/milking", isDefault: false, wearableMap: wear(["cheese_brush"]) },
    };
    return { character, items };
};
const prices = (hrid) => ({ a: 3 * (data.itemDetailMap[hrid]?.sellPrice || 1), b: 2.5 * (data.itemDetailMap[hrid]?.sellPrice || 1) });
const market = marketPricer(prices, data, "ask");
const list = (who) => JSON.stringify(rankSkilling(who, data, market, { skill: "all" }).available.map((e) => [e.hrid, Math.round(e.goldPerDay), Math.round(e.xpPerDay)]));

const forTailoring = dressed(["tailors_top", "guzzling_pouch", "cheese_spatula"]);
const forForaging = dressed(["foragers_top", "holy_brush", "small_pouch"]);
const a = whoByLoadout(forTailoring.character, forTailoring.items, data);
const b = whoByLoadout(forForaging.character, forForaging.items, data);
check("(what is worn does change the numbers without loadouts)", list(skillingCharacter(forTailoring.character, forTailoring.items, data)) !== list(skillingCharacter(forForaging.character, forForaging.items, data)));
check("the list is the same in any clothes", list(a) === list(b));

const donut = data.actionDetailMap["/actions/cooking/donut"];
const worn = dressed(["azure_spatula", "holy_brush", "rainbow_enhancer", "foragers_top", "small_pouch"]);
const wornWho = skillingCharacter(worn.character, worn.items, data);
const same = (x, y) => Math.abs(x - y) < 1e-6 * Math.max(1, Math.abs(y));
check("a job gives what it does with the loadout on", same(evaluateAction(donut, a, data, market).goldPerDay ?? evaluateAction(donut, a, data, market).profitPerHour, evaluateAction(donut, wornWho, data, market).profitPerHour));
check("Enhancing too, success and all", same(enhanceRates(a, data, [], 30).success, enhanceRates(wornWho, data, [], 30).success) && same(enhanceRates(a, data, [], 30).cycleSeconds, enhanceRates(wornWho, data, [], 30).cycleSeconds));
check("the pouch works for the skills of its loadout only", whoFor(a, "/action_types/tailoring").concentration > 1 && whoFor(a, "/action_types/cooking").concentration === 1);
const changed = whoFor({ ...whoFor(a, "/action_types/tailoring"), concentration: 9 }, "/action_types/tailoring");
check("what is tried in its place is kept", changed.concentration === 9);
const old = forForaging.character.characterLoadoutMap[3];
const queued = whoByLoadout(forForaging.character, forForaging.items, data, { loadoutOf: () => old });
const cow = data.actionDetailMap["/actions/milking/cow"];
check("a queued job goes by the loadout it names", evaluateAction(cow, queued, data, market).cycleSeconds > evaluateAction(cow, a, data, market).cycleSeconds);
const bare = { ...forForaging.character, characterLoadoutMap: {} };
check("without loadouts, what you wear", JSON.stringify(whoByLoadout(bare, forForaging.items, data)) === JSON.stringify(skillingCharacter(bare, forForaging.items, data)));

const tailoring = "/action_types/tailoring";
const teas = ["/items/tailoring_tea", "/items/efficiency_tea", "/items/artisan_tea"];
const withTeas = { ...forForaging.character, actionTypeDrinkSlotsMap: { [tailoring]: [{ itemHrid: "/items/wisdom_tea" }], "/action_types/foraging": [{ itemHrid: "/items/wisdom_tea" }] }, characterLoadoutMap: { ...forForaging.character.characterLoadoutMap } };
withTeas.characterLoadoutMap[2] = { ...withTeas.characterLoadoutMap[2], drinkItemHrids: teas };
const t = whoByLoadout(withTeas, forForaging.items, data);
check("a skill's own loadout puts its own teas in, as many as its pouch holds", t.drinks[tailoring].join() === teas.slice(0, t.slots[tailoring]).join() && t.drinks[tailoring].length > 0 && t.own[tailoring].teaLoadout.name === "Tailoring", JSON.stringify([t.drinks[tailoring], t.slots[tailoring]]));
check("…the one for all skills leaves the teas in the slots", t.drinks["/action_types/foraging"].join() === "/items/wisdom_tea" && !t.own["/action_types/foraging"].teaLoadout);
check("a loadout nobody ticked as the default is told of", loadoutsNotDefault(forForaging.character).map((l) => `${l.skill}:${l.name}`).join() === "milking:Old brush");
const two = { characterLoadoutMap: { ...forForaging.character.characterLoadoutMap, 4: { name: "New brush", actionTypeHrid: "/action_types/milking", isDefault: true, wearableMap: {} }, 1: { ...forForaging.character.characterLoadoutMap[1], isDefault: false } } };
check("…not one beside a default, but the one for all skills too", loadoutsNotDefault(two).map((l) => `${l.skill}:${l.name}`).join() === "null:All Skills");

console.log(failures ? `${failures} check(s) failed` : "All passed");
process.exit(failures ? 1 : 0);
