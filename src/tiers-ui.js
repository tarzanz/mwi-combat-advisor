// 🧮 Tiers tab: one kind of item (Melee Charm, Brush, …) in all its tiers at each +level –
// what it costs and what it gives – so a better +level of a cheaper tier can be weighed
// against a dearer tier. Each cell is the cheapest way to it (the 🔨 Make tab's routes:
// bought ready, bought lower and enhanced, or made; ~ when not bought ready), coloured
// by how much more it costs than the cheapest cell that gives as much. Tap a cell: the
// cheapest cell in each tier that gives at least as much lights up, and a line says
// whether something gives as much for less. The kind and the stat are kept (synced).

import { getClientData, itemName, marketEntry, pricesStamp } from "./game-data.js";
import { state } from "./game-state.js";
import { esc } from "./format.js";
import { cheapestAt } from "./make-ui.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { familyLevels, familyStats, isPercent, itemFamilies, onFrontier, sameOrMore, statAt, statLabel, statText, tierMatrix, tierName } from "./tiers.js";

export const TIERS_KEY = "mwia-tiers"; // { family, stats: { [family]: stat } } – synced as "tiersView"
const INVENTORY = "/item_locations/inventory";
const SHOWN = 12;

const T = {
    deps: null, // { rerender }
    search: "",
    pick: null, // "hrid#level" – the tapped cell, this visit only
    pickFor: null, // the family the pick belongs to
    families: null, // { data, map }
    cache: { key: "", value: null },
};

function view() {
    try {
        const v = JSON.parse(localStorage.getItem(TIERS_KEY) || "null");
        return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    } catch {
        return {};
    }
}
function saveView(v) {
    try {
        localStorage.setItem(TIERS_KEY, JSON.stringify(v));
    } catch {
        // for this visit
    }
    prefsChanged();
}

function families() {
    const data = getClientData();
    if (!data) return new Map();
    if (T.families?.data !== data) T.families = { data, map: itemFamilies(data) };
    return T.families.map;
}

// Compact coins for a cell: 837k, 6.3M, 26M, 1.5B.
export function cellCoins(n) {
    const f = (v, unit) => `${v < 10 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString()}${unit}`;
    if (n >= 1e9) return f(n / 1e9, "B");
    if (n >= 1e6) return f(n / 1e6, "M");
    if (n >= 1e3) return f(n / 1e3, "k");
    return String(Math.round(n));
}

// What you wear (and its +level), by item.
function worn() {
    const out = new Map();
    for (const item of state.items?.values?.() || []) if (item.itemLocationHrid && item.itemLocationHrid !== INVENTORY) out.set(item.itemHrid, item.enhancementLevel || 0);
    return out;
}

// The kinds of what you wear: charms first, then tools, then the rest.
function yourFamilies() {
    const w = worn();
    const order = (f) => (f.type.endsWith("/charm") ? 0 : f.type.endsWith("_tool") ? 1 : 2);
    return [...families().values()].filter((f) => f.tiers.some((i) => w.has(i.hrid))).sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name));
}

function currentFamily() {
    const map = families();
    const v = view();
    if (v.family && map.has(v.family)) return map.get(v.family);
    return yourFamilies()[0] || map.get("/equipment_types/charm|0|Melee Charm") || null;
}

function currentStat(family) {
    const stats = familyStats(family);
    const kept = view().stats?.[family.key];
    return stats.includes(kept) ? kept : stats[0];
}

function levelsOfYours() {
    const levels = {};
    for (const s of state.character?.characterSkills || []) levels[s.skillHrid] = s.level;
    return levels;
}
// What you lack to wear it: "🔒 Melee 75" or "".
function lockText(item, levels) {
    const short = (item.equipmentDetail?.levelRequirements || []).filter((r) => (levels[r.skillHrid] || 0) < r.level);
    return short.map((r) => `🔒 ${statLabel(r.skillHrid.split("/").pop())} ${r.level}`).join(" ");
}

function matrixFor(family, stat) {
    const data = getClientData();
    const w = worn();
    const extra = family.tiers.filter((i) => w.has(i.hrid)).map((i) => w.get(i.hrid));
    const key = [family.key, stat, pricesStamp(), state.updatedAt, extra.join(",")].join("|");
    if (T.cache.key === key) return T.cache.value;
    const levels = familyLevels(family, (hrid, level) => marketEntry(hrid, level)?.a > 0, extra);
    const multipliers = data.enhancementLevelTotalBonusMultiplierTable || [];
    const matrix = tierMatrix(family, { stat, levels, multipliers, price: cheapestAt });
    const value = { matrix, percent: isPercent(family, stat, multipliers) };
    T.cache = { key, value };
    return value;
}

