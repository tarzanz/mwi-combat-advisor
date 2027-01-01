// A box in the game's Loadouts panel: when a fight is in your action queue, the
// abilities, drinks and food its loadout should have, worked out by simulating
// that loadout in that zone (it starts by itself the first time the panel shows
// the loadout, and is kept until the loadout, the zone or the advisor's focus
// changes). Abilities and drinks or food in the panel that the advice takes out
// glow red. 🛒 8 h / 🛒 24 h top up every advised drink and food in the MWITools
// cart, at the pace the simulation used them, less what you have.
//
// Each combat loadout can be marked for fights or for the Labyrinth (the switch at the top of
// the box, kept in the browser). Marked 🌀 Labyrinth, the box shows the Pi's nightly Labyrinth
// build for it instead – abilities, their order and triggers, and gear for 2-minute duels from
// full HP and mana – and the Pi builds for it every night whatever the room check picks.

import { abilityName, actionName, getClientData, itemName, monsterName, pricesStamp } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { visible } from "./game-nav.js";
import { LOADOUT_ROUNDS } from "./analysis.js";
import { combatLoadouts, slotCounts } from "./profile.js";
import { labyrinthBuildFor, labyrinthLoadoutIdsOf } from "./labyrinth.js";
import { abilityTriggers, cleanTriggers } from "./triggers.js";
import { heldStock } from "./skilling.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { enableTapTips } from "./touch.js";
import { backHtml, defaultBox, defaultNote, gearBoxHtml, gearCells, gearMarks, pickerOption, teaHtml, teaMarks, teaOptions } from "./loadout-gear.js";
import { loadoutsNotDefault } from "./skilling-loadouts.js";

const SCAN_MS = 400;
const STORE_KEY = "mwia-loadout-advice";
const PURPOSE_KEY = "mwia-loadout-purpose"; // loadout id -> "labyrinth", or for the 🩹 loadout "trial" or "fights" (see purposeNow)
const LABYRINTH_TYPE = "/action_types/labyrinth";
const KEEP = 8; // analyses kept in the browser
export const CART_HOURS = [8, 24];
const WAIT_MS = 3000; // a look again while the advisor is busy with something else
const COMBAT_ACTIONS = "/actions/combat/";

// running: { sig, done, total, round } while a simulation runs; failed: sig -> message.
// laby: { loadoutId, setup } while the box shows a Labyrinth build or the 🩹 advice (for the trigger window's ▶ Fill in).
// pick: { want (hrids), label } – what the box shown puts in, for the game's picker; panel: the
// Loadouts panel last seen; tapped: { at, state } – the panel's slot last tapped ("right", "wrong", "empty").
const g = { deps: null, scanTimer: null, running: null, failed: new Map(), status: "", retry: null, loading: null, laby: null, pick: null, slotWant: new Map(), panel: null, tapped: null, gearStatus: "", gearFor: null };

const ours = (el) => el.closest('[class*="mwia"]');
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
const have = (hrid) => (state.character ? heldStock(state.character, state.items, hrid).inventory : 0);
const n = (v) => Math.round(v).toLocaleString("en-US");

// deps: settings(), prepare() -> loads the game data and prices, busy() -> true while the advisor runs another analysis,
// profileOf(loadout) -> the profile that fights with it (null before the game data is in),
// analyze(loadout, zone, onProgress) -> analyzeLoadout's result, addToCart(items) -> the cart outcome,
// plan() -> the ⚔ plan's loadout and phase, labyrinth() -> the Pi's Labyrinth state (combatState()),
// gear() -> what the skills' loadouts should change (gearNow), gearRunning() -> true while that is worked out,
// teas(loadout) -> the teas a skill's loadout should hold (loadoutTeas),
// trial() -> the 🩹 Trial healer's loadout and advice: { id, picked, at, name, advice() } or null,
// labyrinthNow() -> asks the Pi to work the Labyrinth out now, onPurpose() -> a loadout's mark changed.
export function startLoadoutAdvice(deps) {
    g.deps = deps;
    onStateChange(() => scheduleScan());
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-loadout-box, .mwia-gear-box"))) return; // our own re-render
        scheduleScan();
    }).observe(document.body, { childList: true, subtree: true });
    document.addEventListener("click", onClick, true);
    onPrefsApplied((what) => what.has("loadoutPurpose") && scheduleScan()); // another device marked one
}

// Shows the box again (the Pi's Labyrinth result came in, say).
export const refreshLoadoutBox = () => g.deps && scheduleScan();

function scheduleScan() {
    if (g.scanTimer) return;
    g.scanTimer = setTimeout(() => {
        g.scanTimer = null;
        try {
            scan();
        } catch (error) {
            console.warn("[MWI Advisor] loadout panel", error);
        }
    }, SCAN_MS);
}

// ---------- what the queue and the panel say ----------

// The first fight in the action queue (running or waiting): { zoneHrid, tier, action } or null.
export function queuedFight(character) {
    const action = (character?.characterActions || []).find((a) => a?.actionHrid?.startsWith(COMBAT_ACTIONS) && !a.isDone);
    return action ? { zoneHrid: action.actionHrid, tier: action.difficultyTier || 0, action } : null;
}

// The loadout the fight is fought with: the one the queued action names (any field with
// "loadout" in its name that holds a saved loadout's id), else the default combat loadout,
// else the first. { loadout, why } or null without combat loadouts.
export function fightLoadout(character, fight) {
    const loadouts = combatLoadouts(character);
    if (!loadouts.length) return null;
    for (const [key, value] of Object.entries(fight?.action || {})) {
        if (!/loadout/i.test(key) || value === null || value === undefined || value === "" || value === 0) continue;
        const named = loadouts.find((l) => l.id === String(value));
        if (named) return { loadout: named, why: "the loadout set for the queued fight" };
    }
    const fallback = loadouts.find((l) => l.isDefault && l.actionTypeHrid === "/action_types/combat") || loadouts.find((l) => l.isDefault);
    return fallback ? { loadout: fallback, why: "your default combat loadout" } : { loadout: loadouts[0], why: "your first combat loadout" };
}

const iconId = (el) => {
    const use = el.querySelector("svg use");
    return (use?.getAttribute("href") || use?.getAttribute("xlink:href") || "").split("#")[1] || null;
};

// The name the panel shows for the open loadout: the text after its "Name" label (or the
// box it is edited in), up to the Edit button. null when there is no such label.
export function shownName(root) {
    const walker = root.ownerDocument.createTreeWalker(root, 1 | 4); // elements and text
    // The label may be a text of its own beside the name: "Name", the skill's icon, "Cooking", Edit in one box.
    const isLabel = (node) => node.nodeType === 3 && /^name:?$/i.test(node.textContent.trim()) && !ours(node.parentElement);
    let label = walker.nextNode();
    while (label && !isLabel(label)) label = walker.nextNode();
    if (!label) return null;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.nodeType === 1) {
            if (ours(node)) return null;
            if (node.tagName === "BUTTON") return null;
            if (node.tagName === "INPUT" && node.type !== "checkbox") return node.value.trim() || null;
            continue;
        }
        const text = node.textContent.trim();
        if (text && !node.parentElement.closest("button")) return text;
    }
    return null;
}

