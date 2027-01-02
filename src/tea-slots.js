// Marks the tea slots on a skill page: the first job in the queue for that
// skill – else the job last open in an action window, for half an hour –
// decides which teas are right (the Skilling tab's best setup for it,
// with your focus; for Enhancing and Alchemy the item in that job, and the
// target set for it). A slot with the wrong tea – or empty while a right one
// is missing – glows red; in the game's tea picker the right teas glow green,
// and under them is what lasts less than a day with a cart button that tops all of
// them up to one, and always a small button with longer times to top them up to.
// The combat page's food and drink slots the same way: right is what the last
// Upgrades analysis for the zone you fight in (else the zone analysed last) said.

import { actionName, getClientData, itemName, pricesStamp } from "./game-data.js";
import { combatSetupNow, openedAction } from "./consumable-guide.js";
import { onStateChange, state } from "./game-state.js";
import { durationText } from "./action-time.js";
import { esc } from "./format.js";
import { visible } from "./game-nav.js";
import { LEVELING_SKILLS, SKILLING_SKILLS, heldStock } from "./skilling.js";
import { adviceName, itemOfHash, levelOfHash, skillingAdvice, topActionKey } from "./skilling-ui.js";

const SCAN_MS = 300;
// The advice is worked out again at most this often while nothing else changes
// (the ranking moves a little with every finished action).
const REFRESH_MS = 5 * 60 * 1000;
// Teas that last less than this get the button that tops them up to it.
export const TEA_HOURS = 24;
// The longer times to top them up to: what you have counts, a tea that lasts is not bought.
const MORE = [[48, "2 d"], [72, "3 d"], [120, "5 d"], [168, "7 d"]];
const LABEL = /^consumables$/i;
const SLOTS = '[class*="ActionTypeConsumableSlots_consumableSlots"], [class*="BattlePanel_combatConsumableGrid"]';
const MENU = '[class*="ItemSelector_menu"]';
const MENU_ITEM = '[class*="ItemSelector_itemContainer"]';
const NAV = '[class*="NavigationBar"]';
const VERSION = typeof GM_info !== "undefined" ? GM_info.script?.version || "" : "";

const t = { deps: null, scanTimer: null, loading: null, key: "", at: 0, advice: null, status: "", more: false };

const skillLabel = (skill) => skill.charAt(0).toUpperCase() + skill.slice(1);
const SKILLS = [...SKILLING_SKILLS, ...LEVELING_SKILLS, "combat"];
const have = (hrid) => heldStock(state.character, state.items, hrid).inventory;
const iconItem = (element) => {
    const use = element.querySelector("svg use");
    const id = (use?.getAttribute("href") || use?.getAttribute("xlink:href") || "").split("#")[1];
    return id ? "/items/" + id : null;
};
// Elements whose own text (not their children's) passes the test: "Tailoring" next to its "?" icon.
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
const leaves = (root, test) => [...root.querySelectorAll("*")].filter((el) => test(ownText(el)));
const ours = (el) => el.closest('[class*="mwia"]');

// deps: settings(), prepare() -> loads game data and prices, addToCart(items) -> the cart outcome.
export function startTeaSlots(deps) {
    t.deps = deps;
    onStateChange(() => scheduleScan());
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-tea-note"))) return;
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
}

function scheduleScan() {
    if (t.scanTimer) return;
    t.scanTimer = setTimeout(() => {
        t.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] tea slots", error);
        }
    }, SCAN_MS);
}

// The skill page's tea slots: { slots: [element], skill } or { error } when the
// "Consumables" row is there but can't be read; null on any other page.
export function findSlots(doc = document) {
    const label = leaves(doc.body, (text) => LABEL.test(text)).find((el) => visible(el) && !ours(el));
    const box = doc.querySelector(SLOTS);
    if (!label && !(box && visible(box))) return null;
    // The page's skill: the nearest heading above the slots that names one.
    const headings = leaves(doc.body, (text) => SKILLS.includes(text.toLowerCase())).filter((el) => visible(el) && !ours(el) && !el.closest(NAV));
    let skill = null;
    for (let node = (label || box).parentElement; node && node !== doc.body && !skill; node = node.parentElement) {
        const heading = headings.find((el) => node.contains(el));
        if (heading) skill = heading.textContent.trim().toLowerCase();
    }
    if (!skill) return null;
    const row = box && visible(box) ? box : label.nextElementSibling;
    const slots = row ? [...row.children].filter((el) => visible(el) && !ours(el)) : [];
    if (!slots.length) return { skill, error: `no tea slots next to "Consumables" (${row ? row.tagName.toLowerCase() : "nothing"} after the label)` };
    return { skill, slots, anchor: row };
}

// The game's tea picker, when it is open: its element and the items in it.
function findPicker() {
    let menu = [...document.querySelectorAll(MENU)].find(visible);
    let items = menu ? [...menu.querySelectorAll(MENU_ITEM)] : [];
    if (!menu) {
        // Another layout: the box around the "Remove" choice and the teas next to it.
        const remove = leaves(document.body, (text) => text === "Remove").find((el) => visible(el) && !ours(el));
        for (let el = remove; el && el !== document.body && !menu; el = el.parentElement) {
            if (el.parentElement?.querySelector("svg use")) {
                items = [...el.parentElement.children];
                menu = el.parentElement.parentElement || el.parentElement;
            }
        }
    }
    return menu ? { menu, items } : null;
}

