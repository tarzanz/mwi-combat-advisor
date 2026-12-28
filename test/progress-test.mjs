// 📊 Progress: a point from the game's data (skills, items in every place,
// market orders, valued at the bid or the vendor's price), thinning, merging,
// what changed over a range, axis ticks, and the Pi's store.
// Usage: node test/progress-test.mjs

import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DAY, HOUR, compactPoints, expandPoints, mergePoints, niceTicks, pointFrom, summarize, thinPoints, totalLevel, unitValue, usualBid, validPoint, worth, fractionalLevel, skillProgress, levelUps, lastPace, priceGaps } from "../src/progress.js";
import { openProgressStore } from "../pi/progress-store.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

const bids = { "/items/cheese": { 0: 40 }, "/items/cheese_sword": { 0: 900, 5: 50000 }, "/items/egg": { 0: -1 } };
const vendor = { "/items/cheese": 10, "/items/egg": 5, "/items/cheese_sword": 100, "/items/gizmo": 70 };
const deps = { bidOf: (h, l) => bids[h]?.[l] ?? 0, vendorOf: (h) => vendor[h] || 0 };
check("value: an enhanced item whose +level has a bid of -1 (nobody bids) takes +0's bid, not the vendor's price", unitValue("/items/cheese_sword", 7, { ...deps, bidOf: (h, l) => (l === 7 ? -1 : bids[h]?.[l] ?? 0) }) === 900);
check("value: the bid, the vendor where nobody bids, +0's bid for an enhanced item nobody bids on, coins at face", unitValue("/items/cheese", 0, deps) === 40 && unitValue("/items/egg", 0, deps) === 5 && unitValue("/items/cheese_sword", 3, deps) === 900 && unitValue("/items/cheese_sword", 5, deps) === 50000 && unitValue("/items/coin", 0, deps) === 1);

// The usual bid: the week's median of the hours with a bid, else the bid now.
const hrs = (list) => list.map(([hour, b]) => ({ hour, b }));
check("usual bid: the median of the week's bids, hours without a bid left out", usualBid(hrs([[100, 50], [130, 900], [131, 1000], [132, NaN], [133, 1100], [134, NaN]]), 0) === 950);
check("usual bid: a +N item whose bid has been gone for 12 hours keeps its value", usualBid(hrs([[100, 5e8], [101, 5e8], [102, 5.2e8], ...Array.from({ length: 12 }, (_, k) => [103 + k, NaN])]), 0) === 5e8);
check("usual bid: the bid now without any history, 0 without either (-1 = nobody bids)", usualBid([], 77) === 77 && usualBid(hrs([[1, NaN]]), -1) === 0);

// The charts' numbers: levels with decimals, each skill's progress, level-ups by day, price gaps.
const xpTable = Array.from({ length: 201 }, (_, l) => 50 * l * l);
check("fractional level: 40% of the way from 96 to 97 is 96.4; without a table, the level", Math.abs(fractionalLevel(xpTable, xpTable[96] + 0.4 * (xpTable[97] - xpTable[96]), 96) - 96.4) < 1e-9 && fractionalLevel(null, 5, 7) === 7);
const day0 = new Date(2026, 11, 1, 12).getTime();
const lvPts = [0, 1, 2].map((d) => ({ at: day0 + d * DAY, lv: { milking: 30 + d, attack: 20 }, xp: { milking: xpTable[30 + d] + 10, attack: xpTable[20] }, w: { coins: 100, inv: 0, eq: 0, list: 0 } }));
const sp = skillProgress(lvPts, xpTable);
check("skill progress: most levels gained first, XP a day, the next level's time at that pace; an idle skill has none", sp[0].skill === "milking" && Math.abs(sp[0].gain - 2) < 0.01 && Math.round(sp[0].perDay) === 3100 && Math.round(sp[0].nextIn / HOUR) === 25 && sp[1].skill === "attack" && sp[1].gain === 0 && sp[1].nextIn === null, JSON.stringify(sp));
// The pace: 30k XP/h in the last job, a day of other work since, a little XP on the side in a Labyrinth room.
const jobAt = (h, x) => ({ at: day0 + h * HOUR, lv: { milking: 50 }, xp: { milking: x }, w: { coins: 0, inv: 0, eq: 0, list: 0 } });
const jobPts = [jobAt(0, 0), jobAt(1, 10000), jobAt(5, 130000), jobAt(6, 135000), jobAt(30, 135000), jobAt(31, 136000), jobAt(40, 136000)];
const paced = lastPace(jobPts, "milking");
check("pace: the last job's XP an hour, not the range's average nor a few XP on the side", paced?.perHour === 30000 && paced.at === day0 + 5 * HOUR && lastPace([jobAt(0, 5), jobAt(9, 5)], "milking") === null, JSON.stringify(paced));
check("…also for a skill the range doesn't hold", skillProgress(jobPts.slice(-1), xpTable, jobPts)[0].pace.perHour === 30000);
const ups = levelUps(lvPts);
check("level-ups: newest day first, a skill's levels in a day as one", ups.length === 2 && ups[0].ups[0].skill === "milking" && ups[0].ups[0].to === 32 && levelUps([lvPts[0], { ...lvPts[2], at: lvPts[0].at + HOUR }])[0].ups[0].from === 31, JSON.stringify(ups));
const wp = (at, coins) => ({ at, lv: { milking: 1 }, xp: { milking: 0 }, w: { coins, inv: 0, eq: 0, list: 0 } });
const gapped = priceGaps([wp(0, 1000), wp(HOUR, 780), wp(2 * HOUR, 790), wp(3 * HOUR, 1000), wp(4 * HOUR, 700), wp(4 * HOUR + 2 * DAY, 700)]);
check("price gaps: a fall of more than 12% that is back inside a day is a gap; one that stays is not", gapped.stretches.length === 1 && gapped.ats.has(HOUR) && gapped.ats.has(2 * HOUR) && !gapped.ats.has(4 * HOUR), JSON.stringify([...gapped.ats]));