// The game's Loadouts panel, when it is open: its element, the open loadout's name, and the
// abilities and items it shows under "Abilities" and "Consumables", each with its slot (the
// biggest element around its icon that holds no other icon, so not its ⚙). The icons are read
// in page order between the headings, so it doesn't matter how the game nests its rows.
// The panel is the box around Equip Loadout that holds View All Loadouts too: a loadout
// without abilities (an "All Skills" one) has no such headings, and the combat window's
// own Abilities and Consumables beside it are not the loadout's. null when the panel isn't open.
export function findLoadoutPanel(doc = document) {
    const button = [...doc.querySelectorAll("button")].find((b) => /^equip loadout$/i.test(b.textContent.trim()) && visible(b) && !ours(b));
    if (!button) return null;
    const heading = (root, label) => [...root.querySelectorAll("*")].find((el) => ownText(el).toLowerCase() === label && !ours(el) && visible(el));
    const listButton = (el) => [...el.querySelectorAll("button")].some((b) => /^(view all loadouts|delete loadout)$/i.test(b.textContent.trim()) && !ours(b));
    let root = button.parentElement;
    while (root && root !== doc.body && !listButton(root)) root = root.parentElement;
    if (!root || root === doc.body) root = null;
    let panel = button.parentElement;
    while (panel && panel !== doc.body && panel !== root && !(heading(panel, "abilities") && heading(panel, "consumables"))) panel = panel.parentElement;
    if (!panel || panel === doc.body) return null;
    const name = shownName(root || panel);
    if (!(heading(panel, "abilities") && heading(panel, "consumables"))) return { panel, name, abilities: { slots: [] }, consumables: { slots: [] }, combat: false };
    const abilitiesHead = heading(panel, "abilities");
    const consumablesHead = heading(panel, "consumables");
    const data = getClientData();
    const follows = (a, b) => !!(a.compareDocumentPosition(b) & 4); // b comes after a
    const known = (kind, hrid) => !data || (kind === "abilities" ? data.abilityDetailMap?.[hrid] : data.itemDetailMap?.[hrid]);
    const icons = [];
    for (const use of panel.querySelectorAll("svg use")) {
        if (ours(use)) continue;
        const id = (use.getAttribute("href") || use.getAttribute("xlink:href") || "").split("#")[1];
        if (!id) continue;
        const kind = follows(consumablesHead, use) ? "items" : follows(abilitiesHead, use) ? "abilities" : null;
        if (kind && known(kind, `/${kind}/${id}`)) icons.push({ use, kind, hrid: `/${kind}/${id}` });
    }
    const slots = (kind) =>
        icons
            .filter((icon) => icon.kind === kind)
            .map(({ use, hrid }) => {
                let el = use.closest("svg");
                for (let up = el.parentElement; up && up !== panel && !up.contains(abilitiesHead) && !up.contains(consumablesHead) && up.querySelectorAll("svg").length === 1; up = up.parentElement) el = up;
                return { el, hrid };
            });
    // Every ability slot from the left, the empty ones too (the game's dashed "Special Ability" and
    // "Ability" boxes), so a slot's place is its own: Spike Shell after an empty slot 3 is in slot 4.
    // special: the special slot (its box, or a special ability in it). Without such boxes, the filled ones.
    const filled = slots("abilities");
    const empty = [];
    for (const el of panel.querySelectorAll("*")) {
        const text = ownText(el).toLowerCase();
        if ((text !== "ability" && text !== "special ability") || ours(el) || el.querySelector("svg") || !follows(abilitiesHead, el) || follows(consumablesHead, el) || !visible(el)) continue;
        let box = el;
        for (let up = el.parentElement; up && up !== panel && !up.contains(abilitiesHead) && !up.contains(consumablesHead) && !up.querySelector("svg"); up = up.parentElement) box = up;
        empty.push({ el: box, hrid: null, special: text === "special ability" });
    }
    const places = [...filled.map((s) => ({ ...s, special: !!data?.abilityDetailMap?.[s.hrid]?.isSpecialAbility })), ...empty].sort((a, b) => (a.el === b.el ? 0 : a.el.compareDocumentPosition(b.el) & 4 ? -1 : 1));
    return { panel, name, abilities: { slots: filled, places }, consumables: { slots: slots("items") }, combat: true };
}

// What a loadout puts in its ability and consumable slots, sorted, to compare with the panel.
const loadoutContent = (l) =>
    [...Object.values(l.abilityMap || {}), ...(l.foodItemHrids || []), ...(l.drinkItemHrids || [])].filter(Boolean).sort().join(",");

// The saved loadout the panel shows: the one of the name it shows, else the one whose
// abilities, food and drinks it shows (the fight's loadout first when two are the same).
// null when none fits.
export function shownLoadout(found, character, prefer = null) {
    const shown = [...found.abilities.slots, ...found.consumables.slots].map((s) => s.hrid).filter(Boolean).sort().join(",");
    const fitsContent = (l) => found.combat !== false && loadoutContent(l) === shown;
    if (found.name) {
        const all = Object.entries(character?.characterLoadoutMap || {}).filter(([, l]) => l).map(([id, l]) => ({ ...l, id: String(id) }));
        const named = all.filter((l) => (l.name || "").trim().toLowerCase() === found.name.toLowerCase());
        if (named.length) return named.find((l) => l.id === prefer?.id && fitsContent(l)) || named.find(fitsContent) || named.find((l) => l.id === prefer?.id) || named[0];
    }
    if (found.combat === false) return null;
    const fits = combatLoadouts(character).filter(fitsContent);
    return fits.find((l) => l.id === prefer?.id) || fits[0] || null;
}

// ---------- the advice, kept in the browser ----------

// What decides the advice: the setup's gear, abilities, drinks and food (not triggers),
// the zone and the advisor's focus and accuracy.
export function setupSig(profile, fight, settings) {
    return JSON.stringify([
        Object.entries(profile.equipment || {}).sort().map(([slot, e]) => `${slot}:${e.hrid}+${e.enhancementLevel || 0}`),
        ...(profile.talismans?.length ? [profile.talismans] : []),
        (profile.abilities || []).map((a) => a?.hrid || null),
        (profile.drinks || []).filter(Boolean).sort(),
        (profile.food || []).filter(Boolean).sort(),
        fight.zoneHrid,
        fight.tier,
        Number(settings.goldWeight) || 0,
        !!settings.countLevels,
    ]);
}

function stored() {
    try {
        const list = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
        return Array.isArray(list) ? list : [];
    } catch {
        return [];
    }
}

function store(entry) {
    const list = [entry, ...stored().filter((e) => e.sig !== entry.sig)].slice(0, KEEP);
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(list));
    } catch {
        // Storage full or blocked: it is simulated again next time.
    }
}

// The advice for this setup: worked out for it, or one whose advised setup it already is.
export function adviceFor(sig) {
    const list = stored();
    const own = list.find((e) => e.sig === sig);
    if (own) return { entry: own, done: false };
    const reached = list.find((e) => e.finalSig === sig);
    return reached ? { entry: reached, done: true } : null;
}

// What the slots hold, as far as your pouch and Intelligence open them: a drink saved in a
// slot you don't have does nothing in a fight, so it isn't listed as kept.
const slotsOf = (profile, counts) => ({
    special: counts.special ? profile.abilities?.[0]?.hrid || null : null,
    abilities: (profile.abilities || []).slice(1, counts.abilities + 1).map((a) => a?.hrid || null),
    drinks: (profile.drinks || []).slice(0, counts.drinks),
    food: (profile.food || []).slice(0, counts.food),
});

const summary = (r) => r && { xp: r.xpTotal || 0, profit: r.profit || 0, deaths: r.deaths || 0, encounters: r.encounters || 0, consumables: r.consumables || {} };

// The result of analyzeLoadout as it is kept: small, and with the setups' signatures.
export function adviceEntry(result, fight, loadout, settings) {
    return {
        sig: setupSig(result.start, fight, settings),
        finalSig: setupSig(result.final, fight, settings),
        at: Date.now(),
        zoneHrid: fight.zoneHrid,
        tier: fight.tier,
        loadoutId: loadout.id,
        loadoutName: loadout.name || "Loadout",
        rounds: result.rounds,
        start: slotsOf(result.start, slotCounts(result.start, getClientData())),
        final: slotsOf(result.final, slotCounts(result.final, getClientData())),
        before: summary(result.before),
        after: summary(result.after),
    };
}

