// 🍵 The teas for several jobs at once. A skill's own loadout puts its teas in when a job starts, so every
// queued job of the skill gets the same ones: the setup that is best for all of them together, each
// weighed by its hours. Pure: no browser.

import { TEA_TIE, bestTeas, focusScore, skillType } from "./skilling.js";

export const MOST_HOURS = 24; // an endless job, or a long one, counts as this much

// Which jobs share teas: { key, kind: "loadout" | "slots", skill, loadout, jobs }. A skill's own loadout is
// read as a job starts, so the one running doesn't count; any other job drinks what is in the skill's slots.
// jobs: the queue, the running one first; skillOf(job) -> its skill or null; extra: a job about to be queued.
export function teaGroups(jobs, loadouts, skillOf, extra = null) {
    const groups = new Map();
    const add = (job, started) => {
        const skill = skillOf(job);
        if (!skill) return;
        const id = String(job.characterLoadoutID || "");
        const loadout = id && loadouts?.[id]?.actionTypeHrid === skillType(skill) ? { ...loadouts[id], id } : null;
        if (started && loadout) return;
        const key = loadout ? `loadout:${id}` : `slots:${skill}`;
        if (!groups.has(key)) groups.set(key, { key, kind: loadout ? "loadout" : "slots", skill, loadout, jobs: [], waiting: 0 });
        const group = groups.get(key);
        group.jobs.push(job);
        if (!started) group.waiting++;
    };
    jobs.forEach((job, i) => add(job, i === 0));
    if (extra) add(extra, false);
    return [...groups.values()].filter((g) => g.waiting);
}

const same = (a, b) => a.length === b.length && a.every((hrid) => b.includes(hrid));

// jobs: [{ action, count (Infinity: endless), gold (its focus, 0–1), evaluate(teas) -> { locked, goldPerDay, xpPerDay, actionsPerHour } }];
// refs: { gold, xp }, the skill's best, as its list scores with. who: with the teas there now in drinks.
// -> { teas, current, wrong, goldPerDay, xpPerDay (what the change adds, on average over the hours) }
export function jointTeas(jobs, { type, who, data, market, refs, xpOf = (r) => r.xpPerDay }) {
    const current = who.drinks?.[type] || [];
    const hours = jobs.map((job) => {
        const { actionsPerHour } = job.evaluate(current);
        return Math.max(0.05, Math.min(MOST_HOURS, Number.isFinite(job.count) && actionsPerHour > 0 ? job.count / actionsPerHour : MOST_HOURS));
    });
    const total = hours.reduce((a, b) => a + b, 0);
    const evaluate = (teas) => {
        const out = { teas, locked: false, goldPerDay: 0, xpPerDay: 0, score: 0 };
        jobs.forEach((job, i) => {
            const r = job.evaluate(teas);
            const share = hours[i] / total;
            out.locked ||= !!r.locked;
            out.goldPerDay += share * r.goldPerDay;
            out.xpPerDay += share * r.xpPerDay;
            out.score += share * focusScore(job.gold, refs, xpOf)({ ...r, skill: job.action.levelRequirement.skillHrid });
        });
        return out;
    };
    const best = bestTeas({ type }, who, data, market, evaluate, (r) => r.score, { tie: TEA_TIE }).result;
    const now = evaluate(current);
    return { teas: best.teas, current, wrong: !best.locked && !same(best.teas, current), goldPerDay: best.goldPerDay - now.goldPerDay, xpPerDay: best.xpPerDay - now.xpPerDay };
}
