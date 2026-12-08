// ⛓ Run chain: a small panel that keeps the action queue filled with an
// alchemy chain (alchemy-run.js). ▶ opens Alchemy with the next item of the
// chain you have, its catalyst and no count (∞) – you tap the game's Add to
// queue. ⇅ puts your endless job (the reserve) back behind the chain's jobs:
// one move a tap, sent in that tap, as the game takes a message a script sends
// by itself for an automated one. When the chain has run dry it lists what to
// sell. It shrinks to a ⛓ icon with a red dot whenever there is something to
// do. Kept in the browser per character, over a reload.

import { getClientData, itemName, loadClientData } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc } from "./format.js";
import { ALCHEMY_KINDS } from "./alchemy.js";
import { findActionPanel, inventoryItemHash, moveQueuedAction, navDiagnostics, openAction, openAlchemy, openMarketplace, setUnlimitedCount } from "./game-nav.js";
import { findReserve, newRun, runMarks, runStatus } from "./alchemy-run.js";
import { enableTapTips, makeDraggable } from "./touch.js";
import { addToCart } from "./mwitools-cart.js";

const STORE_PREFIX = "mwia-achain:";
const LEFT_PREFIX = "mwia-achain-left:";
const MINIMIZED_KEY = "mwia-achain-min";
const ICON_POSITION_KEY = "mwia-achain-icon-pos";
const INVENTORY = "/item_locations/inventory";

const R = {
    win: null,
    root: null,
    icon: null,
    minimized: false,
    // While the game's window ▶ opened is in front: the panel is the ⛓ icon (it covers the item slot on a phone)
    // until the job is queued (the game's queue changes), the icon is tapped or AWAY_MS pass.
    awayAt: 0,
    awayTimer: null,
    run: null,
    left: null, // { alchemy: [], sell: [] } – what an ended run still marks while you have it
    notice: null,
    collapsed: false,
    listeners: new Set(),
};

const AWAY_MS = 2 * 60 * 1000;
const away = () => Date.now() < R.awayAt;
function stepAside() {
    R.awayAt = Date.now() + AWAY_MS;
    clearTimeout(R.awayTimer);
    R.awayTimer = setTimeout(render, AWAY_MS + 100);
}
function comeBack() {
    if (!R.awayAt) return;
    R.awayAt = 0;
    clearTimeout(R.awayTimer);
}
const n = (value) => Math.round(value).toLocaleString("en-US");
const characterId = () => state.character?.character?.id ?? null;
const key = (prefix) => prefix + (characterId() ?? "unknown");

function save() {
    try {
        if (R.run) localStorage.setItem(key(STORE_PREFIX), JSON.stringify(R.run));
        else localStorage.removeItem(key(STORE_PREFIX));
        if (R.left && (R.left.alchemy.length || R.left.sell.length)) localStorage.setItem(key(LEFT_PREFIX), JSON.stringify(R.left));
        else localStorage.removeItem(key(LEFT_PREFIX));
    } catch {
        // just not remembered over a reload
    }
}

function restore() {
    try {
        R.run = JSON.parse(localStorage.getItem(key(STORE_PREFIX)) || "null");
        R.left = JSON.parse(localStorage.getItem(key(LEFT_PREFIX)) || "null");
    } catch {
        R.run = null;
        R.left = null;
    }
}

export const heldAt = (hrid, level = 0) => {
    let sum = 0;
    for (const i of state.items.values()) if (i.itemHrid === hrid && i.itemLocationHrid === INVENTORY && (i.enhancementLevel || 0) === level) sum += i.count || 0;
    return sum;
};
const ownedHash = (hrid) => (hrid && characterId() !== null && heldAt(hrid) > 0 ? inventoryItemHash(characterId(), hrid, 0) : null);
const actions = () => state.character?.characterActions || [];
const cap = () => state.character?.characterInfo?.actionQueueCap || 0;
const status = () => runStatus(R.run, { actions: actions(), held: (h) => heldAt(h), cap: cap() });
const stepName = (s) => `${ALCHEMY_KINDS[s.kind].name} ${itemName(s.itemHrid)}`;
const actionName = (hrid) => getClientData()?.actionDetailMap?.[hrid]?.name || String(hrid || "").split("/").pop().replace(/_/g, " ");

