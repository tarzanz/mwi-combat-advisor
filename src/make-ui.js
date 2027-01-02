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

import { getClientData, itemName, marketEntry, onPricesLoaded, pricesAge, pricesStamp } from "./game-data.js";
import { onStateChange, orderBookAt, state } from "./game-state.js";
import { itemIcon } from "./item-icon.js";
import { esc, parseCoins, shortCoins } from "./format.js";
import { COIN, hasRecipe, makeCosts, makeQuote, makeSources, oneTeaSetup, planActions, plusRoutes, routeMaterials, treeByBook } from "./make-cost.js";
import { BOOK_CHECK_FRESH_MS } from "./book-check.js";
import { setTeaFocus, teaFocusChanged, teaFocusKey } from "./tea-focus.js";
import { MAX_TARGET, selfEnhanceCosts } from "./enhancing.js";
import { goalDemand, inventoryCounts } from "./plan-train.js";
import { whoNow } from "./skilling-now.js";
import { advisedTeas, bestSkillingGold, skillingMarket, useTimeValue } from "./skilling-ui.js";
import { menuItem } from "./quick-sell.js";
import { foodText, foodValue } from "./food-value.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { inventoryItemHash, openActionPanels, openEnhancing, panelCount, visible } from "./game-nav.js";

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
    plan: null, // { targets: [{ kind: "item"|"house", hrid, target }], overrides: { hrid: "make"|"buy" }, time: null | coins an hour (shown and typed per day) }
    owner: null,
    search: "",
    auto: { key: "", costs: null },
    enhance: { key: "", map: new Map() },
    chain: null, // { owner, actions: Set } – the plan's jobs, for their teas
    common: null, // { key, value } – one tea setup a skill for the plan's jobs (p.teas "one")
    workingOutTeas: false, // while the one setup is worked out, the jobs are advised for gold each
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
    M.chain = null;
    teaFocusChanged();
    try {
        localStorage.setItem(KEY + charId(), JSON.stringify(plan()));
    } catch {
        // kept for this visit only
    }
    prefsChanged(); // to your other devices through the Pi (synced-prefs.js: "makePlan.<id>")
}

// ---------- the plan's teas ----------

// The plan's jobs pick their teas for gold (p.teas "gold", the default), one setup
// a skill for all of them ("one" – no swapping teas between the jobs of a long
// queue), or as the Skilling tab does ("tab"): the action window's 🍵 box, the
// tea icons, 🚂 and the costs here.
const goldTeas = (p = plan()) => p.teas !== "tab";
const oneSetup = (p = plan()) => p.teas === "one";
const teasMode = (p = plan()) => (p.teas === "tab" || p.teas === "one" ? p.teas : "gold");

// The actions of the plan's chain (cached until the plan changes).
function chainActions() {
    const p = plan();
    const data = getClientData();
    if (!data || !state.character || !p.targets.length) return null;
    if (M.chain?.owner === charId()) return M.chain.actions;
    const goals = p.targets.map((t) => ({ kind: t.kind, hrid: t.hrid, target: Math.max(1, Number(t.target) || 1) }));
    const { demand } = goalDemand(goals, data, houseLevels());
    M.chain = { owner: charId(), actions: planActions(data, [...demand.keys()]) };
    // Advice worked out before the plan's jobs were known (the game's data still loading after a reload)
    // used the Skilling tab's focus: worked out again, with the plan's.
    teaFocusChanged();
    return M.chain.actions;
}

function planTeaFocus(actionHrid) {
    if (!goldTeas()) return null;
    if (!chainActions()?.has(actionHrid)) return null;
    if (!oneSetup() || M.workingOutTeas) return { focus: "gold", by: "🔨 plan" };
    const type = getClientData()?.actionDetailMap?.[actionHrid]?.type;
    const teas = commonTeas()?.byType[type];
    return teas ? { focus: "gold", by: "🔨 plan", teas, one: true } : { focus: "gold", by: "🔨 plan" };
}

// One tea setup a skill for all the plan's jobs of that skill: the setup that makes
// the whole plan cheapest (its coins and your time), among those that unlock every
// one of those jobs; a skill with one job keeps that job's own. Against each job
// with its own teas for gold: cost (coins, + = dearer). Worked out again when the
// plan, the prices, your time or your levels change.
function commonTeas() {
    const p = plan();
    if (!oneSetup(p) || !ready() || !p.targets.length || !M.deps) return null;
    const time = timeValue().perHour;
    const settings = M.deps.settings();
    const { data, who, market } = context();
    const key = [charId(), JSON.stringify(p), pricesStamp(), time, JSON.stringify(settings), JSON.stringify(who.levels), JSON.stringify(who.slots), JSON.stringify(who.drinks), JSON.stringify(who.own || null)].join("|");
    if (M.common?.key === key) return M.common.value;
    M.workingOutTeas = true;
    let value = null;
    try {
        const made = new Set(p.targets.filter((t) => t.kind === "item").map((t) => t.hrid));
        const policy = (hrid) => p.overrides[hrid] || (made.has(hrid) ? "make" : "auto");
        const goals = p.targets.map((t) => ({ kind: t.kind, hrid: t.hrid, target: Math.max(1, goalOf(t)) }));
        const { demand } = goalDemand(goals, data, houseLevels());
        const one = oneTeaSetup({ who, data, market, timeValue: time, policy, teas: teasOf(who, settings), demand });
        value = { byType: one.byType, cost: one.cost, total: one.total };
    } catch (error) {
        console.warn("[MWI Advisor] one tea setup", error);
    } finally {
        M.workingOutTeas = false;
    }
    M.common = { key, value };
    // Advice worked out meanwhile (each job for gold) is stale now.
    teaFocusChanged();
    return value;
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
    // v3: each job in its loadout's gear (before v0.179.0 in what you wore then).
    if (!fresh && kept?.owner === charId() && kept.v === 3 && Date.now() - kept.at < TIME_FRESH_MS) return kept;
    const best = M.deps ? bestSkillingGold(M.deps.settings()) : null;
    if (!best) return kept?.owner === charId() ? kept : { perHour: 0, name: null };
    const value = { perHour: best.perHour, name: best.name, skill: best.skill, owner: charId(), at: Date.now(), v: 3 };
    try {
        localStorage.setItem(TIME_KEY, JSON.stringify(value));
    } catch {
        // worked out again next time
    }
    return value;
}
// Skilling's ⏱ pay back (Enhancing, Alchemy) values your time the same way.
useTimeValue(() => timeValue());

