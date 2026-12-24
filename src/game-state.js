// Listens to the game's WebSocket and keeps a copy of the parts of the
// character that matter for combat and skilling: skills, equipment, inventory, abilities,
// consumable slots, triggers, house rooms, achievements, buffs and saved loadouts.

const INTERESTING = new RegExp(
    '"type":"(' +
        [
            "init_character_data",
            "items_updated",
            "action_completed",
            "abilities_updated",
            "talismans_updated",
            "skills_updated",
            "character_stats_updated",
            "action_type_consumable_slots_updated",
            "all_combat_triggers_updated",
            "combat_triggers_updated",
            "actions_updated",
            "achievements_updated",
            "community_buffs_updated",
            "moo_pass_buffs_updated",
            "personal_buffs_updated",
            "guild_buffs_updated",
            "house_rooms_updated",
            "achievement_buffs_updated",
            "consumable_buffs_updated",
            "equipment_buffs_updated",
            "market_listings_updated",
            "market_item_order_books_updated",
            "loot_log_updated",
            "loadouts_updated",
            "labyrinth_updated",
            "character_info_updated",
            "setting_updated",
            "quests_updated",
            "party_list_updated",
            "party_updated",
        ].join("|") +
        ')"'
);

// The buffs the game keeps per action type (skilling speed, efficiency, XP...).
// Any of these messages can carry any of the maps.
const BUFF_MAPS = [
    "mooPassActionTypeBuffsMap",
    "communityActionTypeBuffsMap",
    "houseActionTypeBuffsMap",
    "guildActionTypeBuffsMap",
    "achievementActionTypeBuffsMap",
    "consumableActionTypeBuffsMap",
    "equipmentActionTypeBuffsMap",
    "personalActionTypeBuffsMap",
];

const listeners = new Set();

// Order books arrive only when the player opens an item on the market, so the
// last ones seen are kept across reloads for a day.
const BOOKS_KEY = "mwia-order-books";
const BOOK_MAX_AGE_MS = 24 * 3600 * 1000;
const MAX_BOOKS = 150;

function loadOrderBooks() {
    try {
        const saved = JSON.parse(localStorage.getItem(BOOKS_KEY) || "{}");
        return new Map(Object.entries(saved).filter(([, book]) => Date.now() - book.at < BOOK_MAX_AGE_MS));
    } catch {
        return new Map();
    }
}

function saveOrderBooks() {
    const newest = [...state.orderBooks].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_BOOKS);
    state.orderBooks = new Map(newest);
    try {
        localStorage.setItem(BOOKS_KEY, JSON.stringify(Object.fromEntries(newest)));
    } catch {
        // kept for this session only
    }
}

const normalizeOrder = (order) =>
    Array.isArray(order)
        ? { price: Number(order[0]) || 0, quantity: Number(order[1]) || 0 }
        : { price: Number(order?.price) || 0, quantity: Number(order?.quantity ?? (order?.orderQuantity ?? 0) - (order?.filledQuantity ?? 0)) || 0 };

// The game sends one book per +level (orderBooks[level]) and each level's
// tradable range (priceBandMins / priceBandMaxs by level). +0's asks and bids
// sit on the entry itself; other levels with orders under levels.
function applyOrderBook(data) {
    const payload = data.marketItemOrderBooks ?? data;
    if (!payload.itemHrid || !payload.orderBooks) return;
    const sides = (book) => ({
        asks: (book?.asks || []).map(normalizeOrder).filter((o) => o.quantity > 0),
        bids: (book?.bids || []).map(normalizeOrder).filter((o) => o.quantity > 0),
    });
    const levels = {};
    const seen = [];
    for (const [level, book] of Object.entries(payload.orderBooks)) {
        if (!book) continue;
        seen.push(Number(level));
        const both = sides(book);
        if (Number(level) > 0 && (both.asks.length || both.bids.length)) levels[Number(level)] = both;
    }
    const bands = {};
    for (const level of new Set([...Object.keys(payload.priceBandMins || {}), ...Object.keys(payload.priceBandMaxs || {})])) {
        const max = Number(payload.priceBandMaxs?.[level]) || 0;
        bands[Number(level)] = { min: Number(payload.priceBandMins?.[level]) || 0, max: max > 0 ? max : null };
    }
    state.orderBooks.set(payload.itemHrid, { at: Date.now(), ...sides(payload.orderBooks[0] ?? payload.orderBooks["0"]), levels, seen, bands });
    saveOrderBooks();
}

