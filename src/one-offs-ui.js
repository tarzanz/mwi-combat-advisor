// 💎 One-offs, a tab of its own: expensive items worth making one or a few at
// a time (enhanced first when that pays) – one row each, what it gives over
// your skilling, the sums behind a tap; 🔨 puts it in the Make tab (🛒 the
// parts, 🚂 make them, ⚒ enhance) and follows it here (📒): what it really
// sold for and cost against what was expected. The sums: one-offs.js; the
// follow-up: one-off-log.js.

import { getClientData, itemName, marketBids, marketEntry, marketListings, pricesStamp } from "./game-data.js";
import { onStateChange, orderBookAt, state } from "./game-state.js";
import { esc, listRow, shortCoins } from "./format.js";
import { hasRecipe, makeCosts, makeSources, oneTeaSetup, routeMaterials, treeByBook } from "./make-cost.js";
import { selfEnhanceCosts } from "./enhancing.js";
import { MIN_HOURS, historyVersion, priceSummary, recentHours } from "./price-history.js";
import { DEEP_COINS, freshAsks, makeContext, makeTarget, planTeasMode, timeValue, withBooks } from "./make-ui.js";
import { advisedTeas, isOpen } from "./skilling-ui.js";
import { ONE_OFF, askShare, checkedJob, oneOffJobs, oneOffQuote, recentMarket, sellPrice } from "./one-offs.js";
import { addJob, boughtFor, emptyLog, findJob, finish, freeze, jobTree, newJob, noteSells, outcome, placedAt, reopen, soldOf, totals, validLog } from "./one-off-log.js";
import { jobPurchases } from "./job-log.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { goldOnly, withoutPlanTeas } from "./tea-focus.js";
import { HORIZON, startListing } from "./quick-sell.js";
import { fillHorizon, fillUnderAsk, offText } from "./listing-price-ui.js";
import { MARKET_TAX, heldStock } from "./skilling.js";

const COIN = "/items/coin";
const O = { key: "", result: null, timer: null };

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const dur = (hours) => {
    const s = Math.round(hours * 3600);
    if (s < 60) return `${Math.max(1, s)} s`;
    if (s < 3600) return `${Math.round(s / 60)} min`;
    if (hours < 48) return `${Math.floor(hours)} h${Math.round((hours % 1) * 60) ? ` ${Math.round((hours % 1) * 60)} min` : ""}`;
    return `${(hours / 24).toFixed(1)} days`;
};
const skillName = (j) => { const k = j.action.type.split("/").pop(); return k.charAt(0).toUpperCase() + k.slice(1); };
const typeLabel = (type) => { const k = String(type).split("/").pop(); return k.charAt(0).toUpperCase() + k.slice(1); };
const days = (d) => (d < 1 ? dur(d * 24) : `${d < 10 ? d.toFixed(1) : Math.round(d)} days`);
const nameOf = (j) => `${esc(itemName(j.itemHrid))}${j.level ? ` <span class="mwia-enh">+${j.level}</span>` : ""}`;

// One item at a +level on the market: now, over the recent window and the week.
function marketOf(sellAt) {
    return (itemHrid, level) => {
        const e = marketEntry(itemHrid, level) || {};
        const ask = e.a > 0 ? e.a : null;
        const bid = e.b > 0 ? e.b : null;
        const summary = priceSummary(itemHrid, level);
        const weekAsk = summary?.hours7 >= MIN_HOURS && summary.a.med7 > 0 ? summary.a.med7 : null;
        // Too cheap at every price seen: not worth reading its hours.
        if (Math.max(ask || 0, bid || 0, weekAsk || 0) * 0.96 < ONE_OFF.minCost) return { ask, bid, usualAsk: weekAsk, salePrice: null, sold: null };
        const sold = summary?.liquidity?.sold;
        const hours = recentHours(itemHrid, level, 7);
        const recent = recentMarket(hours);
        const side = sellAt === "bid" ? "b" : "a";
        return {
            ask,
            bid,
            usualAsk: recent?.usualAsk ?? weekAsk,
            salePrice: recent?.salePrice ?? null,
            usualBid: summary?.b?.med7 > 0 ? summary.b.med7 : null,
            sold: sold?.enough ? sold.perDay : null,
            askShare: askShare(hours),
            soldWeek: sold?.enough && Number.isFinite(sold.total) ? { n: Math.round(sold.total), days: Math.round(sold.hours / 24) } : null,
            swing: summary?.enough ? summary[side].swing : null,
            spike: recent?.spike ?? null,
            window: recent?.hours ?? null,
        };
    };
}

// What the ranking depends on (null: before the data). One-offs are for gold:
// every skill whatever the tab shows, the teas picked for gold whatever your
// Focus – one ranking serves the tab and the home page.
function rankingKey(settings) {
    if (!getClientData() || !state.character) return null;
    // Not every game message (each action sends some): your coins in steps of ~5%, your levels.
    const have = heldStock(state.character, state.items, COIN).inventory;
    const coinStep = have > 0 ? Math.round(Math.log(have) * 20) : 0;
    const levels = (state.character.characterSkills || []).reduce((sum, s) => sum + (s.level || 0), 0);
    return [pricesStamp(), historyVersion(), settings.skillingSellAt, settings.skillingTeas, timeValue().perHour, coinStep, levels, planTeasMode()].join("|");
}

