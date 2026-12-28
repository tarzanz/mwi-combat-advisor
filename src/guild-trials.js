// Guild trials, worked out (pure): where your skilling sign-up gives the guild the most points, a
// live estimate of the running trial, and the cheapest way to each guild credit.
//
// The model, fitted on the first trial seen (2026-12-13, 4 skilling trials, 2–15 members):
// - The work a tier needs: 40 000 × (1 + 10 % a tier after the first) × (1 + 1 % a participant) –
//   exact for all four trials (totals within 0.2 %).
// - A member's chance an action counts: 0.7 × (1 − 1 % a level the tier is above theirs, or + 0.5 % a
//   level below, + Challenge Success), as in the Labyrinth's rooms. Before the patch of 2026-12-24 0.8
//   and no Challenge Success (82/76/68/…/20 % at Lv.100–180 for Foraging 105). Found from the trials of
//   2026-12-27: with 0.7 the same people kept their pace (×1.00 over 16), with 0.8 all were 13 % slower.
// - Points: 200 for the first tier, 100 for each further one, and up to 50 % of the unfinished
//   tier in proportion to its progress; the guild's Treasury adds 2 % a level.
// - A member's work a second at full success: level × (1 + efficiency), whole, × (1 + speed) ×
//   (1 + double progress) × one scale for every skill but Enhancing. Their gear, house room and
//   achievements, and the community's buffs (no teas); double progress is the gathering skills'
//   gathering quantity: gear + community + achievement = tarzwall's 0.3682 to the last digit. One scale
//   from the first two weeks gave the third week's work within 4 %. A member's own factor from a past
//   week takes what's left (clothes not seen).
// - Of a member whose gear isn't known: ~27 × (level/102)^1.6, the median's.

import { talismanStats } from "./talismans.js";

export const TRIAL_SECONDS = 3600;
export const BASE_WORK = 40000;
export const MAX_TIER = 21; // Lv.300

export const tierLevel = (tier) => 100 + 10 * (tier - 1);
export const tierWork = (tier, participants) => BASE_WORK * (1 + 0.1 * (tier - 1)) * (1 + 0.01 * participants);

export const BASE_SUCCESS = 0.7;
export const OLD_BASE_SUCCESS = 0.8; // before the patch of 2026-12-24
export function successChance(memberLevel, level, challenge = 0, base = BASE_SUCCESS) {
    const above = level - memberLevel;
    return Math.max(0.05, Math.min(0.95, base * (1 + (above >= 0 ? -0.01 : -0.005) * above + (challenge || 0))));
}
// Challenge Success of a member whose gear isn't known (the members' mean, 2026-12-27).
export const TYPICAL_CHALLENGE = 0.1;

// Work a second at full success for a member of that level (the median member).
export const medianRate = (level) => 27 * Math.pow(Math.max(1, level) / 102, 1.6);

// Work a second at full success per gearUnits (one action's base time, ~9.8 s): the trials of 2026-12-13,
// -20 and -27 gave 0.096–0.107 whatever the skill; Enhancing's actions are quicker (one trial seen).
export const DEFAULT_SCALE = 0.102;
export const SKILL_SCALE = { enhancing: 0.122 };
export const scaleOf = (skill) => SKILL_SCALE[skill] || DEFAULT_SCALE;

// Level × (1 + efficiency), whole, × (1 + speed) × (1 + double progress).
export const gearUnits = (level, gear) => Math.floor(Math.max(1, level) * (1 + (gear?.efficiency || 0)) + 1e-9) * (1 + (gear?.speed || 0)) * (1 + (gear?.double || 0));
export const gearRate = (level, gear, scale = DEFAULT_SCALE) => scale * gearUnits(level, gear);

const GATHERING = ["milking", "foraging", "woodcutting"];
// The buffs of the achievement tiers that are done, all of them.
function achievementBuffs(done, skill, data) {
    const all = Object.values(data?.achievementDetailMap || {});
    return Object.values(data?.achievementTierDetailMap || {})
        .filter((tier) => tier.buff && tier.usableInActionTypeMap?.["/action_types/" + skill])
        .filter((tier) => {
            const its = all.filter((a) => a.tierHrid === tier.hrid);
            return its.length > 0 && its.every((a) => done[a.hrid]);
        })
        .map((tier) => tier.buff);
}

