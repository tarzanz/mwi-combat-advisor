// The chance to clear the Labyrinth room you are in, as it stands – for the line under the
// game's progress bar. Pure; the browser parts are in labyrinth-live-ui.js.
//
// A skilling room: the game sends its state after every action (labyrinth_room_progress):
// the success rate, the work a success adds (×2 with the double-progress chance), the work
// done and needed – or for Enhancing the level reached and the target (a failure takes one
// back) – the action's time, the actions done and when the room times out. From that the
// chance is worked out exactly: the room's 2 minutes hold floor(120 s / action time) actions.
// A combat room: simulated from where it stands (sim-core.js runLabyrinthFrom); here only
// what to simulate from and how to read the result.

export const ROOM_MS = 120000;
// An action that ends a blink after the 2 minutes still counts (as labyrinth-skilling.js).
const TRIES_SLACK = 0.05;

// The chance to get from `start` to `target` in `tries`, each try failing (no step, or one back
// with `fallBack`, not below 0), succeeding (one step) or succeeding twice over (two).
export function reachFrom(start, target, tries, success, double, fallBack) {
    if (start >= target) return 1;
    if (tries <= 0 || success <= 0) return 0;
    const n = target;
    let dist = new Float64Array(n + 1);
    dist[Math.max(0, start)] = 1;
    const q0 = 1 - success;
    const q1 = success * (1 - double);
    const q2 = success * double;
    for (let t = 0; t < tries; t++) {
        const next = new Float64Array(n + 1);
        next[n] = dist[n];
        for (let u = 0; u < n; u++) {
            const p = dist[u];
            if (!p) continue;
            next[fallBack ? Math.max(0, u - 1) : u] += p * q0;
            next[Math.min(n, u + 1)] += p * q1;
            next[Math.min(n, u + 2)] += p * q2;
        }
        dist = next;
    }
    return Math.min(1, Math.max(0, dist[n]));
}

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);
const timeOf = (x) => (typeof x === "number" ? x : Date.parse(x || "")) || null;

// The actions still to come before the room times out: the room's actions less those done
// (the room started 2 minutes before it times out), and never more than the clock allows.
export function actionsLeft(progress, now = Date.now()) {
    const ms = num(progress?.actionTimeMs);
    const end = timeOf(progress?.timeoutAt);
    if (!(ms > 0) || !end) return null;
    const total = Math.floor(ROOM_MS / ms + TRIES_SLACK);
    const byCount = total - num(progress.actionCounter);
    const byClock = Math.ceil((end - now) / ms + TRIES_SLACK);
    return Math.max(0, Math.min(byCount, byClock));
}

// progress: the game's labyrinth_room_progress message; enhancing: the room is Enhancing's.
// -> { chance, tries, steps (still needed), success, double } or null (not enough to go on)
export function skillingLiveChance(progress, enhancing, now = Date.now()) {
    if (!progress) return null;
    const tries = actionsLeft(progress, now);
    if (tries === null) return null;
    const success = Math.min(1, Math.max(0, num(progress.successRate)));
    const double = Math.min(1, Math.max(0, num(progress.doubleProgressChance)));
    const target = num(progress.targetWorkValue);
    if (enhancing && !(target > 0)) {
        const goal = num(progress.targetLevel) || 5;
        const at = Math.max(0, Math.min(goal, num(progress.currentEnhLevel)));
        return { chance: reachFrom(at, goal, tries, success, double, true), tries, steps: goal - at, success, double };
    }
    const per = num(progress.progressPerAction);
    if (!(target > 0) || !(per > 0)) return null;
    const steps = Math.max(0, Math.ceil((target - num(progress.currentWorkValue)) / per - 1e-9));
    return { chance: reachFrom(0, steps, tries, success, double, false), tries, steps, success, double };
}

