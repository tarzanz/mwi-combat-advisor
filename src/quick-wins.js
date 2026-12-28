// ⚡ Quick wins: over every skill at once, the gear and house rooms that pay for
// themselves within a few days of use, and 👕 which skills are worth a loadout of
// their own. Pure: no browser.
//
// - What a purchase gives is measured as in "Upgrades that pay back" (rankUpgrades), but
//   an XP counts too: it is worth the gold you give up to get it – what an hour of your
//   best gold job makes more than an hour of the skill, per XP. So +5% speed is worth
//   about 5% of your time in any skill, and the skills compare without a setting. In the
//   skill that earns the most, XP costs nothing and only gold counts.
// - The payback is in time spent on the skill, not days on the calendar, and says nothing
//   about how much you do it.
// - Each skill is measured in the loadout the game puts on for it: its own, else the one
//   for all skills (shared), else what you wear. A piece in a shared loadout is worn for
//   every skill on it, so one that costs another skill too much isn't a quick win there –
//   it is what a loadout of its own is for.

import { skillType, skillingCharacter } from "./skilling.js";
import { gearMeter, rankUpgrades } from "./skilling-upgrades.js";
import { loadoutSkillBuffs } from "./labyrinth-skill-loadouts.js";

export const QUICK = { limitDays: 5, minShare: 0.02 };
export const WORN = "what you wear"; // the "loadout" without loadouts
const INVENTORY = "/item_locations/inventory";
// Slots that never call for a loadout of their own: a tool serves one skill, the pouch and badge all of them.
const NO_LOADOUT_SLOT = /(_tool|\/pouch|\/trinket)$/;
// A shared piece may cost another skill this share of what it gives the best one.
const MAX_LOSS = 0.5;

export const slotOf = (itemHrid, data) => "/item_locations/" + (data.itemDetailMap[itemHrid]?.equipmentDetail?.type || "").split("/").pop();
const same = (a, b) => a && b && a.itemHrid === b.itemHrid && a.enhancementLevel === b.enhancementLevel;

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

// The loadout a skill is worked in: { key, name, shared (for all skills), loadout, gear: slot -> item }.
export function skillLoadout(skill, character, items, data, owned = ownedLevels(items, data)) {
    const all = Object.entries(character?.characterLoadoutMap || {}).filter(([, l]) => l?.wearableMap).map(([id, l]) => ({ ...l, id: String(id) }));
    const own = all.filter((l) => l.actionTypeHrid === skillType(skill));
    const loadout = own.find((l) => l.isDefault) || own[0] || all.find((l) => !l.actionTypeHrid && l.isDefault) || null;
    const gear = {};
    if (!loadout) {
        for (const item of items.values()) if (item.itemHrid && item.itemLocationHrid !== INVENTORY) gear[item.itemLocationHrid] = { itemHrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 };
        return { key: "worn", name: WORN, shared: true, loadout: null, gear };
    }
    for (const [slot, hash] of Object.entries(loadout.wearableMap)) {
        const item = hashItem(hash);
        // As the game puts it on: the saved +level when it must be exact, else the highest you have.
        const levels = item && owned[item.itemHrid];
        if (levels?.length) gear[slot] = { itemHrid: item.itemHrid, enhancementLevel: loadout.useExactEnhancement && levels.includes(item.enhancementLevel) ? item.enhancementLevel : levels[0] };
    }
    return { key: loadout.id, name: loadout.name || "Loadout", shared: !loadout.actionTypeHrid, loadout, gear };
}

// The character in a loadout's gear, for one skill, with the teas given.
function whoIn(skill, setup, teas, character, items, data) {
    const type = skillType(skill);
    let who;
    if (!setup.loadout) who = skillingCharacter(character, items, data);
    else {
        const worn = new Map(Object.entries(setup.gear).map(([slot, item]) => [slot, { ...item, itemLocationHrid: slot, count: 1 }]));
        const wearableMap = Object.fromEntries(Object.entries(setup.gear).map(([slot, i]) => [slot, `${i.itemHrid}::${i.enhancementLevel}`]));
        const buffs = loadoutSkillBuffs({ ...setup.loadout, wearableMap }, skill, data, character.characterTalismans);
        who = skillingCharacter({ ...character, noncombatStats: null, equipmentActionTypeBuffsMap: { ...(character.equipmentActionTypeBuffsMap || {}), [type]: buffs } }, worn, data);
    }
    return teas?.length ? { ...who, drinks: { ...who.drinks, [type]: teas }, slots: { ...who.slots, [type]: Math.max(who.slots[type], teas.length) } } : who;
}