// Combat: the drinks and food the Upgrades analysis picked for the zone you
// fight in, or the zone analysed last.
function combatAdvice() {
    const fighting = (state.character?.characterActions || []).find((a) => a.actionHrid?.startsWith("/actions/combat/"));
    const found = combatSetupNow(fighting?.actionHrid);
    if (!found) return null;
    const { zoneHrid, setup } = found;
    const right = [...(setup.drinks || []), ...(setup.food || [])].filter(Boolean);
    return { combat: true, name: actionName(zoneHrid) + (setup.tier ? ` T${setup.tier}` : ""), teas: right, perHour: setup.perHour || {} };
}

// The first job in the queue for this skill (else the one last opened) and the teas it wants.
function adviceFor(skill) {
    if (skill === "combat") return combatAdvice();
    const type = `/action_types/${skill}`;
    const data = getClientData();
    // Else the job last open in an action window, before it is queued.
    const job = (state.character?.characterActions || []).find((a) => data.actionDetailMap[a.actionHrid]?.type === type) || openedAction(type);
    if (!job) return null;
    // Running: the teas in the slots now. Not yet started: its loadout's, which go in as it starts.
    const running = job === (state.character?.characterActions || []).find((a) => !a.isDone);
    const settings = { ...t.deps.settings(), asWorn: running };
    const drinks = (state.character.actionTypeDrinkSlotsMap?.[type] || []).map((slot) => slot?.itemHrid || null);
    // Enhancing and Alchemy: the item in the job and the target set for it.
    const item = LEVELING_SKILLS.includes(skill) ? { itemHrid: itemOfHash(job.primaryItemHash), target: job.enhancingMaxLevel, level: levelOfHash(job.primaryItemHash) } : null;
    const shared = t.deps.queueTeas?.(skill) || null; // several jobs wait for these slots
    const key = [shared?.join(), job.actionHrid, running, JSON.stringify(item), JSON.stringify(drinks), pricesStamp(), topActionKey(settings)].join("|");
    if (t.key !== key || Date.now() - t.at > REFRESH_MS) {
        const entry = skillingAdvice(job.actionHrid, settings, item);
        // As in the action window: keep the teas you have unless another setup scores better.
        t.advice = entry && { action: entry.action, name: adviceName(entry), entry, teas: shared || (entry.betterTeas ? entry.best.result.teas : entry.current.teas), drinks, loadout: running ? null : entry.teaLoadout };
        t.key = key;
        t.at = Date.now();
    }
    return t.advice;
}

function scan() {
    const found = state.character ? findSlots() : null;
    if (found && !found.error && (!getClientData() || !pricesStamp())) {
        t.loading ||= t.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] tea slots", error)).finally(() => (t.loading = null));
        return;
    }
    const advice = found && !found.error && getClientData() ? adviceFor(found.skill) : null;
    const marked = new Set();
    let note = null;
    let noteAt = null;
    if (found?.error) {
        note = `<span class="mwia-dim">MWI Advisor${VERSION ? " " + VERSION : ""}: can't mark the ${found.skill === "combat" ? "drinks and food" : "teas"} – ${esc(found.error)}.</span>`;
        noteAt = (leaves(document.body, (text) => LABEL.test(text)).find(visible) || {}).parentElement;
    } else if (advice) {
        const right = new Set(advice.teas);
        const inSlots = found.slots.map(iconItem);
        const missing = advice.teas.filter((hrid) => !inSlots.includes(hrid));
        let empty = missing.length;
        found.slots.forEach((slot, i) => {
            if (/require/i.test(slot.textContent)) return; // a locked slot
            const hrid = inSlots[i];
            const wrong = hrid ? !right.has(hrid) : empty-- > 0;
            if (wrong) {
                const none = advice.combat ? "the advice leaves it empty" : "no tea pays";
                mark(slot, "wrong", hrid ? `Not for ${advice.name}: ${advice.teas.length ? "use " + advice.teas.map(itemName).join(", ") : none}` : `Empty: put in ${missing.map(itemName).join(" or ")}`);
                marked.add(slot);
            }
        });
        const picker = findPicker();
        if (!picker) {
            // Closed: the next one starts afresh.
            t.more = false;
            t.status = "";
        } else {
            const anyWrong = inSlots.some((hrid) => hrid && !right.has(hrid));
            for (const item of picker.items) {
                const hrid = iconItem(item);
                // Green: a right tea not in a slot yet, or "Remove" when a wrong tea has nothing to replace it.
                const good = hrid ? right.has(hrid) && !inSlots.includes(hrid) : /^remove$/i.test(item.textContent.trim()) && anyWrong && !missing.length;
                if (good) {
                    mark(item, "right", hrid ? `Right for ${advice.name}` : advice.combat ? "Take the wrong one out" : "Take the wrong tea out");
                    marked.add(item);
                }
            }
            note = noteHtml(advice);
            noteAt = note ? picker.menu : null;
        }
    }
    document.querySelectorAll("[data-mwia-tea]").forEach((el) => marked.has(el) || unmark(el));
    document.querySelectorAll(".mwia-tea-note").forEach((box) => (box.parentElement === noteAt && note) || box.remove());
    if (!note || !noteAt) return;
    let box = noteAt.querySelector(":scope > .mwia-tea-note");
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-tea-note";
        noteAt.appendChild(box);
    }
    if (box.dataset.html !== note) {
        box.dataset.html = note;
        box.innerHTML = note;
    }
}