// The efficiency, speed, Challenge Success and double progress equipment ({ slot: { hrid, enhancementLevel } }) and house rooms
// ({ roomHrid: level }) give in a skill – no teas, a trial takes none. data: the game's
// itemDetailMap, enhancementLevelTotalBonusMultiplierTable, houseRoomDetailMap and the achievements'.
// talismans: the ones in the belt's slots; achievements: { hrid: true }, a whole tier gives its buff;
// buffs: the skill's others (the community's, as the game lists them).
export function trialGear(equipment, houseRooms, skill, data, talismans = [], { achievements = null, buffs = [] } = {}) {
    const items = data?.itemDetailMap || {};
    const mult = data?.enhancementLevelTotalBonusMultiplierTable || [];
    let efficiency = 0;
    let speed = 0;
    let success = 0; // Challenge Success
    let double = 0; // double progress: Challenge Double Progress, and the gathering skills' gathering quantity
    const gathers = GATHERING.includes(skill);
    for (const it of Object.values(equipment || {})) {
        const detail = it?.hrid && items[it.hrid]?.equipmentDetail;
        if (!detail) continue;
        const stat = (key) => (detail.noncombatStats?.[key] || 0) + (detail.noncombatEnhancementBonuses?.[key] || 0) * (mult[it.enhancementLevel || 0] || 0);
        efficiency += stat(skill + "Efficiency") + stat("skillingEfficiency");
        speed += stat(skill + "Speed") + stat("skillingSpeed");
        success += stat(skill + "ChallengeSuccess") + stat("skillingChallengeSuccess");
        double += stat("skillingChallengeDoubleProgress") + (gathers ? stat("gatheringQuantity") : 0);
    }
    const talisman = talismanStats(talismans, equipment?.belt, data, "noncombat_stat");
    const more = (key) => talisman[key] || 0;
    efficiency += more(skill + "Efficiency") + more("skillingEfficiency");
    speed += more(skill + "Speed") + more("skillingSpeed");
    success += more("skillingChallengeSuccess");
    double += more("skillingChallengeDoubleProgress") + (gathers ? more("gatheringQuantity") : 0);
    const add = (typeHrid, v) => {
        if (typeHrid === "/buff_types/efficiency") efficiency += v;
        else if (typeHrid === "/buff_types/action_speed") speed += v;
        else if (typeHrid === "/buff_types/gathering" && gathers) double += v;
    };
    for (const [hrid, level] of Object.entries(houseRooms || {})) {
        const room = data?.houseRoomDetailMap?.[hrid];
        if (!(level > 0) || !room?.usableInActionTypeMap?.["/action_types/" + skill]) continue;
        for (const b of room.actionBuffs || []) add(b.typeHrid, (b.flatBoost || 0) + (b.flatBoostLevelBonus || 0) * (level - 1));
    }
    for (const b of buffs || []) add(b?.typeHrid, b?.flatBoost || 0);
    if (achievements) for (const b of achievementBuffs(achievements, skill, data)) add(b.typeHrid, b.flatBoost || 0);
    return { efficiency, speed, success, double };
}

// The skilling base points for tiers cleared, plus the unfinished one's share.
export function skillingPoints(cleared, progress = 0) {
    const whole = cleared > 0 ? 200 + 100 * (cleared - 1) : 0;
    const next = cleared > 0 ? 100 : 200;
    return whole + (cleared < MAX_TIER ? 0.5 * Math.max(0, Math.min(1, progress)) * next : 0);
}

// One trial run: members [{ level, rate, success }] (rate: work a second at full success; success: their Challenge Success), from a tier with
// some work done, for the seconds left. Returns { cleared, progress, points, tierEnds: [seconds] }.
export function runTrial(members, { seconds = TRIAL_SECONDS, tier = 1, work = 0, step = 5, participants = members.length } = {}) {
    let t = 0;
    const tierEnds = [];
    while (t < seconds && tier <= MAX_TIER) {
        const level = tierLevel(tier);
        const pace = members.reduce((sum, m) => sum + m.rate * successChance(m.level, level, m.success), 0);
        const need = tierWork(tier, participants) - work;
        if (pace <= 0) break;
        const dt = Math.min(step, seconds - t);
        if (pace * dt >= need) {
            t += need / pace;
            tierEnds.push(t);
            tier += 1;
            work = 0;
        } else {
            work += pace * dt;
            t += dt;
        }
    }
    const cleared = tier - 1;
    const progress = tier <= MAX_TIER ? work / tierWork(tier, participants) : 0;
    return { cleared, progress, points: skillingPoints(cleared, progress), tierEnds };
}

