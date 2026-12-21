// Runs one solo simulation with the community engine and boils the result down
// to per-hour numbers. Used by the web worker (and by the Node tests).

import CombatSimulator from "../engine/combatSimulator";
import Player from "../engine/player";
import Zone from "../engine/zone";
import Labyrinth from "../engine/labyrinth";
import Monster from "../engine/monster";
import combatMonsterDetailMap from "../engine/data/combatMonsterDetailMap.json";
import { measured } from "./sim-telemetry.js";
import { mergeTelemetry } from "./triggers.js";

const ONE_HOUR = 3600e9;
const ROOM_LIMIT_NS = 120e9; // the game gives a Labyrinth combat room 2 minutes

// Seeded PRNG: every candidate in a comparison is simulated with the same seeds
// ("common random numbers"), which makes small differences between setups
// much less noisy than independent runs would be.
function mulberry32(seed) {
    let a = seed | 0;
    return function () {
        a = (a + 0x6d2b79f5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function perHour(map, hours) {
    const out = {};
    for (const [key, value] of Object.entries(map || {})) out[key] = value / hours;
    return out;
}

export async function runSim(job) {
    const nativeRandom = Math.random;
    Math.random = mulberry32(job.seed);
    try {
        const zone = new Zone(job.zoneHrid, job.tier);
        const player = Player.createFromDTO(structuredClone(job.player));
        player.zoneBuffs = zone.buffs || [];
        player.extraBuffs = job.extraBuffs || [];
        // job.task: { monsterHrid, damage } – a Task Board check with the task badge: more damage to that monster only.
        if (job.task) player.taskTarget = job.task;

        // job.partySize > 1: a party of that many copies of you (same gear, abilities, triggers).
        // The game gives each monster's XP and drops to the party in equal shares, so the XP is
        // player1's (the engine divides it) and the kills – what the loot is worked out from – your share.
        const size = Math.max(1, Math.floor(job.partySize || 1));
        const players = [player];
        for (let i = 2; i <= size; i++) {
            const mate = Player.createFromDTO({ ...structuredClone(job.player), hrid: "player" + i });
            mate.zoneBuffs = player.zoneBuffs;
            mate.extraBuffs = player.extraBuffs;
            players.push(mate);
        }
        // job.mates: the rest of a party that fights otherwise – [{ player, extraBuffs }] (a healer's
        // teammates). XP and loot are shared as above, among all of them.
        for (const mate of job.mates || []) {
            const unit = Player.createFromDTO({ ...structuredClone(mate.player), hrid: "player" + (players.length + 1) });
            unit.zoneBuffs = player.zoneBuffs;
            unit.extraBuffs = mate.extraBuffs || [];
            players.push(unit);
        }
        const simulator = new CombatSimulator(players, zone, null, {});
        const healing = job.mates?.length ? countHealing(simulator, player) : null;
        const simulate = () => simulator.simulate(job.hours * ONE_HOUR);
        const [result, telemetry] = job.telemetry ? await measured(simulator, player, simulate) : [await simulate(), null];
        const hours = result.simulatedTime / ONE_HOUR;

        const partySize = players.length;
        const kills = {};
        for (const [hrid, count] of Object.entries(result.deaths)) {
            if (!/^player\d+$/.test(hrid)) kills[hrid] = count / hours / partySize;
        }

        const xp = perHour(result.experienceGained.player1, hours);
        return {
            hours,
            xp,
            xpTotal: Object.values(xp).reduce((sum, value) => sum + value, 0),
            deaths: (result.deaths.player1 || 0) / hours,
            ...(partySize > 1 ? { partySize } : {}),
            ...(healing
                ? {
                      // What your heals and revives gave the party (HP that went in, not past full), the
                      // party's deaths and all its XP, an hour.
                      healing: healing.total / hours,
                      partyDeaths: players.reduce((sum, p) => sum + (result.deaths[p.hrid] || 0), 0) / hours,
                      partyXp: players.reduce((sum, p) => sum + Object.values(result.experienceGained[p.hrid] || {}).reduce((a, b) => a + b, 0), 0) / hours,
                  }
                : {}),
            encounters: result.encounters / hours,
            kills,
            consumables: perHour(result.consumablesUsed.player1, hours),
            manaUsed: perHour(result.manaUsed?.player1, hours),
            dropRateMultiplier: result.dropRateMultiplier.player1 ?? 1,
            rareFindMultiplier: result.rareFindMultiplier.player1 ?? 1,
            combatDropQuantity: result.combatDropQuantity.player1 ?? 0,
            ...(telemetry ? { telemetry: { ...telemetry, hours } } : {}),
        };
    } finally {
        Math.random = nativeRandom;
    }
}

// The HP that player's heal and revive abilities put into the rest of the party (simResult counts it
// per unit that got it; only what went in, not past full). Heals on yourself don't count: food covers those
// (and the advice shouldn't favour them). out.self has them apart: the game's trial Stats count
// healing on yourself too, so that's what to hold against them (2026-12-20: 42.5/s into the others
// and 54.3/s with yourself simulated, 52.3/s in the game).
function countHealing(simulator, player) {
    const out = { total: 0, self: 0 };
    const gainedSelf = () => Object.values(simulator.simResult.hitpointsGained?.[player.hrid] || {}).reduce((a, b) => a + b, 0);
    const gained = () => {
        let sum = 0;
        for (const [hrid, bySource] of Object.entries(simulator.simResult.hitpointsGained || {})) {
            if (!/^player\d+$/.test(hrid) || hrid === player.hrid) continue;
            for (const value of Object.values(bySource)) sum += value;
        }
        return sum;
    };
    for (const name of ["processAbilityHealEffect", "processAbilityReviveEffect"]) {
        const original = simulator[name].bind(simulator);
        simulator[name] = (source, ...rest) => {
            if (source !== player) return original(source, ...rest);
            const before = gained();
            const beforeSelf = gainedSelf();
            const value = original(source, ...rest);
            out.total += gained() - before;
            out.self += gainedSelf() - beforeSelf;
            return value;
        };
    }
    return out;
}

// ---------- labyrinth rooms ----------
// A combat room in the Labyrinth: one monster, scaled to the room level, a fresh
// start (full HP and mana, no cooldowns) and 2 minutes to win. Simulates room after
// room until job.attempts have ended and counts how each ended: the monster died
// (a win, with the seconds it took), you died, or the 2 minutes ran out.
export async function runLabyrinthSim(job) {
    const nativeRandom = Math.random;
    Math.random = mulberry32(job.seed);
    try {
        const room = new Labyrinth(job.monsterHrid, job.roomLevel, []);
        const player = Player.createFromDTO(structuredClone(job.player));
        player.zoneBuffs = [];
        player.extraBuffs = job.extraBuffs || [];
        const simulator = new CombatSimulator([player], null, room, {});

        const out = { attempts: 0, wins: 0, deaths: 0, timeouts: 0, winSeconds: [] };
        let open = null; // the room under way: when it started and the death counts then
        const settle = () => {
            if (!open) return;
            const deaths = simulator.simResult.deaths;
            if ((deaths[job.monsterHrid] || 0) > open.kills) {
                out.wins++;
                out.winSeconds.push((simulator.simulationTime - open.start) / 1e9);
            } else if ((deaths.player1 || 0) > open.died) out.deaths++;
            else out.timeouts++;
            out.attempts++;
            open = null;
        };
        const nextMonster = room.getMonster.bind(room);
        room.getMonster = () => {
            settle();
            const deaths = simulator.simResult.deaths;
            open = { start: simulator.simulationTime, kills: deaths[job.monsterHrid] || 0, died: deaths.player1 || 0 };
            return nextMonster();
        };
        // Stop as soon as enough rooms have ended.
        const processEvent = simulator.processEvent.bind(simulator);
        simulator.processEvent = async (event) => {
            await processEvent(event);
            if (out.attempts >= job.attempts) simulator.simulationTime = Infinity;
        };
        let lastStart = 0;
        const simulate = async () => {
            await simulator.simulate((job.attempts + 1) * ROOM_LIMIT_NS);
            lastStart = open?.start ?? simulator.simulationTime;
        };
        // Measured (job.telemetry): what the trigger advice rests on, as in a zone (sim-telemetry.js).
        const [, telemetry] = job.telemetry ? await measured(simulator, player, simulate) : [await simulate(), null];
        out.winSeconds.sort((a, b) => a - b);
        const at = (q) => (out.winSeconds.length ? out.winSeconds[Math.min(out.winSeconds.length - 1, Math.floor(q * out.winSeconds.length))] : null);
        const { winSeconds, ...counts } = out;
        const hours = Number.isFinite(lastStart) ? lastStart / ONE_HOUR : 0;
        return { ...counts, medianWinSeconds: at(0.5), slowWinSeconds: at(0.9), ...(telemetry ? { telemetry: { ...telemetry, maxEnemies: Math.max(1, telemetry.maxEnemies), hours } } : {}) }; // a room holds one monster
    } finally {
        Math.random = nativeRandom;
    }
}

// ---------- a Labyrinth fight under way ----------
// The rest of a Labyrinth combat room from where it stands: the monster with the share of its
// HP it has left, you with yours (HP and MP), and the seconds left of the room's 2 minutes.
// Simulated job.attempts times (a fresh fight each, the same start); counts how they end.
// Your abilities are as the game has them (abilityReadyIn: the seconds until each is ready again;
// one not named is ready). job.from: { monsterHp, hp, mp } (shares 0–1), seconds (left), abilityReadyIn?
class RoomFrom {
    constructor(hrid, level, from, budgetNs) {
        this.hrid = hrid;
        this.level = level;
        this.from = from;
        this.budgetNs = budgetNs;
        this.attemptCount = 0;
        this.players = [];
        this.ended = false;
    }
    getMonster() {
        this.attemptCount++;
        if (this.attemptCount > 1) this.ended = true;
        const monster = new Monster(this.hrid, 0, this.level);
        const share = (x) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 1));
        const reset = monster.reset.bind(monster);
        monster.reset = (t) => {
            reset(t);
            monster.combatDetails.currentHitpoints = Math.max(1, Math.round(share(this.from.monsterHp) * monster.combatDetails.maxHitpoints));
        };
        // The players were reset to full just before (CombatStart): now as they stand.
        if (this.attemptCount === 1) {
            for (const p of this.players) {
                p.combatDetails.currentHitpoints = Math.max(1, Math.round(share(this.from.hp) * p.combatDetails.maxHitpoints));
                p.combatDetails.currentManapoints = Math.round(share(this.from.mp) * p.combatDetails.maxManapoints);
            }
        }
        return [monster];
    }
    updateEnconterStartTime(t) {
        this.start = t;
        // The fight as it stands: your abilities still cooling down (each used so it is ready then).
        const readyIn = this.from.abilityReadyIn;
        if (this.attemptCount !== 1 || !readyIn) return;
        for (const p of this.players) {
            const haste = p.combatDetails.combatStats.abilityHaste || 0;
            for (const ability of p.abilities || []) {
                const seconds = ability ? Number(readyIn[ability.hrid]) : 0;
                if (!(seconds > 0)) continue;
                const cooldown = haste > 0 ? (ability.cooldownDuration * 100) / (100 + haste) : ability.cooldownDuration;
                ability.lastUsed = t + seconds * 1e9 - cooldown;
            }
        }
    }
    checkTimeout(t) {
        return t - this.start > this.budgetNs;
    }
}

export async function runLabyrinthFrom(job) {
    const nativeRandom = Math.random;
    Math.random = mulberry32(job.seed);
    try {
        const out = { attempts: 0, wins: 0, deaths: 0, timeouts: 0 };
        const budgetNs = Math.max(0, job.from.seconds) * 1e9;
        for (let i = 0; i < job.attempts; i++) {
            const room = new RoomFrom(job.monsterHrid, job.roomLevel, job.from, budgetNs);
            const player = Player.createFromDTO(structuredClone(job.player));
            player.zoneBuffs = [];
            player.extraBuffs = job.extraBuffs || [];
            const simulator = new CombatSimulator([player], null, room, {});
            room.players = simulator.players;
            const processEvent = simulator.processEvent.bind(simulator);
            simulator.processEvent = async (event) => {
                if (room.ended) return;
                await processEvent(event);
                if (room.ended) simulator.simulationTime = Infinity;
            };
            await simulator.simulate(budgetNs + 10e9);
            const deaths = simulator.simResult.deaths;
            if ((deaths[job.monsterHrid] || 0) > 0) out.wins++;
            else if ((deaths.player1 || 0) > 0) out.deaths++;
            else out.timeouts++;
            out.attempts++;
        }
        return out;
    } finally {
        Math.random = nativeRandom;
    }
}

// ---------- guild trials ----------
// A combat trial run as the game fights it: tier after tier from level 100 (10 levels a tier, up to
// 300), each one fight from full HP and MP against the trial's monsters scaled to the tier like
// Labyrinth monsters (their stats are for level 100), until the party falls or the hour is used.
// Every participant makes the monsters 1 % tougher (HP), 2 % faster (attack and cast) and +2 ability
// haste; no food or drinks, +3 % HP and MP regen instead. job.trial: { monsters, participants,
// seconds? }, job.player (you) and job.mates [{ player, extraBuffs }] (the rest of the party).
// Returns the tiers cleared, the last one's progress (the share of its monsters' HP taken), the
// points, the HP your heals put into the others, and – for the advisor's other sums – zeros.
const TRIAL_SECONDS = 3600;
const TRIAL_MAX_TIER = 21;
const TRIAL_REGEN = ["hp_regen", "mp_regen"].map((t) => ({ uniqueHrid: "/buff_uniques/guild_trial_" + t, typeHrid: "/buff_types/" + t, ratioBoost: 0, ratioBoostLevelBonus: 0, flatBoost: 0.03, flatBoostLevelBonus: 0, startTime: "0001-01-01T00:00:00Z", duration: 0 }));

function trialMonsters(hrids, participants) {
    return hrids.map((hrid, i) => {
        const key = `${hrid}#trial${participants}#${i}`;
        if (!combatMonsterDetailMap[key]) {
            const m = structuredClone(combatMonsterDetailMap[hrid]);
            if (!m) throw new Error("No trial monster " + hrid);
            const s = m.combatDetails.combatStats;
            s.maxHitpointsRatio = (1 + (s.maxHitpointsRatio || 0)) * (1 + 0.01 * participants) - 1;
            s.attackSpeed = (s.attackSpeed || 0) + 0.02 * participants;
            s.castSpeed = (s.castSpeed || 0) + 0.02 * participants;
            s.abilityHaste = (s.abilityHaste || 0) + 2 * participants;
            m.hrid = key;
            m.dropTable = [];
            m.rareDropTable = [];
            combatMonsterDetailMap[key] = m;
        }
        return key;
    });
}

class TrialRoom {
    constructor(monsters, level, budgetNs) {
        this.monsters = monsters;
        this.level = level;
        this.budgetNs = budgetNs;
        this.attemptCount = 0;
    }
    getMonster() {
        this.attemptCount++;
        return this.monsters.map((hrid) => new Monster(hrid, 0, this.level));
    }
    updateEnconterStartTime(t) {
        this.start = t;
    }
    checkTimeout(t) {
        return t - this.start > this.budgetNs;
    }
}

const noConsumables = (dto) => ({ ...structuredClone(dto), food: (dto.food || []).map(() => null), drinks: (dto.drinks || []).map(() => null) });

async function trialFight(job, monsters, level, budgetNs, wantTelemetry) {
    const unit = (dto, hrid, extra) => {
        const p = Player.createFromDTO({ ...noConsumables(dto), hrid });
        p.zoneBuffs = [];
        p.extraBuffs = [...(extra || []), ...TRIAL_REGEN];
        return p;
    };
    const you = unit(job.player, "player1", job.extraBuffs);
    const players = [you, ...(job.mates || []).map((m, i) => unit(m.player, "player" + (i + 2), m.extraBuffs))];
    const room = new TrialRoom(monsters, level, budgetNs);
    const simulator = new CombatSimulator(players, null, room, {});
    const healing = countHealing(simulator, you);
    let enemies = null;
    let end = null;
    let hpAtEnd = null;
    const next = room.getMonster.bind(room);
    room.getMonster = () => {
        if (enemies) {
            // The fight is over (won, lost or out of time): what the monsters had left, then stop.
            end = simulator.simulationTime;
            hpAtEnd = enemies.map((m) => Math.max(0, m.combatDetails.currentHitpoints));
            simulator.simulationTime = Infinity;
            return monsters.map((h) => new Monster(h, 0, level));
        }
        enemies = next();
        return enemies;
    };
    const processEvent = simulator.processEvent.bind(simulator);
    simulator.processEvent = async (event) => {
        if (end !== null) return;
        await processEvent(event);
        if (end !== null) simulator.simulationTime = Infinity;
    };
    const simulate = () => simulator.simulate(budgetNs + 10e9);
    const [, telemetry] = wantTelemetry ? await measured(simulator, you, simulate) : [await simulate(), null];
    const left = (hpAtEnd || enemies.map((m) => Math.max(0, m.combatDetails.currentHitpoints))).reduce((a, b) => a + b, 0);
    const max = enemies.reduce((a, m) => a + m.combatDetails.maxHitpoints, 0);
    const seconds = (end ?? budgetNs) / 1e9;
    const deaths = players.reduce((sum, p) => sum + (simulator.simResult.deaths[p.hrid] || 0), 0);
    return { won: left <= 0, progress: max > 0 ? 1 - left / max : 0, seconds, healing: healing.total, selfHealing: healing.self, deaths, youDied: (simulator.simResult.deaths.player1 || 0) > 0, telemetry: telemetry ? { ...telemetry, hours: seconds / 3600 } : null };
}

// A trial run ends at the party's first wipe (a minute or two), so one run says little: a run is
// the mean of job.trial.repeats attempts, each with its own seed (healing/s = all healing / all seconds).
export async function runTrialSim(job) {
    const repeats = Math.max(1, Math.round(job.trial?.repeats || 1));
    if (repeats === 1) return runTrialOnce(job);
    const runs = [];
    for (let i = 0; i < repeats; i++) runs.push(await runTrialOnce({ ...job, trial: { ...job.trial, repeats: 1 }, seed: (job.seed >>> 0) * 31 + 977 * i + 1 }));
    const mean = (f) => runs.reduce((a, r) => a + f(r), 0) / runs.length;
    const out = { ...runs[0] };
    out.trial = Object.fromEntries(Object.keys(runs[0].trial).map((k) => [k, mean((r) => r.trial[k] || 0)]));
    out.trial.hps = out.trial.seconds > 0 ? out.trial.healing / out.trial.seconds : 0;
    out.trial.selfHps = out.trial.seconds > 0 ? out.trial.selfHealing / out.trial.seconds : 0;
    out.trial.repeats = repeats;
    for (const k of ["hours", "deaths", "healing"]) out[k] = mean((r) => r[k] || 0);
    if (job.telemetry) out.telemetry = mergeTelemetry(runs.map((r) => r.telemetry).filter(Boolean));
    return out;
}

async function runTrialOnce(job) {
    const nativeRandom = Math.random;
    Math.random = mulberry32(job.seed);
    try {
        const participants = job.trial.participants || 1 + (job.mates || []).length;
        const monsters = trialMonsters(job.trial.monsters, participants);
        let left = (job.trial.seconds || TRIAL_SECONDS) * 1e9;
        let tier = 1;
        let last = null;
        let healing = 0;
        let selfHealing = 0;
        let deaths = 0;
        let fights = 0;
        let youDied = 0;
        const telemetry = [];
        while (tier <= TRIAL_MAX_TIER && left > 0) {
            last = await trialFight(job, monsters, 100 + 10 * (tier - 1), left, job.telemetry);
            fights++;
            left -= last.seconds * 1e9;
            healing += last.healing;
            selfHealing += last.selfHealing || 0;
            deaths += last.deaths;
            youDied += last.youDied ? 1 : 0;
            if (last.telemetry) telemetry.push(last.telemetry);
            if (!last.won) break;
            tier++;
        }
        const cleared = tier - 1;
        const progress = last && !last.won ? last.progress : 0;
        const points = (cleared > 0 ? 400 + 200 * (cleared - 1) : 0) + 0.5 * progress * (cleared > 0 ? 200 : 400);
        const seconds = (job.trial.seconds || TRIAL_SECONDS) - left / 1e9;
        return {
            trial: { cleared, progress, score: cleared + progress, points, seconds, fights, healing, hps: seconds > 0 ? healing / seconds : 0, selfHealing, selfHps: seconds > 0 ? selfHealing / seconds : 0, deaths, youDied: youDied / Math.max(1, fights) },
            // As a zone run for the advisor's other sums: per fight, no XP or loot.
            hours: seconds / 3600,
            xp: {},
            xpTotal: 0,
            deaths: youDied / Math.max(1, fights),
            encounters: 0,
            kills: {},
            consumables: {},
            manaUsed: {},
            dropRateMultiplier: 1,
            rareFindMultiplier: 1,
            combatDropQuantity: 0,
            healing,
            ...(job.telemetry ? { telemetry: mergeTelemetry(telemetry) } : {}),
        };
    } finally {
        Math.random = nativeRandom;
    }
}