const inv = "/item_locations/inventory";
const p = pointFrom({
    now: 1000,
    skills: [{ skillHrid: "/skills/milking", level: 70, experience: 1234567.4 }, { skillHrid: "/skills/attack", level: 69, experience: 999 }, { skillHrid: "/skills/total_level", level: 139 }],
    items: [
        { itemHrid: "/items/coin", count: 5000, itemLocationHrid: inv },
        { itemHrid: "/items/cheese", count: 10, itemLocationHrid: inv },
        { itemHrid: "/items/cheese_sword", count: 1, enhancementLevel: 5, itemLocationHrid: "/item_locations/main_hand" },
    ],
    listings: [
        { itemHrid: "/items/cheese", isSell: true, orderQuantity: 100, filledQuantity: 60, price: 45, unclaimedCoinCount: 2700 },
        { itemHrid: "/items/egg", isSell: false, orderQuantity: 50, filledQuantity: 20, price: 8, unclaimedItemCount: 20 },
    ],
    ...deps,
});
check("a point: skills by short name (not the total), XP rounded", JSON.stringify(p.lv) === '{"milking":70,"attack":69}' && p.xp.milking === 1234567 && totalLevel(p) === 139, JSON.stringify(p));
check("a point: coins, inventory, worn, and what orders hold (items left, coins left, waiting to collect)", JSON.stringify(p.w) === JSON.stringify({ coins: 5000, inv: 400, eq: 50000, list: 40 * 40 + 2700 + 30 * 8 + 20 * 5 }) && worth(p) === 5000 + 400 + 50000 + 4640, JSON.stringify(p.w));
check("a point is valid; a broken one isn't", validPoint(p) && !validPoint({ ...p, lv: {} }) && !validPoint({ ...p, w: { ...p.w, inv: -1 } }) && !validPoint({ ...p, lv: { "../x": 1 } }));

// Points an hour apart for 40 days, then thinned: hourly for 14 days, daily before.
const now = 100 * DAY;
const at = (t, lv, coins) => ({ at: t, lv: { milking: lv, attack: 10 }, xp: { milking: lv * 1000, attack: 50 }, w: { coins, inv: 0, eq: 0, list: 0 } });
const hourly = [];
for (let t = now - 40 * DAY; t <= now; t += HOUR / 2) hourly.push(at(t, 50 + Math.floor((t - (now - 40 * DAY)) / DAY), t / 1000));
const thin = thinPoints(hourly, now);
check("thinned: every hour's last for 14 days, every day's last before", thin.length === 14 * 24 + 1 + 26 && thin.filter((x) => now - x.at > 14 * DAY).every((x, i, a) => !i || Math.floor(x.at / DAY) !== Math.floor(a[i - 1].at / DAY)), String(thin.length));
check("merged: each moment once, in order", mergePoints(thin.slice(0, 5), thin.slice(3, 8)).length === 8 && mergePoints([{ bad: 1 }], [p]).length === 1);

const s = summarize(thin, now - 7 * DAY);
check("over 7 days: levels, XP and what you own changed", s.days > 6.9 && s.total.change === 7 && s.skills[0].skill === "milking" && s.skills[0].levels === 7 && s.skills[0].xp === 7000 && Math.abs(s.skills[0].perDay - 1000) < 5 && s.skills[1].xp === 0 && s.worth.change === s.to.w.coins - s.from.w.coins, JSON.stringify({ days: s.days, total: s.total, skill: s.skills[0] }));
check("nothing in range: null", summarize(thin, now + DAY) === null);
const ticks = niceTicks(1.03e9, 1.21e9, 3);
check("axis ticks: round steps around the data", ticks[0] <= 1.03e9 && ticks[ticks.length - 1] >= 1.21e9 && ticks.length >= 3 && ticks.length <= 6 && ticks.every((t, i) => !i || Math.abs(t - ticks[i - 1] - (ticks[1] - ticks[0])) < 1), JSON.stringify(ticks));
check("axis ticks: levels in whole steps", niceTicks(116, 123, 3, { integer: true }).every((t) => Number.isInteger(t)) && niceTicks(1225, 1226, 3, { integer: true }).every((t) => Number.isInteger(t)), JSON.stringify(niceTicks(116, 123, 3, { integer: true })));
check("axis ticks: a flat line still gets a scale", niceTicks(1225, 1225).length >= 2);