// What the inventory's dots mark now: the running chain's items, and what an
// ended one left that you still have.
export function chainMarks() {
    const marks = runMarks(R.run);
    // One dot an item: the running chain says what it is; what ended chains left only where it says nothing,
    // and an item both to alchemise and to sell (two chains that disagreed) is to alchemise.
    const current = new Set([...marks.alchemy, ...marks.sell]);
    const keep = (list) => (list || []).filter((h) => heldAt(h) > 0 && !current.has(h));
    const alchemy = [...new Set([...marks.alchemy, ...keep(R.left?.alchemy)])];
    return { alchemy, sell: [...new Set([...marks.sell, ...keep(R.left?.sell)])].filter((h) => !alchemy.includes(h)) };
}
export const onChainChange = (listener) => R.listeners.add(listener);
const changed = () => R.listeners.forEach((l) => l());

function setMinimized(minimized) {
    R.minimized = minimized;
    try {
        localStorage.setItem(MINIMIZED_KEY, minimized ? "1" : "");
    } catch {
        // not remembered
    }
    render();
}

function setNotice(kind, text, diag = "") {
    R.notice = text ? { kind, text, diag } : null;
    render();
}

// Starts a run from the Skilling row's ⛓ Run chain spec and opens the first item to queue.
export function startChain(spec) {
    R.run = newRun(spec, actions());
    // What a run before left is part of this one now, or still marked as it was.
    const inRun = (h) => R.run.sold.includes(h) || R.run.steps.some((s) => s.itemHrid === h);
    if (R.left) R.left = { alchemy: R.left.alchemy.filter((h) => !inRun(h)), sell: R.left.sell.filter((h) => !inRun(h)) };
    R.notice = null;
    R.collapsed = false;
    setMinimized(false);
    save();
    render();
    changed();
    const st = status();
    if (st.phase === "queue") openStep(st.toQueue[0]);
}

function endChain() {
    if (!R.run) return;
    // What you still have of it stays marked (🟣 for the next batch, 🟠 to sell) until it is gone.
    const marks = runMarks(R.run);
    // The chain ending says last what its items are: an earlier chain's other mark on them goes.
    const mine = new Set([...marks.alchemy, ...marks.sell]);
    const before = (list) => (list || []).filter((h) => !mine.has(h));
    R.left = { alchemy: [...new Set([...before(R.left?.alchemy), ...marks.alchemy])], sell: [...new Set([...before(R.left?.sell), ...marks.sell])] };
    R.run = null;
    R.notice = null;
    save();
    render();
    changed();
}

// Alchemy with the item, its catalyst and no count; you tap Add to queue.
async function openStep(step) {
    if (!step) return;
    const hash = ownedHash(step.itemHrid);
    const catalyst = step.catalyst && heldAt(step.catalyst) > 0 ? { hash: ownedHash(step.catalyst) } : null;
    const tab = ALCHEMY_KINDS[step.kind].name;
    const opened = await openAlchemy(hash, tab, Infinity, catalyst);
    if (opened === "item") {
        R.notice = step.catalyst && !catalyst ? { kind: "info", text: `No ${itemName(step.catalyst)} left – it runs without one (lower odds). Buy more with the Skilling row's 🛒.` } : null;
        if (!/∞ set/.test(navDiagnostics())) R.notice = { kind: "info", text: "Set the count to ∞ before Add to queue.", diag: navDiagnostics() };
    } else if (opened === "partial") R.notice = { kind: "info", text: `Opened with ${itemName(step.itemHrid)}, but couldn't put ${itemName(step.catalyst)} in as the catalyst – do that in the game.`, diag: navDiagnostics() };
    else R.notice = { kind: "warn", text: `Could not open ${stepName(step)}. Open Alchemy yourself, pick ${itemName(step.itemHrid)}, set ∞ and Add to queue.`, diag: navDiagnostics() };
    // The window is open: out of its way (back once the job is queued). A message to read stays.
    if (opened === "item" && !/Set the count/.test(R.notice?.text || "")) stepAside();
    render();
}

// The reserve's window, set to ∞; you tap Add to queue.
async function openReserve() {
    const reserve = R.run?.reserve;
    if (!reserve) return;
    const data = getClientData() || (await loadClientData(R.win));
    const action = data.actionDetailMap?.[reserve.actionHrid];
    const opened = action && (await openAction(R.win, action, data));
    const panel = opened && findActionPanel(action.name);
    if (panel && setUnlimitedCount(panel)) R.notice = null;
    else if (opened) R.notice = { kind: "info", text: `Set the count to ∞ and tap Add to queue.` };
    else R.notice = { kind: "warn", text: `Could not open ${actionName(reserve.actionHrid)}. Queue it yourself without a count.`, diag: navDiagnostics() };
    if (panel && !R.notice) stepAside();
    render();
}

// One move, in this tap.
function orderQueue() {
    const move = status().move;
    if (!move) return;
    if (!moveQueuedAction(move)) setNotice("warn", "Could not move the job – move your endless job last in the game's queue yourself.", navDiagnostics());
    else setNotice(null, "");
}