// What a part costs made or bought, its teas picked for gold. own: each job its own
// teas, even a job of the 🔨 plan set to one setup (the base each item's one setup is worked out from).
const goldTeasOf = (settings, who, own = false) => (action) => (own ? withoutPlanTeas(() => advisedTeas(action.hrid, goldOnly(settings))) : advisedTeas(action.hrid, goldOnly(settings))) || who.drinks?.[action.type] || [];
const costsFor = (settings, time, who, data, market, own = false) => makeCosts(who, data, market, { timeValue: time.perHour, teas: goldTeasOf(settings, who, own) });

// The 🔨 Make tab set to one tea setup for the plan: the best candidates are worked out
// again, each with one setup a skill for its own chain (as the Make tab would plan it),
// until the ones shown have all been; one that no longer pays drops out. Each row keeps
// its setup and what it costs a unit against each job its own (oneSetup) and its costs (for 📒).
const ONE_SETUP_CHECKS = 15;
function withOneSetup(jobs, args) {
    const list = [...jobs];
    const dropped = [];
    for (let n = 0; n < ONE_SETUP_CHECKS; n++) {
        list.sort((a, b) => b.total - a.total);
        const next = list.slice(0, ONE_OFF.shown).find((j) => !j.oneSetup);
        if (!next) break;
        const i = list.indexOf(next);
        const one = oneTeaSetup({ who: args.who, data: args.data, market: args.market, timeValue: args.timeValue, teas: args.teas, demand: new Map([[next.itemHrid, 1]]) });
        if (!Object.keys(one.byType).length) {
            list[i] = { ...next, oneSetup: { byType: {}, perUnit: 0 } };
            continue;
        }
        const costs = makeCosts(args.who, args.data, args.market, { timeValue: args.timeValue, teas: one.teas });
        const again = oneOffJobs({ items: [{ itemHrid: next.itemHrid, levels: [next.level] }], costs, enhance: args.enhance, market: args.oneOffMarket, sellAt: args.sellAt, coins: args.coins, timeValue: args.timeValue }).jobs[0];
        const perUnit = again ? again.cash + again.hours * args.timeValue - (next.cash + next.hours * args.timeValue) : null;
        if (again) list[i] = { ...again, since: next.since, oneSetup: { byType: one.byType, perUnit, costs } };
        else {
            list.splice(i, 1);
            dropped.push({ ...next, oneSetup: { byType: one.byType } });
        }
    }
    return { jobs: list.sort((a, b) => b.total - a.total), dropped };
}

// Every skill's one-offs, worked out again when prices, your character or the settings change.
function rankAll(settings, key) {
    const started = Date.now();
    const data = getClientData();
    const time = timeValue();
    const have = heldStock(state.character, state.items, COIN).inventory;
    const { who, market } = makeContext();
    const items = [...makeSources(data).keys()]
        .filter((hrid) => hasRecipe(data, hrid))
        .map((hrid) => ({ itemHrid: hrid, levels: [...new Set([0, ...marketListings(hrid).map((l) => l.enhancementLevel), ...marketBids(hrid).map((b) => b.enhancementLevel)])] }));
    const one = planTeasMode() === "one";
    const costs = costsFor(settings, time, who, data, market, one);
    const enhance = (hrid) => selfEnhanceCosts(hrid, who, data, market, [0]);
    const oneOffMarket = marketOf(settings.skillingSellAt);
    const sellAt = settings.skillingSellAt === "bid" ? "bid" : "ask";
    let result = oneOffJobs({ items, costs, enhance, market: oneOffMarket, sellAt, coins: have, timeValue: time.perHour });
    if (one) {
        const checked = withOneSetup(result.jobs, { who, data, market, timeValue: time.perHour, teas: goldTeasOf(settings, who, true), enhance, oneOffMarket, sellAt, coins: have });
        result = { ...result, jobs: checked.jobs, droppedByOneSetup: checked.dropped };
    }
    O.key = key;
    O.costs = costs;
    O.result = { ...result, time, coins: have, ms: Date.now() - started };
    noteFirstSeen(O.result.jobs);
    return O.result;
}

// The one-offs (null before the data).
export function oneOffRanking(settings) {
    const key = rankingKey(settings);
    if (key === null) return null;
    return O.key === key ? O.result : rankAll(settings, key);
}

// Works it out a moment after the caller has drawn (the list or the home page shows first), then done().
function later(settings, key, done) {
    clearTimeout(O.timer);
    O.timer = setTimeout(() => {
        if (O.key !== key) {
            try {
                rankAll(settings, key);
            } catch (error) {
                O.key = key;
                O.result = { error: String(error?.message || error) };
            }
        }
        done();
    }, 50);
}

// When each job was first seen (this device): the home page's dot is for one you haven't looked at yet.
const FIRST_KEY = "mwia-oneoff-first";
function noteFirstSeen(jobs) {
    let kept = {};
    try {
        kept = JSON.parse(localStorage.getItem(FIRST_KEY) || "{}") || {};
    } catch {
        kept = {};
    }
    const now = Date.now();
    const next = {};
    for (const j of jobs) {
        const k = `${j.itemHrid}#${j.level}`;
        next[k] = kept[k] || now;
        j.since = next[k];
    }
    try {
        localStorage.setItem(FIRST_KEY, JSON.stringify(next));
    } catch {
        // for this page
    }
}

