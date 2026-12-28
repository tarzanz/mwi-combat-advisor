// ⚡ Quick wins (src/quick-wins.js): an XP worth the gold given up for it, each skill in its own
// loadout, a shared piece against the skills it costs, one piece a slot, house rooms, 👕 own loadouts.
// Usage: node test/quick-wins-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { marketPricer } from "../src/skilling.js";
import { rankUpgrades } from "../src/skilling-upgrades.js";
import { gearAdvice, inLoadout, prepareSkill, quickKey, quickWins, skillLoadout, skillUpgrades, timeWorth } from "../src/quick-wins.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const data = {};
for (const f of readdirSync(path.join(root, "engine/data"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(root, "engine/data", f), "utf8"));
let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

// ----- the choosing, on made-up numbers -----
const gearOf = { "/item_locations/body": { itemHrid: "/items/foragers_top", enhancementLevel: 0 } };
const u = (itemHrid, enhancementLevel, price, cost, gainPerDay, more = {}) => ({ kind: "item", itemHrid, enhancementLevel, price, cost, gainPerDay, paybackDays: cost / gainPerDay, owned: false, extraSlots: 0, ...more });
const skill = (name, upgrades, loss = {}, setup = { key: "1", name: "All Skills", shared: true, gear: gearOf }) => ({ skill: name, setup, upgrades, perDay: 1e6, meter: { gain: (swaps) => swaps.reduce((sum, s) => sum + (upgrades.find((x) => x.itemHrid === s.to.itemHrid && x.enhancementLevel === s.to.enhancementLevel)?.gainPerDay ?? loss[s.to.itemHrid] ?? 0), 0) } });
const ids = (list) => list.map((w) => `${(w.itemHrid || w.roomHrid).split("/").pop()}+${w.enhancementLevel ?? w.level}`).join();

let r = quickWins([skill("milking", [u("/items/holy_brush", 0, 1000, 1000, 10000), u("/items/holy_brush", 5, 60000, 50000, 30000), u("/items/holy_brush", 10, 900000, 800000, 40000)])], { data });
check("the highest +level whose last step still pays within five days, with the quicker one beside it", ids(r.wins) === "holy_brush+5" && r.wins[0].first?.enhancementLevel === 0, ids(r.wins));
r = quickWins([skill("milking", [u("/items/holy_brush", 0, 1000, 1000, 100)])], { data });
check("nothing slower than five days", !r.wins.length);
r = quickWins([skill("milking", [u("/items/holy_brush", 0, 5000, 1000, 10000)])], { data, coins: 4000 });
check("what you can't afford is left out and counted, by its whole price", !r.wins.length && r.dear === 1);
r = quickWins([skill("milking", [u("/items/necklace_of_speed", 0, 9000, 1000, 1000)]), skill("cooking", [u("/items/necklace_of_speed", 0, 9000, 1000, 4000)])], { data });
check("a piece for several skills is one row: the quickest skill's payback, every skill it helps", r.wins.length === 1 && r.wins[0].skill === "cooking" && r.wins[0].days === 0.25 && r.wins[0].helps.length === 2, JSON.stringify(r.wins));

const chef = [u("/items/chefs_top", 0, 20000, 10000, 50000)];
r = quickWins([skill("cooking", chef), skill("foraging", [], { "/items/chefs_top": -80000 })], { data, cowbell: 1000 });
check("a shared piece that costs another skill more is no quick win, but a reason for a loadout", !r.wins.length && r.loadouts.length === 1 && r.loadouts[0].skill === "cooking" && ids(r.loadouts[0].items) === "chefs_top+0" && Math.abs(r.loadouts[0].share - 0.05) < 1e-9 && r.loadouts[0].cowbells === 240, JSON.stringify(r));
r = quickWins([skill("cooking", chef), skill("foraging", [], { "/items/chefs_top": -5000 })], { data });
check("…a small loss is said on the row", ids(r.wins) === "chefs_top+0" && r.wins[0].hurts[0]?.skill === "foraging" && !r.loadouts.length, JSON.stringify(r));
r = quickWins([skill("cooking", chef, {}, { key: "2", name: "Cooking", shared: false, gear: gearOf }), skill("foraging", [], { "/items/chefs_top": -80000 })], { data });
check("…and in a loadout of its own it costs nobody", ids(r.wins) === "chefs_top+0" && !r.wins[0].hurts.length && !r.loadouts.length, JSON.stringify(r));
r = quickWins([skill("cooking", [u("/items/basic_cooking_charm", 0, 5000, 5000, 60000)]), skill("brewing", [u("/items/basic_brewing_charm", 0, 5000, 5000, 40000)])], { data });
check("one charm on the shared loadout, the other skill's for its own", ids(r.wins) === "basic_cooking_charm+0" && r.loadouts.length === 1 && r.loadouts[0].skill === "brewing", JSON.stringify(r));
// 👕 What a loadout should change: red (yours) and yellow (for sale), the same choices as the list.
const cookSetup = { key: "2", name: "Cooking", shared: false, gear: gearOf };
const free = (hrid, level, gain) => u(hrid, level, 0, 0, gain, { owned: true });
let gear = gearAdvice([skill("cooking", [free("/items/chefs_top", 0, 30000), free("/items/chefs_top", 3, 40000), u("/items/chefs_top", 5, 20000, 10000, 60000), u("/items/necklace_of_speed", 0, 9000, 9000, 9000)], {}, cookSetup)], { data }).get("2");
check("👕 the best piece you own to swap in, and the one for sale that still pays over it", gear?.slots["/item_locations/body"]?.swap?.enhancementLevel === 3 && gear.slots["/item_locations/body"].buy?.enhancementLevel === 5 && gear.skills.join() === "cooking", JSON.stringify(gear));
check("…a slot with nothing of yours only a buy", gear.slots["/item_locations/neck"]?.buy && !gear.slots["/item_locations/neck"].swap);
gear = gearAdvice([skill("cooking", [free("/items/chefs_top", 0, 30000), u("/items/chefs_top", 5, 2e6, 1e6, 31000)], {}, cookSetup)], { data }).get("2");
check("…no buy when the step over your own doesn't pay", gear.slots["/item_locations/body"].swap && !gear.slots["/item_locations/body"].buy);
gear = gearAdvice([skill("cooking", [free("/items/chefs_top", 0, 900)], {}, cookSetup)], { data }).get("2");
check("…nothing for under a thousandth of your time", !Object.keys(gear.slots).length);
gear = gearAdvice([skill("cooking", [free("/items/chefs_top", 0, 50000)]), skill("foraging", [], { "/items/chefs_top": -80000 })], { data }).get("1");
check("…and on a shared loadout nothing that costs another skill more", !Object.keys(gear.slots).length && gear.shared && gear.skills.length === 2);
check("…no loadouts, no advice", !gearAdvice([skill("cooking", [free("/items/chefs_top", 0, 50000)], {}, { key: "worn", name: "what you wear", shared: true, gear: gearOf })], { data }).size);
const kitchen = (gainPerDay) => ({ kind: "house", roomHrid: "/house_rooms/kitchen", name: "Kitchen", level: 3, price: 10000, materials: [], gainPerDay, paybackDays: 10000 / gainPerDay });
r = quickWins([skill("cooking", [kitchen(20000)]), skill("foraging", [kitchen(5000)]), skill("milking", [kitchen(10)])], { data });
check("a house room is one row over the skills it pays back in", ids(r.wins) === "kitchen+3" && r.wins[0].days === 0.5 && r.wins[0].helps.map((h) => h.skill).join() === "cooking,foraging", JSON.stringify(r.wins));

// ----- loadouts -----
const character = fixtureCharacter();
character.characterSkills.push({ skillHrid: "/skills/tailoring", level: 20, experience: 1e5 }, { skillHrid: "/skills/total_level", level: 800 });
const inv = "/item_locations/inventory";
const items = new Map([["a", { itemHrid: "/items/cheese_needle", enhancementLevel: 0, itemLocationHrid: "/item_locations/tailoring_tool", count: 1 }], ["b", { itemHrid: "/items/cheese_needle", enhancementLevel: 3, itemLocationHrid: inv, count: 1 }]]);
const wear = (level) => ({ wearableMap: { "/item_locations/tailoring_tool": `1::${inv}::/items/cheese_needle::${level}`, "/item_locations/body": "" } });
character.characterLoadoutMap = { 1: { name: "All Skills", actionTypeHrid: "", isDefault: true, ...wear(0) }, 2: { name: "Tailoring", actionTypeHrid: "/action_types/tailoring", isDefault: true, useExactEnhancement: true, ...wear(0) }, 3: { name: "Fight", actionTypeHrid: "/action_types/combat", isDefault: true, ...wear(0) } };
const own = skillLoadout("tailoring", character, items, data);
const shared = skillLoadout("cooking", character, items, data);
check("a skill's own loadout, else the one for all skills", own.name === "Tailoring" && !own.shared && shared.name === "All Skills" && shared.shared);
check("…at the exact +level, else the highest you have", own.gear["/item_locations/tailoring_tool"].enhancementLevel === 0 && shared.gear["/item_locations/tailoring_tool"].enhancementLevel === 3);
check("…without loadouts, what you wear", skillLoadout("cooking", { ...character, characterLoadoutMap: {} }, items, data).gear["/item_locations/tailoring_tool"].enhancementLevel === 0);

// Upgrades for one skill: against its loadout, whatever another skill has you wear now.
{
    const worn = new Map([["w", { itemHrid: "/items/cheese_brush", enhancementLevel: 0, itemLocationHrid: "/item_locations/milking_tool", count: 1 }], ["i", { itemHrid: "/items/verdant_brush", enhancementLevel: 4, itemLocationHrid: inv, count: 1 }], ["j", { itemHrid: "/items/verdant_brush", enhancementLevel: 1, itemLocationHrid: inv, count: 1 }]]);
    const c = { ...character, characterLoadoutMap: { 1: { name: "All Skills", actionTypeHrid: "", isDefault: true, wearableMap: { "/item_locations/milking_tool": `1::${inv}::/items/verdant_brush::4` } } } };
    const m = inLoadout("milking", { character: c, items: worn, data });
    const list = rankUpgrades(m.who, data, marketPricer(() => ({ a: 1000, b: 900 }), data, "ask"), "milking", { equipped: m.setup.gear, owned: m.owned, listings: () => [], houseLevels: {} }).upgrades.filter((x) => x.kind === "item");
    check("what the skill's loadout already holds is no upgrade, nor a lower +level you own", m.setup.gear["/item_locations/milking_tool"].enhancementLevel === 4 && !list.length, JSON.stringify(list.map((x) => [x.itemHrid, x.enhancementLevel])));
    const bare = inLoadout("milking", { character: { ...c, characterLoadoutMap: {} }, items: worn, data });
    check("…without loadouts it is, against what you wear", rankUpgrades(bare.who, data, marketPricer(() => ({ a: 1000, b: 900 }), data, "ask"), "milking", { equipped: bare.setup.gear, owned: bare.owned, listings: () => [], houseLevels: {} }).upgrades.some((x) => x.itemHrid === "/items/verdant_brush" && x.owned));
}

// What sets the sums going again, and what doesn't.
{
    const hold = (slot, name, level = 0) => [`/item_locations/${slot}`, `1::${inv}::/items/${name}::${level}`];
    const have = new Map(["cheese_needle", "azure_needle", "cheese_brush", "tailors_top", "birch_water_staff"].map((name) => [name, { itemHrid: `/items/${name}`, enhancementLevel: 0, itemLocationHrid: inv, count: 1 }]));
    const key = (tailoring, fight = {}, drinks = ["/items/efficiency_tea"], more = []) => quickKey(["tailoring", "milking"], { data, items: new Map([...have, ...more]), character: { ...character, characterLoadoutMap: {
        1: { name: "All Skills", actionTypeHrid: "", isDefault: true, wearableMap: Object.fromEntries([hold("milking_tool", "cheese_brush")]) },
        2: { name: "Tailoring", actionTypeHrid: "/action_types/tailoring", isDefault: true, wearableMap: Object.fromEntries(tailoring), drinkItemHrids: drinks },
        3: { name: "Magic", actionTypeHrid: "/action_types/combat", isDefault: true, wearableMap: {}, ...fight },
    } } });
    const base = key([hold("tailoring_tool", "cheese_needle"), hold("milking_tool", "cheese_brush")]);
    check("another skill's tool taken out of a loadout changes nothing", key([hold("tailoring_tool", "cheese_needle")]) === base);
    check("…nor does a combat loadout, or a fighter's piece bought", key([hold("tailoring_tool", "cheese_needle")], { name: "Fire", abilityMap: { 1: "/abilities/fireball" } }) === base && key([hold("tailoring_tool", "cheese_needle")], {}, undefined, [["sword", { itemHrid: "/items/cheese_sword", enhancementLevel: 0, itemLocationHrid: inv, count: 1 }]]) === base);
    check("…its own tool, clothes and teas do", key([hold("tailoring_tool", "azure_needle")]) !== base && key([hold("tailoring_tool", "cheese_needle"), hold("body", "tailors_top")]) !== base && key([hold("tailoring_tool", "cheese_needle")], {}, []) !== base);
}

// ----- the measure, on the game's data -----
const prices = (hrid) => ({ a: 3 * (data.itemDetailMap[hrid]?.sellPrice || 1), b: 2.5 * (data.itemDetailMap[hrid]?.sellPrice || 1) });
const market = marketPricer(prices, data, "ask");
const context = { character, items, data, market };
const p = prepareSkill("tailoring", null, context);
const up = (perDay) => skillUpgrades(p, perDay, { data, market, listings: (h) => [{ enhancementLevel: 0, price: prices(h).a, bid: prices(h).b }], bids: () => [], houseLevels: {} });
const rich = up(p.gold + 1e6);
check("an XP is worth the gold given up for it", Math.abs(rich.meter.xpPrice - 1e6 / p.xp) < 1e-9, `${rich.meter.xpPrice}`);
check("your time is worth the best skill's own day, or what you set", timeWorth([{ gold: 5e7 }, p, { gold: -1e9 }]) === Math.max(5e7, p.gold) && timeWorth([p], 7) === 7 && up(timeWorth([p])).meter.xpPrice === 0);
check("…never over the list's top, nor from Enhancing or Alchemy", timeWorth([{ skill: "crafting", gold: 5.9e9 }, { skill: "foraging", gold: 1e8 }], null, 1.1e8) === 1.1e8 && timeWorth([{ skill: "alchemy", gold: 5e9 }, { skill: "foraging", gold: 1e8 }]) === 1e8);
check("a job your coins can't carry is no day's work: not measured, nor counted as a hundredth of one", prepareSkill("tailoring", { hrid: null, share: 0 }, context) === null && Math.abs(prepareSkill("tailoring", { hrid: null, share: 1e-5 }, context).gold / p.gold - 1e-5) < 1e-9);
{
    const mad = skillUpgrades({ ...p, xp: p.xp / 1e6, gold: 0 }, 1e8, { data, market, listings: (h) => [{ enhancementLevel: 0, price: prices(h).a, bid: prices(h).b }], bids: () => [], houseLevels: {} });
    check("a piece worth more than your whole day twice over is a wrong sum: left out", mad.upgrades.every((u) => u.gainPerDay <= 2e8), JSON.stringify(mad.upgrades.slice(0, 2).map((u) => u.gainPerDay)));
}
check("…nothing in the skill that earns the most", up(p.gold).meter.xpPrice === 0);
const needle = rich.upgrades.find((x) => x.itemHrid === "/items/azure_needle");
const swap = needle && rich.meter.gain([{ from: p.setup.gear["/item_locations/tailoring_tool"], to: needle }]);
check("the meter and the upgrades agree", needle && Math.abs(swap - needle.gainPerDay) < 1e-6 * Math.abs(swap), `${swap} vs ${needle?.gainPerDay}`);
check("the +3 you own is there for free", rich.upgrades.some((x) => x.itemHrid === "/items/cheese_needle" && x.owned && x.enhancementLevel === 3));
check("every house room is weighed, another skill's for its wisdom", rich.upgrades.some((x) => x.roomHrid === "/house_rooms/sewing_parlor") && rich.upgrades.some((x) => x.roomHrid === "/house_rooms/kitchen"));

// ----- a worse tool is never an upgrade -----
// An enhancing job whose +level sells one a day, the rest for next to nothing: making fewer looks
// better there, so a tool with less success came out ahead (a Cheese Enhancer over a Rainbow +4).
{
    const c = { ...character, characterSkills: [...character.characterSkills.filter((x) => x.skillHrid !== "/skills/enhancing"), { skillHrid: "/skills/enhancing", level: 77, experience: 1e6 }], characterLoadoutMap: {} };
    const tools = new Map([["t", { itemHrid: "/items/rainbow_enhancer", enhancementLevel: 4, itemLocationHrid: "/item_locations/enhancing_tool", count: 1 }]]);
    const leveling = { resale: (hrid, level) => ({ price: level === 7 ? prices(hrid).a * 1e4 : 0, source: "history", level, floor: 0, sold: 0.5 }), owned: () => 0 };
    const job = "/actions/enhancing/enhance#/items/cheese_sword";
    const e = prepareSkill("enhancing", { hrid: job, leveling }, { character: c, items: tools, data, market });
    const ranked = skillUpgrades(e, 0, { data, market, listings: (h) => [0, 2].map((enhancementLevel) => ({ enhancementLevel, price: 100, bid: 90 })), bids: () => [], houseLevels: {} });
    const cheese = ranked.meter.gain([{ from: e.setup.gear["/item_locations/enhancing_tool"], to: { itemHrid: "/items/cheese_enhancer", enhancementLevel: 0 } }]);
    check("(the sums do favour the worse tool here)", cheese > 1, String(cheese));
    const offered = ranked.upgrades.filter((x) => /_enhancer$/.test(x.itemHrid || "")).map((x) => x.itemHrid);
    check("a tool worse in everything than the one worn is never offered", !offered.some((h) => /(cheese|verdant|azure|burble|crimson|rainbow)_enhancer/.test(h)), offered.join());
}

console.log(failures ? `${failures} failed` : "All passed");
process.exit(failures ? 1 : 0);
