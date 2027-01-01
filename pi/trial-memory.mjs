// 🩹 The Trial healer's memory on the Pi (pi/trial-healer-entry.js): pure, for the tests.

// Each change's last measured gain (against your setup then) is kept, per trial and style. One that
// helped (+2 % or more) is tried every run; the further below, the longer it waits – a day around
// ±0, two weeks at −15 % and worse – so the long tail is spread over a fortnight.
const WAIT_DAYS = [[0.02, 0], [0, 1], [-0.02, 2], [-0.04, 3], [-0.08, 5], [-0.15, 8]];
export const waitDays = (gain) => (WAIT_DAYS.find(([from]) => gain >= from) || [0, 14])[1];
export const changeKey = (c) => [c.kind, c.slot, c.hrid, c.enhancementLevel ?? "", c.level ?? "", c.replaces?.hrid ?? c.replaces ?? "", c.extraFood?.hrid ?? ""].join("|");
const DAY_MS = 24 * 3600 * 1000;
const SLACK_MS = 2 * 3600 * 1000;

// The memories kept (one a trial and style), when their gains are of this goal; else none: a gain in
// healing a second (before v0.185.1) says nothing of when to try a change again.
const GOAL = "healed";
export const memoriesOf = (stored) => (stored?.goal === GOAL ? stored : { goal: GOAL });

// Whether a change is due: never measured, or its wait is over.
export function dueNow(entry, now) {
    return !entry || now - entry.at >= waitDays(entry.gain) * DAY_MS - SLACK_MS;
}

// The memory after a run: each change measured now with its gain (its mean HP healed a trial against yours).
export function remember(memory, raw, now) {
    const mean = (list) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
    const base = mean((raw.baseRuns || []).map((r) => r.trial?.healing || 0));
    const out = { ...memory };
    if (!(base > 0)) return out;
    for (const c of raw.candidates || []) {
        if (c.kind === "trigger" || !c.runs?.length) continue;
        out[changeKey(c)] = { at: now, gain: mean(c.runs.map((r) => r.trial?.healing || 0)) / base - 1 };
    }
    return out;
}

