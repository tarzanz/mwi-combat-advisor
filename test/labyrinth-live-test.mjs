// 🧭 The live chance in a Labyrinth room (labyrinth-live.js): a skilling room's worked out from
// the state the game sends after every action, a fight's state read from its battle messages.
import { ROOM_MS, abilitiesReadyIn, actionsLeft, clockOffset, createTryLog, fightChance, fightFrom, fightMoved, newTally, reachFrom, skillingLiveChance, tallyUnit, unitNumbers } from "../src/labyrinth-live.js";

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

// The tries of a room for the attempt log: the first lost (fails 1 after it), the next under way –
// the loss logged late still finds its own try, not the next one's numbers.
const log = createTryLog({ points: 6 });
log.facts("r", 7, 0, { seconds: 83, hp: 0 }, now);
for (let s = 10; s <= 80; s += 10) log.point("r", 7, 0, { s, c: s / 100 }, now);
log.facts("r", 8, 0, { seconds: 20, hp: 0.6 }, now); // the room's fails not yet updated: still try 1
log.point("r", 8, 0, { s: 5, c: 0.9 }, now);
const lost = log.forAttempt("r", "loss", 1, now);
check("tries: a loss finds its own try", lost?.try === 0 && lost.seconds === 83 && lost.hp === 0, JSON.stringify(lost));
check("tries: the trace thinned past its points, the first and the newest kept", lost.trace.length <= 6 && lost.trace[0].s === 10 && lost.trace[lost.trace.length - 1].s === 80, JSON.stringify(lost.trace));
const next = log.forAttempt("r", "win", 1, now);
check("tries: the next try is numbered after it", next?.try === 1 && next.seconds === 20 && next.trace.length === 1, JSON.stringify(next));
check("tries: none rather than another try's", log.forAttempt("r", "loss", 3, now) === null && log.forAttempt("other", "win", 0, now) === null);
check("tries: the first try seen numbered by the room's fails", (() => { const l = createTryLog(); l.facts("q", "t", 2, { a: 1 }, now); return l.forAttempt("q", "win", 2, now)?.try === 2; })());
check("tries: old ones forgotten", log.forAttempt("r", "win", 1, now + 11 * 60 * 1000) === null);

// Kept across a reload: what a tab saved is put back, and a loss still finds its own try.
const again = createTryLog();
again.restore(JSON.parse(JSON.stringify(log.snapshot())));
check("tries: put back after a reload", again.forAttempt("r", "loss", 1, now)?.seconds === 83 && again.forAttempt("r", "win", 1, now)?.try === 1);
check("tries: nothing odd put back", (() => { const l = createTryLog(); l.restore("x"); l.restore([[1, []], ["k", [{ n: "a" }]]]); return l.snapshot().length <= 1 && l.forAttempt("k", "win", 0, now) === null; })());

// The server's clock (the game's pong) and your abilities' cooldowns on it.
check("clock: the server 2.5 s ahead", clockOffset(new Date(now + 2500).toISOString(), now) === 2500 && clockOffset(null, now) === 0);
const ready = abilitiesReadyIn({ "/abilities/fireball": new Date(now + 4200).toISOString(), "/abilities/heal": new Date(now - 1000).toISOString(), "/abilities/ice_spear": null }, now);
check("abilities: only those still cooling down, in seconds", JSON.stringify(ready) === JSON.stringify({ "/abilities/fireball": 4.2 }), JSON.stringify(ready));
// A tapped unit: the game's numbers, zeros left out.
const u = unitNumbers({ name: "Giant Mantis", isPlayer: false, combatDetails: { combatLevel: 92.5, maxHitpoints: 5000, currentHitpoints: 0, combatStats: { hpRegenPer10: 0.01, armor: 31.25, evasion: 0, damageTaken: 0 } } });
check("a tapped unit's abilities and levels", JSON.stringify(unitNumbers({ combatDetails: {}, combatAbilities: [{ abilityHrid: "/abilities/maim", level: 48 }, null] }).abilities) === JSON.stringify(["maim:48"]));
check("a tapped unit's numbers", u.name === "Giant Mantis" && !u.isPlayer && u.details.maxHitpoints === 5000 && u.details.currentHitpoints === undefined && u.stats.hpRegenPer10 === 0.01 && u.stats.evasion === undefined && unitNumbers({}) === null, JSON.stringify(u));

// A fight told from the battle messages: HP lost and got back, casts, enrage, stuns.
const t = newTally();
const me = { cHP: 1000 };
const mon = { cHP: 3600 };
tallyUnit(t, "me", me, { cHP: 700, abilityHrid: "/abilities/insanity" }, 0.2);
tallyUnit(t, "me", me, { cHP: 700, abilityHrid: "/abilities/insanity" }, 0.4);
tallyUnit(t, "monster", mon, { cHP: 3400, abilityHrid: "/abilities/maim" }, 1);
tallyUnit(t, "me", me, { cHP: 600, abilityHrid: "", isStunned: true }, 2);
tallyUnit(t, "me", me, { cHP: 800, abilityHrid: "/abilities/heal", isStunned: true }, 3);
tallyUnit(t, "monster", mon, { cHP: 3400, abilityHrid: "", isEnraged: true }, 61.4);
tallyUnit(t, "monster", mon, { cHP: 3300, isEnraged: true }, 70);
check("tally: HP lost and back, casts once each, enraged at, stuns", t.lost === 400 && t.hitsTaken === 2 && t.back === 200 && t.ups === 1 && t.dealt === 300 && JSON.stringify(t.cast) === JSON.stringify({ insanity: 1, heal: 1 }) && t.monsterCast.maim === 1 && t.enragedAt === 61 && t.stunned === 1, JSON.stringify(t));

console.log(failed ? `${failed} check(s) failed` : "All checks passed");
process.exit(failed ? 1 : 0);
