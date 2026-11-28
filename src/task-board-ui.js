// A box under every task on the game's Task Board: for gathering and production, the time
// left, what the materials and teas cost, what you make sells for, the reward and whether
// it all pays back; for "Defeat …", a check of your loadouts against the monster (how often
// you come out of a fight alive, the time to finish, the loot) and whether to reroll.

import { getClientData, itemName, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { visible } from "./game-nav.js";
import { skillingCharacter } from "./skilling.js";
import { skillingMarket } from "./skilling-ui.js";
import { inventoryCounts } from "./plan-train.js";
import { ACTION_TASK, MONSTER_TASK, actionTaskEstimate, matchCards, monsterZones, randomTasks, remainingOf, taskRewards, taskTokenValue } from "./task-board.js";

const SCAN_MS = 400;
const CARD = '[class*="RandomTask_randomTask__"]';
const CARD_NAME = '[class*="RandomTask_name__"]';
const CARD_PROGRESS = '[class*="RandomTask_progress"]';
const CHECK_KEY = "mwia-task-checks";
const CHECK_MAX_AGE_MS = 3 * 24 * 3600 * 1000;

// checks: quest id -> { at, remaining, judged } (the combat check, kept for the task's life)
const t = { deps: null, scanTimer: null, loading: null, checks: loadChecks(), running: null, status: new Map(), open: new Set(), token: null, tokenKey: "" };

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const signed = (n) => (n >= 0 ? "+" : "−") + shortCoins(Math.abs(n));
const pct = (f) => `${(Math.floor(f * 1000) / 10).toLocaleString("en-US", { maximumFractionDigits: 1 })}%`;
const whole = (n) => Math.round(n).toLocaleString("en-US");
const count = (n) => (Number.isInteger(n) ? whole(n) : n >= 100 ? Math.round(n).toLocaleString("en-US") : n >= 10 ? n.toFixed(1) : n.toFixed(2));

export function hoursText(hours) {
    if (!Number.isFinite(hours)) return "never";
    const minutes = Math.max(1, Math.round(hours * 60));
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60 ? `${minutes % 60} min` : ""}`.trim();
    return `${(hours / 24).toFixed(1)} days`;
}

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

// deps: settings(), prepare() (game data and prices), addToCart(items), checkMonster(quest, onProgress) -> fight options
export function startTaskBoard(deps) {
    t.deps = deps;
    onStateChange((type) => {
        if (type === "quests_updated" || type === "action_completed" || type === "init_character_data") scheduleScan();
    });
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-task-box"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("toggle", onToggle, true);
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
        document.querySelectorAll(".mwia-task-box").forEach((box) => box.remove());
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
    const who = skillingCharacter(state.character, state.items, data);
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
            html = quest.type === ACTION_TASK ? actionHtml(quest, actionTaskEstimate(quest, who, data, market, { token }), token, have, settings) : monsterHtml(quest, data, market, token);
        } catch (error) {
            console.warn("[MWI Advisor] task board", error);
            html = `<div class="mwia-guide-status">MWI Advisor couldn't work this task out: ${esc(error.message)}</div>`;
        }
        if (box.dataset.html !== html) {
            box.dataset.html = html;
            box.innerHTML = html;
        }
    });
}

const tone = (n) => (n > 0 ? "mwia-ok" : n < 0 ? "mwia-bad" : "");
const details = (id, summary, body) => `<details data-task-open="${esc(id)}" ${t.open.has(id) ? "open" : ""}><summary>${summary}</summary>${body}</details>`;

function rewardText(rewards, reward) {
    const parts = [];
    if (rewards.coins) parts.push(coins(rewards.coins));
    if (rewards.tokens) parts.push(`${rewards.tokens} 🎟`);
    for (const item of rewards.items) parts.push(`${item.count} ${esc(itemName(item.itemHrid))}`);
    return parts.join(" + ") || "–";
}

function tokenNote(token) {
    if (!token?.value) return "Task tokens aren't counted: nothing they buy in the Task Shop sells now.";
    return `A task token counts as ${coins(token.value)}: ${token.cost} buy a ${esc(itemName(token.itemHrid))}, which sells for ${coins(token.value * token.cost)} – the best coins a token brings in the Task Shop.`;
}

