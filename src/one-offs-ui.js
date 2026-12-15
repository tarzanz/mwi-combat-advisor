// 💎 One-offs in the Skilling tab: expensive items worth making one or a few
// at a time (enhanced first when that pays), under Best now. One row each –
// what it gives over your skilling, then what goes in and what it sells for;
// the sums behind a tap. 🔨 puts it in the Make tab (🛒 the parts, 🚂 make
// them, ⚒ enhance). The sums: one-offs.js.

import { getClientData, itemName, marketBids, marketEntry, marketListings, pricesStamp } from "./game-data.js";
import { state } from "./game-state.js";
import { esc, listRow, shortCoins } from "./format.js";
import { hasRecipe, makeSources } from "./make-cost.js";
import { selfEnhanceCosts } from "./enhancing.js";
import { LEVELING_SKILLS, PLAN_MODES, heldStock } from "./skilling.js";
import { MIN_HOURS, historyVersion, priceSummary, recentHours } from "./price-history.js";
import { autoCosts, makeContext, timeValue } from "./make-ui.js";
import { isOpen } from "./skilling-ui.js";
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
const days = (d) => (d < 1 ? dur(d * 24) : `${d < 10 ? d.toFixed(1) : Math.round(d)} days`);
const nameOf = (j) => `${esc(itemName(j.itemHrid))}${j.level ? ` <span class="mwia-enh">+${j.level}</span>` : ""}`;
const planMode = (s) => PLAN_MODES[s.skillingMode] || PLAN_MODES.away;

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

// What the ranking depends on (null: no section – Enhancing, Alchemy, or before the data).
function rankingKey(settings) {
    const skill = settings.skillingSkill && settings.skillingSkill !== "all" ? settings.skillingSkill : null;
    if (skill && LEVELING_SKILLS.includes(skill)) return null;
    if (!getClientData() || !state.character) return null;
    const have = heldStock(state.character, state.items, COIN).inventory;
    return [state.updatedAt, pricesStamp(), historyVersion(), skill, settings.skillingSellAt, settings.skillingTeas, settings.skillingMode, timeValue().perHour, have].join("|");
}

// The ranked one-offs for the tab's settings, worked out again when prices, your character or the settings change.
export function oneOffRanking(settings) {
    const key = rankingKey(settings);
    if (key === null) return null;
    if (O.key === key) return O.result;
    const started = Date.now();
    const data = getClientData();
    const skill = settings.skillingSkill && settings.skillingSkill !== "all" ? settings.skillingSkill : null;
    const time = timeValue();
    const have = heldStock(state.character, state.items, COIN).inventory;
    const mode = planMode(settings);
    const { who, market } = makeContext();
    const items = [...makeSources(data).keys()]
        .filter((hrid) => hasRecipe(data, hrid))
        .map((hrid) => ({ itemHrid: hrid, levels: [...new Set([0, ...marketListings(hrid).map((l) => l.enhancementLevel), ...marketBids(hrid).map((b) => b.enhancementLevel)])] }));
    const result = oneOffJobs({
        items,
        costs: autoCosts(),
        enhance: (hrid) => selfEnhanceCosts(hrid, who, data, market, [0]),
        market: marketOf(settings.skillingSellAt),
        sellAt: settings.skillingSellAt === "bid" ? "bid" : "ask",
        coins: have,
        timeValue: time.perHour,
        maxHours: mode.hours,
        skill: skill ? `/action_types/${skill}` : null,
    });
    O.key = key;
    O.result = { ...result, time, coins: have, hours: mode.hours, ms: Date.now() - started };
    return O.result;
}

const FROM = { ask: "the lowest ask", usual: "its usual ask lately", sold: "what it sold for lately", bid: "the best bid" };
const LIMIT = { coins: "your coins", sales: "a day of its sales", time: "the plan's hours" };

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
    const summary = `${coins(j.spend)} in · sells ${coins(j.sell.price)}${j.spike ? " ⚡" : ""} · ${dur(j.jobHours)}${j.level ? " incl. ⚒" : ""}`;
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
    clearTimeout(O.timer);
    O.timer = setTimeout(() => {
        if (!document.querySelector(".mwia-oneoffs")) return;
        try {
            oneOffRanking(settings);
        } catch (error) {
            O.key = key;
            O.result = { error: String(error?.message || error) };
        }
        const box = document.querySelector(".mwia-oneoffs");
        if (box) box.outerHTML = sectionHtml(O.result);
    }, 50);
    return `<section class="mwia-oneoffs mwia-pending"><h3>💎 One-offs</h3><p class="mwia-dim">Working out…</p></section>`;
}

function sectionHtml(r) {
    let html = `<section class="mwia-oneoffs" data-ms="${r.ms ?? ""}"><h3>💎 One-offs</h3>`;
    if (r.error) return html + `<p class="mwia-dim">Couldn't work them out: ${esc(r.error)}</p></section>`;
    const shown = r.jobs.slice(0, ONE_OFF.shown);
    if (!shown.length) html += `<p class="mwia-dim">Nothing made one at a time beats your skilling (${coins(r.time.perHour)}/h) within ${dur(r.hours)} right now.</p>`;
    else html += `<div class="mwia-rows">${shown.map((j) => rowHtml(j, r)).join("")}</div>`;
    const o = r.outOfReach;
    if (o) html += `<p class="mwia-dim" title="${esc(detailLines(o, r).join(" ").replace(/<[^>]+>/g, ""))}">💰 With ${coins(o.needs)}: ${nameOf(o)} ×${o.count} +${coins(o.total)}</p>`;
    return html + `</section>`;
}
