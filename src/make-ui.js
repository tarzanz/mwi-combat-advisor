// 🔨 Make: what an item costs made against bought, in three places.
// - The game's own item tooltip gets one compact line (nothing of its own on a
//   long press, so the game's tooltip still opens as it does).
// - The inventory's item menu gets a 🔨 button – lit when making it pays –
//   that adds the item to the 🔨 Make tab.
// - The 🔨 Make tab: what you want made (items, or house rooms to a level,
//   found by name), the tree of parts with each one made only where that beats
//   its ask counting your time at your best skilling's gold an hour, the rest
//   bought. 🛒 puts what to buy in the cart, 🚂 runs the made parts through
//   the plan train (each stop opened with its count, you tap Add to queue).

import { getClientData, itemName, onPricesLoaded, pricesAge, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, parseCoins, shortCoins } from "./format.js";
import { COIN, hasRecipe, makeCosts, makeQuote, makeSources, planTree } from "./make-cost.js";
import { goalDemand, inventoryCounts } from "./plan-train.js";
import { skillingCharacter } from "./skilling.js";
import { bestSkillingGold, skillingMarket } from "./skilling-ui.js";
import { menuItem } from "./quick-sell.js";
import { openActionPanels, panelCount, visible } from "./game-nav.js";

const KEY = "mwia-make:";
const TIME_KEY = "mwia-make-time";
const TIME_FRESH_MS = 6 * 3600 * 1000;
const SEARCH_SHOWN = 12;
const MENU = '[class*="Item_actionMenu"]';
const TOOLTIP = ".MuiTooltip-popper";
const TOOLTIP_NAME = '[class*="ItemTooltipText_name"]';
const SCAN_MS = 120;

const M = {
    deps: null, // { settings, prepare, addToCart, show, startTrain, rerender }
    plan: null, // { targets: [{ kind: "item"|"house", hrid, target }], overrides: { hrid: "make"|"buy" }, time: null | coins an hour }
    owner: null,
    search: "",
    auto: { key: "", costs: null },
    timer: null,
    byName: null,
};

// ---------- the plan, kept per character ----------

const charId = () => state.character?.character?.id ?? "unknown";

function plan() {
    if (M.plan && M.owner === charId()) return M.plan;
    M.owner = charId();
    try {
        M.plan = JSON.parse(localStorage.getItem(KEY + M.owner) || "null");
    } catch {
        M.plan = null;
    }
    M.plan ||= { targets: [], overrides: {}, time: null };
    M.plan.targets ||= [];
    M.plan.overrides ||= {};
    return M.plan;
}

function save() {
    try {
        localStorage.setItem(KEY + charId(), JSON.stringify(plan()));
    } catch {
        // kept for this visit only
    }
}

// ---------- your time ----------

// { perHour, name, manual } – the value set in the tab, else the top of the
// Skilling list (worked out at most every 6 hours, or when the tab opens).
export function timeValue(fresh = false) {
    const p = plan();
    if (Number.isFinite(p.time) && p.time >= 0) return { perHour: p.time, name: null, manual: true };
    let kept = null;
    try {
        kept = JSON.parse(localStorage.getItem(TIME_KEY) || "null");
    } catch {
        kept = null;
    }
    if (!fresh && kept?.owner === charId() && Date.now() - kept.at < TIME_FRESH_MS) return kept;
    const best = M.deps ? bestSkillingGold(M.deps.settings()) : null;
    if (!best) return kept?.owner === charId() ? kept : { perHour: 0, name: null };
    const value = { perHour: best.perHour, name: best.name, owner: charId(), at: Date.now() };
    try {
        localStorage.setItem(TIME_KEY, JSON.stringify(value));
    } catch {
        // worked out again next time
    }
    return value;
}

// ---------- costs ----------

const ready = () => !!(state.character && getClientData() && pricesAge() !== null);

function context() {
    const data = getClientData();
    return { data, who: skillingCharacter(state.character, state.items, data), market: skillingMarket(M.deps.settings().skillingSellAt) };
}

// Every part at its best choice: the tooltip and the item menu.
function autoCosts() {
    const time = timeValue().perHour;
    const key = [state.updatedAt, pricesStamp(), time, M.deps.settings().skillingSellAt].join("|");
    if (M.auto.key !== key) {
        const { data, who, market } = context();
        M.auto = { key, costs: makeCosts(who, data, market, { timeValue: time }) };
    }
    return M.auto.costs;
}

