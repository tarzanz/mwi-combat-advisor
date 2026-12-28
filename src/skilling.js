// Gold and XP per day for gathering and production, worked out from the
// character's own levels, buffs and teas and priced on the market. The game
// rules (level efficiency, speed, the 3 s floor, 12 drinks an hour, the 4%
// market tax, tea effects) are the same ones MWITools uses. Enhancing and
// Alchemy have their own rules (enhancing.js, alchemy.js) and join the list
// when picked.

import { experienceOf, levelsPerDay } from "./levels.js";
import { ALCHEMY, ALCHEMY_FUNCTION, alchemyActions, catalystsFor, decomposeAction, decomposesEnhanced, evaluateAlchemy } from "./alchemy.js";
import { ENHANCE_FUNCTION, ENHANCING, enhancingActions, evaluateEnhance } from "./enhancing.js";
import { alchemyChain } from "./alchemy-chain.js";

export const SKILLING_SKILLS = ["milking", "foraging", "woodcutting", "cheesesmithing", "crafting", "tailoring", "cooking", "brewing"];
// Skills you mostly pay to level: shown when picked, not in "All skills".
export const LEVELING_SKILLS = ["alchemy", "enhancing"];

// Every buff source the game sends per action type, except the drinks: teas
// are added from the drink slots, so other tea setups can be tried.
const BUFF_SOURCES = [
    "mooPassActionTypeBuffsMap",
    "communityActionTypeBuffsMap",
    "houseActionTypeBuffsMap",
    "guildActionTypeBuffsMap",
    "achievementActionTypeBuffsMap",
    "equipmentActionTypeBuffsMap",
];
// The Labyrinth's scrolls: half an hour each, so no part of a plan or a ranking – only of how long a job
// running now takes (skillingCharacter's scrolls: true).
const SCROLLS = "personalActionTypeBuffsMap";

export const MARKET_TAX = 0.04;
const COWBELL_BAG_TAX = 0.18;
// Below this share of the revenue as profit, a small price drop wipes it out.
export const RISKY_MARGIN = 0.05;
export const DRINKS_PER_HOUR = 12;
const MIN_CYCLE_SECONDS = 3;
export const NEAR_LEVELS = 10;
const HOURS_PER_DAY = 24;
// A product whose cheapest seller asks this many times the best bid is hard to sell at the ask.
export const WIDE_SPREAD = 1.5;

const INVENTORY = "/item_locations/inventory";
const COIN = "/items/coin";
const POUCH = "/item_locations/pouch";
const TOTAL_LEVEL = "/skills/total_level";
const BUFF = {
    efficiency: "/buff_types/efficiency",
    speed: "/buff_types/action_speed",
    actionLevel: "/buff_types/action_level",
    gathering: "/buff_types/gathering",
    gourmet: "/buff_types/gourmet",
    artisan: "/buff_types/artisan",
    processing: "/buff_types/processing",
    wisdom: "/buff_types/wisdom",
    actionXp: "/buff_types/action_experience",
    // Unique talisman modifiers: triple gathering, the products' vendor price in coins, stronger drinks,
    // catalysts and protections kept, double XP.
    abundance: "/buff_types/abundance",
    prosperity: "/buff_types/prosperity",
    invigoration: "/buff_types/invigoration",
    conservation: "/buff_types/conservation",
    epiphany: "/buff_types/epiphany",
    essence: "/buff_types/essence_find",
    rare: "/buff_types/rare_find",
};

const skillName = (skillHrid) => skillHrid.split("/").pop();
// The XP bonus of some buffs, as a share: Wisdom times Action Experience (the charms', capes' and
// clothes' XP for one skill – apart from Wisdom since the patch of 2026-12-24).
export const xpBonus = (fraction) => (1 + fraction(BUFF.wisdom)) * (1 + fraction(BUFF.actionXp)) * (1 + fraction(BUFF.epiphany)) - 1;
// The share of the catalysts and protections used up that has to be paid for.
export const usedUp = (fraction) => 1 - Math.min(1, Math.max(0, fraction(BUFF.conservation)));
// How much more the teas give on average: Invigoration, cooking and brewing only.
const invigorated = (type, who) => (/\/(cooking|brewing)$/.test(type) ? (who.buffs?.[type] || []).filter((b) => b.typeHrid === BUFF.invigoration).reduce((sum, b) => sum + (Number(b.flatBoost) || 0) + (Number(b.ratioBoost) || 0), 1) : 1);
const gathers = (action) => /\/gathering$/.test(action.function || "");
const PROSPERS = /\/(cheesesmithing|crafting|tailoring)$/;
export const skillType = (skill) => "/action_types/" + skill;

// What the calculation needs from init_character_data and the items.
export function skillingCharacter(character, items, data, { scrolls = false } = {}) {
    const levels = {};
    const experience = {};
    for (const skill of character.characterSkills || []) {
        levels[skill.skillHrid] = skill.level;
        experience[skill.skillHrid] = skill.experience ?? null;
    }
    // Pouches ask for a total level; worked out when the game doesn't send it.
    levels[TOTAL_LEVEL] ??= Object.values(levels).reduce((sum, level) => sum + (Number(level) || 0), 0);
    const known = (scrolls ? [...BUFF_SOURCES, SCROLLS] : BUFF_SOURCES).filter((key) => character[key]);
    let buffs = null;
    if (known.length) {
        buffs = {};
        for (const key of known) {
            for (const [type, list] of Object.entries(character[key] || {})) {
                if (Array.isArray(list)) (buffs[type] ||= []).push(...list);
            }
        }
    }
    const drinks = {};
    const slots = {};
    const pouch = [...items.values()].find((item) => item.itemLocationHrid === POUCH && item.itemHrid)?.itemHrid || null;
    const pouchSlots = drinkSlots(pouch, data);
    for (const skill of [...SKILLING_SKILLS, ...LEVELING_SKILLS]) {
        const list = character.actionTypeDrinkSlotsMap?.[skillType(skill)];
        drinks[skillType(skill)] = (list || []).map((slot) => slot?.itemHrid).filter(Boolean);
        // The game's list can hold locked slots too; a tea you already use always counts.
        slots[skillType(skill)] = Math.max(pouchSlots, drinks[skillType(skill)].length);
    }
    // The raw buff lists, the gear worn and the house: Enhancing fills in what the game doesn't send.
    const sources = Object.fromEntries(known.map((key) => [key, character[key]]));
    const equipped = [...items.values()].filter((item) => item.itemHrid && item.itemLocationHrid !== INVENTORY).map((item) => ({ itemHrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 }));
    const houseLevels = {};
    for (const [hrid, room] of Object.entries(character.characterHouseRoomMap || {})) houseLevels[hrid] = room?.level || 0;
    return { levels, experience, buffs, drinks, slots, pouch, concentration: drinkConcentration(character, items, data), sources, equipped, houseLevels };
}

// The character for one action type: in the gear of its loadout (own, see skilling-loadouts.js), else as is.
export const whoFor = (who, type) => (who?.own?.[type] ? { ...who, ...who.own[type], own: { ...who.own, [type]: null } } : who);

// Drink slots: one, plus what the pouch adds (the same number as in combat).
export function drinkSlots(pouchHrid, data) {
    return 1 + (data.itemDetailMap[pouchHrid]?.equipmentDetail?.combatStats?.drinkSlots || 0);
}

// Guzzling Pouch: drinks work harder and run out faster.
function drinkConcentration(character, items, data) {
    const given = Number(character.noncombatStats?.drinkConcentration);
    if (Number.isFinite(given)) return 1 + Math.max(0, given);
    const multipliers = data.enhancementLevelTotalBonusMultiplierTable || [];
    let total = 0;
    for (const item of items.values()) {
        if (!item.itemHrid || item.itemLocationHrid === INVENTORY) continue;
        const detail = data.itemDetailMap[item.itemHrid]?.equipmentDetail;
        const base = detail?.noncombatStats?.drinkConcentration || 0;
        const bonus = detail?.noncombatEnhancementBonuses?.drinkConcentration || 0;
        total += base + bonus * (multipliers[item.enhancementLevel || 0] || 0);
    }
    return 1 + total;
}

export function skillingActions(data) {
    const types = new Set(SKILLING_SKILLS.map(skillType));
    return Object.values(data.actionDetailMap)
        .filter((action) => types.has(action.type) && action.levelRequirement && /\/(gathering|production)$/.test(action.function))
        .sort((a, b) => a.levelRequirement.level - b.levelRequirement.level || a.sortIndex - b.sortIndex);
}

// Raw material -> its processed product (Processing Tea turns some of the cotton into fabric).
const processingCache = new WeakMap();
function processedProducts(data) {
    let map = processingCache.get(data);
    if (map) return map;
    map = new Map();
    for (const action of Object.values(data.actionDetailMap)) {
        if (!/(fabric|lumber|cheese)$/.test(action.hrid)) continue;
        const input = action.inputItems?.[0];
        const output = action.outputItems?.[0];
        if (input?.count > 0 && output) map.set(input.itemHrid, { itemHrid: output.itemHrid, inputCount: input.count });
    }
    processingCache.set(data, map);
    return map;
}

// The teas of an action type – worked out once per game data (the list is copied, so callers may change it).
const teasByData = new WeakMap();
export function usableTeas(data, type) {
    let byType = teasByData.get(data);
    if (!byType) teasByData.set(data, (byType = new Map()));
    if (!byType.has(type)) {
        byType.set(type, Object.values(data.itemDetailMap)
            .filter((item) => item.consumableDetail?.usableInActionTypeMap?.[type] && item.consumableDetail.buffs?.length && !item.consumableDetail.usableInActionTypeMap["/action_types/combat"])
            .map((item) => item.hrid));
    }
    return byType.get(type).slice();
}

export function totals(buffs) {
    const sum = new Map();
    for (const buff of buffs) {
        const entry = sum.get(buff.typeHrid) || { flat: 0, ratio: 0 };
        entry.flat += Number(buff.flatBoost) || 0;
        entry.ratio += Number(buff.ratioBoost) || 0;
        sum.set(buff.typeHrid, entry);
    }
    return (type) => sum.get(type) || { flat: 0, ratio: 0 };
}