// What you own beside the gear of a loadout: itemHrid -> [+levels].
function ownedBeside(gear, owned) {
    const out = {};
    for (const [hrid, levels] of Object.entries(owned)) {
        const worn = Object.values(gear).find((g) => g.itemHrid === hrid);
        const rest = worn ? levels.filter((l) => l !== worn.enhancementLevel) : levels;
        if (rest.length) out[hrid] = rest;
    }
    return out;
}

// A skill as the game does it, whatever you wear now: in its loadout's gear, with today's teas.
// -> { setup, who, owned (what you have beside that gear) }
export function inLoadout(skill, { character, items, data }) {
    const owned = ownedLevels(items, data);
    const setup = skillLoadout(skill, character, items, data, owned);
    return { setup, who: whoIn(skill, setup, null, character, items, data), owned: ownedBeside(setup.gear, owned) };
}

// Step 1, a skill at a time: a day of it in its loadout, on the job you'd do.
// job: { hrid, teas, share (of the day that the market and your coins keep it going), leveling }.
export function prepareSkill(skill, job, { character, items, data, market }) {
    const owned = ownedLevels(items, data);
    const setup = skillLoadout(skill, character, items, data, owned);
    const who = whoIn(skill, setup, job?.teas, character, items, data);
    const share = Math.min(1, Math.max(0.01, job?.share ?? 1));
    const meter = gearMeter(who, data, market, skill, { actionHrid: job?.hrid || null, leveling: { ...job?.leveling, share } });
    if (!meter) return null;
    return { skill, setup, who, owned, base: meter.base, gold: meter.base.goldPerDay * share, xp: meter.base.xpPerDay * share, share, actionHrid: meter.base.action.hrid || job?.hrid || null, leveling: job?.leveling || {} };
}

// What a day of your time is worth here: the best of the skills' own days, measured as they are (in its
// loadout, everything bought) – or what you set yourself. Not the list's top figure: that one may live off
// materials you hold, and the best skill, measured without them, would then seem to give up gold to itself.
export const timeWorth = (prepared, manual = null) => manual ?? Math.max(0, ...prepared.map((p) => p.gold));

// Step 2: what could be bought or put on for it. perDay: the gold a day your time is worth.
export function skillUpgrades(p, perDay, { data, market, listings, bids, houseLevels }) {
    const leveling = { ...p.leveling, share: p.share, xpPrice: p.xp > 0 ? Math.max(0, (perDay - p.gold) / p.xp) : 0 };
    const owned = ownedBeside(p.setup.gear, p.owned);
    const options = { actionHrid: p.actionHrid, leveling };
    const { upgrades, outlived } = rankUpgrades(p.who, data, market, p.skill, { equipped: p.setup.gear, owned, listings, bids, houseLevels, allRooms: true, ...options });
    return { ...p, perDay, upgrades, outlived: outlived || [], meter: gearMeter(p.who, data, market, p.skill, options) };
}

const days = (cost, gain) => (gain > 0 ? Math.max(0, cost) / gain : Infinity);

// Of the choices for one slot, the dearest whose every step up from a cheaper one still pays within the limit.
function bestStep(choices, limit) {
    let at = null;
    for (const c of [...choices].sort((a, b) => a.cost - b.cost || b.gain - a.gain)) {
        if (c.gain <= (at?.gain || 0) + 1) continue;
        if (days(c.cost - (at?.cost || 0), c.gain - (at?.gain || 0)) <= limit) at = c;
    }
    return at;
}

function groupByLoadout(skills) {
    const byLoadout = new Map();
    for (const s of skills) {
        if (!byLoadout.has(s.setup.key)) byLoadout.set(s.setup.key, []);
        byLoadout.get(s.setup.key).push(s);
    }
    return byLoadout;
}

