// What a job takes – materials with a margin for Artisan's luck, its teas – and
// what the queue needs held back from the inventory.

import { SAFETY_Z, inputUse, jobMaterials, queueUse } from "../src/job-materials.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

const TEA = "/actions/brewing/alchemy_tea";
const COFFEE = "/actions/brewing/ranged_coffee";
const data = {
    actionDetailMap: {
        [TEA]: { hrid: TEA, type: "/action_types/brewing", inputItems: [{ itemHrid: "/items/plum", count: 1 }, { itemHrid: "/items/tea_leaf", count: 2 }] },
        [COFFEE]: { hrid: COFFEE, type: "/action_types/brewing", inputItems: [{ itemHrid: "/items/tea_leaf", count: 3 }] },
        "/actions/combat/fly": { hrid: "/actions/combat/fly", type: "/action_types/combat" },
        "/actions/enhancing/enhance": { hrid: "/actions/enhancing/enhance", type: "/action_types/enhancing" },
    },
    itemDetailMap: { "/items/sword": { enhancementCosts: [{ itemHrid: "/items/tea_leaf", count: 4 }, { itemHrid: "/items/coin", count: 100 }] } },
};
const ARTISAN = "/items/artisan_tea";
const setup = { artisan: 0.1, teas: [ARTISAN], actionsPerHour: 100, drinksPerHour: 12 };

// No Artisan: exactly the recipe.
const plain = inputUse(data.actionDetailMap[TEA], 0);
check("no artisan: the recipe, no spread", plain.every((u) => u.variance === 0) && plain[0].mean === 1 && plain[1].mean === 2, JSON.stringify(plain));

// A job of 12 with Artisan: more than the mean, less than the full recipe.
const none = new Map();
const job = { action: data.actionDetailMap[TEA], count: 12, ...setup };
const lines = jobMaterials(job, none, () => 0);
const plum = lines.find((l) => l.hrid === "/items/plum");
const mean = 12 * 0.9;
check("a small job: never more than the full recipe", plum.need === 12, JSON.stringify(plum));
const big = jobMaterials({ ...job, count: 500 }, none, () => 0).find((l) => l.hrid === "/items/plum");
check("a big job: the mean and a margin", big.need === Math.ceil(450 + SAFETY_Z * Math.sqrt(500 * 0.09)) && big.need > 450 && big.need < 500, JSON.stringify(big));
const tea = lines.find((l) => l.hrid === ARTISAN);
check("the job's teas for its hours", tea && tea.tea && tea.need === Math.ceil((12 / 100) * 12), JSON.stringify(tea));
check("nothing held: buy it all", lines.every((l) => l.buy === l.need && l.queued === 0));

// The queue: a coffee job with 40 left and an endless tea job; combat ignored.
const queue = [
    { actionHrid: "/actions/combat/fly" },
    { actionHrid: COFFEE, hasMaxCount: true, maxCount: 50, currentCount: 10 },
    { actionHrid: TEA, hasMaxCount: false },
    { actionHrid: "/actions/enhancing/enhance", hasMaxCount: true, maxCount: 5, currentCount: 0, primaryItemHash: "1::/item_locations/inventory::/items/sword::0" },
];
const q = queueUse(queue, data, () => setup);
const leaf = q.uses.get("/items/tea_leaf");
check("the queue's materials: coffee and enhancing", Math.abs(leaf.mean - (40 * 3 * 0.9 + 5 * 4)) < 1e-9 && !q.uses.has("/items/coin"), JSON.stringify([...q.uses]));
check("the queue's teas", q.uses.get(ARTISAN).mean === Math.ceil((40 / 100) * 12));
check("an endless job is named", q.endless.length === 1 && q.endless[0] === TEA, JSON.stringify(q.endless));

// The inventory the queue needs isn't counted for the new job.
const held = { "/items/tea_leaf": 150, "/items/plum": 100, [ARTISAN]: 0 };
const withQueue = jobMaterials(job, q.uses, (hrid) => held[hrid] || 0);
const leafLine = withQueue.find((l) => l.hrid === "/items/tea_leaf");
check("held tea leaves go to the queue first", leafLine.queued > 0 && leafLine.buy === leafLine.need + leafLine.queued - 150 && leafLine.buy > 0, JSON.stringify(leafLine));
check("plums no one else needs: nothing to buy", withQueue.find((l) => l.hrid === "/items/plum").buy === 0);

// A reduced count that is whole is used exactly (30 × 0.9 = 27, as the game's window asks "/ 27"); 14 × 0.9 = 12.6 is 12 or 13.
const whole = inputUse({ inputItems: [{ itemHrid: "/items/a", count: 30 }, { itemHrid: "/items/b", count: 14 }] }, 0.1);
check("Artisan rounds at random: a whole reduced count has no spread, 12.6 has 0.24", whole[0].variance < 1e-9 && Math.abs(whole[0].mean - 27) < 1e-9 && Math.abs(whole[1].variance - 0.24) < 1e-9, JSON.stringify(whole));

// The upgrade item is one an action, no saving.
const up = inputUse({ inputItems: [], upgradeItemHrid: "/items/old" }, 0.1);
check("upgrade item: one an action", up.length === 1 && up[0].mean === 1 && up[0].variance === 0);

console.log(failures ? `${failures} failing` : "all passing");
process.exit(failures ? 1 : 0);
