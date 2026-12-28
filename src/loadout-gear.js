// 👕 The gear of a skill's loadout in the game's Loadouts panel, slot by slot (gearAdvice's sums,
// quick-wins.js): red where you own something better, yellow where something for sale pays back within
// the limit, and a box under the gear that says what. A tap on a red slot makes the piece glow in the
// game's picker. And the small button – shown only when there is something of yours to swap in – that
// opens the loadout. Nothing is changed here: the taps in the panel are the player's.

import { getClientData, itemName } from "./game-data.js";
import { esc, shortCoins } from "./format.js";
import { findActionPanel, openAction, openLoadout, setReactInput, visible } from "./game-nav.js";
import { hoursText, skillLabel } from "./skilling-ui.js";
import { slotOf } from "./quick-wins.js";

const LOCATION = "/item_locations/";
const MENU = '[class*="ItemSelector_menu"]';
const plus = (w) => `${itemName(w.itemHrid)}${w.enhancementLevel ? ` +${w.enhancementLevel}` : ""}`;
const letters = (text) => String(text || "").toLowerCase().replace(/[^a-z]/g, "");
const RENAMED = { necklace: "neck" }; // the game's empty slot says Necklace, its location is neck
const slotName = (slot) => {
    const text = slot.slice(LOCATION.length).replaceAll("_", " ");
    return text[0].toUpperCase() + text.slice(1);
};
// The item an element shows; for a slot's cell, not one in a picker open inside it.
const iconItem = (el) => {
    const menu = el.closest(MENU);
    const use = [...el.querySelectorAll("svg use")].find((u) => u.closest(MENU) === menu);
    const id = (use?.getAttribute("href") || use?.getAttribute("xlink:href") || "").split("#")[1];
    return id ? `/items/${id}` : null;
};

// The panel's gear slots: location -> its cell. A filled one is known by its item, an empty one by
// the name the game writes in it. A two-hander sits in the main hand's cell.
export function gearCells(panel, data) {
    const cells = new Map();
    const known = new Set(Object.keys(data.itemDetailMap).filter((hrid) => data.itemDetailMap[hrid].equipmentDetail).map((hrid) => slotOf(hrid, data)));
    const byName = new Map([...known].map((slot) => [letters(slot.slice(LOCATION.length)), slot]));
    for (const cell of panel.querySelector('[class*="LoadoutsPanel_playerModel"]')?.children || []) {
        const hrid = iconItem(cell);
        const text = letters(cell.textContent);
        const slot = hrid ? (data.itemDetailMap[hrid]?.equipmentDetail ? slotOf(hrid, data) : null) : byName.get(RENAMED[text] || text);
        if (!slot) continue;
        cells.set(slot, cell);
        if (slot === `${LOCATION}two_hand`) cells.set(`${LOCATION}main_hand`, cell);
        if (slot === `${LOCATION}main_hand`) cells.set(`${LOCATION}two_hand`, cell);
    }
    return cells;
}

const gainOf = (w) => `+${shortCoins(w.gain)}/day`;

// The marks: [{ el, value, title, want }] – want: the piece the picker should glow for (yours only).
export function gearMarks(cells, advice) {
    const marks = new Map(); // a cell once, a swap before a buy
    for (const [slot, { swap, buy }] of Object.entries(advice.slots)) {
        const el = cells.get(slot);
        if (!el || (marks.has(el) && !swap)) continue;
        const now = (swap || buy).replaces;
        const instead = now ? ` instead of ${plus(now)}` : "";
        const title = swap ? `You own better: ${plus(swap)}${instead}, worth ${gainOf(swap)} (MWI Advisor)` : `${plus(buy)}${instead} pays back in ${hoursText(buy.days * 24)} (MWI Advisor)`;
        marks.set(el, { el, value: swap ? "wrong" : "buy", title, want: swap ? { itemHrid: swap.itemHrid, enhancementLevel: swap.enhancementLevel } : null });
    }
    return [...marks.values()];
}

