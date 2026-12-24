// A library of other players (pure): what the game shows of them when you open a profile
// (profile_shared: levels, worn gear, abilities, house, achievements, shrine buffs) or a trial
// sign-up's loadout (loadout_shared: that loadout's gear, abilities, triggers, food), kept per name
// and classed by what they fight with – magic, ranged, melee – and as what – support (heals), tank
// (a shield, threat abilities) – or as skilling (no combat weapon on). Used as real teammates in the
// 🩹 Trial healer instead of copies of you.

import { wornTalismans } from "./talismans.js";
import { cloneProfile, combatLevel, styleOfItem } from "./profile.js";

const COMBAT_SKILLS = ["stamina", "intelligence", "attack", "melee", "defense", "ranged", "magic"];
// Support heals others: Quick Aid, Rejuvenate, Revive (Heal and Minor Heal only heal yourself).
const SUPPORT_ABILITIES = new Set(["/abilities/quick_aid", "/abilities/rejuvenate", "/abilities/revive"]);
// A tank draws the monsters' attacks: threat – from Provoke or Taunt, or from gear with threat (the
// bulwarks, Anchorbound plate). Toughness, Invincible and the like only make you hard to kill, and
// any style uses them – and a name with "shield" says nothing (Arcane Shield is a ranged off-hand).
const TANK_ABILITIES = new Set(["/abilities/provoke", "/abilities/taunt"]);
// Bumped when the classes change: older records are classed again.
export const CLASS_VERSION = 3;
export const ALLIES_KEPT = 5000;
// Skilling gear is told by the armour, not the weapon (a weapon often stays on while skilling): two or
// more of these with skilling stats and no combat stats.
const ARMOUR = ["head", "body", "legs", "feet"];

const slotOf = (location) => String(location || "").split("/").pop();

function equipmentOf(wearableItemMap) {
    const out = {};
    for (const item of Object.values(wearableItemMap || {})) {
        const slot = slotOf(item?.itemLocationHrid);
        if (!slot || !item.itemHrid) continue;
        out[slot] = { hrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 };
    }
    return out;
}

function abilitiesOf(equipped, data) {
    const list = [...(equipped || [])].filter((a) => a?.abilityHrid).sort((a, b) => (a.slotNumber ?? 0) - (b.slotNumber ?? 0));
    const out = [null, null, null, null, null];
    let next = 1;
    for (const a of list) {
        const entry = { hrid: a.abilityHrid, level: a.level || 1 };
        if (data?.abilityDetailMap?.[a.abilityHrid]?.isSpecialAbility) out[0] = entry;
        else if (next <= 4) out[next++] = entry;
    }
    return out;
}

// From the game's profile_shared message's profile.
export function allyFromProfile(profile, data, at = Date.now()) {
    const name = profile?.sharableCharacter?.name;
    if (!name) return null;
    const levels = {};
    const skills = {}; // the other skills (milking … enhancing): where they'd do most in a skilling trial
    for (const s of profile.characterSkills || []) {
        const skill = String(s.skillHrid || "").split("/").pop();
        if (COMBAT_SKILLS.includes(skill)) levels[skill] = s.level || 1;
        else if (skill && skill !== "total_level") skills[skill] = s.level || 1;
    }
    const achievements = {};
    for (const a of profile.characterAchievements || []) if (a?.isCompleted) achievements[a.achievementHrid] = true;
    const house = {};
    for (const r of Object.values(profile.characterHouseRoomMap || {})) if (r?.houseRoomHrid) house[r.houseRoomHrid] = r.level || 0;
    return classify(
        {
            name,
            at,
            levels: Object.keys(levels).length ? levels : null,
            skills: Object.keys(skills).length ? skills : null,
            worn: profile.wearableItemMap ? { equipment: equipmentOf(profile.wearableItemMap), abilities: abilitiesOf(profile.equippedAbilities, data), talismans: wornTalismans(profile.slottedTalismans) } : null,
            house,
            achievements,
            guildBuffs: profile.guildBuffLevelMap || {},
        },
        data,
    );
}

// From the game's loadout_shared message's loadout (a trial sign-up's View Loadout): a combat loadout.
export function allyFromLoadout(loadout, data, at = Date.now()) {
    const name = loadout?.sharableCharacter?.name;
    if (!name || !loadout.hasLoadout || loadout.actionTypeHrid !== "/action_types/combat") return null;
    return classify(
        {
            name,
            at,
            loadout: {
                at,
                equipment: equipmentOf(loadout.wearableItemMap),
                abilities: abilitiesOf(loadout.equippedAbilities, data),
                talismans: wornTalismans(loadout.slottedTalismans),
                abilityTriggers: loadout.abilityCombatTriggersMap || {},
                consumableTriggers: loadout.consumableCombatTriggersMap || {},
            },
        },
        data,
    );
}