export function teaBuffs(teas, concentration, data) {
    const list = [];
    for (const hrid of teas) {
        for (const buff of data.itemDetailMap[hrid]?.consumableDetail?.buffs || []) {
            list.push({ typeHrid: buff.typeHrid, flatBoost: (buff.flatBoost || 0) * concentration, ratioBoost: (buff.ratioBoost || 0) * concentration });
        }
    }
    return list;
}

// Prices: inputs and teas are bought at the cheapest ask; products sell at
// the ask (a listing) or the best bid (instant), minus the market tax.
// Crates and caches are worth what they hold; a cowbell a tenth of a bag.
// usualAsk(hrid): the item's 7-day median ask, or null without enough history.
// Listing at the ask is never valued above it: a lone listing far above the
// usual price (a troll order at 999B) would otherwise look like a fortune.
// Without history, an ask far above the best bid is valued at WIDE_SPREAD × the bid.
// soldOf(hrid): how many sell a day (from the price history), or null. A price
// from the market then carries it (sold) and the floor: what the rest goes
// for once the market has taken its day – the bid when listing, else the shop.
export function marketPricer(entryOf, data, sellAt = "ask", usualAsk = () => null, soldOf = () => null) {
    const cache = new Map();
    const contents = (hrid) => (data.openableLootDropMap?.[hrid] || []).reduce((sum, drop) => sum + meanCount(drop) * (drop.itemHrid === hrid ? 0 : this_.sell(drop.itemHrid).price), 0);
    const vendor = (hrid) => data.itemDetailMap[hrid]?.sellPrice || 0;
    const tradable = (hrid) => !!data.itemDetailMap[hrid]?.isTradable;
    const this_ = {
        buy(hrid) {
            if (hrid === "/items/coin") return 1;
            const entry = tradable(hrid) ? entryOf(hrid) : null;
            return entry?.a > 0 ? entry.a : null;
        },
        sell(hrid) {
            if (cache.has(hrid)) return cache.get(hrid);
            const entry = (tradable(hrid) && entryOf(hrid)) || {};
            const ask = entry.a > 0 ? entry.a : null;
            const bid = entry.b > 0 ? entry.b : null;
            const tax = hrid === "/items/bag_of_10_cowbells" ? COWBELL_BAG_TAX : MARKET_TAX;
            cache.set(hrid, { price: 0 }); // a crate that holds itself
            let result;
            if (hrid === "/items/coin") result = { price: 1, ask: 1, bid: 1, source: "coin" };
            else if (hrid === "/items/cowbell") result = { ...this_.sell("/items/bag_of_10_cowbells"), source: "bag" };
            else if (!ask && !bid && data.openableLootDropMap?.[hrid]) result = { price: contents(hrid), ask, bid, source: "contents" };
            else if (sellAt === "ask" && ask) {
                const usual = usualAsk(hrid);
                const ceiling = usual > 0 ? usual : bid ? WIDE_SPREAD * bid : Infinity;
                result = { price: Math.min(ask, ceiling) * (1 - tax), ask, bid, source: "ask", capped: ask > ceiling ? (usual > 0 ? "usual" : "spread") : null, note: bid ? (ask > WIDE_SPREAD * bid ? "spread" : null) : "nobids" };
            }
            else if (bid) result = { price: bid * (1 - tax), ask, bid, source: "bid", note: sellAt === "ask" ? "noasks" : null };
            else if (ask) result = { price: ask * (1 - tax), ask, bid, source: "ask", note: "nobids" };
            else result = { price: vendor(hrid), ask, bid, source: "vendor", note: vendor(hrid) ? "vendor" : "unsellable" };
            // A cowbell is a tenth of a bag; the bag's sales aren't its own.
            if (result.source === "bag") result = { ...result, price: result.price / 10, sold: undefined, floor: undefined };
            if (result.source === "ask" || result.source === "bid") {
                result.sold = soldOf(hrid);
                const floor = result.source === "ask" && bid ? bid * (1 - tax) : vendor(hrid);
                result.floor = Math.min(floor, result.price);
            }
            cache.set(hrid, result);
            return result;
        },
    };
    return this_;
}

// The market takes only so many a day: of made a day, what it doesn't take
// goes for the floor. Returns the mean price and, when it binds, salesCap
// { perDay, made, floor }.
export function salesLimited(sell, made) {
    if (!Number.isFinite(sell.sold) || sell.sold < 0 || sell.floor === undefined || !(made > sell.sold)) return { price: sell.price, salesCap: null };
    const share = sell.sold / made;
    return { price: share * sell.price + (1 - share) * sell.floor, salesCap: { perDay: sell.sold, made, floor: sell.floor } };
}

// Abundance triples what a gathering action gives now and then: the extra share with it.
const withAbundance = (quantity, action, fraction) => (gathers(action) ? (1 + quantity) * (1 + 2 * Math.max(0, fraction(BUFF.abundance))) - 1 : quantity);

const meanCount = (drop) => (Number(drop.dropRate ?? 1) || 0) * ((Number(drop.minCount ?? 1) + Number(drop.maxCount ?? 1)) / 2);

// One action with one tea setup. Everything is per hour; the UI multiplies by 24.
export function evaluateAction(action, who, data, market, teas = who.drinks[action.type] || [], level = who.levels[action.levelRequirement.skillHrid] ?? 1) {
    who = whoFor(who, action.type);
    const skill = action.levelRequirement.skillHrid;
    const invigoration = invigorated(action.type, who);
    const buff = totals([...(who.buffs?.[action.type] || []), ...teaBuffs(teas, who.concentration * invigoration, data)]);
    const fraction = (type) => buff(type).flat + buff(type).ratio;

    const levelBuff = buff(`/buff_types/${skillName(skill)}_level`);
    const effectiveLevel = (1 + levelBuff.ratio) * level + levelBuff.flat;
    const requiredLevel = action.levelRequirement.level + buff(BUFF.actionLevel).flat;
    const levelEfficiency = Math.max(0, effectiveLevel - requiredLevel) / 100;
    // The game's own check: with these teas (a level tea lifts the level, Artisan the requirement) the action can't be started.
    const locked = invigoration > 1 ? unlockLevel(action, who, data, teas) > level : Math.floor(effectiveLevel + 1e-9) < requiredLevel;
    const efficiency = buff(BUFF.efficiency).flat + levelEfficiency;
    const speed = fraction(BUFF.speed);
    const baseSeconds = action.baseTimeCost / 1e9;
    // who.taskSpeed: the task badge's speed, for an action of a task on the board (task-board.js) –
    // the game multiplies it in (Crimson Cheese, 17 s at +64.5% speed and an Expert badge: 8.99 s).
    const cycleSeconds = Math.max(MIN_CYCLE_SECONDS, baseSeconds / (1 + speed) / (1 + Math.max(0, Number(who.taskSpeed) || 0)));
    const actionsPerHour = (3600 / cycleSeconds) * (1 + efficiency);

    const quantity = withAbundance(Math.max(0, fraction(BUFF.gathering) + fraction(BUFF.gourmet)), action, fraction);
    const processing = Math.min(1, Math.max(0, fraction(BUFF.processing)));
    const artisan = Math.min(1, Math.max(0, fraction(BUFF.artisan)));
    const products = processing > 0 ? processedProducts(data) : null;

    const outputs = [];
    const addOutput = (itemHrid, count, kind) => {
        if (count <= 0) return;
        const sell = market.sell(itemHrid);
        const { price, salesCap } = salesLimited(sell, count * actionsPerHour * HOURS_PER_DAY);
        outputs.push({ itemHrid, count, kind, price, sell, value: count * price, salesCap });
    };
    const base = action.outputItems?.length ? action.outputItems.map((o) => ({ itemHrid: o.itemHrid, count: o.count })) : (action.dropTable || []).map((d) => ({ itemHrid: d.itemHrid, count: meanCount(d) }));
    // The level 100 gathering gives its new resource as a rare drop too: one more way to the same product.
    const rareOf = (drop) => meanCount(drop) * (1 + fraction(BUFF.rare));
    const mainItems = new Set(base.map((o) => o.itemHrid));
    for (const output of base) {
        const count = output.count * (1 + quantity);
        const processed = products?.get(output.itemHrid);
        const rare = (action.rareDropTable || []).filter((d) => d.itemHrid === output.itemHrid).reduce((sum, d) => sum + rareOf(d), 0);
        addOutput(output.itemHrid, (processed ? count * (1 - processing) : count) + rare, "product");
        if (processed) addOutput(processed.itemHrid, (count * processing) / processed.inputCount, "processed");
    }
    const prosperity = PROSPERS.test(action.type) ? fraction(BUFF.prosperity) : 0;
    if (prosperity > 0) addOutput(COIN, prosperity * base.reduce((sum, o) => sum + o.count * (1 + quantity) * (data.itemDetailMap[o.itemHrid]?.sellPrice || 0), 0), "prosperity");
    for (const drop of action.essenceDropTable || []) addOutput(drop.itemHrid, meanCount(drop) * (1 + fraction(BUFF.essence)), "essence");
    for (const drop of action.rareDropTable || []) if (!mainItems.has(drop.itemHrid)) addOutput(drop.itemHrid, rareOf(drop), "rare");

    const inputs = (action.inputItems || []).map((input) => ({ itemHrid: input.itemHrid, count: input.count * (1 - artisan) }));
    if (action.upgradeItemHrid) inputs.push({ itemHrid: action.upgradeItemHrid, count: 1, upgrade: true });
    const missing = [];
    for (const input of inputs) {
        input.price = market.buy(input.itemHrid);
        if (input.price === null) missing.push(input.itemHrid);
        input.value = input.count * (input.price || 0);
    }

    const drinksPerHour = DRINKS_PER_HOUR * who.concentration;
    const teaCosts = teas.map((hrid) => {
        const price = market.buy(hrid) ?? market.sell(hrid).bid ?? 0;
        return { itemHrid: hrid, price, perHour: price * drinksPerHour };
    });

    const revenuePerAction = outputs.reduce((sum, o) => sum + o.value, 0);
    const costPerAction = inputs.reduce((sum, i) => sum + i.value, 0);
    const teaPerHour = teaCosts.reduce((sum, t) => sum + t.perHour, 0);
    const profitPerHour = actionsPerHour * (revenuePerAction - costPerAction) - teaPerHour;
    const margin = revenuePerAction > 0 ? profitPerHour / (actionsPerHour * revenuePerAction) : null;
    const xpPerAction = (action.experienceGain?.value || 0) * (1 + xpBonus(fraction));

    const main = outputs.filter((o) => o.kind === "product").sort((a, b) => b.value - a.value)[0] || null;
    const warnings = [];
    if (missing.length) warnings.push({ kind: "noinput", items: missing });
    if (main && main.sell.note) warnings.push({ kind: main.sell.note, itemHrid: main.itemHrid, ask: main.sell.ask, bid: main.sell.bid });
    if (costPerAction > 0 && profitPerHour > 0 && margin < RISKY_MARGIN) warnings.push({ kind: "margin", margin });

    return {
        action,
        hrid: action.hrid,
        skill,
        teas,
        level,
        requiredLevel,
        effectiveLevel,
        efficiency,
        levelEfficiency,
        speed,
        baseSeconds,
        cycleSeconds,
        actionsPerHour,
        quantity,
        artisan,
        processing,
        outputs,
        inputs,
        teaCosts,
        drinksPerHour,
        revenuePerAction,
        costPerAction,
        teaPerHour,
        profitPerHour,
        margin,
        mainCount: main?.count || 0,
        salesCap: main?.salesCap || null,
        xpPerAction,
        xpPerHour: actionsPerHour * xpPerAction,
        valid: !locked && missing.length === 0 && !!main && main.sell.note !== "unsellable",
        locked,
        warnings,
        buffsKnown: !!who.buffs,
    };
}