// The pieces for one loadout, one a slot. group: the skills worked in it; dear (a Set) gets what costs
// more than your coins, clash(skill, "item+level") what suits one skill but costs the others too much.
function loadoutPicks(group, { data, coins, limitDays, dear = new Set(), clash = () => {} }) {
    const wins = [];
    const gear = group[0].setup.gear;
    const slots = new Map(); // slot -> "item+level" -> choice
    for (const s of group) {
        for (const u of s.upgrades) {
            if (u.kind !== "item") continue;
            const id = `${u.itemHrid}+${u.enhancementLevel}`;
            if (u.price > coins) {
                if (u.paybackDays <= limitDays) dear.add(id);
                continue;
            }
            const slot = slotOf(u.itemHrid, data);
            if (!slots.has(slot)) slots.set(slot, new Map());
            const choices = slots.get(slot);
            if (!choices.has(id)) choices.set(id, { id, kind: "item", itemHrid: u.itemHrid, enhancementLevel: u.enhancementLevel, price: u.price, cost: u.cost, owned: u.owned, extraSlots: u.extraSlots, replaces: gear[slot] || null, by: [] });
            choices.get(id).by.push({ skill: s.skill, gain: u.gainPerDay, days: u.paybackDays });
        }
    }
    for (const [slot, choices] of slots) {
        const fits = [];
        for (const c of choices.values()) {
            c.by.sort((a, b) => b.gain - a.gain);
            c.gain = c.by[0].gain;
            if (days(c.cost, c.gain) > limitDays) continue;
            c.hurts = [];
            if (group.length > 1 && !NO_LOADOUT_SLOT.test(slot)) {
                for (const s of group) {
                    if (c.by.some((b) => b.skill === s.skill)) continue;
                    const gain = s.meter?.gain([{ from: gear[slot] || null, to: c }]) ?? 0;
                    // Under a thousandth of your time isn't worth a word.
                    if (gain < -s.perDay / 1000) c.hurts.push({ skill: s.skill, gain });
                }
                c.hurts.sort((a, b) => a.gain - b.gain);
            }
            if (c.hurts.length && -c.hurts[0].gain > MAX_LOSS * c.gain) {
                for (const b of c.by) clash(b.skill, c.id);
            } else fits.push(c);
        }
        // One piece a slot: the best for each skill, and of those the one that gives all of them the most.
        const total = (c) => c.by.reduce((sum, b) => sum + b.gain, 0);
        const gainFor = (c, skill) => c.by.find((b) => b.skill === skill)?.gain || 0;
        const picks = [...new Set(group.map((s) => bestStep(fits.map((c) => ({ c, cost: c.cost, gain: gainFor(c, s.skill) })), limitDays)?.c).filter(Boolean))];
        const pick = picks.sort((a, b) => total(b) - total(a) || a.cost - b.cost)[0];
        if (!pick) continue;
        // The rest suit other skills (their charms): for a loadout of their own.
        for (const c of picks) for (const b of c.by) if (group.length > 1 && !NO_LOADOUT_SLOT.test(slot) && gainFor(pick, b.skill) < b.gain * MAX_LOSS) clash(b.skill, c.id);
        const quicker = fits.filter((c) => !c.owned && c.itemHrid === pick.itemHrid && c.cost < pick.cost && days(c.cost, c.gain) < days(pick.cost, pick.gain) / 2).sort((a, b) => days(a.cost, a.gain) - days(b.cost, b.gain))[0];
        wins.push({ ...pick, slot, skill: pick.by[0].skill, days: days(pick.cost, pick.gain), helps: pick.by.filter((b) => b.days <= limitDays), loadout: group[0].setup.name, first: quicker ? { itemHrid: quicker.itemHrid, enhancementLevel: quicker.enhancementLevel, price: quicker.price, days: days(quicker.cost, quicker.gain) } : null });
    }
    return wins;
}

// What each loadout your skills are worked in should change, slot by slot, from the same sums as the
// list: { swap (the best piece you own, when better than the one in it), buy (one for sale that pays
// back within the limit, over the piece you own too) }, each a win as quickWins gives them.
// -> Map loadout id -> { id, name, shared, skills, slots: { slot: { swap, buy } } }
export function gearAdvice(skills, { data, coins = Infinity, limitDays = QUICK.limitDays } = {}) {
    const out = new Map();
    for (const [id, group] of groupByLoadout(skills)) {
        if (id === "worn") continue; // no loadout to change
        const { name, shared } = group[0].setup;
        const slots = {};
        const least = Math.max(...group.map((s) => s.perDay)) / 1000; // of your time, not worth a tap
        const own = group.map((s) => ({ ...s, upgrades: s.upgrades.filter((u) => u.owned) }));
        for (const w of loadoutPicks(own, { data, coins, limitDays })) if (w.gain > least) (slots[w.slot] ||= {}).swap = w;
        for (const w of loadoutPicks(group, { data, coins, limitDays })) if (!w.owned) (slots[w.slot] ||= {}).buy = w;
        out.set(id, { id, name, shared, skills: group.map((s) => s.skill), slots });
    }
    return out;
}