// 🏠: the best one-off over every skill – null while it is worked out (onReady()
// is called when it is) or when there is none.
export function oneOffHighlight(settings, onReady) {
    const key = rankingKey(settings);
    if (key === null) return null;
    if (O.key !== key) {
        later(settings, key, onReady);
        return null;
    }
    return O.result.error ? null : O.result.jobs[0] || null;
}

// "Cheesemaker's Bottoms +5 ×1 +36M" – for the home page.
export const oneOffText = (j) => `${itemName(j.itemHrid)}${j.level ? ` +${j.level}` : ""} ×${j.count} +${coins(j.total)}`;

const FROM = { ask: "the lowest ask", usual: "its usual ask lately", sold: "what it sold for lately", bid: "the best bid" };
const LIMIT = { coins: "your coins", sales: "a day of its sales", loss: `more could lose over ${Math.round(ONE_OFF.lossShare * 100)}% of your coins at the best bid` };
const pct = (x) => `${Math.round(x * 100)}%`;
const weekText = (w) => `${Math.max(1, w.days)} d`;
// "· 2 sold in 7 d" on the row of an item that sells less than once a day: how thin the sales behind it are.
const slowText = (j) => (j.soldWeek && j.sold < 1 ? ` · ${j.soldWeek.n} sold in ${weekText(j.soldWeek)}` : "");

function detailLines(j, r) {
    const lines = [];
    const made = j.make.inputs?.filter((i) => i.made).map((i) => itemName(i.itemHrid)) || [];
    lines.push(`🔨 Made for ${coins(j.make.cash)} in ${dur(j.make.hours)}${made.length ? ` (you make ${esc(made.join(", "))} too)` : ""}${j.teaUnlock ? " – with a level tea" : ""}.`);
    if (j.enhance) {
        const e = j.enhance;
        lines.push(`⚒ +0 → +${j.level}: ~${Math.round(e.attempts)} attempts${e.protect ? `, protected from +${e.protect.from} (~${Math.round(e.protections)} × ${esc(itemName(e.protect.itemHrid))})` : ""}, ${coins(e.cost)} in ${dur(e.hours)}.`);
    }
    const window = j.window ? ` (prices of the last ${dur(j.window)})` : "";
    const aDay = (n) => (n < 10 ? n.toFixed(1) : Math.round(n));
    const perDay = aDay(j.sold);
    const seen = j.soldWeek ? `${j.soldWeek.n} sold in ${weekText(j.soldWeek)} (≈${perDay} a day)` : `About ${perDay} sell a day`;
    const buyers = j.rate < 0.95 * j.sold ? `, ~${aDay(j.rate)} of them at the sellers' price` : "";
    const need = j.need ? ` – waiting asks for a ${pct(j.need)} margin, it has ${pct(j.margin)}` : "";
    lines.push(`💰 Sells for ${coins(j.sell.price)}: ${FROM[j.sell.from]}${window}. ${seen}${buyers}, so ${j.count} take ~${days(j.sellDays)}${need}.`);
    if (j.risk > 0 && j.sell.from !== "bid") lines.push(`📉 Sold to the best bid instead: −${coins(j.risk * j.count)}${j.count > 1 ? ` for all ${j.count}` : ""}.`);
    if (j.spike) lines.push(`⚡ ${Math.round(j.spike * 100)}% above its week – perhaps a short-lived shortage.${j.limit === "sales" ? " Half a day's sales, sold while it lasts." : ""}`);
    if (j.oneSetup) {
        const setups = Object.entries(j.oneSetup.byType);
        if (setups.length) {
            const cost = Math.abs(j.oneSetup.perUnit) < 1 ? "the same as each job its own" : j.oneSetup.perUnit > 0 ? `${coins(j.oneSetup.perUnit)} a unit more than each job its own teas` : `${coins(-j.oneSetup.perUnit)} a unit less than each job its own teas`;
            lines.push(`🍵 One setup (the 🔨 Make tab's setting): ${setups.map(([type, teas]) => `${esc(typeLabel(type))}: ${esc(teas.map(itemName).join(" + ") || "no tea")}`).join(" · ")} – ${cost}.`);
        }
    }
    lines.push(`+${coins(j.gain)} a unit after tax, ${coins(j.profit)} more than ${r.time.name ? esc(r.time.name) : "your skilling"} (${coins(r.time.perHour * 24)}/day) in the same time.${j.limit ? ` How many: ${LIMIT[j.limit]}.` : ""}`);
    return lines;
}

// ---------- 🔍 is it really worth it? ----------
// A suggestion rests on the lowest asks. The check goes through the order books that decide it – what it
// sells for, then the big purchases, one tap an item – and counts the whole batch up them.

const checkId = (hrid, level) => `${hrid}#${Number(level) || 0}`;
const checked = new Set(); // the rows checked on this page
const heldNow = (hrid, level = 0) => [...state.items.values()].filter((i) => i.itemHrid === hrid && (i.enhancementLevel || 0) === level && i.itemLocationHrid === "/item_locations/inventory").reduce((s, i) => s + (i.count || 0), 0);