const cellId = (c) => `${c.hrid}#${c.level}`;
const label = (c) => `${itemName(c.hrid)}${c.level ? ` +${c.level}` : ""}`;
const shade = (c) => (!c.price ? "none" : onFrontier(c) ? "front" : c.over <= 1.25 ? "near" : "far");

function searchResults(query) {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return "";
    const hits = [...families().values()].filter((f) => f.name.toLowerCase().includes(q) || f.tiers.some((i) => i.name.toLowerCase().includes(q))).slice(0, SHOWN);
    if (!hits.length) return `<span class="mwia-dim">No kind of item with tiers by that name.</span>`;
    return hits.map((f) => `<button class="mwia-tiers-hit" data-action="tiers-family" data-family="${esc(f.key)}">${esc(f.name)} <span class="mwia-dim">${esc(f.range)}</span></button>`).join("");
}

function grid(family, matrix, percent, pick, eq) {
    const w = worn();
    const levels = levelsOfYours();
    const head = `<tr><th></th>${matrix.levels.map((l) => `<th>+${l}</th>`).join("")}</tr>`;
    const rows = matrix.cells
        .map((row, t) => {
            const item = family.tiers[t];
            const lock = lockText(item, levels);
            const cells = row
                .map((c) => {
                    const classes = [`mwia-tiers-${shade(c)}`];
                    if (c.price?.made) classes.push("mwia-tiers-made");
                    if (pick && cellId(c) === cellId(pick)) classes.push("mwia-tiers-pick");
                    if (eq.has(cellId(c))) classes.push("mwia-tiers-eq");
                    const yours = w.get(c.hrid) === c.level;
                    if (yours) classes.push("mwia-tiers-yours");
                    const cost = c.price ? `${c.price.made ? "~" : ""}${cellCoins(c.price.cost)}` : "–";
                    return `<td><button class="mwia-tiers-cell ${classes.join(" ")}" data-action="tiers-pick" data-cell="${esc(cellId(c))}"><b>${cost}</b><small>${statText(c.stat, percent)}${yours ? " •" : ""}</small></button></td>`;
                })
                .join("");
            return `<tr${lock ? ' class="mwia-tiers-locked"' : ""}><th title="${esc(item.name + (lock ? ` – ${lock}` : ""))}">${esc(tierName(item))}${lock ? "<small>🔒</small>" : ""}</th>${cells}</tr>`;
        })
        .join("");
    return `<div class="mwia-tiers-scroll"><table class="mwia-tiers-grid">${head}${rows}</table></div>`;
}

function answer(family, matrix, percent, stat, pick) {
    if (!pick) return `<p class="mwia-dim mwia-tiers-answer">Tap a cell: what gives as much for less lights up.</p>`;
    const name = statLabel(stat);
    const lead = `<b>${esc(label(pick))}</b> · ${statText(pick.stat, percent)} ${esc(name)} · ${pick.price ? `${pick.price.made ? "~" : ""}${cellCoins(pick.price.cost)}` : "no price"}`;
    const how = pick.price?.made ? `<div class="mwia-dim">${esc(pick.price.text)}</div>` : "";
    const same = sameOrMore(matrix, pick);
    let verdict = "";
    if (!pick.price) verdict = same.cheaper ? `💡 ${esc(label(same.cheaper))} gives ${statText(same.cheaper.stat, percent)} for ${cellCoins(same.cheaper.price.cost)}` : "";
    else if (same.cheaper) {
        const save = Math.round((1 - same.cheaper.price.cost / pick.price.cost) * 100);
        verdict = `💡 <b>${esc(label(same.cheaper))}</b> gives ${statText(same.cheaper.stat, percent)} for ${same.cheaper.price.made ? "~" : ""}${cellCoins(same.cheaper.price.cost)} <span class="mwia-ok">(−${save}%)</span>`;
    } else verdict = `<span class="mwia-ok">✓ Nothing gives as much for less</span>`;
    const others = same.byTier
        .filter((x) => x.cell)
        .map((x) => `<div>${esc(label(x.cell))} · ${statText(x.cell.stat, percent)} · ${x.cell.price.made ? "~" : ""}${cellCoins(x.cell.price.cost)}${x.cell.price.made ? ` <span class="mwia-dim">(${esc(x.cell.price.text)})</span>` : ""}</div>`)
        .join("");
    const more = others ? `<details class="mwia-tiers-more"><summary class="mwia-dim">As much in each tier ›</summary>${others}</details>` : "";
    return `<div class="mwia-tiers-answer"><div>${lead}</div>${how}${verdict ? `<div>${verdict}</div>` : ""}${more}</div>`;
}