// ---------- costs ----------

const ready = () => !!(state.character && getClientData() && pricesAge() !== null);

// The Make tab's 🍵 Teas: "gold" (each job), "one" (one setup a skill for the plan), "tab" – 💎 One-offs follows it.
export const planTeasMode = () => (M.deps && state.character ? teasMode() : "gold");

export function makeContext() {
    return context();
}

function context() {
    const data = getClientData();
    return { data, who: whoNow(), market: skillingMarket(M.deps.settings().skillingSellAt) };
}

// The teas a job is counted with: what the advisor advises for it (the action
// window's 🍵 box), not what happens to be in your slots; your slots' where it has none.
const teasOf = (who, settings) => (action) => advisedTeas(action.hrid, settings) || who.drinks?.[action.type] || [];

// Every part at its best choice: the tooltip, the item menu and 💎 One-offs.
export function autoCosts() {
    const time = timeValue().perHour;
    const settings = M.deps.settings();
    const key = [state.updatedAt, pricesStamp(), time, JSON.stringify(settings), teaFocusKey()].join("|");
    if (M.auto.key !== key) {
        const { data, who, market } = context();
        M.auto = { key, costs: makeCosts(who, data, market, { timeValue: time, teas: teasOf(who, settings) }) };
    }
    return M.auto.costs;
}

export function quoteFor(itemHrid) {
    if (!M.deps || !ready() || !hasRecipe(getClientData(), itemHrid)) return null;
    return makeQuote(autoCosts(), itemHrid);
}

// ---------- +N: bought, or bought lower / made and enhanced yourself ----------

const enhanceable = (hrid) => !!getClientData()?.itemDetailMap[hrid]?.enhancementCosts?.length;
const askAt = (hrid) => (level) => (marketEntry(hrid, level)?.a > 0 ? marketEntry(hrid, level).a : null);

// Enhancing it yourself from any +level to any other: your Enhancing level, tool, house, the cheapest teas and protection.
function enhanceFor(hrid) {
    const key = [state.updatedAt, pricesStamp()].join("|");
    if (M.enhance.key !== key) M.enhance = { key, map: new Map() };
    if (!M.enhance.map.has(hrid)) {
        const { data, who, market } = context();
        M.enhance.map.set(hrid, selfEnhanceCosts(hrid, who, data, market, Array.from({ length: MAX_TARGET }, (_, i) => i)));
    }
    return M.enhance.map.get(hrid);
}

// The routes to hrid at +level (null when it can't be enhanced or at +0).
function routesFor(hrid, level, costs = autoCosts()) {
    if (!(level > 0) || !enhanceable(hrid)) return null;
    return plusRoutes({ level, base: costs(hrid), askAt: askAt(hrid), enhance: enhanceFor(hrid), timeValue: timeValue().perHour });
}

// 🧮 Tiers: an item at a +level the cheapest way, by the same routes as here – { cost (coins + your
// time), text, made: true when it isn't bought ready (enhanced or made yourself) } or null.
export function cheapestAt(hrid, level) {
    if (!M.deps || !ready()) return null;
    const ask = askAt(hrid)(level);
    const bought = ask !== null ? { cost: ask, text: `buy ${coins(ask)}`, made: false } : null;
    if (level > 0) {
        const best = routesFor(hrid, level)?.best;
        if (!best) return bought;
        return { cost: best.total, text: routeText(best), made: best.kind !== "buy" };
    }
    const q = quoteFor(hrid);
    if (q?.make && !q.locked && (ask === null || q.make.unitCost < ask)) return { cost: q.make.unitCost, text: vsText(ask, q.make), made: true };
    return bought;
}

const routeLabel = (r) => (r.kind === "buy" ? `buy +${r.start}` : r.key === "make" ? "make & enhance" : `buy +${r.start} & enhance`);
function routeText(r) {
    const t = timeValue().perHour;
    return `${routeLabel(r)} ${coins(r.cash)}${r.hours > 0 ? ` + ${dur(r.hours)}${t > 0 ? ` (≈${coins(r.hours * t)})` : ""}` : ""}`;
}

// "+5: buy +3 & enhance 72M + 2 h (≈6M) · buy +5 120M", ✓ when doing some of it yourself is cheapest.
function plusLine(rt, level) {
    const best = rt.best;
    const direct = rt.routes.find((r) => r.kind === "buy");
    const yours = best.kind !== "buy";
    const text = yours ? `+${level}: ${routeText(best)} · buy +${level} ${direct ? coins(direct.cash) : "–"}` : `+${level}: buy ${coins(best.cash)}${rt.routes[1] ? ` · ${routeText(rt.routes[1])}` : ""}`;
    return { text, yours, badge: best.key === "make" ? "✓ make & enhance" : "✓ enhance" };
}
const plusHtml = (line) => `🔨 ${esc(line.text)}${line.yours ? ` <span class="mwia-make-yes">${line.badge}</span>` : ""}`;
const PLUS_TIP = "The cheapest way to it at this +level, counting your time at your best skilling's gold: bought ready, bought lower (or at +0, or made) and enhanced yourself – your Enhancing level, tool and house, the cheapest teas and protection, the expected attempts.";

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

const levelsShort = (n) => `${n} level${n === 1 ? "" : "s"} short`;
// The level teas among a setup ("Ultra Brewing Tea"): what lets you make it above your level.
const levelTeas = (teas) => (teas || []).filter((hrid) => (getClientData()?.itemDetailMap[hrid]?.consumableDetail?.buffs || []).some((b) => /_level$/.test(b.typeHrid) && b.typeHrid !== "/buff_types/action_level"));
// A locked recipe that would beat the ask once you reach its level.
const wouldPay = (q) => !!q.locked?.option && (q.ask === null || q.locked.option.unitCost < q.ask);

// A unit bought against made: "buy 5,920 ✓ · make 6,894 (4,186 + 2,708 for 5 s)" – making is the materials and teas
// plus your time at your best skilling's gold an hour (the time the parts made take too); ✓ marks the cheaper.
function vsText(ask, m, mark = true) {
    const time = Math.max(0, m.unitCost - m.cash);
    const makeWins = ask === null || ask === undefined || m.unitCost < ask;
    const tick = (yes) => (mark && yes ? " ✓" : "");
    const how = time >= 0.5 ? `${coins(m.cash)} + ${coins(time)} for ${dur(m.hours)}` : `${coins(m.cash)}, ${dur(m.hours)}`;
    return `buy ${ask === null || ask === undefined ? "– (nobody sells)" : coins(ask)}${tick(!makeWins)} · ${m.gather ? "gather" : "make"} ${coins(m.unitCost)}${tick(makeWins)} (${how})`;
}