export function quoteFor(itemHrid) {
    if (!M.deps || !ready() || !hasRecipe(getClientData(), itemHrid)) return null;
    return makeQuote(autoCosts(), itemHrid);
}

const dur = (hours) => {
    const s = Math.round(hours * 3600);
    if (s < 60) return `${s} s`;
    if (s < 3600) return `${Math.round(s / 60)} min`;
    if (hours < 48) return `${Math.floor(hours)} h ${Math.round((hours % 1) * 60)} min`;
    return `${(hours / 24).toFixed(1)} days`;
};
const coins = (n) => (n === null || n === undefined ? "–" : shortCoins(n));
const skillName = (hrid) => {
    const s = String(hrid).split("/").pop();
    return s.charAt(0).toUpperCase() + s.slice(1);
};

// "make 680k + 12 min · buy 1.2M": coins a unit, its hours, its ask.
function quoteText(q) {
    if (q.locked) return `make: ${skillName(q.locked.skillHrid)} ${q.locked.level} needed · buy ${coins(q.ask)}`;
    const t = timeValue().perHour;
    return `make ${coins(q.make.cash)} + ${dur(q.make.hours)}${t > 0 ? ` (≈${coins(q.make.hours * t)})` : ""} · buy ${coins(q.ask)}`;
}

// The line as HTML: ✓ make pays as a badge of its own (readable on the game's light tooltip).
const quoteHtml = (q) => `🔨 ${esc(quoteText(q))}${q.worth ? ` <span class="mwia-make-yes">✓ make</span>` : ""}`;

function quoteTip(q) {
    if (q.locked) return `Your ${skillName(q.locked.skillHrid)} level is too low to make it (needs ${q.locked.level}).`;
    const t = timeValue();
    const time = q.make.hours * t.perHour;
    return (
        `Made by you: ${coins(q.make.cash)} a unit in materials and teas (the parts made where that pays, the rest at the lowest ask, less what else the actions give) ` +
        `and ${dur(q.make.hours)} of your time – ${coins(time)} at your best skilling's ${coins(t.perHour)}/h${t.name ? ` (${t.name})` : ""}: ${coins(q.make.unitCost)} in all, against ${coins(q.ask)} to buy. ` +
        (q.worth ? "Making it pays." : "Buying it is cheaper.")
    );
}

// ---------- the game's tooltip and item menu ----------

function nameMap() {
    const data = getClientData();
    if (!M.byName || M.byName.data !== data) M.byName = { data, map: new Map(Object.values(data.itemDetailMap).map((item) => [item.name, item.hrid])) };
    return M.byName.map;
}

function decorateTooltip(popper) {
    if (popper.querySelector(".mwia-make-tip")) return;
    const nameEl = popper.querySelector(TOOLTIP_NAME);
    if (!nameEl) return;
    const text = nameEl.textContent.trim();
    if (/\+\d+\s*$/.test(text)) return; // an enhanced item
    const hrid = nameMap().get(text);
    const q = hrid ? quoteFor(hrid) : null;
    if (!q || (!q.make && !q.locked)) return;
    const line = document.createElement("div");
    line.className = "mwia-make-tip";
    line.innerHTML = quoteHtml(q);
    // In the tooltip's text box, at the size of its other lines (Amount, Sell Price), not the name's.
    const box = popper.querySelector('[class*="ItemTooltipText_itemTooltipText"]') || nameEl.parentElement || popper;
    const sample = [...box.querySelectorAll("span, div")].find((el) => !nameEl.contains(el) && !el.contains(nameEl) && el.textContent.trim() && !el.children.length);
    if (sample) line.style.fontSize = getComputedStyle(sample).fontSize;
    box.appendChild(line);
}

function decorateMenu(menu) {
    const item = menuItem(menu);
    const sig = item && !item.level ? item.hrid : "";
    let button = menu.querySelector(".mwia-make-menu");
    if ((button?.dataset.sig || "") === sig && (!sig || button)) return;
    const q = sig ? quoteFor(item.hrid) : null;
    if (!q || (!q.make && !q.locked)) {
        button?.remove();
        return;
    }
    if (!button) {
        button = document.createElement("button");
        button.type = "button";
        const model = [...menu.querySelectorAll("button")].find((b) => !b.className.includes("mwia"));
        button.className = `${model?.className || ""} mwia-make-menu`;
        menu.appendChild(button);
    }
    button.dataset.sig = sig;
    button.dataset.hrid = item.hrid;
    button.classList.toggle("mwia-make-worth", !!q.worth);
    button.innerHTML = `🔨 Make or buy<small>${esc(quoteText(q))}${q.worth ? " ✓" : ""}</small>`;
    button.title = quoteTip(q) + " Tap to plan it in the advisor's 🔨 Make tab.";
}