// One +level's order book: { at, asks, bids, range: { min, max } | null }, or
// null when the item hasn't been opened on the market, or the game sent no
// book for that +level (an empty book means nobody is at that level).
export function orderBookAt(itemHrid, level = 0) {
    const entry = state.orderBooks.get(itemHrid);
    if (!entry || (level && !entry.seen?.includes(level))) return null;
    const both = level ? entry.levels[level] || { asks: [], bids: [] } : entry;
    const band = entry.bands?.[level];
    return { at: entry.at, asks: both.asks, bids: both.bids, range: band ? { min: band.min, max: band.max ?? Infinity } : null };
}

export const listingDone = (listing) =>
    !!(listing.isDone || listing.isCancelled || listing.isCanceled || listing.isExpired) || /(cancel|complete|expire|closed|done)/i.test(String(listing.status ?? ""));

// The player's own market orders: a full list, or only the changed ones.
function applyListings(data) {
    const full = data.myMarketListings ?? data.marketListings;
    if (Array.isArray(full)) {
        state.character.myMarketListings = full.filter((listing) => !listingDone(listing));
        return;
    }
    const listings = [...(state.character.myMarketListings || [])];
    for (const listing of data.endMarketListings || []) {
        const index = listings.findIndex((other) => other.id === listing.id);
        if (index >= 0) listings.splice(index, 1);
        if (!listingDone(listing)) listings.push(listing);
    }
    state.character.myMarketListings = listings;
}

export const state = {
    character: null, // the latest init_character_data, patched by later messages
    items: new Map(), // hash/id -> character item
    lootLog: null, // the game's Loot & XP Log, as last sent
    labyrinth: null, // the Labyrinth run, as last sent: { isActive, currentFloor, roomData: rows of { roomType, monsterHrid, recommendedLevel, isCleared } or null (fog) }
    partyList: null, // the party list last shown in Find Party (party_list_updated), as sent
    orderBooks: loadOrderBooks(), // itemHrid -> { at, asks, bids (+0), levels: { level: { asks, bids } }, seen: [levels sent], bands: { level: { min, max } } }, from viewing it on the market
    updatedAt: 0,
};

export function onStateChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

function itemKey(item) {
    if (item.hash) return "h:" + item.hash;
    if (item.id !== undefined && item.id !== null) return "i:" + item.id;
    return `x:${item.itemHrid}:${item.itemLocationHrid}:${item.enhancementLevel || 0}`;
}

// What an update changes, before it is applied: [{ itemHrid, level, location, delta }].
function itemChanges(updates) {
    const changes = [];
    for (const item of updates || []) {
        if (!item) continue;
        const prev = state.items.get(itemKey(item));
        const before = prev?.count ?? 0;
        const after = item.count ?? before;
        if (after === before) continue;
        changes.push({ itemHrid: item.itemHrid ?? prev?.itemHrid, level: Number(item.enhancementLevel ?? prev?.enhancementLevel) || 0, location: item.itemLocationHrid ?? prev?.itemLocationHrid, delta: after - before });
    }
    return changes;
}

function applyItems(updates) {
    for (const item of updates || []) {
        if (!item) continue;
        const key = itemKey(item);
        if (item.count === 0) state.items.delete(key);
        else state.items.set(key, item.hash ? item : { ...(state.items.get(key) || {}), ...item });
    }
}

function mergeAbilities(updates) {
    if (!state.character || !Array.isArray(updates)) return;
    const abilities = [...(state.character.characterAbilities || [])];
    for (const updated of updates) {
        const index = abilities.findIndex((a) => a.abilityHrid === updated.abilityHrid);
        if (index === -1) abilities.push(updated);
        else abilities[index] = updated;
    }
    state.character.characterAbilities = abilities;
}

function mergeSkills(updates) {
    if (!state.character || !Array.isArray(updates)) return;
    const skills = state.character.characterSkills || [];
    for (const updated of updates) {
        const skill = skills.find((s) => s.skillHrid === updated.skillHrid);
        if (skill) Object.assign(skill, updated);
        else skills.push(updated);
    }
    state.character.characterSkills = skills;
}

function mergeActions(updates) {
    if (!state.character || !Array.isArray(updates)) return;
    let actions = [...(state.character.characterActions || [])];
    for (const action of updates) {
        actions = actions.filter((a) => a.id !== action.id);
        if (!action.isDone) actions.push(action);
    }
    actions.sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0));
    state.character.characterActions = actions;
}

