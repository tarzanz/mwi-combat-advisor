// 🧭 The chance to clear the Labyrinth room you are in, live, on a line under the game's
// progress bar at the top of the page – so a room going badly can be left and tried afresh.
// A skilling room's is worked out exactly from the state the game sends after every action;
// a combat room's is simulated from where the fight stands (the monster's HP, yours, the
// time left) with the loadout the automation puts on for the monster, a few dozen fights
// each time the fight has moved on. Beside it, when a fresh try does better a second than
// carrying on: "a fresh try N%" (the room from the start, as the map's mark has it).

import { onRawMessage, state } from "./game-state.js";
import { winAt } from "./labyrinth.js";
import { lastLabyrinthCheck } from "./labyrinth-marks.js";
import { ROOM_MS, createTryLog, fightChance, fightFrom, fightMoved, reachFrom, skillingLiveChance } from "./labyrinth-live.js";

const CURRENT = '[class*="Header_currentAction"]';
const ROW = '[class*="Header_progressBarAndButton"]';
const BAR = '[class*="ProgressBar_progressBar"]';
const LINE = "mwia-laby-live";
const TICK_MS = 1000;
const SIM_ATTEMPTS = 48;
// The walk to the next try of the room.
const TRAVEL_S = 1;
const TYPES = /"type":"(labyrinth_room_progress|new_battle|battle_updated)"/;

const L = { deps: null, tries: createTryLog(), progress: null, battle: null, sim: null, fresh: null, simFor: null, running: false, seed: 1, timer: null };
const pct = (x) => `${Math.round(100 * x)}%`;

const inLabyrinth = () => !!state.labyrinth?.isActive && /labyrinth/.test(state.character?.characterActions?.find((a) => !a.isDone)?.actionHrid || "");

// The room you are in: the first of the path (as the game's getCurrentRoom).
export function currentRoom(lab = state.labyrinth) {
    if (!lab?.isActive) return null;
    let path = lab.pathData;
    try {
        if (typeof path === "string") path = JSON.parse(path);
    } catch {
        return null;
    }
    const at = Array.isArray(path) ? path[0] : null;
    const room = at ? lab.roomData?.[at.y]?.[at.x] : null;
    if (!room || room.isCleared || !(room.monsterHrid || room.skillHrid)) return null;
    return { ...room, x: at.x, y: at.y, key: `${lab.startedAt}|${lab.currentFloor}|${at.x},${at.y}` };
}

// What the game said of each try of a room and the chance as it went, for the attempt log
// (by run, floor and cell; the try by the room's fails before it – labyrinth-live.js createTryLog).
const factKey = (lab, row, col) => `${lab?.startedAt}|${lab?.currentFloor}|${col},${row}`;
export function liveFacts(lab, row, col, attempt) {
    return L.tries.forAttempt(factKey(lab, row, col), attempt?.outcome, attempt?.fails);
}
const r3 = (x) => (Number.isFinite(Number(x)) ? Math.round(1000 * Number(x)) / 1000 : null);

function onRaw(raw) {
    const type = TYPES.exec(raw.slice(0, 80))?.[1];
    if (!type) return;
    if (type === "battle_updated" && !L.battle) return;
    let msg;
    try {
        msg = JSON.parse(raw);
    } catch {
        return;
    }
    if (type === "labyrinth_room_progress") {
        L.progress = { ...msg, at: Date.now(), roomKey: currentRoom()?.key ?? null };
        const room = currentRoom();
        const tryId = msg.timeoutAt ?? null;
        if (room) L.tries.facts(room.key, tryId, room.failCount, { successRate: r3(msg.successRate), work: msg.progressPerAction ?? null, double: r3(msg.doubleProgressChance), actionMs: msg.actionTimeMs ?? null, target: msg.targetWorkValue ?? null, done: msg.currentWorkValue ?? null, enh: msg.currentEnhLevel ?? null, actions: msg.actionCounter ?? null });
        if (room?.skillHrid) {
            const live = skillingLiveChance(msg, room.skillHrid.endsWith("/enhancing"));
            if (live) L.tries.point(room.key, tryId, room.failCount, { a: msg.actionCounter ?? null, c: r3(live.chance) });
        }
        L.battle = null;
    } else if (type === "new_battle") {
        L.battle = null;
        if (!inLabyrinth()) return;
        const myId = state.character?.character?.id;
        const players = msg.players || [];
        const me = Math.max(0, players.findIndex((p) => p?.character?.id === myId));
        const unit = (u) => ({ cHP: u?.currentHitpoints ?? u?.combatDetails?.currentHitpoints, mHP: u?.maxHitpoints ?? u?.combatDetails?.maxHitpoints, cMP: u?.currentManapoints ?? u?.combatDetails?.currentManapoints, mMP: u?.maxManapoints ?? u?.combatDetails?.maxManapoints });
        const room = currentRoom();
        L.battle = { id: msg.battleId, at: Date.now(), roomKey: room?.key ?? null, startFails: room?.failCount ?? 0, startedAt: Date.parse(msg.combatStartTime) || Date.now(), meIndex: me, me: unit(players[me]), monsters: (msg.monsters || []).map(unit) };
        L.progress = null;
        L.sim = null;
        L.simFor = null;
    } else if (type === "battle_updated" && msg.battleId === L.battle.id) {
        const take = (unit, u) => {
            for (const k of ["cHP", "mHP", "cMP", "mMP"]) if (Number.isFinite(u?.[k])) unit[k] = u[k];
        };
        for (const [i, u] of Object.entries(msg.pMap || {})) if (Number(i) === L.battle.meIndex) take(L.battle.me, u);
        for (const [i, u] of Object.entries(msg.mMap || {})) if (L.battle.monsters[i]) take(L.battle.monsters[i], u);
        const from = fightFrom(L.battle);
        if (from && L.battle.roomKey) L.tries.facts(L.battle.roomKey, L.battle.id, L.battle.startFails, { seconds: Math.round(from.elapsed), progress: r3(from.progress), hp: r3(from.hp) });
    }
    tick();
}