// A production window: the line and 🔨 Plan above the game's buttons (the count in the window goes to the tab).
function decorateAction({ panel, name, buttons }) {
    const data = getClientData();
    const action = Object.values(data.actionDetailMap).find((a) => a.name === name && a.function === "/action_functions/production");
    const hrid = action?.outputItems?.[0]?.itemHrid;
    const q = hrid ? quoteFor(hrid) : null;
    let box = panel.querySelector(".mwia-make-action");
    if (!q || (!q.make && !q.locked)) return box?.remove();
    const html = `<span>${quoteHtml(q)}</span><button type="button" class="mwia-make-plan" data-hrid="${esc(hrid)}" title="Plans it in the advisor's 🔨 Make tab (the count in this window): which parts to make, what to buy, the train">🔨 Plan</button>`;
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-make-action";
        if (buttons) buttons.insertAdjacentElement("beforebegin", box);
        else panel.appendChild(box);
    }
    box.title = quoteTip(q);
    if (box.dataset.html !== html) {
        box.dataset.html = html;
        box.innerHTML = html;
    }
}

function scan() {
    M.timer = null;
    if (!M.deps) return;
    if (!ready()) {
        // A tooltip or an item menu on screen: load what the line needs, once a minute at most.
        const wanted = document.querySelector(`${TOOLTIP} ${TOOLTIP_NAME}`) || [...document.querySelectorAll(MENU)].some(visible) || openActionPanels().length;
        if (wanted && state.character && Date.now() - (M.loadingAt || 0) > 60000) {
            M.loadingAt = Date.now();
            M.deps.prepare().then(schedule, () => {});
        }
        return;
    }
    try {
        for (const popper of document.querySelectorAll(TOOLTIP)) decorateTooltip(popper);
        for (const menu of document.querySelectorAll(MENU)) if (visible(menu)) decorateMenu(menu);
        for (const found of openActionPanels()) decorateAction(found);
    } catch (error) {
        console.warn("[MWI Advisor] 🔨", error);
    }
}

function schedule() {
    if (!M.timer) M.timer = setTimeout(scan, SCAN_MS);
}

// ---------- the tab ----------

// count: how many (the action window's count); an item already planned gets it, else keeps its own.
function addTarget(kind, hrid, count = null) {
    const p = plan();
    const had = p.targets.find((t) => t.kind === kind && t.hrid === hrid);
    if (had && count > 0) had.target = count;
    if (!had) {
        const target = kind === "house" ? Math.min(houseLevel(hrid) + 1, maxHouse(hrid)) : count > 0 ? count : 1;
        p.targets.push({ kind, hrid, target });
    }
    save();
}

const houseLevel = (hrid) => state.character?.characterHouseRoomMap?.[hrid]?.level || 0;
const maxHouse = (hrid) => Math.max(0, ...Object.keys(getClientData()?.houseRoomDetailMap?.[hrid]?.upgradeCostsMap || {}).map(Number).filter(Number.isFinite));

function houseLevels() {
    const levels = {};
    for (const room of Object.values(state.character?.characterHouseRoomMap || {})) levels[room.houseRoomHrid] = room.level;
    return levels;
}

// The plan worked out: costs with your choices (what you want made is made), the tree.
function worked() {
    const p = plan();
    const { data, who, market } = context();
    const time = timeValue();
    const targets = new Set(p.targets.filter((t) => t.kind === "item").map((t) => t.hrid));
    const policy = (hrid) => p.overrides[hrid] || (targets.has(hrid) ? "make" : "auto");
    const costs = makeCosts(who, data, market, { timeValue: time.perHour, policy });
    const auto = autoCosts();
    const { demand } = goalDemand(p.targets.map((t) => ({ kind: t.kind, hrid: t.hrid, target: Number(t.target) || 0 })), data, houseLevels());
    const owned = inventoryCounts(state.items);
    const tree = planTree(costs, demand, (hrid) => owned.get(hrid) || 0);
    // All bought ready-made: what you're short of, at the ask.
    let readyMade = 0;
    for (const [hrid, n] of demand) readyMade += Math.max(0, n - (hrid === COIN ? 0 : owned.get(hrid) || 0)) * (hrid === COIN ? 1 : costs(hrid).ask ?? NaN);
    return { p, time, costs, auto, demand, tree, readyMade };
}