// The box under the gear: a line for each slot to change. missing: why there is no advice.
export function gearBoxHtml(name, advice, { running = false, missing = "", status = "" } = {}) {
    const wait = running ? ` <span class="mwia-guide-dim" title="Being worked out again">⏳</span>` : "";
    const say = status ? `<div class="mwia-guide-status">${esc(status)}</div>` : "";
    const head = (text) => `<div class="mwia-guide-head mwia-guide-line"><b>👕 ${text}</b>${wait}</div>`;
    if (!advice) return missing ? `<div class="mwia-guide-note mwia-guide-dim">👕 ${esc(missing)}</div>` : `<div class="mwia-guide-note mwia-guide-dim">👕 Checking the gear… ⏳</div>`;
    const slots = Object.entries(advice.slots);
    const who = (w) => (advice.shared && w.helps.length ? ` · ${w.helps.length > 2 ? `${esc(skillLabel(w.skill))} +${w.helps.length - 1} skills` : w.helps.map((h) => esc(skillLabel(h.skill))).join(", ")}` : "");
    const why = (w) => esc([...w.by.map((b) => `${skillLabel(b.skill)}: +${shortCoins(b.gain)}/day`), ...w.hurts.map((h) => `${skillLabel(h.skill)}: −${shortCoins(-h.gain)}/day`)].join("\n"));
    const swaps = slots.filter(([, s]) => s.swap).map(([slot, { swap }]) => `<li class="mwia-gear-swap" title="${why(swap)}">🔴 ${esc(slotName(slot))}: <b>${esc(plus(swap))}</b> <span>yours · ${gainOf(swap)}${who(swap)}</span></li>`);
    const buys = slots
        .filter(([, s]) => s.buy)
        .sort((a, b) => a[1].buy.days - b[1].buy.days)
        .map(([slot, { buy }]) => {
            const item = JSON.stringify([{ hrid: buy.itemHrid, quantity: 1, enhancementLevel: buy.enhancementLevel }]);
            return `<li class="mwia-gear-buy" title="${why(buy)}"><div>🟡 ${esc(slotName(slot))}: <b>${esc(plus(buy))}</b> <span>${shortCoins(buy.price)} · back in ${hoursText(buy.days * 24)}${who(buy)}</span></div><button class="mwia-guide-cart" data-gear-cart="${esc(item)}" title="Adds it to the 🛒 cart">🛒</button></li>`;
        });
    const what = [swaps.length ? `${swaps.length} to swap` : "", buys.length ? `${buys.length} worth buying` : ""].filter(Boolean).join(" · ");
    if (!what) return head(`✓ ${esc(name)}: best gear`) + say;
    return head(`${esc(name)}: ${what}`) + `<ul class="mwia-guide-list">${swaps.join("")}${buys.join("")}</ul>` + say;
}

// The piece to glow in the picker a red slot opened: the option with its icon, and its +level when
// there are several of it. { el } or null.
export function pickerOption(want, doc = document) {
    for (const menu of doc.querySelectorAll(MENU)) {
        if (!visible(menu)) continue;
        const same = [...menu.querySelectorAll('[class*="ItemSelector_itemContainer"]')].filter((el) => iconItem(el) === want.itemHrid);
        const level = (el) => Number(/\+(\d+)/.exec(el.textContent)?.[1] || 0);
        const el = same.find((o) => level(o) === want.enhancementLevel) || (same.length === 1 ? same[0] : null);
        if (el) return { el, title: `${plus(want)}: goes in this slot (MWI Advisor)` };
    }
    return null;
}

// ---------- the teas ----------

const TEAS = '[class*="LoadoutsPanel_consumables"]';

// The loadout's tea slots against the teas it should hold: [{ el, value, title, want }] – green the right
// ones, red a wrong one or an empty one that should hold a tea.
export function teaMarks(panel, advice) {
    const cells = [...(panel.querySelector(TEAS)?.children || [])].filter((el) => !/_label/.test(String(el.className)) && !el.closest('[class*="mwia"]') && !/require/i.test(el.textContent));
    const held = cells.map(iconItem);
    const missing = advice.teas.filter((hrid) => !held.includes(hrid));
    let empty = missing.length - held.filter((hrid) => hrid && !advice.teas.includes(hrid)).length;
    const names = missing.map(itemName).join(" or ");
    return cells.flatMap((el, i) => {
        const hrid = held[i];
        if (hrid && advice.teas.includes(hrid)) return [{ el, value: "right", title: `${itemName(hrid)}: right for ${advice.names.join(", ")} (MWI Advisor)`, want: null }];
        if (!hrid && empty-- <= 0) return [];
        return [{ el, value: "wrong", title: `${hrid ? `${itemName(hrid)}: not for ${advice.names.join(", ")}` : "Empty"} – ${missing.length ? `put in ${names}` : "take it out"} (MWI Advisor)`, want: { teas: missing } }];
    });
}

// Opened for its teas: they are at the bottom of the loadout, off a phone's screen.
export async function openForTeas(id) {
    if (!(await openLoadout(id))) return false;
    for (let i = 0; i < 20; i++) {
        const row = document.querySelector(TEAS);
        if (row && document.querySelector(".mwia-gear-tea")) {
            row.scrollIntoView({ block: "center" });
            return true;
        }
        await new Promise((r) => setTimeout(r, 100));
    }
    return true;
}

// In the picker a red tea slot opened: the teas missing glow, or Remove when nothing goes in.
export function teaOptions(want, doc = document) {
    for (const menu of doc.querySelectorAll(MENU)) {
        if (!visible(menu)) continue;
        if (!want.teas.length) {
            const el = menu.querySelector('[class*="ItemSelector_removeButton"]');
            return el ? [{ el, title: "Take it out (MWI Advisor)" }] : [];
        }
        return [...menu.querySelectorAll('[class*="ItemSelector_itemContainer"]')].filter((el) => want.teas.includes(iconItem(el))).map((el) => ({ el, title: `${itemName(iconItem(el))}: goes in (MWI Advisor)` }));
    }
    return [];
}