// What to put in the 🛒 cart for that many hours: every advised drink and food at
// the pace the simulation used it, less what you have.
export function cartItems(entry, hours, haveOf = have) {
    const wanted = [...entry.final.drinks, ...entry.final.food].filter(Boolean);
    return wanted
        .map((hrid) => ({ hrid, quantity: Math.ceil((entry.after.consumables[hrid] || 0) * hours) - haveOf(hrid) }))
        .filter((i) => i.quantity > 0);
}

// ---------- fights or the Labyrinth ----------

function purposes() {
    try {
        const map = JSON.parse(localStorage.getItem(PURPOSE_KEY) || "{}");
        return map && typeof map === "object" && !Array.isArray(map) ? map : {};
    } catch {
        return {};
    }
}

// "labyrinth" or "fights": what a loadout is built for. A Labyrinth loadout (its own type) always is for the Labyrinth.
export function loadoutPurpose(loadout) {
    if (loadout?.actionTypeHrid === LABYRINTH_TYPE) return "labyrinth";
    return purposes()[String(loadout?.id)] === "labyrinth" ? "labyrinth" : "fights";
}

function setPurpose(id, purpose) {
    const map = purposes();
    // "fights" is only kept for the 🩹 loadout, which is for the trial unless said otherwise.
    if (purpose !== "fights" || g.deps.trial?.()?.id === id) map[String(id)] = purpose;
    else delete map[String(id)];
    try {
        localStorage.setItem(PURPOSE_KEY, JSON.stringify(map));
    } catch {
        // kept for this page only: not at all, then
    }
    prefsChanged();
    g.deps.onPurpose?.();
}

// What the panel advises a loadout for: "labyrinth", "trial" or "fights". The loadout picked in the 🩹 tab
// is for the trial, unless it is the ⚔ plan's or the next fight's too (then the switch says).
function purposeNow(loadout, trial, fights) {
    const purpose = loadoutPurpose(loadout);
    if (purpose === "labyrinth" || trial?.id !== loadout.id) return purpose;
    return purposes()[String(loadout.id)] || (trial.picked && !fights ? "trial" : "fights");
}

// The ids of the loadouts for the Labyrinth (that still exist), for the Pi's builds (labyrinthLoadoutIdsOf).
export function labyrinthLoadoutIds(character = state.character) {
    return labyrinthLoadoutIdsOf(character, purposes());
}

// The Labyrinth build's (or the 🩹 advice's) triggers for an ability, while the box shows that: for ▶ Fill in.
export function labyrinthTriggerAdvice(hrid) {
    const triggers = g.laby?.setup?.abilityTriggers?.[hrid];
    return triggers ? { triggers } : null;
}

function purposeHtml(loadout, now, trial) {
    if (loadout.actionTypeHrid === LABYRINTH_TYPE) return "";
    const button = (value, label, title) =>
        `<button class="mwia-guide-cart${now === value ? " mwia-purpose-on" : ""}" data-loadout-purpose="${value}" data-loadout-id="${esc(loadout.id)}" title="${title}"${now === value ? ' aria-pressed="true"' : ""}>${label}</button>`;
    return `<div class="mwia-guide-hours mwia-loadout-purpose"><span class="mwia-guide-dim">Build <b>${esc(loadout.name || "Loadout")}</b> for</span> ${button("fights", "⚔ Fights", "Advice for fighting in a zone: the ⚔ plan's, or a simulation of your next fight")} ${button("labyrinth", "🌀 Labyrinth", "Advice for the Labyrinth's combat rooms: the Pi's nightly build – abilities, their order and triggers, gear")}${trial?.id === loadout.id ? " " + button("trial", "🩹 Trial", "Advice for healing in the guild's combat trial: the 🩹 Trial healer's – abilities, their order and triggers") : ""}</div>`;
}

// ---------- the box ----------

function scan() {
    const found = state.character ? findLoadoutPanel() : null;
    const marked = new Set();
    let html = null;
    let at = null;
    // The ⚔ combat plan's loadout open in the panel: what the plan says, green and red – no simulation.
    // The fight's loadout being the plan's, the plan says what it holds (no simulation of its own,
    // which would advise otherwise); with another loadout open, the box says which to open.
    const planned = found ? g.deps.plan?.() || null : null;
    const fight = found ? queuedFight(state.character) : null;
    const chosen = fight ? fightLoadout(state.character, fight) : null;
    const shown = found ? shownLoadout(found, state.character, planned ? { id: planned.setupId } : chosen?.loadout) : null;
    const planLoadout = planned ? combatLoadouts(state.character).find((l) => l.id === planned.setupId) : null;
    // The switch: for a combat loadout shown in the panel (or a Labyrinth loadout, which needs none).
    const switchable = found?.combat && shown && (!shown.actionTypeHrid || shown.actionTypeHrid === "/action_types/combat" || shown.actionTypeHrid === LABYRINTH_TYPE) ? shown : null;
    if (found) g.laby = null; // kept while the panel is out of sight (the trigger window over it)
    g.pick = null;
    g.slotWant = new Map();
    g.panel = found?.panel || null;
    const trial = switchable ? g.deps.trial?.() || null : null;
    const purpose = switchable ? purposeNow(switchable, trial, [planned?.setupId, chosen?.loadout.id].includes(switchable.id)) : null;
    const switchHtml = switchable ? purposeHtml(switchable, purpose, trial) : "";
    if (purpose === "labyrinth") {
        at = found;
        html = switchHtml + labyBoxHtml(found, switchable, marked, switchable.id === planned?.setupId);
    } else if (purpose === "trial") {
        at = found;
        html = switchHtml + trialBoxHtml(found, switchable, trial, marked);
    } else if (found && planLoadout && (shown?.id === planned.setupId || (!shown && found.combat && chosen?.loadout.id === planned.setupId))) {
        at = found;
        html = switchHtml + planBoxHtml(found, planned, planLoadout, marked);
    } else if (found && fight && chosen) {
        at = found;
        html = switchHtml + boxHtml(found, fight, chosen, shown, marked, chosen.loadout.id === planned?.setupId);
    } else if (switchable) {
        at = found;
        html = switchHtml;
    }
    if (found?.combat && html) markPicker(found, marked);
    gearPart(found, shown, marked);
    document.querySelectorAll("[data-mwia-slot]").forEach((el) => marked.has(el) || unmark(el));
    document.querySelectorAll(".mwia-loadout-box").forEach((box) => (html && at && found.panel.contains(box)) || box.remove());
    if (!html || !at) return;
    let box = found.panel.querySelector(".mwia-loadout-box");
    // At the end of the panel, below the consumables. Not "mwia-guide-box": the action
    // window's box takes every one of those it didn't put there away.
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-loadout-box";
        found.panel.appendChild(box);
    }
    if (box.dataset.html !== html) {
        box.dataset.html = html;
        box.innerHTML = html;
    }
}

