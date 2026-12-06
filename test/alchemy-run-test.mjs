// ⛓ Run chain: which chain jobs to queue, where the endless job (reserve)
// goes, the phases, and the inventory's loadout dots.

import { catalystNeed, findReserve, newRun, nextMove, runMarks, runStatus, stepOf } from "../src/alchemy-run.js";
import { catalystsFor } from "../src/alchemy.js";
import { loadoutGear } from "../src/item-marks.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

const T = "/actions/alchemy/transmute";
const hash = (item, level = 0) => `1::/item_locations/inventory::/items/${item}::${level}`;
const job = (id, item, extra = {}) => ({ id, actionHrid: T, primaryItemHash: hash(item), hasMaxCount: false, isDone: false, ...extra });
const forage = (id, extra = {}) => ({ id, actionHrid: "/actions/foraging/asteroid_belt", hasMaxCount: false, isDone: false, ...extra });
const spec = {
    title: "Transmute Flame Arrow",
    steps: [
        { itemHrid: "/items/flame_arrow", kind: "transmute", catalyst: "/items/catalyst_of_transmutation" },
        { itemHrid: "/items/heal", kind: "transmute", catalyst: "/items/catalyst_of_transmutation" },
        { itemHrid: "/items/sweep", kind: "transmute", catalyst: null },
        { itemHrid: "/items/impale", kind: "transmute" },
        { itemHrid: "/items/flame_arrow", kind: "transmute" },
    ],
    sold: ["/items/toxic_pollen", "/items/rain_of_arrows", "/items/heal"],
};

// The reserve is the last endless job that isn't the chain's; a job with a count isn't one.
let queue = [forage(1, { hasMaxCount: true, maxCount: 10 }), forage(2)];
const run = newRun(spec, queue);
check("a run: the chain's items once each, in order", run.steps.map((s) => s.itemHrid.split("/").pop()).join() === "flame_arrow,heal,sweep,impale", JSON.stringify(run.steps));
check("a run: what is alchemised isn't also sold", run.sold.join() === "/items/toxic_pollen,/items/rain_of_arrows");
check("the reserve: the last endless job", run.reserve?.actionHrid === "/actions/foraging/asteroid_belt");
check("no reserve when no endless job is queued", findReserve(run, [forage(1, { hasMaxCount: true })]) === null);
check("a chain job is known by its item and kind", stepOf(run, job(5, "heal"))?.itemHrid === "/items/heal" && stepOf(run, job(5, "heal", { primaryItemHash: hash("heal", 2) })) === null && stepOf(run, job(5, "cleave")) === null && stepOf(run, { ...job(5, "heal"), actionHrid: "/actions/alchemy/coinify" }) === null);

let have = { flame_arrow: 766 };
const held = (h) => have[h.split("/").pop()] || 0;

// Start: the reserve runs, 4 free of 5; only Flame Arrow is there yet.
queue = [forage(2)];
let st = runStatus(run, { actions: queue, held, cap: 5 });
check("start: Flame Arrow to queue, the rest to come", st.phase === "queue" && st.toQueue.map((s) => s.itemHrid).join() === "/items/flame_arrow" && st.waiting.length === 3 && st.alert, JSON.stringify(st));

// Queued behind the running reserve: it would never start – the first chain job goes in front.
queue = [forage(2), job(3, "flame_arrow")];
st = runStatus(run, { actions: queue, held, cap: 5 });
check("the reserve running ahead of a chain job: start the chain job now", st.phase === "order" && st.move.type === "front" && st.move.id === 3 && st.move.itemHrid === "/items/flame_arrow", JSON.stringify(st.move));

// Moved: the chain job runs, the reserve waits behind – nothing to do until other books come.
queue = [job(3, "flame_arrow"), forage(2)];
st = runStatus(run, { actions: queue, held, cap: 5 });
check("chain first, reserve last: running", st.phase === "running" && !st.alert && st.chainJobs === 1 && st.reserveQueued, JSON.stringify(st));

// A minute on: the books have come – three slots free.
have = { flame_arrow: 700, heal: 12, sweep: 9, impale: 4, toxic_pollen: 3 };
st = runStatus(run, { actions: queue, held, cap: 5 });
check("the books come: up to the free slots queued, the most first", st.phase === "queue" && st.toQueue.map((s) => s.itemHrid.split("/").pop()).join() === "heal,sweep,impale" && st.free === 3);
have = { flame_arrow: 700, heal: 2, sweep: 40, impale: 15 };
st = runStatus(run, { actions: [job(3, "flame_arrow"), forage(2), job(4, "heal")], held, cap: 4 });
check("one slot: the item you have most of goes in (sweep 40, not impale 15)", st.toQueue.map((s) => s.itemHrid).join() === "/items/sweep", JSON.stringify(st.toQueue));
have = { flame_arrow: 700, heal: 12, sweep: 9, impale: 4, toxic_pollen: 3 };

