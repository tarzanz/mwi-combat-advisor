// The game's task board (Tasks → Task Board): what a task costs, how long it takes and
// what it pays back. A gathering or production task is worked out from the Skilling
// tab's rules (your level, buffs and the teas in the skill's slots): the materials
// bought at the ask, what you make sold as the Skilling tab sells (at the ask or the bid,
// after the market's tax), the reward's coins and the task tokens worth the best coins a
// token buys in the Task Shop. A combat task ("Defeat …") is judged by simulating each
// of your loadouts in every zone (and tier) the monster lives in (task-board-ui.js).

import { evaluateAction, whoFor } from "./skilling.js";
import { jobMaterials, queueUse } from "./job-materials.js";

export const RANDOM_TASK = "/quest_category/random_task";
export const ACTION_TASK = "/quest_type/action";
export const MONSTER_TASK = "/quest_type/monster";
const IN_PROGRESS = "/quest_status/in_progress";
const GONE = new Set(["/quest_status/claimed", "/quest_status/discarded"]);
export const COIN = "/items/coin";
export const TASK_TOKEN = "/items/task_token";

// The task board's tasks, newest first (the game's own order).
export function randomTasks(character) {
    return (character?.characterQuests || [])
        .filter((q) => q?.category === RANDOM_TASK && !GONE.has(q.status))
        .sort((a, b) => (a.id > b.id ? -1 : a.id < b.id ? 1 : 0));
}

export function taskRewards(quest) {
    let list = [];
    try {
        list = JSON.parse(quest?.itemRewardsJSON || "[]") || [];
    } catch {
        list = [];
    }
    const out = { coins: 0, tokens: 0, items: [] };
    for (const reward of list) {
        const count = Number(reward?.count) || 0;
        if (reward?.itemHrid === COIN) out.coins += count;
        else if (reward?.itemHrid === TASK_TOKEN) out.tokens += count;
        else if (reward?.itemHrid) out.items.push({ itemHrid: reward.itemHrid, count });
    }
    return out;
}

export const remainingOf = (quest) => Math.max(0, (Number(quest?.goalCount) || 0) - (Number(quest?.currentCount) || 0));

// What the card shows as its name ("Crafting - Birch Nature Staff", "Defeat - Stabby"):
// the action's or monster's name, used to find the task a card is for.
export function taskSubject(quest, data) {
    if (quest?.type === ACTION_TASK) return data.actionDetailMap?.[quest.actionHrid]?.name || null;
    if (quest?.type === MONSTER_TASK) return data.combatMonsterDetailMap?.[quest.monsterHrid]?.name || null;
    return null;
}

// Pairs the board's cards with the tasks: by the name and "Progress: n / goal" a card shows.
// cards: [{ name, current, goal }] in the board's order; returns one task (or null) a card.
export function matchCards(cards, quests, data) {
    const left = [...quests];
    return cards.map((card) => {
        const text = String(card.name || "").toLowerCase();
        const fits = (q, strict) => {
            const subject = taskSubject(q, data);
            if (!subject || !text.includes(subject.toLowerCase())) return false;
            if (card.goal !== null && card.goal !== undefined && Number(q.goalCount) !== card.goal) return false;
            return !strict || card.current === null || card.current === undefined || Number(q.currentCount) === card.current;
        };
        // The longest name wins ("Gobo Stabby" before "Stabby"), the exact count first.
        const pick = (strict) =>
            left
                .filter((q) => fits(q, strict))
                .sort((a, b) => (taskSubject(b, data) || "").length - (taskSubject(a, data) || "").length)[0];
        const quest = pick(true) || pick(false) || null;
        if (quest) left.splice(left.indexOf(quest), 1);
        return quest;
    });
}

// What one task token is worth: the most coins a token brings in the Task Shop (what the
// item sells for as the market prices it, a chest by what it holds), or 0 when nothing
// sells. The game keeps the Task Shop in taskShopItemDetailMap ({ itemHrid, cost: { itemHrid,
// count } }); a shop item paid in tokens elsewhere (costs: [...]) counts too.
// Returns { value, itemHrid, cost }.
export function taskTokenValue(data, market) {
    let best = { value: 0, itemHrid: null, cost: 0 };
    const list = (map) => (map instanceof Map ? [...map.values()] : Object.values(map || {}));
    for (const entry of [...list(data.taskShopItemDetailMap), ...list(data.shopItemDetailMap)]) {
        const costs = entry?.cost ? [entry.cost] : entry?.costs || [];
        if (costs.length !== 1 || costs[0]?.itemHrid !== TASK_TOKEN || !(costs[0].count > 0) || !entry.itemHrid) continue;
        const price = market.sell(entry.itemHrid)?.price || 0;
        const value = price / costs[0].count;
        if (value > best.value) best = { value, itemHrid: entry.itemHrid, cost: costs[0].count };
    }
    return best;
}