// A fight's state from the game's battle messages: the monster's HP left, yours (HP, MP), as
// shares, and the seconds left of the room. battle: { startedAt (ms), monsters: [{ cHP, mHP }],
// me: { cHP, mHP, cMP, mMP } }.
export function fightFrom(battle, now = Date.now()) {
    if (!battle?.startedAt || !battle.monsters?.length || !battle.me) return null;
    let left = 0;
    let max = 0;
    for (const m of battle.monsters) {
        left += Math.max(0, num(m.cHP));
        max += num(m.mHP);
    }
    if (!(max > 0)) return null;
    const share = (c, m) => (num(m) > 0 ? Math.min(1, Math.max(0, num(c) / num(m))) : 1);
    const seconds = (battle.startedAt + ROOM_MS - now) / 1000;
    return { monsterHp: left / max, hp: share(battle.me.cHP, battle.me.mHP), mp: share(battle.me.cMP, battle.me.mMP), seconds, progress: 1 - left / max, elapsed: (now - battle.startedAt) / 1000 };
}

// Whether a new simulation is worth it: the state moved on enough since the last one.
export function fightMoved(last, now) {
    if (!last) return true;
    return Math.abs(now.monsterHp - last.monsterHp) >= 0.03 || Math.abs(now.hp - last.hp) >= 0.08 || last.seconds - now.seconds >= 6;
}

// The simulated outcomes -> { chance, deaths, timeouts } (shares of the attempts).
export function fightChance(result) {
    const n = num(result?.attempts);
    if (!n) return null;
    return { chance: num(result.wins) / n, deaths: num(result.deaths) / n, timeouts: num(result.timeouts) / n, attempts: n };
}

// The tries of the rooms, for the attempt log (labyrinth-log.js): what the game said of each try
// and the 🧭 chance as it went (a point a simulation or action: { s, c, ... }). A room's tries are
// told apart by an id (the battle's, or the skilling try's timeout) and numbered by the fails
// before them, so an attempt finds its own try even when the next one has begun: a loss with
// `fails` after it is try fails - 1, a win try fails.
export function createTryLog({ rooms: keptRooms = 12, tries: keptTries = 8, points = 60, maxAgeMs = 10 * 60 * 1000 } = {}) {
    const rooms = new Map();
    function tryFor(key, id, startFails, now) {
        if (!key || id === undefined || id === null) return null;
        const list = rooms.get(key) || [];
        let t = list.find((x) => x.id === id);
        if (!t) {
            const prev = list[list.length - 1];
            t = { id, n: prev ? prev.n + 1 : Math.max(0, Math.floor(num(startFails))), facts: {}, trace: [], at: now };
            list.push(t);
            if (list.length > keptTries) list.shift();
        }
        t.at = now;
        rooms.delete(key);
        rooms.set(key, list);
        while (rooms.size > keptRooms) rooms.delete(rooms.keys().next().value);
        return t;
    }
    return {
        // What is kept, to be put back after the page is loaded again (iPhone Safari reloads a tab it put away).
        snapshot: () => [...rooms.entries()],
        restore(saved) {
            if (!Array.isArray(saved)) return;
            for (const [key, list] of saved) if (typeof key === "string" && Array.isArray(list)) rooms.set(key, list.filter((t) => t && Number.isFinite(t.n) && Array.isArray(t.trace) && t.facts));
            while (rooms.size > keptRooms) rooms.delete(rooms.keys().next().value);
        },
        facts(key, id, startFails, facts, now = Date.now()) {
            const t = tryFor(key, id, startFails, now);
            if (t) Object.assign(t.facts, facts);
        },
        // A point of the chance; past `points` every other one goes (the first and the newest stay).
        point(key, id, startFails, p, now = Date.now()) {
            const t = tryFor(key, id, startFails, now);
            if (!t) return;
            t.trace.push(p);
            if (t.trace.length > points) t.trace = t.trace.filter((_, i, all) => i % 2 === 0 || i === all.length - 1);
        },
        forAttempt(key, outcome, fails, now = Date.now()) {
            const list = rooms.get(key);
            if (!list?.length) return null;
            const want = outcome === "loss" ? num(fails) - 1 : num(fails);
            // Another try's numbers would mislead: none rather than those.
            const t = outcome === "loss" || outcome === "win" ? list.find((x) => x.n === want) : list[list.length - 1];
            if (!t || now - t.at > maxAgeMs) return null;
            return { ...t.facts, try: t.n, ...(t.trace.length ? { trace: t.trace.slice() } : {}) };
        },
    };
}

