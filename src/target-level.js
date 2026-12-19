// 🎯 Actions to a level: how many times a job must run to take its skill to a
// level, and the level a number of actions reaches (pure). Every action counts
// one off the game's count, efficiency's repeats too, and gives its XP.

import { experienceOf, fractionalLevel } from "./levels.js";

// Actions from xpNow to the start of level target, or null (past the table, no XP).
export function actionsToLevel(table, xpNow, target, xpPerAction) {
    if (!Array.isArray(table) || !(xpPerAction > 0) || table[target] === undefined) return null;
    return Math.max(0, Math.ceil((table[target] - xpNow - 1e-6) / xpPerAction));
}

// The level (with a fraction) count actions take the skill to.
export function levelAfter(table, xpNow, count, xpPerAction) {
    if (!Array.isArray(table) || !(count > 0) || !(xpPerAction > 0)) return null;
    return fractionalLevel(table, xpNow + count * xpPerAction);
}

// The skill's XP now (never below the start of its level).
export const skillXp = (table, who, skillHrid) => experienceOf(table, who.experience?.[skillHrid], who.levels?.[skillHrid] ?? 1);
