// An item's icon as the game draws it: from the game's own sprite, whose address (it changes with the
// game's releases) is read off an item icon somewhere on the page.

import { getClientData } from "./game-data.js";
import { esc } from "./format.js";

let sprite = null;

function findSprite() {
    const items = getClientData()?.itemDetailMap;
    if (!items) return null;
    for (const use of document.querySelectorAll("svg use")) {
        const [file, id] = (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#");
        if (/item/i.test(file) && items[`/items/${id}`]) return file;
    }
    return null;
}

// The icon with a class of its own; other when no item icon is on the page yet.
export function itemIcon(hrid, className = "mwia-item-icon", other = "") {
    sprite ||= findSprite();
    return sprite ? `<svg class="${className}" aria-hidden="true"><use href="${esc(`${sprite}#${hrid.split("/").pop()}`)}"></use></svg>` : other;
}
