// A notice under the game's Equipment page: tools whose next tier your skill
// level now allows and that are worth it (more gold or XP a day, or a better
// one you own and don't wear), with the price, what they add a day and a cart
// button. One line until opened (kept), placed after the equipment grid – never
// inside it, where it took a row of the game's slot layout and pushed the slots
// out of sight –, and ✕ hides it until another tool turns up.

import { getClientData, itemName, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { visible } from "./game-nav.js";
import { LEVELING_SKILLS, SKILLING_SKILLS } from "./skilling.js";
import { ownedLevels, skillLoadout } from "./skilling-loadouts.js";
import { whoNow } from "./skilling-now.js";
import { skillingMarket, topActionHrid, topActionKey } from "./skilling-ui.js";
import { toolTiers } from "./skilling-upgrades.js";

const SCAN_MS = 400;
// The equipment grid holds at least this many item icons; walking up from
// "View Stats" stops at the first ancestor around them.
const GRID_ICONS = 8;

const OPEN_KEY = "mwia-tool-open";
const HIDDEN_KEY = "mwia-tool-hidden";

const t = { deps: null, scanTimer: null, loading: null, key: "", notices: [], status: "" };

const stored = (key) => {
    try {
        return localStorage.getItem(key) || "";
    } catch {
        return "";
    }
};
const store = (key, value) => {
    try {
        if (value) localStorage.setItem(key, value);
        else localStorage.removeItem(key);
    } catch {
        // not remembered
    }
};
// Worth a line: a better one you own, or more gold or XP a day.
const worthIt = (n) => n.owned || n.gainPerDay > 1 || (!(n.gainPerDay > 0) && n.xpPerDay > 1);
const signature = (list) => list.map((n) => n.itemHrid).sort().join(",");

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const skillLabel = (skill) => skill.charAt(0).toUpperCase() + skill.slice(1);

// deps: settings(), prepare() -> loads game data and prices, addToCart(items) -> the cart outcome.
export function startToolNotice(deps) {
    t.deps = deps;
    onStateChange(() => scheduleScan());
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-tool-box"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
}

function scheduleScan() {
    if (t.scanTimer) return;
    t.scanTimer = setTimeout(() => {
        t.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] tool notice", error);
        }
    }, SCAN_MS);
}

// The Equipment page: the container around its "View Stats" button and item slots.
function equipmentGrid() {
    const button = [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "View Stats" && visible(b));
    for (let node = button?.parentElement; node && node !== document.body; node = node.parentElement) {
        if (node.querySelectorAll("use").length >= GRID_ICONS) return node;
    }
    return null;
}

function notices() {
    const settings = t.deps.settings();
    const key = [state.updatedAt, pricesStamp(), topActionKey(settings)].join("|");
    if (t.key !== key) {
        const data = getClientData();
        // Each skill's tool in its loadout, whatever you wear now.
        const owned = ownedLevels(state.items, data);
        const equipped = {};
        t.loadouts = {};
        for (const skill of [...SKILLING_SKILLS, ...LEVELING_SKILLS]) {
            const setup = skillLoadout(skill, state.character, state.items, data, owned);
            const slot = `/item_locations/${skill}_tool`;
            if (setup.gear[slot]) equipped[slot] = setup.gear[slot];
            if (setup.loadout) t.loadouts[skill] = setup.name;
        }
        const who = whoNow();
        const market = skillingMarket(settings.skillingSellAt);
        t.notices = toolTiers(who, data, market, { equipped, owned, actionFor: (skill) => topActionHrid(settings, skill) }).filter(worthIt);
        t.key = key;
    }
    return t.notices;
}

function scan() {
    const grid = state.character ? equipmentGrid() : null;
    if (grid && (!getClientData() || !pricesStamp())) {
        t.loading ||= t.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] tool notice", error)).finally(() => (t.loading = null));
        return;
    }
    const all = grid ? notices() : [];
    // Hidden with ✕ until another tool turns up.
    const list = all.length && stored(HIDDEN_KEY) !== signature(all) ? all : [];
    document.querySelectorAll(".mwia-tool-box").forEach((box) => (box.previousElementSibling === grid && list.length) || box.remove());
    if (!grid || !list.length) return;
    let box = grid.nextElementSibling?.classList.contains("mwia-tool-box") ? grid.nextElementSibling : null;
    if (!box) {
        box = document.createElement("details");
        box.className = "mwia-tool-box";
        box.open = stored(OPEN_KEY) === "1";
        box.addEventListener("toggle", () => store(OPEN_KEY, box.open ? "1" : ""));
        grid.insertAdjacentElement("afterend", box);
    }
    const html = boxHtml(list);
    if (box.dataset.html !== html) {
        box.dataset.html = html;
        box.innerHTML = html;
    }
}