// -> { ...checkedJob, left: [{ itemHrid, level }] – the books still to read, the one that matters most first –, read }
function workCheck(j, settings) {
    const { who, data, market: listed } = makeContext();
    const market = withBooks(listed);
    const time = timeValue().perHour;
    const setup = j.oneSetup?.byType || {};
    const gold = goldTeasOf(settings, who);
    const teas = (action) => setup[action.type] || gold(action);
    const policy = (hrid) => (hrid === j.itemHrid ? "make" : "auto");
    const { tree } = treeByBook((dearer) => makeCosts(who, data, market, { timeValue: time, policy, teas, dearer }), new Map([[j.itemHrid, j.count]]), (hrid) => (hrid === j.itemHrid ? 0 : heldNow(hrid)), { asksOf: (hrid) => freshAsks(hrid) });
    const materials = j.enhance
        ? routeMaterials({ enhance: j.enhance }, j.count).map((m) => ({ ...m, price: m.price ?? market.buy(m.itemHrid) ?? 0, count: Math.max(0, m.count - (tree.rows.some((r) => r.itemHrid === m.itemHrid) ? 0 : heldNow(m.itemHrid))), asks: freshAsks(m.itemHrid) }))
        : [];
    const asks = freshAsks(j.itemHrid, j.level);
    const m = marketOf(settings.skillingSellAt)(j.itemHrid, j.level);
    const sell = sellPrice(asks ? { ...m, ask: asks[0]?.price ?? null, bid: (orderBookAt(j.itemHrid, j.level)?.bids || []).reduce((top, b) => Math.max(top, b.price), 0) || null } : m, settings.skillingSellAt === "bid" ? "bid" : "ask");
    const deep = [
        ...tree.rows.filter((r) => r.itemHrid !== COIN && r.itemHrid !== j.itemHrid && r.got && (r.got.read || (r.got.bought > 1 && r.got.cash >= DEEP_COINS))).map((r) => ({ itemHrid: r.itemHrid, level: 0, fresh: r.got.read, coins: r.short * (r.cost.ask || 0) })),
        ...materials.filter((x) => x.count > 1 && x.count * x.price >= DEEP_COINS).map((x) => ({ itemHrid: x.itemHrid, level: 0, fresh: !!x.asks, coins: x.count * x.price })),
    ].sort((a, b) => b.coins - a.coins);
    const books = [{ itemHrid: j.itemHrid, level: j.level, fresh: !!asks }, ...deep.filter((d, i) => deep.findIndex((x) => x.itemHrid === d.itemHrid) === i)];
    const split = tree.rows.filter((r) => r.got?.read && r.got.bought > 0).map((r) => `${itemName(r.itemHrid)}: ${qty(Math.ceil(r.got.bought))} bought${r.got.cap ? ` at ≤ ${coins(r.got.cap)}` : ""}${r.got.made > 0 ? `, ${qty(Math.ceil(r.got.made))} made` : ""}${r.got.beyond >= 1 ? ` (${qty(Math.ceil(r.got.beyond))} more than are listed)` : ""}`);
    return { ...checkedJob(j, { tree, materials, sell, timeValue: time }), books: books.length, left: books.filter((b) => !b.fresh), split };
}

// The player's tap on a row's 🔍: the next order book to open, or null when all are read.
export function oneOffCheck(settings, hrid, level) {
    const job = O.result?.jobs?.find((j) => j.itemHrid === hrid && j.level === (Number(level) || 0));
    if (!job) return null;
    checked.add(checkId(hrid, level));
    return workCheck(job, settings).left[0] || null;
}

function checkHtml(j, c) {
    const said = ` <span class="mwia-dim">(said ${signed(j.total)})</span>`;
    if (c.left.length) return `🔍 ${c.books - c.left.length} of ${c.books} order books read – <span class="mwia-dim">next: ${esc(itemName(c.left[0].itemHrid))}. So far ${signed(c.total)}</span>`;
    const key = `check|${checkId(j.itemHrid, j.level)}`;
    const head = c.worth ? `<b class="mwia-ok">✓ Worth it: ${signed(c.total)}</b>${said}` : `<b class="mwia-bad">✗ Not worth it now: ${signed(c.total)}</b>${said}`;
    const coinsNow = heldStock(state.character, state.items, COIN).inventory;
    const lines = [
        `Sells for ${c.sell ? `${coins(c.sell.price)}: ${FROM[c.sell.from]}` : "– nothing says what"}; the batch costs ${coins(c.cost)} with your time${Math.abs(c.dearer) >= 1e5 ? `, ${coins(Math.abs(c.dearer))} ${c.dearer > 0 ? "more" : "less"} than at the lowest asks` : ""}.`,
        ...c.split.map(esc),
        ...(c.cash > coinsNow ? [`<span class="mwia-warn">It takes ${coins(c.cash)}; you have ${coins(coinsNow)}.</span>`] : []),
    ];
    return `<details class="mwia-oneoff-more" data-open="${esc(key)}"${isOpen(key) ? " open" : ""}><summary>${head}</summary>${lines.map((l) => `<p>${l}</p>`).join("")}</details>`;
}

