// "Sell all · 8 h price" in an item's menu (the one with View Marketplace): one
// tap opens the item on the marketplace, a new sell listing, the quantity at
// Max and the price at the listing window's <8h price (listing-price.js) –
// the player checks it and taps the game's own Post Sell Listing.
//
// The game marks a message sent within 100 ms of a script's click as
// automated unless a real click came just before it: View Marketplace (which
// asks the server for the order book) is clicked in the same real tap as this
// button, so it goes out as the player's own. New Sell Listing, Max and the
// price's −/+ only change the window, and Post is left to the player.
//
// The same steps serve 💎 One-offs' 💰 List (startListing): its item on the
// marketplace, a sell listing for the job's count, priced by the caller.

import { getClientData, itemName, loadClientData } from "./game-data.js";
import { orderBookAt } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { openMarketplace, setReactInput, visible } from "./game-nav.js";
import { fillHorizon, listingContext, listingWindow, offText, setListingNote } from "./listing-price-ui.js";

export const HORIZON = 8;
export const LABEL = "🧭 Sell all · 8 h price";
const MENU = '[class*="Item_actionMenu"]';
const SELECTED = '[class*="Item_item"][class*="Item_selected"]';
const CURRENT_ITEM = '[class*="MarketplacePanel_currentItem"]';
const QUANTITY_INPUTS = '[class*="MarketplacePanel_quantityInputs"]';
const VIEW = /^view marketplace$/i;
const NEW_SELL = /^\+?\s*new sell listing$/i;
const STEP_MS = 150;
// Each stage gives up after this long; the order book is waited for up to BOOK_MS.
const STAGE_MS = 8000;
const BOOK_MS = 4000;

const q = { win: null, run: null, scanTimer: null };

const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();
const buttons = (root) => [...root.querySelectorAll("button")];
const byText = (root, pattern) => buttons(root).find((b) => pattern.test(clean(b.textContent)) && visible(b));
const iconItem = (el) =>
    [...(el?.querySelectorAll("svg use") || [])]
        .map((use) => "/items/" + (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#").pop())
        .find((hrid) => getClientData()?.itemDetailMap?.[hrid] && hrid !== "/items/coin") || null;

export function startQuickSell(win) {
    q.win = win;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-quicksell"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
}

function scheduleScan() {
    if (q.scanTimer) return;
    q.scanTimer = setTimeout(() => {
        q.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] sell all", error);
        }
    }, 100);
}

// The item a menu belongs to: the selected item's icon and +level, checked against the menu's name.
export function menuItem(menu) {
    const name = clean(menu.querySelector('[class*="Item_name"]')?.textContent);
    const levelText = clean(menu.querySelector('[class*="Item_enhancementLevel"]')?.textContent);
    const level = Number(levelText.replace(/\D/g, "")) || 0;
    const items = getClientData()?.itemDetailMap || {};
    const selected = [...document.querySelectorAll(SELECTED)].filter(visible);
    for (const el of selected) {
        const hrid = iconItem(el);
        if (hrid && (!name || itemName(hrid) === name)) return { hrid, level, name: name || itemName(hrid) };
    }
    // No selected item seen: by the name alone.
    const hrid = Object.keys(items).find((key) => itemName(key) === name);
    return hrid ? { hrid, level, name } : null;
}

// Every open item menu with View Marketplace gets the button, just under it.
function scan() {
    for (const menu of document.querySelectorAll(MENU)) {
        if (menu.querySelector(".mwia-quicksell")) continue;
        const view = byText(menu, VIEW);
        if (!view) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = `${view.className} mwia-quicksell`;
        button.textContent = LABEL;
        button.title = "Opens the item on the marketplace with a new sell listing for all you have, priced to sell within 8 hours (the listing window's <8h price). You check it and tap Post Sell Listing.";
        view.insertAdjacentElement("afterend", button);
    }
}

function onClick(event) {
    const button = event.target.closest?.(".mwia-quicksell");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const menu = button.closest(MENU);
    if (!getClientData()) {
        loadClientData(q.win).catch(() => {});
    }
    const item = menu && getClientData() ? menuItem(menu) : null;
    const view = menu && byText(menu, VIEW);
    if (!item) {
        // Without the item the flow can't check it reached the right one: just the marketplace.
        view?.click();
        return;
    }
    const run = newRun({ ...item, label: "Sell all", quantity: null, fill: sellAllFill });
    // In this real tap: the game's own View Marketplace (it closes the menu too).
    if (view) view.click();
    else openMarketplace(q.win, item.hrid, item.level);
    step(run);
}

function newRun(o) {
    const run = { ...o, started: Date.now(), stage: "market", stageAt: Date.now() };
    q.run = run;
    setListingNote(null);
    return run;
}

// Sell all's price: the window's <8h price. The line at the top when done.
async function sellAllFill(modal, fresh, c) {
    const s = await fillHorizon(modal, HORIZON);
    return { html: noteFor(s, listingContext(modal) || c, fresh) };
}

