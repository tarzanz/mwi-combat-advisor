// ⚡ Quick wins on the Skilling tab's All skills (quick-wins.js does the sums): a line on top of
// the list that opens to the purchases, over every skill, that pay for themselves within five days
// of use, and 👕 a line for the skills worth a loadout of their own. Worked out a skill at a time
// between the page's own work, kept until your levels, gear, loadouts, settings or the prices change.

import { getClientData, itemName, marketBids, marketEntry, marketListings, pricesFile, pricesStamp } from "./game-data.js";
import { state } from "./game-state.js";
import { esc, listRow, shortCoins } from "./format.js";
import { LEVELING_SKILLS, SKILLING_SKILLS, heldStock } from "./skilling.js";
import { hoursText, isOpen, payBackRate, quickWinJob, settingsKey, skillLabel, skillingMarket } from "./skilling-ui.js";
import { QUICK, WORN, gearAdvice, ownedLevels, prepareSkill, quickKey, quickWins, skillLoadout, skillUpgrades, timeWorth } from "./quick-wins.js";
import { historyHour } from "./price-history.js";
import { levelsGained } from "./progress-ui.js";

const COIN = "/items/coin";
const BAG = "/items/bag_of_10_cowbells";
const SHOWN = 5;
const WEEK = 7 * 24 * 3600 * 1000;
// Enhancing and Alchemy are slow to work out: only when trained this much (levels) in the last week.
const TRAINED = 0.1;
const STEP_MS = 30;
const SETTLE_MS = 5000;

const Q = { key: "", skills: null, perDay: 0, error: "", running: null, rerender: () => {}, listKey: "", list: null, gear: null, at: 0, run: 0, want: "", timer: null };
const GEAR_KEPT_MS = 5 * 60 * 1000; // a skill window is content with sums this old

export function startQuickWins({ rerender }) {
    Q.rerender = rerender;
}

const skillsNow = () => [...SKILLING_SKILLS, ...LEVELING_SKILLS.filter((skill) => levelsGained(skill, WEEK) >= TRAINED)];

const keyNow = (settings, skills) => [quickKey(skills, { character: state.character, items: state.items, data: getClientData() }), pricesFile(), historyHour(), settingsKey(settings)].join("|");

function work(settings, key, skills) {
    Q.running = key;
    const run = ++Q.run; // dropped (drop) when something changes meanwhile
    const prepared = [];
    const done = [];
    let perDay = 0;
    const context = () => ({ character: state.character, items: state.items, data: getClientData(), market: skillingMarket(settings.skillingSellAt) });
    const steps = [
        ...skills.map((skill) => () => {
            const job = quickWinJob(settings, skill);
            const p = job && prepareSkill(skill, job, context());
            if (p) prepared.push(p);
        }),
        () => {
            // Set by hand in 🔨 Make: that; else the best of these days.
            const rate = payBackRate({ ...settings, skillingPayBack: true });
            perDay = timeWorth(prepared, rate?.manual ? rate.perDay : null, rate?.perDay || Infinity);
            const houseLevels = Object.fromEntries(Object.entries(state.character.characterHouseRoomMap || {}).map(([hrid, room]) => [hrid, room?.level || 0]));
            steps.push(...prepared.map((p) => () => done.push(skillUpgrades(p, perDay, { ...context(), listings: marketListings, bids: marketBids, houseLevels }))));
        },
    ];
    const finish = (error = "") => {
        Object.assign(Q, { key, running: null, error, listKey: "" });
        if (!error) Object.assign(Q, { skills: done, perDay, at: Date.now() });
        Q.rerender();
    };
    const next = () => {
        if (run !== Q.run) return;
        try {
            steps.shift()();
        } catch (error) {
            console.warn("[MWI Advisor] quick wins", error);
            return finish(String(error?.message || error));
        }
        if (steps.length) setTimeout(next, STEP_MS);
        else finish();
    };
    setTimeout(next, STEP_MS);
}

function drop() {
    clearTimeout(Q.timer);
    Q.want = "";
    if (Q.running) {
        Q.running = null;
        Q.run++;
    }
}

// Something changed. The first sums start at once; after that only when nothing has changed for
// SETTLE_MS, so you can change several things in a row (a loadout, say) and have it worked out once.
function soon(settings, key, skills) {
    if (!Q.skills) return Q.running ? undefined : work(settings, key, skills);
    if (Q.want === key) return;
    drop();
    Q.want = key;
    Q.timer = setTimeout(() => {
        Q.want = "";
        // Changed again unseen (the panel closed): that change waits its own turn.
        if (state.character && keyNow(settings, skills) === key) work(settings, key, skills);
        else Q.rerender();
    }, SETTLE_MS);
}

