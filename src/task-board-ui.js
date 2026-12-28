// A box under every task on the game's Task Board: for gathering and production, the time
// left, what the materials and teas cost, what you make sells for, the reward and whether
// it all pays back; for "Defeat …", a check of your loadouts against the monster (the time
// to finish and the coins it leaves), the best first.

import { getClientData, itemName, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { visible } from "./game-nav.js";
import { whoNow } from "./skilling-now.js";
import { loadoutGear, ownedLevels } from "./skilling-loadouts.js";
import { combatLoadouts } from "./profile.js";
import { skillingMarket } from "./skilling-ui.js";
import { inventoryCounts } from "./plan-train.js";
import { timeValue } from "./make-ui.js";
import { ACTION_TASK, MONSTER_TASK, actionTaskEstimate, judgeMonsterTask, matchCards, monsterZones, randomTasks, remainingOf, taskBadge, taskRewards, taskShopping, taskTokenValue } from "./task-board.js";

const SCAN_MS = 400;
const CARD = '[class*="RandomTask_randomTask__"]';
const CARD_NAME = '[class*="RandomTask_name__"]';
// The "Progress: n / goal" line (not the progress bar, whose class starts the same).
const CARD_PROGRESS = '[class*="RandomTask_progress"]:not([class*="RandomTask_progressBar"])';
const CHECK_KEY = "mwia-task-checks";
const CHECK_MAX_AGE_MS = 3 * 24 * 3600 * 1000;
const TASK_LIST = '[class*="TasksPanel_taskList"]';
const AUTO_KEY = "mwia-task-auto";
// After the board shows, a moment before a check starts (the game is still drawing).
const AUTO_DELAY_MS = 1500;

function loadAuto() {
    try {
        return localStorage.getItem(AUTO_KEY) !== "0";
    } catch {
        return true;
    }
}

// checks: quest id -> { at, remaining, judged } (the combat check, kept for the task's life)
const t = { deps: null, scanTimer: null, loading: null, checks: loadChecks(), running: null, status: new Map(), open: new Set(), token: null, tokenKey: "", auto: loadAuto(), failed: new Set(), autoTimer: null };

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const signed = (n) => (n >= 0 ? "+" : "−") + shortCoins(Math.abs(n));
const pct = (f) => `${(Math.floor(f * 1000) / 10).toLocaleString("en-US", { maximumFractionDigits: f >= 0.9 ? 1 : 0 })}%`;
const whole = (n) => Math.round(n).toLocaleString("en-US");
const count = (n) => (Number.isInteger(n) ? whole(n) : n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 10 ? n.toFixed(1) : n.toFixed(2));

export function hoursText(hours) {
    if (!Number.isFinite(hours)) return "never";
    const minutes = Math.max(1, Math.round(hours * 60));
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
    return `${(hours / 24).toFixed(1)} days`;
}

// A reroll keeps the task's id and changes the monster (and the count): a check is for one of them only –
// and for the task badges in the combat loadouts then (another badge, or none, checks again) – what you wear when there are none.
const badgeDamage = () => {
    const data = getClientData();
    if (!data) return 0;
    const damage = (items) => Math.round(taskBadge(items, data).damage * 1000);
    const owned = ownedLevels(state.items, data);
    const loadouts = combatLoadouts(state.character).map((l) => damage(Object.values(loadoutGear(l, owned))));
    return loadouts.length ? loadouts.join() : damage([...state.items.values()].filter((i) => i.itemHrid && i.itemLocationHrid !== "/item_locations/inventory"));
};
// v2: ranked on time and coins (before v0.168.0 on deaths first).
const taskKey = (q) => `v2|${q.id}|${q.monsterHrid || q.actionHrid || ""}|${q.goalCount}|${badgeDamage()}`;
const checkOf = (q) => {
    const c = t.checks.get(String(q.id));
    return c && c.key === taskKey(q) ? c : null;
};
const failedOf = (q) => t.failed.has(taskKey(q));

function loadChecks() {
    try {
        const saved = JSON.parse(localStorage.getItem(CHECK_KEY) || "{}");
        return new Map(Object.entries(saved).filter(([, c]) => Date.now() - c.at < CHECK_MAX_AGE_MS));
    } catch {
        return new Map();
    }
}

function saveChecks() {
    const live = new Set(randomTasks(state.character).map((q) => String(q.id)));
    for (const id of [...t.checks.keys()]) if (state.character && !live.has(id)) t.checks.delete(id);
    try {
        localStorage.setItem(CHECK_KEY, JSON.stringify(Object.fromEntries(t.checks)));
    } catch {
        // kept for this session only
    }
}

// deps: settings(), prepare() (game data and prices), addToCart(items), checkMonster(quest, onProgress) -> fight options,
// busy() -> the advisor runs something else (no automatic check meanwhile)
export function startTaskBoard(deps) {
    t.deps = deps;
    onStateChange((type) => {
        if (type === "quests_updated" || type === "action_completed" || type === "actions_updated" || type === "init_character_data") scheduleScan();
    });
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-task-box"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("toggle", onToggle, true);
    document.addEventListener("change", onChange, true);
}

function scheduleScan() {
    if (t.scanTimer) return;
    t.scanTimer = setTimeout(() => {
        t.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] task board", error);
        }
    }, SCAN_MS);
}

