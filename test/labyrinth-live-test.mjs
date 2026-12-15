// 🧭 The live chance in a Labyrinth room (labyrinth-live.js): a skilling room's worked out from
// the state the game sends after every action, a fight's state read from its battle messages.
import { ROOM_MS, actionsLeft, fightChance, fightFrom, fightMoved, reachFrom, skillingLiveChance } from "../src/labyrinth-live.js";

let failed = 0;
const check = (name, ok, detail = "") => {
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail !== "" ? " — " + detail : ""}`);
    if (!ok) failed++;
};
const near = (a, b, tol = 1e-9) => Math.abs(a - b) <= tol;
const choose = (n, k) => {
    let c = 1;
    for (let i = 1; i <= k; i++) c = (c * (n - k + i)) / i;
    return c;
};
const atLeast = (n, k, p) => {
    let sum = 0;
    for (let i = k; i <= n; i++) sum += choose(n, i) * p ** i * (1 - p) ** (n - i);
    return sum;
};

// Without doubles it is a binomial tail; with every success double, half the successes are needed.
check("reach: a binomial tail without doubles", near(reachFrom(0, 5, 12, 0.4, 0, false), atLeast(12, 5, 0.4), 1e-12), `${reachFrom(0, 5, 12, 0.4, 0, false)} vs ${atLeast(12, 5, 0.4)}`);
check("reach: every success double needs half", near(reachFrom(0, 6, 10, 0.5, 1, false), atLeast(10, 3, 0.5), 1e-12));
check("reach: there already, or no tries", reachFrom(5, 5, 0, 0.1, 0, true) === 1 && reachFrom(0, 3, 0, 0.9, 0, false) === 0 && reachFrom(0, 3, 10, 0, 0, false) === 0);
// Enhancing: a failure takes one back (not below 0). From +4, one success in one try.
check("reach: enhancing from +4 to +5 in one try", near(reachFrom(4, 5, 1, 0.7, 0, true), 0.7));
check("reach: falling back makes it harder", reachFrom(2, 5, 8, 0.6, 0, true) < reachFrom(2, 5, 8, 0.6, 0, false));

// The actions to come: the room's 2 minutes hold floor(120 / 6) = 20 of 6 s; 12 done.
const now = Date.parse("2026-12-15T21:44:00Z");
const progress = { successRate: 0.436, doubleProgressChance: 0.05, progressPerAction: 79, targetWorkValue: 1190, currentWorkValue: 0, actionTimeMs: 6000, actionCounter: 12, timeoutAt: new Date(now + 50000).toISOString() };
check("actions left: by the count", actionsLeft(progress, now) === 8, actionsLeft(progress, now));
check("actions left: never more than the clock allows", actionsLeft({ ...progress, actionCounter: 0 }, now) === 9, actionsLeft({ ...progress, actionCounter: 0 }, now));
check("actions left: none after the time", actionsLeft({ ...progress, timeoutAt: new Date(now - 1000).toISOString() }, now) === 0);
check("actions left: an action of 5.97 s still gets its 20th (the slack)", actionsLeft({ ...progress, actionTimeMs: 5970, actionCounter: 0, timeoutAt: now + ROOM_MS }, now) === 20);

// The room in the screenshot (2026-12-15): Cooking Lv.119, 1190 work, 79 a success – 16 successes.
const fresh = skillingLiveChance({ ...progress, actionCounter: 0, timeoutAt: now + ROOM_MS }, false, now);
check("skilling: a fresh room's chance and what it needs", fresh.steps === 16 && fresh.tries === 20 && near(fresh.chance, reachFrom(0, 16, 20, 0.436, 0.05, false)), JSON.stringify(fresh));
// A quarter done (25%) after 5 actions: 12 more successes in 15 actions.
const quarter = skillingLiveChance({ ...progress, currentWorkValue: 0.25 * 1190, actionCounter: 5, timeoutAt: now + 90000 }, false, now);
check("skilling: under way", quarter.steps === 12 && quarter.tries === 15 && near(quarter.chance, reachFrom(0, 12, 15, 0.436, 0.05, false)), JSON.stringify(quarter));
check("skilling: done is done", skillingLiveChance({ ...progress, currentWorkValue: 1190 }, false, now).chance === 1);
const enh = skillingLiveChance({ successRate: 0.6, doubleProgressChance: 0, targetLevel: 5, currentEnhLevel: 3, actionTimeMs: 8000, actionCounter: 10, timeoutAt: now + 40000, targetWorkValue: 0 }, true, now);
check("skilling: enhancing from +3 to +5", enh.steps === 2 && enh.tries === 5 && near(enh.chance, reachFrom(3, 5, 5, 0.6, 0, true)), JSON.stringify(enh));
check("skilling: nothing to go on", skillingLiveChance(null, false, now) === null && skillingLiveChance({ ...progress, actionTimeMs: 0 }, false, now) === null);

// A fight: 40 s in, the monster at 30% of its HP, you at half.
const battle = { startedAt: now - 40000, monsters: [{ cHP: 300, mHP: 1000 }], me: { cHP: 500, mHP: 1000, cMP: 200, mMP: 800 } };
const from = fightFrom(battle, now);
check("fight: the state as shares and the time left", near(from.monsterHp, 0.3) && near(from.hp, 0.5) && near(from.mp, 0.25) && near(from.seconds, 80) && near(from.progress, 0.7) && near(from.elapsed, 40), JSON.stringify(from));
check("fight: nothing to go on", fightFrom({ ...battle, monsters: [] }, now) === null && fightFrom({ ...battle, me: null }, now) === null);
check("fight: simulate again once it moved", fightMoved(null, from) && !fightMoved(from, { ...from, seconds: 78 }) && fightMoved(from, { ...from, monsterHp: 0.26 }) && fightMoved(from, { ...from, hp: 0.4 }) && fightMoved(from, { ...from, seconds: 73 }));
check("fight: the outcomes as shares", JSON.stringify(fightChance({ attempts: 48, wins: 24, deaths: 12, timeouts: 12 })) === JSON.stringify({ chance: 0.5, deaths: 0.25, timeouts: 0.25, attempts: 48 }) && fightChance({ attempts: 0 }) === null);

console.log(failed ? `${failed} check(s) failed` : "All checks passed");
process.exit(failed ? 1 : 0);