// 👕 A skill's loadout (or the one for all skills): its gear slots marked, and the box under them.
function gearPart(found, loadout, marked) {
    const type = loadout?.actionTypeHrid || "";
    const mine = loadout?.wearableMap && type !== "/action_types/combat" && type !== LABYRINTH_TYPE && g.deps.gear;
    const old = [...document.querySelectorAll(".mwia-gear-box")];
    if (!mine) return old.forEach((box) => box.remove());
    if (g.gearFor !== loadout.id) Object.assign(g, { gearFor: loadout.id, gearStatus: "" });
    const data = getClientData();
    if (!data || !pricesStamp()) {
        g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] loadout gear", error)).finally(() => (g.loading = null));
    }
    const all = data ? g.deps.gear() : null;
    const advice = all?.get(loadout.id) || null;
    if (advice) {
        for (const mark of gearMarks(gearCells(found.panel, data), advice)) {
            setMark(mark.el, mark.value, mark.title, marked);
            if (mark.want) g.slotWant.set(mark.el, mark.want);
        }
        const tap = g.tapped && Date.now() - g.tapped.at < TAP_KEPT_MS ? g.tapped : null;
        const option = tap?.want?.itemHrid ? pickerOption(tap.want) : null;
        if (option) setMark(option.el, "advised", option.title, marked);
    }
    // 🍵 Its teas, for the jobs waiting with it (a loadout for all skills holds none).
    const teas = type && data ? g.deps.teas?.(loadout) || null : null;
    if (teas) {
        for (const mark of teaMarks(found.panel, teas)) {
            setMark(mark.el, mark.value, mark.title, marked);
            if (mark.want) g.slotWant.set(mark.el, mark.want);
        }
        const tap = g.tapped && Date.now() - g.tapped.at < TAP_KEPT_MS ? g.tapped : null;
        if (tap?.want?.teas) for (const option of teaOptions(tap.want)) setMark(option.el, "advised", option.title, marked);
    }
    const running = !!g.deps.gearRunning?.();
    const name = loadout.name || "Loadout";
    const missing = running || !pricesStamp() ? "" : !all ? "The gear couldn't be checked" : !loadout.isDefault ? `${name} isn't a default loadout, so its gear isn't checked` : type ? "Gear not checked: only for skills that earn, Enhancing and Alchemy when trained in the last week" : "Every skill has a loadout of its own";
    const slip = loadoutsNotDefault(state.character).find((l) => (l.skill ? `/action_types/${l.skill}` : "") === type);
    const tick = slip ? defaultBox(found.panel) : null;
    if (tick) setMark(tick, "buy", "Tick this: the game puts the loadout on by itself only when it is the default (MWI Advisor)", marked);
    const html = (slip ? defaultNote(slip) : gearBoxHtml(name, advice, { running, missing, status: g.gearStatus })) + (teas ? teaHtml(teas, have) : "") + backHtml();
    const under = found.panel.querySelector('[class*="LoadoutsPanel_equipment"]');
    let box = old.find((b) => found.panel.contains(b));
    for (const b of old) if (b !== box) b.remove();
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-gear-box";
        enableTapTips(box); // each skill's part, on a tap
        if (under) under.insertAdjacentElement("afterend", box);
        else found.panel.appendChild(box);
    }
    if (box.dataset.html !== html) {
        box.dataset.html = html;
        box.innerHTML = html;
    }
}

function setMark(el, value, title, marked) {
    if (el.dataset.mwiaSlot !== value) el.dataset.mwiaSlot = value;
    if (el.title !== title) el.title = title;
    marked.add(el);
}

// The panel's abilities against the slots advised, slot by slot: the special slot, then the normal
// slots from the left, empty ones counted (the slots' order is the casting order).
// Green: in its slot; amber: advised, but for another slot; red: not advised. A slot that should
// hold something else remembers what (g.slotWant), so the picker it opens shows that one.
// special: hrid or null; normal: the normal slots' hrids (nulls left out); green: mark the right ones too.
function markAbilities(found, special, normal, marked, label, green = true) {
    const want = normal.filter(Boolean);
    const advised = new Set([special, ...want].filter(Boolean));
    const where = (hrid) => (hrid === special ? "the special slot" : `slot ${want.indexOf(hrid) + 1}`);
    let next = 0;
    for (const slot of found.abilities.places || found.abilities.slots) {
        const target = slot.special ? special : want[next++] || null;
        if (!slot.hrid) {
            // An empty slot the advice fills: it glows green, and the picker it opens shows what goes in.
            if (!target) continue;
            g.slotWant.set(slot.el, target);
            const title = `Put ${abilityName(target)} here – ${label}'s order: ${want.map(abilityName).join(" → ")} (MWI Advisor)`;
            if (slot.el.dataset.mwiaSlot !== "advised") slot.el.dataset.mwiaSlot = "advised";
            if (slot.el.title !== title) slot.el.title = title;
            marked.add(slot.el);
            continue;
        }
        const value = slot.hrid === target ? "right" : advised.has(slot.hrid) ? "moved" : "wrong";
        if (target && value !== "right") g.slotWant.set(slot.el, target);
        if (value === "right" && !green) continue;
        const instead = target && value !== "right" ? `; ${abilityName(target)} goes here` : "";
        const title =
            value === "right"
                ? `${abilityName(slot.hrid)}: as ${label} says (MWI Advisor)`
                : value === "moved"
                  ? `${abilityName(slot.hrid)} goes in ${where(slot.hrid)} – ${label}'s order: ${want.map(abilityName).join(" → ")}${instead} (MWI Advisor)`
                  : `Take out ${abilityName(slot.hrid)} – ${label} doesn't use it${instead} (MWI Advisor)`;
        if (slot.el.dataset.mwiaSlot !== value) slot.el.dataset.mwiaSlot = value;
        if (slot.el.title !== title) slot.el.title = title;
        marked.add(slot.el);
    }
}

// The normal slots' abilities of a setup ({ hrid } entries, the special slot first), nulls left out.
const normalOf = (abilities) => (abilities || []).slice(1).map((a) => a?.hrid || null).filter(Boolean);
// A loadout's normal slots as it holds them, empty slots kept but for those at the end.
function slotOrder(profile) {
    const list = profile.slotAbilities ? profile.slotAbilities.slice(1) : normalOf(profile.abilities);
    while (list.length && !list[list.length - 1]) list.pop();
    return list;
}

// The plan's loadout: slots it keeps glow green, slots it changes red (amber: an ability for another slot); what to put in, wear
// and set the triggers of is listed. planned: { setupId, phase } (the first combat phase).
const planLine = (html) => `<div class="mwia-guide-note mwia-guide-low">✗ ${html}</div>`;