function actionHtml(quest, e, token, have, settings) {
    if (!e) return `<div class="mwia-guide-status">MWI Advisor doesn't know this action.</div>`;
    if (!e.actions) return `<div class="mwia-guide-head"><b>✅ Done – claim the reward</b> <span>MWI Advisor</span></div>`;
    const sellAt = settings.skillingSellAt === "bid" ? "the bid" : "the ask";
    const id = `a:${quest.id}`;
    const teas = e.teas.length ? e.teas.map(itemName).join(", ") : "no teas";
    const head = `<div class="mwia-guide-head"><b>⏱ ${hoursText(e.hours)}</b> <span>${count(e.actions)} actions left · ${esc(teas)} · MWI Advisor</span></div>`;
    const cost = e.cost > 0 ? `Buy <b>${coins(e.cost)}</b> · ` : "";
    const line = `<div>${cost}Sell <b>${coins(e.sales)}</b> · Reward <b>${rewardText(e.rewards, e.reward)}</b></div>`;
    const perHour = Number.isFinite(e.hours) && e.hours > 0 ? ` · ${signed(e.net / e.hours)}/h` : "";
    const withTokens = e.rewards.tokens && token?.value ? ` <span class="mwia-dim">(${signed(e.netWithTokens)} with the tokens)</span>` : "";
    const verdict = e.net >= 0 ? "pays back" : e.netWithTokens >= 0 && e.rewards.tokens && token?.value ? "pays back with the tokens" : "costs you";
    const net = `<div><b class="${tone(e.net)}">${signed(e.net)}</b> ${verdict}${withTokens}${perHour}</div>`;
    const warnings = [];
    if (e.missing.length) warnings.push(`Nobody sells ${e.missing.map(itemName).join(", ")} now: counted as free.`);
    if (e.unsellable) warnings.push("What you make can't be sold on the market: counted at the shop price.");
    const rows = [];
    const toBuy = [];
    for (const m of e.materials) {
        const held = have.get(m.itemHrid) || 0;
        const need = Math.max(0, Math.ceil(m.count - held));
        if (need > 0 && m.price) toBuy.push({ hrid: m.itemHrid, quantity: need, enhancementLevel: 0 });
        rows.push(`<li>${count(m.count)} ${esc(itemName(m.itemHrid))} × ${m.price ? coins(m.price) : "?"} = ${coins(m.value)} <span class="mwia-dim">(you have ${count(held)})</span></li>`);
    }
    for (const d of e.drinks) rows.push(`<li>${count(d.count)} ${esc(itemName(d.itemHrid))} × ${coins(d.price)} = ${coins(d.count * d.price)}</li>`);
    const made = e.products.map((p) => `<li>${count(p.count)} ${esc(itemName(p.itemHrid))} × ${coins(p.price)} = ${coins(p.value)}</li>`).join("");
    const body = `${rows.length ? `<div>Bought at the ask:</div><ul class="mwia-task-list">${rows.join("")}</ul>` : ""}
        <div>Sold at ${sellAt}, after the market's 4%:</div><ul class="mwia-task-list">${made}</ul>
        <div>Without the reward: <b class="${tone(e.work)}">${signed(e.work)}</b>. Reward ${coins(e.reward.coins + e.reward.items)}${e.rewards.tokens ? ` + ${e.rewards.tokens} 🎟 ≈ ${coins(e.reward.tokens)}` : ""}.</div>
        <div class="mwia-guide-status">Lvl ${e.level}, your buffs and the teas in the ${esc(e.action.type.split("/").pop())} slots; ${count(e.actionsPerHour)} actions/h. Materials you have count at the ask too: what they would cost to replace. ${tokenNote(token)}</div>`;
    const cart = toBuy.length ? `<button class="mwia-guide-cart" data-task-cart="${esc(JSON.stringify(toBuy))}" title="Adds what you lack to the MWITools cart">🛒 Missing materials</button>` : "";
    const status = t.status.get(id) ? `<div class="mwia-guide-status">${esc(t.status.get(id))}</div>` : "";
    return head + line + net + warnings.map((w) => `<div class="mwia-guide-low">${esc(w)}</div>`).join("") + details(id, "How it's worked out", body) + cart + status;
}

const RATING = { safe: "✅", risky: "⚠️", hard: "❌" };
const optionText = (o) =>
    `${RATING[o.rating]} <b>${esc(o.setupName)}</b>: ${esc(o.zone.name)}${o.tier ? ` T${o.tier}` : ""} · ${pct(o.winRate)} fights won${o.deaths > 0 ? ` (${o.deaths.toFixed(1)} deaths/h)` : ""} · ${Number.isFinite(o.hours) ? `${hoursText(o.hours)} · <span class="${tone(o.net)}">${signed(o.net)}</span>` : "no kills"}`;