const readNumber = (text) => Number(String(text).replace(/[,\s]/g, ""));
function readCard(card) {
    const name = card.querySelector(CARD_NAME)?.textContent || "";
    const progress = card.querySelector(CARD_PROGRESS)?.textContent || card.textContent || "";
    const match = progress.match(/([\d,\s]+)\s*\/\s*([\d,\s]+)/);
    return { name, current: match ? readNumber(match[1]) : null, goal: match ? readNumber(match[2]) : null };
}

function tokenValue(data, market) {
    const key = [pricesStamp(), t.deps.settings().skillingSellAt].join("|");
    if (t.tokenKey !== key) {
        t.token = taskTokenValue(data, market);
        t.tokenKey = key;
    }
    return t.token;
}

function scan() {
    const cards = [...document.querySelectorAll(CARD)].filter(visible);
    if (!cards.length || !state.character) {
        document.querySelectorAll(".mwia-task-box, .mwia-task-bar").forEach((box) => box.remove());
        return;
    }
    const data = getClientData();
    if (!data || !pricesStamp()) {
        t.loading ||= t.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] task board", error)).finally(() => (t.loading = null));
        return;
    }
    const quests = matchCards(cards.map(readCard), randomTasks(state.character), data);
    const settings = t.deps.settings();
    const market = skillingMarket(settings.skillingSellAt);
    const who = whoNow();
    const token = tokenValue(data, market);
    const have = inventoryCounts(state.items);
    cards.forEach((card, i) => {
        const quest = quests[i];
        let box = card.querySelector(":scope > .mwia-task-box");
        if (!quest || (quest.type !== ACTION_TASK && quest.type !== MONSTER_TASK)) {
            box?.remove();
            return;
        }
        if (!box) {
            box = document.createElement("div");
            box.className = "mwia-task-box";
            card.appendChild(box);
        }
        let html;
        try {
            html = quest.type === ACTION_TASK ? actionHtml(quest, actionTaskEstimate(quest, who, data, market, { token }), token, have, settings, who, data) : monsterHtml(quest, data);
        } catch (error) {
            console.warn("[MWI Advisor] task board", error);
            html = `<div class="mwia-guide-status">MWI Advisor couldn't work this task out: ${esc(error.message)}</div>`;
        }
        if (box.dataset.html !== html) {
            box.dataset.html = html;
            box.innerHTML = html;
        }
    });
    const fights = quests.filter((q) => q?.type === MONSTER_TASK && remainingOf(q) > 0 && monsterZones(data, q.monsterHrid).length);
    showBar(cards[0], fights);
    autoCheck(fights);
}

// Above the task list: the switch for checking fights by themselves, and what it is doing.
function showBar(firstCard, fights) {
    const list = firstCard.closest(TASK_LIST) || firstCard.parentElement;
    let bar = list?.parentElement?.querySelector(":scope > .mwia-task-bar");
    if (!fights.length) {
        bar?.remove();
        return;
    }
    if (!bar) {
        bar = document.createElement("div");
        bar.className = "mwia-task-bar";
        list.before(bar);
    }
    const waiting = fights.filter((q) => !checkOf(q) && !failedOf(q)).length;
    const state_ = t.running ? `checking ${t.running.done}/${t.running.total || "?"}` : t.auto && waiting ? `${waiting} to check` : "";
    const html = `<label><input type="checkbox" data-task-auto ${t.auto ? "checked" : ""}> ⚔ Check fights automatically</label>${state_ ? ` <span class="mwia-dim">${state_}</span>` : ""}`;
    if (bar.dataset.html !== html) {
        bar.dataset.html = html;
        bar.innerHTML = html;
    }
}

