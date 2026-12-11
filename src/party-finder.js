// 🔍 Group finder (pure): the combat zones a party can fight in, the game's party lists
// boiled down to what matters for you (an empty slot your combat level fits, its role),
// and which zones and tiers are worth a look first.
//
// The game sends one list for one zone and tier at a time (view_party_list → party_list_updated);
// a list: partyInfoList[] of { party: { id, actionHrid, difficultyTier, hasRepeatLimit,
// repeatLimit, isPrivate, status, updatedAt }, partySlotMap: { id: { id, role, minCombatLevel,
// maxCombatLevel, characterID, isLeader, isReady } }, sharableCharacterMap: { id: { name } } }.

export const ROLE_NAMES = { any_role: "Any role", damage_dealer: "Damage", support: "Support", tank: "Tank" };
export const SEEN_MAX_AGE_MS = 12 * 3600 * 1000;
export const SUGGESTED_MAX = 8;

export const zoneTierKey = (zoneHrid, tier) => `${zoneHrid}|${Number(tier) || 0}`;

// The game's combat level (its getCombatLevel), from the skills' levels.
export function combatLevelFromSkills(levels) {
    const L = (s) => Number(levels[s]) || 0;
    const style = Math.max(L("melee"), L("ranged"), L("magic"));
    return Math.floor(0.1 * (L("stamina") + L("intelligence") + L("attack") + L("defense") + style) + 0.5 * Math.max(L("attack"), L("defense"), style));
}

// Your combat level as the game checks it against a slot: the server's combat unit when it
// came with the character, else worked out from the skills.
export function combatLevelOf(character) {
    const sent = Number(character?.combatUnit?.combatDetails?.combatLevel);
    if (sent > 0) return Math.floor(sent);
    const levels = {};
    for (const s of character?.characterSkills || []) levels[String(s.skillHrid).split("/").pop()] = Number(s.level) || 0;
    return combatLevelFromSkills(levels);
}

// Every combat zone a party can fight in, in the game's order: { zoneHrid, name, maxPartySize, isDungeon, tiers }.
export function partyZones(data) {
    return Object.values(data?.actionDetailMap || {})
        .filter((a) => a.type === "/action_types/combat" && (a.maxPartySize || 0) > 1)
        .sort((a, b) => (a.sortIndex || 0) - (b.sortIndex || 0))
        .map((a) => ({
            zoneHrid: a.hrid,
            name: a.name,
            maxPartySize: a.maxPartySize,
            isDungeon: !!a.combatZoneInfo?.isDungeon,
            tiers: Array.from({ length: (a.maxDifficulty || 0) + 1 }, (_, t) => t),
        }));
}

export const fitsSlot = (slot, level) => !slot.characterID && level >= (Number(slot.minCombatLevel) || 0) && level <= (Number(slot.maxCombatLevel) || Infinity);

// One party as the box shows it: its leader, each slot (in the game's order) and whether you fit one.
export function summarizeParty(info, level) {
    const slots = Object.values(info?.partySlotMap || {}).map((s) => ({
        role: s.role || "any_role",
        min: Number(s.minCombatLevel) || 0,
        max: Number(s.maxCombatLevel) || 0,
        taken: !!s.characterID,
        leader: !!s.isLeader,
        fits: fitsSlot(s, level),
    }));
    const leaderSlot = Object.values(info?.partySlotMap || {}).find((s) => s.isLeader);
    const leader = (leaderSlot && info?.sharableCharacterMap?.[leaderSlot.characterID]?.name) || "";
    const open = slots.filter((s) => s.fits);
    return {
        id: info?.party?.id ?? null,
        leader,
        isPrivate: !!info?.party?.isPrivate,
        repeat: info?.party?.hasRepeatLimit ? Number(info.party.repeatLimit) || 0 : null,
        slots,
        empty: slots.filter((s) => !s.taken).length,
        fits: open.length > 0,
        roles: [...new Set(open.map((s) => s.role))],
    };
}

// A party_list_updated message boiled down: { key, zoneHrid, tier, at, parties, withRoom, roles }.
export function summarizeList(message, level, at = Date.now()) {
    const infos = [...(message?.linkedPartyInfo ? [message.linkedPartyInfo] : []), ...(message?.partyInfoList || [])];
    const seen = new Set();
    const parties = [];
    for (const info of infos) {
        const id = info?.party?.id;
        if (id != null && seen.has(id)) continue;
        seen.add(id);
        parties.push(summarizeParty(info, level));
    }
    const room = parties.filter((p) => p.fits);
    return {
        key: zoneTierKey(message?.actionHrid, message?.difficultyTier),
        zoneHrid: message?.actionHrid || "",
        tier: Number(message?.difficultyTier) || 0,
        at,
        level,
        parties: parties.length,
        withRoom: room.length,
        roles: [...new Set(room.flatMap((p) => p.roles))],
    };
}