function rowHtml(j, r, settings) {
    const key = `oneoff|${j.itemHrid}|${j.level}`;
    const summary = `${esc(skillName(j))} · ${coins(j.spend)} in · sells ${coins(j.sell.price)}${j.spike ? " ⚡" : ""} · ${dur(j.jobHours)}${j.level ? " incl. ⚒" : ""}${slowText(j)}`;
    const more = `<details class="mwia-oneoff-more" data-open="${esc(key)}"${isOpen(key) ? " open" : ""}><summary>${summary}</summary>${detailLines(j, r).map((l) => `<p>${l}</p>`).join("")}</details>`;
    const button = `<button class="mwia-btn mwia-btn-quiet" data-action="oneoff-plan" data-hrid="${esc(j.itemHrid)}" data-level="${j.level}" data-count="${j.count}" title="Into the 🔨 Make tab: the parts to buy (🛒) and make (🚂)${j.level ? ", then ⚒ enhance" : ""} – and followed under 📒 here: what it really sells for">🔨</button>`;
    let c = null;
    if (checked.has(checkId(j.itemHrid, j.level))) {
        try {
            c = workCheck(j, settings);
        } catch (error) {
            console.warn("[MWI Advisor] one-off check", error);
        }
    }
    const tip = !c ? "Is it really worth it? Opens the order books that decide it – what it sells for, then the big purchases – one tap an item, and counts the batch up them" : c.left.length ? `Opens ${itemName(c.left[0].itemHrid)} on the market` : "All order books read";
    const look = `<button class="mwia-btn mwia-btn-quiet mwia-oneoff-check" data-action="oneoff-check" data-hrid="${esc(j.itemHrid)}" data-level="${j.level}" title="${esc(tip)}"${c && !c.left.length ? " disabled" : ""}>🔍${c?.left.length ? `<small>${c.books - c.left.length}/${c.books}</small>` : ""}</button>`;
    // Checked: that figure takes the suggestion's place.
    const num = c && !c.left.length ? `<b class="${c.worth ? "mwia-ok" : "mwia-bad"}">${c.worth ? "✓" : "✗"} ${signed(c.total)}</b>` : `<b class="mwia-ok">+${coins(j.total)}</b>`;
    return listRow(`${nameOf(j)} ×${j.count}`, num, c ? [more, checkHtml(j, c)] : more, look + button);
}

// The suggestions (empty before the data is in). They take a moment to work
// out, so the tab shows first: "Working out…", then the section is filled in where it stands.
export function oneOffsHtml(settings) {
    const key = rankingKey(settings);
    if (key === null) return "";
    if (O.key === key) return sectionHtml(O.result, settings);
    later(settings, key, () => {
        const box = document.querySelector(".mwia-oneoffs");
        if (box) box.outerHTML = sectionHtml(O.result, settings);
    });
    return `<section class="mwia-oneoffs mwia-pending"><h3>💎 Worth making now</h3><p class="mwia-dim">Working out…</p></section>`;
}

function sectionHtml(r, settings) {
    let html = `<section class="mwia-oneoffs" data-ms="${r.ms ?? ""}"><h3>💎 Worth making now</h3>`;
    if (r.error) return html + `<p class="mwia-dim">Couldn't work them out: ${esc(r.error)}</p></section>`;
    const shown = r.jobs.slice(0, ONE_OFF.shown);
    if (!shown.length) html += `<p class="mwia-dim" title="However long it takes to make: each is weighed against your skilling (${coins(r.time.perHour * 24)}/day) over its hours.">Nothing made one at a time beats your skilling (${coins(r.time.perHour * 24)}/day) right now.</p>`;
    else html += `<div class="mwia-rows">${shown.map((j) => rowHtml(j, r, settings)).join("")}</div>`;
    const gone = r.droppedByOneSetup || [];
    if (gone.length) html += `<p class="mwia-dim" title="The 🔨 Make tab is set to one tea setup for the plan: with one setup a skill for its whole chain, these no longer beat your skilling.">🍵 Not with one tea setup: ${gone.map((j) => `${nameOf(j)}`).join(", ")}</p>`;
    const o = r.outOfReach;
    if (o) html += `<p class="mwia-dim" title="${esc(detailLines(o, r).join(" ").replace(/<[^>]+>/g, ""))}">💰 With ${coins(o.needs)}: ${nameOf(o)} ×${o.count} +${coins(o.total)}</p>`;
    return html + `</section>`;
}

// ---------- 📒 the follow-up: how the jobs you started went ----------

const LOG_KEY = "mwia-oneoff-log";
const L = { log: null, deps: null };
const charId = () => String(state.character?.character?.id ?? "unknown");

function log() {
    if (L.log) return L.log;
    try {
        L.log = validLog(JSON.parse(localStorage.getItem(LOG_KEY) || "null"));
    } catch {
        L.log = null;
    }
    return (L.log ||= emptyLog());
}

function saveLog(shared = true) {
    try {
        localStorage.setItem(LOG_KEY, JSON.stringify(log()));
    } catch {
        // kept for this page
    }
    if (shared) prefsChanged(); // to your other devices through the Pi (synced-prefs.js: "oneOffLog")
}

// deps: { rerender } – the tab drawn again when a sale comes in or another device's log arrives.
export function startOneOffLog(deps) {
    L.deps = deps;
    onStateChange((type, data) => {
        if (type !== "init_character_data" && type !== "market_listings_updated") return;
        try {
            const listings = data.myMarketListings ?? data.marketListings ?? data.endMarketListings ?? [];
            if (noteSells(log(), charId(), listings)) {
                saveLog();
                L.deps?.rerender();
            }
        } catch (error) {
            console.warn("[MWI Advisor] one-off log", error);
        }
    });
    if (state.character && noteSells(log(), charId(), state.character.myMarketListings || [])) saveLog();
    onPrefsApplied((what) => {
        if (!what.has("oneOffLog")) return;
        L.log = null;
        L.deps?.rerender();
    });
}