// One fight at a time, when the advisor has nothing else running: the first task without a check.
function autoCheck(fights) {
    if (!t.auto || t.running || t.autoTimer || t.deps.busy?.()) return;
    const next = fights.find((q) => !checkOf(q) && !failedOf(q));
    if (!next) return;
    t.autoTimer = setTimeout(() => {
        t.autoTimer = null;
        const still = t.auto && !t.running && !t.deps.busy?.() && [...document.querySelectorAll(CARD)].some(visible);
        // The task as it is now (a reroll may have come in meanwhile).
        const now = randomTasks(state.character).find((q) => q.id === next.id);
        if (still && now?.type === MONSTER_TASK && !checkOf(now)) runCheck(now, true);
    }, AUTO_DELAY_MS);
}

function onChange(event) {
    const box = event.target?.closest?.(".mwia-task-bar [data-task-auto]");
    if (!box) return;
    t.auto = box.checked;
    try {
        localStorage.setItem(AUTO_KEY, t.auto ? "1" : "0");
    } catch {
        // for this session only
    }
    if (t.auto) t.failed.clear();
    scheduleScan();
}

const tone = (n) => (n > 0 ? "mwia-ok" : n < 0 ? "mwia-bad" : "");
const details = (id, summary, body) => `<details data-task-open="${esc(id)}" ${t.open.has(id) ? "open" : ""}><summary>${summary}</summary>${body}</details>`;

function rewardText(rewards) {
    const parts = [];
    if (rewards.coins) parts.push(coins(rewards.coins));
    if (rewards.tokens) parts.push(`${rewards.tokens} 🎟`);
    for (const item of rewards.items) parts.push(`${item.count} ${esc(itemName(item.itemHrid))}`);
    return parts.join(" + ") || "–";
}

function tokenNote(token) {
    if (!token?.value) return "Tokens not counted: nothing in the Task Shop sells now.";
    return `🎟 = ${coins(token.value)} (${token.cost} buy a ${esc(itemName(token.itemHrid))}).`;
}

const statusHtml = (id) => (t.status.get(id) ? `<div class="mwia-guide-status">${esc(t.status.get(id))}</div>` : "");
const DONE = `<div>✅ Done – claim the reward</div>`;