// Compact: a skill that hasn't moved isn't written again; expanded back exactly.
const idle = [0, 1, 2, 3].map((i) => ({ at: 1000 + i * HOUR, lv: { milking: 70 + (i > 2 ? 1 : 0), attack: 20, magic: 30 }, xp: { milking: 1e6 + i * 5000, attack: 100, magic: 900 }, w: { coins: i, inv: 0, eq: 0, list: 0 } }));
const compact = compactPoints(idle);
check("compact: after the first point only what changed (milking's XP, its level once)", JSON.stringify(compact[1].lv) === "{}" && JSON.stringify(Object.keys(compact[1].xp)) === '["milking"]' && JSON.stringify(compact[3].lv) === '{"milking":71}' && compact.slice(1).every((c) => c.d === 1 && !("attack" in c.xp) && !("magic" in c.lv)), JSON.stringify(compact));
check("compact: expanded back exactly", JSON.stringify(expandPoints(compact)) === JSON.stringify(idle) && JSON.stringify(expandPoints(compactPoints(thin))) === JSON.stringify(thin));
check("compact: much smaller for a month of points", JSON.stringify(compactPoints(thin)).length < JSON.stringify(thin).length * 0.7, `${JSON.stringify(compactPoints(thin)).length} vs ${JSON.stringify(thin).length}`);

// The Pi's store.
const dir = mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-progress-"));
let store = openProgressStore(dir);
const recent = hourly.slice(-10).map((x, i) => ({ ...x, at: Date.now() - (10 - i) * HOUR }));
let r = store.add("713560", recent);
check("Pi: points taken", r.ok && r.accepted === 10);
r = store.add("713560", [...recent.slice(-2), { ...p, at: Math.floor(recent[9].at / HOUR) * HOUR + HOUR - 1 }, { bad: true }, { ...p, at: Date.now() + DAY }]);
check("Pi: the same moment once, a broken or future point not", r.ok && r.accepted === 1 && r.rejected === 4, JSON.stringify(r));
store = openProgressStore(dir);
check("Pi: kept over a restart, per character (read back an hour apart: the half-hour point is that hour's)", expandPoints(store.get("713560").points).length === 10 && expandPoints(store.get("713560").points).some((x) => x.w.eq === 50000) && store.get("1").points.length === 0 && readFileSync(path.join(dir, "progress", "713560.jsonl"), "utf8").trim().split("\n").length === 11);
const fileLines = readFileSync(path.join(dir, "progress", "713560.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
check("Pi: the file holds only what changed after the first line", !fileLines[0].d && fileLines.slice(1).every((l) => l.d === 1) && fileLines.slice(1, 10).every((l) => !("attack" in l.xp)), JSON.stringify(fileLines[1]));
const read = store.get("713560");
check("Pi: read back compact, the same points when expanded", read.compact && JSON.stringify(expandPoints(read.points).map((x) => x.at)) === JSON.stringify(store.get("713560").points.length ? expandPoints(read.points).map((x) => x.at) : []) && expandPoints(read.points).every((x) => x.lv.attack === 10 || x.lv.attack === 69) && expandPoints(read.points).length === 10);
check("Pi: a strange character or not a list refused", !store.add("../x", recent).ok && !store.add("1", "x").ok && !store.add("1", new Array(201).fill(p)).ok);

if (failures) {
    console.log(`${failures} check(s) failed`);
    process.exit(1);
}
console.log("All progress checks passed");

// Points from a tab cut off from the game (another device logged in) are behind: dropped.
{
    const { dropStale, thinPoints: thin } = await import("../src/progress.js");
    const p = (at, xp, lv) => ({ at, lv: { alchemy: lv }, xp: { alchemy: xp }, w: { coins: 0, inv: 0, eq: 0, list: 0 } });
    const list = [p(1000, 733346, 71), p(2000, 837904, 72), p(3000, 733346, 71), p(4000, 846941, 72)];
    const kept = dropStale(list).map((x) => x.at);
    if (JSON.stringify(kept) !== JSON.stringify([1000, 2000, 4000])) throw new Error("dropStale: " + kept);
    if (thin(list, 5000).some((x) => x.at === 3000)) throw new Error("thinPoints keeps a stale point");
    console.log("stale points: dropped");
}