// The rewards in coins: the coins, the items as they sell, the tokens at token.value.
export function rewardValue(rewards, market, token) {
    const items = rewards.items.reduce((sum, r) => sum + r.count * (market.sell(r.itemHrid)?.price || 0), 0);
    return { coins: rewards.coins, items, tokens: rewards.tokens * (token?.value || 0) };
}

// The task badge in the trinket slot: its task speed (actions of a task on the board are that
// much faster – the game multiplies it with the other speed) and task damage (more damage to
// a task's monster only). equipped: [{ itemHrid, enhancementLevel }] (skillingCharacter's).
const TRINKET = "/equipment_types/trinket";
export function taskBadge(equipped, data) {
    const multipliers = data.enhancementLevelTotalBonusMultiplierTable || [];
    const out = { itemHrid: null, speed: 0, damage: 0 };
    for (const item of equipped || []) {
        const detail = data.itemDetailMap?.[item?.itemHrid]?.equipmentDetail;
        if (detail?.type !== TRINKET) continue;
        const m = multipliers[item.enhancementLevel || 0] || 0;
        out.itemHrid = item.itemHrid;
        out.speed += (detail.noncombatStats?.taskSpeed || 0) + (detail.noncombatEnhancementBonuses?.taskSpeed || 0) * m;
        out.damage += (detail.combatStats?.taskDamage || 0) + (detail.combatEnhancementBonuses?.taskDamage || 0) * m;
    }
    return out;
}

// A gathering or production task: the time left, the materials and teas bought, what is
// made and sold, the reward, and the balance. Each finished action counts once for the
// task (also an efficiency repeat), so the actions left are the task's count left.
// options: { teas } overrides the teas in the skill's slots; { token } from taskTokenValue.
export function actionTaskEstimate(quest, who, data, market, { teas = null, token = null } = {}) {
    const action = data.actionDetailMap?.[quest?.actionHrid];
    if (!action) return null;
    const skill = action.levelRequirement?.skillHrid;
    const level = who.levels?.[skill] ?? 1;
    const used = teas || who.drinks?.[action.type] || [];
    const badge = taskBadge(whoFor(who, action.type).equipped, data);
    const r = evaluateAction(action, badge.speed > 0 ? { ...who, taskSpeed: badge.speed } : who, data, market, used, level);
    const actions = remainingOf(quest);
    const hours = r.actionsPerHour > 0 ? actions / r.actionsPerHour : Infinity;
    const materials = r.inputs.map((i) => ({ itemHrid: i.itemHrid, count: i.count * actions, price: i.price, value: i.value * actions }));
    const products = r.outputs.map((o) => ({ itemHrid: o.itemHrid, kind: o.kind, count: o.count * actions, price: o.price, value: o.value * actions, source: o.sell?.source || null }));
    const teaCost = r.teaPerHour * (Number.isFinite(hours) ? hours : 0);
    const drinks = r.teaCosts.map((t) => ({ itemHrid: t.itemHrid, count: r.drinksPerHour * (Number.isFinite(hours) ? hours : 0), price: t.price }));
    const materialCost = materials.reduce((sum, m) => sum + m.value, 0);
    const sales = products.reduce((sum, p) => sum + p.value, 0);
    const rewards = taskRewards(quest);
    const reward = rewardValue(rewards, market, token);
    const cost = materialCost + teaCost;
    const net = sales + reward.coins + reward.items - cost;
    return {
        kind: "action",
        quest,
        action,
        skill,
        level,
        teas: used,
        artisan: r.artisan,
        drinksPerHour: r.drinksPerHour,
        actions,
        actionsPerHour: r.actionsPerHour,
        taskSpeed: badge.speed,
        hours,
        xp: r.xpPerAction * actions,
        materials,
        products,
        drinks,
        materialCost,
        teaCost,
        cost,
        sales,
        rewards,
        reward,
        // Without the task: what the same hours would make with these teas (the reward is the task's extra).
        work: sales - cost,
        net,
        netWithTokens: net + reward.tokens,
        missing: r.inputs.filter((i) => i.price === null).map((i) => i.itemHrid),
        unsellable: r.outputs.some((o) => o.kind === "product" && o.sell?.source === "vendor" && !o.price),
    };
}

// Prices don't matter for what a job uses.
const NO_PRICES = { sell: () => ({ price: 0 }), buy: () => 0 };

