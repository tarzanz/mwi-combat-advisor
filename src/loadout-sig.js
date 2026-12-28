// What Auto on the Pi (🩹 the Trial healer, 🌀 the Labyrinth) tells apart (pure): a loadout you changed
// – gear, talismans, abilities, triggers, food and drinks – and everything else that moves the numbers
// (levels, ability levels, house, achievements, buffs, what you own). pi/auto-run.mjs has how often.

// cyrb53: a fast 53-bit string hash.
export function hash(text) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// Only what you chose: no levels, and only the triggers of what is in it.
export function loadoutPart(profile) {
    const p = profile || {};
    const abilities = (p.abilities || []).map((a) => a?.hrid || null);
    const used = [...(p.food || []), ...(p.drinks || [])].map((x) => x?.hrid || x || null);
    const triggers = (map, hrids) => hrids.map((h) => (h && map?.[h]) || null);
    const gear = Object.entries(p.equipment || {}).filter(([, it]) => it?.hrid).map(([slot, it]) => `${slot}:${it.hrid}+${it.enhancementLevel || 0}`).sort();
    return { gear, talismans: p.talismans || [], abilities, used, triggers: [triggers(p.abilityTriggers, abilities), triggers(p.consumableTriggers, used)] };
}

// What changes the numbers: not the experience (it grows with every fight and cast), the skilling levels, how
// many of a piece you hold, buff timers, or where you fight now.
export function stableProfile(profile) {
    const p = profile || {};
    return {
        ...p,
        allLevels: null,
        allExperience: null,
        totalLevel: null,
        abilityExperience: null,
        currentZone: null,
        inventory: (p.inventory || []).map((i) => `${i.hrid}+${i.enhancementLevel || 0}`),
        extraBuffs: (p.extraBuffs || []).map((b) => [b.uniqueHrid, b.typeHrid, b.ratioBoost, b.flatBoost].join("|")),
    };
}

// 🩹 The Trial healer's input: everything that changes its analysis…
export const trialSig = (input) => hash(JSON.stringify({ ...input, who: null, you: stableProfile(input.you) }));
// …and only what you chose: the healer loadout, the budget and accuracy, the what-if tank.
export const trialLoadoutSig = (input) => hash(JSON.stringify([loadoutPart(input.you), input.settings || null, input.party?.tank || null]));
