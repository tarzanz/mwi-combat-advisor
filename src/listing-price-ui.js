// Price buttons in the game's Sell Listing and Buy Listing windows: match the
// best offer, stop in front of the next wall in the order book, or the best
// price that sells (buys) within 1, 8 or 24 hours – with a line on where your
// price stands.
// The player still posts the listing with the game's own button.

import { getClientData, itemName, loadClientData } from "./game-data.js";
import { orderBookAt, state } from "./game-state.js";
import { esc, parseCoins, shortCoins } from "./format.js";
import { setReactInput, visible } from "./game-nav.js";
import { showTip } from "./touch.js";
import { PREDICTION_MS, notePrediction } from "./order-log.js";
import { historyVersion, priceSummary, recentHours, versusUsual } from "./price-history.js";
import { CONFIDENCE, FILLED, listingPrices, standing } from "./listing-price.js";
import { buyLimit } from "./buy-limits.js";

// The listing window: the game's modal around the marketplace's price inputs.
const MODAL = '[class*="Modal_modalContainer"],[class*="MarketplacePanel_modalContent"]';
const HEADER = '[class*="MarketplacePanel_header"]';
const PRICE_INPUTS = '[class*="MarketplacePanel_priceInputs"]';
const BEST = '[class*="MarketplacePanel_bestPrice"]';
const SCAN_MS = 300;
const BOOK_OLD_MS = 10 * 60 * 1000;

const LABELS = { match: "Match", wall: "Wall", bid: "Bid" };
const label = (s) => (s.kind === "horizon" ? `<${s.horizon}h` : LABELS[s.kind]);

// clicked: the last price button used, { key: side|item|level, kind } – it goes with the order to the Pi.
// note: a line from Sell all · 8 h price (setListingNote).
const l = { win: null, scanTimer: null, loading: null, loadError: null, applying: false, cache: { key: null, prices: null }, clicked: null, note: null };

// How far under the lowest ask the best bid is: "−8%".
export const offText = (bid) => `−${Math.round(-bid.off * 100)}%`;
// A slow price's time: how long all of it takes – or, when the trading would do but others would
// likely undercut it, the chance that it goes in time.
export const slowText = (s) => (s.why === "bid" && !(s.hoursAll >= s.horizon) ? `${Math.round(s.chance * 100)}%` : s.hoursAll ? `≈${hoursText(s.hoursAll)}` : "slow");

const num = (n) => Math.round(n).toLocaleString("en-US");
// The last number in a text ("Best Sell Offer: 1 096" -> 1096), or null.
const numberIn = (text) => {
    const found = String(text).match(/\d[\d\s,.]*[kmb]?/gi);
    return found ? parseCoins(found[found.length - 1].trim()) : null;
};
const tick = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

export function startListingPrices(win) {
    l.win = win;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-listprice"))) return; // our own re-render
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    document.addEventListener("input", (event) => {
        if (event.target.closest?.(MODAL)) scheduleScan();
    }, true);
}

const POST = /^post (sell|buy) listing$/i;
// For a note in the window when it can't be read (the script's version shows the update arrived).
const VERSION = typeof GM_info !== "undefined" ? GM_info.script?.version || "" : "";

// Every listing window on screen: the modal around a price box or a "Post … Listing" button.
function listingModals() {
    const found = new Set();
    const anchors = [...document.querySelectorAll(PRICE_INPUTS), ...[...document.querySelectorAll("button")].filter((b) => POST.test(b.textContent.trim()))];
    for (const anchor of anchors) {
        if (!visible(anchor)) continue;
        let modal = anchor.closest(MODAL);
        // No modal class we know: the nearest box around both the price and the Post button.
        for (let el = anchor.parentElement; !modal && el && el !== document.body; el = el.parentElement) {
            if ([...el.querySelectorAll("button")].some((b) => POST.test(b.textContent.trim())) && el.querySelector("input")) modal = el;
        }
        if (modal) found.add(modal);
    }
    return [...found];
}

function scheduleScan() {
    if (l.scanTimer) return;
    l.scanTimer = setTimeout(() => {
        l.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] listing prices", error);
        }
    }, SCAN_MS);
}