function monsterHtml(quest, data, market, token) {
    const id = `m:${quest.id}`;
    const left = remainingOf(quest);
    const rewards = taskRewards(quest);
    const zones = monsterZones(data, quest.monsterHrid);
    const head = `<div class="mwia-guide-head"><b>⚔ ${count(left)} kills left</b> <span>Reward ${rewardText(rewards)} · MWI Advisor</span></div>`;
    if (!left) return `<div class="mwia-guide-head"><b>✅ Done – claim the reward</b> <span>MWI Advisor</span></div>`;
    if (!zones.length) return head + `<div class="mwia-guide-status">The monster is in no zone the advisor knows (only in a dungeon?).</div>`;
    const check = t.checks.get(String(quest.id));
    const running = t.running?.id === quest.id;
    const button = `<button class="mwia-guide-cart" data-task-check="${esc(quest.id)}" ${t.running ? "disabled" : ""}>${running ? `Simulating… ${t.running.done}/${t.running.total || "?"}` : check ? "⚔ Check again" : "⚔ Check my loadouts"}</button>`;
    const status = t.status.get(id) ? `<div class="mwia-guide-status">${esc(t.status.get(id))}</div>` : "";
    if (!check) return head + `<div class="mwia-guide-status">How hard is it? Simulates each of your combat loadouts (and what you wear) in ${zones.map((z) => esc(z.name)).join(", ")}, about a minute on a phone.</div>` + button + status;
    // The check was made with more (or as many) kills left: the time and loot shrink with what's done since.
    const scale = check.remaining > 0 ? left / check.remaining : 1;
    const now = (o) => {
        if (!o || !Number.isFinite(o.hours)) return o;
        const hours = o.hours * scale;
        return { ...o, hours, net: (o.lootPerHour - o.costPerHour) * hours + rewards.coins };
    };
    const judged = { ...check.judged, setups: check.judged.setups.map(now) };
    const best = now(check.judged.best);
    const hoursNow = (o) => o.hours;
    let verdict;
    if (!best) verdict = `<div>No loadout to check.</div>`;
    else if (judged.verdict === "fight") verdict = `<div>✅ <b>Worth fighting</b> with <b>${esc(best.setupName)}</b> in ${esc(best.zone.name)}${best.tier ? ` T${best.tier}` : ""}: ${hoursText(hoursNow(best))}, no deaths, <b class="${tone(best.net)}">${signed(best.net)}</b> with the loot.</div>`;
    else if (judged.verdict === "risky") verdict = `<div>⚠️ <b>Doable but risky</b>: best is <b>${esc(best.setupName)}</b> in ${esc(best.zone.name)}${best.tier ? ` T${best.tier}` : ""} – ${pct(best.winRate)} of fights won, ${best.deaths.toFixed(1)} deaths/h (150 s each), ${hoursText(hoursNow(best))}.</div>`;
    else verdict = `<div>❌ <b>Reroll it</b>: no loadout beats ${esc(data.combatMonsterDetailMap?.[quest.monsterHrid]?.name || "it")} without dying often${best && Number.isFinite(best.hours) ? ` (best ${esc(best.setupName)}: ${pct(best.winRate)} of fights won, ${best.deaths.toFixed(1)} deaths/h)` : ""}.</div>`;
    const list = `<ul class="mwia-task-list">${judged.setups.map((o) => `<li>${optionText(o)}</li>`).join("")}</ul>`;
    const body = `${list}<div class="mwia-guide-status">Each loadout's best zone and tier for this task (no deaths first, then the fastest), simulated for an hour ${check.seeds || 3} times at the advisor's fast accuracy, up to the Max tier of Where to fight. Fights won: the share of encounters you live through. The coins: the loot as the market buys it, less food and drinks, plus the reward's ${coins(rewards.coins)}${rewards.tokens ? ` (and ${rewards.tokens} 🎟 ≈ ${coins(rewards.tokens * (token?.value || 0))} not counted)` : ""}. Checked ${new Date(check.at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}.</div>`;
    return head + verdict + details(id, `All loadouts (${judged.setups.length})`, body) + button + status;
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
    if (!quest) return;
    const id = `m:${quest.id}`;
    t.running = { id: quest.id, done: 0, total: 0 };
    t.status.delete(id);
    scheduleScan();
    try {
        const { judged, seeds } = await t.deps.checkMonster(quest, (done, total) => {
            t.running = { id: quest.id, done, total };
            scheduleScan();
        });
        t.checks.set(String(quest.id), { at: Date.now(), remaining: remainingOf(quest), judged, seeds });
        t.open.add(id);
        saveChecks();
    } catch (error) {
        t.status.set(id, error.message === "Cancelled" ? "Cancelled." : error.message);
    } finally {
        t.running = null;
        scheduleScan();
    }
}
