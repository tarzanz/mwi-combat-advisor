// Your fights as they went (pure): each fight in the game's Loot & XP Log – zone, tier, how
// long, XP and drops – with the party it was fought in, so the 🔍 group finder can set what
// solo, duo and trio really gave against what the simulation said. The party comes from the
// game's party_updated messages (partyInfo.party.status "battling"), kept as sessions: a
// fight counts as a party fight when a session covers at least half of it.

export const SESSIONS_KEPT = 40;
export const FIGHTS_KEPT = 300;

const ms = (t) => {
    const n = typeof t === "number" ? t : Date.parse(t);
    return Number.isFinite(n) ? n : null;
};

export const isCombatAction = (hrid) => /^\/actions\/combat\//.test(String(hrid || ""));

// A party as a session: { partyId, zoneHrid, tier, size }, or null when it isn't fighting.
export function partyFighting(partyInfo) {
    const party = partyInfo?.party;
    if (!party || party.status !== "battling") return null;
    const size = Object.values(partyInfo.partySlotMap || {}).filter((s) => s?.characterID).length;
    return { partyId: party.id ?? null, zoneHrid: party.actionHrid || "", tier: Number(party.difficultyTier) || 0, size: Math.max(1, size) };
}

// The sessions after a party message at now: a fight that starts opens one, one that stops (or
// another party, zone, tier or size) closes the one open.
export function trackSessions(sessions, partyInfo, now) {
    const list = (sessions || []).map((s) => ({ ...s }));
    const open = list.find((s) => s.end === null);
    const fighting = partyFighting(partyInfo);
    const same = (a, b) => a && b && a.partyId === b.partyId && a.zoneHrid === b.zoneHrid && a.tier === b.tier && a.size === b.size;
    if (open && !same(open, fighting)) open.end = now;
    if (fighting && !same(open, fighting)) list.push({ ...fighting, start: now, end: null });
    return list.slice(-SESSIONS_KEPT);
}

// The session that covers at least half of [start, end], if any.
function sessionFor(sessions, start, end, now) {
    const length = Math.max(1, end - start);
    let best = null;
    let bestCover = 0;
    for (const s of sessions || []) {
        const cover = Math.min(end, s.end ?? now) - Math.max(start, s.start);
        if (cover > bestCover) {
            best = s;
            bestCover = cover;
        }
    }
    return best && bestCover >= length / 2 ? best : null;
}

const KNOWN = new Set(["actionHrid", "startTime", "endTime", "drops", "xpGains"]);

// The log's finished fights as records: { key, zoneHrid, tier, size, start, end, hours, xp, drops, extra }.
// tier: the log's own if it has one, else the party's, else the job's (actions: the character's
// actions by id, as the game sent them), else null. extra: the entry's other plain fields, kept to
// learn what the game puts there.
export function fightRecords(lootLog, sessions, actions, now) {
    const out = [];
    for (const e of lootLog || []) {
        if (!isCombatAction(e?.actionHrid)) continue;
        const start = ms(e.startTime);
        const end = ms(e.endTime);
        if (start === null || end === null || end <= start) continue;
        const session = sessionFor(sessions, start, end, now);
        const action = (actions || []).find((a) => a && a.id === e.characterActionId);
        const tier = e.difficultyTier ?? session?.tier ?? action?.difficultyTier ?? null;
        const extra = {};
        for (const [k, v] of Object.entries(e)) if (!KNOWN.has(k) && (v === null || ["string", "number", "boolean"].includes(typeof v))) extra[k] = v;
        out.push({
            key: `${e.actionHrid}|${start}`,
            zoneHrid: e.actionHrid,
            tier: tier === null ? null : Number(tier) || 0,
            size: session ? session.size : 1,
            start,
            end,
            hours: (end - start) / 3600000,
            xp: { ...(e.xpGains || {}) },
            drops: { ...(e.drops || {}) },
            extra,
        });
    }
    return out;
}

// Fights kept: the newest per key, newest first, at most FIGHTS_KEPT.
export function mergeFights(a, b) {
    const byKey = new Map();
    for (const f of [...(a || []), ...(b || [])]) if (f?.key) byKey.set(f.key, f);
    return [...byKey.values()].sort((x, y) => y.start - x.start).slice(0, FIGHTS_KEPT);
}

export const validFight = (f) =>
    !!f && typeof f.key === "string" && f.key.length < 200 && isCombatAction(f.zoneHrid) && Number.isFinite(f.start) && Number.isFinite(f.end) && f.end > f.start && Number.isFinite(f.size) && f.size >= 1 && f.size <= 5;

// What the simulation said for the fight's zone, tier and party size (the ⚔ plan's zonesNow / partyNow).
export function simulatedFor(fight, zonesNow, partyNow) {
    if (fight.tier === null) return null;
    const list = fight.size > 1 ? partyNow : zonesNow;
    return (list || []).find((z) => z.zoneHrid === fight.zoneHrid && z.tier === fight.tier && (fight.size > 1 ? z.size === fight.size : true)) || null;
}

export const sizeName = (n) => (n <= 1 ? "solo" : n === 2 ? "duo" : n === 3 ? "trio" : `party of ${n}`);
