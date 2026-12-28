// A box in the game's action window: which teas (skilling, Enhancing and
// Alchemy – for the item in the slot) or coffees and food (combat) to have in
// the slots for this action, as the advisor worked them out, with a button
// that puts what you lack in the 🛒 cart.

import { actionName, getClientData, itemName, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { findActionPanel, levelingPanels, openActionPanels, panelCount, setReactInput } from "./game-nav.js";
import { evaluateAction, heldStock } from "./skilling.js";
import { whoNow } from "./skilling-now.js";
import { jobMaterials, queueUse } from "./job-materials.js";
import { enableTapTips } from "./touch.js";
import { combatLoadouts } from "./profile.js";
import { adviceName, focusFor, itemOfHash, levelOfHash, skillingAdvice, slotsLine } from "./skilling-ui.js";

const SCAN_MS = 400;
const COMBAT = "/action_types/combat";
const SETUPS_KEY = "mwia-combat-setups";
const HOURS_PER_DAY = 24;
// The buttons that fill in the number of fights for that many hours.
export const FIGHT_HOURS = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// hours: the fight hours picked per zone, which the cart button follows.
// opened: the skilling job last open in an action window, per action type, for the tea slots.
const g = { deps: null, scanTimer: null, loading: null, statuses: new Map(), hours: new Map(), opened: new Map() };
// How long a job opened (but not queued) decides the tea slots of its skill.
const OPENED_MS = 30 * 60 * 1000;
// Prices don't matter for what a job uses.
const NO_PRICES = { sell: () => ({ price: 0 }), buy: () => 0 };

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const have = (hrid) => (state.character ? heldStock(state.character, state.items, hrid).inventory : 0);
const slotItems = (map, type) => (state.character?.[map]?.[type] || []).map((slot) => slot?.itemHrid).filter(Boolean);

// What the latest Upgrades analysis said for a zone: the drinks and food to use
// and how many of each an hour. Kept per zone, across reloads.
export function rememberCombatSetup(zone, setup) {
    const all = combatSetups();
    all[zone.zoneHrid] = { ...setup, tier: zone.tier || 0, at: Date.now() };
    try {
        localStorage.setItem(SETUPS_KEY, JSON.stringify(all));
    } catch {
        // Storage full or blocked: the box just won't remember it.
    }
    scheduleScan();
}

// The setup for this zone, else the one analysed last: { zoneHrid, setup } or null.
export function combatSetupNow(zoneHrid) {
    const all = combatSetups();
    if (zoneHrid && all[zoneHrid]) return { zoneHrid, setup: all[zoneHrid] };
    const latest = Object.entries(all).sort((a, b) => (b[1].at || 0) - (a[1].at || 0))[0];
    return latest ? { zoneHrid: latest[0], setup: latest[1] } : null;
}

function combatSetups() {
    try {
        return JSON.parse(localStorage.getItem(SETUPS_KEY) || "{}") || {};
    } catch {
        return {};
    }
}

// deps: settings() -> the advisor's settings, prepare() -> loads the game data and
// prices, addToCart(items) -> the cart outcome, gearButtons(skill) -> the 👕 button for its loadout, or "".
export function startConsumableGuide(deps) {
    g.deps = deps;
    onStateChange(() => scheduleScan());
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-guide-box"))) return; // our own re-render
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("change", (event) => event.target.matches?.(".mwia-guide-box select[data-guide-hours]") && event.target.value && onHours(event.target), true);
    // The count box: typing changes no element, so nothing else would notice.
    document.addEventListener("input", (event) => event.target.closest?.('[class*="SkillActionDetail"]') && scheduleScan(), true);
}

// The skilling job last open in an action window of this type, if lately: { actionHrid } or null.
export function openedAction(type) {
    const opened = g.opened.get(type);
    return opened && Date.now() - opened.at < OPENED_MS ? { actionHrid: opened.actionHrid } : null;
}

// Shows the boxes again (the loadouts' gear was worked out, say).
export const refreshGuide = () => g.deps && scheduleScan();

function scheduleScan() {
    if (g.scanTimer) return;
    g.scanTimer = setTimeout(() => {
        g.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] action window", error);
        }
    }, SCAN_MS);
}