function cartButton(items, label) {
    return `<button class="mwia-guide-cart" data-tool-cart="${esc(JSON.stringify(items))}" title="Adds to the 🛒 cart: ${esc(items.map((i) => itemName(i.hrid)).join(", "))}">${label}</button>`;
}

function rowHtml(n) {
    const from = n.current ? `${esc(itemName(n.current.itemHrid))}${n.current.enhancementLevel ? ` +${n.current.enhancementLevel}` : ""} → ` : "";
    let worth = "";
    if (n.gainPerDay !== null) {
        if (n.gainPerDay > 1) worth = ` · <span class="mwia-ok">+${coins(n.gainPerDay)}/day</span>${n.paybackDays !== null && !n.owned ? `, pays back in ${n.paybackDays < 1 ? Math.max(1, Math.round(n.paybackDays * 24)) + " h" : Math.round(n.paybackDays * 10) / 10 + " days"}` : ""}`;
        else if (n.xpPerDay > 1) worth = ` · +${coins(n.xpPerDay)} XP/day`;
        else if (n.current) worth = ` · <span class="mwia-guide-low">not better than your ${esc(itemName(n.current.itemHrid))}${n.current.enhancementLevel ? ` +${n.current.enhancementLevel}` : ""}</span>`;
    }
    const price = n.owned ? (t.loadouts?.[n.skill] ? `you own it – put it in ${esc(t.loadouts[n.skill])}` : "in your inventory – equip it") : n.price === null ? "nobody sells it now" : coins(n.price);
    const cart = !n.owned && n.price !== null ? cartButton([{ hrid: n.itemHrid, quantity: 1 }], "🛒") : "";
    return `<li><span><b>${skillLabel(n.skill)}</b> <span class="mwia-dim">lvl ${n.skillLevel}</span>: ${from}<b>${esc(itemName(n.itemHrid))}</b> <span class="mwia-dim">(lvl ${n.level})</span> · ${price}${worth}</span>${cart}</li>`;
}

function boxHtml(list) {
    const buyable = list.filter((n) => !n.owned && n.price !== null);
    const gain = list.reduce((sum, n) => sum + (n.gainPerDay > 1 ? n.gainPerDay : 0), 0);
    return `<summary class="mwia-guide-head"><b>⬆ ${list.length} better tool${list.length > 1 ? "s" : ""}${gain > 0 ? ` · <span class="mwia-ok">+${coins(gain)}/day</span>` : ""}</b> <span>MWI Advisor <button class="mwia-link mwia-tool-hide" title="Hide until another tool turns up">✕</button></span></summary>
        <ul class="mwia-tool-list">${list.map(rowHtml).join("")}</ul>
        ${buyable.length > 1 ? cartButton(buyable.map((n) => ({ hrid: n.itemHrid, quantity: 1 })), `🛒 Add all ${buyable.length} (${coins(buyable.reduce((sum, n) => sum + n.price, 0))})`) : ""}
        ${t.status ? `<div class="mwia-guide-status">${esc(t.status)}</div>` : ""}
        <div class="mwia-guide-status">Gold a day on what you'd make now (the top of the skill's Skilling list), sold at the ${t.deps.settings().skillingSellAt === "bid" ? "bid" : "ask"}. Payback counts selling the tool again at the bid.</div>`;
}

async function onClick(event) {
    if (event.target.closest?.(".mwia-tool-box .mwia-tool-hide")) {
        event.preventDefault();
        event.stopPropagation();
        store(HIDDEN_KEY, signature(t.notices));
        scheduleScan();
        return;
    }
    const button = event.target.closest?.(".mwia-tool-box [data-tool-cart]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const names = (list) => list.map((i) => itemName(i.hrid)).join(", ");
    try {
        const outcome = await t.deps.addToCart(JSON.parse(button.dataset.toolCart));
        const parts = [];
        if (outcome.added.length) parts.push(`added ${names(outcome.added)}`);
        if (outcome.updated.length) parts.push(`topped up ${names(outcome.updated)}`);
        if (outcome.present.length) parts.push(`${names(outcome.present)} already in the cart`);
        if (outcome.failed.length) parts.push(`could not add ${names(outcome.failed)}`);
        t.status = "Cart: " + parts.join("; ") + ".";
    } catch (error) {
        t.status = error.message;
    }
    scheduleScan();
}
