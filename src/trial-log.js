// Guild trials as they went (pure): what the game says about the weekly trials, kept to build
// a trial feature on later – the skilling pool and its tiers, the combat fights tier by tier,
// the stats afterwards. The game sends a combat update many times a second, so those are kept
// as a short summary of everyone's HP every few seconds (and whenever a tier changes or someone
// falls); the skilling progress at most every few seconds (and on every new tier); the rest whole.
// From the start of the page: the guild's part of init_character_data.

export const TRIAL_TYPES = new Set([
    "new_guild_skilling",
    "guild_skilling_updated",
    "end_guild_skilling",
    "new_guild_battle",
    "guild_battle_updated",
    "end_guild_battle",
    "guild_trial_stats_updated",
    "guild_trial_signup_updated",
    "guild_updated",
    "guild_characters_updated",
    "guild_buffs_updated",
]);
export const SKILLING_EVERY_MS = 5000;
export const BATTLE_EVERY_MS = 5000;
export const RAW_MAX = 300 * 1024;
export const KEEP_MAX = 5000; // entries waiting for the Pi; the oldest go first
const TYPE_IN_RAW = /^\{"type":"([a-z_]+)"/;

export function makeTrialLog() {
    return { entries: [], skilling: null, battle: null };
}

// The message's type, if it is one of the trials' (cheap: no parse for the rest).
export function trialType(raw) {
    if (typeof raw !== "string") return null;
    const type = TYPE_IN_RAW.exec(raw.slice(0, 80))?.[1] || /"type":"([a-z_]+)"/.exec(raw.slice(0, 200))?.[1];
    if (type === "init_character_data") return type;
    return type && TRIAL_TYPES.has(type) ? type : null;
}

function push(log, entry) {
    log.entries.push(entry);
    if (log.entries.length > KEEP_MAX) log.entries.splice(0, log.entries.length - KEEP_MAX);
}
const cut = (raw) => (raw.length > RAW_MAX ? raw.slice(0, RAW_MAX) : raw);

// The guild's part of the character data: every guild* field, who you are, and the loadouts you
// signed up with.
export function guildPart(init) {
    const out = { character: init.character ? { id: init.character.id, name: init.character.name } : null };
    for (const [key, value] of Object.entries(init)) if (/^guild/.test(key) && key !== "guildChatHistory") out[key] = value;
    const me = init.guildCharacterMap?.[init.character?.id];
    const ids = [me?.signedUpSkillingLoadoutID, me?.signedUpCombatLoadoutID].filter((id) => id);
    if (ids.length) out.signedUpLoadouts = Object.fromEntries(ids.map((id) => [id, init.characterLoadoutMap?.[id] ?? null]));
    return out;
}

const unit = (u) => [u.cHP, u.mHP, u.cMP, u.mMP];

// One message from the game. data: the parsed message when the caller has it (else parsed here
// when needed).
export function noteTrialMessage(log, raw, now = Date.now(), data = null) {
    const type = trialType(raw);
    if (!type) return false;
    const parsed = () => data || (data = JSON.parse(raw));
    if (type === "init_character_data") {
        const init = parsed();
        if (!init.guild && !init.guildCharacterMap) return false;
        push(log, { at: now, type: "guild_init", data: guildPart(init) });
        return true;
    }
    if (type === "guild_skilling_updated") {
        const msg = parsed();
        const last = log.skilling;
        const newTier = !last || msg.tier !== last.tier || msg.trialHrid !== last.trialHrid;
        if (!newTier && now - last.at < SKILLING_EVERY_MS) {
            log.skilling = { ...last, pending: raw };
            return false;
        }
        log.skilling = { at: now, tier: msg.tier, trialHrid: msg.trialHrid, pending: null };
        push(log, { at: now, type, raw: cut(raw) });
        return true;
    }
    if (type === "end_guild_skilling" && log.skilling?.pending) {
        push(log, { at: now, type: "guild_skilling_updated", raw: cut(log.skilling.pending), last: true });
        log.skilling = null;
    }
    if (type === "new_guild_battle") {
        const msg = parsed();
        log.battle = {
            at: now,
            tier: msg.tier,
            p: Object.fromEntries((msg.players || []).map((u, i) => [i, [u.currentHitpoints, u.maxHitpoints, u.currentManapoints, u.maxManapoints]])),
            m: Object.fromEntries((msg.monsters || []).map((u, i) => [i, [u.currentHitpoints, u.maxHitpoints, u.currentManapoints, u.maxManapoints]])),
            dirty: false,
        };
    }
    if (type === "guild_battle_updated") {
        const msg = parsed();
        const b = log.battle || (log.battle = { at: 0, tier: msg.tier, p: {}, m: {}, dirty: false });
        let fell = false;
        const tierChanged = msg.tier != null && msg.tier !== b.tier;
        if (tierChanged) Object.assign(b, { tier: msg.tier, p: {}, m: {} });
        for (const [side, map] of [["p", msg.pMap], ["m", msg.mMap]]) {
            for (const [i, u] of Object.entries(map || {})) {
                const before = b[side][i];
                b[side][i] = unit(u);
                if (before && before[0] > 0 && u.cHP <= 0) fell = true;
            }
        }
        b.dirty = true;
        if (!tierChanged && !fell && now - b.at < BATTLE_EVERY_MS) return false;
        b.at = now;
        b.dirty = false;
        push(log, { at: now, type: "guild_battle_hp", data: { tier: b.tier, battleId: msg.battleId ?? null, p: { ...b.p }, m: { ...b.m }, ...(fell ? { fell: true } : {}) } });
        return true;
    }
    if (type === "end_guild_battle" && log.battle?.dirty) {
        push(log, { at: now, type: "guild_battle_hp", data: { tier: log.battle.tier, p: { ...log.battle.p }, m: { ...log.battle.m }, last: true } });
        log.battle.dirty = false;
    }
    push(log, { at: now, type, raw: cut(raw) });
    return true;
}

// The entries to send now: at most count, and about maxBytes of them.
export function takeBatch(log, count = 300, maxBytes = 1.5 * 1024 * 1024) {
    let bytes = 0, n = 0;
    while (n < log.entries.length && n < count) {
        const size = (log.entries[n].raw?.length || 0) + (log.entries[n].data ? JSON.stringify(log.entries[n].data).length : 0) + 60;
        if (n > 0 && bytes + size > maxBytes) break;
        bytes += size;
        n++;
    }
    return log.entries.slice(0, n);
}
export function dropSent(log, sent) {
    const gone = new Set(sent);
    log.entries = log.entries.filter((e) => !gone.has(e));
}

// The Pi's check of one entry.
export function validTrialEntry(e) {
    return !!e && typeof e === "object" && Number.isFinite(e.at) && typeof e.type === "string" && /^[a-z_]{1,60}$/.test(e.type) && (e.raw === undefined || (typeof e.raw === "string" && e.raw.length <= RAW_MAX)) && (e.raw !== undefined || (e.data && typeof e.data === "object"));
}