function onGameMessage(type) {
    if (type === "init_character_data") {
        restore();
        render();
        changed();
        return;
    }
    // A job queued: back from the window, with the next step.
    if (type === "actions_updated") comeBack();
    if (type === "actions_updated" || type === "items_updated" || type === "character_info_updated") {
        if (R.run && !R.run.reserve) {
            // An endless job queued later becomes the reserve.
            const reserve = findReserve(R.run, actions());
            if (reserve) {
                R.run.reserve = reserve;
                save();
            }
        }
        if (R.run || R.left) {
            render();
            if (type === "items_updated") changed();
        }
    }
}

// ----- the panel -------------------------------------------------------------

function render() {
    if (!R.root) return;
    const run = R.run;
    const small = R.minimized || away();
    R.root.classList.toggle("mwia-hidden", !run || small);
    R.icon?.classList.toggle("mwia-hidden", !run || !small);
    if (!run) return;
    const st = status();
    const reserveName = run.reserve ? esc(actionName(run.reserve.actionHrid)) : null;
    if (R.icon) {
        R.icon.querySelector(".mwia-loop-count").textContent = st.phase === "done" ? "✓" : `${n(st.chainJobs)}`;
        R.icon.classList.toggle("mwia-has-alert", st.alert);
        R.icon.title = `⛓ ${run.title}: ${headline(st, reserveName)} – tap to open`;
    }
    const button = (action, text, title = "", extra = "") => `<button class="mwia-cart-btn" data-achain="${action}"${extra}${title ? ` title="${esc(title)}"` : ""}>${text}</button>`;
    let html = `<div class="mwia-train-head">
        <button class="mwia-link" data-achain="toggle" title="Show or hide the details">${R.collapsed ? "▸" : "▾"}</button>
        <b>⛓ ${esc(run.title)}</b>
        <button class="mwia-link" data-achain="minimize" title="Shrink to a ⛓ icon (a red dot on it when there is something to do)">➖</button>
        <button class="mwia-link" data-achain="end" title="End the chain (what you still have of it stays marked in the inventory)">✕</button>
      </div>
      <div class="mwia-train-now">${headline(st, reserveName)}</div>`;
    if (R.notice) html += `<div class="mwia-notice mwia-notice-${R.notice.kind}">${esc(R.notice.text)}${R.notice.diag ? `<div class="mwia-notice-diag">${esc(R.notice.diag)}</div>` : ""}</div>`;
    const buttons = [];
    if (st.toQueue.length) {
        const s = st.toQueue[0];
        buttons.push(button("open", `▶ ${esc(stepName(s))} ∞ <span class="mwia-dim">(${n(s.held)})</span>`, `Opens Alchemy with the ${n(s.held)} ${itemName(s.itemHrid)} you have${s.catalyst ? `, ${itemName(s.catalyst)}` : ""} and no count – tap the game's Add to queue`, ` data-item="${esc(s.itemHrid)}"`));
    }
    if (st.move) buttons.push(button("order", st.move.type === "front" ? `⇅ Start ${esc(itemName(st.move.itemHrid))} before ${reserveName}` : `⇅ Put ${reserveName} last`, "One move in the game's queue, in this tap: your endless job behind the chain's jobs"));
    if (st.phase === "reserve") buttons.push(button("reserve", `▶ ${reserveName} ∞`, "Opens your endless job without a count – tap the game's Add to queue"));
    if (buttons.length) html += `<div class="mwia-train-buttons">${buttons.join("")}</div>`;
    // The catalysts what you hold of the chain still uses – the books you had before it too.
    for (const c of st.catalysts) {
        if (!c.short && R.collapsed) continue;
        const cart = c.short ? ` <button class="mwia-cart-btn" data-achain="cart" data-item="${esc(c.itemHrid)}" data-count="${c.short}" title="Adds ${n(c.short)} ${esc(itemName(c.itemHrid))} to the 🛒 cart">🛒 ${n(c.short)}</button>` : "";
        html += `<div class="${c.short ? "mwia-notice mwia-notice-warn" : "mwia-dim"}">${esc(itemName(c.itemHrid))}: ${n(c.have)} · what you hold of the chain uses ~${n(c.need)}${c.short ? ` – ${n(c.short)} short (the jobs go on without, at lower odds)` : ""}${cart}</div>`;
    }
    if (!R.collapsed) {
        const order = [...st.steps].sort((a, b) => b.queued - a.queued || b.held - a.held);
        const rows = order.map((s) => {
            const mark = s.queued ? "✓ queued" : s.held > 0 ? (st.toQueue.includes(s) ? "▶ to queue" : "waits for a slot") : "⏳ none yet";
            const tap = !s.queued && s.held > 0 ? ` <button class="mwia-link" data-achain="open" data-item="${esc(s.itemHrid)}" title="Open it in Alchemy now">▶</button>` : "";
            return `<li>🟣 ${esc(stepName(s))} · ${n(s.held)} · <span class="mwia-dim">${mark}</span>${tap}</li>`;
        });
        html += `<ol class="mwia-plan">${rows.join("")}</ol>`;
        const sells = st.sold.filter((s) => s.held > 0).map((s) => `<li>🟠 ${esc(itemName(s.itemHrid))} · ${n(s.held)} <button class="mwia-link" data-achain="market" data-item="${esc(s.itemHrid)}" title="Open it on the marketplace (or 🧭 Sell all in its menu in the inventory)">🏪</button></li>`);
        html += sells.length ? `<p><b>To sell</b></p><ul class="mwia-plan">${sells.join("")}</ul>` : `<p class="mwia-dim">To sell (when they come): ${st.sold.map((s) => esc(itemName(s.itemHrid))).join(", ") || "–"}.</p>`;
        html += `<p class="mwia-dim">Queue ${n(cap() - st.free)}/${n(cap())}. Reserve: ${reserveName ? `${reserveName} (kept last)` : "none – queue an endless job last and it becomes the reserve"}. Every item is a job without a count: it runs until the item is used up – those the chain makes meanwhile, and those you had before it, too; the one you have most of is queued first. An item the chain hasn't made yet shows up after a minute or so. What is left when you end stays in the inventory (🟣) for the next batch.</p>`;
    }
    R.root.innerHTML = html;
}