// One line, the rest a tap away: ⏱ the time · Cost … · Net … (the reward's coins included).
function actionHtml(quest, e, token, have, settings, who, data) {
    if (!e) return `<div class="mwia-guide-status">MWI Advisor doesn't know this action.</div>`;
    if (!e.actions) return DONE;
    const id = `a:${quest.id}`;
    const tokens = e.rewards.tokens && token?.value ? e.reward.tokens : 0;
    const summary = `⏱ <b>${hoursText(e.hours)}</b>${e.cost > 0 ? ` · Cost ${coins(e.cost)}` : ""} · Net <b class="${tone(e.net)}">${signed(e.net)}</b>${tokens ? `<span class="mwia-dim"> (${signed(e.netWithTokens)} 🎟)</span>` : ""}`;
    const warnings = [];
    if (e.missing.length) warnings.push(`Nobody sells ${e.missing.map(itemName).join(", ")}: counted as free.`);
    if (e.unsellable) warnings.push("Can't be sold on the market: shop price.");
    // What to buy: a margin for Artisan's luck, the queue's needs held back, the teas too.
    const shopping = taskShopping(e, state.character?.characterActions, who, data, (hrid) => have.get(hrid) || 0);
    const priceOf = new Map([...e.materials.map((m) => [m.itemHrid, m.price]), ...e.drinks.map((d) => [d.itemHrid, d.price])]);
    const buying = new Map(shopping.lines.map((l) => [l.hrid, l]));
    const toBuy = shopping.lines.filter((l) => l.buy > 0 && priceOf.get(l.hrid)).map((l) => ({ hrid: l.hrid, quantity: l.buy, enhancementLevel: 0 }));
    const n = (x) => x.toLocaleString("en-US");
    const buyNote = (hrid) => {
        const l = buying.get(hrid);
        if (!l) return "";
        const parts = [`need ${n(l.need)}`, l.queued ? `queue ${n(l.queued)}` : "", l.have ? `have ${n(l.have)}` : ""].filter(Boolean).join(" · ");
        return ` <span class="mwia-dim">(${parts}${l.buy ? ` → buy ${n(l.buy)}` : ""})</span>`;
    };
    const rows = e.materials.map((m) => `<li>${count(m.count)} ${esc(itemName(m.itemHrid))} ${coins(m.value)}${buyNote(m.itemHrid)}</li>`);
    for (const d of e.drinks) rows.push(`<li>${count(d.count)} ${esc(itemName(d.itemHrid))} ${coins(d.count * d.price)}${buyNote(d.itemHrid)}</li>`);
    const made = e.products.map((p) => `<li>${count(p.count)} ${esc(itemName(p.itemHrid))} ${coins(p.value)}</li>`).join("");
    const perDay = Number.isFinite(e.hours) && e.hours > 0 ? ` · ${signed((e.net / e.hours) * 24)}/day` : "";
    const endless = shopping.endless.length ? `<div class="mwia-guide-status">Not held back: ${esc(shopping.endless.map((h) => data.actionDetailMap?.[h]?.name || h).join(", "))} in the queue has no count.</div>` : "";
    const body = `<div>${count(e.actions)} actions · Sell ${coins(e.sales)} · Reward ${rewardText(e.rewards)}${perDay}</div>
        ${rows.length ? `<div class="mwia-dim">Buy (ask) · the 🛒 adds a margin for Artisan's luck and holds back what the queue needs</div><ul class="mwia-task-list">${rows.join("")}</ul>${endless}` : ""}
        <div class="mwia-dim">Sell (${settings.skillingSellAt === "bid" ? "bid" : "ask"} −4%)</div><ul class="mwia-task-list">${made}</ul>
        <div class="mwia-guide-status">${esc(e.teas.length ? e.teas.map(itemName).join(", ") : "No teas")} · ${count(e.actionsPerHour)}/h${e.taskSpeed > 0 ? ` with the task badge's +${pct(e.taskSpeed)} speed` : ""}. ${tokenNote(token)}</div>`;
    const missingCost = toBuy.reduce((sum, b) => sum + b.quantity * (priceOf.get(b.hrid) || 0), 0);
    const title = toBuy.map((b) => `${n(b.quantity)} ${itemName(b.hrid)}`).join(", ");
    const cart = toBuy.length ? `<button class="mwia-guide-cart mwia-task-cart" data-task-cart="${esc(JSON.stringify(toBuy))}" title="Adds to the 🛒 cart: ${esc(title)}">🛒 ${coins(missingCost)}</button>` : "";
    return `<div class="mwia-task-row">${details(id, summary, body)}${cart}</div>` + warnings.map((w) => `<div class="mwia-guide-low">${esc(w)}</div>`).join("") + statusHtml(id);
}

const where = (o) => `${esc(o.zone.name)}${o.tier ? ` T${o.tier}` : ""}`;
const wonText = (o) => (o.winRate < 1 ? ` · ${pct(o.winRate)} won` : "");
const optionText = (o) =>
    `<b>${esc(o.setupName)}</b> · ${Number.isFinite(o.hours) ? `${hoursText(o.hours)}${wonText(o)} · <span class="${tone(o.net)}">${signed(o.net)}</span>` : "❌ no kills"} <span class="mwia-dim">${where(o)}</span>`;

// Before a check: a button. After: the verdict on one line, the loadouts a tap away.
function monsterHtml(quest, data) {
    const id = `m:${quest.id}`;
    const left = remainingOf(quest);
    if (!left) return DONE;
    const zones = monsterZones(data, quest.monsterHrid);
    if (!zones.length) return `<div class="mwia-guide-status">Only in dungeons: not checked.</div>`;
    const check = checkOf(quest);
    const running = t.running?.id === quest.id;
    const label = running ? `Simulating… ${t.running.done}/${t.running.total || "?"}` : check ? "Check again" : `⚔ Check my loadouts (${left} kills)`;
    const button = `<button class="mwia-guide-cart" data-task-check="${esc(quest.id)}" ${t.running ? "disabled" : ""}>${label}</button>`;
    if (!check && running) return `<div class="mwia-dim">⚔ Simulating your loadouts… ${t.running.done}/${t.running.total || "?"}</div>`;
    if (!check && t.auto && !failedOf(quest)) return `<div class="mwia-dim">⚔ Waiting to check your loadouts…</div>`;
    if (!check) return button + statusHtml(id);
    // The check was made with more (or as many) kills left: the time and loot shrink with what's done since.
    const rewards = taskRewards(quest);
    const scale = check.remaining > 0 ? left / check.remaining : 1;
    const now = (o) => {
        if (!o || !Number.isFinite(o.hours)) return o;
        const hours = o.hours * scale;
        return { ...o, hours, net: (o.lootPerHour - o.costPerHour) * hours + rewards.coins };
    };
    const time = timeValue().perHour;
    const { setups, best, verdict } = judgeMonsterTask(check.judged.setups.map(now), { timeValue: time });
    let summary;
    if (!best) summary = "No loadout to check";
    else if (verdict === "reroll") summary = "❌ <b>Reroll</b> · no loadout kills it";
    else summary = `⚔ <b>${esc(best.setupName)}</b> · ${hoursText(best.hours)}${wonText(best)} · <b class="${tone(best.net)}">${signed(best.net)}</b>`;
    const checked = new Date(check.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const body = `<ul class="mwia-task-list">${setups.map((o) => `<li>${optionText(o)}</li>`).join("")}</ul>
        <div class="mwia-guide-status">Best zone and tier (≤ Max tier) per loadout, 3 × 1 h simulated. Coins: loot − food and drinks + the reward's coins. Best first by ${time > 0 ? `coins and time, a day worth ${coins(time * 24)} (your skilling)` : "time"}. ${checked}</div>${button}`;
    return details(id, summary, body) + statusHtml(id);
}

