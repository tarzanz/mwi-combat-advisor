// 🛒 The cart on screen (cart.js holds it). A 🛒 button you can drag anywhere
// (how many items wait on it) opens the list: what is left to buy, ~what it
// costs at the cheapest asks, the order you go through it in. Every 🛒 button
// of the advisor puts its items here.
//
// On the marketplace a bar at the bottom says which item is up: ◀ ▶ step
// through the cart, the middle opens the item. Its buy windows (Buy Now, Buy
// Listing) get the cart's quantity filled in – you check it and tap the game's
// own Buy / Post. What your buy orders fill comes off the cart; when an item
// is all bought the bar stays on it, green, and one tap opens the next one (a
// marketplace page is a request to the game, so it goes in your own tap).
//
// Kept in the browser per character, and shared with your other devices
// through the Pi when it takes it (pi-sync.js).

import { askPrice, getClientData, itemName, loadClientData, loadPrices } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { itemIcon } from "./item-icon.js";
import { openMarketplace, visible } from "./game-nav.js";
import { enableTapTips, makeDraggable } from "./touch.js";
import { addItems, cartCost, cartItems, cartKey, clearCart, emptyCart, mergeCarts, moveItem, noteFills, removeItem, setQuantity, stepFrom } from "./cart.js";
import { setBuyListingPrice } from "./listing-price-ui.js";

const STORE_PREFIX = "mwia-cart:";
const SEEN_PREFIX = "mwia-cart-seen:";
const ICON_POSITION_KEY = "mwia-cart-icon-pos";
const MARKET = '[class*="MarketplacePanel_marketplacePanel"]';
const CURRENT_ITEM = '[class*="MarketplacePanel_currentItem"]';
const MODAL = '[class*="Modal_modalContainer"],[class*="MarketplacePanel_modalContent"]';
const HEADER = '[class*="MarketplacePanel_header"]';
const PRICE_BOX = '[class*="MarketplacePanel_priceInputs"]';
const QUANTITY_INPUTS = '[class*="MarketplacePanel_quantityInputs"]';
const TILE = '[class*="Item_itemContainer"]';
const SCAN_MS = 150;
const RECENT_MS = 3600 * 1000;

const C = {
    win: null,
    cart: emptyCart(),
    seen: {},
    owner: null, // the character the cart in memory is for
    current: null, // the key the market bar is on
    open: false,
    notice: null,
    done: null, // { key, itemHrid, level } – all bought: the bar stays on it until you open the next one
    recent: [], // [{ key, quantity, at }] bought lately on this device
    clearAsk: 0,
    barHidden: false,
    root: null,
    icon: null,
    bar: null,
    barHtml: "",
    scanTimer: null,
    prefilled: new WeakMap(), // buy window -> the key it was filled for
    sync: { at: null, error: "", linked: false },
    listeners: new Set(),
};

const n = (value) => Math.round(value).toLocaleString("en-US");
const characterId = () => state.character?.character?.id ?? null;
const storeKey = (prefix) => prefix + (characterId() ?? "unknown");
const nameOf = (e) => `${itemName(e.itemHrid)}${e.level ? ` +${e.level}` : ""}`;
const entryOf = (key) => cartItems(C.cart).find((e) => e.key === key) || null;

function readJson(key, fallback) {
    try {
        return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
    } catch {
        return fallback;
    }
}

// The cart of the character now in the game (the first message tells which).
function ensureOwner() {
    const owner = characterId();
    if (owner === C.owner) return;
    // Something added before the game said who you are goes to the character.
    const early = C.owner === null && Object.keys(C.cart.items).length ? C.cart : null;
    C.owner = owner;
    C.cart = mergeCarts(readJson(storeKey(STORE_PREFIX), emptyCart()), early || emptyCart());
    C.seen = readJson(storeKey(SEEN_PREFIX), {});
    C.current = null;
    if (early) save();
}

