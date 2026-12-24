// The loadout a Labyrinth skilling room is worked out with. The game's automation puts on a
// loadout for each room type (its setting labyrinthLoadout<Skill>); a skilling room's chance
// is the one with that loadout's gear, and the best of your loadouts for each skill is the
// one that clears the most room levels. Before, every skilling room was worked out with what
// you wore at the moment – a Tailoring loadout set for nothing but tailoring never counted,
// nor did it count against a loadout chosen in the automation that wasn't the best.
// Pure apart from the game's data and the character passed in.

import { itemSkillBuffs, statBuffs } from "./skilling-upgrades.js";
import { loadoutTalismans, talismanStats } from "./talismans.js";
import { challengeBuffs, itemChallengeBuffs, skillingRoomChance, skillingWho } from "./labyrinth-skilling.js";

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The automation's loadout for a skill's rooms: its id, or null when none is set.
export function chosenSkillLoadout(character, skill) {
    const id = character?.characterSetting?.[`labyrinthLoadout${cap(skill)}`];
    return id && String(id) !== "0" ? String(id) : null;
}

// "hrid" and the +level from a loadout's item hash (…::/items/x::3).
function hashItem(hash) {
    const parts = String(hash || "").split("::");
    const hrid = parts.find((p) => p.startsWith("/items/"));
    if (!hrid) return null;
    const last = parts[parts.length - 1];
    return { hrid, level: /^\d+$/.test(last) ? Number(last) : 0 };
}

const beltOf = (loadout) => {
    const item = hashItem(loadout?.wearableMap?.["/item_locations/belt"]);
    return item ? { hrid: item.hrid, enhancementLevel: item.level } : null;
};

// What a loadout's gear does for a skill, as one buff list (the game's equipment buffs, worked out from the items).
// talismans: the game's list of yours (the loadout names them by id).
export function loadoutSkillBuffs(loadout, skill, data, talismans = []) {
    const buffs = [];
    for (const hash of Object.values(loadout?.wearableMap || {})) {
        const item = hashItem(hash);
        if (item && data.itemDetailMap[item.hrid]) buffs.push(...itemSkillBuffs(item.hrid, item.level, skill, data).buffs, ...itemChallengeBuffs(item.hrid, item.level, skill, data));
    }
    const stats = talismanStats(loadoutTalismans(loadout, talismans), beltOf(loadout), data, "noncombat_stat");
    const value = (stat) => stats[stat] || 0;
    if (Object.keys(stats).length) buffs.push(...statBuffs(value, skill), ...challengeBuffs(skill, value));
    return buffs;
}

// skillingWho with a loadout's gear in place of what you wear (loadoutId null: what you wear).
export function skillingWhoWith(character, data, skill, teaCrateHrid, loadoutId) {
    const who = skillingWho(character, data, skill, teaCrateHrid);
    const loadout = loadoutId ? character?.characterLoadoutMap?.[loadoutId] : null;
    if (!loadout) return who;
    // who.buffs[0] is the equipment's (BUFF_MAPS' first): the loadout's stands in for it.
    return { ...who, buffs: [loadoutSkillBuffs(loadout, skill, data, character?.characterTalismans), ...who.buffs.slice(1)] };
}

// How far a skill gets with these buffs: the sum of the chances over the room levels – the
// room levels cleared, counted softly; two setups with the same gear score the same.
export function skillScore(skill, who, top = 300) {
    let sum = 0;
    for (let level = 1; level <= top; level++) {
        const chance = skillingRoomChance({ skill, level }, who).chance;
        sum += chance;
        if (chance < 1e-6 && level > who.level) break;
    }
    return sum;
}

// Per skill: the loadout the automation puts on and the best of your loadouts, with their scores.
// -> { chosen: { id, name, score } | null (none set: what you wear), best: { id, name, score }, better: the best beats the chosen }
export function skillLoadoutPick(character, data, skill, teaCrateHrid, penalty) {
    const score = (id) => skillScore(skill, { ...skillingWhoWith(character, data, skill, teaCrateHrid, id), penalty });
    const nameOf = (id) => (id ? character?.characterLoadoutMap?.[id]?.name || "Loadout" : "what you wear now");
    const chosenId = chosenSkillLoadout(character, skill);
    const chosen = { id: chosenId, name: nameOf(chosenId), score: score(chosenId) };
    let best = chosen;
    for (const id of Object.keys(character?.characterLoadoutMap || {})) {
        if (id === chosenId) continue;
        const s = score(id);
        // A clear gain only (a tenth of a room level): the same gear in two loadouts is a tie, and the chosen one stays.
        if (s > chosen.score + 0.1 && s > best.score) best = { id, name: nameOf(id), score: s };
    }
    return { chosen, best, better: best !== chosen };
}