// A member as the model takes them: their own factor from a past trial in that skill, else the median.
export function memberRate(level, factor = 1) {
    return medianRate(level) * (factor > 0 ? factor : 1);
}

// Where you add the most: for each skilling trial this week, the guild's points with its sign-ups as
// they are and with you in it (out of the one you are in now). trials: [{ hrid, skill, members: [{ id,
// level, rate }], cap }]; you: { id, rates: { skill: { level, rate } } }. The best is the one where the
// guild's total over all trials is highest. Returns [{ hrid, skill, without, with, gain, full, mine }].
export function signupAdvice(trials, you) {
    const others = (t) => t.members.filter((m) => String(m.id) !== String(you.id));
    const base = new Map(trials.map((t) => [t.hrid, runTrial(others(t)).points]));
    const totalBase = [...base.values()].reduce((a, b) => a + b, 0);
    return trials
        .map((t) => {
            const me = you.rates[t.skill];
            const mine = t.members.some((m) => String(m.id) === String(you.id));
            const full = !mine && t.cap > 0 && t.members.length >= t.cap;
            if (!me) return { hrid: t.hrid, skill: t.skill, without: base.get(t.hrid), with: null, gain: null, full, mine, members: others(t).length };
            const run = runTrial([...others(t), { id: you.id, level: me.level, rate: me.rate, success: me.success }]);
            return { hrid: t.hrid, skill: t.skill, without: base.get(t.hrid), with: run.points, gain: run.points - base.get(t.hrid), cleared: run.cleared, progress: run.progress, full, mine, members: others(t).length, total: totalBase + run.points - base.get(t.hrid), level: me.level, measured: !!me.measured, gear: !!me.gear };
        })
        .sort((a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity));
}

// A member's factor from a finished trial: their work against what their base pace (opts.rateOf(id,
// trialHrid, level) – from their gear –, else the median of their level) would have done in it.
// With opts.parties ({ trialHrid: { cleared, progress } }, how far each got) the tiers' times are
// the ones the trial had – the base paces scaled so its tiers take the hour –, else as a party of
// median members would have climbed them. opts.base: the chance at one's level then (0.8 before the
// patch of 2026-12-24). Returns { id: { trialHrid: factor } }.
export function memberFactors(stats, levels, opts = {}) {
    const base = opts.base || BASE_SUCCESS;
    const byTrial = new Map();
    for (const s of stats) {
        if (!(s.workDone > 0) || !levels[s.characterId]) continue;
        if (!byTrial.has(s.trialHrid)) byTrial.set(s.trialHrid, []);
        byTrial.get(s.trialHrid).push({ id: s.characterId, level: levels[s.characterId], work: s.workDone });
    }
    const out = {};
    for (const [trial, members] of byTrial) {
        for (const m of members) {
            m.rate = opts.rateOf?.(m.id, trial, m.level) || medianRate(m.level);
            m.success = opts.successOf?.(m.id, trial) || 0;
        }
        let timeline;
        const party = opts.parties?.[trial];
        if (party && party.cleared >= 0) {
            const n = members.length;
            const needs = Array.from({ length: Math.min(MAX_TIER, party.cleared + 1) }, (_, i) => tierWork(i + 1, n) * (i < party.cleared ? 1 : Math.max(0, party.progress || 0)));
            const raw = needs.map((need, i) => need / Math.max(1e-9, members.reduce((sum, m) => sum + m.rate * successChance(m.level, tierLevel(i + 1), m.success, base), 0)));
            const total = raw.reduce((a, b) => a + b, 0);
            if (total > 0) {
                timeline = [0];
                for (const t of raw) timeline.push(timeline[timeline.length - 1] + (t * TRIAL_SECONDS) / total);
            }
        }
        if (!timeline) {
            const run = runTrial(members.map((m) => ({ level: m.level, rate: medianRate(m.level) })));
            timeline = [0, ...run.tierEnds, TRIAL_SECONDS];
        }
        for (const m of members) {
            let expected = 0;
            for (let i = 0; i + 1 < timeline.length; i++) expected += m.rate * successChance(m.level, tierLevel(i + 1), m.success, base) * (timeline[i + 1] - timeline[i]);
            if (expected > 0) (out[m.id] ||= {})[trial] = m.work / expected;
        }
    }
    return out;
}