function startFollowing(quote, costs, { count, from, since = null }) {
    const L0 = log();
    const had = findJob(L0, charId(), quote.itemHrid, quote.level);
    if (had) {
        had.count = Math.max(1, Number(count) || had.count);
        saveLog();
        return had;
    }
    const job = addJob(L0, newJob(quote, { char: charId(), count, tree: jobTree(costs, quote), timeValue: timeValue().perHour, from, since }));
    saveLog();
    return job;
}

// 🔨 on a suggestion: followed from now, with what 💎 expected (the count: the Make plan's).
export function followSuggestion(itemHrid, level, count) {
    const job = O.result?.jobs?.find((j) => j.itemHrid === itemHrid && j.level === (Number(level) || 0));
    if (!job || !O.costs) return null;
    return startFollowing(job, job.oneSetup?.costs || O.costs, { count, from: "oneoffs" });
}

// 📒 on an item in the Make tab: followed with what it would give now, since it was planned (else the last day).
export function followTarget(settings, itemHrid, level = 0) {
    const t = makeTarget(itemHrid, level);
    const { who, data, market } = makeContext();
    const time = timeValue();
    const costs = costsFor(settings, time, who, data, market);
    const quote = oneOffQuote({ itemHrid, level, costs, enhance: (hrid) => selfEnhanceCosts(hrid, who, data, market, [0]), market: marketOf(settings.skillingSellAt), sellAt: settings.skillingSellAt === "bid" ? "bid" : "ask", timeValue: time.perHour });
    if (!quote) return null;
    return startFollowing(quote, costs, { count: Number(t?.target) || 1, from: "make", since: t?.added ?? Date.now() - 24 * 3600e3 });
}

// The Make tab's line under an item: followed, or a link to follow it.
export function followTag(t) {
    if (t.kind !== "item" || !getClientData() || !hasRecipe(getClientData(), t.hrid)) return "";
    if (findJob(log(), charId(), t.hrid, t.level || 0)) return ` <span class="mwia-dim" title="Followed in the 💎 One-offs tab: what it really sells for against what was expected">· 📒 followed</span>`;
    return ` <button class="mwia-link" data-action="oneoff-follow" data-hrid="${esc(t.hrid)}" data-level="${t.level || 0}" title="Follow it in the 💎 One-offs tab: what it really sells for and costs against what it would give now">📒 follow up</button>`;
}

// The Make plan's count leads while the item is in it; done jobs keep what their parts cost.
function settle(jobs, bought) {
    let changed = false;
    for (const job of jobs) {
        if (job.done) {
            if (!job.final) {
                freeze(job, bought.get(job.id));
                changed = true;
            }
            continue;
        }
        const t = makeTarget(job.item, job.level, job.char);
        const n = Math.max(1, Number(t?.target) || 0);
        if (t && n !== job.count) {
            job.count = n;
            changed = true;
        }
    }
    return changed;
}

export function followAct(target) {
    const L0 = log();
    const job = L0.jobs.find((j) => j.id === target.dataset.id);
    if (!job) return;
    if (target.dataset.action === "oneoff-done") finish(job, boughtFor(L0.jobs.filter((j) => j.char === job.char), jobPurchases()).get(job.id));
    else if (target.dataset.action === "oneoff-reopen") {
        // Followed again – unless the same item is followed already.
        if (findJob(L0, job.char, job.item, job.level)) return;
        reopen(job);
        noteSells(L0, job.char, state.character?.myMarketListings || []);
    } else if (target.dataset.action === "oneoff-forget") L0.jobs = L0.jobs.filter((j) => j !== job);
    saveLog();
}