// What was kept is for the room it came in (or, a moment after, the room the path then shows:
// the game's room update may follow the fight's first message).
const ADOPT_MS = 4000;
function forRoom(kept, room, now) {
    if (!kept) return false;
    if (kept.roomKey === room.key) return true;
    if (now - kept.at > ADOPT_MS) return false;
    kept.roomKey = room.key;
    kept.startFails = room.failCount ?? 0;
    return true;
}

// The line: put after the game's progress bar row (in the header's current-action box).
function put(html, kind, title) {
    const box = document.querySelector(CURRENT);
    let el = document.querySelector(`.${LINE}`);
    if (!html || !box) {
        el?.remove();
        return;
    }
    const row = box.querySelector(ROW) || box.querySelector(BAR);
    if (!row) return;
    if (!el || el.previousElementSibling !== row) {
        el?.remove();
        el = document.createElement("div");
        row.insertAdjacentElement("afterend", el);
    }
    const cls = `${LINE} mwia-laby-${kind}`;
    if (el.className !== cls) el.className = cls;
    if (el.dataset.html !== html) el.innerHTML = el.dataset.html = html;
    if (el.title !== title) el.title = title;
}

const kindOf = (chance, better) => (better ? "bad" : chance >= 0.9 ? "ok" : chance >= 0.5 ? "warn" : "bad");
// Carrying on clears `chance` in the seconds left; a fresh try clears `fresh` in a whole room (and the walk).
// margin: a simulated chance must fall clearly behind (its noise is a few %).
const freshBetter = (chance, secondsLeft, fresh, margin = 1) => fresh > 0 && chance / Math.max(1, secondsLeft) < (margin * fresh) / (ROOM_MS / 1000 + TRAVEL_S);
const COMBAT_MARGIN = 0.8;

function skillingLine(room, now) {
    const p = L.progress;
    if (!forRoom(p, room, now) || (Date.parse(p.timeoutAt) || 0) < now - 1500) return null;
    const enhancing = room.skillHrid.endsWith("/enhancing");
    const live = skillingLiveChance(p, enhancing, now);
    if (!live) return null;
    // The room from the start with the same rates.
    const all = Math.floor(ROOM_MS / Number(p.actionTimeMs) + 0.05);
    const fresh = enhancing && !(Number(p.targetWorkValue) > 0)
        ? reachFrom(0, Number(p.targetLevel) || 5, all, live.success, live.double, true)
        : reachFrom(0, Math.ceil(Number(p.targetWorkValue) / Number(p.progressPerAction) - 1e-9), all, live.success, live.double, false);
    const secondsLeft = ((Date.parse(p.timeoutAt) || now) - now) / 1000;
    const better = live.chance < 0.999 && freshBetter(live.chance, secondsLeft, fresh);
    const need = enhancing && !(Number(p.targetWorkValue) > 0) ? `+${live.steps} more` : `${live.steps} success${live.steps === 1 ? "" : "es"}`;
    const html = `🧭 <b>${pct(live.chance)}</b> to clear <span class="mwia-dim">· ${need} in ${live.tries} action${live.tries === 1 ? "" : "s"}</span>${better ? ` · ↻ a fresh try ${pct(fresh)}` : ""}`;
    const title = `MWI Advisor: ${pct(live.chance)} to clear this room from here – ${need} in the ${live.tries} actions left, ${pct(live.success)} a success${live.double ? `, ${pct(live.double)} double` : ""} (the game's own numbers). A fresh try: ${pct(fresh)}.${better ? " Starting over clears it sooner on average than carrying on." : ""}`;
    return { html, kind: kindOf(live.chance, better), title };
}