export function renderTiers() {
    const family = currentFamily();
    const mine = yourFamilies();
    let html = `<div class="mwia-tiers">
      <input type="search" class="mwia-tiers-search" placeholder="🔍 Find a kind: Melee Charm, Brush…" value="${esc(T.search)}">
      <div class="mwia-tiers-results">${searchResults(T.search)}</div>`;
    if (mine.length > 1 || (mine.length && mine[0] !== family))
        html += `<div class="mwia-tiers-mine"><span class="mwia-dim">Yours:</span> ${mine
            .slice(0, 10)
            .map((f) => `<button class="mwia-tiers-chip${f === family ? " mwia-tiers-on" : ""}" data-action="tiers-family" data-family="${esc(f.key)}">${esc(f.name)}</button>`)
            .join("")}</div>`;
    if (!family) return html + `<p class="mwia-dim">No kind of item with tiers found in the game's data.</p></div>`;
    const stat = currentStat(family);
    const stats = familyStats(family);
    const { matrix, percent } = matrixFor(family, stat);
    // The pick: the tapped cell, else what you wear of this kind.
    if (T.pickFor !== family.key) T.pick = null;
    const cells = matrix.cells.flat();
    const w = worn();
    const pick = cells.find((c) => cellId(c) === T.pick) || cells.find((c) => w.get(c.hrid) === c.level) || null;
    const eq = new Set(pick ? sameOrMore(matrix, pick).byTier.filter((x) => x.cell).map((x) => cellId(x.cell)) : []);
    html += `<h3>🧮 ${esc(family.name)} <span class="mwia-dim">${esc(family.range)}</span></h3>`;
    if (stats.length > 1)
        html += `<div class="mwia-tiers-stats">${stats
            .map((s) => `<button class="mwia-tiers-chip${s === stat ? " mwia-tiers-on" : ""}" data-action="tiers-stat" data-stat="${esc(s)}">${esc(statLabel(s))}</button>`)
            .join("")}</div>`;
    html += grid(family, matrix, percent, pick, eq);
    html += answer(family, matrix, percent, stat, pick);
    html += `<p class="mwia-dim mwia-tiers-key"><span class="mwia-tiers-swatch mwia-tiers-front"></span> nothing gives as much for less · <span class="mwia-tiers-swatch mwia-tiers-far"></span> pays over · ~ enhanced or made yourself (your time counted, as in 🔨 Make) · • yours</p>`;
    return html + `</div>`;
}

// What the tab's buttons do (ui.js passes data-action tiers-*).
export function tiersAct(target) {
    const v = view();
    switch (target.dataset.action) {
        case "tiers-family":
            v.family = target.dataset.family;
            T.search = "";
            T.pick = null;
            saveView(v);
            break;
        case "tiers-stat": {
            const family = currentFamily();
            if (!family) return undefined;
            v.stats = { ...(v.stats || {}), [family.key]: target.dataset.stat };
            saveView(v);
            break;
        }
        case "tiers-pick":
            T.pick = T.pick === target.dataset.cell ? null : target.dataset.cell;
            T.pickFor = currentFamily()?.key || null;
            break;
        default:
            return undefined;
    }
    return T.deps?.rerender();
}

// The 🏠 tile: the kind on show.
export function tiersStatus() {
    return getClientData() ? currentFamily()?.name || "" : "";
}

function onInput(event) {
    const el = event.target;
    if (!el.classList?.contains("mwia-tiers-search")) return;
    T.search = el.value;
    const box = el.closest(".mwia-tiers")?.querySelector(".mwia-tiers-results");
    if (box) box.innerHTML = searchResults(T.search);
}

// deps: { rerender() }.
export function startTiers(deps) {
    T.deps = deps;
    document.addEventListener("input", onInput, true);
    onPrefsApplied((what) => what.has("tiersView") && T.deps.rerender());
}