function planBoxHtml(found, planned, loadout, marked) {
    const want = planned.phase.loadout;
    const data = getClientData();
    const wantAbilities = new Set((want.abilities || []).map((a) => a?.hrid).filter(Boolean));
    const wantItems = new Set([...(want.drinks || []), ...(want.food || [])].filter(Boolean));
    const mark = (slots, keep, label) => {
        for (const slot of slots) {
            if (!slot.hrid) continue;
            const right = keep.has(slot.hrid);
            const value = right ? "right" : "wrong";
            const title = right ? `${label(slot.hrid)}: as the ⚔ plan says (MWI Advisor)` : `Take out ${label(slot.hrid)} – the ⚔ plan doesn't use it (MWI Advisor)`;
            if (slot.el.dataset.mwiaSlot !== value) slot.el.dataset.mwiaSlot = value;
            if (slot.el.title !== title) slot.el.title = title;
            marked.add(slot.el);
        }
    };
    const wantOrder = normalOf(want.abilities);
    markAbilities(found, want.abilities?.[0]?.hrid || null, wantOrder, marked, "the ⚔ plan");
    mark(found.consumables.slots, wantItems, itemName);
    g.pick = { want: new Set([...wantAbilities, ...wantItems]), label: "the ⚔ plan" };
    const shownAbilities = new Set(found.abilities.slots.map((s) => s.hrid));
    const shownItems = new Set(found.consumables.slots.map((s) => s.hrid));
    const lines = [];
    const putIn = [...[...wantAbilities].filter((h) => !shownAbilities.has(h)).map(abilityName), ...[...wantItems].filter((h) => !shownItems.has(h)).map(itemName)];
    if (putIn.length) lines.push(planLine(`<b>Put in:</b> ${esc(putIn.join(", "))}`));
    if (found.abilities.slots.some((s) => s.el.dataset.mwiaSlot === "moved")) lines.push(planLine(`<b>In this order:</b> ${esc(wantOrder.map(abilityName).join(" → "))} <span class="mwia-guide-dim">(the slots from the left)</span>`));
    const profile = g.deps.profileOf(loadout);
    if (profile && data) {
        const wear = [];
        for (const [slot, w] of Object.entries(want.equipment || {})) {
            const has = profile.equipment?.[slot];
            if (!w || (has && has.hrid === w.hrid && (has.enhancementLevel || 0) >= (w.enhancementLevel || 0))) continue; // a higher +level does as well
            wear.push(`${itemName(w.hrid)}${w.enhancementLevel ? ` +${w.enhancementLevel}` : ""}`);
        }
        if (wear.length) lines.push(planLine(`<b>Wear:</b> ${esc(wear.join(", "))}`));
        const triggers = [...wantAbilities, ...wantItems].filter((hrid) => {
            const map = hrid.startsWith("/abilities/") ? "abilityTriggers" : "consumableTriggers";
            const w = want[map]?.[hrid];
            return w && JSON.stringify(cleanTriggers(w)) !== JSON.stringify(cleanTriggers(profile[map]?.[hrid] || []));
        });
        if (triggers.length) lines.push(planLine(`<b>Set the triggers of:</b> ${esc(triggers.map((h) => (h.startsWith("/abilities/") ? abilityName(h) : itemName(h))).join(", "))} <span class="mwia-guide-dim">(⚙, then ▶ Fill in and Save)</span>`));
    }
    const zone = planned.phase.zone;
    const intro = `<div class="mwia-guide-note">The ⚔ plan's loadout <b>${esc(loadout.name || "Loadout")}</b>, to fight in <b>${fightName(zone)}</b>. Green: as the plan says; amber: in another slot; red: take it out.</div>`;
    const body = lines.length ? lines.join("") : `<div class="mwia-guide-note">✓ Everything as the plan says.</div>`;
    return `<div class="mwia-guide-head"><b>⚔ Combat plan</b> <span>MWI Advisor</span></div>` + intro + body;
}

// What a loadout (its profile) lacks of an advised setup ({ abilities, abilityTriggers, equipment }): a line each.
function changeLines(profile, want, data) {
    const lines = [];
    const wantAbilities = new Set(want.abilities.filter(Boolean).map((a) => a.hrid));
    const wantOrder = normalOf(want.abilities);
    const has = new Set((profile.abilities || []).filter(Boolean).map((a) => a.hrid));
    const putIn = [...wantAbilities].filter((h) => !has.has(h));
    const takeOut = [...has].filter((h) => !wantAbilities.has(h));
    if (putIn.length) lines.push(planLine(`<b>Put in:</b> ${esc(putIn.map(abilityName).join(", "))}`));
    if (takeOut.length) lines.push(planLine(`<b>Take out:</b> ${esc(takeOut.map(abilityName).join(", "))}`));
    // The slots from the left, as marked in the panel (the casting order but for abilities without a cooldown, which the game casts last).
    const order = slotOrder(profile);
    if (!putIn.length && !takeOut.length && wantOrder.length > 1 && wantOrder.join() !== order.join()) {
        lines.push(planLine(`<b>In this order:</b> ${esc(wantOrder.map(abilityName).join(" → "))} <span class="mwia-guide-dim">(the slots from the left)</span>`));
    } else if (putIn.length && wantOrder.length > 1) lines.push(`<div class="mwia-guide-note mwia-guide-dim">Order from the left: ${esc(wantOrder.map(abilityName).join(" → "))}</div>`);
    const triggers = [...wantAbilities].filter((h) => has.has(h) && JSON.stringify(cleanTriggers(want.abilityTriggers[h] || [])) !== JSON.stringify(abilityTriggers(profile, h, data)));
    if (triggers.length) lines.push(planLine(`<b>Set the triggers of:</b> ${esc(triggers.map(abilityName).join(", "))} <span class="mwia-guide-dim">(⚙, then ▶ Fill in and Save)</span>`));
    const wear = [];
    for (const [slot, w] of Object.entries(want.equipment || {})) {
        const now = profile.equipment?.[slot];
        if (!w || (now && now.hrid === w.hrid && (now.enhancementLevel || 0) >= (w.enhancementLevel || 0))) continue; // a higher +level does as well
        wear.push(`${itemName(w.hrid)}${w.enhancementLevel ? ` +${w.enhancementLevel}` : ""}`);
    }
    if (wear.length) lines.push(planLine(`<b>Wear:</b> ${esc(wear.join(", "))}`));
    return lines;
}

// 🩹 The Trial healer's advice for the loadout picked there, as the ⚔ plan's: slots green, amber or red, what
// to put in, the order, the triggers and the gear – against the loadout as it is now. A trial uses no drinks or food.
function trialBoxHtml(found, loadout, trial, marked) {
    const when = trial.at ? new Date(trial.at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const head = `<div class="mwia-guide-head"><b>🩹 Trial healer</b> <span>MWI Advisor${when ? ` · Pi, ${esc(when)}` : ""}</span></div>`;
    const dim = (text) => `<div class="mwia-guide-note mwia-guide-dim">${text}</div>`;
    if (!trial.at) return head + dim("No result from your Pi for this loadout yet – see 🩹 in the advisor.");
    const data = getClientData();
    const profile = data ? g.deps.profileOf(loadout) : null;
    if (!profile) {
        g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] loadout panel", error)).finally(() => (g.loading = null));
        return head + dim("Loading the game data…");
    }
    const advice = trial.advice();
    const wantAbilities = advice.abilities.filter(Boolean).map((a) => a.hrid);
    // An ability whose triggers it leaves alone: as they are now (▶ Fill in would else take the ⚔ plan's).
    const want = { ...advice, abilityTriggers: Object.fromEntries(wantAbilities.map((h) => [h, advice.abilityTriggers[h] || abilityTriggers(profile, h, data)])) };
    const label = "the 🩹 advice";
    g.laby = { loadoutId: loadout.id, setup: want };
    g.pick = { want: new Set(wantAbilities), label };
    markAbilities(found, want.abilities[0]?.hrid || null, normalOf(want.abilities), marked, label);
    const lines = changeLines(profile, want, data);
    const learn = wantAbilities.filter((h) => !profile.learnedAbilities?.[h]);
    if (learn.length) lines.push(planLine(`<b>Learn first:</b> ${esc(learn.map(abilityName).join(", "))}`));
    return (
        head +
        `<div class="mwia-guide-note">To heal the most in <b>${esc(trial.name || "the guild's trial")}</b>. Green: right; amber: in another slot; red: take it out.</div>` +
        (lines.length ? lines.join("") : `<div class="mwia-guide-note">✓ Everything as the 🩹 advice says.</div>`) +
        (advice.buys ? dim("What to buy: 🩹 in the advisor.") : "")
    );
}