// What an action yields beyond its base drops for you, with these teas: quantity
// – the extra share (Gathering Tea, Gourmet, community and house buffs), keep –
// the share of a raw item left after Processing turns some into its product,
// rare – how many more an action gives as a rare drop.
export function actionYield(action, itemHrid, who, data, teas = who.drinks?.[action.type] || []) {
    who = whoFor(who, action.type);
    const buff = totals([...(who.buffs?.[action.type] || []), ...teaBuffs(teas, (who.concentration ?? 1) * invigorated(action.type, who), data)]);
    const fraction = (type) => buff(type).flat + buff(type).ratio;
    const quantity = withAbundance(Math.max(0, fraction(BUFF.gathering) + fraction(BUFF.gourmet)), action, fraction);
    const processing = Math.min(1, Math.max(0, fraction(BUFF.processing)));
    const keep = processing > 0 && processedProducts(data).has(itemHrid) ? 1 - processing : 1;
    const rare = (action.rareDropTable || []).filter((d) => d.itemHrid === itemHrid).reduce((sum, d) => sum + meanCount(d) * (1 + fraction(BUFF.rare)), 0);
    return { quantity, keep, rare };
}

// Every tea setup that fits the slots (teas sharing a buff don't stack: Foraging and Super Foraging Tea).
// The lowest level of an action's skill that unlocks it with these teas – the
// game's own check (checkLevelRequirementsWithBuff): the level as the teas and
// other buffs boost it, rounded down, at least the requirement plus the action
// level Artisan adds. A level tea lets you make things above your level.
export function unlockLevel(action, who, data, teas = who.drinks?.[action.type] || []) {
    who = whoFor(who, action.type);
    const buff = totals([...(who.buffs?.[action.type] || []), ...teaBuffs(teas, who.concentration ?? 1, data)]);
    const boost = buff(`/buff_types/${skillName(action.levelRequirement.skillHrid)}_level`);
    const need = action.levelRequirement.level + buff(BUFF.actionLevel).flat;
    return Math.max(1, Math.ceil((need - boost.flat) / (1 + boost.ratio) - 1e-9));
}

// How low your level can be for an action, as the game counts it: with your
// slots' teas, with none, or with the strongest level tea for its skill that is
// for sale (or in your slots). { level, tea – the level tea it takes, null when
// your slots (or no teas) do it }.
export function levelTeaReach(action, who, data, market) {
    const own = who.drinks?.[action.type] || [];
    const type = `/buff_types/${skillName(action.levelRequirement.skillHrid)}_level`;
    const boost = (hrid) => (data.itemDetailMap[hrid]?.consumableDetail?.buffs || []).filter((b) => b.typeHrid === type).reduce((sum, b) => sum + (b.flatBoost || 0), 0);
    let tea = null;
    for (const hrid of usableTeas(data, action.type)) {
        if (boost(hrid) > 0 && (market.buy(hrid) !== null || own.includes(hrid)) && (!tea || boost(hrid) > boost(tea))) tea = hrid;
    }
    const plain = Math.min(unlockLevel(action, who, data, own), unlockLevel(action, who, data, []));
    const withTea = tea ? unlockLevel(action, who, data, [tea]) : Infinity;
    return withTea < plain ? { level: withTea, tea } : { level: plain, tea: null };
}

export function teaSetups(data, type, slots, candidates) {
    const unique = (hrid) => data.itemDetailMap[hrid]?.consumableDetail?.buffs?.[0]?.uniqueHrid || hrid;
    const setups = [[]];
    const grow = (start, chosen) => {
        if (chosen.length >= slots) return;
        for (let i = start; i < candidates.length; i++) {
            if (chosen.some((hrid) => unique(hrid) === unique(candidates[i]))) continue;
            const next = [...chosen, candidates[i]];
            setups.push(next);
            grow(i + 1, next);
        }
    };
    grow(0, []);
    return setups;
}

// An action run all day.
export const daily = (result) => ({ ...result, goldPerDay: result.profitPerHour * HOURS_PER_DAY, xpPerDay: result.xpPerHour * HOURS_PER_DAY });

// The tea setup that scores best (gold a day by default), and what each of its teas adds.
// evaluate(teas, score): the score lets Enhancing and Alchemy pick their target and catalyst by it.
// For the advice (tie: TEA_TIE): setups within this share of the best count as
// equally good, and the one nearest the teas in your slots is advised among
// them, so the advice doesn't swap between near-equal setups with every price
// update or reload. Comparisons (an upgrade's worth, the plans) leave it at 0.
export const TEA_TIE = 0.01;

export function bestTeas(action, who, data, market, evaluate, score = (r) => r.goldPerDay, { tie = 0 } = {}) {
    const type = action.type;
    const own = who.drinks[type] || [];
    const candidates = usableTeas(data, type).filter((hrid) => market.buy(hrid) !== null || own.includes(hrid));
    // A setup the action's level requirement shuts out (no level tea, or Artisan's +5) never wins.
    const scored = (r) => (r.locked ? -Infinity : score(r));
    const results = teaSetups(data, type, who.slots[type], candidates).map((teas) => evaluate(teas, score));
    let top = null;
    for (const result of results) if (!top || scored(result) > scored(top) + 1e-12) top = result;
    let best = top;
    if (tie > 0 && top && Number.isFinite(scored(top))) {
        const floor = scored(top) - tie * Math.abs(scored(top));
        const shared = (r) => r.teas.filter((hrid) => own.includes(hrid)).length - r.teas.filter((hrid) => !own.includes(hrid)).length * 1e-3;
        for (const result of results) {
            if (!(scored(result) >= floor - 1e-12)) continue;
            if (shared(result) > shared(best) + 1e-9 || (Math.abs(shared(result) - shared(best)) <= 1e-9 && scored(result) > scored(best) + 1e-12)) best = result;
        }
    }
    return { result: best, worth: teaWorth(best, evaluate, score) };
}

// What each tea of a setup adds: the setup against it without that tea.
export function teaWorth(result, evaluate, score) {
    return result.teas.map((hrid) => {
        const without = evaluate(result.teas.filter((t) => t !== hrid), score);
        return { itemHrid: hrid, gainPerDay: result.goldPerDay - without.goldPerDay, xpPerDay: result.xpPerDay - without.xpPerDay };
    });
}

// The coins an XP may be worth when an alchemy chain is chosen: 0 is the most
// gold; the higher ones let a step that loses a little gold but gives XP in.
// The skill's focus (scoreFor) picks among the chains they give.
export const CHAIN_XP_VALUES = [0, 3, 10, 30, 100];

// XP ↔ gold focus: each counts as a share of the most any action in the list gives.
// xpOf: XP a day, or the levels it gives (see levelProgress).
const XP_PER_DAY = (r) => r.xpPerDay;
export function focusScore(goldWeight, refs, xpOf = XP_PER_DAY) {
    return (r) => (goldWeight * r.goldPerDay) / refs.gold + ((1 - goldWeight) * xpOf(r)) / refs.xp;
}

// Total level: a day's XP counted as the levels it gives the action's skill from
// where it is now, so a low skill's cheap levels rank first. Plain XP without the table.
export function levelProgress(who, data, countLevels) {
    const table = data.levelExperienceTable;
    if (!countLevels || !Array.isArray(table)) return XP_PER_DAY;
    return (r) => {
        const level = who.levels[r.skill] ?? 1;
        return levelsPerDay(table, experienceOf(table, who.experience[r.skill], level), r.xpPerDay);
    };
}

// Levelling (Enhancing, Alchemy): time against money. Money is the coins per
// XP against the cheapest in the list, time the days per XP against the
// fastest; the focus weighs the two, so "Gold only" is the cheapest way to the
// XP and "XP only" the fastest, whatever it costs.
export const coinsPerXp = (r) => coinsPer(r, XP_PER_DAY);
// Coins per XP, or per level when counting levels.
const coinsPer = (r, xpOf) => (r.valid && xpOf(r) > 0 ? -r.goldPerDay / xpOf(r) : Infinity);
function timeMoneyScore(goldWeight, refs, xpOf = XP_PER_DAY) {
    const costScale = Math.max(1e-9, Math.abs(Number.isFinite(refs.cost) ? refs.cost : 1));
    return (r) => {
        const xp = xpOf(r);
        return xp > 0 && r.valid !== false ? -((goldWeight * -r.goldPerDay) / xp / costScale + ((1 - goldWeight) * refs.xp) / xp) : -Infinity;
    };
}