// Step 3: the list. skills: what skillUpgrades gave; coins: what you can spend.
// -> { wins: [{ kind, itemHrid, enhancementLevel, price, cost, owned, days, skill, gain, helps: [{ skill, days, gain }],
//      hurts: [{ skill, gain }], loadout, first (a cheaper one that pays back much sooner) }] by payback,
//      loadouts: [{ skill, items, cost, gain, share, days, from, cowbells }], dear: how many you can't afford }
export function quickWins(skills, { data, coins = Infinity, limitDays = QUICK.limitDays, cowbell = null } = {}) {
    const dear = new Set();
    const wins = [];
    const conflicts = new Map(); // skill -> Set of "item+level" its shared loadout shouldn't wear
    const clash = (skill, id) => {
        if (!conflicts.has(skill)) conflicts.set(skill, new Set());
        conflicts.get(skill).add(id);
    };
    const byLoadout = groupByLoadout(skills);
    for (const group of byLoadout.values()) wins.push(...loadoutPicks(group, { data, coins, limitDays, dear, clash }));
    // The same piece for two loadouts is bought once.
    for (let i = 0; i < wins.length; i++) {
        for (let j = wins.length - 1; j > i; j--) {
            if (!same(wins[i], wins[j])) continue;
            const [keep, other] = wins[i].days <= wins[j].days ? [wins[i], wins[j]] : [wins[j], wins[i]];
            wins[i] = { ...keep, helps: [...keep.helps, ...other.helps], hurts: [...keep.hurts, ...other.hurts], loadout: `${keep.loadout}, ${other.loadout}` };
            wins.splice(j, 1);
        }
    }
    // House rooms help whatever you wear, and can't be sold again.
    const rooms = new Map();
    for (const s of skills) {
        for (const u of s.upgrades) {
            if (u.kind !== "house" || u.price === null) continue;
            if (!rooms.has(u.roomHrid)) rooms.set(u.roomHrid, { kind: "house", id: u.roomHrid, roomHrid: u.roomHrid, name: u.name, level: u.level, price: u.price, cost: u.price, materials: u.materials, owned: false, hurts: [], first: null, by: [] });
            rooms.get(u.roomHrid).by.push({ skill: s.skill, gain: u.gainPerDay, days: u.paybackDays });
        }
    }
    for (const room of rooms.values()) {
        room.by.sort((a, b) => b.gain - a.gain);
        const top = room.by[0];
        if (top.days > limitDays) continue;
        if (room.price > coins) dear.add(room.id);
        else wins.push({ ...room, skill: top.skill, gain: top.gain, days: top.days, helps: room.by.filter((b) => b.days <= limitDays) });
    }
    wins.sort((a, b) => a.days - b.days || b.gain - a.gain);
    return { wins, loadouts: ownLoadouts(skills, conflicts, byLoadout, { data, coins, limitDays, cowbell }), dear: dear.size };
}

// 👕 The skills on a shared loadout that would gain from one of their own: the pieces that suit the
// skill and cost the others too much, worn together. from: the shared loadout's name; share: of your
// time's worth; cowbells: the most a loadout may cost to pay back within the limit too.
function ownLoadouts(skills, conflicts, byLoadout, { data, coins, limitDays, cowbell }) {
    const out = [];
    for (const s of skills) {
        const ids = conflicts.get(s.skill);
        if (!ids || !s.setup.shared || byLoadout.get(s.setup.key).length < 2 || !s.meter) continue;
        const slots = new Map();
        for (const u of s.upgrades) {
            if (u.kind !== "item" || u.price > coins || !ids.has(`${u.itemHrid}+${u.enhancementLevel}`)) continue;
            const slot = slotOf(u.itemHrid, data);
            if (!slots.has(slot)) slots.set(slot, []);
            slots.get(slot).push({ slot, itemHrid: u.itemHrid, enhancementLevel: u.enhancementLevel, price: u.price, cost: u.cost, owned: u.owned, gain: u.gainPerDay });
        }
        const items = [];
        let spent = 0;
        for (const pick of [...slots.values()].map((list) => bestStep(list, limitDays)).filter(Boolean).sort((a, b) => days(a.cost, a.gain) - days(b.cost, b.gain))) {
            if (spent + pick.price > coins) continue;
            spent += pick.price;
            items.push(pick);
        }
        if (!items.length) continue;
        const gain = s.meter.gain(items.map((i) => ({ from: s.setup.gear[i.slot] || null, to: i })));
        const cost = items.reduce((sum, i) => sum + i.cost, 0);
        const share = s.perDay > 0 ? gain / s.perDay : 0;
        if (share < QUICK.minShare || days(cost, gain) > limitDays) continue;
        out.push({ skill: s.skill, items, price: spent, cost, gain, share, days: days(cost, gain), from: s.setup.name, cowbells: cowbell > 0 ? Math.floor((gain * limitDays - cost) / cowbell) : null });
    }
    return out.sort((a, b) => b.gain - a.gain);
}