function searchResults(query) {
    const data = getClientData();
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !data) return "";
    const sources = makeSources(data);
    const items = Object.values(data.itemDetailMap)
        .filter((item) => item.name.toLowerCase().includes(q) && sources.has(item.hrid) && hasRecipe(data, item.hrid))
        .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name))
        .slice(0, SEARCH_SHOWN);
    const rooms = Object.values(data.houseRoomDetailMap || {}).filter((room) => room.name.toLowerCase().includes(q));
    const rows = [
        ...rooms.map((room) => `<button class="mwia-make-hit" data-action="make-add" data-kind="house" data-hrid="${esc(room.hrid)}">🏠 ${esc(room.name)} <span class="mwia-dim">level ${houseLevel(room.hrid)} → ${Math.min(houseLevel(room.hrid) + 1, maxHouse(room.hrid))}</span></button>`),
        ...items.map((item) => {
            const qt = quoteFor(item.hrid);
            return `<button class="mwia-make-hit${qt?.worth ? " mwia-make-worth" : ""}" data-action="make-add" data-kind="item" data-hrid="${esc(item.hrid)}">${esc(item.name)} <span class="mwia-dim">${qt ? esc(quoteText(qt)) : ""}${qt?.worth ? " ✓" : ""}</span></button>`;
        }),
    ];
    return rows.length ? rows.join("") : `<span class="mwia-dim">Nothing with a recipe or a house room by that name.</span>`;
}

function choiceButton(row, p) {
    const c = row.cost;
    if (!c.make && !c.locked) return `<span class="mwia-make-choice mwia-dim">buy</span>`;
    if (!c.make) return `<span class="mwia-make-choice mwia-dim" title="Needs ${esc(skillName(c.locked.skillHrid))} ${c.locked.level}">buy · 🔒${c.locked.level}</span>`;
    const own = p.overrides[row.itemHrid];
    const label = row.choice === "make" ? (c.make.gather ? "gather" : "make") : "buy";
    const tip = own ? `Your choice: ${own}. Tap for ${own === "make" ? "buy" : "the advisor's choice"}.` : `The advisor's choice (counting your time). Tap to ${row.choice === "make" ? "buy it" : "make it"} instead.`;
    return `<button class="mwia-make-choice${own ? " mwia-make-own" : ""}${row.choice === "make" ? " mwia-make-made" : ""}" data-action="make-choice" data-hrid="${esc(row.itemHrid)}" data-choice="${row.choice}" title="${esc(tip)}">${label}${own ? " •" : ""}</button>`;
}

function rowHtml(row, p) {
    const c = row.cost;
    const name = row.itemHrid === COIN ? "Coins" : itemName(row.itemHrid);
    const amounts = row.itemHrid === COIN ? `${coins(row.need)}` : `${Math.ceil(row.need).toLocaleString("en-US")}${row.have ? ` <span class="mwia-dim">(have ${row.have.toLocaleString("en-US")})</span>` : ""}`;
    let detail = "";
    if (row.itemHrid !== COIN) {
        const parts = [`ask ${coins(c.ask)}`];
        if (c.make) parts.push(`${c.make.gather ? "gather" : "make"} ${coins(c.make.cash)} + ${dur(c.make.hours)}`);
        if (row.choice === "make") parts.push(`${row.actions.toLocaleString("en-US")} action${row.actions === 1 ? "" : "s"}, ${dur(row.hours)}`);
        else if (row.short > 0) parts.push(`buy ${Math.ceil(row.short).toLocaleString("en-US")} = ${coins(Math.ceil(row.short) * (c.ask || 0))}`);
        detail = parts.join(" · ");
    }
    return `<div class="mwia-make-row" style="padding-left:${row.depth * 14}px">${choiceButton(row, p)} <b>${esc(name)}</b> ${amounts}<div class="mwia-dim mwia-make-detail">${detail}</div></div>`;
}

