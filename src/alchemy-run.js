// ⛓ Run chain: an alchemy chain (alchemy-chain.js) kept going through the
// game's action queue. Every item of the chain is a job without a count (∞):
// it runs until that item is used up – those the chain makes while it runs
// too – and the next job takes over. What is left when you stop stays in the
// inventory for the next batch. Your endless job (Asteroid Belt foraging, …)
// is the reserve: it is kept last, so the game has something to do when the
// chain runs dry, and the chain's jobs go before it.
//
// Pure state: alchemy-run-ui.js shows it and feeds it the game's queue,
// inventory and queue size (characterInfo.actionQueueCap, the running job
// included).

import { ALCHEMY_KINDS, catalystsFor } from "./alchemy.js";
import { hashItem } from "./enhance-loop.js";

const ALCHEMY_PREFIX = "/actions/alchemy/";

// A run from the ⛓ Run chain button's spec: { title, steps: [{ itemHrid, kind,
// catalyst, catalysts: { catalystHrid: used a unit down the chain } }],
// sold: [itemHrid], count }. The reserve is your last endless job
// in the queue now, if there is one.
export function newRun(spec, actions = [], now = Date.now()) {
    const seen = new Set();
    const steps = (spec.steps || []).filter((s) => s?.itemHrid && ALCHEMY_KINDS[s.kind] && !seen.has(s.itemHrid) && seen.add(s.itemHrid)).map((s) => ({ itemHrid: s.itemHrid, kind: s.kind, catalyst: s.catalyst || null, catalysts: s.catalysts || {} }));
    const run = { title: spec.title || "Alchemy chain", steps, sold: [...new Set(spec.sold || [])].filter((h) => !seen.has(h)), count: spec.count || 0, started: now, reserve: null };
    run.reserve = findReserve(run, actions);
    return run;
}

const pending = (actions) => (actions || []).filter((a) => a && !a.isDone);

// The chain's step a queued job is, or null.
export function stepOf(run, action) {
    if (!action?.actionHrid?.startsWith(ALCHEMY_PREFIX)) return null;
    const item = hashItem(action.primaryItemHash);
    if (!item || item.level !== 0) return null;
    return run.steps.find((s) => s.itemHrid === item.itemHrid && ALCHEMY_KINDS[s.kind].hrid === action.actionHrid) || null;
}

// An endless job that isn't the chain's: { actionHrid, difficultyTier } of the last one, or null.
export function findReserve(run, actions) {
    const endless = pending(actions).filter((a) => !a.hasMaxCount && !stepOf(run, a));
    const last = endless[endless.length - 1];
    return last ? { actionHrid: last.actionHrid, difficultyTier: last.difficultyTier || 0 } : null;
}

const isReserve = (run, action) => !!run.reserve && action.actionHrid === run.reserve.actionHrid && !action.hasMaxCount && !stepOf(run, action);

// The one move that brings the reserve behind the chain's jobs: the reserve
// running first gives way to the first chain job ("front"), else it goes
// after the last chain job ("after"). null when it already is behind them.
export function nextMove(run, actions) {
    const queue = pending(actions);
    const at = queue.findIndex((a) => isReserve(run, a));
    if (at < 0) return null;
    const behind = queue.slice(at + 1).filter((a) => stepOf(run, a));
    if (!behind.length) return null;
    if (at === 0) return { type: "front", id: behind[0].id, itemHrid: hashItem(behind[0].primaryItemHash)?.itemHrid };
    return { type: "after", id: queue[at].id, after: behind[behind.length - 1].id };
}

// Where the run stands. held(itemHrid): how many at +0 you have; cap: the
// queue's size (the running job counts). Phases:
// - "queue": a chain item you have isn't queued and there is a slot for it;
// - "order": the reserve is in front of chain jobs (it would never end);
// - "reserve": the reserve isn't in the queue and there is a slot for it;
// - "full": items wait, but the queue is full;
// - "running": the chain's jobs are queued (items to come wait for them);
// - "done": no chain job queued, nothing of the chain left – sell what it made.
export function runStatus(run, { actions = [], held = () => 0, cap = 0 } = {}) {
    const queue = pending(actions);
    const queued = new Set();
    for (const a of queue) {
        const step = stepOf(run, a);
        if (step) queued.add(step.itemHrid);
    }
    const reserveJob = queue.find((a) => isReserve(run, a)) || null;
    const free = Math.max(0, (cap || 0) - queue.length);
    const steps = run.steps.map((s) => ({ ...s, held: held(s.itemHrid), queued: queued.has(s.itemHrid) }));
    // The item you have most of first: its job runs longest (a big pile known by the end of a batch).
    const ready = steps.filter((s) => !s.queued && s.held > 0).sort((a, b) => b.held - a.held);
    // A slot is kept for the reserve while it isn't in the queue.
    const room = Math.max(0, free - (run.reserve && !reserveJob ? 1 : 0));
    const toQueue = ready.slice(0, room);
    const move = nextMove(run, queue);
    const chainJobs = queue.filter((a) => stepOf(run, a)).length;
    let phase;
    if (toQueue.length) phase = "queue";
    else if (move) phase = "order";
    else if (run.reserve && !reserveJob && free > 0) phase = "reserve";
    else if (ready.length) phase = "full";
    else if (chainJobs) phase = "running";
    else phase = "done";
    const sold = run.sold.map((itemHrid) => ({ itemHrid, held: held(itemHrid) }));
    const catalysts = catalystNeed(run, held);
    return {
        phase,
        alert: phase === "queue" || phase === "order" || phase === "reserve" || (phase !== "done" && catalysts.some((c) => c.short > 0)),
        catalysts,
        steps,
        toQueue,
        ready,
        move,
        free,
        cap,
        chainJobs,
        reserveQueued: !!reserveJob,
        waiting: steps.filter((s) => !s.queued && !(s.held > 0)),
        sold,
        toSell: sold.filter((s) => s.held > 0),
    };
}

// The catalysts what you hold of the chain still uses (each item to the end of
// the chain, enough for 9 of 10 batches), against what you have:
// [{ itemHrid, need, have, short }]. Every item you hold is used – ones you had
// before the chain too, as its jobs have no count.
export function catalystNeed(run, held = () => 0) {
    const need = new Map();
    for (const step of run.steps) {
        const units = held(step.itemHrid);
        if (!(units > 0)) continue;
        for (const [cat, perUnit] of Object.entries(step.catalysts || {})) need.set(cat, (need.get(cat) || 0) + catalystsFor(units, perUnit));
    }
    return [...need].map(([itemHrid, n]) => {
        const have = held(itemHrid);
        return { itemHrid, need: Math.ceil(n), have, short: Math.max(0, Math.ceil(n) - have) };
    });
}

// The items the inventory's dots mark: 🟣 to alchemise (the chain's steps), 🟠 to sell (what it makes).
export function runMarks(run) {
    if (!run) return { alchemy: [], sell: [] };
    return { alchemy: run.steps.map((s) => s.itemHrid), sell: [...run.sold] };
}
