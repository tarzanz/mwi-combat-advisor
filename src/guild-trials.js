// Guild trials, worked out (pure): where your skilling sign-up gives the guild the most points, a
// live estimate of the running trial, and the cheapest way to each guild credit.
//
// The model, fitted on the first trial seen (2026-12-13, 4 skilling trials, 2–15 members):
// - The work a tier needs: 40 000 × (1 + 10 % a tier after the first) × (1 + 1 % a participant) –
//   exact for all four trials (totals within 0.2 %).
// - A member's chance an action counts falls 0.8 points a level the tier is above their level
//   (82/76/68/…/20 % at Lv.100–180 for Foraging 105), +0.4 a level below.
// - A member's work a second at full success grows with their level (better gear comes with
//   levels): ~27 × (level/102)^1.6 – the members' median; some are well above it (1.6× for
//   tarzwall in Foraging), which a member's own past work or your own measured rate replaces.
// - Points: 200 for the first tier, 100 for each further one, and up to 50 % of the unfinished
//   tier in proportion to its progress (exactly what the guild got).

export const TRIAL_SECONDS = 3600;
export const BASE_WORK = 40000;
export const MAX_TIER = 21; // Lv.300

export const tierLevel = (tier) => 100 + 10 * (tier - 1);
export const tierWork = (tier, participants) => BASE_WORK * (1 + 0.1 * (tier - 1)) * (1 + 0.01 * participants);

export function successChance(memberLevel, level) {
    const above = level - memberLevel;
    const chance = above >= 0 ? 0.8 - 0.008 * above : 0.8 + 0.004 * -above;
    return Math.max(0, Math.min(0.95, chance));
}

// Work a second at full success for a member of that level (the median member).
export const medianRate = (level) => 27 * Math.pow(Math.max(1, level) / 102, 1.6);

// The skilling base points for tiers cleared, plus the unfinished one's share.
export function skillingPoints(cleared, progress = 0) {
    const whole = cleared > 0 ? 200 + 100 * (cleared - 1) : 0;
    const next = cleared > 0 ? 100 : 200;
    return whole + (cleared < MAX_TIER ? 0.5 * Math.max(0, Math.min(1, progress)) * next : 0);
}

// One trial run: members [{ level, rate }] (rate: work a second at full success), from a tier with
// some work done, for the seconds left. Returns { cleared, progress, points, tierEnds: [seconds] }.
export function runTrial(members, { seconds = TRIAL_SECONDS, tier = 1, work = 0, step = 5, participants = members.length } = {}) {
    let t = 0;
    const tierEnds = [];
    while (t < seconds && tier <= MAX_TIER) {
        const level = tierLevel(tier);
        const pace = members.reduce((sum, m) => sum + m.rate * successChance(m.level, level), 0);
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
            const run = runTrial([...others(t), { id: you.id, level: me.level, rate: me.rate }]);
            return { hrid: t.hrid, skill: t.skill, without: base.get(t.hrid), with: run.points, gain: run.points - base.get(t.hrid), cleared: run.cleared, progress: run.progress, full, mine, members: others(t).length, total: totalBase + run.points - base.get(t.hrid), level: me.level, measured: !!me.measured };
        })
        .sort((a, b) => (b.gain ?? -Infinity) - (a.gain ?? -Infinity));
}

// A member's factor from a finished trial: their work against what the median member of their level
// would have done in it, the trial's tiers re-run with everyone at the median.
export function memberFactors(stats, levels) {
    const byTrial = new Map();
    for (const s of stats) {
        if (!(s.workDone > 0) || !levels[s.characterId]) continue;
        if (!byTrial.has(s.trialHrid)) byTrial.set(s.trialHrid, []);
        byTrial.get(s.trialHrid).push({ id: s.characterId, level: levels[s.characterId], work: s.workDone });
    }
    const out = {};
    for (const [trial, members] of byTrial) {
        const median = members.map((m) => ({ level: m.level, rate: medianRate(m.level) }));
        // The tiers as a party of median members would have climbed them; each member's work against
        // what the median member of their level does in that time.
        const run = runTrial(median);
        const timeline = [0, ...run.tierEnds, TRIAL_SECONDS];
        const expected = members.map((m) => {
            let sum = 0;
            for (let i = 0; i + 1 < timeline.length; i++) sum += medianRate(m.level) * successChance(m.level, tierLevel(i + 1)) * (timeline[i + 1] - timeline[i]);
            return sum;
        });
        members.forEach((m, i) => {
            if (expected[i] > 0) (out[m.id] ||= {})[trial] = m.work / expected[i];
        });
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
    const modelPace = members.reduce((sum, m) => sum + m.rate * successChance(m.level, tierLevel(last.tier)), 0);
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
export function cheapestCredits(itemDetailMap, prices, held = new Map(), keep = 3) {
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

// What the next level of each shrine buff costs you: its tokens, and its credits at the cheapest rate
// less the credits you hold. buffs: guildBuffDetailMap; mine: { hrid: level }; shrines: { shrineHrid: level }.
export function nextBuffCosts(buffs, mine, shrines, cheapest, heldCredits = new Map()) {
    const out = [];
    for (const buff of Object.values(buffs)) {
        const level = mine[buff.hrid] || 0;
        const cap = shrines[buff.shrineHrid] || 0;
        const cost = buff.levelCosts?.[String(level + 1)];
        if (!cost || level >= cap) continue;
        let coins = 0;
        const credits = (cost.creditCosts || []).map((c) => {
            const missing = Math.max(0, c.count - (heldCredits.get(c.itemHrid) || 0));
            const rate = cheapest[c.itemHrid]?.get?.[0]?.perCredit ?? null;
            if (rate !== null) coins += missing * rate;
            return { ...c, missing, rate };
        });
        out.push({ hrid: buff.hrid, shrineHrid: buff.shrineHrid, isCombat: !!buff.isCombat, level: level + 1, tokens: cost.guildTokenCost || 0, credits, coins });
    }
    return out.sort((a, b) => a.coins - b.coins);
}