const signed = (n) => (n >= 0 ? "+" : "−") + shortCoins(Math.abs(n));
const ago = (ms) => {
    const h = (Date.now() - ms) / 3600e3;
    return h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.round(h)} h` : `${Math.round(h / 24)} days`;
};
const dateOf = (ms) => new Date(ms).toLocaleDateString([], { day: "numeric", month: "short" });
const jobName = (job) => `${esc(itemName(job.item))}${job.level ? ` <span class="mwia-enh">+${job.level}</span>` : ""}`;
const heldOf = (hrid, level) => [...state.items.values()].filter((i) => i.itemHrid === hrid && (i.enhancementLevel || 0) === level && i.itemLocationHrid === "/item_locations/inventory").reduce((s, i) => s + (i.count || 0), 0);
// Your open sell orders for it placed since the job started.
const listedOf = (job) =>
    (state.character?.myMarketListings || []).filter((l) => l.isSell && l.itemHrid === job.item && (Number(l.enhancementLevel) || 0) === job.level && (placedAt(l) ?? Infinity) >= job.at - 300e3 && (Number(l.orderQuantity) || 0) > (Number(l.filledQuantity) || 0));

// Where a running job stands, in a few words.
function stage(job, r) {
    if (job.done) return `${job.end === "sold" ? "✓ sold" : "✓ done"}${r.sold ? ` ${r.sold} for ${coins(r.soldNet)}` : ", nothing sold"} · ${dateOf(job.done)}`;
    const listed = listedOf(job);
    const left = listed.reduce((s, l) => s + (Number(l.orderQuantity) || 0) - (Number(l.filledQuantity) || 0), 0);
    const sold = r.sold ? ` · ${r.sold} sold` : "";
    if (left) {
        const price = Number(listed[0].price) || 0;
        const expected = job.unit.price > 0 && Math.abs(price - job.unit.price) >= 0.005 * job.unit.price ? ` (💎 ${coins(job.unit.price)})` : "";
        return `📋 ${left} listed at ${coins(price)}${expected}${sold}`;
    }
    const held = heldOf(job.item, job.level);
    if (held && r.sold < job.count) return `💰 ready – you have ${held}: list it${sold}`;
    return `🔨 in the making · ${ago(job.at)}${sold}`;
}

function followLines(job, r, bought) {
    const u = job.unit;
    const tv = u.tv || 0;
    const lines = [];
    const said = job.suggested && job.suggested !== job.count ? ` 💎 said ×${job.suggested}; the plan makes ${job.count}.` : "";
    const time = `${dur(u.hours)} of making${job.level ? " and enhancing" : ""}${tv > 0 ? ` (${coins(u.hours * tv)} of your time at ${coins(tv * 24)}/day)` : ""}`;
    lines.push(`Expected ${dateOf(job.at)}: ${coins(u.cash)} a unit in, ${time}, sells for ${coins(u.price)} → <b>${signed(u.net - u.cash - u.hours * tv)}</b> a unit after tax${tv > 0 ? " over your skilling" : ""}.${said}`);
    if (r.kinds) {
        const list = (bought || []).map((b) => `${qty(b.qty)} ${esc(itemName(b.hrid))}${b.made ? " (💎 had you make it)" : ""}`).join(", ");
        const hours = r.hoursBought >= 0.05 ? ` + ${dur(r.hoursBought)} of making` : "";
        lines.push(`🛒 Bought for it since: ${list || `${r.kinds} kind${r.kinds === 1 ? "" : "s"} of part`} – ${coins(r.paid)} (expected ${coins(r.plannedBought)}${hours}). The rest – what you had, teas${job.level ? ", enhancing" : ""} – at the expected prices.`);
    } else lines.push(`🛒 None of its parts bought by order since: they count at the expected prices.`);
    if (r.sold) lines.push(`💰 Sold ${r.sold} for ${coins(r.soldNet)} after tax (expected ${coins(u.net * r.sold)}).`);
    if (r.sold) {
        const why = [Math.abs(r.diff.sale) >= 1 && `sale ${signed(r.diff.sale)}`, Math.abs(r.diff.parts) >= 1 && `parts ${signed(r.diff.parts)}`].filter(Boolean).join(", ");
        if (tv > 0 && r.unitHours * r.sold >= 0.05) lines.push(`⏱ ${dur(r.unitHours * r.sold)} of your time counted, at ${coins(tv * 24)}/day.`);
        lines.push(`= <b class="${r.profit >= 0 ? "mwia-ok" : "mwia-bad"}">${signed(r.profit)}</b> on ${r.sold} sold, expected ${signed(r.planned)}${why ? ` (${why})` : ""}.`);
    }
    return lines;
}

const qty = (n) => (Math.abs(n - Math.round(n)) < 1e-6 ? Math.round(n).toLocaleString("en-US") : n.toLocaleString("en-US", { maximumFractionDigits: 1 }));

function followRow(job, r, bought) {
    const key = `follow|${job.id}`;
    const num = r.sold ? `<b class="${r.profit >= 0 ? "mwia-ok" : "mwia-bad"}">${signed(r.profit)}</b>` : `<span class="mwia-dim" title="Expected, after tax and your time (over your skilling)">≈ ${signed((job.unit.net - job.unit.cash - job.unit.hours * (job.unit.tv || 0)) * job.count)}</span>`;
    const more = `<details class="mwia-oneoff-more" data-open="${esc(key)}"${isOpen(key) ? " open" : ""}><summary>${stage(job, r)}</summary>${followLines(job, r, bought).map((l) => `<p>${l}</p>`).join("")}</details>`;
    const reopenBtn = job.done && job.end !== "sold" ? `<button class="mwia-link" data-action="oneoff-reopen" data-id="${esc(job.id)}" title="Follow it again: what sells from now on counts">↺</button>` : "";
    const toList = job.done ? 0 : listable(job, r);
    const sellBtn = toList ? `<button class="mwia-btn" data-action="oneoff-sell" data-id="${esc(job.id)}" title="${esc(sellTitle(job, toList))}">💰</button>` : "";
    const buttons = job.done
        ? `${reopenBtn}<button class="mwia-link" data-action="oneoff-forget" data-id="${esc(job.id)}" title="Forget it">✕</button>`
        : `${sellBtn}<button class="mwia-btn mwia-btn-quiet" data-action="oneoff-done" data-id="${esc(job.id)}" title="Done: stop following it – what has sold counts (e.g. you kept the rest)">✓</button><button class="mwia-link" data-action="oneoff-forget" data-id="${esc(job.id)}" title="Forget it">✕</button>`;
    return listRow(`${jobName(job)} ×${job.count}`, num, more, buttons);
}

// ---------- 💰 List: the job's item on the marketplace, priced ----------

// Sells this many a day or more: busy enough for the listing window's <8h price;
// anything slower goes one step under the lowest ask, first in line.
export const BUSY_PER_DAY = 24;

// How many to list now: made and in your inventory, not yet sold or listed (0: nothing to list).
function listable(job, r) {
    const held = heldOf(job.item, job.level);
    if (!held || r.sold >= job.count || listedOf(job).length) return 0;
    return Math.min(held, job.count - r.sold);
}

const busy = (job) => (priceSummary(job.item, job.level)?.liquidity?.sold?.perDay ?? 0) >= BUSY_PER_DAY;

function sellTitle(job, n) {
    const how = busy(job) ? "at the listing window's <8h price (it sells many a day)" : "one step under the lowest ask of others, first in line";
    return `List ${n} on the marketplace ${how}. The advisor closes; you check the price and tap Post Sell Listing.`;
}

// 💰 on a job (the player's tap): false when the marketplace couldn't be opened.
export function listFollowed(id) {
    const job = log().jobs.find((j) => j.id === id);
    if (!job) return false;
    const { results } = followed();
    const n = listable(job, results.get(job.id)) || null;
    const u = job.unit;
    // A unit at this price against what it cost: the line's ending, a warning under cost.
    const margin = (price) => {
        const gain = price * (1 - MARKET_TAX) - u.cash;
        const vs = Math.abs(price - u.price) >= 0.005 * u.price ? ` (💎 ${coins(u.price)})` : "";
        return gain < 0 ? { warn: true, text: `⚠ Under its cost: ${signed(gain)} a unit after tax${vs}.` } : { warn: false, text: `${signed(gain)} a unit after tax${vs}.` };
    };
    const fill = async (modal, fresh) => {
        const stale = fresh ? "" : " (without a fresh order book – check the lowest ask)";
        const done = (price, where) => {
            const m = margin(price);
            return { html: `List at ${coins(price)} – ${where}${stale}. ${m.text} Check and tap <b>Post Sell Listing</b>.`, warn: m.warn };
        };
        if (busy(job)) {
            const s = await fillHorizon(modal, HORIZON);
            if (s && s.price !== null) return done(s.price, s.bid ? `${s.under ? "one step under it, " : ""}first in line (<b>Bid</b> sells now at ${coins(s.bid.price)}, ${offText(s.bid)})` : `the <${HORIZON}h price, it sells many a day`);
        }
        const f = await fillUnderAsk(modal, u.price);
        if (!f || !(f.price > 0)) return { html: `List: set the price yourself – 💎 expected ${coins(u.price)}.`, warn: true };
        const where = f.under === null ? `nobody else lists it, 💎's price` : f.price < f.under ? `one step under the lowest ask (${coins(f.under)}), first in line` : `the lowest the market allows`;
        return done(f.price, where);
    };
    return startListing({ hrid: job.item, level: job.level, quantity: n, label: "List", fill });
}