function combatLine(room, now) {
    const b = L.battle;
    if (!forRoom(b, room, now)) return null;
    const from = fightFrom(b, now);
    // Over: won, lost or out of time.
    if (!from || from.seconds < -2 || from.monsterHp <= 0 || from.hp <= 0) return null;
    // A fresh try: simulated with the same loadout once a fight (until then, the last check's).
    const curve = lastLabyrinthCheck()?.monsters?.find((m) => m.hrid === room.monsterHrid)?.curve;
    const checked = curve ? winAt(curve, room.recommendedLevel) ?? null : null;
    const fresh = L.fresh?.key === freshKey(room) ? L.fresh.chance : checked;
    if (L.deps && !L.running && from.seconds > 1 && fightMoved(L.simFor, from)) simulate(room, from);
    const got = L.sim ? fightChance(L.sim) : null;
    const progress = `${pct(from.progress)} done, ${Math.max(0, Math.round(from.seconds))} s left`;
    if (!got) {
        if (checked === null) return { html: `🧭 <span class="mwia-dim">working out the chance…</span>`, kind: "warn", title: "MWI Advisor: simulating the rest of this fight" };
        return { html: `🧭 ~<b>${pct(checked)}</b> to win <span class="mwia-dim">· from the start</span>`, kind: kindOf(checked, false), title: `MWI Advisor: ${pct(checked)} of the rooms won at this level (the last Check the rooms); the fight as it stands is being simulated` };
    }
    // The chance moves on a little since the simulation: it was for L.simFor.seconds left.
    const better = fresh !== null && got.chance < 0.999 && freshBetter(got.chance, from.seconds, fresh, COMBAT_MARGIN);
    const lose = got.deaths >= got.timeouts ? `you die in ${pct(got.deaths)}` : `time runs out in ${pct(got.timeouts)}`;
    const html = `🧭 <b>${pct(got.chance)}</b> to win <span class="mwia-dim">· ${lose}</span>${better ? ` · ↻ a fresh try ${pct(fresh)}` : ""}`;
    const title = `MWI Advisor: ${pct(got.chance)} of ${got.attempts} fights simulated from here won (${progress}; the monster ${pct(L.simFor.monsterHp)} HP, you ${pct(L.simFor.hp)} HP, ${pct(L.simFor.mp)} MP) with ${L.sim.fighter || "your loadout"}; you die in ${pct(got.deaths)}, time runs out in ${pct(got.timeouts)}. Your abilities are taken as ready (a little hopeful).${fresh !== null ? ` A fresh try: ${pct(fresh)}.` : ""}${better ? " Starting over wins sooner on average than carrying on." : ""}`;
    return { html, kind: kindOf(got.chance, better), title };
}

// Once a room (its retries share it).
const freshKey = (room) => `${room.key}|${room.monsterHrid}|${room.recommendedLevel}`;

async function simulate(room, from) {
    const deps = L.deps;
    const battle = L.battle;
    L.running = true;
    L.simFor = from;
    try {
        const fighter = await deps.fighter(room.monsterHrid);
        if (!fighter || L.battle !== battle) return;
        const job = { player: fighter.player, extraBuffs: fighter.extraBuffs, monsterHrid: room.monsterHrid, roomLevel: room.recommendedLevel, from: { monsterHp: from.monsterHp, hp: from.hp, mp: from.mp, seconds: from.seconds }, attempts: SIM_ATTEMPTS, seed: (L.seed = (L.seed * 48271) % 2147483647 || 1) };
        const result = await deps.simulate(job);
        if (L.battle !== battle) return;
        L.sim = { ...result, fighter: fighter.name };
        // The chance as it went, for the attempt log: when in the fight, the monster's HP and yours.
        const got = fightChance(result);
        if (got) L.tries.point(battle.roomKey, battle.id, battle.startFails, { s: Math.round(ROOM_MS / 1000 - from.seconds), c: r3(got.chance), m: r3(from.monsterHp), hp: r3(from.hp) });
        tick();
        // The room from the start with the same loadout, once (for "a fresh try").
        const key = freshKey(room);
        if (L.fresh?.key !== key) {
            const start = await deps.simulate({ ...job, from: { monsterHp: 1, hp: 1, mp: 1, seconds: ROOM_MS / 1000 }, seed: job.seed + 1 });
            L.fresh = { key, chance: fightChance(start)?.chance ?? null };
        }
        if (L.fresh?.key === key && L.fresh.chance !== null) L.tries.facts(battle.roomKey, battle.id, battle.startFails, { fresh: r3(L.fresh.chance) });
    } catch (error) {
        console.warn("[MWI Advisor] live Labyrinth chance", error);
    } finally {
        L.running = false;
    }
    tick();
}

function tick() {
    try {
        if (!inLabyrinth()) return put("");
        const room = currentRoom();
        if (!room) return put("");
        const now = Date.now();
        const line = room.skillHrid ? skillingLine(room, now) : combatLine(room, now);
        if (!line) return put("");
        put(line.html, line.kind, line.title);
    } catch (error) {
        console.warn("[MWI Advisor] live Labyrinth chance", error);
    }
}

// deps: fighter(monsterHrid) -> Promise<{ player, extraBuffs, name } | null> (the loadout the automation
// puts on for the monster, with the run's crates); simulate(job) -> Promise<{ attempts, wins, deaths, timeouts }>.
export function startLabyrinthLive(deps) {
    if (L.timer) return;
    L.deps = deps;
    onRawMessage(onRaw);
    L.timer = setInterval(() => {
        if (!document.hidden) tick();
    }, TICK_MS);
}