// The list now (the last one while a new one is worked out), or null.
function listNow(settings) {
    if (!state.character || !getClientData() || !pricesStamp()) return null;
    const skills = skillsNow();
    const key = keyNow(settings, skills);
    if (Q.key === key) drop();
    else if (Q.running !== key) soon({ ...settings }, key, skills);
    if (!Q.skills) return null;
    const coins = heldStock(state.character, state.items, COIN).inventory;
    const listKey = `${Q.key}|${Number(coins).toPrecision(2)}`;
    if (Q.listKey !== listKey) {
        const bag = marketEntry(BAG)?.a;
        Q.list = quickWins(Q.skills, { data: getClientData(), coins, cowbell: bag > 0 ? bag / 10 : null });
        Q.gear = gearAdvice(Q.skills, { data: getClientData(), coins });
        Q.listKey = listKey;
    }
    return Q.list;
}

// 👕 What your skills' loadouts should change (gearAdvice's Map), or null while nothing is worked out.
// Slots changed since then, and pieces you no longer have, are left out until the new sums are in.
// relaxed: sums a few minutes old will do, no new ones for them.
export function gearNow(settings, { relaxed = false } = {}) {
    if (relaxed && Q.gear && Q.listKey && Date.now() - Q.at < GEAR_KEPT_MS) return currentGear();
    return listNow(settings) && currentGear();
}

// …as last worked out, starting nothing.
export const gearKnown = () => currentGear();

export const gearRunning = () => !!(Q.running || Q.want);

function currentGear() {
    if (!Q.gear || !state.character || !getClientData()) return null;
    const data = getClientData();
    const owned = ownedLevels(state.items, data);
    const out = new Map();
    for (const [id, advice] of Q.gear) {
        const setup = skillLoadout(advice.skills[0], state.character, state.items, data, owned);
        if (setup.key !== id) continue; // another loadout for it since
        const slots = {};
        for (const [slot, { swap, buy }] of Object.entries(advice.slots)) {
            const now = setup.gear[slot] || null;
            const fits = (w) => w && now?.itemHrid === w.replaces?.itemHrid && now?.enhancementLevel === w.replaces?.enhancementLevel;
            const kept = { swap: fits(swap) && owned[swap.itemHrid]?.includes(swap.enhancementLevel) ? swap : null, buy: fits(buy) ? buy : null };
            if (kept.swap || kept.buy) slots[slot] = kept;
        }
        out.set(id, { ...advice, name: setup.name, slots, swaps: Object.values(slots).filter((s) => s.swap).length });
    }
    return out;
}

// The loadouts with something of yours to swap in: [{ id, name, swaps }]; skill: only the one it is worked in.
export function gearSwaps(settings, skill = null) {
    return [...(gearNow(settings, { relaxed: true })?.values() || [])].filter((l) => l.swaps && (!skill || l.skills.includes(skill)));
}

// For the 🏠 Home tile: { count, first } or null.
export function quickWinStatus(settings) {
    const list = listNow(settings);
    return list ? { count: list.wins.length, first: list.wins[0] ? `${winName(list.wins[0])}: ${backText(list.wins[0])}` : "" } : null;
}

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const plus = (item) => `${itemName(item.itemHrid)}${item.enhancementLevel ? ` +${item.enhancementLevel}` : ""}`;
const winName = (w) => (w.kind === "house" ? `🏠 ${w.name} → level ${w.level}` : plus(w));
const backText = (w) => (w.owned ? "free" : w.days <= 0 ? "at once" : hoursText(w.days * 24));
const cart = (items, title) => `<button class="mwia-cart-btn" data-action="skilling-cart" data-teas="${esc(JSON.stringify(items))}" title="${esc(title)}">🛒</button>`;
const cartItem = (i) => ({ hrid: i.itemHrid, quantity: 1, enhancementLevel: i.enhancementLevel });

function winRow(w) {
    const skills = w.helps.map((h) => skillLabel(h.skill));
    const where = skills.length > 3 ? `${skills.slice(0, 2).join(", ")} +${skills.length - 2} skills` : skills.join(", ") || skillLabel(w.skill);
    const each = w.helps.map((h) => `${skillLabel(h.skill)}: ${w.owned ? "" : `${hoursText(h.days * 24)}, `}worth +${coins(h.gain)}/day`).join("\n");
    const price = w.owned ? `you own it – ${w.loadout === WORN ? "equip it" : `put it in ${esc(w.loadout)}`}` : `<b>${coins(w.price)}</b>${w.kind === "item" && w.price - w.cost > w.price * 0.05 ? ` (${coins(w.cost)} after resale)` : ""}`;
    const lines = [`${price} · <span title="${esc(each)}">${esc(where)}</span> <span class="mwia-dim">· worth +${coins(w.gain)}/day</span>`];
    if (w.first) lines.push(`<span class="mwia-dim">Or +${w.first.enhancementLevel} for ${coins(w.first.price)}: ${hoursText(w.first.days * 24)}</span>`);
    if (w.hurts.length) lines.push(`<span class="mwia-dim">Costs ${w.hurts.map((h) => `${esc(skillLabel(h.skill))} ${coins(-h.gain)}/day`).join(", ")}</span>`);
    const button = w.owned ? "" : w.kind === "house" ? cart(w.materials.filter((m) => m.itemHrid !== COIN).map((m) => ({ hrid: m.itemHrid, quantity: m.count })), "Adds the materials to the 🛒 cart") : cart([cartItem(w)], "Adds it to the 🛒 cart");
    return listRow(esc(winName(w)), `<b class="mwia-ok">${backText(w)}</b>`, lines, button, "mwia-quick-win");
}