function save(changed = true) {
    try {
        localStorage.setItem(storeKey(STORE_PREFIX), JSON.stringify(C.cart));
        localStorage.setItem(storeKey(SEEN_PREFIX), JSON.stringify(C.seen));
    } catch {
        // just not remembered over a reload
    }
    if (changed) C.listeners.forEach((l) => l());
}

// ----- for the rest of the advisor ------------------------------------------

export const cartAvailable = () => true;

// items: [{ hrid, quantity, enhancementLevel }] – topped up, not added twice.
export async function addToCart(_win, items) {
    ensureOwner();
    const outcome = addItems(C.cart, items);
    if (outcome.added.length || outcome.updated.length) save();
    render();
    loadPrices()
        .then(render)
        .catch(() => {});
    return outcome;
}

export const onCartChanged = (listener) => C.listeners.add(listener);

// For the Pi: the cart and the character it is for (null before the game said).
export function cartForPi() {
    ensureOwner();
    return characterId() === null ? null : { character: String(characterId()), cart: C.cart };
}

// What the Pi has, merged in (another device's changes).
export function cartFromPi(character, cart) {
    if (String(characterId()) !== String(character)) return;
    const before = JSON.stringify(C.cart);
    C.cart = mergeCarts(C.cart, cart);
    if (JSON.stringify(C.cart) !== before) {
        save(false);
        render();
    }
}

export function cartSyncStatus(status) {
    C.sync = { ...C.sync, ...status };
    if (C.open) render();
}

// ----- what your orders fill ----------------------------------------------------

function onGameMessage(type, data) {
    if (type === "init_character_data") {
        ensureOwner();
        const r = noteFills(C.cart, data.myMarketListings || [], C.seen, { full: true });
        C.seen = r.seen;
        save(false);
        render();
        return;
    }
    if (type !== "market_listings_updated") return;
    ensureOwner();
    const full = data.myMarketListings ?? data.marketListings;
    const before = cartItems(C.cart).map((e) => e.key);
    const r = noteFills(C.cart, Array.isArray(full) ? full : data.endMarketListings || [], C.seen, { full: Array.isArray(full) });
    C.seen = r.seen;
    if (!r.bought.length) return save(false);
    const now = Date.now();
    for (const b of r.bought) C.recent.unshift({ key: b.key, quantity: b.quantity, at: now });
    C.recent = C.recent.filter((x) => now - x.at < RECENT_MS).slice(0, 12);
    const done = r.bought.filter((b) => b.done);
    if (done.length && (!C.current || !entryOf(C.current))) {
        // The next item after the one bought, in the cart's order as it was – opened by the player's tap.
        const key = done.some((b) => b.key === C.current) ? C.current : done[0].key;
        const [itemHrid, level] = key.split("::");
        C.done = { key, itemHrid, level: Number(level) || 0 };
        const from = before.indexOf(key);
        const order = from < 0 ? before : [...before.slice(from + 1), ...before.slice(0, from)];
        C.current = order.find((k) => entryOf(k)) || null;
    }
    save();
    render();
}

// ----- the marketplace: the bar, the buy windows, the cart's items marked ------

// The item the marketplace shows now, or null.
function marketItem() {
    for (const el of document.querySelectorAll(CURRENT_ITEM)) {
        if (!visible(el)) continue;
        const hrid = iconItem(el);
        if (hrid) return hrid;
    }
    return null;
}