// The line for them. have(hrid): how many you have – the game's picker only lists teas you own.
export function teaHtml(advice, have) {
    const missing = advice.teas.filter((hrid) => !advice.current.includes(hrid));
    const extra = advice.current.filter((hrid) => !advice.teas.includes(hrid));
    const jobs = advice.names.length > 2 ? `${esc(advice.names[0])} +${advice.names.length - 1} jobs` : esc(advice.names.join(" + "));
    if (!missing.length && !extra.length) return `<div class="mwia-guide-head mwia-guide-line mwia-gear-tea"><b>🍵 ✓ Teas</b> <span>${jobs}</span></div>`;
    const buy = missing.filter((hrid) => !have(hrid));
    const cart = buy.length ? ` <button class="mwia-guide-cart" data-gear-cart="${esc(JSON.stringify(buy.map((hrid) => ({ hrid, quantity: 300 }))))}" title="You have none: 300 of each to the 🛒 cart (a day)">🛒</button>` : "";
    return `<div class="mwia-guide-head mwia-guide-line mwia-gear-tea"><b>🍵 Teas</b> <span>${jobs}</span>${cart}</div><ul class="mwia-guide-list">${missing.map((hrid) => `<li class="mwia-guide-add">➕ ${esc(itemName(hrid))}${have(hrid) ? "" : " <span>you have none</span>"}</li>`).join("")}${extra.map((hrid) => `<li class="mwia-guide-remove">➖ ${esc(itemName(hrid))}</li>`).join("")}</ul>`;
}

// ---------- back to the job ----------
// A loadout opened from an action window: a small way back to it, its count as it was.

const BACK_MS = 10 * 60 * 1000;
let from = null; // { actionHrid, count, at }
const jobOf = (hrid) => getClientData()?.actionDetailMap?.[hrid] || null;
export const backHtml = () => (from && Date.now() - from.at < BACK_MS && jobOf(from.actionHrid) ? `<button class="mwia-guide-cart mwia-gear-back" data-back-job="1">‹ ${esc(jobOf(from.actionHrid).name)}</button>` : "");

function leaving(button) {
    const actionHrid = button.closest(".mwia-guide-box")?.dataset.action;
    const action = jobOf(actionHrid);
    from = action ? { actionHrid, count: findActionPanel(action.name)?.input?.value ?? "", at: Date.now() } : null;
}

async function goBack() {
    const { actionHrid, count } = from;
    const action = jobOf(actionHrid);
    from = null;
    if (!(await openAction(window, action, getClientData()))) return;
    const input = findActionPanel(action.name)?.input;
    if (input && count && input.value !== count) setReactInput(input, count);
}

// ---------- the button ----------

export const swapText = (l) => `${l.name}: ${l.swaps} to swap`;

export const gearButton = (l) => `<button class="mwia-guide-cart mwia-gear-open" data-open-loadout="${esc(l.id)}" title="You own better gear than the ${esc(l.name)} loadout holds. Opens it, with what to swap in red.">👕 ${esc(swapText(l))} ›</button>`;

// ⚠ A loadout the game never puts on by itself (loadoutsNotDefault).
const forWhat = (l) => (l.skill ? skillLabel(l.skill) : "all skills");
export const defaultText = (l) => `${l.name} loadout isn't the default for ${forWhat(l)}`;
export const defaultButton = (l) => `<button class="mwia-guide-cart mwia-gear-open mwia-gear-default" data-open-loadout="${esc(l.id)}" title="The game doesn't pick it for ${esc(forWhat(l))} by itself, and the advisor doesn't count with it. Opens it: tick “Set as the default loadout”.">⚠️ ${esc(defaultText(l))} ›</button>`;
export const defaultNote = (l) => `<div class="mwia-guide-note mwia-guide-low">⚠️ Not the default for ${esc(forWhat(l))}: the game doesn't put it on by itself. Tick “Set as the default loadout”.</div>`;

// The game's tick box for it in the open loadout, or null.
export function defaultBox(panel) {
    const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
    const text = [...panel.querySelectorAll("*")].find((el) => /^set as the default loadout/i.test(own(el)) && !el.closest('[class*="mwia"]'));
    return text ? text.closest("label") || text : null;
}

// before(): hides the advisor's panel. A button that can't get there says where the loadout is.
export function startGearButtons({ before }) {
    document.addEventListener(
        "click",
        async (event) => {
            const back = event.target.closest?.("[data-back-job]");
            const button = back || event.target.closest?.("[data-open-loadout]");
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            if (back) return goBack();
            leaving(button);
            const text = button.textContent;
            const there = await (button.classList.contains("mwia-gear-teas") ? openForTeas : openLoadout)(button.dataset.openLoadout).catch(() => false);
            if (there) return before();
            button.textContent = "Open it under My Stuff → Loadouts";
            setTimeout(() => (button.textContent = text), 5000);
        },
        true,
    );
}