// Your own rate in a skilling trial from the game's live numbers (guild_skilling_updated): work an
// action × (1 + double progress) / action time – a check against your total: 72k of 73k.
export function liveRate(update) {
    if (!(update?.progressPerAction > 0) || !(update.actionTimeMs > 0)) return null;
    return (update.progressPerAction * (1 + (update.doubleProgressChance || 0))) / (update.actionTimeMs / 1000);
}

// The running tier: when it ends at the pace seen (samples [{ at, tier, work }], newest last) and how
// far the trial gets in the time left, the model scaled to that pace.
export function liveEstimate(samples, members, secondsLeft, participants = members.length) {
    const last = samples[samples.length - 1];
    if (!last) return null;
    const same = samples.filter((s) => s.tier === last.tier && last.at - s.at <= 120000);
    const first = same[0];
    const pace = first && last.at > first.at ? (last.work - first.work) / ((last.at - first.at) / 1000) : null;
    const need = tierWork(last.tier, participants) - last.work;
    const eta = pace > 0 ? need / pace : null;
    const modelPace = members.reduce((sum, m) => sum + m.rate * successChance(m.level, tierLevel(last.tier), m.success), 0);
    const scale = pace > 0 && modelPace > 0 ? pace / modelPace : 1;
    const scaled = members.map((m) => ({ ...m, rate: m.rate * scale }));
    const run = secondsLeft > 0 ? runTrial(scaled, { seconds: secondsLeft, tier: last.tier, work: last.work, participants }) : null;
    return { tier: last.tier, progress: last.work / tierWork(last.tier, participants), pace, eta, end: run };
}

// ---------- guild credits ----------

// The cheapest items to exchange for each credit colour: getting them – bought at the ask, or made
// by you (prices.make(hrid) -> { unitCost – coins a unit with your time, cash, hours } | null, the
// 🔨 Make tab's sums), whichever is cheaper – or from what you hold (what selling would bring: the
// bid, else the vendor price). Equipment converts at its base: +0 only.
// prices: { ask(hrid), sell(hrid), make?(hrid) }; held: Map hrid -> count.
// Returns { credit: { get: [{ hrid, route "buy"|"make", perCredit, buyPerCredit, make }], held: [..] } }.
export function cheapestCredits(itemDetailMap, prices, held = new Map(), keep = Infinity) {
    const out = {};
    for (const item of Object.values(itemDetailMap)) {
        for (const c of item.guildCreditConversions || []) {
            if (!(c.creditCount > 0) || !(c.itemCount > 0)) continue;
            const entry = (out[c.creditItemHrid] ||= { get: [], held: [] });
            const per = (unit) => (unit * c.itemCount) / c.creditCount;
            const ask = prices.ask(item.hrid);
            const made = prices.make?.(item.hrid) || null;
            const buyPerCredit = ask > 0 ? per(ask) : null;
            const makePerCredit = made?.unitCost >= 0 ? per(made.unitCost) : null;
            const route = makePerCredit !== null && (buyPerCredit === null || makePerCredit < buyPerCredit) ? "make" : buyPerCredit !== null ? "buy" : null;
            if (route) {
                entry.get.push({
                    hrid: item.hrid,
                    have: held.get(item.hrid) || 0,
                    sellUnit: prices.sell(item.hrid) || 0,
                    itemCount: c.itemCount,
                    creditCount: c.creditCount,
                    route,
                    perCredit: route === "make" ? makePerCredit : buyPerCredit,
                    buyPerCredit,
                    ...(made ? { make: { perCredit: makePerCredit, cashPerCredit: per(made.cash || 0), hoursPerCredit: per(made.hours || 0) } } : {}),
                });
            }
            const have = held.get(item.hrid) || 0;
            if (have >= c.itemCount) {
                const value = prices.sell(item.hrid);
                entry.held.push({ hrid: item.hrid, itemCount: c.itemCount, creditCount: c.creditCount, have, credits: Math.floor(have / c.itemCount) * c.creditCount, perCredit: per(value) });
            }
        }
    }
    for (const entry of Object.values(out)) {
        entry.get = entry.get.sort((a, b) => a.perCredit - b.perCredit).slice(0, keep);
        entry.held = entry.held.sort((a, b) => a.perCredit - b.perCredit).slice(0, keep);
    }
    return out;
}