function iconItem(el) {
    const items = getClientData()?.itemDetailMap;
    if (!items) return null;
    for (const use of el.querySelectorAll("svg use")) {
        const hrid = "/items/" + (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#").pop();
        if (items[hrid] && hrid !== "/items/coin") return hrid;
    }
    return null;
}

const marketOpen = () => [...document.querySelectorAll(MARKET)].some(visible);

function inputAfter(modal, pattern) {
    const label = [...modal.querySelectorAll("*")].find((el) => !el.children.length && pattern.test(el.textContent.trim()));
    return label && [...modal.querySelectorAll("input")].find((el) => label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
}

// Sets an input as typing would (React reads the input event).
function typeInto(input, value) {
    const proto = input.ownerDocument.defaultView?.HTMLInputElement?.prototype || HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    if (setter) setter.call(input, String(value));
    else input.value = String(value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

// A buy window of an item in the cart: its quantity filled in once (what you type after stays).
function fillBuyWindows() {
    for (const modal of document.querySelectorAll(MODAL)) {
        if (!visible(modal)) continue;
        // Only the marketplace's own windows (its header says Buy Now, Buy Listing …).
        const head = modal.querySelector(HEADER)?.textContent || "";
        if (!/\bbuy\b|purchase/i.test(head) || /\bsell\b/i.test(head)) continue;
        const hrid = iconItem(modal);
        if (!hrid) continue;
        const levelInput = inputAfter(modal, /^enhancement level$/i);
        const level = levelInput ? Number(levelInput.value) || 0 : 0;
        const key = cartKey(hrid, level);
        const entry = entryOf(key);
        if (!entry || C.prefilled.get(modal) === key) continue;
        const input = modal.querySelector(`${QUANTITY_INPUTS} input`) || inputAfter(modal, /^quantity\b/i);
        if (!input) continue;
        C.prefilled.set(modal, key);
        C.current = key;
        typeInto(input, entry.quantity);
        // A price to buy at (a group's cheapest asks): into a Buy Listing's price box.
        const priced = entry.price > 0 && !!modal.querySelector(PRICE_BOX);
        if (priced) setBuyListingPrice(modal, entry.price).catch(() => null);
        let note = modal.querySelector(".mwia-cart-note");
        if (!note) {
            note = document.createElement("div");
            note.className = "mwia-cart-note";
            (modal.querySelector(HEADER) || modal.firstElementChild || modal).insertAdjacentElement("afterend", note);
        }
        // Buy Now takes whatever the asks are: said when there is a most to pay.
        const over = entry.price > 0 && !priced;
        note.classList.toggle("mwia-cart-note-max", over);
        note.textContent = over ? `🛒 The advisor's max is ${n(entry.price)} a unit – use + New Buy Listing at that price instead of Buy Now.` : priced ? `🛒 ${n(entry.quantity)} at ${n(entry.price)} from your cart filled in (cheaper asks are bought at theirs) – check it and tap the game's Post.` : `🛒 ${n(entry.quantity)} from your cart filled in – check it and tap the game's Buy.`;
        renderBar();
    }
}

// The cart's items marked in the marketplace's list.
function markTiles() {
    const want = new Set(cartItems(C.cart).map((e) => e.itemHrid));
    for (const market of document.querySelectorAll(MARKET)) {
        for (const tile of market.querySelectorAll(TILE)) {
            const hrid = tile.closest(MODAL) || tile.closest(CURRENT_ITEM) ? null : iconItem(tile);
            tile.classList.toggle("mwia-cart-target", !!hrid && want.has(hrid));
        }
    }
}

function scan() {
    C.scanTimer = null;
    if (!getClientData()) return;
    // The item on the marketplace is the one the bar is on, when it is in the cart.
    const shown = marketItem();
    if (shown) {
        const keys = cartItems(C.cart).filter((e) => e.itemHrid === shown).map((e) => e.key);
        if (keys.length && !keys.includes(C.current)) C.current = keys[0];
        if (C.done && shown !== C.done.itemHrid) C.done = null; // you went on yourself
    }
    fillBuyWindows();
    markTiles();
    renderBar();
}

function scheduleScan() {
    if (C.scanTimer) return;
    C.scanTimer = setTimeout(() => {
        try {
            scan();
        } catch (error) {
            C.scanTimer = null;
            console.warn("[MWI Advisor] cart", error);
        }
    }, SCAN_MS);
}

// Opens an item on the marketplace – in the player's tap.
function openItem(key) {
    const entry = entryOf(key);
    if (!entry) return;
    C.current = key;
    C.done = null;
    if (!openMarketplace(C.win, entry.itemHrid, entry.level)) setNotice("warn", `Could not open ${nameOf(entry)} on the marketplace – open it yourself.`);
    renderBar();
}

function renderBar() {
    if (!C.bar) return;
    const items = cartItems(C.cart);
    if (C.done && (entryOf(C.done.key) || !marketOpen())) C.done = null; // in the cart again, or the market closed
    const show = (items.length > 0 || !!C.done) && !C.barHidden && marketOpen();
    C.bar.classList.toggle("mwia-hidden", !show);
    if (!show) return;
    if (!entryOf(C.current)) C.current = items[0]?.key ?? null;
    if (C.done) return drawBar(doneHtml(items.length ? entryOf(C.current) : null), true);
    const e = entryOf(C.current);
    const at = items.findIndex((x) => x.key === C.current) + 1;
    const ask = askPrice(e.itemHrid, e.level);
    const shown = marketItem() === e.itemHrid;
    // The name gives way when it is tight; how many and the cost have a line of their own.
    const cost = e.price ? ` ${maxHtml(e, ask)}` : ask ? ` · ~${shortCoins(ask * e.quantity)}` : "";
    const label = `<span class="mwia-cart-bar-top"><span class="mwia-dim">${at}/${items.length}</span> <span class="mwia-cart-bar-name">${shown ? "" : "▶ "}${esc(itemName(e.itemHrid))}</span>${e.level ? ` <span>+${e.level}</span>` : ""}</span> <span class="mwia-cart-bar-qty"><b>${n(e.quantity)}</b> to buy${cost}</span>`;
    drawBar(`<button data-cartbar="prev" title="The item before">◀</button>
      <button data-cartbar="open" class="mwia-cart-bar-item" title="${shown ? "On the marketplace now – the buy window gets the quantity" : "Open it on the marketplace"}">${barIcon(e.itemHrid)}<span class="mwia-cart-bar-text">${label}</span></button>
      <button data-cartbar="next" title="The next item">▶</button>
      <button data-cartbar="hide" title="Hide the bar (the 🛒 button brings it back)">✕</button>`);
}

// The advisor's most to pay a unit: green while the lowest ask is under it, amber when it is over –
// either way by a Buy Listing at that price, not Buy Now.
const maxHtml = (e, ask) => `<span class="mwia-cart-max${ask && ask > e.price ? " mwia-cart-over" : ""}">max ${shortCoins(e.price)}</span>`;
const maxTitle = (e, ask) => `Pay at most ${n(e.price)} a unit: post a Buy Listing at that price – cheaper asks are bought at theirs, the rest waits. ${ask ? `The lowest ask is ${n(ask)} now${ask > e.price ? ", over it: Buy Now would cost too much" : ""}.` : "Nobody sells it now."}`;

const barIcon = (hrid) => itemIcon(hrid, "mwia-cart-bar-icon", `<span class="mwia-cart-bar-icon">🛒</span>`);

// All of an item bought: still that item, with a ✓, and the next one a tap away.
function doneHtml(next) {
    const d = C.done;
    const name = `✓ ${esc(itemName(d.itemHrid))}${d.level ? ` +${d.level}` : ""}`;
    return `<button data-cartbar="${next ? "open" : "hide"}" class="mwia-cart-bar-item" title="${next ? "Open the next item on the marketplace" : "Close"}">${barIcon(d.itemHrid)}<span class="mwia-cart-bar-text"><span class="mwia-cart-bar-name"><b>${name}</b></span> <span class="mwia-cart-bar-qty">all bought${next ? "" : " – the cart is done"}</span></span>${next ? `<span class="mwia-cart-bar-next">Next ${barIcon(next.itemHrid)} ▶</span>` : ""}</button>
      <button data-cartbar="hide" title="Hide the bar (the 🛒 button brings it back)">✕</button>`;
}

function drawBar(html, done = false) {
    C.bar.classList.toggle("mwia-cart-bar-flash", done);
    // Only when it says something new: the page changes all the time, and a redrawn icon flickers.
    if (html === C.barHtml) return;
    C.barHtml = html;
    C.bar.innerHTML = html;
}

function onBarClick(event) {
    const button = event.target.closest("[data-cartbar]");
    if (!button) return;
    const action = button.dataset.cartbar;
    if (action === "hide") {
        C.barHidden = true;
        return renderBar();
    }
    const key = action === "open" ? C.current : stepFrom(C.cart, C.current, action === "next" ? 1 : -1);
    openItem(key);
}

// ----- the panel ----------------------------------------------------------------

function setNotice(kind, text) {
    C.notice = text ? { kind, text } : null;
    render();
}

function render() {
    renderIcon();
    renderBar();
    if (!C.root) return;
    C.root.classList.toggle("mwia-hidden", !C.open);
    if (!C.open) return;
    const items = cartItems(C.cart);
    const cost = cartCost(C.cart, askPrice);
    const total = cost.priced ? `~${shortCoins(cost.total)}${cost.unpriced ? ` + ${cost.unpriced} without a price` : ""}` : "";
    let html = `<div class="mwia-train-head">
        <b>🛒 Cart</b> <span class="mwia-dim">${items.length ? `${n(items.length)} item${items.length > 1 ? "s" : ""}${total ? ` · ${total}` : ""}` : "empty"}</span>
        <button class="mwia-link" data-cart="close" title="Close">✕</button>
      </div>`;
    if (C.notice) html += `<div class="mwia-notice mwia-notice-${C.notice.kind}">${esc(C.notice.text)}</div>`;
    if (items.length) {
        const first = entryOf(C.current) || items[0];
        html += `<div class="mwia-train-buttons"><button class="mwia-cart-btn" data-cart="open" data-key="${esc(first.key)}" title="Opens it on the marketplace; the bar at the bottom takes you through the rest">▶ Buy ${esc(nameOf(first))} · ${n(first.quantity)}</button></div>`;
        html += `<ol class="mwia-cart-list">${items
            .map((e, i) => {
                const ask = askPrice(e.itemHrid, e.level);
                return `<li class="${e.key === C.current ? "mwia-cart-current" : ""}">
                  <button class="mwia-link mwia-cart-name" data-cart="open" data-key="${esc(e.key)}" title="Open it on the marketplace">${esc(nameOf(e))}</button>
                  <input class="mwia-cart-qty" data-cart-qty="${esc(e.key)}" type="number" inputmode="numeric" min="0" value="${e.quantity}" title="How many to buy (0 takes it out)">
                  <span class="mwia-dim mwia-cart-cost" title="${e.price ? maxTitle(e, ask) : ask ? `${shortCoins(ask)} each at the cheapest ask` : "Nobody sells it now"}">${e.price ? maxHtml(e, ask) : ask ? `~${shortCoins(ask * e.quantity)}` : "–"}</span>
                  <button class="mwia-link" data-cart="up" data-key="${esc(e.key)}" title="Earlier in the cart"${i ? "" : " disabled"}>▲</button>
                  <button class="mwia-link" data-cart="down" data-key="${esc(e.key)}" title="Later in the cart"${i < items.length - 1 ? "" : " disabled"}>▼</button>
                  <button class="mwia-link" data-cart="remove" data-key="${esc(e.key)}" title="Take it out">✕</button>
                </li>`;
            })
            .join("")}</ol>`;
        html += `<p><button class="mwia-link" data-cart="clear">${Date.now() - C.clearAsk < 5000 ? "Sure? Tap again to empty the cart" : "Empty the cart"}</button></p>`;
    } else html += `<p class="mwia-dim">Nothing to buy. The advisor's 🛒 buttons put items here.</p>`;
    const now = Date.now();
    const recent = C.recent.filter((x) => now - x.at < RECENT_MS);
    if (recent.length) html += `<p class="mwia-dim">Bought lately: ${recent.map((x) => `${esc(itemName(x.key.split("::")[0]))} ${n(x.quantity)}`).join(", ")}.</p>`;
    const sync = C.sync.linked ? (C.sync.error ? `Pi: ${esc(C.sync.error)}` : C.sync.at ? `Shared through your Pi (${new Date(C.sync.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}).` : "Shared through your Pi.") : "Kept in this browser (link it to your Pi to share it between devices).";
    html += `<p class="mwia-dim">On the marketplace the bar at the bottom steps through the cart; a buy window gets the quantity, you tap Buy. What your buy orders fill comes off the cart. ${sync}</p>`;
    C.root.innerHTML = html;
}

function renderIcon() {
    if (!C.icon) return;
    const count = cartItems(C.cart).length;
    C.icon.classList.toggle("mwia-hidden", !state.character);
    C.icon.querySelector(".mwia-loop-count").textContent = count ? n(count) : "";
    C.icon.querySelector(".mwia-loop-count").classList.toggle("mwia-hidden", !count);
    C.icon.title = count ? `🛒 Cart: ${n(count)} item${count > 1 ? "s" : ""} to buy` : "🛒 Cart: empty";
}

function onClick(event) {
    const button = event.target.closest("[data-cart]");
    if (!button) return;
    const action = button.dataset.cart;
    const key = button.dataset.key;
    if (action === "close") C.open = false;
    else if (action === "open") {
        C.open = false;
        C.barHidden = false;
        openItem(key);
    } else if (action === "up" || action === "down") {
        if (moveItem(C.cart, key, action === "up" ? -1 : 1)) save();
    } else if (action === "remove") {
        if (removeItem(C.cart, key)) save();
    } else if (action === "clear") {
        if (Date.now() - C.clearAsk < 5000) {
            clearCart(C.cart);
            C.clearAsk = 0;
            save();
        } else C.clearAsk = Date.now();
    }
    render();
}

function onQuantity(event) {
    const input = event.target.closest("[data-cart-qty]");
    if (!input) return;
    if (setQuantity(C.cart, input.dataset.cartQty, input.value)) save();
    render();
}

function toggle() {
    ensureOwner();
    C.open = !C.open;
    C.barHidden = false;
    C.notice = null;
    if (C.open && !getClientData()) loadClientData(C.win).then(render, () => {});
    if (C.open) loadPrices().then(render, () => {});
    if (C.open) C.listeners.forEach((l) => l("opened"));
    render();
}

export function mountCart(win) {
    C.win = win;
    C.root = document.createElement("div");
    C.root.className = "mwia-train mwia-cart-panel mwia-hidden";
    C.root.addEventListener("click", onClick);
    C.root.addEventListener("change", onQuantity);
    enableTapTips(C.root);
    document.body.appendChild(C.root);
    C.icon = document.createElement("button");
    C.icon.className = "mwia-launcher mwia-cart-icon mwia-hidden";
    C.icon.setAttribute("aria-label", "Shopping cart");
    C.icon.innerHTML = `🛒<span class="mwia-loop-count mwia-hidden"></span>`;
    C.icon.addEventListener("click", toggle);
    document.body.appendChild(C.icon);
    makeDraggable(C.icon, ICON_POSITION_KEY);
    C.bar = document.createElement("div");
    C.bar.className = "mwia-cart-bar mwia-hidden";
    C.bar.addEventListener("click", onBarClick);
    document.body.appendChild(C.bar);
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-cart-bar, .mwia-cart-panel, .mwia-cart-note"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange(onGameMessage);
    // The game may have said who you are before the page was ready.
    if (state.character) onGameMessage("init_character_data", state.character);
    render();
}