// The quote for an item a unit. Locked: "🔒 3 levels short · buy 13.9k · make 11k (9k + 2k for 2 min)" – made at the lowest level that unlocks it.
function quoteText(q, mark = true) {
    if (q.locked) {
        const l = q.locked;
        if (!l.option) return `🔒 ${levelsShort(l.short)} (${skillName(l.skillHrid)} ${l.level}) · buy ${coins(q.ask)}`;
        return `🔒 ${levelsShort(l.short)} · ${vsText(q.ask, l.option, false)}`;
    }
    return vsText(q.ask, q.make, mark);
}

// The line as HTML: ✓ make pays as a badge of its own (readable on the game's light tooltip).
const quoteHtml = (q) => `🔨 ${esc(quoteText(q, false))}${q.worth ? ` <span class="mwia-make-yes">✓ make</span>` : wouldPay(q) ? ` <span class="mwia-make-locked">would pay</span>` : ""}`;

function quoteTip(q) {
    const t = timeValue();
    if (q.locked) {
        const l = q.locked;
        const name = skillName(l.skillHrid);
        const teas = levelTeas(l.teas);
        const reach = `Needs ${name} ${l.level}; ${teas.length ? `with ${teas.map(itemName).join(", ")} it unlocks at ${name} ${l.at}` : `it unlocks at ${name} ${l.at}`} – ${levelsShort(l.short)}.`;
        if (!l.option) return `${reach} Some of its materials can't be priced, so there is no cost to show.`;
        const time = l.option.hours * t.perHour;
        return (
            `${reach} Made at ${name} ${l.at} (the lowest level that unlocks it, so the slowest): ${coins(l.option.cash)} a unit in materials and teas and ${dur(l.option.hours)} of your time – ` +
            `${coins(time)} at ${coins(t.perHour * 24)}/day: ${coins(l.option.unitCost)} in all, against ${coins(q.ask)} to buy. ` +
            (wouldPay(q) ? "Making it would pay once you get there." : "Buying it would still be cheaper.")
        );
    }
    const unlock = q.make.teaUnlock ? ` Your level is below the recipe's ${q.make.action.levelRequirement.level}: made with ${levelTeas(q.make.teas).map(itemName).join(", ") || "a level tea"} in your slots, which lifts it there.` : "";
    const time = q.make.hours * t.perHour;
    return (
        `Made by you: ${coins(q.make.cash)} a unit in materials and teas (the parts made where that pays, the rest at the lowest ask, less what else the actions give) ` +
        `and ${dur(q.make.hours)} of your time – ${coins(time)} at your best skilling's ${coins(t.perHour * 24)}/day${t.name ? ` (${t.name})` : ""}: ${coins(q.make.unitCost)} in all, against ${coins(q.ask)} to buy. ` +
        (q.worth ? "Making it pays." : "Buying it is cheaper.") +
        unlock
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
    const text = nameEl.textContent.replace(/\s+/g, " ").trim();
    const plus = text.match(/^(.*?)\s*\+(\d+)$/);
    const hrid = nameMap().get(plus ? plus[1] : text);
    let html = null;
    if (hrid && plus) {
        const rt = routesFor(hrid, Number(plus[2]));
        if (rt?.best) html = plusHtml(plusLine(rt, Number(plus[2])));
    } else if (hrid) {
        const q = quoteFor(hrid);
        if (q && (q.make || q.locked)) html = quoteHtml(q);
    }
    if (!html) return;
    const line = document.createElement("div");
    line.className = "mwia-make-tip";
    line.innerHTML = html;
    // In the tooltip's text box, at the size of its other lines (Amount, Sell Price), not the name's.
    const box = popper.querySelector('[class*="ItemTooltipText_itemTooltipText"]') || nameEl.parentElement || popper;
    const sample = [...box.querySelectorAll("span, div")].find((el) => !nameEl.contains(el) && !el.contains(nameEl) && el.textContent.trim() && !el.children.length);
    if (sample) line.style.fontSize = getComputedStyle(sample).fontSize;
    box.appendChild(line);
}

// ❤ A food or drink that restores HP/MP: per second of its cooldown and per coin at the ask, above the 🔨 line.
function decorateFood(popper) {
    if (popper.querySelector(".mwia-food-tip")) return;
    const nameEl = popper.querySelector(TOOLTIP_NAME);
    const hrid = nameEl && nameMap().get(nameEl.textContent.replace(/\s+/g, " ").trim());
    const item = hrid && getClientData().itemDetailMap[hrid];
    const v = item && foodValue(item, marketEntry(hrid, 0)?.a || 0, Number(state.character?.combatUnit?.combatDetails?.combatStats?.foodHaste) || 0);
    if (!v) return;
    const line = document.createElement("div");
    line.className = "mwia-food-tip";
    line.textContent = `❤ ${foodText(v)}`;
    line.title = `By its cooldown (${Math.round(v.cooldown * 10) / 10} s${v.cooldown < item.consumableDetail.cooldownDuration / 1e9 ? ", with your food haste" : ""}), not the time it heals over; per coin at the market's ask.`;
    const box = popper.querySelector('[class*="ItemTooltipText_itemTooltipText"]') || nameEl.parentElement || popper;
    const sample = [...box.querySelectorAll("span, div")].find((el) => !nameEl.contains(el) && !el.contains(nameEl) && el.textContent.trim() && !el.children.length && !el.closest(".mwia-make-tip"));
    if (sample) line.style.fontSize = getComputedStyle(sample).fontSize;
    const make = box.querySelector(":scope > .mwia-make-tip");
    if (make) make.insertAdjacentElement("beforebegin", line);
    else box.appendChild(line);
}

function decorateMenu(menu) {
    const item = menuItem(menu);
    const sig = item ? `${item.hrid}#${item.level || 0}` : "";
    let button = menu.querySelector(".mwia-make-menu");
    if ((button?.dataset.sig || "") === sig && (!sig || button)) return;
    const rt = item?.level > 0 ? routesFor(item.hrid, item.level) : null;
    const line = rt?.best ? plusLine(rt, item.level) : null;
    const q = item && !item.level ? quoteFor(item.hrid) : null;
    if (!line && (!q || (!q.make && !q.locked))) {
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
    button.dataset.level = String(item.level || 0);
    if (line) {
        button.classList.toggle("mwia-make-worth", line.yours);
        button.innerHTML = `🔨 Make or buy +${item.level}<small>${esc(line.text.replace(/^\+\d+: /, ""))}${line.yours ? " ✓" : ""}</small>`;
        button.title = PLUS_TIP + " Tap to plan it in the advisor's 🔨 Make tab.";
        return;
    }
    button.classList.toggle("mwia-make-worth", !!q.worth);
    button.innerHTML = `🔨 Make or buy<small>${esc(quoteText(q))}</small>`;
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
        for (const popper of document.querySelectorAll(TOOLTIP)) {
            decorateFood(popper);
            decorateTooltip(popper);
        }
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
// extra: count is on top of what you have (💎 One-offs: make n more).
function addTarget(kind, hrid, count = null, level = 0, extra = false) {
    const p = plan();
    const had = p.targets.find((t) => t.kind === kind && t.hrid === hrid && (t.level || 0) === level);
    if (had && count > 0) had.target = count;
    if (had && extra) had.extra = true;
    if (!had) {
        const target = kind === "house" ? Math.min(houseLevel(hrid) + 1, maxHouse(hrid)) : count > 0 ? count : 1;
        p.targets.push({ kind, hrid, target, ...(kind === "item" && level > 0 ? { level } : {}), ...(kind === "item" && extra ? { extra: true } : {}), added: Date.now() });
    }
    save();
}

// An item in the plan at a +level (📒 One-offs follows its count), or null.
export function makeTarget(hrid, level = 0, char = charId()) {
    if (String(char) !== String(charId())) return null;
    return plan().targets.find((t) => t.kind === "item" && t.hrid === hrid && (t.level || 0) === (Number(level) || 0)) || null;
}

const houseLevel = (hrid) => state.character?.characterHouseRoomMap?.[hrid]?.level || 0;
const maxHouse = (hrid) => Math.max(0, ...Object.keys(getClientData()?.houseRoomDetailMap?.[hrid]?.upgradeCostsMap || {}).map(Number).filter(Number.isFinite));

function houseLevels() {
    const levels = {};
    for (const room of Object.values(state.character?.characterHouseRoomMap || {})) levels[room.houseRoomHrid] = room.level;
    return levels;
}

// The plan worked out: costs with your choices (what you want made is made), the tree.
// What you hold of an item at a +level, in the inventory.
function heldAt(hrid, level) {
    let n = 0;
    for (const item of state.items.values()) if (item.itemHrid === hrid && (item.enhancementLevel || 0) === level && item.itemLocationHrid === "/item_locations/inventory") n += item.count || 0;
    return n;
}

// An item target's count as the plan sees it: what you have counts towards it,
// unless it is to be made on top of that (t.extra – a task that wants N made).
// The parts you have are used either way.
const goalOf = (t) => (Number(t.target) || 0) + (t.kind === "item" && t.extra ? heldAt(t.hrid, t.level || 0) : 0);
// Units of a +N target still to get: on top of what you have when t.extra.
const unitsOf = (t) => Math.max(0, (Number(t.target) || 0) - (t.extra ? 0 : heldAt(t.hrid, t.level)));

const routeId = (t) => `${t.hrid}#${t.level}`;

// The asks of an order book read lately, the cheapest first, or null. Yours aren't for you to buy.
export function freshAsks(hrid, level = 0) {
    const entry = state.orderBooks.get(hrid);
    if (!entry || Date.now() - entry.at > BOOK_CHECK_FRESH_MS) return null;
    const book = orderBookAt(hrid, level) || { asks: [] }; // read, and nobody at that +level
    const mine = (state.character?.myMarketListings || []).filter((l) => l.isSell && l.itemHrid === hrid && (l.enhancementLevel || 0) === level).map((l) => ({ price: Number(l.price), left: Math.max(0, (l.orderQuantity || 0) - (l.filledQuantity || 0)) }));
    return book.asks
        .map((o) => {
            const own = mine.filter((m) => m.price === o.price).reduce((sum, m) => sum + m.left, 0);
            return { price: o.price, quantity: Math.max(0, o.quantity - own) };
        })
        .filter((o) => o.price > 0 && o.quantity > 0)
        .sort((a, b) => a.price - b.price);
}

// A fresh order book's lowest ask is newer than the price file's.
export const withBooks = (market) => ({ ...market, buy: (hrid) => (freshAsks(hrid) ? (freshAsks(hrid)[0]?.price ?? null) : market.buy(hrid)) });

// The purchases big enough for the depth of the market to matter: { row, fresh }, the dearest first.
export const DEEP_COINS = 1e6;
function deepBuys(tree) {
    return tree.rows
        .filter((r) => r.itemHrid !== COIN && r.got && (r.got.read || (r.got.bought > 1 && r.got.cash >= DEEP_COINS)))
        .map((row) => ({ row, fresh: row.got.read, at: row.got.read ? orderBookAt(row.itemHrid, 0).at : null }))
        .sort((a, b) => b.row.short * (b.row.cost.ask || 0) - a.row.short * (a.row.cost.ask || 0));
}

function booksHtml(tree) {
    const deep = deepBuys(tree);
    if (!deep.length) return "";
    const missing = deep.filter((d) => !d.fresh);
    if (!missing.length) return `<p class="mwia-book-check mwia-dim">✓ Counted up the order books (oldest ${Math.max(0, Math.round((Date.now() - Math.min(...deep.map((d) => d.at))) / 60000))} min).</p>`;
    const next = missing[0].row.itemHrid;
    return `<div class="mwia-book-check"><button class="mwia-btn" data-action="book-check" data-item="${esc(next)}" data-level="0" title="Opens it on the market to read how many are for sale at each price, then comes back here. One tap an item: the game wants each opened by you.">🔍 Check order book · ${esc(itemName(next))} (${deep.length - missing.length + 1} of ${deep.length})</button></div>`;
}

// The plan worked out: costs with your choices (what you want made is made), the
// tree, and for +N items the route chosen (yours or the cheapest) with what it buys.
function worked() {
    const p = plan();
    p.routes ||= {};
    const { data, who, market: listed } = context();
    const market = withBooks(listed);
    const time = timeValue();
    const plusTargets = p.targets.filter((t) => t.kind === "item" && t.level > 0);
    // +N items: the route, cheapest unless you picked one; made at +0 when it says make.
    const autoRoutes = plusTargets.map((t) => routesFor(t.hrid, t.level));
    const chosen = plusTargets.map((t, i) => {
        const rt = autoRoutes[i];
        const route = rt?.routes.find((r) => r.key === p.routes[routeId(t)]) || rt?.best || null;
        return { t, rt, route };
    });
    const made = new Set([...p.targets.filter((t) => t.kind === "item" && !(t.level > 0)).map((t) => t.hrid), ...chosen.filter((c) => c.route?.key === "make").map((c) => c.t.hrid)]);
    const policy = (hrid) => p.overrides[hrid] || (made.has(hrid) ? "make" : "auto");
    const costsWith = (dearer) => makeCosts(who, data, market, { timeValue: time.perHour, policy, teas: teasOf(who, M.deps.settings()), dearer });
    const auto = autoCosts();
    const goals = [
        ...p.targets.filter((t) => t.kind === "house" || !(t.level > 0)).map((t) => ({ kind: t.kind, hrid: t.hrid, target: goalOf(t) })),
        ...chosen.filter((c) => c.route?.key === "make").map((c) => ({ kind: "item", hrid: c.t.hrid, target: unitsOf(c.t) })),
    ];
    const { demand } = goalDemand(goals, data, houseLevels());
    const owned = inventoryCounts(state.items);
    const { costs, tree } = treeByBook(costsWith, demand, (hrid) => owned.get(hrid) || 0, { margin: true, about: new Set(goals.filter((g) => g.kind === "item").map((g) => g.hrid)), asksOf: freshAsks });
    // All bought ready-made: what you're short of, at the ask (the +N items below, at their +level).
    let readyMade = 0;
    const plain = goalDemand(goals.slice(0, goals.length - chosen.filter((c) => c.route?.key === "make").length), data, houseLevels()).demand;
    for (const [hrid, n] of plain) readyMade += Math.max(0, n - (hrid === COIN ? 0 : owned.get(hrid) || 0)) * (hrid === COIN ? 1 : costs(hrid).ask ?? NaN);
    // The +N items: what they buy (the item they start from, the enhancing materials), their coins and hours.
    const extraBuy = [];
    let extraCash = 0;
    let extraHours = 0;
    for (const c of chosen) {
        const units = unitsOf(c.t);
        c.units = units;
        if (!c.route || !units) continue;
        const direct = c.rt.routes.find((r) => r.kind === "buy");
        readyMade += direct ? direct.cash * units : NaN;
        const r = c.route;
        if (r.key !== "make") {
            const buy = Math.max(0, units - (r.kind === "buy" ? 0 : heldAt(c.t.hrid, r.start)));
            if (buy) extraBuy.push({ itemHrid: c.t.hrid, level: r.start, count: buy, price: r.item });
            extraCash += buy * r.item;
        }
        if (r.enhance) {
            extraCash += r.enhance.cost * units;
            extraHours += r.enhance.hours * units;
            for (const m of routeMaterials(r, units)) extraBuy.push({ itemHrid: m.itemHrid, level: 0, count: Math.max(0, m.count - (tree.buy.has(m.itemHrid) ? 0 : owned.get(m.itemHrid) || 0)), price: m.price ?? market.buy(m.itemHrid), enhancing: true });
        }
    }
    return { p, time, costs, auto, demand, tree, readyMade, chosen, extraBuy: extraBuy.filter((b) => b.count > 0), extraCash, extraHours };
}

function searchResults(query) {
    const data = getClientData();
    const q = query.trim().toLowerCase();
    if (q.length < 2 || !data) return "";
    const sources = makeSources(data);
    const items = Object.values(data.itemDetailMap)
        .filter((item) => item.name.toLowerCase().includes(q) && ((sources.has(item.hrid) && hasRecipe(data, item.hrid)) || item.enhancementCosts?.length))
        .sort((a, b) => a.name.toLowerCase().indexOf(q) - b.name.toLowerCase().indexOf(q) || a.name.localeCompare(b.name))
        .slice(0, SEARCH_SHOWN);
    const rooms = Object.values(data.houseRoomDetailMap || {}).filter((room) => room.name.toLowerCase().includes(q));
    const rows = [
        ...rooms.map((room) => `<button class="mwia-make-hit" data-action="make-add" data-kind="house" data-hrid="${esc(room.hrid)}">🏠 ${esc(room.name)} <span class="mwia-dim">level ${houseLevel(room.hrid)} → ${Math.min(houseLevel(room.hrid) + 1, maxHouse(room.hrid))}</span></button>`),
        ...items.map((item) => {
            const qt = quoteFor(item.hrid);
            return `<button class="mwia-make-hit${qt?.worth ? " mwia-make-worth" : ""}" data-action="make-add" data-kind="item" data-hrid="${esc(item.hrid)}">${esc(item.name)} <span class="mwia-dim">${qt ? esc(quoteText(qt)) : ""}</span></button>`;
        }),
    ];
    return rows.length ? rows.join("") : `<span class="mwia-dim">Nothing with a recipe or a house room by that name.</span>`;
}

function choiceButton(row, p) {
    const c = row.cost;
    const own = p.overrides[row.itemHrid];
    // Your "buy": the recipe isn't looked up then (no make, no lock), but the button stays – a tap gives it back.
    if (own === "buy") return `<button class="mwia-make-choice mwia-make-own" data-action="make-choice" data-hrid="${esc(row.itemHrid)}" data-choice="buy" title="Your choice: buy. Tap for the advisor's choice.">buy •</button>`;
    if (!c.make && !c.locked) return `<span class="mwia-make-choice mwia-dim">buy</span>`;
    if (!c.make || c.whatIf) {
        const l = c.locked;
        const what = `Needs ${skillName(l.skillHrid)} ${l.level} (${levelsShort(l.short)}, with the best teas).`;
        if (!l.option) return `<span class="mwia-make-choice mwia-dim" title="${esc(what)}">buy · 🔒${l.short}</span>`;
        const tip = c.whatIf ? `${what} Planned as if you had ${skillName(l.skillHrid)} ${l.at}. Tap to buy it.` : `${what} Tap to plan it as if you had ${skillName(l.skillHrid)} ${l.at}.`;
        return `<button class="mwia-make-choice mwia-make-lock${own ? " mwia-make-own" : ""}" data-action="make-choice" data-hrid="${esc(row.itemHrid)}" data-choice="${row.choice}" title="${esc(tip)}">${c.whatIf ? `make 🔒${l.short}` : `buy · 🔒${l.short}`}${own ? " •" : ""}</button>`;
    }
    const making = c.make.gather ? "gather" : "make";
    const label = row.got?.made > 0 && row.got.bought > 0 ? `buy + ${making}` : row.choice === "make" ? making : "buy";
    const tip = own ? `Your choice: ${own}. Tap for ${own === "make" ? "buy" : "the advisor's choice"}.` : `The advisor's choice (counting your time). Tap to ${row.choice === "make" ? "buy it" : "make it"} instead.`;
    return `<button class="mwia-make-choice${own ? " mwia-make-own" : ""}${row.choice === "make" ? " mwia-make-made" : ""}" data-action="make-choice" data-hrid="${esc(row.itemHrid)}" data-choice="${row.choice}" title="${esc(tip)}">${label}${own ? " •" : ""}</button>`;
}

function rowHtml(row, p) {
    const c = row.cost;
    const name = row.itemHrid === COIN ? "Coins" : itemName(row.itemHrid);
    // What you have of it: a green ✓ when that is all of it, else how far you are.
    const need = Math.ceil(row.need);
    const all = row.itemHrid !== COIN && need > 0 && row.have >= need;
    const have = all ? ` <span class="mwia-make-have">✓ have ${row.have === need ? "all" : row.have.toLocaleString("en-US")}</span>` : row.have ? ` <span class="mwia-make-part">have ${row.have.toLocaleString("en-US")}</span>` : "";
    const amounts = row.itemHrid === COIN ? `${coins(row.need)}` : `${need.toLocaleString("en-US")}${have}`;
    // What you do: buy N = coins, or N actions and their time; then a unit bought against made.
    let todo = "";
    let detail = "";
    if (row.itemHrid !== COIN) {
        if (row.choice === "make") todo = `${row.actions.toLocaleString("en-US")} action${row.actions === 1 ? "" : "s"}, ${dur(row.hours)}`;
        const got = row.got;
        if (got?.bought > 0) {
            const deep = !got.read && got.bought > 1 && got.cash >= DEEP_COINS;
            const cap = got.cap !== null && (got.read || deep) ? ` at ≤ ${coins(got.cap)}` : "";
            const bought = `buy ${Math.ceil(got.bought).toLocaleString("en-US")}${cap} = ${deep || got.beyond ? "at least " : ""}${coins(got.read ? got.cash : Math.ceil(got.bought) * (c.ask || 0))}`;
            todo = todo ? `${bought}</span><span class="mwia-make-todo mwia-make-rest">→ ${c.make.gather ? "gather" : "make"} ${Math.ceil(got.made).toLocaleString("en-US")}: ${todo}` : bought;
            if (got.beyond >= 1) todo += ` <span class="mwia-warn">(${Math.ceil(got.beyond).toLocaleString("en-US")} more than are listed)</span>`;
        }
        if (c.make) detail = `${vsText(c.ask, c.make)}${c.whatIf ? ` at ${skillName(c.locked.skillHrid)} ${c.locked.at}` : ""}`;
        else if (c.locked?.option) detail = `🔒 ${levelsShort(c.locked.short)} · ${vsText(c.ask, c.locked.option, false)}`;
        else detail = `buy ${coins(c.ask)}`;
        detail = `a unit: ${esc(detail)}`;
    }
    return `<div class="mwia-make-row${all ? " mwia-make-done" : ""}" style="margin-left:${row.depth * 14}px">${choiceButton(row, p)} ${itemIcon(row.itemHrid)}<b>${esc(name)}</b> ${amounts}${todo ? ` <span class="mwia-make-todo">→ ${todo}</span>` : ""}<div class="mwia-dim mwia-make-detail">${detail}</div></div>`;
}

function targetHtml(t, i, costs, chosen) {
    const remove = `<button class="mwia-link" data-action="make-remove" data-index="${i}" title="Remove">✕</button>`;
    if (t.kind === "house") {
        const room = getClientData().houseRoomDetailMap?.[t.hrid];
        return `<div class="mwia-make-target">🏠 <b>${esc(room?.name || t.hrid)}</b> level ${houseLevel(t.hrid)} → <input type="number" min="1" max="${maxHouse(t.hrid)}" value="${Number(t.target) || 1}" data-make-count="${i}"> ${remove}</div>`;
    }
    const level = t.level || 0;
    const plus = enhanceable(t.hrid) ? ` +<input type="number" class="mwia-make-level" min="0" max="${MAX_TARGET}" value="${level}" data-make-level="${i}" title="The +level you want it at: 0 is the item as made">` : "";
    const held = heldAt(t.hrid, level);
    const extra = `<label class="mwia-make-extra" title="On: the count is made (or bought) on top of what you have – for a task that wants N made. Off: what you have counts towards it. The parts you have are used either way."><input type="checkbox" data-make-extra="${i}"${t.extra ? " checked" : ""}> on top of the ${held.toLocaleString("en-US")} you have</label>`;
    const follow = M.deps.followTag?.(t) || "";
    const head = `${itemIcon(t.hrid)}<b>${esc(itemName(t.hrid))}</b>${plus} × <input type="number" min="1" value="${Number(t.target) || 1}" data-make-count="${i}"> ${remove}<div>${extra}${follow}</div>`;
    if (level > 0) {
        const c = chosen.find((x) => x.t === t);
        if (!c?.rt?.routes.length) return `<div class="mwia-make-target">${head}<div class="mwia-warn">No way to +${level}: nobody sells it and it can't be enhanced from what is for sale.</div></div>`;
        const own = plan().routes?.[routeId(t)];
        const routes = c.rt.routes
            .map((r) => {
                const picked = r === c.route;
                return `<button class="mwia-make-route${picked ? " mwia-make-chosen" : ""}${r === c.rt.best ? " mwia-make-cheapest" : ""}" data-action="make-route" data-index="${i}" data-key="${esc(r.key)}" title="${r === c.rt.best ? "The cheapest, counting your time" : "Tap to take this way"}">${esc(routeText(r))} = <b>${coins(r.total)}</b>${r === c.rt.best ? " ✓" : ""}${picked && own ? " •" : ""}</button>`;
            })
            .join("");
        const e = c.route?.enhance;
        const how = e
            ? `<div class="mwia-dim">Enhance +${c.route.start} → +${level}: ~${Math.round(e.attempts).toLocaleString("en-US")} attempts (${dur(e.hours)}) a unit${e.protect ? `, protect from +${e.protect.from} with ${esc(itemName(e.protect.itemHrid))} (~${e.protections.toFixed(1)})` : ", no protection"}${e.teas?.length ? `, teas ${esc(e.teas.map(itemName).join(", "))}` : ""}.</div>${enhanceButton(t, c.route)}`
            : "";
        return `<div class="mwia-make-target">${head}${held ? ` <span class="mwia-dim">(have ${held})</span>` : ""}<div class="mwia-make-routes">${routes}</div>${how}</div>`;
    }
    const q = hasRecipe(getClientData(), t.hrid) ? makeQuote(costs, t.hrid) : null;
    return `<div class="mwia-make-target">${head}${q?.make || q?.locked ? `<div class="mwia-dim" title="${esc(quoteTip(q))}">A unit: ${esc(quoteText(q))}${q.locked ? ` – ${wouldPay(q) ? "making it would pay once you have the level" : "buy it"}` : ""}</div>` : ""}</div>`;
}

// ⚒ Enhance: the game's Enhancing window with the item at the route's start and the target set (one you have).
function enhanceButton(t, route) {
    const held = heldAt(t.hrid, route.start);
    return `<button class="mwia-btn mwia-btn-quiet" data-action="make-enhance" data-hrid="${esc(t.hrid)}" data-start="${route.start}" data-target="${t.level}" ${held ? "" : "disabled"} title="${held ? `Opens Enhancing with your ${esc(itemName(t.hrid))}${route.start ? ` +${route.start}` : ""} and +${t.level} set; you put in the protection and tap Start` : `When you have it at +${route.start}, this opens Enhancing with it`}">⚒ Enhance +${route.start} → +${t.level}</button>`;
}

// "One setup for the plan": the setup of each skill and what it costs against each job its own.
function oneSetupHtml(p) {
    if (!oneSetup(p) || !p.targets.length) return "";
    const c = commonTeas();
    if (!c) return "";
    const skills = Object.entries(c.byType);
    if (!skills.length) return `<div class="mwia-make-onetea mwia-dim">No skill has more than one job in this plan: each keeps its own teas.</div>`;
    const typeName = (type) => skillName(`/skills/${type.split("/").pop()}`);
    const lines = skills.map(([type, teas]) => `${esc(typeName(type))}: ${esc(teas.map(itemName).join(" + ") || "no tea")}`).join(" · ");
    const pct = c.total - c.cost > 0 ? Math.abs((c.cost / (c.total - c.cost)) * 100) : 0;
    const cost = Math.abs(c.cost) < 1 ? "the same as each job its own" : c.cost > 0 ? `+${coins(c.cost)} (${pct.toFixed(1)}%) against each job its own teas` : `${coins(-c.cost)} cheaper than each job its own teas`;
    return `<div class="mwia-make-onetea" title="The whole plan's coins and your time with these teas in every job of the skill, against each job with the teas that give it the most gold.">🍵 ${lines} <span class="mwia-dim">· ${cost}</span></div>`;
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
      <p class="mwia-dim">Plan what to make: each part is made only where that costs less than its lowest ask when your time counts at your best skilling's gold a day; the rest goes in 🛒. Tap a part's make/buy to choose yourself.</p>
      <label class="mwia-make-time" title="An hour spent making parts is an hour not spent on your best skilling. Leave empty for the top of the Skilling list (all skills); type a value per day (e.g. 12M) to set it yourself, 0 to count your time as free.">Your time: <input type="text" data-make-time placeholder="${esc(coins(time.perHour * 24))}/day" value="${time.manual ? esc(coins(time.perHour * 24)) : ""}"> <span class="mwia-dim">${time.manual ? "a day, set by you" : `${coins(time.perHour * 24)}/day${time.name ? ` – ${esc(time.name)}` : ""}`}</span></label>
      <label class="mwia-make-teas" title="Which teas the plan's jobs (its parts, their parts, what is gathered for them) are counted and advised with – in the game's action window (🍵), the tea icons, 🚂 and the costs here. For gold, each job: the most gold for each job, whatever the Skilling tab's XP–gold focus. One setup: the same teas for all the plan's jobs of a skill – the setup that makes the whole plan cheapest – so a long queue runs without swapping teas between its jobs. As Skilling: the tab's focus.">🍵 Teas: <select data-make-teas><option value="gold" ${teasMode(p) === "gold" ? "selected" : ""}>for gold, each job</option><option value="one" ${teasMode(p) === "one" ? "selected" : ""}>one setup for the plan</option><option value="tab" ${teasMode(p) === "tab" ? "selected" : ""}>as the Skilling tab</option></select></label>${oneSetupHtml(p)}
      <input type="search" class="mwia-make-search" placeholder="🔍 Find an item or a house room" value="${esc(M.search)}">
      <div class="mwia-make-results">${searchResults(M.search)}</div>`;
    if (!p.targets.length) return html + `<p class="mwia-dim">Nothing planned yet: find something above, or tap 🔨 Make or buy in an item's menu.</p></div>`;
    const w = worked();
    html += `<div class="mwia-make-targets">${p.targets.map((t, i) => targetHtml(t, i, w.costs, w.chosen)).join("")}</div>`;
    html += `<div class="mwia-make-tree">${w.tree.rows.map((row) => rowHtml(row, p)).join("")}</div>`;
    html += booksHtml(w.tree);
    const t = w.tree;
    const open = deepBuys(t).some((d) => !d.fresh) || t.rows.some((r) => r.got?.beyond >= 1);
    const buyList = cartList(w);
    const coinsNeeded = t.buy.get(COIN) || 0;
    const cash = t.cash + w.extraCash;
    const hours = t.hours + w.extraHours;
    const timeCoins = hours * w.time.perHour;
    const xp = Object.entries(t.xp).filter(([, v]) => v > 0).map(([skill, v]) => `${skillName(skill)} ${Math.round(v).toLocaleString("en-US")} XP`).join(", ");
    html += `<div class="mwia-make-sum">
      <b>${open ? "at least " : ""}${coins(cash)}</b> in ${w.extraBuy.length ? "items, " : ""}materials and teas${coinsNeeded ? ` (${coins(coinsNeeded)} of it coins)` : ""} + <b>${dur(hours)}</b> of ${w.extraHours ? "making and enhancing" : "making"}${w.time.perHour > 0 ? ` (≈ ${coins(timeCoins)} of skilling)` : ""} = <b>${coins(cash + timeCoins)}</b>${Number.isFinite(w.readyMade) && w.readyMade > 0 ? `; bought ready-made: ${coins(w.readyMade)}` : ""}.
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

// What 🛒 puts in the cart: the tree's buys, and the +N items' – the item at the +level it starts from, the enhancing materials.
function cartList(w) {
    const out = new Map();
    const add = (hrid, level, n) => {
        if (hrid === COIN || !(n > 0)) return;
        const key = `${hrid}#${level}`;
        const had = out.get(key) || { hrid, enhancementLevel: level, quantity: 0 };
        had.quantity += Math.ceil(n - 1e-9);
        out.set(key, had);
    };
    for (const [hrid, n] of w.tree.buy) add(hrid, 0, n);
    // The most to pay a unit – what making it costs, or the dearest ask it takes: the Buy Listing window gets it.
    for (const row of w.tree.rows) {
        const item = out.get(`${row.itemHrid}#0`);
        if (item && row.got?.cap > 0 && (row.got.read || row.got.cash >= DEEP_COINS)) Object.assign(item, { price: row.got.cap, exact: true });
    }
    for (const b of w.extraBuy) add(b.itemHrid, b.level, b.count);
    return [...out.values()];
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
        case "make-route": {
            const t = p.targets[Number(target.dataset.index)];
            if (!t) return undefined;
            p.routes ||= {};
            const rt = routesFor(t.hrid, t.level);
            if (rt?.best?.key === target.dataset.key) delete p.routes[routeId(t)];
            else p.routes[routeId(t)] = target.dataset.key;
            save();
            return M.deps.rerender();
        }
        case "make-enhance": {
            const hrid = target.dataset.hrid;
            const start = Number(target.dataset.start) || 0;
            M.deps.hide();
            return openEnhancing(inventoryItemHash(state.character?.character?.id, hrid, start), Number(target.dataset.target) || 1);
        }
        case "make-clear":
            M.plan = { targets: [], overrides: {}, routes: {}, time: p.time, ...(p.teas ? { teas: p.teas } : {}) };
            save();
            return M.deps.rerender();
        case "make-cart": {
            return M.deps.addToCart(cartList(worked()));
        }
        case "make-train": {
            const w = worked();
            const { tree } = w;
            // A recipe out of your reach (🔒, planned as if you had the level) can't be made yet: the train buys it.
            const made = new Map(tree.rows.filter((r) => r.choice === "make" && !r.cost.whatIf).map((r) => [r.itemHrid, r.cost.make.gather]));
            const policies = new Map(tree.rows.map((r) => [r.itemHrid, made.has(r.itemHrid) && !made.get(r.itemHrid) ? "chain" : "buy"]));
            const title = p.targets.map((t) => (t.kind === "house" ? `${getClientData().houseRoomDetailMap?.[t.hrid]?.name || t.hrid} → ${t.target}` : `${itemName(t.hrid)}${t.level > 0 ? ` +${t.level}` : ""} ×${t.target}`)).join(", ");
            const goals = [
                ...p.targets.filter((t) => t.kind === "house" || !(t.level > 0)).map((t) => ({ kind: t.kind, hrid: t.hrid, target: goalOf(t) })),
                ...w.chosen.filter((c) => c.route?.key === "make" && c.units > 0).map((c) => ({ kind: "item", hrid: c.t.hrid, target: c.units })),
            ];
            const coming = new Map(tree.rows.filter((r) => r.got?.made > 0 && r.got.bought > 0).map((r) => [r.itemHrid, Math.ceil(r.got.bought)]));
            // The tab's own counts, so the train runs what it shows – but for a part planned past your level: that one is bought here.
            const counted = tree.rows.some((r) => r.cost.whatIf) ? null : new Map(tree.rows.map((r) => [r.itemHrid, { need: r.need, actionHrid: r.choice === "make" ? r.cost.make.action.hrid : null, actions: r.actions || 0 }]));
            return M.deps.startTrain({ goals, policies, coming, counted, gatherOn: (hrid) => made.get(hrid) === true, title: `🔨 ${title}` });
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
    } else if (el.dataset.makeExtra !== undefined) {
        const t = p.targets[Number(el.dataset.makeExtra)];
        if (!t) return;
        if (el.checked) t.extra = true;
        else delete t.extra;
        save();
        M.deps.rerender();
    } else if (el.dataset.makeLevel !== undefined) {
        const t = p.targets[Number(el.dataset.makeLevel)];
        if (!t) return;
        const level = Math.max(0, Math.min(MAX_TARGET, Math.floor(Number(el.value) || 0)));
        if (level > 0) t.level = level;
        else delete t.level;
        save();
        M.deps.rerender();
    } else if (el.dataset.makeTeas !== undefined) {
        if (el.value === "tab" || el.value === "one") p.teas = el.value;
        else delete p.teas;
        save();
        M.deps.rerender();
    } else if (el.dataset.makeTime !== undefined) {
        const text = el.value.trim();
        // Per day, or per hour with "/h" after it.
        const value = text === "" ? null : parseCoins(text.replace(/\/(h|d|day)$/i, ""));
        if (text !== "" && value === null) return el.classList.add("mwia-invalid");
        p.time = value === null || /\/h$/i.test(text) ? value : value / 24;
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
    setTeaFocus(planTeaFocus);
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-make-menu, .mwia-make-tip, .mwia-make-action, .mwia-panel"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    // A menu already open when the character or the prices come in.
    onStateChange((type) => type === "init_character_data" && schedule());
    onPricesLoaded(schedule);
    // Another device's plan, through the Pi: read again.
    onPrefsApplied((what) => {
        if (!what.has("makePlan")) return;
        M.plan = null;
        M.chain = null;
        teaFocusChanged();
        M.deps.rerender();
    });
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
            addTarget("item", button.dataset.hrid, count, Number(button.dataset.level) || 0);
            M.deps.show();
        },
        true,
    );
}

// Another panel's 🔨 (the guild credits box, 💎 One-offs): count of the item
// (at a +level; extra: on top of what you have) into the tab, and the tab opened.
// route: the way to the +level to take ("make": made and enhanced yourself).
export function planMake(hrid, count = null, { level = 0, extra = false, route = null } = {}) {
    if (!M.deps) return;
    addTarget("item", hrid, count > 0 ? count : null, level > 0 ? level : 0, extra);
    if (route && level > 0) {
        const p = plan();
        p.routes ||= {};
        p.routes[`${hrid}#${level}`] = route;
        save();
    }
    M.deps.show();
}

// The tab opened: your time worked out afresh when it is old.
export function makeOpened() {
    if (M.deps && ready()) timeValue();
}