// What was seen, as kept: the newest per zone and tier, nothing older than maxAge.
export function keepSeen(seen, summary, now = Date.now(), maxAge = SEEN_MAX_AGE_MS) {
    const out = {};
    for (const [key, s] of Object.entries(seen || {})) if (s && now - s.at < maxAge) out[key] = s;
    if (summary) out[summary.key] = { zoneHrid: summary.zoneHrid, tier: summary.tier, at: summary.at, level: summary.level, parties: summary.parties, withRoom: summary.withRoom, roles: summary.roles };
    return out;
}

// Where to look first: the group zones and tiers where you do best on your own (the ⚔ plan's
// first look, every zone and tier with your loadout as it is), best first – and for the best few
// the tier above too, which a party may carry you through. zonesNow: [{ zoneHrid, tier,
// levelsPerDay, deathsPerHour }]. Returns [{ zoneHrid, tier, solo, up }].
export function suggestZones(zones, zonesNow, max = SUGGESTED_MAX) {
    const group = new Map();
    for (const z of zones || []) for (const t of z.tiers) group.set(zoneTierKey(z.zoneHrid, t), z);
    const solo = (zonesNow || []).filter((z) => group.has(zoneTierKey(z.zoneHrid, z.tier)) && z.levelsPerDay > 0).sort((a, b) => b.levelsPerDay - a.levelsPerDay);
    const soloOf = new Map(solo.map((z) => [zoneTierKey(z.zoneHrid, z.tier), z]));
    const out = [];
    const taken = new Set();
    const add = (zoneHrid, tier, up) => {
        const key = zoneTierKey(zoneHrid, tier);
        if (taken.has(key) || out.length >= max) return;
        taken.add(key);
        out.push({ zoneHrid, tier, solo: soloOf.get(key) || null, up });
    };
    for (const z of solo) {
        if (out.length >= max) break;
        add(z.zoneHrid, z.tier, false);
        const zone = group.get(zoneTierKey(z.zoneHrid, z.tier));
        if (zone.tiers.includes(z.tier + 1) && !soloOf.has(zoneTierKey(z.zoneHrid, z.tier + 1))) add(z.zoneHrid, z.tier + 1, true);
    }
    return out;
}

// How long ago, shortly: "now", "4m", "2h".
export function agoShort(ms, now = Date.now()) {
    const minutes = Math.round((now - ms) / 60000);
    if (minutes < 1) return "now";
    if (minutes < 90) return `${minutes}m`;
    return `${Math.round(minutes / 60)}h`;
}

// Where to look when the ⚔ plan has simulated the group zones (partyNow: your share in a party
// of 2 and 3 copies of you, [{ zoneHrid, tier, size, levelsPerDay, xpPerHour, lootPerHour,
// deathsPerHour }]): each zone and tier at its better party size, best first, with the duo and
// trio numbers and the solo one for the same zone and tier. soloBest: your best zone alone (any
// zone, group or not) – what a party has to beat. Returns { list: [{ zoneHrid, tier, best, duo,
// trio, solo, beats }], soloBest }.
export function suggestGroupZones(zones, partyNow, zonesNow, max = SUGGESTED_MAX) {
    const group = new Set();
    for (const z of zones || []) for (const t of z.tiers) group.add(zoneTierKey(z.zoneHrid, t));
    const soloBest = [...(zonesNow || [])].sort((a, b) => b.levelsPerDay - a.levelsPerDay)[0] || null;
    const soloOf = new Map((zonesNow || []).map((z) => [zoneTierKey(z.zoneHrid, z.tier), z]));
    const by = new Map();
    for (const r of partyNow || []) {
        const key = zoneTierKey(r.zoneHrid, r.tier);
        if (!group.has(key) || !(r.levelsPerDay > 0)) continue;
        const entry = by.get(key) || { zoneHrid: r.zoneHrid, tier: r.tier, duo: null, trio: null, solo: soloOf.get(key) || null };
        if (r.size === 2) entry.duo = r;
        if (r.size === 3) entry.trio = r;
        by.set(key, entry);
    }
    const list = [...by.values()].map((e) => {
        const best = [e.duo, e.trio].filter(Boolean).sort((a, b) => b.levelsPerDay - a.levelsPerDay)[0];
        return { ...e, best, beats: !!soloBest && best.levelsPerDay > soloBest.levelsPerDay };
    });
    list.sort((a, b) => b.best.levelsPerDay - a.best.levelsPerDay);
    return { list: list.slice(0, max), soloBest };
}