// Levelling paid back with your best skill (payBack: { perDay } – the gold a day
// of the best gold job, your time's worth): what a job costs is earned back by
// spending some of your time on that job, so an hour of it takes 1 − gold/perDay
// hours of your time in all (more when it costs, less when it earns). Ranked by
// the XP over all that time, not by a share of XP against gold. A job that
// earns about as much as your best gold job (share under the floor) gives its
// XP for free and beats that job: those rank first, by XP and then the more gold.
export const PAYBACK_FLOOR = 0.05;
export const paybackShare = (goldPerDay, perDay) => 1 - goldPerDay / perDay;
// XP a day over all your time, or null when it beats your best gold job.
export const paybackXp = (xpPerDay, share) => (share > PAYBACK_FLOOR ? xpPerDay / share : null);
function paybackScore(perDay, xpOf = XP_PER_DAY) {
    return (r) => {
        const xp = xpOf(r);
        if (!(xp > 0) || r.valid === false) return -Infinity;
        const share = paybackShare(r.goldPerDay, perDay);
        return share > PAYBACK_FLOOR ? xp / share : (xp / PAYBACK_FLOOR) * (1 + PAYBACK_FLOOR - share);
    };
}

// The Enhancing or Alchemy job gear is measured on: the best of the list for as long as you'd keep at it,
// paid back as above with everything bought. What you hold of an item makes its job cheap, and first in
// the list, but is soon used up: one crossbow in the bag isn't a day of transmuting crossbows, and a day
// of buying them would make any XP look worth billions.
export function steadyJob(entries, perDay) {
    const score = paybackScore(perDay);
    const rate = (e) => score({ valid: e.valid, goldPerDay: e.goldPerDay * (e.fill ?? 1), xpPerDay: e.xpPerDay * (e.fill ?? 1) });
    let best = null;
    for (const e of entries) if (e.valid && (!best || rate(e) > rate(best))) best = e;
    return best;
}

// The jobs of a list you can really keep going. One your coins carry (or the market takes) for only a sliver of
// the time – a costly charm – has a daily rate of billions that nobody earns: it says nothing of a day.
export const LEAST_FILL = 0.02;
export function keepable(entries) {
    const some = entries.filter((e) => (e.fill ?? 1) >= LEAST_FILL);
    return some.length ? some : entries.filter((e) => (e.fill ?? 1) > 0);
}

// Teas to buy for a job: the best setup's teas for as many hours as the job
// takes, less what is already in the inventory.
export function teaPurchase(entry, { hours, have = () => 0 }) {
    const teas = entry.best.result.teas;
    if (!teas.length || !(hours > 0)) return null;
    const perTea = Math.ceil(hours * entry.best.result.drinksPerHour);
    const items = teas.map((hrid) => ({ hrid, quantity: perTea - have(hrid), have: have(hrid) })).filter((item) => item.quantity > 0);
    return { hours, perTea, items };
}

// How much of an item you already have on the way to buyers: in the inventory and on your own sell orders.
export function heldStock(character, items, itemHrid) {
    let inventory = 0;
    for (const item of items.values()) {
        if (item.itemHrid === itemHrid && item.itemLocationHrid === INVENTORY && !item.enhancementLevel) inventory += item.count || 0;
    }
    let listed = 0;
    const listings = [];
    for (const listing of character.myMarketListings || []) {
        if (listing.itemHrid !== itemHrid || !listing.isSell || listing.enhancementLevel) continue;
        const quantity = Math.max(0, (listing.orderQuantity || 0) - (listing.filledQuantity || 0));
        listed += quantity;
        listings.push({ price: Number(listing.price) || 0, quantity });
    }
    return { inventory, listed, listings };
}

// Sell orders this close to the lowest ask count as the market's current size.
export const ASK_WINDOW = 0.05;

// What others have listed within ASK_WINDOW of the lowest ask. The order book
// holds your own sell orders too; those are taken out.
function othersNearLowestAsk(book, stock) {
    if (!book?.asks.length) return { quantity: 0, lowest: null };
    const lowest = Math.min(...book.asks.map((o) => o.price));
    const top = lowest * (1 + ASK_WINDOW);
    const near = book.asks.filter((o) => o.price <= top).reduce((sum, o) => sum + o.quantity, 0);
    const mine = (stock.listings || []).filter((l) => l.price > 0 && l.price <= top).reduce((sum, l) => sum + l.quantity, 0);
    return { quantity: Math.max(0, near - mine), lowest };
}

// The selling price (before tax) where an item stops paying for its materials and teas.
function breakEvenPrice(entry) {
    const main = entry.outputs.filter((o) => o.kind === "product").sort((a, b) => b.value - a.value)[0];
    if (!main) return null;
    const others = entry.revenuePerAction - main.value;
    return (entry.costPerAction + entry.teaPerHour / entry.actionsPerHour - others) / main.count / (1 - MARKET_TAX);
}

// A product's market, rated from the week's prices: "stable" (nearly always a
// buyer and a seller, a tight spread, a calm price, and sales in most hours),
// "ok", or "thin" (anything else, and too little history to tell). selling: the
// share of hours that sold something, once the history has 12 hours of sales;
// before that, activity – how often the lowest ask moved – stands in for it.
export const LIQUIDITY = {
    stable: { both: 0.9, spread: 0.05, swing: 0.03, selling: 0.75, activity: 0.3 },
    ok: { both: 0.75, spread: 0.15, swing: 0.08, selling: 0.3, activity: 0 },
};
const LIQUIDITY_HOURS = 12;
const RATING_ORDER = { thin: 0, ok: 1, stable: 2 };
// A material's order book seen on the market within this many hours caps the job.
export const INPUT_BOOK_HOURS = 12;

export function liquidityRating(summary) {
    const l = summary?.liquidity;
    const swing = summary?.a?.swing;
    if (!l || l.hours < LIQUIDITY_HOURS || l.spread === null || swing === null) return { rating: "thin", known: false, ...l, swing: swing ?? null };
    const sales = l.sold?.enough ? l.sold.selling : null;
    const meets = (t) => l.both >= t.both && l.spread <= t.spread && swing <= t.swing && (sales !== null ? sales >= t.selling : l.activity >= t.activity);
    return { rating: meets(LIQUIDITY.stable) ? "stable" : meets(LIQUIDITY.ok) ? "ok" : "thin", known: true, ...l, swing };
}

// Away: a defensive job of about 8 hours, a small share of the coins unless the
// market is stable and liquid, and thin margins left out. Medium: 2 h jobs while
// you look in now and then. Active: half-hour jobs while you play, the most of
// the coins. Both show thin margins.
export const PLAN_MODES = {
    away: { hours: 8, coinShare: { stable: 0.6, ok: 0.3, thin: 0.1 }, hideThinMargins: true },
    medium: { hours: 2, coinShare: { stable: 0.7, ok: 0.4, thin: 0.15 }, hideThinMargins: false },
    active: { hours: 0.5, coinShare: { stable: 0.8, ok: 0.5, thin: 0.2 }, hideThinMargins: false },
};

// A margin under RISKY_MARGIN, or smaller than the price's usual swing, can vanish on an ordinary day.
export function thinMargin(entry, swing = null) {
    if (!(entry.costPerAction > 0) || entry.margin === null || !(entry.profitPerHour > 0)) return false;
    return entry.margin < RISKY_MARGIN || (swing > CALM_SWING && entry.margin < swing);
}

// A product's price swinging more than this a day makes the batch smaller:
// the price may fall before it all sells.
export const CALM_SWING = 0.05;
const MIN_SWING_SHARE = 0.4;
// Above its usual price on a swinging market: half the batch, sold while it lasts.
const HIGH_PRICE_SHARE = 0.5;
const PRICE_BAND = 0.1;

// About a day of sales: what you hold, have listed and make together, once
// the price history knows how many sell a day (liquidity.sold); else no limit.
export const SALES_DAYS = 1;
const salesDay = (liquidity) => (liquidity?.sold?.enough ? Math.floor(SALES_DAYS * liquidity.sold.perDay) : Infinity);

// Units to make in the planned hours: what you hold only takes room when the
// market can't take it all – no more than a day of sales with it counted in.
// Without known sales, what you hold is taken off the job as before.
function unitsToMake(planned, daySales, held) {
    const room = Number.isFinite(daySales) ? daySales - held : planned - held;
    return Math.max(0, Math.min(planned, room));
}

// How much of the batch to make given the price's swing and where it is now
// (price: { swing, diff } – the selling side's typical swing and now vs usual).
export function swingShare(price) {
    if (!price || !(price.swing > 0)) return null;
    const bySwing = Math.min(1, Math.max(MIN_SWING_SHARE, 1 - 2 * (price.swing - CALM_SWING)));
    const high = price.diff !== null && price.diff > PRICE_BAND && price.swing > CALM_SWING;
    const low = price.diff !== null && price.diff < -PRICE_BAND;
    return { swing: price.swing, diff: price.diff, bySwing, high, low, share: bySwing * (high ? HIGH_PRICE_SHARE : 1) };
}