// What to buy for the rest of a task, as the action window works it out (job-materials.js):
// the materials with a margin for Artisan's luck (it saves at random, so the mean alone
// comes up short about every other time), the teas in the skill's slots, and what the
// other jobs in the queue still need held back from the inventory. Jobs of the task's own
// action are left out of the queue – they are the task. have(hrid) -> count in the inventory.
// Returns { lines: [{ hrid, need, queued, have, buy, tea }], endless: [actionHrid] }.
export function taskShopping(e, queue, who, data, have) {
    if (!e?.actions) return { lines: [], endless: [] };
    const others = (queue || []).filter((job) => job?.actionHrid !== e.action.hrid);
    const queued = queueUse(others, data, (action) => {
        try {
            return evaluateAction(action, who, data, NO_PRICES);
        } catch {
            return null;
        }
    });
    const job = { action: e.action, count: e.actions, artisan: e.artisan, teas: e.teas, actionsPerHour: e.actionsPerHour, drinksPerHour: e.drinksPerHour };
    const lines = jobMaterials(job, queued.uses, have);
    const endless = [...new Set(queued.endless)].filter((hrid) => {
        const action = data.actionDetailMap?.[hrid];
        const uses = new Set([...(action?.inputItems || []).map((i) => i.itemHrid), ...(who.drinks?.[action?.type] || [])]);
        return lines.some((line) => uses.has(line.hrid));
    });
    return { lines, endless };
}

// ---------- combat tasks ----------

// The zones (not dungeons) a monster turns up in: [{ zoneHrid, name, alone }] – alone when the
// zone holds that monster only (every encounter counts for the task).
export function monsterZones(data, monsterHrid) {
    const zones = [];
    for (const action of Object.values(data.actionDetailMap || {})) {
        const info = action?.combatZoneInfo;
        if (action.type !== "/action_types/combat" || !info || info.isDungeon) continue;
        const spawns = info.fightInfo?.randomSpawnInfo?.spawns || [];
        const bosses = info.fightInfo?.bossSpawns || [];
        if (![...spawns, ...bosses].some((s) => s?.combatMonsterHrid === monsterHrid)) continue;
        zones.push({ zoneHrid: action.hrid, name: action.name, alone: spawns.length === 1 && !bosses.length, maxTier: info.maxDifficulty ?? action.maxDifficulty ?? null, sortIndex: action.sortIndex ?? 0 });
    }
    return zones.sort((a, b) => a.sortIndex - b.sortIndex);
}

// One loadout in one zone and tier, for a task: result is a simulation summary (analysis.js:
// kills an hour by monster, deaths an hour, loot and cost an hour, xp).
export function fightOption(quest, setup, zone, tier, result, { rewardCoins = 0 } = {}) {
    const killsPerHour = result?.kills?.[quest.monsterHrid] || 0;
    const left = remainingOf(quest);
    const hours = killsPerHour > 0 ? left / killsPerHour : Infinity;
    const deaths = result?.deaths || 0;
    const loot = Number.isFinite(hours) ? (result.loot || 0) * hours : 0;
    const cost = Number.isFinite(hours) ? (result.cost || 0) * hours : 0;
    const xpTotal = Number.isFinite(hours) ? (result.xpTotal || 0) * hours : 0;
    return {
        setupId: setup.id,
        setupName: setup.name,
        zone,
        tier,
        killsPerHour,
        hours,
        deaths,
        deathsTotal: Number.isFinite(hours) ? deaths * hours : Infinity,
        // Shown only: the share of encounters (waves) you come out of alive (a death costs 150 s, in the hours already).
        winRate: result?.encounters > 0 ? Math.max(0, 1 - deaths / result.encounters) : killsPerHour > 0 ? 1 : 0,
        loot,
        cost,
        xpTotal,
        net: loot - cost + rewardCoins,
        lootPerHour: result.loot || 0,
        costPerHour: result.cost || 0,
    };
}

// Coins an hour the options are compared at: your time's worth (timeValue: your best skilling's
// gold an hour), or what the best-paying fight earns when that is more – else a slow way through
// a paying fight would beat a quick one just by lasting longer. 0: your time's worth isn't known.
function hourWorth(options, timeValue) {
    if (!(timeValue > 0)) return 0;
    return Math.max(timeValue, ...options.filter((o) => Number.isFinite(o.hours)).map((o) => o.lootPerHour - o.costPerHour));
}

// The best way through a task for each loadout, best first, on time and coins alone: the coins it
// leaves less its hours at what your time is worth. Deaths don't count by themselves – the 150 s
// each costs is in the hours already. Without a worth for your time: the fastest. A loadout that
// never kills the monster comes last, and with only such ones the verdict is to reroll.
export function judgeMonsterTask(options, { timeValue = 0 } = {}) {
    const worth = hourWorth(options, timeValue);
    const score = (o) => (!Number.isFinite(o.hours) ? -Infinity : worth > 0 ? o.net - o.hours * worth : -o.hours);
    const byScore = (a, b) => (score(a) === score(b) ? 0 : score(b) - score(a));
    const bySetup = new Map();
    for (const o of [...options].sort(byScore)) if (!bySetup.has(o.setupId)) bySetup.set(o.setupId, o);
    const setups = [...bySetup.values()];
    const best = setups[0] || null;
    return { setups, best, verdict: !best ? "none" : Number.isFinite(best.hours) ? "fight" : "reroll" };
}