// The action a window shows, from its name: a skilling action or a combat zone.
function actionByName(name) {
    const data = getClientData();
    if (!data || !name) return null;
    return Object.values(data.actionDetailMap).find((action) => action.name === name && (action.type === COMBAT || action.levelRequirement)) || null;
}

function scan() {
    const shown = new Set();
    const panels = openActionPanels();
    const leveling = levelingPanels();
    if ((panels.length || leveling.length) && (!getClientData() || !pricesStamp())) {
        g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] action window", error)).finally(() => (g.loading = null));
        return;
    }
    for (const { panel, name, buttons } of panels) {
        const action = actionByName(name);
        if (!action) continue;
        if (action.type !== COMBAT) g.opened.set(action.type, { actionHrid: action.hrid, at: Date.now() });
        const html = action.type === COMBAT ? combatHtml(action, panelTier(panel), panelLoadout(panel)) : jobHtml(action, panelCount(panel)) + gearHtml(action.type);
        if (html) shown.add(placeBox(panel, buttons, action.hrid, html));
    }
    // Enhancing and Alchemy: the teas for the item in the slot (and the target set).
    for (const { panel, kind, itemHash, target, tab, buttons } of leveling) {
        const itemHrid = itemOfHash(itemHash);
        if (!itemHrid || !state.character || (kind === "alchemy" && !tab)) continue;
        const actionHrid = kind === "enhancing" ? "/actions/enhancing/enhance" : `/actions/alchemy/${tab.toLowerCase()}`;
        const html = gearHtml(`/action_types/${kind}`) + skillingHtml(skillingAdvice(actionHrid, g.deps.settings(), { itemHrid, target, level: levelOfHash(itemHash) }));
        if (html) shown.add(placeBox(panel, buttons, `${actionHrid}#${itemHrid}+${target ?? ""}`, html));
    }
    document.querySelectorAll(".mwia-guide-box").forEach((box) => shown.has(box) || box.remove());
}

// A job's box: the teas that suit it and the jobs waiting in the queue with the same loadout (or slots).
function jobHtml(action, count) {
    if (!state.character) return "";
    const { settings, others } = g.deps.withQueue?.(action, count, g.deps.settings()) || { settings: g.deps.settings(), others: 0 };
    return skillingHtml(skillingAdvice(action.hrid, settings), count, others);
}

// 👕 Only when you own better than the skill's loadout holds: the way to it.
const gearHtml = (type) => (type !== COMBAT && state.character && g.deps.gearButtons?.(type.split("/").pop())) || "";

// The box above the window's buttons, kept as it is while nothing changes.
function placeBox(panel, buttons, key, html) {
    let box = panel.querySelector(".mwia-guide-box");
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-guide-box";
        enableTapTips(box); // a tap on the tea line shows what it rests on (no hover on a phone)
        if (buttons) buttons.insertAdjacentElement("beforebegin", box);
        else panel.appendChild(box);
    }
    const status = g.statuses.get(key);
    const full = html + (status ? `<div class="mwia-guide-status">${esc(status)}</div>` : "");
    if (box.dataset.action !== key || box.dataset.html !== full) {
        box.dataset.action = key;
        box.dataset.html = full;
        box.innerHTML = full;
    }
    return box;
}

const head = (title, note) => `<div class="mwia-guide-head"><b>${title}</b> <span>${note}</span></div>`;

function itemLine(kind, hrid, extra = "") {
    const mark = { keep: "✓", add: "➕ Put in", remove: "➖ Take out" }[kind];
    return `<li class="mwia-guide-${kind}">${mark} ${esc(itemName(hrid))}${extra ? ` <span>${extra}</span>` : ""}</li>`;
}

function cartButton(items, label) {
    if (!items.length) return "";
    const title = items.map((i) => `${i.quantity} ${itemName(i.hrid)}`).join(", ");
    return `<button class="mwia-guide-cart" data-guide-cart="${esc(JSON.stringify(items))}" title="Adds to the 🛒 cart: ${esc(title)}">${label}</button>`;
}

