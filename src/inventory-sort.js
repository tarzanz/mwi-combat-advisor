// The inventory sorted by what it's worth, like MWITools' "Sort items by": a
// row above the game's inventory (Bid · Ask · Off, and what all of it is worth),
// each stack's worth in its top left corner, each category's in its heading,
// and within a category the most worth first (favourites stay first). The
// game's own order is kept in the page: only the CSS order of the tiles changes,
// so the game re-renders as before and Off puts it all back.

import { getClientData, loadClientData, loadPrices, marketEntry, onPricesLoaded } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { shortCoins } from "./format.js";
import { tileItem, tileLevel } from "./item-dots.js";
import { SORT_MODES, inventoryCounts, inventoryWorth, sortRanks, unitWorth } from "./inventory-value.js";

const ROOT = 'div[class*="Inventory_items"]';
const GRID = '[class*="Inventory_itemGrid"]';
const CONTAINER = '[class*="Item_itemContainer"]';
const TILE = '[class*="Item_item__"]';
const HEADING = ':scope > [class*="Inventory_label"], :scope > button[class*="Inventory_categoryButton"]';
const MODE_KEY = "mwia-inv-sort";
const SCAN_MS = 250;
const PRICES_EVERY_MS = 60 * 1000;
const OURS = ".mwia-inv-sort, .mwia-inv-value, .mwia-inv-cat";

const S = { win: null, timer: null, pricesAt: 0, counts: null, loading: null };

const mode = () => {
    try {
        const m = localStorage.getItem(MODE_KEY);
        return SORT_MODES.includes(m) ? m : "bid";
    } catch {
        return "bid";
    }
};
function setMode(m) {
    try {
        localStorage.setItem(MODE_KEY, m);
    } catch {
        // not remembered
    }
    schedule();
}

const prices = () => {
    const data = getClientData();
    return { entryOf: (hrid, level) => marketEntry(hrid, level), vendorOf: (hrid) => data?.itemDetailMap?.[hrid]?.sellPrice || 0 };
};
const favorite = (container) => !!container.querySelector('[class*="Item_markBadges"] [alt*="avorit" i], [class*="Item_markBadges"] [alt*="avourit" i]');
const counts = () => (S.counts ||= inventoryCounts([...state.items.values()]));

function controls(root, m, total) {
    let bar = root.parentElement?.querySelector(":scope > .mwia-inv-sort");
    if (!bar) {
        bar = document.createElement("div");
        bar.className = "mwia-inv-sort";
        bar.innerHTML = `<span>Sort by worth:</span>${SORT_MODES.map((k) => `<button type="button" data-inv-sort="${k}">${{ bid: "Bid", ask: "Ask", off: "Off" }[k]}</button>`).join("")}<span class="mwia-inv-total"></span>`;
        bar.addEventListener("click", (event) => {
            const b = event.target.closest("[data-inv-sort]");
            if (b) setMode(b.dataset.invSort);
        });
        root.insertAdjacentElement("beforebegin", bar);
    }
    for (const b of bar.querySelectorAll("[data-inv-sort]")) b.classList.toggle("mwia-on", b.dataset.invSort === m);
    const text = m === "off" ? "" : `all ${shortCoins(total)} at the ${m}s`;
    const span = bar.querySelector(".mwia-inv-total");
    if (span.textContent !== text) span.textContent = text;
}

function setText(el, text) {
    if (el.textContent !== text) el.textContent = text;
}

function sortGrid(grid, m, p) {
    const rows = [];
    for (const container of grid.querySelectorAll(CONTAINER)) {
        const tile = container.querySelector(TILE) || container;
        const hrid = tileItem(container);
        const level = hrid ? tileLevel(container) : 0;
        const count = hrid ? counts().get(`${hrid}::${level}`) || 0 : 0;
        const value = hrid && m !== "off" ? unitWorth(hrid, level, m, p) * count : 0;
        rows.push({ container, tile, level, value, favorite: favorite(container) });
    }
    const ranks = m === "off" ? null : sortRanks(rows);
    let total = 0;
    rows.forEach((row, i) => {
        const order = ranks ? String(ranks[i]) : "";
        if (row.container.style.order !== order) row.container.style.order = order;
        let label = row.tile.querySelector(":scope > .mwia-inv-value");
        if (m === "off" || !(row.value >= 1)) {
            label?.remove();
            return;
        }
        total += row.value;
        if (!label) {
            if (!row.container.style.position) row.container.style.position = "relative";
            label = document.createElement("span");
            label.className = "mwia-inv-value";
            row.tile.appendChild(label);
        }
        // Under the +level (top left too), wherever the game draws it.
        const plus = row.level > 0 ? row.tile.querySelector('[class*="Item_enhancementLevel"]') : null;
        const top = plus ? `${Math.max(2, Math.round(plus.getBoundingClientRect().bottom - row.container.getBoundingClientRect().top))}px` : "";
        if (label.style.top !== top) label.style.top = top;
        setText(label, shortCoins(row.value));
    });
    const heading = grid.querySelector(HEADING);
    if (!heading) return;
    heading.style.order = m === "off" ? "" : String(Number.MIN_SAFE_INTEGER);
    let cat = heading.querySelector(":scope > .mwia-inv-cat");
    if (m === "off" || !(total >= 1)) {
        cat?.remove();
        return;
    }
    if (!cat) {
        cat = document.createElement("span");
        cat.className = "mwia-inv-cat";
        heading.appendChild(cat);
    }
    setText(cat, shortCoins(total));
}

function scan() {
    S.timer = null;
    const roots = document.querySelectorAll(ROOT);
    if (!roots.length) return;
    if (!getClientData()) {
        // The game data (names, vendor prices) once, then again.
        S.loading ||= loadClientData(S.win)
            .then(() => schedule())
            .catch(() => setTimeout(() => (S.loading = null), 5000));
        return;
    }
    const m = mode();
    if (m !== "off" && Date.now() - S.pricesAt > PRICES_EVERY_MS) {
        S.pricesAt = Date.now();
        loadPrices().catch(() => null); // cached for a while; a fresh load rescans
    }
    const p = prices();
    const total = m === "off" ? 0 : inventoryWorth(counts(), m, p);
    for (const root of roots) {
        controls(root, m, total);
        for (const grid of root.querySelectorAll(GRID)) sortGrid(grid, m, p);
    }
}

function schedule(fresh = false) {
    if (fresh) S.counts = null;
    if (S.timer) return;
    S.timer = setTimeout(scan, SCAN_MS);
}

export function startInventorySort(win) {
    S.win = win;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(OURS))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange(() => schedule(true)); // the counts again: items come in many messages
    onPricesLoaded(() => schedule());
    schedule(true);
}
