// 💎 One-offs in the Skilling tab: expensive items worth making one or a few
// at a time (enhanced first when that pays), under Best now. One row each –
// what it gives over your skilling, then what goes in and what it sells for;
// the sums behind a tap. 🔨 puts it in the Make tab (🛒 the parts, 🚂 make
// them, ⚒ enhance). The sums: one-offs.js.

import { getClientData, itemName, marketBids, marketEntry, marketListings, pricesStamp } from "./game-data.js";
import { state } from "./game-state.js";
import { esc, listRow, shortCoins } from "./format.js";
import { hasRecipe, makeCosts, makeSources } from "./make-cost.js";
import { selfEnhanceCosts } from "./enhancing.js";
import { heldStock } from "./skilling.js";
import { MIN_HOURS, historyVersion, priceSummary, recentHours } from "./price-history.js";
import { makeContext, timeValue } from "./make-ui.js";
import { advisedTeas, isOpen } from "./skilling-ui.js";
import { ONE_OFF, oneOffJobs, recentMarket } from "./one-offs.js";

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
        const recent = recentMarket(recentHours(itemHrid, level, 7));
        const side = sellAt === "bid" ? "b" : "a";
        return {
            ask,
            bid,
            usualAsk: recent?.usualAsk ?? weekAsk,
            salePrice: recent?.salePrice ?? null,
            sold: sold?.enough ? sold.perDay : null,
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
    return [pricesStamp(), historyVersion(), settings.skillingSellAt, settings.skillingTeas, timeValue().perHour, coinStep, levels].join("|");
}

// The tab's settings with the focus on gold (the teas a job is counted with).
const goldOnly = (settings) => ({ ...settings, skillingGold: 100, skillingFocusPerSkill: false, countLevels: false });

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
    const result = oneOffJobs({
        items,
        costs: makeCosts(who, data, market, { timeValue: time.perHour, teas: (action) => advisedTeas(action.hrid, goldOnly(settings)) || who.drinks?.[action.type] || [] }),
        enhance: (hrid) => selfEnhanceCosts(hrid, who, data, market, [0]),
        market: marketOf(settings.skillingSellAt),
        sellAt: settings.skillingSellAt === "bid" ? "bid" : "ask",
        coins: have,
        timeValue: time.perHour,
    });
    O.key = key;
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
const LIMIT = { coins: "your coins", sales: "a day of its sales" };

function detailLines(j, r) {
    const lines = [];
    const made = j.make.inputs?.filter((i) => i.made).map((i) => itemName(i.itemHrid)) || [];
    lines.push(`🔨 Made for ${coins(j.make.cash)} in ${dur(j.make.hours)}${made.length ? ` (you make ${esc(made.join(", "))} too)` : ""}${j.teaUnlock ? " – with a level tea" : ""}.`);
    if (j.enhance) {
        const e = j.enhance;
        lines.push(`⚒ +0 → +${j.level}: ~${Math.round(e.attempts)} attempts${e.protect ? `, protected from +${e.protect.from} (~${Math.round(e.protections)} × ${esc(itemName(e.protect.itemHrid))})` : ""}, ${coins(e.cost)} in ${dur(e.hours)}.`);
    }
    const window = j.window ? ` (prices of the last ${dur(j.window)})` : "";
    lines.push(`💰 Sells for ${coins(j.sell.price)}: ${FROM[j.sell.from]}${window}. About ${j.sold < 10 ? j.sold.toFixed(1) : Math.round(j.sold)} sell a day, so ${j.count} take ~${days(j.sellDays ?? j.count / j.sold)}.`);
    if (j.spike) lines.push(`⚡ ${Math.round(j.spike * 100)}% above its week – perhaps a short-lived shortage.${j.limit === "sales" ? " Half a day's sales, sold while it lasts." : ""}`);
    lines.push(`+${coins(j.gain)} a unit after tax, ${coins(j.profit)} more than ${r.time.name ? esc(r.time.name) : "your skilling"} (${coins(r.time.perHour)}/h) in the same time.${j.limit ? ` How many: ${LIMIT[j.limit]}.` : ""}`);
    return lines;
}

function rowHtml(j, r) {
    const key = `oneoff|${j.itemHrid}|${j.level}`;
    const summary = `${esc(skillName(j))} · ${coins(j.spend)} in · sells ${coins(j.sell.price)}${j.spike ? " ⚡" : ""} · ${dur(j.jobHours)}${j.level ? " incl. ⚒" : ""}`;
    const more = `<details class="mwia-oneoff-more" data-open="${esc(key)}"${isOpen(key) ? " open" : ""}><summary>${summary}</summary>${detailLines(j, r).map((l) => `<p>${l}</p>`).join("")}</details>`;
    const button = `<button class="mwia-btn mwia-btn-quiet" data-action="oneoff-plan" data-hrid="${esc(j.itemHrid)}" data-level="${j.level}" data-count="${j.count}" title="Into the 🔨 Make tab: the parts to buy (🛒) and make (🚂)${j.level ? ", then ⚒ enhance" : ""}">🔨</button>`;
    return listRow(`${nameOf(j)} ×${j.count}`, `<b class="mwia-ok">+${coins(j.total)}</b>`, more, button);
}

// The section (empty for Enhancing and Alchemy, and before the data is in). It
// takes a moment to work out, so the Skilling list shows first: "Working out…",
// then the section is filled in where it stands.
export function oneOffsHtml(settings) {
    const key = rankingKey(settings);
    if (key === null) return "";
    if (O.key === key) return sectionHtml(O.result);
    later(settings, key, () => {
        const box = document.querySelector(".mwia-oneoffs");
        if (box) box.outerHTML = sectionHtml(O.result);
    });
    return `<section class="mwia-oneoffs mwia-pending"><h3>💎 One-offs</h3><p class="mwia-dim">Working out…</p></section>`;
}

function sectionHtml(r) {
    let html = `<section class="mwia-oneoffs" data-ms="${r.ms ?? ""}"><h3>💎 One-offs</h3>`;
    if (r.error) return html + `<p class="mwia-dim">Couldn't work them out: ${esc(r.error)}</p></section>`;
    const shown = r.jobs.slice(0, ONE_OFF.shown);
    if (!shown.length) html += `<p class="mwia-dim" title="However long it takes to make: each is weighed against your skilling (${coins(r.time.perHour)}/h) over its hours.">Nothing made one at a time beats your skilling (${coins(r.time.perHour)}/h) right now.</p>`;
    else html += `<div class="mwia-rows">${shown.map((j) => rowHtml(j, r)).join("")}</div>`;
    const o = r.outOfReach;
    if (o) html += `<p class="mwia-dim" title="${esc(detailLines(o, r).join(" ").replace(/<[^>]+>/g, ""))}">💰 With ${coins(o.needs)}: ${nameOf(o)} ×${o.count} +${coins(o.total)}</p>`;
    return html + `</section>`;
}
