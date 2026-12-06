// Your 🛒 carts, shared between your devices: one per character, merged entry
// by entry (the later change wins – src/cart.js, the same code as the
// userscript's), in data/cart.json. Small: a few hundred items at most.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { MAX_ITEMS, mergeCarts } from "../src/cart.js";

export const MAX_CART_BYTES = 256 * 1024;
const MAX_CHARACTERS = 20;

export function openCartStore(dataDir) {
    mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, "cart.json");
    let carts = {};
    try {
        carts = JSON.parse(readFileSync(file, "utf8")) || {};
    } catch {
        carts = {};
    }
    const write = () => {
        writeFileSync(file + ".tmp", JSON.stringify(carts));
        renameSync(file + ".tmp", file);
    };
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    return {
        get(character) {
            return { cart: validCharacter(character) ? carts[character] || { items: {} } : { items: {} } };
        },
        // A device's cart merged in: what both now hold.
        put(body) {
            const character = body?.character === undefined ? undefined : String(body.character);
            const items = body?.cart?.items;
            if (!validCharacter(character) || !items || typeof items !== "object" || Array.isArray(items) || Object.keys(items).length > MAX_ITEMS * 3) return { ok: false, error: "character and cart.items wanted" };
            if (!carts[character] && Object.keys(carts).length >= MAX_CHARACTERS) return { ok: false, error: "too many characters" };
            const merged = mergeCarts(carts[character], body.cart);
            const changed = JSON.stringify(merged) !== JSON.stringify(carts[character]);
            carts[character] = merged;
            if (changed) write();
            return { ok: true, changed, cart: merged };
        },
        status: () => ({ characters: Object.keys(carts).length }),
    };
}