// The Pi's Labyrinth build for this loadout: slots it keeps green, the rest red, and what to put
// in, the order, the triggers and the gear listed – compared with the loadout as it is now, so
// it turns green as you change it. Drinks and food aren't used in the Labyrinth (only its crates).
function labyBoxHtml(found, loadout, marked, isPlans) {
    const head = (note) => `<div class="mwia-guide-head"><b>🌀 Labyrinth build</b> <span>MWI Advisor${note ? " · " + note : ""}</span></div>`;
    const lab = g.deps.labyrinth?.() || {};
    const nowButton = (label) => `<button class="mwia-guide-cart" data-loadout-laby-now="1" ${lab.waiting || lab.sending || g.deps.busy() ? "disabled" : ""}>${label}</button>`;
    if (!lab.linked) return head("") + `<div class="mwia-guide-note mwia-guide-dim">The Labyrinth builds are worked out on your Pi – link it in the advisor's settings.</div>`;
    if (!lab.works) return head("") + `<div class="mwia-guide-note mwia-guide-dim">Your Pi doesn't work out the Labyrinth yet – update it (git pull, docker compose up -d --build).</div>`;
    const result = lab.result;
    // Its own build, or while the Pi hasn't built it (a loadout just made) that of a loadout of its style.
    const data0 = getClientData();
    const profile0 = data0 ? g.deps.profileOf(loadout) : null;
    if (data0 && !profile0 && result?.builds?.length) g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] loadout panel", error)).finally(() => (g.loading = null));
    const { entry, borrowed } = labyrinthBuildFor(result?.builds, loadout.id, profile0, data0);
    const name = esc(loadout.name || "Loadout");
    const running = lab.waiting ? `<div class="mwia-guide-note mwia-guide-dim">The Pi is working on it now${lab.status?.progress ? ` (${esc(lab.status.progress.stage)} ${Math.round((100 * lab.status.progress.done) / Math.max(1, lab.status.progress.total))}%)` : ""}.</div>` : "";
    if (!entry || (!entry.build && !entry.error)) {
        return head("") + `<div class="mwia-guide-note">The Pi hasn't built <b>${name}</b> for the Labyrinth yet. It does every night from now on, or now (it takes a while; you can close the game meanwhile).</div>` + running + (lab.waiting ? "" : nowButton("▶ Work it out on the Pi now"));
    }
    if (entry.error) return head("") + `<div class="mwia-guide-note mwia-guide-low">The Pi could not build it: ${esc(entry.error)}</div>` + running + nowButton("▶ Try again on the Pi");
    const build = entry.build;
    const when = result.at ? new Date(result.at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "";
    const rooms = (result.lab?.monsters || []).filter((m) => m.setupId === loadout.id).map((m) => monsterName(m.hrid));
    const targets = (build.targets || []).map(monsterName);
    let html = head(when ? `Pi, ${esc(when)}` : "");
    if (borrowed) html += `<div class="mwia-guide-note">The Pi hasn't built <b>${name}</b> yet: this is the build of <b>${esc(entry.setupName || "another loadout")}</b>, the same style. The Pi builds ${name} itself ${lab.waiting ? "now" : "tonight, or now"}${loadoutPurpose(loadout) === "labyrinth" ? ` – and no other ${esc(build.style || "")} loadout unless it is marked 🌀 too` : ""}.</div>`;
    html += `<div class="mwia-guide-note">For the ${esc(build.style || "")} rooms: <b>${esc(targets.join(", ") || "–")}</b>. 2-minute duels from full HP and mana – no XP, no loot.</div>`;
    if (!build.setup) {
        return html + `<div class="mwia-guide-note mwia-guide-dim">Built by an older advisor: the abilities' order and triggers come with the Pi's next run.</div>` + running + (lab.waiting ? "" : nowButton("▶ Work it out on the Pi now"));
    }
    const want = build.setup;
    const data = getClientData();
    const profile = g.deps.profileOf(loadout);
    if (!profile || !data) {
        g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] loadout panel", error)).finally(() => (g.loading = null));
        return html + `<div class="mwia-guide-note mwia-guide-dim">Loading the game data…</div>`;
    }
    g.laby = { loadoutId: loadout.id, setup: want };
    const wantAbilities = new Set(want.abilities.filter(Boolean).map((a) => a.hrid));
    g.pick = { want: wantAbilities, label: "the Labyrinth build" };
    const wantOrder = normalOf(want.abilities);
    markAbilities(found, want.abilities[0]?.hrid || null, wantOrder, marked, "the Labyrinth build");
    const lines = changeLines(profile, want, data);
    const buy = labyCart(build);
    html += lines.length ? lines.join("") : `<div class="mwia-guide-note">✓ Everything as the Labyrinth build says.</div>`;
    const gain = (build.picks || []).reduce((sum, p) => sum + (p.levels || 0), 0);
    if (build.picks?.length) html += `<div class="mwia-guide-note mwia-guide-dim">All of it ≈ +${gain.toFixed(1)} room levels on those rooms (${build.picks.length} change${build.picks.length === 1 ? "" : "s"}; the Labyrinth tab lists each).</div>`;
    if (buy.length) html += `<div class="mwia-guide-hours">${cartButton(buy, null)}</div>`;
    if (borrowed && !lab.waiting) html += `<div class="mwia-guide-hours">${nowButton(`▶ Build ${name} on the Pi now`)}</div>`;
    html += `<div class="mwia-guide-note mwia-guide-dim">Drinks and food: the Labyrinth only uses its crates. ${rooms.length ? `The room check picks ${name} for ${esc(rooms.join(", "))}` : borrowed ? `The room check hasn't seen ${name} yet` : `The room check picks another loadout for every room type now`} – set it for those room types in the game's Labyrinth automation.</div>`;
    if (isPlans) html += `<div class="mwia-guide-note mwia-guide-low">${name} is the ⚔ plan's loadout too, and the plan and the Labyrinth want other abilities and triggers: a loadout of its own for the Labyrinth saves switching back and forth.</div>`;
    return html + running + statusHtml();
}

// What the Labyrinth build buys: gear not owned (not to be enhanced yourself) and ability books.
function labyCart(build) {
    const items = [];
    if (build.starter && !build.starter.owned) items.push({ hrid: build.starter.hrid, quantity: 1, enhancementLevel: build.starter.enhancementLevel || 0 });
    for (const p of build.picks || []) {
        if (p.kind === "gear" && !p.owned && !p.enhance) items.push({ hrid: p.hrid, quantity: 1, enhancementLevel: p.enhancementLevel || 0 });
        if ((p.kind === "ability" || p.kind === "abilityLevel") && p.cost && p.bookHrid) items.push({ hrid: p.bookHrid, quantity: p.books || 1, enhancementLevel: 0 });
    }
    return items;
}

const fightName = (fight) => esc(actionName(fight.zoneHrid) || fight.zoneHrid.split("/").pop()) + (fight.tier ? ` T${fight.tier}` : "");
const head = (note) => `<div class="mwia-guide-head"><b>🧭 Loadout for your next fight</b> <span>MWI Advisor${note ? " · " + note : ""}</span></div>`;

function boxHtml(found, fight, chosen, shown, marked, isPlans = false) {
    const { loadout, why } = chosen;
    const name = esc(loadout.name || "Loadout");
    // Another loadout open (or one without abilities and food): say which one the fight uses.
    if ((shown && shown.id !== loadout.id) || !found.combat) {
        return head(fightName(fight)) + `<div class="mwia-guide-note">Your next fight, <b>${fightName(fight)}</b>, uses <b>${name}</b> (${why}${isPlans ? "; the ⚔ combat plan's loadout" : ""}). Open that loadout for ${isPlans ? "what the plan puts in it" : "its abilities, drinks and food"}.</div>`;
    }
    const settings = g.deps.settings();
    const profile = g.deps.profileOf(loadout);
    if (!profile) {
        g.loading ||= g.deps.prepare().then(scheduleScan, (error) => console.warn("[MWI Advisor] loadout panel", error)).finally(() => (g.loading = null));
        return head(fightName(fight)) + `<div class="mwia-guide-note mwia-guide-dim">Loading the game data…</div>`;
    }
    const sig = setupSig(profile, fight, settings);
    const known = adviceFor(sig);
    // What was read in the panel, to tell why it matched no loadout.
    const read = [...found.abilities.slots.map((s) => abilityName(s.hrid)), ...found.consumables.slots.map((s) => itemName(s.hrid))];
    const readText = read.length > 12 ? `${read.slice(0, 12).join(", ")} and ${read.length - 12} more` : read.join(", ");
    const unsure = shown ? "" : `<div class="mwia-guide-note mwia-guide-dim">Can't tell which saved loadout this is (${found.name ? `named “${esc(found.name)}”, ` : ""}read: ${esc(readText || "nothing")}); the advice is for <b>${name}</b> as saved.</div>`;
    const intro = `<div class="mwia-guide-note">Next fight: <b>${fightName(fight)}</b> with <b>${name}</b> <span class="mwia-guide-dim">(${why})</span></div>`;
    if (!known) {
        if (g.running?.sig === sig) {
            const pct = g.running.total ? Math.round((100 * g.running.done) / g.running.total) : 0;
            return head("simulating") + intro + unsure + `<div class="mwia-guide-note">Simulating this loadout in ${fightName(fight)}… round ${Math.min(g.running.round, LOADOUT_ROUNDS)} of at most ${LOADOUT_ROUNDS}, ${pct}%</div><div class="mwia-guide-note mwia-guide-dim">A round stops early once nothing more helps. You can keep playing meanwhile.</div>`;
        }
        const failed = g.failed.get(sig);
        if (failed) return head("") + intro + unsure + `<div class="mwia-guide-note mwia-guide-low">Could not work it out: ${esc(failed)}</div>` + againButton("Try again");
        if (!g.running && !g.deps.busy()) start(loadout, fight, profile, sig);
        else waitAndLook();
        return head("") + intro + unsure + `<div class="mwia-guide-note mwia-guide-dim">${g.running ? "Waiting for the other loadout's simulation…" : "Waiting for the advisor's other analysis…"}</div>`;
    }
    return head(ageText(known.entry.at)) + intro + unsure + adviceHtml(known, shown ? found : null, marked) + statusHtml();
}