// How many to make, without opening the market: the planned hours of crafting,
// but no more than about a day of the product's sales (salesDay) with what you
// already hold or have listed counted in, smaller on a swinging price, and
// no more than the share of your coins the worst market (the product's or a
// bought material's) allows for materials. The product's order book is shown
// alongside; a material's, seen lately, caps the job at what was listed.
// inputMarket(hrid): { liquidity, book } for a material.
// fill: the job's share of the planned hours – what the ranking goes by.
// heldPrice(hrid): what one unit you already have is worth (what it would sell
// for, see heldValue); the batch counts the materials you use from the
// inventory at that, not at the ask. Without it they count at the ask.
export function suggestCount(entry, { stock, book = null, hours = PLAN_MODES.away.hours, coinShare = PLAN_MODES.away.coinShare, hideThinMargins = false, coins = Infinity, have = () => 0, heldPrice = null, sellAt = "ask", price = null, liquidity = null, inputMarket = null, now = Date.now() }) {
    // A craft that loses gold still costs coins for its materials (worth it for the XP), so it is planned the same way.
    if ((entry.action.function !== "/action_functions/production" && entry.action.function !== ALCHEMY_FUNCTION) || !entry.valid || !entry.mainCount) return null;
    // A group's row (items that transmute alike): what you have of any of them goes in.
    const pooled = entry.inputs.find((i) => i.pool);
    if (pooled) {
        const own = have;
        have = (hrid, level = 0) => (hrid === pooled.itemHrid && !level ? pooled.pool.reduce((sum, h) => sum + own(h, 0), 0) : own(hrid, level));
    }
    const breakEven = breakEvenPrice(entry);
    const profitableBids = book ? book.bids.filter((o) => o.price >= breakEven).reduce((sum, o) => sum + o.quantity, 0) : null;
    const asks = book && sellAt === "ask" ? othersNearLowestAsk(book, stock) : null;
    const product = liquidity || { rating: "thin", known: false };
    const planned = Math.max(1, Math.floor(hours * entry.actionsPerHour));
    const plannedUnits = Math.min(planned * entry.mainCount, salesDay(product));
    const held = stock.inventory + stock.listed;
    const units = unitsToMake(planned * entry.mainCount, salesDay(product), held);
    let count = Math.max(0, Math.ceil(units / entry.mainCount - 1e-9));
    // What keeps the job under the planned hours, the last limit that cut it.
    let short = units < planned * entry.mainCount ? (units < plannedUnits ? "held" : "sales") : null;
    const swing = swingShare(price);
    if (swing && swing.share < 1) {
        const before = count;
        count = Math.ceil(count * swing.share);
        if (count < before) short = "swing";
    }
    // Materials bought for n actions, using what is in the inventory first.
    // Coins an action costs (Alchemy) are paid from the coins, not bought.
    const haveOf = (input) => have(input.itemHrid, input.enhancementLevel || 0);
    const toBuy = (input, n) => (input.itemHrid === COIN ? input.count * n : Math.max(0, input.count * n - haveOf(input)));
    // The margin the plan asks of the last action: Away keeps out thin margins
    // (as the list does); the shorter plans only ask that it still pays.
    const minMargin = hideThinMargins ? Math.max(RISKY_MARGIN, price?.swing > CALM_SWING ? price.swing : 0) : 0;
    // The Buy Listing window's limit asks at least RISKY_MARGIN of the last action, whatever the plan.
    const limitMargin = Math.max(RISKY_MARGIN, minMargin);
    // The materials you'd have to buy: their markets rate the job too, and an
    // order book seen lately is bought up from its lowest ask while the last
    // action still makes that margin – the price that is paid, and how far the
    // book carries the job.
    // An item nobody sells (an enhanced one only you have): no more than you have.
    for (const input of entry.inputs) {
        if (input.forSale !== false || !(input.count > 0)) continue;
        const most = Math.floor(haveOf(input) / input.count + 1e-9);
        if (most < count) {
            count = most;
            short = "owned";
        }
    }
    const bought = entry.inputs.filter((input) => input.itemHrid !== COIN && input.forSale !== false && input.count > 0 && input.price > 0 && toBuy(input, count) > 0);
    const profitPerAction = entry.profitPerHour / entry.actionsPerHour;
    const inputs = bought.map((input) => {
        const market = inputMarket?.(input.itemHrid, input.enhancementLevel || 0) || {};
        const isFresh = (book) => !!book && now - book.at <= INPUT_BOOK_HOURS * 3600000;
        // A group: the order books of its members as one, each ask with its item (the ones read lately).
        const members = input.pool ? input.poolAsks.map((m) => ({ ...m, book: inputMarket?.(m.itemHrid, 0)?.book || null })) : null;
        const read = members?.filter((m) => isFresh(m.book)) || null;
        const fresh = members ? (read.length ? { at: Math.min(...read.map((m) => m.book.at)), asks: read.flatMap((m) => m.book.asks.map((o) => ({ ...o, itemHrid: m.itemHrid }))) } : null) : isFresh(market.book) ? market.book : null;
        const asks = fresh ? [...fresh.asks].filter((o) => o.price > 0 && o.quantity > 0).sort((a, b) => a.price - b.price) : null;
        // The most a unit may cost before the last action falls under the margin (never under the lowest ask).
        const maxPrice = asks?.length ? Math.max(asks[0].price, input.price + (profitPerAction - minMargin * entry.revenuePerAction) / input.count) : null;
        // The most a unit may cost with the action still making limitMargin (the other materials at their lowest ask).
        const limitPrice = input.price + (profitPerAction - limitMargin * entry.revenuePerAction) / input.count;
        const usable = asks ? asks.filter((o) => o.price <= maxPrice + 1e-9) : null;
        const listed = usable ? usable.reduce((sum, o) => sum + o.quantity, 0) : null;
        // A group's members worth reading: their lowest ask keeps the margin (one read lately is done).
        const cap = input.price + (profitPerAction - minMargin * entry.revenuePerAction) / input.count;
        const poolInfo = members ? { pool: input.pool, unread: members.filter((m) => !isFresh(m.book) && m.ask <= Math.max(cap, input.price) + 1e-9).map((m) => m.itemHrid), poolRead: read.map((m) => m.itemHrid) } : {};
        return {
            ...poolInfo,
            itemHrid: input.itemHrid,
            perAction: input.count,
            ...(input.catalyst ? { catalyst: true } : {}),
            price: input.price,
            liquidity: market.liquidity || null,
            nearAsks: listed,
            lowestAsk: asks?.[0]?.price ?? null,
            maxPrice,
            limitPrice,
            asks: usable,
            bookAt: fresh?.at ?? null,
            enhancementLevel: input.enhancementLevel || 0,
            maxCount: usable ? Math.floor((haveOf(input) + listed) / input.count + 1e-9) : Infinity,
        };
    });
    // An enhanced item for sale whose order book hasn't been seen: only the
    // lowest ask is known – count one listed (plus what you have) until it is.
    let limitedByListing = null;
    for (const input of inputs) {
        if (!(input.enhancementLevel > 0) || input.asks) continue;
        const most = Math.floor((haveOf({ itemHrid: input.itemHrid, enhancementLevel: input.enhancementLevel }) + 1) / input.perAction + 1e-9);
        input.oneListed = true;
        if (most < count) {
            count = most;
            limitedByListing = input.itemHrid;
            short = "onelisted";
        }
    }
    const booked = new Map(inputs.filter((i) => i.asks).map((i) => [i.itemHrid, i.asks]));
    // What buying units of a material costs: up its order book when one was seen, else at the lowest ask.
    const cost = (input, units) => {
        const asks = booked.get(input.itemHrid);
        if (!asks?.length) return units * (input.price || 0);
        let left = units;
        let sum = 0;
        for (const o of asks) {
            const take = Math.min(left, o.quantity);
            sum += take * o.price;
            left -= take;
            if (left <= 0) break;
        }
        return sum + Math.max(0, left) * asks[asks.length - 1].price;
    };
    const spend = (n) => entry.inputs.reduce((sum, input) => sum + (input.forSale === false ? 0 : cost(input, toBuy(input, n))), 0);
    let limitedByBook = null;
    for (const input of inputs) {
        if (input.maxCount < count) {
            count = input.maxCount;
            limitedByBook = input.itemHrid;
            short = "book";
        }
    }
    // The worst market of the product and its bought materials sets the coins.
    let rating = product;
    let ratedBy = null;
    for (const input of inputs) {
        if (inputMarket && RATING_ORDER[input.liquidity?.rating ?? "thin"] < RATING_ORDER[rating.rating]) {
            rating = input.liquidity || { rating: "thin", known: false };
            ratedBy = input.itemHrid;
        }
    }
    const share = coinShare[rating.rating] ?? coinShare.thin;
    const budget = coins * share;
    let limitedByCoins = false;
    if (spend(count) > budget) {
        let low = 0;
        let high = count;
        while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            if (spend(mid) <= budget) low = mid;
            else high = mid - 1;
        }
        count = low;
        limitedByCoins = true;
        short = "coins";
    }
    const jobHours = count / entry.actionsPerHour;
    // The batch: what its materials are worth, the part you still have to buy,
    // and its profit once it sells (teas for its hours included).
    // Bought up the book: what the units cost above the lowest ask the action is worked out with.
    const aboveAsk = spend(count) - entry.inputs.reduce((sum, input) => sum + (input.forSale === false ? 0 : toBuy(input, count) * (input.price || 0)), 0);
    // What you use from the inventory costs what it would have sold for, not the ask.
    const fromStock = heldUse(entry, count, have, heldPrice);
    const batch = {
        materials: count * entry.costPerAction + aboveAsk - fromStock.saving,
        aboveAsk,
        heldSaving: fromStock.saving,
        heldValue: fromStock.value,
        toBuy: spend(count),
        revenue: count * entry.revenuePerAction,
        teas: entry.teaPerHour * jobHours,
    };
    batch.profit = batch.revenue - batch.materials - batch.teas;
    return {
        known: true,
        breakEven,
        profitableBids,
        nearAsks: asks?.quantity ?? null,
        lowestAsk: asks?.lowest ?? null,
        bookAt: book?.at ?? null,
        stock,
        held,
        heldOff: Math.max(0, plannedUnits - units),
        plannedHours: hours,
        plannedUnits,
        short,
        cappedBySales: plannedUnits < planned * entry.mainCount,
        liquidity: rating,
        productLiquidity: product,
        ratedBy,
        inputs: inputs.map(({ asks, ...input }) => {
            // A catalyst: enough for CATALYST_CHANCE of jobs, not just the average (the batch still counts the average used).
            const need = input.catalyst ? catalystsFor(count, input.perAction) : input.perAction * count;
            const units = Math.max(0, Math.ceil(need - have(input.itemHrid, input.enhancementLevel) - 1e-9));
            return { ...input, toBuy: units, ...(input.catalyst ? { used: input.perAction * count } : {}), averagePrice: units > 0 ? cost(input, units) / units : null, ...(input.pool ? { buys: poolBuys(asks, units, input) } : {}) };
        }),
        minMargin,
        limitMargin,
        limitedByBook,
        limitedByListing,
        coinShare: share,
        budget,
        count,
        hours: jobHours,
        fill: Math.min(1, jobHours / hours),
        batch,
        swing,
        limitedByCoins,
    };
}

