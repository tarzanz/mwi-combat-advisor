// A row above the Marketplace's item grid: Role (All · Melee · Ranged · Magic · Tank · Skilling),
// Lv from–to and "Can wear" (every level it needs is yours), and how many it shows. Only gear and
// ability books are filtered (src/market-filter.js says which role they are for); the rest stays.
// The tiles are only hidden (the game's grid as it was); the choice is kept and synced via the Pi.

import { getClientData } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { tileItem } from "./item-dots.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { MARKET_ROLES, emptyMarketFilter, itemNeeds, filterActive, itemRoles, marketShows } from "./market-filter.js";

const GRID = '[class*="MarketplacePanel_marketItems"]';
const KEY = "mwia-market-filter";
const SCAN_MS = 250;
const LABEL = { "": "All", melee: "Melee", ranged: "Ranged", magic: "Magic", tank: "Tank", skilling: "Skilling" };

const M = { timer: null, bar: null, levels: null };

export function readMarketFilter() {
    try {
        const f = JSON.parse(localStorage.getItem(KEY) || "null");
        return f && typeof f === "object" ? { ...emptyMarketFilter(), ...f } : emptyMarketFilter();
    } catch {
        return emptyMarketFilter();
    }
}
function save(f) {
    try {
        if (filterActive(f)) localStorage.setItem(KEY, JSON.stringify(f));
        else localStorage.removeItem(KEY);
    } catch {
        // for this page
    }
    prefsChanged();
    schedule();
}

function levels() {
    if (M.levels) return M.levels;
    const out = {};
    for (const s of state.character?.characterSkills || []) out[s.skillHrid] = Number(s.level) || 0;
    M.levels = state.character ? out : null;
    return M.levels;
}

const visibleGrid = () => [...document.querySelectorAll(GRID)].find((g) => g.offsetParent !== null) || null;

function makeBar() {
    const bar = document.createElement("div");
    bar.className = "mwia-mkt-filter";
    bar.innerHTML =
        `<span class="mwia-mkt-roles">${["", ...MARKET_ROLES].map((r) => `<button type="button" data-mkt-role="${r}">${LABEL[r]}</button>`).join("")}</span>` +
        `<span class="mwia-mkt-lv">Lv <input type="number" inputmode="numeric" min="1" max="200" data-mkt="min" placeholder="1"> – <input type="number" inputmode="numeric" min="1" max="200" data-mkt="max" placeholder="200"></span>` +
        `<button type="button" data-mkt-wear title="Only what every level it needs is yours for">Can wear</button>` +
        `<span class="mwia-mkt-count"></span>`;
    bar.addEventListener("click", (event) => {
        const role = event.target.closest("[data-mkt-role]");
        const wear = event.target.closest("[data-mkt-wear]");
        if (!role && !wear) return;
        event.preventDefault();
        event.stopPropagation();
        const f = readMarketFilter();
        if (role) f.role = role.dataset.mktRole;
        if (wear) f.wearable = !f.wearable;
        save(f);
    });
    bar.addEventListener("input", (event) => {
        const which = event.target.dataset?.mkt;
        if (!which) return;
        const n = Math.round(Number(event.target.value));
        const f = readMarketFilter();
        f[which] = event.target.value !== "" && n > 0 ? n : null;
        save(f);
    });
    // The game's hotkeys and the Marketplace's own handlers keep out of our inputs.
    for (const type of ["keydown", "keyup", "keypress"]) bar.addEventListener(type, (event) => event.stopPropagation());
    return bar;
}

function showFilter(bar, f) {
    for (const b of bar.querySelectorAll("[data-mkt-role]")) b.classList.toggle("mwia-on", b.dataset.mktRole === (f.role || ""));
    bar.querySelector("[data-mkt-wear]").classList.toggle("mwia-on", !!f.wearable);
    for (const input of bar.querySelectorAll("[data-mkt]")) {
        if (document.activeElement === input) continue; // typing
        const v = f[input.dataset.mkt] ? String(f[input.dataset.mkt]) : "";
        if (input.value !== v) input.value = v;
    }
}

function scan() {
    M.timer = null;
    const grid = visibleGrid();
    const data = getClientData();
    if (!grid || !data) {
        if (M.bar && !M.bar.isConnected) M.bar = null;
        return;
    }
    const f = readMarketFilter();
    const lv = levels();
    let gear = 0;
    let shown = 0;
    for (const tile of grid.children) {
        if (tile.classList.contains("mwia-mkt-filter")) continue;
        const hrid = tileItem(tile);
        const detail = hrid ? data.itemDetailMap?.[hrid] : null;
        const filtered = !!itemRoles(detail);
        const show = !filtered || marketShows(detail, f, itemNeeds(detail), lv);
        if (filtered) {
            gear++;
            if (show) shown++;
        }
        const display = show ? "" : "none";
        if (tile.style.display !== display) tile.style.display = display;
    }
    // The row only over a grid with gear or books in it (not Resources, Consumables …).
    if (!gear) {
        M.bar?.remove();
        return;
    }
    M.bar ||= makeBar();
    if (M.bar.nextElementSibling !== grid) grid.insertAdjacentElement("beforebegin", M.bar);
    showFilter(M.bar, f);
    const count = M.bar.querySelector(".mwia-mkt-count");
    const text = filterActive(f) ? `${shown}/${gear}` : "";
    if (count.textContent !== text) count.textContent = text;
}

function schedule() {
    if (M.timer) return;
    M.timer = setTimeout(scan, SCAN_MS);
}

export function startMarketFilter() {
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-mkt-filter, .mwia-lvl"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange(() => {
        M.levels = null;
        schedule();
    });
    onPrefsApplied((what) => what.has("marketFilter") && schedule());
    schedule();
}
