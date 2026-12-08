// Dots on the inventory's items, halfway down the left edge, beside the icon
// (the corners are taken: the +level top left, MWITools' item level top right,
// the game's lock and favourite badges bottom left, the count bottom right):
// 🟢 green – gear one of your loadouts wears: keep it (lock it in the game's
//    item menu and the game won't let it be sold);
// 🟣 purple – an item of an alchemy chain (⛓ Run chain): to alchemise;
// 🟠 orange – what a chain makes: to sell.
// The item's menu (where View Marketplace is) says why, in a line of its own.

import { getClientData } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { visible } from "./game-nav.js";
import { menuItem } from "./quick-sell.js";
import { chainMarks, onChainChange } from "./alchemy-run-ui.js";
import { loadoutGear } from "./item-marks.js";

const GRID = '[class*="Inventory_itemGrid"]';
const TILE = '[class*="Item_item__"]';
const MENU = '[class*="Item_actionMenu"]';
const SELECTED = '[class*="Item_item"][class*="Item_selected"]';
const SCAN_MS = 250;

const D = { timer: null, marks: null };

function marks() {
    if (D.marks) return D.marks;
    const chain = chainMarks();
    D.marks = {
        gear: loadoutGear(state.character?.characterLoadoutMap, [...state.items.values()]),
        alchemy: new Set(chain.alchemy),
        sell: new Set(chain.sell),
    };
    return D.marks;
}

// The dots an item at a +level gets: [{ kind, text }].
export function dotsFor(itemHrid, level = 0) {
    const m = marks();
    const out = [];
    const names = m.gear.get(`${itemHrid}::${level}`);
    if (names) out.push({ kind: "keep", text: `🟢 Worn by your loadout${names.length > 1 ? "s" : ""} ${names.join(", ") || "(unnamed)"} – keep it.` });
    if (level === 0 && m.alchemy.has(itemHrid)) out.push({ kind: "alchemy", text: "🟣 Part of your ⛓ alchemy chain – to alchemise (the ⛓ panel queues it)." });
    if (level === 0 && m.sell.has(itemHrid)) out.push({ kind: "sell", text: "🟠 What your ⛓ alchemy chain makes – to sell (🧭 Sell all below)." });
    return out;
}

export const tileItem = (tile) => {
    for (const use of tile.querySelectorAll("svg use")) {
        const hrid = "/items/" + (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#").pop();
        if (getClientData()?.itemDetailMap?.[hrid]) return hrid;
    }
    return null;
};
export const tileLevel = (tile) => Number(String(tile.querySelector('[class*="Item_enhancementLevel"]')?.textContent || "").replace(/\D/g, "")) || 0;
const locked = (tile) => !!tile?.querySelector('[class*="Item_markBadges"] [alt="Locked"], [class*="Item_markBadges"] img[alt="Locked"]');

function scan() {
    D.timer = null;
    if (!getClientData()) return;
    for (const grid of document.querySelectorAll(GRID)) {
        for (const tile of grid.querySelectorAll(TILE)) {
            const hrid = tileItem(tile);
            const dots = hrid ? dotsFor(hrid, tileLevel(tile)) : [];
            const sig = dots.map((d) => d.kind).join(",");
            let box = tile.querySelector(":scope > .mwia-dots");
            if ((box?.dataset.sig || "") === sig) continue;
            if (!sig) {
                box?.remove();
                continue;
            }
            if (!box) {
                box = document.createElement("span");
                box.className = "mwia-dots";
                tile.appendChild(box);
            }
            box.dataset.sig = sig;
            box.innerHTML = dots.map((d) => `<i class="mwia-dot mwia-dot-${d.kind}"></i>`).join("");
            box.title = dots.map((d) => d.text).join("\n");
        }
    }
    // The item's menu says why.
    for (const menu of document.querySelectorAll(MENU)) {
        const item = menuItem(menu);
        const dots = item ? dotsFor(item.hrid, item.level) : [];
        const sig = item ? `${item.hrid}:${item.level}:${dots.map((d) => d.kind).join(",")}` : "";
        let line = menu.querySelector(".mwia-dot-why");
        if ((line?.dataset.sig || "") === sig && (sig === "" || line)) continue;
        if (!dots.length) {
            line?.remove();
            continue;
        }
        if (!line) {
            line = document.createElement("div");
            line.className = "mwia-dot-why";
            menu.appendChild(line);
        }
        line.dataset.sig = sig;
        const tile = [...document.querySelectorAll(SELECTED)].find(visible);
        const lockHint = dots.some((d) => d.kind === "keep") && !locked(tile) ? " Lock it (🔒 below) and the game won't let it be sold." : "";
        line.textContent = dots.map((d) => d.text).join(" ") + lockHint;
    }
}

function schedule(fresh = false) {
    if (fresh) D.marks = null;
    if (D.timer) return;
    D.timer = setTimeout(scan, SCAN_MS);
}

export function startItemDots() {
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-dots, .mwia-dot-why"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange((type) => {
        if (type === "init_character_data" || type === "loadouts_updated" || type === "items_updated") schedule(true);
    });
    onChainChange(() => schedule(true));
    schedule(true);
}