// Queued after the reserve (the game adds at the end): the reserve goes after the last chain job.
queue = [job(3, "flame_arrow"), forage(2), job(4, "heal"), job(5, "sweep"), job(6, "impale")];
st = runStatus(run, { actions: queue, held, cap: 5 });
check("chain jobs behind the reserve: put it after the last of them", st.phase === "order" && st.move.type === "after" && st.move.id === 2 && st.move.after === 6, JSON.stringify(st.move));
check("nextMove: nothing when the reserve is last", nextMove(run, [job(3, "flame_arrow"), job(4, "heal"), forage(2)]) === null);

// Queue full: what waits doesn't alert.
queue = [job(3, "flame_arrow"), job(4, "heal"), job(5, "sweep"), forage(7, { actionHrid: "/actions/milking/cow", hasMaxCount: true }), forage(2)];
st = runStatus(run, { actions: queue, held, cap: 5 });
check("queue full: impale waits, no alert", st.phase === "full" && !st.alert && st.ready.map((s) => s.itemHrid).join() === "/items/impale");

// The reserve taken out to make room: one slot is kept for it.
queue = [job(3, "flame_arrow"), job(4, "heal"), job(5, "sweep")];
have = { flame_arrow: 5, heal: 1, sweep: 1, impale: 4 };
st = runStatus(run, { actions: queue, held, cap: 4 });
check("the reserve out of the queue: its slot is kept, then it is asked for", st.phase === "reserve" && st.toQueue.length === 0 && st.alert, JSON.stringify(st));
st = runStatus(run, { actions: queue, held, cap: 5 });
check("with two free: impale goes in, one slot left for the reserve", st.phase === "queue" && st.toQueue.length === 1);

// Done: no chain job, nothing of the chain left – sell.
have = { toxic_pollen: 9, rain_of_arrows: 0 };
st = runStatus(run, { actions: [forage(2)], held, cap: 5 });
check("done: what to sell", st.phase === "done" && st.toSell.map((s) => s.itemHrid).join() === "/items/toxic_pollen" && !st.alert);
check("marks: chain items to alchemise, its products to sell", JSON.stringify(runMarks(run)) === JSON.stringify({ alchemy: run.steps.map((s) => s.itemHrid), sell: run.sold }) && runMarks(null).alchemy.length === 0);

// Catalysts: what you hold of the chain uses, books you had before it too.
const CAT = "/items/catalyst_of_transmutation";
const catRun = newRun({ steps: [{ itemHrid: "/items/flame_arrow", kind: "transmute", catalyst: CAT, catalysts: { [CAT]: 0.76 } }, { itemHrid: "/items/heal", kind: "transmute", catalyst: CAT, catalysts: { [CAT]: 0.33 } }], sold: [] });
have = { flame_arrow: 766, heal: 61, catalyst_of_transmutation: 500 };
const need = catalystNeed(catRun, held);
const expected = Math.ceil(catalystsFor(766, 0.76) + catalystsFor(61, 0.33));
check("catalysts: what every book you hold uses down the chain, against what you have", need.length === 1 && need[0].itemHrid === CAT && need[0].need === expected && need[0].have === 500 && need[0].short === expected - 500, JSON.stringify(need) + " vs " + expected);
st = runStatus(catRun, { actions: [job(3, "flame_arrow"), job(4, "heal"), forage(2)], held, cap: 5 });
check("catalysts short: the panel alerts, though nothing is to queue", st.phase !== "queue" && st.alert && st.catalysts[0].short > 0, JSON.stringify({ phase: st.phase, alert: st.alert }));
check("a step without its catalysts per unit (a run from before) needs none", catalystNeed(newRun({ steps: [{ itemHrid: "/items/heal", kind: "transmute" }] }), held).length === 0);

// Loadout dots: a loadout without exact enhancement takes the highest you have.
const items = [
    { itemHrid: "/items/ring_of_rare_find", enhancementLevel: 3, count: 1, itemLocationHrid: "/item_locations/inventory" },
    { itemHrid: "/items/ring_of_rare_find", enhancementLevel: 5, count: 1, itemLocationHrid: "/item_locations/ring" },
    { itemHrid: "/items/cheese_sword", enhancementLevel: 2, count: 1, itemLocationHrid: "/item_locations/inventory" },
    { itemHrid: "/items/cheese_sword", enhancementLevel: 4, count: 1, itemLocationHrid: "/item_locations/inventory" },
];
const gear = loadoutGear({
    1: { name: "Magic", useExactEnhancement: false, wearableMap: { "/item_locations/ring": "1::/item_locations/ring::/items/ring_of_rare_find::3" } },
    2: { name: "Smash", useExactEnhancement: true, wearableMap: { "/item_locations/main_hand": "1::/item_locations/inventory::/items/cheese_sword::2" } },
    3: { name: "Ranged", useExactEnhancement: true, wearableMap: { "/item_locations/main_hand": "1::/item_locations/inventory::/items/cheese_sword::2" } },
}, items);
check("loadout dots: not exact → the highest held (+5, not the saved +3)", gear.has("/items/ring_of_rare_find::5") && !gear.has("/items/ring_of_rare_find::3"), JSON.stringify([...gear]));
check("loadout dots: exact → the saved level, every loadout named", gear.get("/items/cheese_sword::2")?.join() === "Smash,Ranged" && !gear.has("/items/cheese_sword::4"));

if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All alchemy-run checks passed");