function waitAndLook() {
    clearTimeout(g.retry);
    g.retry = setTimeout(scheduleScan, WAIT_MS);
}

function start(loadout, fight, profile, sig) {
    g.running = { sig, done: 0, total: 0, round: 1 };
    g.status = "";
    const settings = { ...g.deps.settings() };
    g.deps
        .analyze(loadout, { zoneHrid: fight.zoneHrid, tier: fight.tier }, (done, total, round) => {
            g.running = { sig, done, total, round };
            scheduleScan();
        })
        .then((result) => {
            const entry = adviceEntry(result, fight, loadout, settings);
            entry.sig = sig; // as the panel worked it out, so it is found again
            store(entry);
        })
        .catch((error) => g.failed.set(sig, error?.message || String(error)))
        .finally(() => {
            g.running = null;
            scheduleScan();
        });
}

const ageText = (at) => {
    const hours = Math.max(0, (Date.now() - at) / 3600000);
    return hours < 1 ? "simulated less than an hour ago" : hours < 48 ? `simulated ${Math.round(hours)} h ago` : `simulated ${Math.round(hours / 24)} days ago`;
};

function itemLine(kind, text, extra = "") {
    const mark = { keep: "✓", add: "➕ Put in", remove: "➖ Take out" }[kind];
    return `<li class="mwia-guide-${kind}">${mark} ${text}${extra ? ` <span>${extra}</span>` : ""}</li>`;
}

// Lines for one kind of slot: what stays, what to put in, what to take out.
function part(title, final, start, label, extra = () => "") {
    const want = final.filter(Boolean);
    const now = start.filter(Boolean);
    const lines = [...want.map((h) => itemLine(now.includes(h) ? "keep" : "add", esc(label(h)), extra(h))), ...now.filter((h) => !want.includes(h)).map((h) => itemLine("remove", esc(label(h))))];
    return lines.length ? `<div class="mwia-guide-sub">${title}</div><ul class="mwia-guide-list">${lines.join("")}</ul>` : "";
}

function gainText(entry) {
    const { before, after } = entry;
    if (!before || !after) return "";
    const pct = (a, b) => (b > 0 ? Math.round((100 * (a - b)) / b) : 0);
    const xp = pct(after.xp, before.xp);
    const profit = after.profit - before.profit;
    const sign = (v) => (v > 0 ? "+" : v < 0 ? "−" : "±");
    const deaths = after.deaths > 0.05 ? `, ${after.deaths.toFixed(1)} deaths/h` : "";
    return `<b class="${xp >= 0 ? "mwia-ok" : "mwia-guide-low"}">${sign(xp)}${Math.abs(xp)}% XP</b>, <b class="${profit >= 0 ? "mwia-ok" : "mwia-guide-low"}">${sign(profit)}${shortCoins(Math.abs(profit) * 24)}/day profit</b>${deaths} over the loadout as it is`;
}

function adviceHtml(known, found, marked) {
    const { entry, done } = known;
    const { start, final } = entry;
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const unchanged = done || (same(start.abilities.filter(Boolean), final.abilities.filter(Boolean)) && same(start.special, final.special) && same(start.drinks.filter(Boolean).sort(), final.drinks.filter(Boolean).sort()) && same(start.food.filter(Boolean).sort(), final.food.filter(Boolean).sort()));
    const perHour = (h) => entry.after.consumables[h] || 0;
    const stock = (h) => {
        const need = Math.ceil(perHour(h) * 8);
        const text = `${n(have(h))} in inventory${perHour(h) ? `, ${n(perHour(h))}/h` : ""}`;
        return have(h) < need ? `<b class="mwia-guide-low">${text}</b>` : text;
    };
    const from = done ? final : start;
    // The slots' order is the casting order: say it when it changes.
    const order = final.abilities.filter(Boolean);
    const newOrder = order.length > 1 && !same(order, from.abilities.filter(Boolean));
    let html =
        part("Abilities", [final.special, ...final.abilities], [from.special, ...from.abilities], abilityName) +
        (newOrder ? `<div class="mwia-guide-note">In this order: <b>${order.map((h) => esc(abilityName(h))).join(" → ")}</b></div>` : "") +
        part("Drinks", final.drinks, from.drinks, itemName, stock) +
        part("Food", final.food, from.food, itemName, stock);
    html += `<div class="mwia-guide-note">${unchanged ? "✓ This loadout is the best the advisor found for this fight." : `Change it as above and save the loadout: ${gainText(entry)}.`}</div>`;
    if (found) markSlots(found, final, marked);
    const buttons = CART_HOURS.map((hours) => cartButton(cartItems(entry, hours), hours)).join(" ");
    html += `<div class="mwia-guide-sub">Drinks and food for <span>· at the simulated pace, less what you have</span></div><div class="mwia-guide-hours">${buttons}</div>`;
    return html + againButton("↻ Simulate again");
}

const againButton = (label) => `<button class="mwia-guide-cart" data-loadout-again="1">${label}</button>`;
const statusHtml = () => (g.status ? `<div class="mwia-guide-status">${esc(g.status)}</div>` : "");

function cartButton(items, hours) {
    if (!items.length) return `<button class="mwia-guide-cart" disabled title="You have enough for ${hours} h">✓ ${hours} h</button>`;
    const title = items.map((i) => `${i.quantity} ${itemName(i.hrid)}${i.enhancementLevel ? ` +${i.enhancementLevel}` : ""}`).join(", ");
    return `<button class="mwia-guide-cart" data-loadout-cart="${esc(JSON.stringify(items))}" title="Adds to the 🛒 cart: ${esc(title)}">🛒 ${hours === null ? "What to buy" : `${hours} h`}</button>`;
}

// Red: an ability, drink or food in the panel that the advice takes out; amber: an ability it moves to another slot.
function markSlots(found, final, marked) {
    const abilities = new Set([final.special, ...final.abilities].filter(Boolean));
    const consumables = new Set([...final.drinks, ...final.food].filter(Boolean));
    g.pick = { want: new Set([...abilities, ...consumables]), label: "the advice" };
    const check = (slots, keep, label) => {
        for (const slot of slots) {
            if (!slot.hrid || keep.has(slot.hrid)) continue;
            const title = `Take out ${label(slot.hrid)} (MWI Advisor)`;
            if (slot.el.dataset.mwiaSlot !== "wrong") slot.el.dataset.mwiaSlot = "wrong";
            if (slot.el.title !== title) slot.el.title = title;
            marked.add(slot.el);
        }
    };
    markAbilities(found, final.special || null, final.abilities || [], marked, "the advice", false);
    check(found.consumables.slots, consumables, itemName);
}