// The materials and teas for count actions with the advised teas, less what you
// hold that the queue doesn't need: [{ hrid, need, queued, have, buy, tea }] and the
// queue's endless jobs that use some of them.
function jobNeeds(entry, count) {
    const data = getClientData();
    const advised = entry.betterTeas ? entry.best.result : entry.current;
    const who = whoNow();
    // A queued job runs with the teas in its slots – one of this type maybe with
    // the advised ones, if you change them: the smaller saving of the two.
    const setupFor = (action) => {
        const now = evaluateAction(action, who, data, NO_PRICES);
        if (action.type !== entry.action.type) return now;
        const then = evaluateAction(action, who, data, NO_PRICES, advised.teas);
        return { ...then, artisan: Math.min(now.artisan, then.artisan) };
    };
    const queued = queueUse(state.character.characterActions, data, (action) => {
        try {
            return setupFor(action);
        } catch {
            return null;
        }
    });
    const job = { action: entry.action, count, artisan: advised.artisan, teas: advised.teas, actionsPerHour: advised.actionsPerHour, drinksPerHour: advised.drinksPerHour };
    const lines = jobMaterials(job, queued.uses, have);
    const endless = [...new Set(queued.endless)].filter((hrid) => {
        const action = data.actionDetailMap[hrid];
        const uses = new Set([...(action?.inputItems || []).map((i) => i.itemHrid), ...(who.drinks[action?.type] || [])]);
        return lines.some((line) => uses.has(line.hrid));
    });
    return { lines, endless };
}

function materialsHtml(entry, count) {
    const { lines, endless } = jobNeeds(entry, count);
    if (!lines.length) return "";
    const n = (x) => x.toLocaleString("en-US");
    const rows = lines.map((l) => {
        const parts = [`${n(l.need)}`, l.queued ? `queue ${n(l.queued)}` : "", `have ${n(l.have)}`].filter(Boolean).join(" · ");
        return `<li class="mwia-guide-${l.buy ? "add" : "keep"}">${l.buy ? "🛒" : "✓"} ${esc(itemName(l.hrid))} <span>${parts}${l.buy ? ` → <b>buy ${n(l.buy)}</b>` : ""}</span></li>`;
    });
    const items = lines.filter((l) => l.buy > 0).map((l) => ({ hrid: l.hrid, quantity: l.buy }));
    const what = lines.some((l) => !l.tea) ? "Materials and teas" : "Teas";
    const note = endless.length ? `<div class="mwia-guide-note mwia-guide-dim">Not held back: ${esc(endless.map(actionName).join(", "))} in the queue has no count.</div>` : "";
    return (
        `<div class="mwia-guide-sub">${what} for ${n(count)} <span>· with the teas above, a margin for Artisan's luck, what the queue needs held back</span></div>` +
        `<ul class="mwia-guide-list">${rows.join("")}</ul>` +
        note +
        (items.length ? cartButton(items, `🛒 ${what} for ${n(count)}`) : `<div class="mwia-guide-note">✓ You have all of it.</div>`)
    );
}