// The character's jobs with how they went: { jobs, results, bought }.
function followed() {
    const L0 = log();
    const jobs = L0.jobs.filter((j) => j.char === charId());
    const bought = boughtFor(jobs, jobPurchases());
    if (settle(jobs, bought)) saveLog();
    const results = new Map(jobs.map((j) => [j.id, outcome(j, bought.get(j.id))]));
    return { jobs, results, bought };
}

// 🏠: { running, ready: [names] } – jobs on the go, and those made and waiting to be listed.
export function followStatus() {
    if (!state.character) return { running: 0, ready: [] };
    const { jobs, results } = followed();
    const running = jobs.filter((j) => !j.done);
    const ready = running.filter((j) => results.get(j.id).sold < j.count && heldOf(j.item, j.level) > 0 && !listedOf(j).length).map((j) => `${itemName(j.item)}${j.level ? ` +${j.level}` : ""}`);
    return { running: running.length, ready };
}

function followHtml(jobs, results, bought, done) {
    const list = jobs.filter((j) => !!j.done === done).sort((a, b) => (done ? b.done - a.done : b.at - a.at));
    if (!list.length) return "";
    let head = "";
    if (done) {
        const t = totals(list, results);
        if (t.jobs) {
            const share = t.planned > 0 ? ` – ${Math.round((100 * t.profit) / t.planned)} % of it` : "";
            head = `<p class="mwia-oneoff-sum" title="After tax and your time (at your skilling's gold a day then)">${t.jobs} sold: <b class="${t.profit >= 0 ? "mwia-ok" : "mwia-bad"}">${signed(t.profit)}</b> real against ${signed(t.planned)} expected${share}.</p>`;
        }
    }
    return `<section class="mwia-oneoff-log${done ? " mwia-oneoff-done" : ""}"><h3>📒 ${done ? "How they went" : "On the go"}</h3>${head}<div class="mwia-rows">${list.map((j) => followRow(j, results.get(j.id), bought.get(j.id))).join("")}</div></section>`;
}

// The 💎 One-offs tab: the jobs on the go, what is worth making now, how the earlier ones went.
export function renderOneOffs(settings) {
    const { jobs, results, bought } = followed();
    let html = followHtml(jobs, results, bought, false);
    html += oneOffsHtml(settings);
    html += followHtml(jobs, results, bought, true);
    if (!jobs.length) html += `<p class="mwia-dim">🔨 on one puts it in the Make tab and follows it here (📒): what it really sold for and cost against what was expected – make 1 where it says 8 and that is what is followed. An item planned in 🔨 Make can be followed too (📒 follow up).</p>`;
    return `<div class="mwia-oneoffs-tab">${html}</div>`;
}