// Items come whole: an Advanced Defense Charm gives 1 600 red credits, so 200 red credits that way cost
// a whole charm. The cheapest way to n credits of a colour: one item, or a bulk item for most of it and
// another for the rest. ways: cheapestCredits' get list. Returns { coins, credits (got), parts: [{ way,
// units, credits, coins }] } or null.
export function cheapestFor(ways, n) {
    if (!(n > 0)) return { coins: 0, credits: 0, parts: [] };
    const unitCost = (w) => (w.perCredit * w.creditCount) / w.itemCount;
    // What you hold of an item (w.have) costs what selling it would bring (w.sellUnit), not the ask:
    // things bought or made for the plan stay in it when prices move.
    const cost = (w, units) => {
        const own = Math.min(units, w.have || 0);
        return own * (w.sellUnit ?? unitCost(w)) + (units - own) * unitCost(w);
    };
    const part = (w, batches) => ({ way: w, units: batches * w.itemCount, credits: batches * w.creditCount, coins: cost(w, batches * w.itemCount) });
    let best = null;
    const consider = (parts) => {
        const coins = parts.reduce((a, p) => a + p.coins, 0);
        if (!best || coins < best.coins) best = { coins, credits: parts.reduce((a, p) => a + p.credits, 0), parts: parts.filter((p) => p.units > 0) };
    };
    for (const a of ways) {
        consider([part(a, Math.ceil(n / a.creditCount))]);
        const bulk = Math.floor(n / a.creditCount);
        const rest = n - bulk * a.creditCount;
        if (bulk > 0 && rest > 0) for (const b of ways) if (b !== a) consider([part(a, bulk), part(b, Math.ceil(rest / b.creditCount))]);
    }
    return best;
}

// The credits and tokens for raising buffs to target levels, together (a colour's credits pooled
// across them, so a bulk item's spare credits count): targets { buffHrid: level }; mine { hrid: level };
// held: Map hrid -> count (credits and the guild token). Returns { tokens, tokensHeld, colours: [{ hrid,
// need, have, missing, plan }], coins, levels: [{ hrid, from, to }] }.
export const GUILD_TOKEN = "/items/guild_token";
export function planBuffs(targets, buffs, mine, cheapest, held = new Map()) {
    const need = new Map();
    let tokens = 0;
    const levels = [];
    for (const [hrid, to] of Object.entries(targets)) {
        const buff = buffs[hrid];
        const from = mine[hrid] || 0;
        if (!buff || !(to > from)) continue;
        levels.push({ hrid, from, to });
        for (let level = from + 1; level <= to; level++) {
            const cost = buff.levelCosts?.[String(level)];
            if (!cost) continue;
            tokens += cost.guildTokenCost || 0;
            for (const c of cost.creditCosts || []) need.set(c.itemHrid, (need.get(c.itemHrid) || 0) + c.count);
        }
    }
    let coins = 0;
    const colours = [...need].map(([hrid, count]) => {
        const have = held.get(hrid) || 0;
        const missing = Math.max(0, count - have);
        const plan = missing > 0 ? cheapestFor(cheapest[hrid]?.get || [], missing) : { coins: 0, credits: 0, parts: [] };
        if (plan) coins += plan.coins;
        return { hrid, need: count, have, missing, plan };
    });
    return { tokens, tokensHeld: held.get(GUILD_TOKEN) || 0, colours, coins, levels };
}