function skillingHtml(entry, count = null, others = 0) {
    const settings = g.deps.settings();
    if (!entry) return "";
    // Another setup that only ties with yours is no reason to swap.
    const best = entry.betterTeas ? entry.best.result.teas : entry.current.teas;
    const current = entry.current.teas;
    const worth = new Map(entry.best.worth.map((w) => [w.itemHrid, w]));
    const perDay = Math.ceil(entry.best.result.drinksPerHour * HOURS_PER_DAY);
    const gain = (hrid) => {
        const w = worth.get(hrid);
        if (!w) return "";
        return w.gainPerDay >= 0 ? ` · +${coins(w.gainPerDay)}/day` : ` · +${coins(w.xpPerDay)} XP/day`;
    };
    const n = (x) => x.toLocaleString("en-US");
    const low = (hrid) => have(hrid) < perDay;
    const short = (hrid) => itemName(hrid).replace(/ Tea$/, "");
    // One line when nothing is to change: the teas with what you have (yellow: under a day's worth).
    const kept = best.filter((hrid) => current.includes(hrid)).map((hrid) => `<span class="${low(hrid) ? "mwia-guide-low" : ""}">${esc(short(hrid))} ${n(have(hrid))}</span>`);
    // Only what to change gets a line of its own.
    const lines = [
        ...best.filter((hrid) => !current.includes(hrid)).map((hrid) => itemLine("add", hrid, `have ${n(have(hrid))}${gain(hrid)}`)),
        ...current.filter((hrid) => !best.includes(hrid)).map((hrid) => itemLine("remove", hrid)),
    ];
    const verdict = !entry.betterTeas
        ? best.length
            ? entry.teaFocus?.one
                ? "✓ The plan's teas"
                : "✓ Best teas"
            : "No tea pays here"
        : entry.teaFocus?.one
          ? "Switch to the plan's teas"
          : `Better teas <b class="mwia-ok">${entry.best.result.goldPerDay >= entry.current.goldPerDay ? `+${coins(entry.best.result.goldPerDay - entry.current.goldPerDay)}/day` : `+${coins(entry.best.result.xpPerDay - entry.current.xpPerDay)} XP/day`}</b>`;
    // Teas for the suggested job, or a day's worth of the ones you have too few of.
    const plan = entry.teaPlan;
    const items = plan?.items.length ? plan.items.map(({ hrid, quantity }) => ({ hrid, quantity })) : best.filter((hrid) => have(hrid) < perDay).map((hrid) => ({ hrid, quantity: perDay - have(hrid) }));
    const label = plan?.items.length ? `🛒 ${plan.hours < 1 ? Math.max(1, Math.round(plan.hours * 60)) + " min" : Math.round(plan.hours * 10) / 10 + " h"}` : "🛒 1 day";
    // A 🔨 plan's job: its teas for gold, whatever the tab's focus (tea-focus.js).
    const focus = entry.teaFocus?.focus === "gold" ? 100 : focusFor(settings, String(entry.skill || "").split("/").pop());
    const planTag = entry.teaFocus?.one
        ? ` <span class="mwia-guide-dim" title="Part of your 🔨 Make plan, set to one tea setup for all its jobs of a skill, so the queue runs without swapping teas (the Make tab's 🍵 Teas setting)">· ${esc(entry.teaFocus.by)}: one setup</span>`
        : entry.teaFocus
          ? ` <span class="mwia-guide-dim" title="Part of your 🔨 Make plan, so its teas are picked for gold whatever the Skilling tab's focus (the Make tab's 🍵 Teas setting)">· ${esc(entry.teaFocus.by)}: gold</span>`
          : "";
    // What it rests on, for a long press / hover.
    const why = [
        `MWI Advisor · ${entry.action.itemHrid ? `${adviceName(entry)} · ` : ""}${focus === 100 ? "gold" : focus === 0 ? "XP" : `${100 - focus}% XP · ${focus}% gold`}${entry.teaFocus ? ` (${entry.teaFocus.by})` : ""}`,
        ...best.map((hrid) => `${itemName(hrid)}: ${n(have(hrid))} in inventory (${n(perDay)} a day)${gain(hrid)}`),
        slotsLine(entry).replace(/<[^>]+>/g, ""),
    ].join("\n");
    return (
        `<div class="mwia-guide-head mwia-guide-line" title="${esc(why)}" data-for="${esc(adviceName(entry))}"><b>🍵 ${verdict}</b>${planTag}${others ? ` <span class="mwia-guide-dim" title="The best teas for this job and ${others === 1 ? "the other one" : `the ${others} others`} of the skill in the queue together, each weighed by its hours: they get the same teas">· with ${others} in the queue</span>` : ""}${kept.length ? ` <span>${kept.join(" · ")}</span>` : ""}${count ? "" : cartButton(items, label)}</div>` +
        (lines.length ? `<ul class="mwia-guide-list">${lines.join("")}</ul>` : "") +
        (lines.length && entry.teaLoadout ? `<button class="mwia-guide-cart mwia-gear-teas" data-open-loadout="${esc(entry.teaLoadout.id)}" title="The ${esc(entry.teaLoadout.name)} loadout puts its own teas in as the job starts, whatever is in the slots now">Change them in the ${esc(entry.teaLoadout.name)} loadout ›</button>` : "") +
        (count ? materialsHtml(entry, count) : "")
    );
}