function loadoutRow(l) {
    const buy = l.items.filter((i) => !i.owned);
    const lines = [
        l.items.map((i) => `${esc(plus(i))} <span class="mwia-dim">${i.owned ? "(yours)" : coins(i.price)}</span>`).join(" · "),
        `<span class="mwia-dim">${buy.length ? `Gear back in ${hoursText(l.days * 24)}` : "All yours already"}${l.cowbells !== null ? ` · worth a slot up to ${l.cowbells.toLocaleString("en-US")} cowbells` : ""}</span>`,
    ];
    return listRow(esc(skillLabel(l.skill)), `<b class="mwia-ok" title="${esc(`Worth +${coins(l.gain)} a day of ${skillLabel(l.skill)}`)}">+${(l.share * 100).toFixed(1)}%</b>`, lines, buy.length ? cart(buy.map(cartItem), "Adds what you don't own to the 🛒 cart") : "", "mwia-quick-loadout");
}

const fold = (key, cls, summary, body) => `<details class="${cls}" data-open="${key}"${isOpen(key) ? " open" : ""}><summary>${summary}</summary>${body}</details>`;

export function quickWinsHtml(settings) {
    const list = listNow(settings);
    if (!list) return Q.error ? `<p class="mwia-dim">⚡ Quick wins: ${esc(Q.error)}</p>` : `<p class="mwia-dim mwia-quick-wait">⚡ Looking for quick wins in every skill…</p>`;
    const { wins, loadouts, dear } = list;
    const wait = gearRunning() ? ` <span class="mwia-dim" title="Being worked out again">⏳</span>` : "";
    const how = fold("quick-how", "mwia-quick-more", `<span class="mwia-dim">How it is counted</span>`, `<p class="mwia-dim">The time is hours spent on that skill, whatever you train now: what it costs, less what it sells for again at the bid, ÷ what it adds. An XP is worth the gold you give up to get it: what your best gold job (${coins(Q.perDay)}/day) makes more than the skill, per XP – in the skill that earns the most only gold counts. Each skill is measured on the top of its list, in the loadout the game puts on for it. The +level is the highest whose last step still pays back in ${QUICK.limitDays} days. A piece for several skills shows the quickest; house rooms also give every skill a little XP and rare finds. Enhancing and Alchemy are in when you trained them in the last week. Pick a skill above for all its upgrades.</p>`);
    const foot = `${dear ? `<p class="mwia-dim">${dear} more cost${dear === 1 ? "s" : ""} more than your coins.</p>` : ""}${how}`;
    const rows = wins.slice(0, SHOWN).map(winRow).join("");
    const rest = wins.length > SHOWN ? fold("quick-rest", "mwia-quick-more", `Show ${wins.length - SHOWN} more`, `<div class="mwia-rows">${wins.slice(SHOWN).map(winRow).join("")}</div>`) : "";
    let html = fold("quick-wins", "mwia-quick", wins.length ? `<b>⚡ ${wins.length} quick win${wins.length === 1 ? "" : "s"}</b> · ${wins[0].owned ? "the first is free" : `the first pays back in ${backText(wins[0])}`}${wait}` : `⚡ No quick wins now${wait}`, `${rows ? `<div class="mwia-rows">${rows}</div>` : `<p class="mwia-dim">Nothing you can afford pays back within ${QUICK.limitDays} days of use.</p>`}${rest}${foot}`);
    if (loadouts.length) {
        html += fold("quick-loadouts", "mwia-quick", `<b>👕 Own loadout</b> · best for ${esc(skillLabel(loadouts[0].skill))} (+${(loadouts[0].share * 100).toFixed(1)}%)`, `<div class="mwia-rows">${loadouts.map(loadoutRow).join("")}</div><p class="mwia-dim">Skills sharing ${esc(loadouts[0].from)} that would gain from gear the others lose by. The % is of what your time is worth. The cowbells: the most a loadout slot may cost and still pay back, gear and all, within ${QUICK.limitDays} days of that skill.</p>`);
    }
    return html;
}
