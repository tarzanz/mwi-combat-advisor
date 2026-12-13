// Trigger advice: a few changes to an ability's or a food's triggers, worked out from
// what one measured simulation of your setup showed (sim-telemetry.js), instead of
// trying every condition and value. Only whole numbers, as the game takes them.
//
// What each rule looks for, and what it then tries:
// - mana:     an ability whose triggers hold while its mana isn't there stops the rest
//             (an auto attack instead) – "own MP ≥ its cost", so the next ability goes instead;
// - reserve:  a cheaper ability further down spends the mana that ability then lacks –
//             "own MP ≥ both costs" on the cheaper one;
// - overkill: a single-target hit that often lands on a nearly dead monster –
//             "target's HP ≥ half / one typical hit";
// - aoe:      an area ability that asks for more monsters than ever come at once, so it never goes
//             off ("monsters up ≥ 3" in a 1-monster Labyrinth room) – a lower count. A higher count
//             isn't tried: in 7 zones (Jungle, Aqua, Gobo, Swamp T0/T1, Myconid) it never paid
//             (−3 to −18% XP); the total HP below does the job better;
// - aoe-hp:   an area ability cast at monsters with little HP left between them (the last of a wave)
//             spends its mana and cooldown on a hit that mostly goes to waste – "monsters' total HP ≥
//             ½, 1, 1½ of one typical hit per monster" (its damage over time counted). Measured for a
//             mage (Flame Blast, Firestorm, Fireball, short of mana): the best bar is about one hit
//             whatever the monsters' HP (150–1600), +2 to +4.5% XP against total HP ≥ 100, the two
//             spells' bars adding up; finer steps than these three only chase noise (±0.5%), and
//             "own MP ≥" or "monsters up ≥" next to it changed nothing or less;
// - heal:     a heal that goes past full or goes off for a scratch – "missing HP ≥" a part of what it heals;
// - food:     HP or MP food eaten later (less food) or earlier (when you die or run dry).
// Buffs and drinks keep "is inactive": they already go off as soon as they can.

const SELF = "/combat_trigger_dependencies/self";
const TARGET = "/combat_trigger_dependencies/targeted_enemy";
const ENEMIES = "/combat_trigger_dependencies/all_enemies";
const ALLIES = "/combat_trigger_dependencies/all_allies";
const C = (name) => "/combat_trigger_conditions/" + name;
const GTE = "/combat_trigger_comparators/greater_than_equal";
const LTE = "/combat_trigger_comparators/less_than_equal";

const MAX_CONDITIONS = 4;
const SHARE = 0.1; // a pattern worth acting on shows up in at least a tenth of the casts

const whole = (x) => Math.max(1, Math.round(x));
const median = (list) => {
    if (!list.length) return null;
    const sorted = [...list].sort((a, b) => a - b);
    return sorted[sorted.length >> 1];
};

export function cleanTriggers(list) {
    return (list || []).map((t) => ({ dependencyHrid: t.dependencyHrid, conditionHrid: t.conditionHrid, comparatorHrid: t.comparatorHrid, value: t.value ?? 0 }));
}

export function abilityTriggers(profile, hrid, data) {
    return cleanTriggers(profile.abilityTriggers?.[hrid] || data.abilityDetailMap[hrid]?.defaultCombatTriggers);
}

export function consumableTriggers(profile, hrid, data) {
    return cleanTriggers(profile.consumableTriggers?.[hrid] || data.itemDetailMap[hrid]?.consumableDetail?.defaultCombatTriggers);
}

export const triggersKey = (list) => cleanTriggers(list).map((t) => [t.dependencyHrid, t.conditionHrid, t.comparatorHrid, t.value].join(":")).sort().join("|");

// Sums the measurements of several runs (each from runSim's telemetry).
export function mergeTelemetry(list) {
    const out = { abilities: {}, consumables: {}, maxEnemies: 0, deaths: 0, deathsFoodWaiting: 0, hours: 0 };
    for (const t of list.filter(Boolean)) {
        out.maxEnemies = Math.max(out.maxEnemies, t.maxEnemies);
        out.deaths += t.deaths;
        out.deathsFoodWaiting += t.deathsFoodWaiting;
        out.hours += t.hours;
        for (const [hrid, s] of Object.entries(t.abilities)) {
            const o = (out.abilities[hrid] ||= { casts: 0, blocked: 0, enemiesAtCast: {}, hits: 0, hitDamage: 0, kills: [], healed: 0, overheal: 0, heals: 0, healSamples: [] });
            for (const k of ["casts", "blocked", "hits", "hitDamage", "healed", "overheal", "heals"]) o[k] += s[k];
            for (const [n, count] of Object.entries(s.enemiesAtCast)) o.enemiesAtCast[n] = (o.enemiesAtCast[n] || 0) + count;
            o.kills.push(...s.kills);
            o.healSamples.push(...s.healSamples);
        }
        for (const [hrid, s] of Object.entries(t.consumables)) {
            const o = (out.consumables[hrid] ||= { uses: 0, restore: 0, wasted: 0 });
            for (const k of ["uses", "restore", "wasted"]) o[k] += s[k];
        }
    }
    return out;
}