function mark(el, kind, title) {
    if (el.dataset.mwiaTea !== kind) el.dataset.mwiaTea = kind;
    if (el.title !== title) el.title = title;
}

function unmark(el) {
    delete el.dataset.mwiaTea;
    el.removeAttribute("title");
}

// In the picker: the right teas (or drinks and food) that run out within a day with
// a button that tops all of them up to one, and the small button for longer times.
function noteHtml(advice) {
    if (!advice.teas.length) return "";
    const perHour = (hrid) => (advice.combat ? advice.perHour[hrid] : advice.entry.current.drinksPerHour) || 0;
    const what = advice.combat ? "drinks and food" : "teas";
    const lacking = advice.teas.filter((hrid) => have(hrid) <= 0);
    const short = advice.teas.filter((hrid) => have(hrid) > 0 && have(hrid) < Math.ceil(TEA_HOURS * perHour(hrid)));
    // Only what is missing for that long.
    const topUpTo = (hours) => advice.teas.map((hrid) => ({ hrid, quantity: Math.ceil(hours * perHour(hrid)) - have(hrid) })).filter((i) => i.quantity > 0);
    const topUp = topUpTo(TEA_HOURS);
    const lines = [
        lacking.length ? `<div><b>Missing for ${esc(advice.name)}:</b> ${esc(lacking.map(itemName).join(", "))}</div>` : "",
        short.length ? `<div class="mwia-dim">Left: ${esc(short.map((hrid) => `${itemName(hrid)} ${durationText((have(hrid) / perHour(hrid)) * 3600)}`).join(", "))}</div>` : "",
    ].join("");
    const buttons = [
        topUp.length ? cartButton(topUp, `🛒 1 d of ${what}`) : "",
        advice.teas.some((hrid) => perHour(hrid) > 0) ? `<button class="mwia-guide-cart" data-tea-more="1" aria-expanded="${t.more}" title="Top up your ${what} for longer">🛒 More…</button>` : "",
    ].join("");
    const popup = t.more
        ? `<div class="mwia-tea-more"><div>Top up ${what} to</div><div class="mwia-tea-buttons">${MORE.map(([hours, label]) => moreButton(topUpTo(hours), label)).join("")}</div></div>`
        : "";
    const where = advice.loadout ? `<div class="mwia-dim">The ${esc(advice.loadout.name)} loadout puts its own teas in when the job starts: <button class="mwia-guide-cart" data-open-loadout="${esc(advice.loadout.id)}">change them there ›</button></div>` : "";
    return `${lines}${where}<div class="mwia-tea-buttons">${buttons}</div>${popup}${t.status ? `<div class="mwia-guide-status">${esc(t.status)}</div>` : ""}`;
}

const cartButton = (items, label) =>
    `<button class="mwia-guide-cart" data-tea-cart="${esc(JSON.stringify(items))}" title="Adds to the 🛒 cart: ${esc(items.map((i) => `${i.quantity} ${itemName(i.hrid)}`).join(", "))}">${label}</button>`;

// A time you already have enough for is ticked off.
const moreButton = (items, label) => (items.length ? cartButton(items, label) : `<button class="mwia-guide-cart" disabled>${label} ✓</button>`);

async function onClick(event) {
    const button = event.target.closest?.(".mwia-tea-note [data-tea-cart], .mwia-tea-note [data-tea-more]");
    if (!button) {
        // A tap beside the times closes them.
        if (t.more && !event.target.closest?.(".mwia-tea-more")) {
            t.more = false;
            scheduleScan();
        }
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (button.dataset.teaMore) {
        t.more = !t.more;
        t.status = "";
        scan();
        return;
    }
    t.more = false;
    const names = (list) => list.map((i) => itemName(i.hrid)).join(", ");
    try {
        const outcome = await t.deps.addToCart(JSON.parse(button.dataset.teaCart));
        const parts = [];
        if (outcome.added.length) parts.push(`added ${names(outcome.added)}`);
        if (outcome.updated.length) parts.push(`topped up ${names(outcome.updated)}`);
        if (outcome.present.length) parts.push(`${names(outcome.present)} already in the cart`);
        if (outcome.failed.length) parts.push(`could not add ${names(outcome.failed)}`);
        t.status = "Cart: " + parts.join("; ") + ".";
    } catch (error) {
        t.status = error.message;
    }
    scheduleScan();
}