function targetHtml(t, i, costs) {
    if (t.kind === "house") {
        const room = getClientData().houseRoomDetailMap?.[t.hrid];
        return `<div class="mwia-make-target">🏠 <b>${esc(room?.name || t.hrid)}</b> level ${houseLevel(t.hrid)} → <input type="number" min="1" max="${maxHouse(t.hrid)}" value="${Number(t.target) || 1}" data-make-count="${i}"> <button class="mwia-link" data-action="make-remove" data-index="${i}" title="Remove">✕</button></div>`;
    }
    const q = hasRecipe(getClientData(), t.hrid) ? makeQuote(costs, t.hrid) : null;
    return `<div class="mwia-make-target"><b>${esc(itemName(t.hrid))}</b> × <input type="number" min="1" value="${Number(t.target) || 1}" data-make-count="${i}"> <button class="mwia-link" data-action="make-remove" data-index="${i}" title="Remove">✕</button>${q?.make || q?.locked ? `<div class="mwia-dim">${esc(quoteText(q))} a unit – ${q.locked ? "buy it" : q.worth ? "making it pays ✓" : "buying it is cheaper"}</div>` : ""}</div>`;
}

export function renderMake() {
    if (!state.character) return `<p>The script hasn't seen your character yet. <b>Reload the page (F5)</b> with the script enabled.</p>`;
    if (!ready()) {
        M.deps.prepare().then(() => M.deps.rerender(), () => {});
        return `<p class="mwia-dim">Loading game data and market prices…</p>`;
    }
    const p = plan();
    const time = timeValue();
    let html = `<div class="mwia-make">
      <p class="mwia-dim">Plan what to make: each part is made only where that costs less than its lowest ask when your time counts at your best skilling's gold an hour; the rest goes in 🛒. Tap a part's make/buy to choose yourself.</p>
      <label class="mwia-make-time" title="An hour spent making parts is an hour not spent on your best skilling. Leave empty for the top of the Skilling list (all skills); type a value (e.g. 500k) to set it yourself, 0 to count your time as free.">Your time: <input type="text" data-make-time placeholder="${esc(coins(time.perHour))}/h" value="${time.manual ? esc(coins(time.perHour)) : ""}"> <span class="mwia-dim">${time.manual ? "set by you" : `${coins(time.perHour)}/h${time.name ? ` – ${esc(time.name)}` : ""}`}</span></label>
      <input type="search" class="mwia-make-search" placeholder="🔍 Find an item or a house room" value="${esc(M.search)}">
      <div class="mwia-make-results">${searchResults(M.search)}</div>`;
    if (!p.targets.length) return html + `<p class="mwia-dim">Nothing planned yet: find something above, or tap 🔨 Make or buy in an item's menu.</p></div>`;
    const w = worked();
    html += `<div class="mwia-make-targets">${p.targets.map((t, i) => targetHtml(t, i, w.costs)).join("")}</div>`;
    html += `<div class="mwia-make-tree">${w.tree.rows.map((row) => rowHtml(row, p)).join("")}</div>`;
    const t = w.tree;
    const buyList = [...t.buy].filter(([hrid]) => hrid !== COIN);
    const coinsNeeded = t.buy.get(COIN) || 0;
    const timeCoins = t.hours * w.time.perHour;
    const xp = Object.entries(t.xp).filter(([, v]) => v > 0).map(([skill, v]) => `${skillName(skill)} ${Math.round(v).toLocaleString("en-US")} XP`).join(", ");
    html += `<div class="mwia-make-sum">
      <b>${coins(t.cash)}</b> in materials and teas${coinsNeeded ? ` (${coins(coinsNeeded)} of it coins)` : ""} + <b>${dur(t.hours)}</b> of making${w.time.perHour > 0 ? ` (≈ ${coins(timeCoins)} of skilling)` : ""} = <b>${coins(t.cash + timeCoins)}</b>${Number.isFinite(w.readyMade) && w.readyMade > 0 ? `; bought ready-made: ${coins(w.readyMade)}` : ""}.
      ${xp ? `<br><span class="mwia-dim">XP: ${esc(xp)}.</span>` : ""}
      ${t.unpriced.length ? `<br><span class="mwia-warn">Nobody sells ${esc(t.unpriced.map(itemName).join(", "))} – get it yourself.</span>` : ""}
    </div>
    <div class="mwia-make-buttons">
      <button class="mwia-btn" data-action="make-cart" ${buyList.length ? "" : "disabled"} title="Puts what to buy in the advisor's 🛒 (topped up, not added twice)">🛒 ${buyList.length} to buy</button>
      <button class="mwia-btn" data-action="make-train" ${t.rows.some((r) => r.choice === "make" && r.actions > 0) ? "" : "disabled"} title="Opens each part to make in turn with its count filled in, the parts first; you tap the game's Add to queue">🚂 Make it</button>
      <button class="mwia-btn mwia-btn-quiet" data-action="make-clear">Clear</button>
    </div></div>`;
    return html;
}