const QUEST_GONE = new Set(["/quest_status/claimed", "/quest_status/discarded"]);
function mergeQuests(updates) {
    if (!state.character || !Array.isArray(updates)) return;
    const quests = new Map((state.character.characterQuests || []).map((q) => [q.id, q]));
    for (const quest of updates) {
        if (QUEST_GONE.has(quest.status)) quests.delete(quest.id);
        else quests.set(quest.id, quest);
    }
    state.character.characterQuests = [...quests.values()];
}

function copyFields(data, fields) {
    for (const field of fields) {
        if (data[field] !== undefined) state.character[field] = data[field];
    }
}

function handle(data) {
    // For listeners: what an item update changed (the job log counts what an action used and made).
    const extra = {};
    if (data.type === "init_character_data") {
        state.character = data;
        state.labyrinth = data.labyrinth || null;
        state.items = new Map();
        applyItems(data.characterItems);
    } else if (data.type === "market_item_order_books_updated") {
        applyOrderBook(data);
    } else if (!state.character) {
        return;
    } else {
        switch (data.type) {
            case "items_updated":
                extra.changes = itemChanges(data.endCharacterItems);
                applyItems(data.endCharacterItems);
                break;
            case "action_completed":
                extra.changes = itemChanges(data.endCharacterItems);
                applyItems(data.endCharacterItems);
                if (data.endCharacterAction) mergeActions([data.endCharacterAction]);
                mergeSkills(data.endCharacterSkills);
                mergeAbilities(data.endCharacterAbilities);
                mergeQuests(data.endCharacterQuests);
                break;
            case "talismans_updated": {
                const kept = new Map((state.character.characterTalismans || []).map((t) => [t.id, t]));
                for (const id of data.deletedTalismanIds || []) kept.delete(id);
                for (const t of data.endCharacterTalismans || []) kept.set(t.id, t);
                state.character.characterTalismans = [...kept.values()];
                break;
            }
            case "abilities_updated":
                mergeAbilities(data.endCharacterAbilities);
                break;
            case "skills_updated":
                if (data.characterSkills) state.character.characterSkills = data.characterSkills;
                mergeSkills(data.endCharacterSkills);
                break;
            case "character_stats_updated":
                copyFields(data, ["combatUnit", "noncombatStats"]);
                break;
            case "action_type_consumable_slots_updated":
                copyFields(data, ["actionTypeFoodSlotsMap", "actionTypeDrinkSlotsMap", ...BUFF_MAPS]);
                break;
            case "all_combat_triggers_updated":
                copyFields(data, ["abilityCombatTriggersMap", "consumableCombatTriggersMap"]);
                break;
            case "combat_triggers_updated":
                if (data.combatTriggerTypeHrid === "/combat_trigger_types/ability" && data.abilityHrid) {
                    state.character.abilityCombatTriggersMap = {
                        ...(state.character.abilityCombatTriggersMap || {}),
                        [data.abilityHrid]: data.combatTriggers,
                    };
                } else if (data.itemHrid) {
                    state.character.consumableCombatTriggersMap = {
                        ...(state.character.consumableCombatTriggersMap || {}),
                        [data.itemHrid]: data.combatTriggers,
                    };
                }
                break;
            case "house_rooms_updated":
                copyFields(data, ["characterHouseRoomMap", ...BUFF_MAPS]);
                break;
            case "market_listings_updated":
                applyListings(data);
                break;
            case "loot_log_updated":
                // The Loot & XP Log's last jobs, sent when the player opens it.
                if (Array.isArray(data.lootLog)) state.lootLog = data.lootLog;
                break;
            case "actions_updated":
                mergeActions(data.endCharacterActions);
                break;
            case "achievements_updated":
                copyFields(data, ["characterAchievements"]);
                break;
            case "character_info_updated":
                // The Labyrinth shop's upgrades (skilling speed, success …) among the rest.
                copyFields(data, ["characterInfo"]);
                break;
            case "setting_updated":
                // Among the rest, the loadout the Labyrinth automation puts on for each room type.
                copyFields(data, ["characterSetting"]);
                break;
            case "party_list_updated":
                state.partyList = { ...data, receivedAt: Date.now() };
                break;
            case "party_updated":
                state.character.partyInfo = data.partyInfo || null;
                break;
            case "quests_updated":
                // The task board (and the tutorial): changed tasks; claimed and discarded ones go.
                mergeQuests(data.endCharacterQuests);
                break;
            case "labyrinth_updated":
                state.labyrinth = data.labyrinth || null;
                break;
            case "loadouts_updated":
                // The saved loadouts, whole (an empty map when the last one is deleted).
                copyFields(data, ["characterLoadoutMap"]);
                break;
            case "community_buffs_updated":
            case "moo_pass_buffs_updated":
            case "personal_buffs_updated":
            case "guild_buffs_updated":
            case "achievement_buffs_updated":
            case "consumable_buffs_updated":
            case "equipment_buffs_updated":
                copyFields(data, BUFF_MAPS);
                break;
        }
    }
    state.updatedAt = Date.now();
    for (const listener of listeners) {
        try {
            listener(data.type, data, extra);
        } catch (error) {
            console.error("[MWI Advisor]", error);
        }
    }
}