function onToggle(event) {
    const el = event.target;
    if (!el?.matches?.(".mwia-task-box details[data-task-open]")) return;
    if (el.open) t.open.add(el.dataset.taskOpen);
    else t.open.delete(el.dataset.taskOpen);
}

async function onClick(event) {
    const cart = event.target.closest?.(".mwia-task-box [data-task-cart]");
    const check = event.target.closest?.(".mwia-task-box [data-task-check]");
    if (!cart && !check) return;
    event.preventDefault();
    event.stopPropagation();
    if (cart) {
        const box = cart.closest(".mwia-task-box");
        const id = box?.querySelector("[data-task-open]")?.dataset.taskOpen || "";
        const names = (list) => list.map((i) => itemName(i.hrid)).join(", ");
        try {
            const outcome = await t.deps.addToCart(JSON.parse(cart.dataset.taskCart));
            const parts = [];
            if (outcome.added.length) parts.push(`added ${names(outcome.added)}`);
            if (outcome.updated.length) parts.push(`topped up ${names(outcome.updated)}`);
            if (outcome.present.length) parts.push(`${names(outcome.present)} already there`);
            if (outcome.failed.length) parts.push(`could not add ${names(outcome.failed)}`);
            t.status.set(id, "Cart: " + parts.join("; ") + ".");
        } catch (error) {
            t.status.set(id, error.message);
        }
        scheduleScan();
        return;
    }
    if (t.running) return;
    const quest = randomTasks(state.character).find((q) => String(q.id) === check.dataset.taskCheck);
    if (quest) runCheck(quest, false);
}

async function runCheck(quest, auto) {
    if (t.running) return;
    const id = `m:${quest.id}`;
    t.running = { id: quest.id, done: 0, total: 0 };
    t.status.delete(id);
    scheduleScan();
    try {
        const { judged, seeds } = await t.deps.checkMonster(quest, (done, total) => {
            t.running = { id: quest.id, done, total };
            scheduleScan();
        });
        t.checks.set(String(quest.id), { key: taskKey(quest), at: Date.now(), remaining: remainingOf(quest), judged, seeds });
        t.failed.delete(taskKey(quest));
        saveChecks();
    } catch (error) {
        // An automatic check isn't tried again until the switch is turned on again (or a tap).
        if (auto) t.failed.add(taskKey(quest));
        t.status.set(id, error.message === "Cancelled" ? "Cancelled." : error.message);
    } finally {
        t.running = null;
        scheduleScan();
    }
}