// A group's units bought from the cheapest asks of all its members: per member
// how many and the highest price taken – one price for all, the last ask taken,
// so a Buy Listing of each at it buys those (cheaper ones first) and leaves the
// rest as a buy order. Units past the books read (or with none) go to the
// cheapest member at its lowest ask.
export function poolBuys(asks, units, input) {
    const by = new Map();
    let left = units;
    let top = 0;
    for (const o of asks || []) {
        if (left <= 0) break;
        const take = Math.min(left, o.quantity);
        const m = by.get(o.itemHrid) || { itemHrid: o.itemHrid, quantity: 0, cost: 0 };
        m.quantity += take;
        m.cost += take * o.price;
        by.set(o.itemHrid, m);
        top = Math.max(top, o.price);
        left -= take;
    }
    if (left > 0) {
        const m = by.get(input.itemHrid) || { itemHrid: input.itemHrid, quantity: 0, cost: 0 };
        m.quantity += left;
        m.cost += left * (input.price || 0);
        m.unread = !(asks || []).some((o) => o.itemHrid === input.itemHrid);
        by.set(input.itemHrid, m);
        top = Math.max(top, input.price || 0);
    }
    return [...by.values()].filter((m) => m.quantity > 0).sort((a, b) => b.quantity - a.quantity).map((m) => ({ ...m, price: top }));
}

// What one unit you already have is worth: what it sells for now at the best
// bid after tax (the shop's price without a bid), never more than buying one.
export function heldValue(market, data, hrid) {
    if (hrid === COIN) return 1;
    const bid = market.sell(hrid).bid;
    const value = bid > 0 ? bid * (1 - MARKET_TAX) : data.itemDetailMap[hrid]?.sellPrice || 0;
    const ask = market.buy(hrid);
    return ask === null ? value : Math.min(ask, value);
}

// The materials n actions take from the inventory: their worth there (at
// heldPrice) and how much less that is than buying them at the ask.
function heldUse(entry, n, have, heldPrice) {
    let value = 0;
    let saving = 0;
    if (!heldPrice) return { value, saving };
    for (const input of entry.inputs) {
        if (input.itemHrid === COIN || !(input.count > 0)) continue;
        const level = input.enhancementLevel || 0;
        const used = Math.min(have(input.itemHrid, level), input.count * n);
        if (!(used > 0)) continue;
        const worth = heldPrice(input.itemHrid, level);
        value += used * worth;
        saving += used * Math.max(0, (input.price || 0) - worth);
    }
    return { value, saving };
}

// Enhancing within your coins: the item (unless you have it) and the planned
// hours of materials and teas may take the share of your coins that the
// item's market allows. The items come back as they sell, so one at a time is
// tied up. Without the coins for the item it can't start (fill 0); short of
// the materials it runs part of the planned hours.
export function enhanceBudget(entry, { hours = PLAN_MODES.away.hours, coinShare = PLAN_MODES.away.coinShare, coins = Infinity, inputMarket = null }) {
    if (!entry.valid || entry.action.function !== ENHANCE_FUNCTION) return null;
    const rating = inputMarket?.(entry.action.itemHrid)?.liquidity || { rating: "thin", known: false };
    const share = coinShare[rating.rating] ?? coinShare.thin;
    const budget = coins * share;
    const item = entry.base.owned ? 0 : entry.base.price;
    // Decomposing the +target (finish) takes part of the hours: less is enhanced in them.
    const perHour = (entry.costPerAttempt * entry.actionsPerHour + entry.teaPerHour) * (entry.enhanceShare ?? 1);
    const fill = item > budget ? 0 : perHour > 0 ? Math.min(1, (budget - item) / (perHour * hours)) : 1;
    return { rating, share, budget, item, perHour, need: item + perHour * hours, fill, hours: fill * hours, plannedHours: hours };
}

// How many to make with the whole chain (see chainBuilder) in the planned hours,
// no more than a day of sales with what you hold, smaller on a swinging price, and with what the chain still
// buys within the share of your coins its worst market allows.
export function suggestChainCount(entry, chain, { stock, hours = PLAN_MODES.away.hours, coinShare = PLAN_MODES.away.coinShare, coins = Infinity, price = null, liquidity = null, inputMarket = null }) {
    if (!chain || !entry.mainCount || chain.profitPerHour <= 0) return null;
    const planned = Math.max(1, Math.floor(hours / chain.hoursPerAction));
    const held = stock.inventory + stock.listed;
    const units = unitsToMake(planned * entry.mainCount, salesDay(liquidity), held);
    const heldOff = Math.max(0, Math.min(planned * entry.mainCount, salesDay(liquidity)) - units);
    let count = Math.max(0, Math.ceil(units / entry.mainCount - 1e-9));
    const swing = swingShare(price);
    if (swing && swing.share < 1) count = Math.ceil(count * swing.share);
    let rating = liquidity || { rating: "thin", known: false };
    let ratedBy = null;
    for (const hrid of inputMarket ? chain.bought : []) {
        const own = inputMarket(hrid)?.liquidity || { rating: "thin", known: false };
        if (RATING_ORDER[own.rating] < RATING_ORDER[rating.rating]) {
            rating = own;
            ratedBy = hrid;
        }
    }
    const share = coinShare[rating.rating] ?? coinShare.thin;
    const budget = coins * share;
    const limitedByCoins = chain.cashPerAction > 0 && count * chain.cashPerAction > budget;
    if (limitedByCoins) count = Math.floor(budget / chain.cashPerAction);
    return { count, hours: count * chain.hoursPerAction, cash: count * chain.cashPerAction, liquidity: rating, ratedBy, coinShare: share, budget, limitedByCoins, held, heldOff };
}

// Making it all yourself: every material your levels let you make or gather is
// made (by its fastest source, with that skill's teas), the rest bought. The
// time of every step adds up, so the gold is per hour of the whole chain.
function chainBuilder(who, data, market, teaMode) {
    const sources = new Map();
    for (const action of skillingActions(data)) {
        const made = action.outputItems?.length ? action.outputItems.map((o) => o.itemHrid) : (action.dropTable || []).map((d) => d.itemHrid);
        for (const hrid of made) {
            if (!sources.has(hrid)) sources.set(hrid, []);
            sources.get(hrid).push(action);
        }
    }
    const runs = new Map();
    const run = (action) => {
        if (!runs.has(action.hrid)) {
            const plain = (teas) => daily(evaluateAction(action, who, data, market, teas));
            const own = teaMode === "best" ? null : plain(who.drinks[action.type] || []);
            // Your teas don't unlock it (a level tea does): with the best teas.
            runs.set(action.hrid, own && !own.locked ? own : bestTeas(action, who, data, market, plain).result);
        }
        return runs.get(action.hrid);
    };
    const units = new Map();
    // One unit of an item made yourself: its cost (materials, teas, less the
    // other drops of the action) and the hours it takes, materials included.
    const selfMade = (itemHrid, seen) => {
        if (units.has(itemHrid)) return units.get(itemHrid);
        if (seen.has(itemHrid)) return null;
        let best = null;
        for (const action of sources.get(itemHrid) || []) {
            if ((who.levels[action.levelRequirement.skillHrid] ?? 1) < levelTeaReach(action, who, data, market).level) continue;
            const r = run(action);
            const out = r.outputs.find((o) => o.itemHrid === itemHrid && o.kind === "product");
            if (!out || out.count <= 0) continue;
            const inner = materials(r, new Set([...seen, itemHrid]));
            if (!inner) continue;
            const ownHours = 1 / (r.actionsPerHour * out.count);
            const unit = {
                itemHrid,
                action,
                cost: (inner.cost + r.teaPerHour / r.actionsPerHour - (r.revenuePerAction - out.value)) / out.count,
                ownHours,
                hours: ownHours + inner.hours / out.count,
                steps: inner.steps.map((step) => ({ ...step, count: step.count / out.count })),
            };
            if (!best || unit.hours < best.hours) best = unit;
        }
        units.set(itemHrid, best);
        return best;
    };
    // The materials for one action: made where you can, bought otherwise.
    const materials = (r, seen) => {
        let cost = 0;
        let hours = 0;
        const steps = [];
        for (const input of r.inputs) {
            const made = selfMade(input.itemHrid, seen);
            if (made) {
                cost += made.cost * input.count;
                hours += made.hours * input.count;
                steps.push({ itemHrid: input.itemHrid, count: input.count, made });
            } else if (input.price === null) {
                return null;
            } else {
                cost += input.value;
                steps.push({ itemHrid: input.itemHrid, count: input.count, price: input.price });
            }
        }
        return { cost, hours, steps };
    };
    // Hours each made material takes, per action of the final step.
    const timeShares = (steps, factor, out) => {
        for (const step of steps) {
            if (!step.made) continue;
            const share = out.get(step.itemHrid) || { itemHrid: step.itemHrid, action: step.made.action, count: 0, hours: 0 };
            share.count += step.count * factor;
            share.hours += step.made.ownHours * step.count * factor;
            out.set(step.itemHrid, share);
            timeShares(step.made.steps, step.count * factor, out);
        }
        return out;
    };
    const boughtItems = (steps, out) => {
        for (const step of steps) {
            if (step.made) boughtItems(step.made.steps, out);
            else out.add(step.itemHrid);
        }
        return out;
    };
    return (entry) => {
        if (entry.action.function !== "/action_functions/production" || !entry.valid) return null;
        const inner = materials(entry, new Set([entry.action.outputItems?.[0]?.itemHrid]));
        if (!inner || !inner.steps.some((step) => step.made)) return null;
        const craftHours = 1 / entry.actionsPerHour;
        const hours = craftHours + inner.hours;
        const profit = entry.revenuePerAction - inner.cost - entry.teaPerHour / entry.actionsPerHour;
        return {
            hoursPerAction: hours,
            craftShare: craftHours / hours,
            shares: [...timeShares(inner.steps, 1, new Map()).values()].map((share) => ({ ...share, share: share.hours / hours })),
            bought: [...boughtItems(inner.steps, new Set())],
            profitPerHour: profit / hours,
            goldPerDay: (profit / hours) * HOURS_PER_DAY,
            cashPerAction: inner.cost,
        };
    };
}

