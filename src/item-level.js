// The level an item needs, in the bottom left corner of its icon everywhere
// in the game (inventory, market, equipment, loot …), as MWITools did: gear and
// tools their highest level requirement, ability books the level to learn
// them. Red when you don't have it yet – the item's menu then says which skill
// and how far you are (the badge lets taps through to the item).
// (The corners: the +level top left, the inventory's worth top right, the count
// bottom right; the game's lock and favourite badges bottom left – the level
// moves past them.)

import { getClientData, loadClientData } from "./game-data.js";
import { menuItem } from "./quick-sell.js";
import { onStateChange, state } from "./game-state.js";
import { tileItem } from "./item-dots.js";

const TILE = '[class*="Item_itemContainer"] [class*="Item_item__"]';
const BADGES = '[class*="Item_markBadges"]';
const MENU = '[class*="Item_actionMenu"]';
const SCAN_MS = 300;

const L = { win: null, timer: null, needs: new Map(), levels: null, loading: null };

// What an item needs: [{ skillHrid, level }] (gear: all of them; a book: its one), or null.
export function itemNeeds(detail) {
    const list = detail?.equipmentDetail?.levelRequirements || detail?.abilityBookDetail?.levelRequirements || null;
    const needs = (list || []).filter((r) => r && Number(r.level) > 0).map((r) => ({ skillHrid: r.skillHrid, level: Number(r.level) }));
    return needs.length ? needs : null;
}

// The badge: the highest level needed, and whether every requirement is met (levels: skillHrid -> level).
export function levelBadge(needs, levels) {
    if (!needs) return null;
    const top = Math.max(...needs.map((r) => r.level));
    const met = levels ? needs.every((r) => (levels[r.skillHrid] ?? 0) >= r.level) : true;
    return { text: String(top), met };
}
const skillName = (hrid) => {
    const s = String(hrid || "").split("/").pop();
    return s.charAt(0).toUpperCase() + s.slice(1);
};

function levels() {
    if (L.levels) return L.levels;
    const out = {};
    for (const s of state.character?.characterSkills || []) out[s.skillHrid] = Number(s.level) || 0;
    L.levels = state.character ? out : null;
    return L.levels;
}

function needsOf(hrid) {
    if (!L.needs.has(hrid)) L.needs.set(hrid, itemNeeds(getClientData()?.itemDetailMap?.[hrid]));
    return L.needs.get(hrid);
}

function scan() {
    L.timer = null;
    if (!getClientData()) {
        L.loading ||= loadClientData(L.win)
            .then(() => schedule())
            .catch(() => setTimeout(() => (L.loading = null), 5000));
        return;
    }
    const lv = levels();
    for (const tile of document.querySelectorAll(TILE)) {
        const hrid = tileItem(tile);
        const badge = hrid ? levelBadge(needsOf(hrid), lv) : null;
        let el = tile.querySelector(":scope > .mwia-lvl");
        if (!badge) {
            el?.remove();
            continue;
        }
        if (!el) {
            if (!tile.style.position) tile.style.position = "relative";
            el = document.createElement("span");
            el.className = "mwia-lvl";
            tile.appendChild(el);
        }
        if (el.textContent !== badge.text) el.textContent = badge.text;
        el.classList.toggle("mwia-lvl-short", !badge.met);
        // Past the game's lock / favourite badges.
        const marks = tile.querySelector(BADGES);
        const left = marks && marks.offsetWidth > 0 ? `${marks.offsetLeft + marks.offsetWidth + 1}px` : "";
        if (el.style.left !== left) el.style.left = left;
    }
    // The item's menu: what is missing, when something is.
    for (const menu of document.querySelectorAll(MENU)) {
        const item = menuItem(menu);
        const needs = item ? needsOf(item.hrid) : null;
        const short = needs && lv ? needs.filter((r) => (lv[r.skillHrid] ?? 0) < r.level) : [];
        const text = short.length ? `🔒 Needs ${short.map((r) => `${skillName(r.skillHrid)} ${r.level} – you have ${lv[r.skillHrid] ?? 0}`).join(", ")}` : "";
        let line = menu.querySelector(":scope > .mwia-lvl-why");
        if (!text) {
            line?.remove();
            continue;
        }
        if (!line) {
            line = document.createElement("div");
            line.className = "mwia-lvl-why";
            menu.appendChild(line);
        }
        if (line.textContent !== text) line.textContent = text;
    }
}

function schedule() {
    if (L.timer) return;
    L.timer = setTimeout(scan, SCAN_MS);
}

export function startItemLevels(win) {
    L.win = win;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-lvl, .mwia-lvl-why"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange(() => {
        L.levels = null; // a level up turns a red level ordinary
        schedule();
    });
    schedule();
}