// A newer sighting over an older record: each part from whichever saw it last.
export function mergeAlly(old, fresh, data) {
    if (!old) return fresh;
    if (!fresh) return old;
    const pick = (key) => (fresh[key] !== undefined && fresh[key] !== null ? fresh[key] : old[key]);
    return classify({ ...old, ...fresh, at: Math.max(old.at || 0, fresh.at || 0), levels: pick("levels"), skills: pick("skills"), worn: pick("worn"), loadout: pick("loadout"), house: pick("house"), achievements: pick("achievements"), guildBuffs: pick("guildBuffs") }, data);
}

export function mergeAllies(list, fresh, data) {
    const byName = new Map((list || []).map((a) => [a.name, a]));
    for (const a of fresh || []) if (a?.name) byName.set(a.name, mergeAlly(byName.get(a.name), a, data));
    return [...byName.values()].sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, ALLIES_KEPT);
}

// The gear and abilities the record fights with: the trial loadout when seen, else what they wore –
// unless that was skilling gear (then nothing: the trial healer takes a copy for them instead).
// A profile without a weapon (equipment hidden, or none on) isn't a fighting set either.
export const fightingSet = (ally) => ally?.loadout || (ally?.worn && !ally.wornSkilling && (ally.worn.equipment?.main_hand || ally.worn.equipment?.two_hand) ? ally.worn : null);

const skillingPiece = (item) => {
    const detail = item?.equipmentDetail;
    if (!detail) return false;
    const combat = Object.values(detail.combatStats || {}).some((v) => typeof v === "number" && v > 0);
    const skilling = Object.values(detail.noncombatStats || {}).some((v) => typeof v === "number" && v > 0);
    return skilling && !combat;
};
export function wearsSkilling(equipment, data) {
    return ARMOUR.filter((slot) => equipment?.[slot] && skillingPiece(data?.itemDetailMap?.[equipment[slot].hrid])).length >= 2;
}

// What they fight with and as what. style: magic / ranged / melee / null; roles: support, tank, skilling.
export function classify(ally, data) {
    ally = { ...ally, wornSkilling: !!ally.worn && wearsSkilling(ally.worn.equipment, data) };
    const set = fightingSet(ally) || ally.worn;
    const items = data?.itemDetailMap || {};
    const eq = set?.equipment || {};
    const weapon = eq.main_hand || eq.two_hand || null;
    const style = weapon ? styleOfItem(items[weapon.hrid]) : null;
    const roles = [];
    const abilities = (set?.abilities || []).filter(Boolean).map((a) => a.hrid);
    let healingAmp = 0;
    for (const g of Object.values(eq)) healingAmp += items[g.hrid]?.equipmentDetail?.combatStats?.healingAmplify || 0;
    if (abilities.some((h) => SUPPORT_ABILITIES.has(h)) || healingAmp >= 0.1) roles.push("support");
    let threat = 0;
    for (const g of Object.values(eq)) threat += items[g.hrid]?.equipmentDetail?.combatStats?.threat || 0;
    if (threat > 0 || abilities.some((h) => TANK_ABILITIES.has(h))) roles.push("tank");
    if (ally.wornSkilling && !ally.loadout) roles.push("skilling");
    const level = ally.levels ? combatLevel({ stamina: 1, intelligence: 1, attack: 1, melee: 1, defense: 1, ranged: 1, magic: 1, ...ally.levels }) : null;
    return { ...ally, class: { style, roles, v: CLASS_VERSION }, combatLevel: level === null ? null : Math.floor(level) };
}

export function classLabel(ally) {
    const c = ally?.class || {};
    const parts = [c.style || (c.roles?.includes("skilling") ? null : "?"), ...(c.roles || [])].filter(Boolean);
    return parts.join(" · ") || "?";
}

// The record as a fighter for the simulation (profile.js's shape), on a base profile for what the
// record lacks (levels when only a loadout was seen: the base's). null when it has nothing to fight with.
export function allyProfile(ally, base) {
    const set = fightingSet(ally);
    if (!set || !base) return null;
    const p = cloneProfile(base);
    p.levels = { ...p.levels, ...(ally.levels || {}) };
    p.equipment = { ...set.equipment };
    p.talismans = set.talismans || [];
    p.talismanBag = [];
    p.abilities = set.abilities.map((a) => (a ? { ...a } : null));
    p.abilityTriggers = { ...(set.abilityTriggers || {}) };
    p.consumableTriggers = { ...(set.consumableTriggers || {}) };
    p.food = [];
    p.drinks = [];
    p.houseRooms = ally.house || {};
    p.achievements = ally.achievements || {};
    p.extraBuffs = [];
    p.name = ally.name;
    return p;
}

// What the list needs of a record (the Pi's index; the full record is fetched when a party needs it).
export function allyIndex(ally) {
    return { name: ally.name, at: ally.at, class: ally.class, combatLevel: ally.combatLevel ?? null, loadout: !!ally.loadout, fights: !!fightingSet(ally), skills: ally.skills || null };
}