function effectTypes(ability) {
    return (ability?.abilityEffects || []).map((e) => e.effectType.split("/").pop() + ":" + e.targetType);
}

// Replaces the conditions on (dependency, condition) – or adds one – with the given comparator and value.
function setCondition(list, dependencyHrid, conditionHrid, comparatorHrid, value) {
    const rest = list.filter((t) => !(t.dependencyHrid === dependencyHrid && t.conditionHrid === conditionHrid));
    return [...rest, { dependencyHrid, conditionHrid, comparatorHrid, value }];
}

function valueOf(list, dependencyHrid, conditionHrid, comparatorHrid) {
    return list.find((t) => t.dependencyHrid === dependencyHrid && t.conditionHrid === conditionHrid && t.comparatorHrid === comparatorHrid)?.value ?? null;
}

// Trigger changes for the abilities in battle order (normal slots) and the food you use.
// battle: the normal slots' entries as the game casts them; telemetry: merged measurements.
// Returns [{ target: "ability" | "food", hrid, triggers, was, rule, why }], at most one per (hrid, triggers).
export function triggerChanges(profile, battle, telemetry, data, options = {}) {
    const out = [];
    const seen = new Set();
    const add = (target, hrid, was, triggers, rule, why) => {
        if (triggers.length > MAX_CONDITIONS) return;
        const key = hrid + "|" + triggersKey(triggers);
        if (triggersKey(triggers) === triggersKey(was) || seen.has(key)) return;
        seen.add(key);
        out.push({ target, hrid, triggers, was, rule, why });
    };
    const stats = (hrid) => telemetry.abilities[hrid] || { casts: 0, blocked: 0, enemiesAtCast: {}, hits: 0, hitDamage: 0, kills: [], healed: 0, overheal: 0, heals: 0, healSamples: [] };
    const cost = (hrid) => data.abilityDetailMap[hrid]?.manaCost || 0;
    const onlyHrids = options.only ? new Set(options.only) : null;

    // Abilities that often waited for their mana with their triggers holding.
    const starved = battle.filter((e) => {
        const s = stats(e.hrid);
        return s.blocked >= 3 && s.blocked >= SHARE * Math.max(1, s.casts);
    });

    battle.forEach((entry, position) => {
        const hrid = entry.hrid;
        if (onlyHrids && !onlyHrids.has(hrid)) return;
        const ability = data.abilityDetailMap[hrid];
        if (!ability) return;
        const was = abilityTriggers(profile, hrid, data);
        const s = stats(hrid);
        const kinds = effectTypes(ability);
        const later = battle.slice(position + 1);

        // mana: let the abilities after it go while this one waits for its mana.
        if (starved.includes(entry) && later.some((e) => cost(e.hrid) < cost(hrid)) && !(valueOf(was, SELF, C("current_mp"), GTE) >= cost(hrid))) {
            add("ability", hrid, was, setCondition(was, SELF, C("current_mp"), GTE, cost(hrid)), "mana", { blocked: s.blocked, casts: s.casts });
        }
        // reserve: keep the mana that an ability above, which waits for it, needs.
        const above = battle.slice(0, position).filter((e) => starved.includes(e) && cost(e.hrid) > 0);
        if (above.length && s.casts > 0 && cost(hrid) > 0) {
            const first = above.sort((a, b) => stats(b.hrid).blocked - stats(a.hrid).blocked)[0];
            add("ability", hrid, was, setCondition(was, SELF, C("current_mp"), GTE, cost(first.hrid) + cost(hrid)), "reserve", { for: first.hrid, blocked: stats(first.hrid).blocked });
        }
        // overkill: a single-target hit that often finishes a nearly dead monster.
        if (kinds.includes("damage:enemy") && !kinds.includes("damage:allEnemies") && s.hits > 0) {
            const typical = s.hitDamage / s.hits;
            const wasted = s.kills.filter((hp) => hp < 0.5 * typical).length;
            if (typical >= 2 && wasted >= SHARE * Math.max(1, s.casts)) {
                for (const factor of [0.5, 1]) {
                    add("ability", hrid, was, setCondition(was, TARGET, C("current_hp"), GTE, whole(factor * typical)), "overkill", { typical: Math.round(typical), wasted, casts: s.casts });
                }
            }
        }
        // aoe: how many monsters must be up – also when it asks for more than ever come at once
        // (never cast: "enemies up ≥ 3" against the Labyrinth's single monster).
        const aoeNow = valueOf(was, ENEMIES, C("number_of_active_units"), GTE) ?? 1;
        if (kinds.includes("damage:allEnemies") && (telemetry.maxEnemies >= 2 || (telemetry.maxEnemies >= 1 && aoeNow > telemetry.maxEnemies))) {
            const now = aoeNow;
            const castsBelow = (k) => Object.entries(s.enemiesAtCast).reduce((sum, [n, count]) => sum + (Number(n) < k ? count : 0), 0);
            for (let k = 1; k <= Math.min(telemetry.maxEnemies, now - 1); k++) {
                add("ability", hrid, was, setCondition(was, ENEMIES, C("number_of_active_units"), GTE, k), "aoe", { from: now, to: k, castsBelow: castsBelow(now) });
            }
        }
        // aoe-hp: the monsters' total HP an area hit needs to find, about one typical hit of it per monster.
        if (kinds.includes("damage:allEnemies") && s.hits > 0) {
            const effect = (ability.abilityEffects || []).find((e) => e.targetType === "allEnemies" && e.effectType.endsWith("/damage"));
            const typical = (s.hitDamage / s.hits) * (1 + (effect?.damageOverTimeRatio || 0));
            const now = valueOf(was, ENEMIES, C("current_hp"), GTE) ?? 0;
            if (typical >= 2) {
                for (const factor of [0.5, 1, 1.5]) {
                    const value = whole(factor * typical);
                    if (Math.abs(value - now) <= 0.1 * Math.max(now, 1)) continue;
                    add("ability", hrid, was, setCondition(was, ENEMIES, C("current_hp"), GTE, value), "aoe-hp", { typical: Math.round(typical), from: now, to: value });
                }
            }
        }
        // heal: how much HP must be missing first.
        // heal on others: the lowest ally's HP % for a heal that picks the one hurt most, how much HP the
        // party misses (in all) for one that heals everyone – a heal per member, for parties of 2 to 5.
        const healable = s.heals > 0 || s.blocked > 0;
        if (kinds.includes("heal:lowestHpAlly") && healable) {
            const hpConditions = [C("current_hp"), C("missing_hp"), C("lowest_hp_percentage")];
            const base = was.filter((t) => !hpConditions.includes(t.conditionHrid));
            const now = valueOf(was, ALLIES, C("lowest_hp_percentage"), LTE);
            for (const value of [50, 60, 75, 90]) {
                if (value === now) continue;
                add("ability", hrid, was, [...base, { dependencyHrid: ALLIES, conditionHrid: C("lowest_hp_percentage"), comparatorHrid: LTE, value }], "heal-ally", { to: value, from: now, overheal: s.overheal, heals: s.heals });
            }
        }
        if (kinds.includes("heal:allAllies") && healable) {
            const typical = median(s.healSamples) ?? (s.heals ? s.healed / s.heals : null);
            if (typical >= 2) {
                const hpConditions = [C("current_hp"), C("missing_hp"), C("lowest_hp_percentage")];
                const base = was.filter((t) => !hpConditions.includes(t.conditionHrid));
                const now = valueOf(was, ALLIES, C("missing_hp"), GTE);
                for (const members of [1, 2, 3, 5]) {
                    const value = whole(members * typical);
                    if (now !== null && Math.abs(value - now) <= 0.1 * Math.max(now, 1)) continue;
                    add("ability", hrid, was, [...base, { dependencyHrid: ALLIES, conditionHrid: C("missing_hp"), comparatorHrid: GTE, value }], "heal-all", { typical: Math.round(typical), to: value, from: now, overheal: s.overheal, heals: s.heals });
                }
            }
        }
        // revive: it takes the first dead ally in the party's order – which, can't be chosen; what can be is
        // when: at once (1 dead), or held until more are down (2, 3, 5), so a later, longer fight gets it.
        if (kinds.includes("revive:deadAlly")) {
            const now = valueOf(was, ALLIES, C("number_of_dead_units"), GTE) ?? 1;
            const base = was.filter((t) => t.conditionHrid !== C("number_of_dead_units"));
            for (const value of [1, 2, 3, 5]) {
                if (value === now) continue;
                add("ability", hrid, was, [...base, { dependencyHrid: ALLIES, conditionHrid: C("number_of_dead_units"), comparatorHrid: GTE, value }], "revive-wait", { to: value, from: now });
            }
        }
        if (kinds.includes("heal:self") && healable) {
            const typical = median(s.healSamples) ?? (s.heals ? s.healed / s.heals : null);
            if (typical >= 2) {
                const hpConditions = [C("current_hp"), C("missing_hp"), C("lowest_hp_percentage")];
                const base = was.filter((t) => !hpConditions.includes(t.conditionHrid));
                const now = valueOf(was, SELF, C("missing_hp"), GTE);
                for (const factor of [0.5, 1, 2]) {
                    const value = whole(factor * typical);
                    if (now !== null && Math.abs(value - now) <= 0.1 * Math.max(now, 1)) continue;
                    add("ability", hrid, was, [...base, { dependencyHrid: SELF, conditionHrid: C("missing_hp"), comparatorHrid: GTE, value }], "heal", { typical: Math.round(typical), overheal: s.overheal, heals: s.heals });
                }
            }
        }
    });

    // food: eaten later (less of it), or earlier when you die or your abilities wait for mana.
    const blockedTotal = battle.reduce((sum, e) => sum + stats(e.hrid).blocked, 0);
    const castsTotal = battle.reduce((sum, e) => sum + stats(e.hrid).casts, 0);
    for (const hrid of new Set((options.food || []).filter(Boolean))) {
        if (onlyHrids && !onlyHrids.has(hrid)) continue;
        const detail = data.itemDetailMap[hrid]?.consumableDetail;
        const used = telemetry.consumables[hrid]?.uses || 0;
        if (!detail || !used) continue;
        const was = consumableTriggers(profile, hrid, data);
        for (const [condition, restore, short] of [
            [C("missing_hp"), detail.hitpointRestore, telemetry.deaths > 0],
            [C("missing_mp"), detail.manapointRestore, blockedTotal >= SHARE * Math.max(1, castsTotal)],
        ]) {
            if (!(restore > 0)) continue;
            const now = valueOf(was, SELF, condition, GTE);
            if (now === null) continue;
            const value = short ? whole(now / 2) : whole(now * 1.5);
            if (value !== now) add("food", hrid, was, setCondition(was, SELF, condition, GTE, value), "food", { earlier: short, deaths: telemetry.deaths, blocked: blockedTotal });
        }
    }
    return out;
}