// The next level of each shrine buff your guild's shrines allow, and what it costs you on its own.
// buffs: guildBuffDetailMap; mine: { hrid: level }; shrines: { shrineHrid: level }.
export function nextBuffCosts(buffs, mine, shrines, cheapest, held = new Map()) {
    const out = [];
    for (const buff of Object.values(buffs)) {
        const level = mine[buff.hrid] || 0;
        const cap = shrines[buff.shrineHrid] || 0;
        if (!buff.levelCosts?.[String(level + 1)] || level >= cap) continue;
        const plan = planBuffs({ [buff.hrid]: level + 1 }, buffs, mine, cheapest, held);
        out.push({ hrid: buff.hrid, shrineHrid: buff.shrineHrid, isCombat: !!buff.isCombat, level: level + 1, cap, tokens: plan.tokens, credits: plan.colours.map((c) => ({ itemHrid: c.hrid, count: c.need, missing: c.missing, plan: c.plan })), coins: plan.coins });
    }
    return out.sort((a, b) => a.coins - b.coins);
}

// ---------- a plan for the whole guild ----------
// Who should be in which skilling trial for the most points in all. trials: [{ hrid, skill, cap }];
// people: [{ id, name, at: trial hrid now (or null), rates: { skill: { level, rate } } | null, fixed? }]
// – rates for the skills you know of them (the 📚 library's levels and their past pace), fixed when
// they can't be moved (no levels known: they stay where they signed up, at their sign-up level).
// Moves one person at a time to where it adds the most, until no move adds MIN_GAIN points (or
// rounds run out). Returns { before, after, gain, moves: [{ name, from, to, gain }], totals }.
const MIN_GAIN = 2;
const PLAN_STEP = 10;

export function guildPlan(trials, people, rounds = 40) {
    const place = new Map(people.map((p) => [p.id, p.at]));
    const memberOf = (p, hrid) => {
        const t = trials.find((x) => x.hrid === hrid);
        const r = p.rates?.[t?.skill];
        return r ? { level: r.level, rate: r.rate, success: r.success } : p.fixed && p.at === hrid ? { level: p.level || 1, rate: p.rate || 0, success: p.success } : null;
    };
    const pointsOf = (hrid) => {
        const members = people.filter((p) => place.get(p.id) === hrid).map((p) => memberOf(p, hrid)).filter(Boolean);
        return members.length ? runTrial(members, { step: PLAN_STEP }).points : 0;
    };
    const totals = () => Object.fromEntries(trials.map((t) => [t.hrid, pointsOf(t.hrid)]));
    const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
    const startTotals = totals();
    const before = sum(startTotals);
    let current = { ...startTotals };
    const moves = [];
    for (let round = 0; round < rounds; round++) {
        let best = null;
        for (const p of people) {
            if (p.fixed || !p.rates) continue;
            const from = place.get(p.id);
            for (const t of trials) {
                if (t.hrid === from || !p.rates[t.skill]) continue;
                const count = people.filter((q) => place.get(q.id) === t.hrid).length;
                if (t.cap > 0 && count >= t.cap) continue;
                place.set(p.id, t.hrid);
                const toPoints = pointsOf(t.hrid);
                const fromPoints = from ? pointsOf(from) : 0;
                place.set(p.id, from);
                const gain = toPoints - current[t.hrid] + (from ? fromPoints - current[from] : 0);
                if (!best || gain > best.gain) best = { p, from, to: t.hrid, gain, toPoints, fromPoints };
            }
        }
        if (!best || best.gain < MIN_GAIN) break;
        place.set(best.p.id, best.to);
        current[best.to] = best.toPoints;
        if (best.from) current[best.from] = best.fromPoints;
        const earlier = moves.find((m) => m.id === best.p.id);
        if (earlier) {
            earlier.to = best.to;
            earlier.gain += best.gain;
        } else moves.push({ id: best.p.id, name: best.p.name, from: best.from, to: best.to, gain: best.gain });
    }
    const after = sum(current);
    return { before, after, gain: after - before, moves: moves.filter((m) => m.from !== m.to).sort((a, b) => b.gain - a.gain), totals: current, start: startTotals };
}