// From a tap elsewhere (💎 One-offs' 💰 List): the item on the marketplace (opened
// in this tap, so the order book request is the player's), a new sell listing,
// quantity (null: Max) and the price fill(modal, fresh, context) puts in – it
// returns the window's line { html, warn }. False when the marketplace couldn't be opened.
export function startListing({ hrid, level = 0, quantity = null, label = "List", fill }) {
    if (!openMarketplace(q.win, hrid, level)) return false;
    step(newRun({ hrid, level, name: itemName(hrid), label, quantity, fill }));
    return true;
}

function finish(run, html, warn = false) {
    if (q.run !== run) return;
    q.run = null;
    setListingNote({ hrid: run.hrid, level: run.level, html, warn });
}

// Where the run is, looked at every STEP_MS until it is done or a stage takes too long.
async function step(run) {
    if (q.run !== run) return;
    const late = Date.now() - run.stageAt > STAGE_MS;
    const next = (stage) => Object.assign(run, { stage, stageAt: Date.now() });
    try {
        if (run.stage === "market") {
            const modal = listingWindow(run.hrid, run.level, "sell");
            if (modal) next("quantity");
            else {
                const panel = [...document.querySelectorAll(CURRENT_ITEM)].find((el) => visible(el) && iconItem(el) === run.hrid);
                const button = panel && byText(panel.closest('[class*="MarketplacePanel_marketplacePanel"]') || document.body, NEW_SELL);
                if (button && !button.disabled) {
                    button.click();
                    next("quantity");
                } else if (late) {
                    const why = button?.disabled ? "the game doesn't allow a new sell listing now (listing limit?)" : "the marketplace didn't show the item's + New Sell Listing";
                    return finish(run, `${run.label}: ${esc(why)}.`, true);
                }
            }
        }
        if (run.stage === "quantity") {
            const modal = listingWindow(run.hrid, run.level, "sell");
            if (modal) {
                setQuantity(modal, run.quantity);
                next("price");
            } else if (late) return finish(run, `${run.label}: the sell listing window didn't open.`, true);
        }
        if (run.stage === "price") {
            const modal = listingWindow(run.hrid, run.level, "sell");
            if (!modal) return finish(run, `${run.label}: the sell listing window was closed.`, true);
            const book = orderBookAt(run.hrid, run.level);
            const fresh = book && book.at >= run.started - 1000;
            const c = listingContext(modal);
            // Wait for the order book the marketplace asked for (it says what others list now), but not for ever.
            if (c && (fresh || Date.now() - run.stageAt > BOOK_MS)) {
                const note = await run.fill(modal, fresh, c);
                return finish(run, note.html, !!note.warn);
            }
            if (late) return finish(run, `${run.label}: the listing window couldn't be read.`, true);
        }
    } catch (error) {
        return finish(run, `${run.label}: ${esc(String(error?.message || error))}`, true);
    }
    setTimeout(() => step(run), STEP_MS);
}

// The quantity: Max for all you have (null), else the count typed in its box – Max when the box can't be found.
function setQuantity(modal, quantity) {
    const box = modal.querySelector(QUANTITY_INPUTS);
    const label = [...modal.querySelectorAll("*")].find((el) => !el.children.length && /^quantity\b/i.test(clean(el.textContent)));
    const input = box?.querySelector("input") || (label && [...modal.querySelectorAll("input")].find((el) => label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
    const have = Number((/you have:\s*([\d,]+)/i.exec(label?.textContent || "") || [])[1]?.replace(/,/g, "")) || null;
    if (quantity > 0 && input && !(have !== null && quantity >= have)) return setReactInput(input, Math.floor(quantity));
    quantityMax(modal)?.click();
}

// The quantity's Max: in the quantity box, else the first Max after the "Quantity (…)" label – never the price's Max.
function quantityMax(modal) {
    const box = modal.querySelector(QUANTITY_INPUTS);
    if (box) return byText(box, /^max$/i) || null;
    const label = [...modal.querySelectorAll("*")].find((el) => !el.children.length && /^quantity\b/i.test(clean(el.textContent)));
    return label ? buttons(modal).find((b) => /^max$/i.test(clean(b.textContent)) && label.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) || null : null;
}

// The line at the top of the window when the run is done.
function noteFor(s, c, fresh) {
    const stale = fresh ? "" : " (without a fresh order book – check the best offer)";
    if (!s || s.price === null) {
        const why = s?.why === "history" ? "too few hourly prices for it yet" : "no 8 h price";
        return `Sell all ${esc(c.quantity.toLocaleString("en-US"))}: ${why} – the quantity is in, set the price yourself.`;
    }
    const price = `${s.under ? "one step under " : ""}${shortCoins(s.price)}`;
    const slow = s.bid ? ` – first in line, ${s.hoursAll >= HORIZON ? `about ${Math.round(s.hoursAll)} h for all` : `${Math.round(s.chance * 100)}% chance within 8 h`}; <b>Bid</b> sells now at ${shortCoins(s.bid.price)} (${offText(s.bid)})` : s.slow && s.hoursAll ? ` – more than goes in 8 h: first in line, about ${Math.round(s.hoursAll)} h for all` : "";
    return `Sell all ${esc(c.quantity.toLocaleString("en-US"))} at ${price}${slow}${stale}. Check and tap <b>Post Sell Listing</b>.`;
}
