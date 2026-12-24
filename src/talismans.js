// Talismans and belts (pure): what the talismans in your belt's slots give, as combat or skilling
// stats. The belt decides how many slots count (talismanSlots) and raises every modifier
// (talismanPower, more with its +level). The same modifier on two talismans adds up; of a unique one
// (✦, the "special" group) only the highest grade counts. As the Game Guide's Talismans tab has it.
// A talisman here: { id, slotIndex (0: in the bag), modifiers: [{ hrid, grade }] }.

const TARGET = "/talisman_modifier_targets/";
const SPECIAL = "/talisman_modifier_groups/special";
const COMBAT_TYPE = "/talisman_types/combat";
export const FIRST_BELT = "/items/talisman_belt";

const isUnique = (detail) => detail?.groupHrid === SPECIAL;
const statName = (key) => key.charAt(0).toLowerCase() + key.slice(1);

// The game's talisman ({ id, talismanTypeHrid, slotIndex, modifiers }) in short.
export const fromGame = (t) => ({ id: t.id ?? null, type: t.talismanTypeHrid || null, slotIndex: t.slotIndex || 0, modifiers: (t.modifiers || []).map((m) => ({ hrid: m.hrid, grade: m.grade || 1 })) });
export const wornTalismans = (list) => (list || []).map(fromGame).filter((t) => t.slotIndex > 0).sort((a, b) => a.slotIndex - b.slotIndex);

// A loadout's talismans: talismanIdMap { slot: id } out of the ones you have.
export function loadoutTalismans(loadout, list) {
    const byId = new Map((list || []).map((t) => [String(t.id), t]));
    return Object.entries(loadout?.talismanIdMap || {})
        .filter(([, id]) => id && byId.has(String(id)))
        .map(([slot, id]) => ({ ...fromGame(byId.get(String(id))), slotIndex: Number(slot) }));
}

// { slots, power } of a belt ({ hrid, enhancementLevel }), none: no slots.
export function beltGives(belt, data) {
    const detail = belt?.hrid && data?.itemDetailMap?.[belt.hrid]?.equipmentDetail;
    if (!detail) return { slots: 0, power: 0 };
    const multiplier = data.enhancementLevelTotalBonusMultiplierTable?.[belt.enhancementLevel || 0] || 0;
    return { slots: detail.combatStats?.talismanSlots || 0, power: (detail.combatStats?.talismanPower || 0) + multiplier * (detail.combatEnhancementBonuses?.talismanPower || 0) };
}

// One modifier's stats at a grade: { stat: value }. target: "combat_stat" or "noncombat_stat".
export function modifierStats(hrid, grade, power, data, target) {
    const detail = data?.talismanModifierDetailMap?.[hrid];
    if (!detail || detail.targetHrid !== TARGET + target) return {};
    const value = (detail.gradeValues?.[grade - 1] || 0) * (1 + power);
    return Object.fromEntries((detail.keys || []).map((key) => [statName(key), value]));
}

// The stats the talismans in the belt's slots give together.
export function talismanStats(talismans, belt, data, target = "combat_stat") {
    const { slots, power } = beltGives(belt, data);
    const counted = [];
    const uniques = new Map(); // hrid -> the best grade
    for (const t of talismans || []) {
        if (!(t.slotIndex >= 1 && t.slotIndex <= slots)) continue;
        for (const m of t.modifiers) {
            if (isUnique(data?.talismanModifierDetailMap?.[m.hrid])) uniques.set(m.hrid, Math.max(m.grade, uniques.get(m.hrid) || 0));
            else counted.push(m);
        }
    }
    for (const [hrid, grade] of uniques) counted.push({ hrid, grade });
    const out = {};
    for (const m of counted) for (const [stat, value] of Object.entries(modifierStats(m.hrid, m.grade, power, data, target))) out[stat] = (out[stat] || 0) + value;
    return out;
}

// A belt with more slots: the free ones filled with your other combat talismans, the highest grades first.
export function fillSlots(talismans, bag, slots) {
    const out = (talismans || []).filter((t) => t.slotIndex <= slots);
    const used = new Set(out.map((t) => String(t.id)));
    const grades = (t) => t.modifiers.reduce((sum, m) => sum + m.grade, 0);
    const free = (bag || []).filter((t) => !used.has(String(t.id))).sort((a, b) => grades(b) - grades(a));
    for (let slot = 1; slot <= slots && free.length; slot++) if (!out.some((t) => t.slotIndex === slot)) out.push({ ...free.shift(), slotIndex: slot });
    return out;
}
export const combatTalismans = (list) => (list || []).filter((t) => t.talismanTypeHrid === COMBAT_TYPE).map(fromGame);

// The combat modifiers a talisman can roll: [{ hrid, name, unique, weight, chance, stats at the grade }].
export function combatModifiers(data, grade, power) {
    const all = Object.values(data?.talismanModifierDetailMap || {}).filter((m) => m.talismanTypeHrid === COMBAT_TYPE);
    const total = all.reduce((sum, m) => sum + (m.weight || 0), 0);
    return all.sort((a, b) => a.sortIndex - b.sortIndex).map((m) => ({ hrid: m.hrid, name: m.name, unique: isUnique(m), chance: total > 0 ? (m.weight || 0) / total : 0, stats: modifierStats(m.hrid, grade, power, data, "combat_stat") }));
}

// A new modifier rolls G1–G3, each grade half as likely as the one below: 4/7, 2/7, 1/7; the grades give
// 1, 1.5 and 2 times G1, G6 4 times. So on average this share of what the G6 modifier gives.
export const NEW_ROLL_OF_G6 = ((4 * 1 + 2 * 1.5 + 1 * 2) / 7) / 4;
