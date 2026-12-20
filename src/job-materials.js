// What a job of N actions takes from the inventory – its materials and teas –
// next to what the jobs already in the queue will take, so the inventory set
// aside for those isn't counted twice. Artisan saves materials at random from
// action to action: the count covers that with SAFETY_Z standard deviations,
// at any size of job (a small one comes up short just as easily).

import { bulkOf } from "./alchemy.js";

// 99.9 %: about one job in a thousand would still be short by one.
export const SAFETY_Z = 3.09;
const COIN = "/items/coin";

const itemOfHash = (hash) => String(hash || "").split("::")[2] || null;

// One action's use of each material: mean and variance. The game asks for the
// reduced count to start an action (its window shows "/ 12.6" of 14, "/ 27" of
// 30) and uses it rounded up or down at random, the fraction the chance of up:
// 12.6 is 12 or 13, 27 is always 27.
export function inputUse(action, artisan = 0) {
    const a = Math.min(1, Math.max(0, artisan || 0));
    const uses = (action.inputItems || []).map(({ itemHrid, count }) => {
        const mean = count * (1 - a);
        // Rounded, so 30 × 0.9 isn't taken for 27.000000000000004.
        const frac = Math.max(0, mean - Math.floor(mean + 1e-9));
        return { hrid: itemHrid, mean, variance: frac * (1 - frac), most: count };
    });
    if (action.upgradeItemHrid) uses.push({ hrid: action.upgradeItemHrid, mean: 1, variance: 0, most: 1 });
    return uses;
}

// most: the full recipe's count, more than which a margin never asks for.
function add(map, hrid, mean, variance = 0, most = mean) {
    if (!hrid || hrid === COIN || !(mean > 0)) return;
    const entry = map.get(hrid) || { mean: 0, variance: 0, most: 0 };
    entry.mean += mean;
    entry.variance += variance;
    entry.most += most;
    map.set(hrid, entry);
}

// What the queue still needs: { uses: Map hrid -> {mean, variance}, endless: [actionHrid] }.
// setupFor(action) -> { artisan, teas: [hrid], actionsPerHour, drinksPerHour } for a
// production or gathering job (the teas it will run with); null leaves its teas out.
export function queueUse(queue, data, setupFor) {
    const uses = new Map();
    const endless = [];
    for (const job of queue || []) {
        const action = data.actionDetailMap?.[job.actionHrid];
        if (!action) continue;
        const left = job.hasMaxCount ? Math.max(0, (job.maxCount || 0) - (job.currentCount || 0)) : null;
        const kind = job.actionHrid.split("/")[2];
        if (kind === "combat") continue;
        if (kind === "enhancing") {
            const item = itemOfHash(job.primaryItemHash);
            const costs = data.itemDetailMap?.[item]?.enhancementCosts || [];
            if (left === null) {
                if (costs.length) endless.push(job.actionHrid);
                continue;
            }
            for (const cost of costs) add(uses, cost.itemHrid, cost.count * left);
            continue;
        }
        if (kind === "alchemy") {
            const item = itemOfHash(job.primaryItemHash);
            if (left === null) {
                endless.push(job.actionHrid);
                continue;
            }
            add(uses, item, bulkOf(data.itemDetailMap?.[item] || {}) * left);
            add(uses, itemOfHash(job.secondaryItemHash), left);
            continue;
        }
        const setup = setupFor(action);
        const materials = inputUse(action, setup?.artisan || 0);
        if (left === null) {
            if (materials.length || setup?.teas.length) endless.push(job.actionHrid);
            continue;
        }
        for (const use of materials) add(uses, use.hrid, use.mean * left, use.variance * left, use.most * left);
        if (setup?.actionsPerHour > 0) for (const tea of setup.teas) add(uses, tea, Math.ceil((left / setup.actionsPerHour) * setup.drinksPerHour));
    }
    return { uses, endless };
}

// The job's materials and teas, the queue's share of them, what you hold and
// what to buy. job: { action, count, artisan, teas, actionsPerHour, drinksPerHour }.
// Returns [{ hrid, need, queued, have, buy, tea }] (need and queued rounded up).
export function jobMaterials(job, queued, have) {
    const own = new Map();
    for (const use of inputUse(job.action, job.artisan)) add(own, use.hrid, use.mean * job.count, use.variance * job.count, use.most * job.count);
    const teas = new Set(job.teas || []);
    if (job.actionsPerHour > 0) for (const tea of teas) add(own, tea, Math.ceil((job.count / job.actionsPerHour) * job.drinksPerHour));
    const round = ({ mean, variance, most }) => Math.max(0, Math.min(Math.ceil(most - 1e-9), Math.ceil(mean + SAFETY_Z * Math.sqrt(variance) - 1e-9)));
    return [...own].map(([hrid, use]) => {
        const other = queued.get(hrid) || { mean: 0, variance: 0, most: 0 };
        const need = round(use);
        const total = round({ mean: use.mean + other.mean, variance: use.variance + other.variance, most: use.most + other.most });
        const held = Math.max(0, have(hrid) || 0);
        return { hrid, need, queued: Math.max(0, total - need), have: held, buy: Math.max(0, total - held), tea: teas.has(hrid) };
    });
}