// Enhancing: decomposing a +target item (Alchemy, with the teas in your
// Alchemy slots) instead of selling it. finish(hrid, level): { value – the gold
// one decompose gives, its coins, catalyst and teas paid, the item itself free
// – hours, the Alchemy time per item, xp (Alchemy), entry } or null.
export function decomposeFinisher(who, data, market) {
    const cache = new Map();
    const teas = who.drinks?.["/action_types/alchemy"] || [];
    return (itemHrid, level) => {
        const key = `${itemHrid}#${level}`;
        if (cache.has(key)) return cache.get(key);
        let fin = null;
        const detail = data.itemDetailMap[itemHrid];
        if (level >= 0 && decomposesEnhanced(detail) && who.levels?.["/skills/alchemy"] !== undefined) {
            const r = evaluateAlchemy(decomposeAction(detail, level), who, data, market, teas, { itemPrice: 0 });
            if (r.valid && r.actionsPerHour > 0) fin = { kind: "decompose", value: r.profitPerHour / r.actionsPerHour, hours: 1 / r.actionsPerHour, xp: r.xpPerAction, entry: r };
        }
        cache.set(key, fin);
        return fin;
    };
}

// What is decomposed and used again needs no buyer.
export const REUSED_MARKET = { rating: "stable", known: true, reused: true };

// Crafting, then decomposing what you make (Alchemy, with the teas in your
// Alchemy slots) instead of selling it: decomposing gives back part of the
// materials (Snake Fang Dirk: its 5 Snake Fang and 30 Verdant Cheese at ~60%),
// and those are used again – fewer to buy – while the XP is the craft's. The
// hours split between crafting (share) and decomposing; gold and XP are per
// hour of both. Only when decomposing gives more for the item than selling it.
// The row with that, or null.
export function decomposeCraft(entry, who, data, market) {
    if (entry.action.function !== "/action_functions/production" || !entry.valid || entry.decomposeCraft) return null;
    const hrid = entry.action.outputItems?.[0]?.itemHrid;
    const detail = data.itemDetailMap[hrid];
    const out = entry.outputs.find((o) => o.itemHrid === hrid && o.kind === "product");
    if (!out || !(out.count > 0) || !detail?.alchemyDetail?.decomposeItems?.length || who.levels?.["/skills/alchemy"] === undefined) return null;
    const r = evaluateAlchemy(decomposeAction(detail, 0), who, data, market, who.drinks?.["/action_types/alchemy"] || [], { itemPrice: 0 });
    if (!r.valid || !(r.actionsPerHour > 0)) return null;
    // Decompose actions per craft action (one takes bulk items).
    const per = out.count / r.bulk;
    const inputs = entry.inputs.map((i) => ({ ...i }));
    const reused = [];
    const sold = [];
    for (const o of r.outputs) {
        let n = o.count * per;
        const input = inputs.find((i) => i.itemHrid === o.itemHrid && i.count > 0);
        if (input) {
            const take = Math.min(n, input.count);
            input.count -= take;
            input.value = input.count * (input.price || 0);
            reused.push({ itemHrid: o.itemHrid, count: take, price: input.price || 0 });
            n -= take;
        }
        if (n > 1e-12) sold.push({ ...o, count: n, value: n * o.price, kind: o.kind === "product" ? "recovered" : o.kind });
    }
    const coins = r.coinCost * per;
    const catalyst = r.inputs.find((i) => i.catalyst);
    if (coins > 0) inputs.push({ itemHrid: COIN, count: coins, price: 1, value: coins });
    if (catalyst) inputs.push({ ...catalyst, count: catalyst.count * per, value: catalyst.value * per });
    const craftHours = 1 / entry.actionsPerHour;
    const alchemyHours = per / r.actionsPerHour;
    const share = craftHours / (craftHours + alchemyHours);
    // Per item: the materials it gives back (at what buying them costs) and what is sold, less its coins, catalyst and Alchemy teas.
    const back = reused.reduce((sum, x) => sum + x.count * x.price, 0) + sold.reduce((sum, x) => sum + x.value, 0) - coins - (catalyst ? catalyst.value * per : 0) - r.teaPerHour * alchemyHours;
    const valuePerItem = back / out.count;
    if (!(valuePerItem > out.price)) return null;
    const outputs = [...entry.outputs.map((o) => (o === out ? { ...o, price: 0, value: 0, decomposed: true } : o)), ...sold];
    const revenuePerAction = outputs.reduce((sum, o) => sum + o.value, 0);
    const costPerAction = inputs.reduce((sum, i) => sum + i.value, 0);
    const actionsPerHour = entry.actionsPerHour * share;
    const teaPerHour = entry.teaPerHour * share + r.teaPerHour * (1 - share);
    const profitPerHour = actionsPerHour * (revenuePerAction - costPerAction) - teaPerHour;
    const xpPerHour = actionsPerHour * entry.xpPerAction;
    return {
        ...entry,
        single: entry,
        outputs,
        inputs,
        actionsPerHour,
        ownActionsPerHour: entry.actionsPerHour,
        teaPerHour,
        revenuePerAction,
        costPerAction,
        profitPerHour,
        goldPerDay: profitPerHour * HOURS_PER_DAY,
        margin: revenuePerAction > 0 ? profitPerHour / (actionsPerHour * revenuePerAction) : null,
        xpPerHour,
        xpPerDay: xpPerHour * HOURS_PER_DAY,
        salesCap: null,
        decomposeCraft: { share, per, reused, sold, valuePerItem, sellPrice: out.price, decompose: r, singleGoldPerDay: entry.goldPerDay, alchemyXpPerHour: actionsPerHour * per * r.xpPerAction },
    };
}

const leveling = (action) => action.function === ENHANCE_FUNCTION || action.function === ALCHEMY_FUNCTION;
const sameTeas = (a, b) => a.length === b.length && a.every((hrid) => b.includes(hrid));

// Enhancing and Alchemy offer hundreds of items: only those that do well
// without teas – in gold, in XP or in XP per coin – and those kept are tried
// with every tea setup.
export const SHORTLIST = 40;
function shortlist(candidates, keep = () => false) {
    if (candidates.length <= 3 * SHORTLIST) return candidates;
    const tried = candidates.map((c) => {
        const gold = c.evaluate([], (r) => r.goldPerDay);
        const xp = c.evaluate([], (r) => r.xpPerDay);
        const cheap = c.evaluate([], (r) => -coinsPerXp(r));
        return { c, gold: gold.valid ? gold.goldPerDay : -Infinity, xp: xp.valid ? xp.xpPerDay : -Infinity, perCoin: -coinsPerXp(cheap) };
    });
    const kept = new Set(candidates.filter(keep));
    for (const key of ["gold", "xp", "perCoin"]) [...tried].sort((a, b) => b[key] - a[key]).slice(0, SHORTLIST).forEach((t) => kept.add(t.c));
    return candidates.filter((c) => kept.has(c));
}

