import assert from "node:assert/strict";
import { clockText, durationText, jobSeconds, materialCount, queueTimes, remainingCount } from "../src/action-time.js";

assert.equal(remainingCount({ hasMaxCount: true, maxCount: 100, currentCount: 30 }), 70);
assert.equal(remainingCount({ hasMaxCount: false }), Infinity);
// 70 counts at 10 s a cycle with 40% efficiency: 50 cycles; the running one has 4 s left.
assert.equal(jobSeconds(70, { cycleSeconds: 10, efficiency: 0.4 }), 500);
assert.equal(jobSeconds(70, { cycleSeconds: 10, efficiency: 0.4 }, 4), 494);
assert.equal(jobSeconds(Infinity, { cycleSeconds: 10 }), Infinity);
assert.equal(jobSeconds(5, null), null);
assert.equal(jobSeconds(0, { cycleSeconds: 10 }), 0);

const now = Date.UTC(2026, 11, 8, 10, 0, 0);
const jobs = [
    { id: 1, hasMaxCount: true, maxCount: 10, currentCount: 0 },
    { id: 2, hasMaxCount: true, maxCount: 60, currentCount: 0 },
    { id: 3, hasMaxCount: false },
    { id: 4, hasMaxCount: true, maxCount: 6, currentCount: 0 },
];
const t = queueTimes(jobs, (job, i) => ({ cycleSeconds: 60, efficiency: 0, cycleLeft: i === 0 ? 30 : null }), now);
assert.deepEqual(t.map((x) => x.seconds), [570, 3600, Infinity, 360]);
assert.deepEqual(t.map((x) => x.doneAt && (x.doneAt - now) / 1000), [570, 4170, null, null], "after a job without a count the clock is unknown");
// An alchemy job without a count: what you have of the item.
const held = queueTimes(jobs.slice(2, 3), () => ({ cycleSeconds: 60, efficiency: 0 }), now, () => 30);
assert.equal(held[0].seconds, 1800);
assert.equal(held[0].held, true);
// A production job without a count: the scarcest material decides.
const stock = { a: 100, b: 27 };
assert.equal(materialCount([{ hrid: "a", mean: 1.8 }, { hrid: "b", mean: 0.9 }], (h) => stock[h]), 30);
assert.equal(materialCount([{ hrid: "a", mean: 1 }, { hrid: "c", mean: 1 }], (h) => stock[h]), 0);
assert.equal(materialCount([], () => 5), Infinity);

assert.deepEqual([38, 125, 3600 * 2 + 14 * 60, 86400 * 3 + 3600 * 4 + 100, Infinity, null].map(durationText), ["38s", "2m", "2h 14m", "3d 4h", "∞", "?"]);
const local = new Date(2026, 11, 8, 9, 0).getTime();
assert.equal(clockText(new Date(2026, 11, 8, 14, 32).getTime(), local), "14:32");
assert.equal(clockText(new Date(2026, 11, 9, 2, 10).getTime(), local), "tomorrow 02:10");
assert.match(clockText(new Date(2026, 11, 11, 8, 5).getTime(), local), /^[A-Z][a-z]{2} 08:05$/);
console.log("action-time: all passed");