// The game's clock: the server's time less this device's, from the game's pong (as the game's own
// updateTimeOffset). Room and fight times are the server's; a phone's clock may be seconds off.
export function clockOffset(serverTimestamp, receivedAt) {
    const t = timeOf(serverTimestamp);
    return t && Number.isFinite(receivedAt) ? t - receivedAt : 0;
}

// The seconds until each of your abilities is ready again: the game sends when each is available
// (availableTime, server time) in the fight's first message and after every use.
// abilities: { hrid: availableTime } -> { hrid: seconds } (those still cooling down only)
export function abilitiesReadyIn(abilities, serverNow) {
    const out = {};
    for (const [hrid, at] of Object.entries(abilities || {})) {
        const t = timeOf(at);
        if (t && t > serverNow) out[hrid] = Math.round((t - serverNow) / 100) / 10;
    }
    return out;
}

// A unit as the game shows it when you tap it in a fight (battle_unit_fetched): its level, its
// numbers and its combat stats (those not 0), to set against the simulator's own.
export function unitNumbers(unit) {
    const d = unit?.combatDetails;
    if (!d) return null;
    const nums = (o) => Object.fromEntries(Object.entries(o || {}).filter(([, v]) => typeof v === "number" && v !== 0).map(([k, v]) => [k, Math.round(v * 10000) / 10000]));
    // Its abilities and their levels (a Labyrinth monster's scale with the room's level).
    const abilities = (unit.combatAbilities || []).filter((a) => a?.abilityHrid).map((a) => `${a.abilityHrid.split("/").pop()}:${a.level ?? "?"}`);
    return { name: unit.name ?? null, isPlayer: !!unit.isPlayer, hrid: unit.hrid ?? null, details: nums(d), stats: nums(d.combatStats), ...(abilities.length ? { abilities } : {}) };
}

// A fight told from the game's battle messages, for the log (to set against the simulator's): the HP
// you lost and got back (each message's change – Insanity's cost counts as lost, regen as back), the
// monster's HP you took, what you and the monster began to cast (an ability being prepared: one cast),
// when the monster became enraged, and how often you were stunned, silenced or blinded.
export const newTally = () => ({ lost: 0, hitsTaken: 0, back: 0, ups: 0, dealt: 0, cast: {}, monsterCast: {}, enragedAt: null, stunned: 0, silenced: 0, blinded: 0 });
const FLAGS = { isStunned: "stunned", isSilenced: "silenced", isBlinded: "blinded" };
// tally: newTally(); who: "me" | "monster"; was: what this unit's last message said (kept here, starts {});
// u: the unit's part of battle_updated (cHP, abilityHrid, isEnraged, isStunned, …); seconds: into the fight.
export function tallyUnit(tally, who, was, u, seconds) {
    if (!u) return;
    if (Number.isFinite(u.cHP) && Number.isFinite(was.cHP)) {
        const change = u.cHP - was.cHP;
        if (who === "me" && change < 0) {
            tally.lost -= change;
            tally.hitsTaken++;
        } else if (who === "me" && change > 0) {
            tally.back += change;
            tally.ups++;
        } else if (who === "monster" && change < 0) tally.dealt -= change;
    }
    if (who === "me") for (const [flag, name] of Object.entries(FLAGS)) if (u[flag] && !was[flag]) tally[name]++;
    if (who === "monster" && u.isEnraged && tally.enragedAt === null) tally.enragedAt = Math.round(seconds);
    const ability = u.abilityHrid || "";
    if (ability && ability !== was.ability) {
        const casts = who === "me" ? tally.cast : tally.monsterCast;
        const key = ability.split("/").pop();
        casts[key] = (casts[key] || 0) + 1;
    }
    if (Number.isFinite(u.cHP)) was.cHP = u.cHP;
    was.ability = ability;
    for (const flag of Object.keys(FLAGS)) was[flag] = !!u[flag];
}