// What the tab's buttons do (ui.js passes data-action make-*).
export function makeAct(target) {
    const p = plan();
    switch (target.dataset.action) {
        case "make-add":
            addTarget(target.dataset.kind, target.dataset.hrid);
            M.search = "";
            return M.deps.rerender();
        case "make-remove":
            p.targets.splice(Number(target.dataset.index), 1);
            save();
            return M.deps.rerender();
        case "make-choice": {
            const hrid = target.dataset.hrid;
            const own = p.overrides[hrid];
            if (!own) p.overrides[hrid] = target.dataset.choice === "make" ? "buy" : "make";
            else if (own === "make") p.overrides[hrid] = "buy";
            else delete p.overrides[hrid];
            save();
            return M.deps.rerender();
        }
        case "make-clear":
            M.plan = { targets: [], overrides: {}, time: p.time };
            save();
            return M.deps.rerender();
        case "make-cart": {
            const { tree } = worked();
            const items = [...tree.buy].filter(([hrid]) => hrid !== COIN).map(([hrid, n]) => ({ hrid, quantity: Math.ceil(n - 1e-9), enhancementLevel: 0 }));
            return M.deps.addToCart(items);
        }
        case "make-train": {
            const { tree } = worked();
            const made = new Map(tree.rows.filter((r) => r.choice === "make").map((r) => [r.itemHrid, r.cost.make.gather]));
            const policies = new Map(tree.rows.map((r) => [r.itemHrid, made.has(r.itemHrid) && !made.get(r.itemHrid) ? "chain" : "buy"]));
            const title = p.targets.map((t) => (t.kind === "house" ? `${getClientData().houseRoomDetailMap?.[t.hrid]?.name || t.hrid} → ${t.target}` : `${itemName(t.hrid)} ×${t.target}`)).join(", ");
            return M.deps.startTrain({ goals: p.targets.map((t) => ({ kind: t.kind, hrid: t.hrid, target: Number(t.target) || 0 })), policies, gatherOn: (hrid) => made.get(hrid) === true, title: `🔨 ${title}` });
        }
    }
    return undefined;
}

function onChange(event) {
    const el = event.target;
    if (!el.closest?.(".mwia-make")) return;
    const p = plan();
    if (el.dataset.makeCount !== undefined) {
        const t = p.targets[Number(el.dataset.makeCount)];
        if (!t) return;
        const n = Math.max(1, Math.floor(Number(el.value) || 1));
        t.target = t.kind === "house" ? Math.min(n, maxHouse(t.hrid)) : n;
        save();
        M.deps.rerender();
    } else if (el.dataset.makeTime !== undefined) {
        const text = el.value.trim();
        const value = text === "" ? null : parseCoins(text.replace(/\/h$/i, ""));
        if (text !== "" && value === null) return el.classList.add("mwia-invalid");
        p.time = value;
        save();
        M.deps.rerender();
    }
}

function onInput(event) {
    const el = event.target;
    if (!el.classList?.contains("mwia-make-search")) return;
    M.search = el.value;
    const box = el.closest(".mwia-make")?.querySelector(".mwia-make-results");
    if (box) box.innerHTML = searchResults(M.search);
}

// deps: { settings(), prepare(), addToCart(items), show() – opens the tab, startTrain(plan), rerender() }.
export function startMake(deps) {
    M.deps = deps;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-make-menu, .mwia-make-tip, .mwia-make-action, .mwia-panel"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    // A menu already open when the character or the prices come in.
    onStateChange((type) => type === "init_character_data" && schedule());
    onPricesLoaded(schedule);
    document.addEventListener("change", onChange, true);
    document.addEventListener("input", onInput, true);
    // The item menu's 🔨: the item into the tab. In capture, before the game's menu closes on the click.
    document.addEventListener(
        "click",
        (event) => {
            const button = event.target.closest?.(".mwia-make-menu, .mwia-make-plan");
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            const count = button.classList.contains("mwia-make-plan") ? panelCount(button.closest(".mwia-make-action")?.parentElement) : null;
            addTarget("item", button.dataset.hrid, count);
            M.deps.show();
        },
        true,
    );
}

// The tab opened: your time worked out afresh when it is old.
export function makeOpened() {
    if (M.deps && ready()) timeValue();
}