// The listing window's item, side and controls; null for any other window (Buy Now, Sell Now …),
// { error } when it is a listing window that can't be read.
function readModal(modal) {
    const header = modal.querySelector(HEADER)?.textContent || "";
    const post = [...modal.querySelectorAll("button")].map((b) => POST.exec(b.textContent.trim())).find(Boolean);
    const said = /sell listing|sell order/i.test(header) ? "sell" : /buy listing|buy order/i.test(header) ? "buy" : null;
    const side = said || (post ? post[1].toLowerCase() : null);
    if (!side) return null;
    const inputs = modal.querySelector(PRICE_INPUTS);
    if (!inputs) return { error: `no price box found (inputs: ${modal.querySelectorAll("input").length})` };
    // The price shows between the game's −/+ (an input, or just text that only −/+ change).
    const input = inputs.querySelector("input");
    // The item: the first icon that is an item (not the coin or the close button).
    const items = getClientData()?.itemDetailMap || {};
    const hrid = [...modal.querySelectorAll("svg use")]
        .map((use) => "/items/" + (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#").pop())
        .find((candidate) => items[candidate] && candidate !== "/items/coin");
    if (!hrid) return { error: `no item icon found (icons: ${[...modal.querySelectorAll("svg use")].map((use) => (use.getAttribute("href") || use.getAttribute("xlink:href") || "?").split("/").pop()).join(", ") || "none"})` };
    const text = modal.textContent || "";
    // "98800 – 121K": the game shortens large prices. The text runs on into the
    // next label ("121KPrice (Best…"), so a suffix is a k, m or b not followed by
    // a lowercase letter (not the M of "Max"). Case matters here: no i flag.
    const SUFFIX = "(?:[kKmMbB](?![a-z]))?";
    const range = new RegExp(`[Tt]radable [Rr]ange:\\s*(\\d[\\d\\s,.]*${SUFFIX})\\s*[–-]\\s*(\\d[\\d\\s,.]*${SUFFIX})`).exec(text);
    const min = range ? parseCoins(range[1]) : null;
    const max = range ? parseCoins(range[2]) : null;
    // Equipment has an Enhancement Level box: the first input after that label.
    const level = inputAfter(modal, /^enhancement level$/i);
    // How many: the box after "Quantity (You Have: …)".
    const quantity = inputAfter(modal, /^quantity\b/i);
    return {
        side,
        hrid,
        level: level ? Number(level.value) || 0 : 0,
        quantity: Math.max(1, (quantity && numberIn(quantity.value)) || 1),
        inputs,
        input,
        best: numberIn(modal.querySelector(BEST)?.textContent || ""),
        // A range that reads upside down was misread: left out (the order book's is used).
        range: min !== null && max !== null && min <= max ? { min, max, rounded: /[kmb]/i.test(range[1] + range[2]) } : null,
    };
}

// The first input after a label (a text-only element) matching pattern.
function inputAfter(modal, pattern) {
    const label = [...modal.querySelectorAll("*")].find((el) => !el.children.length && pattern.test(el.textContent.trim()));
    return label && [...modal.querySelectorAll("input")].find((el) => label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
}

function ownListings(hrid, side, level = 0) {
    return (state.character?.myMarketListings || [])
        .filter((listing) => listing.itemHrid === hrid && (listing.enhancementLevel || 0) === level && !!listing.isSell === (side === "sell"))
        .map((listing) => ({ price: Number(listing.price) || 0, quantity: Math.max(0, (listing.orderQuantity || 0) - (listing.filledQuantity || 0)) }));
}

function context(modal) {
    const m = readModal(modal);
    if (!m || m.error) return m;
    const book = orderBookAt(m.hrid, m.level);
    // The range the window shows, else the one the game sent with the order book
    // (which wins over a shortened "121K", as it holds the exact limits).
    const range = (m.range?.rounded && book?.range) || m.range || book?.range || null;
    const own = ownListings(m.hrid, m.side, m.level);
    const ownOther = ownListings(m.hrid, m.side === "sell" ? "buy" : "sell", m.level);
    // The horizons go through a week of hours: worked out again only when something they rest on changes.
    const key = JSON.stringify([m.side, m.hrid, m.level, m.quantity, m.best, range, book?.at, own, ownOther, historyVersion()]);
    if (l.cache.key !== key) {
        l.cache = { key, prices: listingPrices({ side: m.side, book, own, ownOther, best: m.best, range, summary: priceSummary(m.hrid, m.level), hours: recentHours(m.hrid, m.level), quantity: m.quantity }) };
    }
    return { ...m, book, range, ...l.cache.prices, limit: m.side === "buy" && m.level === 0 ? profitLimit(m.hrid, range, book) : null };
}

// Buying a skilling job's material: the most it may cost with the job's last
// action still making its margin (see buy-limits.js), within the tradable range.
// listed: others' asks at or under it now – bought at once; the rest waits as a buy order.
function profitLimit(hrid, range, book) {
    const limit = buyLimit(hrid);
    if (!limit) return null;
    let price = Math.floor(limit.price);
    let capped = null;
    if (range && price > range.max) [price, capped] = [range.max, "max"];
    const under = !!range && price < range.min;
    const listed = book ? book.asks.filter((o) => o.price <= price).reduce((sum, o) => sum + o.quantity, 0) : null;
    return { ...limit, price: under ? null : price, exact: limit.price, capped, under, listed };
}

function scan() {
    const modals = listingModals();
    // The item names come from the game data, which may not be loaded yet after a reload.
    if (modals.length && !getClientData() && !l.loadError) {
        l.loading ||= loadClientData(l.win)
            .then(scheduleScan, (error) => {
                l.loadError = String(error?.message || error);
                scheduleScan();
            })
            .finally(() => (l.loading = null));
        return;
    }
    // −/+ change the price's text without adding nodes: look again while a window is open.
    if (modals.length) setTimeout(scheduleScan, 700);
    for (const modal of modals) {
        let c;
        try {
            c = getClientData() ? context(modal) : { error: `no game data (${l.loadError})` };
        } catch (error) {
            c = { error: String(error?.message || error) };
        }
        let box = modal.querySelector(".mwia-listprice");
        if (!c) {
            box?.remove();
            continue;
        }
        if (!box) {
            box = document.createElement("div");
            box.className = "mwia-listprice";
            const inputs = modal.querySelector(PRICE_INPUTS);
            const post = [...modal.querySelectorAll("button")].find((b) => POST.test(b.textContent.trim()));
            if (inputs) inputs.insertAdjacentElement("afterend", box);
            else if (post) post.insertAdjacentElement("beforebegin", box);
            else modal.appendChild(box);
        }
        if (!c.error) notePrediction(prediction(c));
        const html = c.error ? `<div class="mwia-listprice-info">MWI Advisor ${esc(VERSION)} can't read this window: ${esc(c.error)}. A screenshot of this helps.</div>` : boxHtml(c);
        if (box.dataset.html !== html) {
            box.dataset.html = html;
            box.innerHTML = html;
        }
    }
}

function boxHtml(c) {
    const sell = c.side === "sell";
    const buttons = c.suggestions.map((s, i) => {
        const shown = s.price === null ? "—" : s.kind === "wall" || s.under ? `${sell ? "<" : ">"} ${shortCoins(s.price)}` : shortCoins(s.price);
        // Too many for the horizon: first in line, with about how long all of it takes.
        const slow = s.slow ? `<small class="mwia-slow">${slowText(s)}</small>` : s.kind === "bid" ? `<small class="mwia-slow">${offText(s)}</small>` : "";
        return `<button type="button" data-listprice="${i}"${s.price === null ? ' class="mwia-off"' : ""} title="${esc(titleFor(s, c))}"><b>${label(s)}</b><small>${shown}</small>${slow}</button>`;
    });
    return `${noteHtml(c)}${limitHtml(c)}${buttons.length ? `<div class="mwia-listprice-buttons">${buttons.join("")}</div>` : ""}<div class="mwia-listprice-info">${infoHtml(c)}</div>${whyHtml(c)}`;
}

// ⓘ after a tap on a price: what it rests on, in short (the whole of it is in the button's title).
function whyHtml(c) {
    if (l.clicked?.key !== `${c.side}|${c.hrid}|${c.level}` || l.clicked.via) return "";
    const kind = l.clicked.kind;
    const text = kind === "profit" ? c.limit && limitTitle(c.limit, c) : c.suggestions.filter((s) => s.price !== null && (s.kind === "horizon" ? `<${s.horizon}h` : s.kind) === kind).map((s) => shortWhy(s, c))[0];
    return text ? `<span class="mwia-listprice-why" role="button" aria-label="Why this price" data-why="${esc(text)}">ⓘ</span>` : "";
}

function shortWhy(s, c) {
    if (s.kind !== "horizon") return titleFor(s, c);
    const sell = c.side === "sell";
    const rate = c.taken ? ` ${sell ? "Buyers take" : "Sellers fill"} about ${num(c.taken.perHour)} an hour.` : "";
    if (s.slow) return `<${s.horizon}h: no price is sure enough, so first in line.${s.hoursAll ? ` All ${num(c.quantity)} take about ${hoursText(s.hoursAll)}.` : ""}${rate}`;
    return `<${s.horizon}h: ${sell ? "sold" : "bought"} in time in ${Math.round(s.chance * 100)}% of the past week's ${s.horizon} h stretches.${rate}`;
}

function limitHtml(c) {
    const t = c.limit;
    if (!t) return "";
    const margin = `${Math.round(t.margin * 100)}%`;
    const shown = t.price === null ? "—" : `≤ ${shortCoins(t.price)}`;
    return `<button type="button" class="mwia-listprice-limit${t.price === null ? " mwia-off" : ""}" data-listprice="limit" title="${esc(limitTitle(t, c))}"><b>🧭 Profit ${shown}</b><small>keeps ${margin} on ${esc(t.job)}</small></button>`;
}

function limitTitle(t, c) {
    const margin = `${Math.round(t.margin * 100)}%`;
    if (t.price === null) return `${t.job} needs ${itemName(c.hrid)} at ${num(t.exact)} or less to keep a ${margin} margin – under the tradable range (from ${num(c.range.min)}). Nothing can be bought at a profit now.`;
    const cap = t.capped ? ` The tradable range stops at ${num(t.price)}, under the ${num(t.exact)} the margin allows.` : "";
    const now = t.listed === null ? `Open ${itemName(c.hrid)} on the market to see how many are listed under it.` : t.listed > 0 ? `${num(t.listed)} listed at or under it now are bought at once, the cheapest first; the rest waits as a buy order at this price.` : `Nobody lists it that cheap now: the order waits for sellers.`;
    return `The most ${itemName(c.hrid)} may cost with the last action of ${t.job} still making ${margin} (the other materials at their lowest ask).${cap} ${now} Worked out with the Skilling tab's prices ${Math.max(0, Math.round((Date.now() - t.at) / 60000))} min ago.`;
}

function titleFor(s, c) {
    const sell = c.side === "sell";
    const cap = s.capped ? ` (the tradable range's ${s.capped})` : "";
    if (s.kind === "match") return `The best ${sell ? "sell" : "buy"} offer now: ${num(s.price)}${cap}.`;
    if (s.kind === "wall") return `One step ${sell ? "under" : "over"} ${num(s.wall.quantity)} at ${num(s.price)}, the first level with a fifth of all ${sell ? "listed" : "bid"}; ${num(s.wall.ahead)} lie in front of it.`;
    if (s.kind === "bid") return `Sell to the buy orders now: the best bid, ${num(s.price)}, ${offText(s)} against the lowest ask.${s.instant > 0 ? ` ${num(s.instant)} of ${num(c.quantity)} go at once${s.instant < c.quantity ? ", the rest is first in line" : ""}.` : ""}`;
    return horizonTitle(s, c);
}

// What the buttons say, for an order placed from this window (see order-log.js).
function prediction(c) {
    const key = `${c.side}|${c.hrid}|${c.level}`;
    // model 2: the horizons from the week's moves laid on today's offer (v0.95);
    // 3: 8 and 24 h go down to the best bid only when it is close to the ask (v0.173).
    const button = (s) => (s.kind === "horizon" ? { h: s.horizon, price: s.price, under: !!s.under, chance: s.chance ?? null, windows: s.windows ?? null, need: s.need ?? null, why: s.why ?? null, slow: !!s.slow, instant: s.instant ?? null, model: 3 } : { kind: s.kind, price: s.price });
    return {
        side: c.side,
        item: c.hrid,
        level: c.level,
        quantity: c.quantity,
        best: c.best,
        othersBest: c.book ? (c.levels[0]?.price ?? null) : null,
        bookAt: c.book?.at ?? null,
        takenPerHour: c.taken?.perHour ?? null,
        usual: c.usual,
        buttons: c.suggestions.map(button),
        clicked: l.clicked?.key === key && Date.now() - l.clicked.at < PREDICTION_MS ? l.clicked.kind : null,
        via: l.clicked?.key === key && Date.now() - l.clicked.at < PREDICTION_MS ? l.clicked.via : null,
    };
}

// "14 h", "2.5 d".
const hoursText = (h) => (h >= 48 ? `${(h / 24).toFixed(h >= 240 ? 0 : 1)} d` : `${h >= 10 ? Math.round(h) : h.toFixed(1)} h`);

// What a horizon button rests on, or why it has no price.
function horizonTitle(s, c) {
    const sell = c.side === "sell";
    const goes = sell ? "sells" : "is bought";
    const pct = (share) => `${Math.round(share * 100)}%`;
    const pace = c.taken && Math.abs(c.taken.scale - 1) >= 0.1 ? ` (lately ${num(c.taken.recent)} an hour – ${c.taken.scale > 1 ? "busier" : "quieter"} than over the week)` : "";
    const rate = c.taken ? `${sell ? "Buyers take" : "Sellers fill"} about ${num(c.taken.perHour)} an hour from ${sell ? "sell" : "buy"} listings${pace}.` : "How many trade an hour isn't known yet, so the quantity isn't counted.";
    const how = `Worked out from how the best ${sell ? "ask" : "bid"} moved in the week's stretches of ${s.horizon} h, laid on today's (the last two days count most), never ${sell ? "under the best bid" : "over the best ask"}.`;
    if (s.price === null) {
        if (s.why === "history") return `Needs more hourly prices: ${s.windows} of the 12 stretches of ${s.horizon} h it looks back on so far.`;
        return `No price ${goes} within ${s.horizon} h often enough.`;
    }
    const instant = s.instant > 0 ? ` ${num(s.instant)} go at once to the ${sell ? "buy" : "sell"} orders at ${num(s.price)} (at your price).` : "";
    if (s.slow) {
        const all = s.hoursAll ? ` All ${num(c.quantity)} take about ${hoursText(s.hoursAll)} first in line at the recent pace.` : "";
        const why = s.why === "bid" ? `Only the best bid (${num(s.bid.price)}, ${offText(s.bid)}) is ${pct(CONFIDENCE)} sure within ${s.horizon} h, and that is a lot to give away; this price made it in ${pct(s.chance)} of the past stretches` : s.why === "quantity" ? `${num(c.quantity)} is more than ${sell ? "buyers take" : "sellers fill"} in ${s.horizon} h at any price` : `No price ${goes} ${pct(FILLED)} of it within ${s.horizon} h in ${pct(CONFIDENCE)} of the stretches`;
        return `${why}: first in line, one step ${sell ? "under" : "over"} the best offer (${num(s.price)}).${instant}${all} ${rate} ${how}`;
    }
    const where = s.under ? `One step ${sell ? "under" : "over"} the best offer (${num(s.price)}): first in line now.` : `At ${num(s.price)}.`;
    return `${where}${instant} A ${pct(CONFIDENCE)} chance that ${pct(FILLED)} of ${num(c.quantity)} ${goes} within ${s.horizon} h – it did in ${pct(s.chance)} of ${s.windows} past stretches of ${s.horizon} h, the newest counting most. ${rate} ${how}`;
}

// Where the price in the box stands: what is offered in front of it, and against the usual price.
function infoHtml(c) {
    const sell = c.side === "sell";
    const price = priceIn(c);
    const parts = [];
    if (price > 0 && c.book) {
        const { better, same } = standing(price, c.levels, c.side);
        parts.push(`${num(better)} ${sell ? "listed cheaper" : "bid higher"}${same ? `, ${num(same)} at ${num(price)}` : ""}`);
        const age = Date.now() - c.book.at;
        if (age > BOOK_OLD_MS) parts.push(`order book ${Math.round(age / 60000)} min old`);
        // The book's best offer should be the one the window shows; if not, it is old or not this +level's.
        const top = (sell ? c.book.asks : c.book.bids)[0]?.price;
        if (c.best > 0 && top > 0 && top !== c.best) parts.push(`the order book's best (${num(top)}) isn't the window's – open ${esc(itemName(c.hrid))}${c.level ? ` +${c.level}` : ""} on the market again`);
    } else if (!c.book) parts.push(`open ${esc(itemName(c.hrid))}${c.level ? ` +${c.level}` : ""} on the market for the order book`);
    if (c.move !== null && Math.abs(c.move) >= 0.02) parts.push(`${sell ? "ask" : "bid"} ${c.move > 0 ? "↑" : "↓"}${Math.abs(Math.round(c.move * 100))}% in 24 h`);
    const vs = price > 0 ? versusUsual(price, c.usual) : null;
    if (vs) parts.push(`${vs.diff >= 0 ? "+" : "−"}${Math.abs(Math.round(vs.diff * 100))}% vs usual ${sell ? "ask" : "bid"} (${num(c.usual)})`);
    else if (!c.usual) parts.push(`usual price after 12 h of prices${c.hours ? ` (${c.hours} so far)` : ""}`);
    return parts.join(" · ");
}

// The price in the window now.
function priceIn(c) {
    if (c.input) return numberIn(c.input.value);
    const text = [...c.inputs.childNodes].filter((node) => node.nodeName !== "BUTTON").map((node) => node.textContent).join(" ");
    return numberIn(text);
}

// A line at the top of the box from another part of the script (Sell all · 8 h price), for one item:
// { hrid, level, html, warn }, or null to clear it.
export function setListingNote(note) {
    l.note = note && { ...note, at: Date.now() };
    scheduleScan();
}

function noteHtml(c) {
    const n = l.note;
    if (!n || n.hrid !== c.hrid || n.level !== c.level || Date.now() - n.at > 10 * 60 * 1000) return "";
    return `<div class="mwia-listprice-note${n.warn ? " mwia-warn" : ""}">${n.html}</div>`;
}

// The listing window open for an item and side, or null.
export function listingWindow(hrid, level = 0, side = "sell") {
    for (const modal of listingModals()) {
        const m = readModal(modal);
        if (m && !m.error && m.hrid === hrid && m.level === level && m.side === side) return modal;
    }
    return null;
}

// What a listing window's price buttons say now (null when it can't be read).
export function listingContext(modal) {
    if (!getClientData()) return null;
    const c = context(modal);
    return c && !c.error ? c : null;
}

// Puts a horizon's price in the window as its button would. The suggestion (price null: none), or null.
export async function fillHorizon(modal, horizon) {
    const c = listingContext(modal);
    const index = c ? c.suggestions.findIndex((s) => s.kind === "horizon" && s.horizon === horizon) : -1;
    if (index < 0) return null;
    const s = c.suggestions[index];
    if (s.price !== null) await apply(modal, index, "sell-all");
    return s;
}

// One step under others' lowest ask – first in line (your own listings don't count) – or,
// with nobody else listing, at `alone`. Within the tradable range. Returns { price (in the
// window after), under (others' lowest, null: none), capped } or null when the window can't be read.
export async function fillUnderAsk(modal, alone = null) {
    const c = listingContext(modal);
    if (!c || c.side !== "sell") return null;
    const others = c.book ? (c.levels[0]?.price ?? null) : c.best > 0 ? c.best : null;
    const target = others ?? (alone > 0 ? Math.round(alone) : null);
    if (target === null) return { price: priceIn(c), under: null, capped: null };
    const range = c.range;
    const capped = range && target - 1 <= range.min ? "min" : range && target > range.max ? "max" : null;
    await apply(modal, null, "oneoff", () => ({ kind: others !== null ? "under" : "oneoff", price: target, capped, step: others !== null ? -1 : 0 }));
    const after = listingContext(modal);
    return { price: after ? priceIn(after) : null, under: others, capped };
}

function controls(c) {
    const buttons = [...c.inputs.querySelectorAll("button")];
    const by = (pattern) => buttons.find((b) => pattern.test(b.textContent.trim()));
    return { minus: by(/^[-−]$/), plus: by(/^\+$/), min: by(/^min$/i), max: by(/^max$/i) };
}

const MAX_STEPS = 400;

// Clicks one of the game's buttons and waits for the price to show it; the new price, or null if it didn't move.
async function press(c, button) {
    const before = priceIn(c);
    button.click();
    for (let i = 0; i < 10; i++) {
        await tick();
        const now = priceIn(c);
        if (now !== before) return now;
    }
    return null;
}

// Steps the price with the game's own −/+ (the game knows which prices are
// valid) to the highest valid price at or under target, or – up: true – the
// lowest at or over it.
async function stepTo(c, b, target, up = false) {
    let price = priceIn(c);
    for (let i = 0; i < MAX_STEPS && price !== null; i++) {
        if (price === target) return price;
        if (price < target) {
            const next = await press(c, b.plus);
            if (next === null) return price;
            if (next > target) return up ? next : press(c, b.minus).then((back) => back ?? next);
            price = next;
        } else {
            const next = await press(c, b.minus);
            if (next === null) return price;
            if (next < target) return up ? press(c, b.plus).then((back) => back ?? next) : next;
            price = next;
        }
    }
    return price;
}

// Puts a suggestion in the price box: Min/Max at the tradable range's ends,
// otherwise the game's −/+ step by step (or typed in, where the box takes typing).
async function apply(modal, index, via = null, given = null) {
    const c = context(modal);
    const s = given ? given(c) : index === "limit" ? c?.limit && { kind: "profit", price: c.limit.price, capped: c.limit.capped, step: 0 } : c?.suggestions?.[index];
    if (!s || s.price === null || l.applying) return;
    l.clicked = { key: `${c.side}|${c.hrid}|${c.level}`, kind: s.kind === "horizon" ? `<${s.horizon}h` : s.kind, at: Date.now(), via };
    l.applying = true;
    try {
        const b = controls(c);
        if (s.capped === "max" && b.max) await press(c, b.max);
        else if (s.capped === "min" && b.min) await press(c, b.min);
        else if (b.plus && b.minus) {
            const target = Math.round(s.price);
            if (c.input) {
                setReactInput(c.input, target);
                await tick();
            }
            // Wall and "one step past": one step past the price; the rest: the valid price nearest under it.
            const reached = await stepTo(c, b, target, s.step > 0);
            if (s.step && reached === target) await press(c, s.step < 0 ? b.minus : b.plus);
        } else if (c.input) setReactInput(c.input, Math.round(s.price));
    } finally {
        l.applying = false;
    }
    scheduleScan();
}

// A price from the 🛒 cart into a Buy Listing window (within its tradable range).
export function setBuyListingPrice(modal, price) {
    return apply(modal, null, "cart", (c) => {
        if (!c || c.error || c.side !== "buy" || !(price > 0)) return null;
        const range = c.range;
        const capped = range && price >= range.max ? "max" : range && price <= range.min ? "min" : null;
        return { kind: "cart", price: Math.round(price), capped, step: 0 };
    });
}

function onClick(event) {
    const why = event.target.closest?.(".mwia-listprice-why");
    if (why) {
        event.preventDefault();
        event.stopPropagation();
        showTip(why.closest(".mwia-listprice"), why.dataset.why, { above: true });
        return;
    }
    const button = event.target.closest?.(".mwia-listprice [data-listprice]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    // A tap fills in the price and nothing more: a text over the window hid its Post button. What the price
    // rests on is behind the ⓘ. Only a button without a price says at once why.
    if (button.classList.contains("mwia-off")) showTip(button.closest(".mwia-listprice"), button.title, { above: true });
    const index = button.dataset.listprice;
    apply(listingModals().find((modal) => modal.contains(button)), index === "limit" ? index : Number(index));
}