// ---------- Labyrinth messages ----------
// The messages that mention the Labyrinth – the last LAB_KEEP, each cut at LAB_MAX
// characters – for the Labyrinth tab's report. Kept for this page only: the game's
// Labyrinth state goes to the Pi whole (labyrinth-states.js), and the copy this browser
// once kept (up to ~1 MB) filled the phone's storage; it is cleared. The character
// data (sent on login) is left out: it mentions crates and is huge.
const LAB_KEY = "mwia-laby-log";
const LAB_KEEP = 40;
const LAB_MAX = 30000;
const LAB_PER_TYPE = 5;
const LAB_SKIP = /"type":"(init_character_data|init_client_data)"/;
let labLog = null;

export function labyrinthMessages() {
    if (!labLog) {
        labLog = [];
        try {
            localStorage.removeItem(LAB_KEY);
        } catch {
            /* storage blocked */
        }
    }
    return labLog;
}

function keepLabyrinth(raw) {
    if (!/labyrinth/i.test(raw) || LAB_SKIP.test(raw.slice(0, 200))) return;
    const type = /"type":"([^"]+)"/.exec(raw)?.[1] || "?";
    const log = labyrinthMessages();
    // A few of each type, so a busy one (crafting torches, say) can't push the rest out.
    const same = log.filter((m) => m.type === type);
    if (same.length >= LAB_PER_TYPE) log.splice(log.indexOf(same[0]), 1);
    log.push({ at: Date.now(), type, size: raw.length, raw: raw.slice(0, LAB_MAX) });
    while (log.length > LAB_KEEP) log.shift();
}

// Every message as it came (the guild trial log listens for its own few types).
const rawListeners = new Set();
export function onRawMessage(listener) {
    rawListeners.add(listener);
    return () => rawListeners.delete(listener);
}

function onMessage(event) {
    const raw = event.data;
    if (typeof raw === "string") {
        try {
            keepLabyrinth(raw);
        } catch {
            /* never in the way of the rest */
        }
        for (const listener of rawListeners) {
            try {
                listener(raw);
            } catch (error) {
                console.error("[MWI Advisor]", error);
            }
        }
    }
    if (typeof raw !== "string" || !INTERESTING.test(raw)) return;
    try {
        handle(JSON.parse(raw));
    } catch (error) {
        console.error("[MWI Advisor] Could not parse message", error);
    }
}

// The game's connection: open, and data from it lately. A tab another device's
// login (or a phone's sleep) cut off keeps what it had then – not the game now.
let gameSocket = null;
export const LIVE_MS = 3 * 60 * 1000;
export function gameLive(now = Date.now()) {
    return !!gameSocket && gameSocket.readyState === 1 && !!state.character && now - state.updatedAt < LIVE_MS;
}

function isGameSocket(url) {
    return /milkywayidle(cn)?\.com\/ws/.test(String(url));
}

// Must run before the game opens its socket (userscript @run-at document-start).
export function installSocketHook(win) {
    const NativeWebSocket = win.WebSocket;
    if (!NativeWebSocket || NativeWebSocket.__mwiaHooked) return;
    const Hooked = new Proxy(NativeWebSocket, {
        construct(target, args, newTarget) {
            const socket = Reflect.construct(target, args, newTarget === Hooked ? target : newTarget);
            if (isGameSocket(args[0])) {
                socket.addEventListener("message", onMessage);
                gameSocket = socket;
            }
            return socket;
        },
        get(target, property, receiver) {
            if (property === "__mwiaHooked") return true;
            return Reflect.get(target, property, target);
        },
    });
    win.WebSocket = Hooked;
}