function panelTier(panel) {
    const select = [...panel.querySelectorAll("select")].find((el) => /^T\d+$/.test(el.selectedOptions?.[0]?.textContent.trim() || ""));
    if (select) return Number(select.selectedOptions[0].textContent.trim().slice(1));
    const shown = [...panel.querySelectorAll("*")].find((el) => !el.children.length && el.tagName !== "OPTION" && !el.closest(".mwia-guide-box") && /^T\d+$/.test(el.textContent.trim()));
    return shown ? Number(shown.textContent.trim().slice(1)) : null;
}

// A picker that fills in the fights for that many hours, at the analysis's pace (one row with the 🛒).
function fightsHtml(action, setup, tier) {
    const rate = setup.encountersPerHour;
    if (!(rate > 0)) return `<span class="mwia-guide-dim" title="Press Analyze upgrades again for this zone to get the fight counts for a number of hours.">No fight counts yet</span>`;
    const analysed = setup.tier || 0;
    if (tier !== null && tier !== analysed) return `<span class="mwia-guide-dim" title="Pick T${tier} as the zone's tier under Upgrades and analyze it for drinks, food and fight counts at T${tier}.">The advice is for T${analysed}</span>`;
    const picked = g.hours.get(action.hrid);
    const options = FIGHT_HOURS.map((h) => `<option value="${h}"${h === picked ? " selected" : ""}>${h} h · ${Math.max(1, Math.round(rate * h)).toLocaleString("en-US")}</option>`).join("");
    return `<select class="mwia-guide-pick" data-guide-hours title="Fills in the fights for that many hours, at ${Math.round(rate).toLocaleString("en-US")} an hour"><option value=""${picked ? "" : " selected"} disabled>⏱ Fights for…</option>${options}</select>`;
}

// The combat loadout picked in the window (the fight puts it on, its drinks and food too), or null.
function panelLoadout(panel) {
    const loadouts = combatLoadouts(state.character).filter((l) => l.actionTypeHrid === COMBAT);
    for (const select of panel.querySelectorAll("select")) {
        const name = select.selectedOptions?.[0]?.textContent.trim();
        const found = name && loadouts.find((l) => (l.name || "").trim() === name);
        if (found) return found;
    }
    return null;
}