// ---------- the game's picker for a slot ----------
// A tap on a slot opens the game's list of what can go in it, "Remove" first. While a box advises
// the loadout, what it puts in and the panel lacks glows green there; when the slot tapped holds
// something the advice takes out (red) and nothing it wants is in the list, Remove glows instead.

// The picker: { root, remove (Remove's box, null without one), options: [{ el, hrid }] } – outside
// the panel's slots. The game's selector menu (ItemSelector_menu for drinks and food, as on the tea
// slots), else the box around a "Remove" choice with icons beside it.
export function findPicker(found, doc = document) {
    const data = getClientData();
    if (!data) return null;
    const inPanel = [...found.abilities.slots, ...found.consumables.slots].map((s) => s.el);
    const roots = [...doc.querySelectorAll('[class*="Selector_menu"]')].filter((el) => visible(el) && !ours(el));
    const texts = doc.evaluate(".//text()[normalize-space()='Remove']", doc.body, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
    for (let i = 0; i < texts.snapshotLength; i++) {
        const label = texts.snapshotItem(i).parentElement;
        if (!label || ours(label) || !visible(label)) continue;
        let root = label.parentElement;
        for (let k = 0; root && root !== doc.body && k < 6 && !root.querySelector("svg use"); k++) root = root.parentElement;
        if (root && root !== doc.body && !roots.some((r) => r.contains(root) || root.contains(r))) roots.push(root);
    }
    for (const root of roots) {
        if (root.contains(found.panel) || inPanel.some((el) => root.contains(el) || el.contains(root))) continue;
        const options = [];
        for (const use of root.querySelectorAll("svg use")) {
            if (ours(use)) continue;
            const href = use.getAttribute("href") || use.getAttribute("xlink:href") || "";
            const id = href.split("#")[1];
            if (!id) continue;
            const kind = /abilit/i.test(href) ? "abilities" : "items";
            const hrid = `/${kind}/${id}`;
            if (!(kind === "abilities" ? data.abilityDetailMap?.[hrid] : data.itemDetailMap?.[hrid])) continue;
            let el = use.closest("svg");
            for (let up = el.parentElement; up && up !== root && up.querySelectorAll("svg").length === 1; up = up.parentElement) el = up;
            options.push({ el, hrid });
        }
        if (!options.length || options.length > 60) continue;
        const label = [...root.querySelectorAll("*")].find((el) => ownText(el) === "Remove" && !ours(el));
        let remove = label || null;
        for (let up = label?.parentElement; up && up !== root && !up.querySelector("svg"); up = up.parentElement) remove = up;
        return { root, remove, options };
    }
    return null;
}

const TAP_KEPT_MS = 60 * 1000;

function markPicker(found, marked) {
    const pick = g.pick;
    if (!pick?.want) return;
    const tap = g.tapped && Date.now() - g.tapped.at < TAP_KEPT_MS ? g.tapped : null;
    const tapped = tap?.state || null;
    if (tapped === "right") return; // a slot that is as it should be: nothing to change there
    const picker = findPicker(found);
    if (!picker) return;
    // A slot that should hold another ability (one in another slot, too): that one glows, if the list has it.
    const own = tap?.want && picker.options.find((o) => o.hrid === tap.want);
    if (own) {
        const title = `${abilityName(own.hrid)}: ${pick.label} puts it in this slot (MWI Advisor)`;
        if (own.el.dataset.mwiaSlot !== "advised") own.el.dataset.mwiaSlot = "advised";
        if (own.el.title !== title) own.el.title = title;
        marked.add(own.el);
        return;
    }
    const shown = new Set([...found.abilities.slots, ...found.consumables.slots].map((s) => s.hrid));
    const set = (el, title) => {
        if (el.dataset.mwiaSlot !== "advised") el.dataset.mwiaSlot = "advised";
        if (el.title !== title) el.title = title;
        marked.add(el);
    };
    const name = (hrid) => (hrid.startsWith("/abilities/") ? abilityName(hrid) : itemName(hrid));
    const advised = picker.options.filter((o) => pick.want.has(o.hrid) && !shown.has(o.hrid));
    for (const o of advised) set(o.el, `${name(o.hrid)}: ${pick.label} puts it in (MWI Advisor)`);
    if (!advised.length && tapped === "wrong" && picker.remove) set(picker.remove, `Remove: ${pick.label} takes it out (MWI Advisor)`);
}

function unmark(el) {
    delete el.dataset.mwiaSlot;
    el.removeAttribute("title");
}

async function onClick(event) {
    // Which slot of the panel was tapped, for the picker it opens.
    if (g.panel?.contains(event.target) && !ours(event.target)) {
        const slot = event.target.closest?.("[data-mwia-slot]");
        const inPanel = slot && g.panel.contains(slot);
        g.tapped = { at: Date.now(), state: inPanel ? slot.dataset.mwiaSlot : "empty", want: inPanel ? g.slotWant.get(slot) || null : null };
    }
    const purpose = event.target.closest?.(".mwia-loadout-box [data-loadout-purpose]");
    if (purpose) {
        event.preventDefault();
        event.stopPropagation();
        setPurpose(purpose.dataset.loadoutId, purpose.dataset.loadoutPurpose);
        scheduleScan();
        return;
    }
    const now = event.target.closest?.(".mwia-loadout-box [data-loadout-laby-now]");
    if (now) {
        event.preventDefault();
        event.stopPropagation();
        g.status = "";
        Promise.resolve(g.deps.labyrinthNow?.())
            .catch((error) => (g.status = error?.message || String(error)))
            .finally(scheduleScan);
        scheduleScan();
        return;
    }
    const again = event.target.closest?.(".mwia-loadout-box [data-loadout-again]");
    if (again) {
        event.preventDefault();
        event.stopPropagation();
        forget();
        scheduleScan();
        return;
    }
    const gear = event.target.closest?.(".mwia-gear-box [data-gear-cart]");
    const button = gear || event.target.closest?.(".mwia-loadout-box [data-loadout-cart]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    const say = (text) => (gear ? (g.gearStatus = text) : (g.status = text));
    const names = (list) => list.map((i) => itemName(i.hrid)).join(", ");
    try {
        const outcome = await g.deps.addToCart(JSON.parse(gear ? gear.dataset.gearCart : button.dataset.loadoutCart));
        const parts = [];
        if (outcome.added.length) parts.push(`added ${names(outcome.added)}`);
        if (outcome.updated.length) parts.push(`topped up ${names(outcome.updated)}`);
        if (outcome.present.length) parts.push(`${names(outcome.present)} already in the cart`);
        if (outcome.failed.length) parts.push(`could not add ${names(outcome.failed)}`);
        say("Cart: " + parts.join("; ") + ".");
    } catch (error) {
        say(error.message);
    }
    scheduleScan();
}

// "Simulate again": the advice for the setup the panel shows goes, and so does a failure.
function forget() {
    const fight = queuedFight(state.character);
    const chosen = fight ? fightLoadout(state.character, fight) : null;
    const profile = chosen ? g.deps.profileOf(chosen.loadout) : null;
    if (!profile) return;
    const sig = setupSig(profile, fight, g.deps.settings());
    g.failed.delete(sig);
    g.status = "";
    try {
        localStorage.setItem(STORE_KEY, JSON.stringify(stored().filter((e) => e.sig !== sig && e.finalSig !== sig)));
    } catch {
        // nothing kept to forget
    }
}