// The Skilling tab: what the character can do now, ranked by gold, and what unlocks soon.
// Enhancing and Alchemy are listed only when picked. leveling: { resale(hrid, level),
// owned(hrid), fixed: { hrid, target } – an action always listed, at the target set in the game }.
// goldWeight: one focus for all, or a function of the action type ("/action_types/alchemy") – a focus per skill.
// payBack: { perDay } – Enhancing and Alchemy ranked by XP with their cost earned back at that gold a day (see paybackScore), not by goldWeight.
// fixedTeas: { actionType: [teas] } – the setup that counts as best for that type's actions (a 🔨 plan's one setup).
export function rankSkilling(who, data, market, { skill = "all", teaMode = "current", plan = null, goldWeight = 1, countLevels = false, payBack = null, leveling: levelingOptions = {}, fixedTeas = null } = {}) {
    const xpOf = levelProgress(who, data, countLevels);
    const weightOf = typeof goldWeight === "function" ? goldWeight : () => goldWeight;
    const alchemyOptions = { plusBuy: levelingOptions.plusBuy, plusHeld: levelingOptions.plusHeld };
    const finish = decomposeFinisher(who, data, market);
    const evaluator = (action, level) => {
        const target = levelingOptions.fixed?.hrid === action.hrid ? levelingOptions.fixed.target : null;
        if (action.function === ENHANCE_FUNCTION) return (teas, score) => evaluateEnhance(action, who, data, market, teas, { ...levelingOptions, score, target, finish });
        if (action.function === ALCHEMY_FUNCTION) return (teas, score) => evaluateAlchemy(action, who, data, market, teas, { ...alchemyOptions, score });
        return (teas) => daily(evaluateAction(action, who, data, market, teas, level));
    };
    const wanted = (action) => skill === "all" || action.type === skillType(skill);
    const doable = [];
    const near = [];
    for (const action of skillingActions(data)) {
        // A skill the character has no entry for isn't one it can train.
        if (!wanted(action) || who.levels[action.levelRequirement.skillHrid] === undefined) continue;
        const level = who.levels[action.levelRequirement.skillHrid];
        // As the game counts it: a level tea lets you do actions above your level.
        const reach = levelTeaReach(action, who, data, market);
        if (reach.level <= level) {
            doable.push({ action, evaluate: evaluator(action, level), reach });
        } else if (reach.level <= level + NEAR_LEVELS) {
            near.push({ action, reach });
        }
    }
    // Any item can be enhanced or alchemised; a level below the item's only lowers the odds.
    const levelingList = skill === ENHANCING || skill === ALCHEMY;
    // Items you have always stay on the shortlist.
    const owned = (c) => (c.action.pool || [c.action.itemHrid]).some((h) => (levelingOptions.owned?.(h, c.action.enhancementLevel || 0) || 0) > 0) || c.action.hrid === levelingOptions.fixed?.hrid;
    if (skill === ENHANCING) doable.push(...shortlist(enhancingActions(data, market, (hrid) => levelingOptions.owned?.(hrid, 0) || 0).map((action) => ({ action, evaluate: evaluator(action) })), owned));
    if (skill === ALCHEMY) doable.push(...shortlist(alchemyActions(data, market, levelingOptions.plusLevels).map((action) => ({ action, evaluate: evaluator(action) })), owned));
    // The focus compares each action with the most gold and XP any action can
    // give with the best teas for it – not with the teas in your slots, or
    // following the advice would change the advice. The list is ranked against
    // every action in it; teas are picked against the action's own skill, so
    // they are the same whichever skill the list shows. With a plan, "the most"
    // is what the planned hours give within your coins (stock aside, so making
    // the item doesn't move the scale): an action your coins can't carry
    // doesn't set it.
    // Levels a day are small numbers; the floor only keeps an empty list from dividing by zero.
    const XP_FLOOR = countLevels ? 1e-6 : 1;
    const refs = { gold: 1, xp: XP_FLOOR };
    const skillRefs = {};
    const NO_STOCK = { inventory: 0, listed: 0, listings: [] };
    const fillOf = (r) => {
        if (!plan) return 1;
        if (r.action.function === ENHANCE_FUNCTION) return enhanceBudget(r, plan)?.fill ?? 1;
        return suggestCount(r, { ...plan, stock: NO_STOCK, book: null, price: plan.price?.(r.action) ?? null, liquidity: plan.liquidity?.(r.action) ?? null })?.fill ?? 1;
    };
    for (const { action, evaluate } of doable) {
        const own = (skillRefs[action.type] ||= { gold: 1, xp: XP_FLOOR, cost: Infinity });
        // Levelling: "gold" is the cheapest coins per XP, not the most gold a day.
        const gold = bestTeas(action, who, data, market, evaluate, leveling(action) ? (r) => -coinsPer(r, xpOf) : (r) => r.goldPerDay).result;
        const xp = bestTeas(action, who, data, market, evaluate, xpOf).result;
        const goldDay = gold.valid ? gold.goldPerDay * fillOf(gold) : 0;
        const xpDay = xp.valid ? xpOf({ ...xp, xpPerDay: xp.xpPerDay * fillOf(xp) }) : 0;
        for (const r of [refs, own]) {
            r.gold = Math.max(r.gold, goldDay);
            r.xp = Math.max(r.xp, xpDay);
            if (leveling(action)) r.cost = Math.min(r.cost, coinsPer(gold, xpOf));
        }
    }
    // Each action is scored with its own skill's focus: its teas against its
    // skill's best, its place in the list against the whole list's.
    const paying = levelingList && payBack?.perDay > 0 ? payBack.perDay : null;
    const scoreFor = (r, type) => (paying ? paybackScore(paying, xpOf) : levelingList ? timeMoneyScore(weightOf(type), r, xpOf) : focusScore(weightOf(type), r, xpOf));
    const chain = chainBuilder(who, data, market, teaMode);
    const chainCaches = new Map();
    const heldPrice = (hrid, level = 0) => (level > 0 ? levelingOptions.plusHeld?.(hrid, level) || 0 : heldValue(market, data, hrid));
    const available = doable.map(({ action, evaluate, reach }) => {
        const teaScore = scoreFor(skillRefs[action.type], action.type);
        const current = evaluate(who.drinks[action.type] || [], teaScore);
        const fixed = fixedTeas?.[action.type];
        const best = fixed ? { result: evaluate(fixed, teaScore), worth: null } : bestTeas(action, who, data, market, evaluate, teaScore, { tie: TEA_TIE });
        if (fixed) best.worth = teaWorth(best.result, evaluate, teaScore);
        // Your teas don't unlock it: shown with the best teas, which hold the level tea it takes.
        let shown = teaMode === "best" || current.locked ? best.result : current;
        // Alchemy: what it gives may be worth more processed further (a chain) – when that suits the focus better.
        // Levelling at a price: with the XP worth something, a step that loses a little gold can still be the better chain.
        if (action.function === ALCHEMY_FUNCTION) {
            const single = shown;
            // Paid back: an XP is worth what it costs in your time at the single step – one more chain to weigh.
            const implied = paying && single.xpPerDay > 0 ? (paying - single.goldPerDay) / single.xpPerDay : null;
            for (const xpValue of implied > 0 ? [...CHAIN_XP_VALUES, implied] : CHAIN_XP_VALUES) {
                const chained = alchemyChain(single, who, data, market, chainCaches, { xpValue });
                if (chained && teaScore(chained) > teaScore(shown) + 1e-12) shown = chained;
            }
        }
        // Crafting: decomposing what you make to use its materials again – when that suits the focus better.
        const recycled = decomposeCraft(shown, who, data, market);
        if (recycled && teaScore(recycled) > teaScore(shown) + 1e-12) shown = recycled;
        // What is decomposed isn't sold: no stock, buyers or order book of it count.
        const recycling = !!shown.decomposeCraft;
        const price = recycling ? null : plan?.price?.(shown.action) ?? null;
        const liquidity = recycling ? REUSED_MARKET : plan?.liquidity?.(shown.action) ?? null;
        // Alchemy's products (coins, essences) aren't stock you are already selling.
        const stock = action.function === ALCHEMY_FUNCTION || recycling ? NO_STOCK : plan?.stock(shown.action);
        const suggestion = plan ? suggestCount(shown, { ...plan, stock, book: recycling ? null : plan.book(shown.action), price, liquidity, heldPrice }) : null;
        // Enhancing: what your coins carry.
        const budget = plan ? enhanceBudget(shown, plan) : null;
        // Ranked by what the planned hours give: a job your coins or your stock
        // keep short earns for only part of them, and materials bought up the
        // order book cost what they cost there, not the lowest ask.
        const fill = suggestion ? suggestion.fill : budget ? budget.fill : 1;
        // What you use from the inventory costs what it would sell for, not the ask.
        const upTheBook = ((suggestion?.batch.aboveAsk || 0) - (suggestion?.batch.heldSaving || 0)) * 24 / (suggestion?.plannedHours || 1);
        const chained = recycling ? null : chain(shown);
        const plannedGold = shown.goldPerDay * fill - upTheBook;
        const entry = {
            ...shown,
            teaMode,
            // The level tea it takes when your slots' teas don't unlock it.
            unlockTea: current.locked ? reach?.tea || null : null,
            current,
            best,
            suggestion,
            budget,
            chain: chained,
            // The share of the planned hours the job runs: what the ranking goes by.
            fill,
            // Gold a day over the planned hours: what the ranking goes by.
            plannedGoldPerDay: plannedGold,
            // Paid back: the hours of your time an hour of it takes (share; over 1 when it costs) and the XP a day over all of them.
            payBack: paying && shown.valid ? { perDay: paying, share: paybackShare(plannedGold, paying), xpPerDay: paybackXp(shown.xpPerDay * fill, paybackShare(plannedGold, paying)) } : null,
            // A train that makes the materials too, when that pays at least as well as buying them.
            chainSuggestion: plan && chained && chained.profitPerHour >= shown.profitPerHour ? suggestChainCount(shown, chained, { ...plan, stock: plan.stock(shown.action), price, liquidity }) : null,
            score: scoreFor(refs, action.type)({ skill: shown.skill, valid: shown.valid, goldPerDay: plannedGold, xpPerDay: shown.xpPerDay * fill }),
            levelsPerDay: countLevels ? levelProgress(who, data, true)(shown) : null,
            thinMargin: !!plan?.hideThinMargins && thinMargin(shown, price?.swing ?? null),
            teaSlots: who.slots[action.type],
            pouch: whoFor(who, action.type).pouch,
            // The loadout that puts its own teas in as the job starts: the place to change them.
            teaLoadout: who.own?.[action.type]?.teaLoadout || null,
            // A fixed setup (a 🔨 plan's one setup) is advised whenever your slots differ from it, even where it does a little less for this job alone.
            betterTeas: (current.locked && !best.result.locked) || (!sameTeas(best.result.teas, current.teas) && (!!fixed || teaScore(best.result) > teaScore(current) + 1e-9)),
        };
        if (plan) {
            // Teas for the suggested job; a gathering job runs for the hours planned.
            const runs = action.function === "/action_functions/gathering" || action.function === ENHANCE_FUNCTION;
            const hours = suggestion?.count ? suggestion.count / best.result.actionsPerHour : budget ? budget.hours : runs ? plan.hours : 0;
            entry.teaPlan = teaPurchase(entry, { hours, have: plan.have });
        }
        return entry;
    });
    // Thin margins (when the plan leaves them out) go last, after everything else that pays.
    available.sort((a, b) => b.valid - a.valid || a.thinMargin - b.thinMargin || b.score - a.score);

    // Fastest XP the skill earns today, for "how long until it unlocks".
    const fastestXp = {};
    for (const entry of available) fastestXp[entry.skill] = Math.max(fastestXp[entry.skill] || 0, entry.current.xpPerHour);
    const table = data.levelExperienceTable;
    const upcoming = near.map(({ action, reach }) => {
        const skillHrid = action.levelRequirement.skillHrid;
        // The level it unlocks at, a level tea counted.
        const required = reach.level;
        const evaluate = evaluator(action, required);
        const own = teaMode === "best" ? null : evaluate(who.drinks[action.type] || []);
        const atUnlock = own && !own.locked ? own : bestTeas(action, who, data, market, evaluate).result;
        const have = who.experience[skillHrid];
        const needXp = Array.isArray(table) && have !== null && table[required] !== undefined ? Math.max(0, table[required] - have) : null;
        const hours = needXp !== null && fastestXp[skillHrid] > 0 ? needXp / fastestXp[skillHrid] : null;
        return { ...atUnlock, needLevels: required - (who.levels[skillHrid] ?? 1), unlockAt: required, unlockTea: reach.tea, needXp, hoursToUnlock: hours };
    });
    upcoming.sort((a, b) => a.needLevels - b.needLevels || b.goldPerDay - a.goldPerDay);
    return { available, upcoming, refs: skillRefs };
}