// Shorter names than the game's for the values you compare.
const SHORT = { current_hp: "HP", current_mp: "MP", missing_hp: "missing HP", missing_mp: "missing MP", lowest_hp_percentage: "lowest HP %" };

// "target's HP ≥ 300", "own MP ≥ 55", "enemies up ≥ 2", "own Berserk is inactive".
export function describeTrigger(t, data) {
    const name = t.conditionHrid.split("/").pop();
    const condition = data.combatTriggerConditionDetailMap?.[t.conditionHrid];
    const comparator = data.combatTriggerComparatorDetailMap?.[t.comparatorHrid];
    const side = t.dependencyHrid === ENEMIES ? "enemies" : "allies";
    const sign = t.comparatorHrid === GTE ? "≥" : t.comparatorHrid === LTE ? "≤" : null;
    if (name === "number_of_active_units") return `${side} up ${sign} ${t.value}`;
    if (name === "number_of_dead_units") return `${side} dead ${sign} ${t.value}`;
    const who = { [SELF]: "own", [TARGET]: "target's" }[t.dependencyHrid] ?? (name === "lowest_hp_percentage" ? side + "'" : side + "' total");
    const what = SHORT[name] || condition?.name || name;
    if (!sign) return `${who} ${what} ${(comparator?.name || "").toLowerCase()}`.trim();
    return `${who} ${what} ${sign} ${t.value}`;
}

export function describeTriggers(list, data) {
    const shown = cleanTriggers(list);
    return shown.length ? shown.map((t) => describeTrigger(t, data)).join(" and ") : "always";
}