function combatHtml(action, tier = null, loadout = null) {
    const setup = combatSetups()[action.hrid];
    if (!setup) {
        return `<div class="mwia-guide-head mwia-guide-line" title="In the advisor, pick ${esc(action.name)} as the zone under Upgrades and press Analyze upgrades."><b>☕ No advice for ${esc(action.name)} yet</b> <span>analyze it under Upgrades</span></div>`;
    }
    const hours = Math.max(0, (Date.now() - setup.at) / 3600000);
    const age = hours < 1 ? "less than an hour ago" : hours < 48 ? `${Math.round(hours)} h ago` : `${Math.round(hours / 24)} days ago`;
    const perDay = (hrid) => Math.ceil((setup.perHour?.[hrid] || 0) * HOURS_PER_DAY);
    const n = (x) => x.toLocaleString("en-US");
    // Compared with the loadout picked in the window (the fight puts it on), else with your slots now.
    const drinksNow = loadout ? (loadout.drinkItemHrids || []).filter(Boolean) : slotItems("actionTypeDrinkSlotsMap", COMBAT);
    const foodNow = loadout ? (loadout.foodItemHrids || []).filter(Boolean) : slotItems("actionTypeFoodSlotsMap", COMBAT);
    const all = [...setup.drinks, ...setup.food].filter(Boolean);
    const now = [...drinksNow, ...foodNow];
    // Only what to change gets a line of its own; the rest is in the head's title.
    const lines = [...all.filter((hrid) => !now.includes(hrid)).map((hrid) => itemLine("add", hrid, `have ${n(have(hrid))}`)), ...now.filter((hrid) => !all.includes(hrid)).map((hrid) => itemLine("remove", hrid))];
    const where = loadout ? `the ${loadout.name || "picked"} loadout` : "your slots";
    const verdict = lines.length ? `Change ${esc(where)}` : "✓ Drinks and food";
    const low = all.filter((hrid) => have(hrid) < perDay(hrid)).length;
    // What it rests on, for a long press / hover.
    const why = [
        `${setup.source === "plan" ? "⚔ Plan" : setup.source === "upgrades" ? "Upgrades analysis" : "MWI Advisor"} · ${actionName(action.hrid)}${setup.tier ? ` T${setup.tier}` : ""}, analysed ${age}${loadout ? ` · vs the ${loadout.name || "picked"} loadout` : ""}`,
        ...all.map((hrid) => `${now.includes(hrid) ? "✓" : "➕"} ${itemName(hrid)}: ${n(have(hrid))} in inventory${perDay(hrid) ? `, ${n(perDay(hrid))} a day` : ""}`),
        lines.length ? (loadout ? `Change them in the ${loadout.name || ""} loadout (the fight puts it on, its drinks and food too).` : "Set your slots as listed before you start.") : `${loadout ? `The ${loadout.name || ""} loadout matches` : "Your slots match"} the advice.`,
    ].join("\n");
    // What's missing for the hours picked (at the analysed tier), or for a day.
    const picked = setup.encountersPerHour > 0 && (tier === null || tier === (setup.tier || 0)) ? g.hours.get(action.hrid) : null;
    const need = (hrid) => (picked ? Math.ceil((setup.perHour?.[hrid] || 0) * picked) : perDay(hrid));
    const items = all.filter((hrid) => have(hrid) < need(hrid)).map((hrid) => ({ hrid, quantity: need(hrid) - have(hrid) }));
    return (
        `<div class="mwia-guide-head mwia-guide-line" title="${esc(why)}"><b>☕ ${verdict}</b>${low ? ` <span class="mwia-guide-low">${low} under a day</span>` : ""}</div>` +
        (lines.length ? `<ul class="mwia-guide-list">${lines.join("")}</ul>` : "") +
        `<div class="mwia-guide-head mwia-guide-line">${fightsHtml(action, setup, tier)}${cartButton(items, `🛒 ${picked ? `${picked} h` : "1 day"}`)}</div>`
    );
}

// Fills in the fights for the hours picked; the player clicks the game's own button.
function onHours(select) {
    const box = select.closest(".mwia-guide-box");
    const actionHrid = box.dataset.action;
    const action = getClientData()?.actionDetailMap[actionHrid];
    const rate = combatSetups()[actionHrid]?.encountersPerHour;
    if (!action || !(rate > 0)) return;
    const hours = Number(select.value);
    const fights = Math.max(1, Math.round(rate * hours));
    const input = findActionPanel(action.name)?.input;
    g.hours.set(actionHrid, hours);
    if (input) setReactInput(input, fights);
    // The picker shows the hours and fights; a line only when the box can't be filled in.
    if (input) g.statuses.delete(actionHrid);
    else g.statuses.set(actionHrid, `Could not find the Fight box: enter ${fights.toLocaleString("en-US")} yourself.`);
    scheduleScan();
}

async function onClick(event) {
    const button = event.target.closest?.(".mwia-guide-box [data-guide-cart]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const actionHrid = button.closest(".mwia-guide-box").dataset.action;
    const label = (list) => list.map((i) => itemName(i.hrid)).join(", ");
    try {
        const outcome = await g.deps.addToCart(JSON.parse(button.dataset.guideCart));
        const parts = [];
        if (outcome.added.length) parts.push(`added ${label(outcome.added)}`);
        if (outcome.updated.length) parts.push(`topped up ${label(outcome.updated)}`);
        if (outcome.present.length) parts.push(`${label(outcome.present)} already in the cart`);
        if (outcome.failed.length) parts.push(`could not add ${label(outcome.failed)}`);
        g.statuses.set(actionHrid, "Cart: " + parts.join("; ") + ".");
    } catch (error) {
        g.statuses.set(actionHrid, error.message);
    }
    scheduleScan();
}
