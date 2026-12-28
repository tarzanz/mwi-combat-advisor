// The gear a skilling job is really done in. The game puts a loadout on for each job – the skill's own
// default, else the one for all skills – so what a job gives doesn't depend on what another skill has you
// wear at the moment. Everything that weighs jobs starts from whoByLoadout; only the job running now
// (and the 📈 plan, which takes off what you wear and picks each skill's gear itself) starts from
// skillingCharacter. Pure: no browser.

import { LEVELING_SKILLS, SKILLING_SKILLS, drinkSlots, skillType, skillingCharacter } from "./skilling.js";
import { loadoutSkillBuffs } from "./labyrinth-skill-loadouts.js";

export const WORN = "what you wear"; // the "loadout" without loadouts
const INVENTORY = "/item_locations/inventory";

function hashItem(hash) {
    const parts = String(hash || "").split("::");
    const itemHrid = parts.find((p) => p.startsWith("/items/"));
    return itemHrid ? { itemHrid, enhancementLevel: Number(parts[parts.length - 1]) || 0 } : null;
}

// Every piece you own: itemHrid -> [+levels], highest first.
export function ownedLevels(items, data) {
    const out = {};
    for (const item of items.values()) {
        if (!item.itemHrid || !data.itemDetailMap[item.itemHrid]?.equipmentDetail || item.count === 0) continue;
        (out[item.itemHrid] ||= []).push(item.enhancementLevel || 0);
    }
    for (const levels of Object.values(out)) levels.sort((a, b) => b - a);
    return out;
}

// A loadout's gear as the game puts it on: slot -> { itemHrid, enhancementLevel }. A piece you no longer have is left out.
export function loadoutGear(loadout, owned) {
    const gear = {};
    for (const [slot, hash] of Object.entries(loadout?.wearableMap || {})) {
        const item = hashItem(hash);
        // The saved +level when it must be exact, else the highest you have.
        const levels = item && owned[item.itemHrid];
        if (levels?.length) gear[slot] = { itemHrid: item.itemHrid, enhancementLevel: loadout.useExactEnhancement && levels.includes(item.enhancementLevel) ? item.enhancementLevel : levels[0] };
    }
    return gear;
}

// The loadout a skill is worked in: { key, name, shared (for all skills), loadout, gear: slot -> item }.
export function skillLoadout(skill, character, items, data, owned = ownedLevels(items, data)) {
    const all = Object.entries(character?.characterLoadoutMap || {}).filter(([, l]) => l?.wearableMap).map(([id, l]) => ({ ...l, id: String(id) }));
    const own = all.filter((l) => l.actionTypeHrid === skillType(skill));
    const loadout = own.find((l) => l.isDefault) || all.find((l) => !l.actionTypeHrid && l.isDefault) || null; // only a default is put on by itself
    if (!loadout) {
        const gear = {};
        for (const item of items.values()) if (item.itemHrid && item.itemLocationHrid !== INVENTORY) gear[item.itemLocationHrid] = { itemHrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 };
        return { key: "worn", name: WORN, shared: true, loadout: null, gear };
    }
    return { key: loadout.id, name: loadout.name || "Loadout", shared: !loadout.actionTypeHrid, loadout, gear: loadoutGear(loadout, owned) };
}

// Loadouts the game never puts on by itself: made for a skill (or for all skills) with none of its kind
// ticked as the default. A second loadout beside a default one is a choice, not a slip.
// -> [{ id, name, skill (null: all skills) }]
export function loadoutsNotDefault(character) {
    const all = Object.entries(character?.characterLoadoutMap || {}).filter(([, l]) => l?.wearableMap).map(([id, l]) => ({ ...l, id: String(id) }));
    const out = [];
    for (const skill of [...SKILLING_SKILLS, ...LEVELING_SKILLS, null]) {
        const kind = all.filter((l) => (l.actionTypeHrid || "") === (skill ? skillType(skill) : ""));
        if (kind.length && !kind.some((l) => l.isDefault)) out.push({ id: kind[0].id, name: kind[0].name || "Loadout", skill });
    }
    return out;
}

// The character for one skill in a loadout's gear. loadout: null – as you are.
function whoIn(skill, loadout, gear, character, items, data, options) {
    if (!loadout) return skillingCharacter(character, items, data, options);
    const type = skillType(skill);
    const worn = new Map(Object.entries(gear).map(([slot, item]) => [slot, { ...item, itemLocationHrid: slot, count: 1 }]));
    const wearableMap = Object.fromEntries(Object.entries(gear).map(([slot, i]) => [slot, `${i.itemHrid}::${i.enhancementLevel}`]));
    const buffs = loadoutSkillBuffs({ ...loadout, wearableMap }, skill, data, character.characterTalismans);
    return skillingCharacter({ ...character, noncombatStats: null, equipmentActionTypeBuffsMap: { ...(character.equipmentActionTypeBuffsMap || {}), [type]: buffs } }, worn, data, options);
}

// skillingCharacter with every skill in the gear of its loadout. Buffs and drink slots are per action
// type there already; what isn't (the pouch, what the drinks give, the gear itself) is in own, by
// action type – the calculations read it with whoFor.
// loadoutOf(skill): another loadout than the skill's (a queued job names its own), or null.
export function whoByLoadout(character, items, data, { loadoutOf = null, ...options } = {}) {
    const who = skillingCharacter(character, items, data, options);
    if (!Object.keys(character?.characterLoadoutMap || {}).length) return who;
    const owned = ownedLevels(items, data);
    const out = { ...who, buffs: { ...(who.buffs || {}) }, slots: { ...who.slots }, drinks: { ...who.drinks }, sources: { ...who.sources, equipmentActionTypeBuffsMap: { ...(who.sources.equipmentActionTypeBuffsMap || {}) } }, own: {} };
    for (const skill of [...SKILLING_SKILLS, ...LEVELING_SKILLS]) {
        const named = loadoutOf?.(skill);
        const setup = named ? { loadout: named, gear: loadoutGear(named, owned) } : skillLoadout(skill, character, items, data, owned);
        if (!setup.loadout) continue; // none for it: as you are
        const type = skillType(skill);
        const its = whoIn(skill, setup.loadout, setup.gear, character, items, data, options);
        out.buffs[type] = its.buffs?.[type] || [];
        out.slots[type] = its.slots[type];
        out.sources.equipmentActionTypeBuffsMap[type] = its.sources.equipmentActionTypeBuffsMap?.[type] || [];
        out.own[type] = { concentration: its.concentration, pouch: its.pouch, equipped: its.equipped };
        // A loadout for one skill puts its own teas in the slots too as a job starts; one for all skills only holds gear.
        if (setup.loadout.actionTypeHrid === type) {
            out.slots[type] = drinkSlots(its.pouch, data);
            out.drinks[type] = (setup.loadout.drinkItemHrids || []).slice(0, out.slots[type]).filter(Boolean);
            out.own[type].teaLoadout = { id: String(setup.loadout.id ?? ""), name: setup.loadout.name || "Loadout" };
        }
    }
    return out;
}