function headline(st, reserveName) {
    const next = st.toQueue[0];
    switch (st.phase) {
        case "queue":
            return `${n(st.toQueue.length)} to queue now – ${esc(stepName(next))} first`;
        case "order":
            return `Put ${reserveName} behind the chain's jobs`;
        case "reserve":
            return `${reserveName} isn't in the queue – queue it last`;
        case "full":
            return `Queue full – ${n(st.ready.length)} waiting for a slot`;
        case "running":
            return `${n(st.chainJobs)} chain jobs in the queue${st.waiting.length ? ` · ${n(st.waiting.length)} items still to come` : ""}`;
        default:
            return st.toSell.length ? `Done – sell ${st.toSell.map((s) => esc(itemName(s.itemHrid))).join(", ")}` : "Done – nothing of the chain left";
    }
}

function onClick(event) {
    const button = event.target.closest("[data-achain]");
    if (!button || !R.run) return;
    const action = button.dataset.achain;
    if (action === "toggle") {
        R.collapsed = !R.collapsed;
        render();
    } else if (action === "minimize") setMinimized(true);
    else if (action === "end") endChain();
    else if (action === "open") openStep(R.run.steps.find((s) => s.itemHrid === button.dataset.item));
    else if (action === "order") orderQueue();
    else if (action === "reserve") openReserve();
    else if (action === "cart") {
        const item = { hrid: button.dataset.item, quantity: Number(button.dataset.count) || 0, enhancementLevel: 0 };
        if (!(item.quantity > 0)) return;
        addToCart(R.win, [item])
            .then((outcome) => setNotice(outcome.failed.length ? "warn" : "ok", outcome.failed.length ? "Couldn't add it to the 🛒 cart." : `Cart: ${n(item.quantity)} ${itemName(item.hrid)}.`))
            .catch((error) => setNotice("bad", error.message));
    } else if (action === "market") {
        if (!openMarketplace(R.win, button.dataset.item, 0)) setNotice("warn", "Could not open the marketplace – open it yourself.");
    }
}

export function mountAlchemyRun(win) {
    R.win = win;
    R.root = document.createElement("div");
    R.root.className = "mwia-train mwia-loop mwia-achain mwia-hidden";
    R.root.addEventListener("click", onClick);
    enableTapTips(R.root);
    document.body.appendChild(R.root);
    R.icon = document.createElement("button");
    R.icon.className = "mwia-launcher mwia-loop-icon mwia-achain-icon mwia-hidden";
    R.icon.setAttribute("aria-label", "Alchemy chain");
    R.icon.innerHTML = `⛓<span class="mwia-loop-count"></span>`;
    R.icon.addEventListener("click", () => {
        comeBack();
        setMinimized(false);
    });
    document.body.appendChild(R.icon);
    makeDraggable(R.icon, ICON_POSITION_KEY);
    try {
        R.minimized = !!localStorage.getItem(MINIMIZED_KEY);
    } catch {
        R.minimized = false;
    }
    restore();
    render();
    onStateChange(onGameMessage);
}
