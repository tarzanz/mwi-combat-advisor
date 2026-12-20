// 📊 Progress tab: how your levels and what you own have grown. A point an hour
// is taken while the game is open (progress.js) – kept here for the last days
// and sent to the Pi, which keeps them all; the tab reads the Pi's when it
// opens. Two charts – what you own, your total level – one scale each, a
// crosshair to read any moment, and a table of the skills: levels and XP
// gained in the range, XP a day.

import { getClientData, loadClientData, loadPrices, marketEntry } from "./game-data.js";
import { loadHistory, recentHours } from "./price-history.js";
import { gameLive, onStateChange, state } from "./game-state.js";
import { esc, shortCoins } from "./format.js";
import { DAY, POINT_EVERY_MS, compactPoints, dropStale, expandPoints, mergePoints, niceTicks, pointFrom, summarize, thinPoints, totalLevel, usualBid, worth } from "./progress.js";

const STORE_PREFIX = "mwia-progress:";
const RANGE_KEY = "mwia-progress-range";
const LOCAL_MAX = 150;
const CHECK_EVERY_MS = 5 * 60 * 1000;
const FIRST_AFTER_MS = 20 * 1000;
const RANGES = [
    { key: "1d", label: "24 h", ms: DAY },
    { key: "7d", label: "7 days", ms: 7 * DAY },
    { key: "30d", label: "30 days", ms: 30 * DAY },
    { key: "all", label: "All", ms: Infinity },
];
const PARTS = [
    ["coins", "Coins"],
    ["inv", "Inventory"],
    ["eq", "Worn"],
    ["list", "Market orders"],
];

const P = {
    win: null,
    rerender: () => {},
    local: { points: [], sentUpTo: 0 },
    owner: null,
    remote: null, // the Pi's points, once read this page
    remoteAt: 0,
    taking: null,
    opened: false,
    sync: { linked: false, at: null, error: "" },
    listeners: new Set(),
};

const characterId = () => state.character?.character?.id ?? null;
const storeKey = () => STORE_PREFIX + (characterId() ?? "unknown");
const n = (v) => Math.round(v).toLocaleString("en-US");
const signed = (v, f = n) => (v > 0 ? "+" : v < 0 ? "−" : "±") + f(Math.abs(v));
const skillName = (s) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const when = (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (at) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function rangeKey() {
    try {
        return localStorage.getItem(RANGE_KEY) || "7d";
    } catch {
        return "7d";
    }
}

function ensureOwner() {
    const owner = characterId();
    if (owner === null || owner === P.owner) return;
    P.owner = owner;
    P.remote = null;
    try {
        const saved = JSON.parse(localStorage.getItem(storeKey()) || "null");
        P.local = { points: mergePoints(expandPoints(saved?.points), []), sentUpTo: Number(saved?.sentUpTo) || 0 };
    } catch {
        P.local = { points: [], sentUpTo: 0 };
    }
}

function saveLocal() {
    // The browser keeps only the last two days an hour apart, then a day apart – the Pi keeps the rest.
    const unsent = P.local.points.filter((p) => p.at > P.local.sentUpTo);
    const kept = thinPoints(P.local.points, Date.now(), { hourlyDays: 2 });
    P.local.points = mergePoints(kept.slice(-LOCAL_MAX), unsent);
    try {
        localStorage.setItem(storeKey(), JSON.stringify({ points: compactPoints(P.local.points), sentUpTo: P.local.sentUpTo }));
    } catch {
        // just not remembered
    }
}

const emit = (why) => P.listeners.forEach((l) => l(why));
export const onProgressChanged = (listener) => P.listeners.add(listener);

// For the Pi: the points it hasn't had, and the character they are for.
export function progressForPi() {
    ensureOwner();
    if (characterId() === null) return null;
    return { character: String(characterId()), points: P.local.points.filter((p) => p.at > P.local.sentUpTo) };
}
export function progressSentToPi(character, upTo) {
    if (String(characterId()) !== String(character)) return;
    P.local.sentUpTo = Math.max(P.local.sentUpTo, upTo);
    saveLocal();
}
export function progressFromPi(character, points, compact = false) {
    if (String(characterId()) !== String(character)) return;
    P.remote = mergePoints(compact ? expandPoints(points) : points, []);
    P.remoteAt = Date.now();
    P.rerender();
}
export function progressSyncStatus(status) {
    const before = JSON.stringify(P.sync);
    P.sync = { ...P.sync, ...status };
    if (JSON.stringify(P.sync) !== before) P.rerender();
}
// Whether the Pi's points are wanted: the tab has been opened, and they weren't read in the last minutes.
export const progressWanted = () => P.opened && (!P.remote || Date.now() - P.remoteAt > 10 * 60 * 1000);

// A point now, if the last is an hour old: game data and prices first.
async function maybeTake(force = false) {
    // Only from a tab the game talks to now: one another device's login cut off has old levels.
    if (P.taking || !state.character || !gameLive()) return;
    ensureOwner();
    const last = P.local.points[P.local.points.length - 1];
    if (!force && last && Date.now() - last.at < POINT_EVERY_MS - 60 * 1000) return;
    P.taking = (async () => {
        try {
            const data = getClientData() || (await loadClientData(P.win));
            await loadPrices();
            // The price history (with the Pi's hours) for the usual bids; without it, the bids now.
            await loadHistory().catch(() => {});
            const point = pointFrom({
                skills: state.character.characterSkills || [],
                items: [...state.items.values()],
                listings: state.character.myMarketListings || [],
                bidOf: (hrid, level) => usualBid(recentHours(hrid, level, 7), marketEntry(hrid, level)?.b || 0),
                vendorOf: (hrid) => data?.itemDetailMap?.[hrid]?.sellPrice || 0,
            });
            if (!Object.keys(point.lv).length) return;
            P.local.points = mergePoints(P.local.points, [point]);
            saveLocal();
            emit("point");
            P.rerender();
        } catch (error) {
            console.warn("[MWI Advisor] progress", error);
        } finally {
            P.taking = null;
        }
    })();
}

export function startProgress({ win, rerender }) {
    P.win = win;
    P.rerender = rerender || (() => {});
    onStateChange((type) => {
        if (type === "init_character_data") {
            ensureOwner();
            setTimeout(() => maybeTake(), FIRST_AFTER_MS);
        }
    });
    if (state.character) setTimeout(() => maybeTake(), FIRST_AFTER_MS);
    setInterval(() => maybeTake(), CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", () => !document.hidden && maybeTake());
    // The charts' crosshair, for every chart drawn.
    document.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerdown", onPointer, { passive: true });
    document.addEventListener("click", (event) => {
        const button = event.target.closest?.("[data-progress-range]");
        if (!button) return;
        try {
            localStorage.setItem(RANGE_KEY, button.dataset.progressRange);
        } catch {
            // not remembered
        }
        P.rerender();
    });
}

// The tab was opened: the Pi's points are read (pi-sync.js listens).
export function progressOpened() {
    ensureOwner();
    P.opened = true;
    if (!P.local.points.length) maybeTake(true);
    emit("opened");
}

// ----- the tab ----------------------------------------------------------------

export function renderProgress() {
    ensureOwner();
    const all = dropStale(mergePoints(P.remote || [], P.local.points));
    const range = RANGES.find((r) => r.key === rangeKey()) || RANGES[1];
    const now = Date.now();
    const since = Number.isFinite(range.ms) ? now - range.ms : 0;
    const buttons = RANGES.map((r) => `<button class="mwia-link${r === range ? " mwia-progress-on" : ""}" data-progress-range="${r.key}">${r.label}</button>`).join("");
    let html = `<div class="mwia-progress"><div class="mwia-progress-ranges">${buttons}</div>`;
    const s = summarize(all, since);
    if (!s) {
        html += `<p class="mwia-dim">No points yet. The first is taken about 20 seconds after the game loads (it needs the game's data and prices), then one an hour while the game is open.</p>${sourceLine(all)}</div>`;
        return html;
    }
    const shown = all.filter((p) => p.at >= since);
    const span = s.days >= 1 ? `${s.days.toFixed(s.days < 10 ? 1 : 0)} days` : `${Math.max(1, Math.round(s.days * 24))} h`;
    const pct = (change, nowValue) => (nowValue - change > 0 ? ` (${signed((change / (nowValue - change)) * 100, (v) => v.toFixed(1))}%)` : "");
    html += `<div class="mwia-progress-heroes">
        <div><div class="mwia-dim">What you own</div><div class="mwia-progress-hero">${shortCoins(s.worth.now)}</div><div class="${s.worth.change >= 0 ? "mwia-up" : "mwia-down"}">${signed(s.worth.change, shortCoins)}${pct(s.worth.change, s.worth.now)} in ${span}</div></div>
        <div><div class="mwia-dim">Total level</div><div class="mwia-progress-hero">${n(s.total.now)}</div><div class="${s.total.change >= 0 ? "mwia-up" : "mwia-down"}">${signed(s.total.change)} in ${span}</div></div>
      </div>`;
    if (shown.length < 2) html += `<p class="mwia-dim">One point so far in this range (${when(s.to.at)}) – the lines start with the next, an hour on.</p>`;
    else {
        html += chart("What you own", shown.map((p) => [p.at, worth(p)]), "coins");
        html += chart("Total level", shown.map((p) => [p.at, totalLevel(p)]), "level");
    }
    html += `<h3>What you own</h3><table class="mwia-progress-table"><thead><tr><th></th><th>Now</th><th>Change</th></tr></thead><tbody>${PARTS.map(([k, label]) => `<tr><td>${label}</td><td>${shortCoins(s.worth.parts[k].now)}</td><td class="${s.worth.parts[k].change > 0 ? "mwia-up" : s.worth.parts[k].change < 0 ? "mwia-down" : "mwia-dim"}">${signed(s.worth.parts[k].change, shortCoins)}</td></tr>`).join("")}</tbody></table>`;
    const gained = s.skills.filter((k) => k.xp > 0);
    const rest = s.skills.filter((k) => !(k.xp > 0));
    const row = (k) => `<tr class="${k.xp > 0 ? "" : "mwia-dim"}"><td>${esc(skillName(k.skill))}</td><td>${n(k.level)}</td><td>${k.levels ? signed(k.levels) : ""}</td><td>${k.xp > 0 ? shortCoins(k.xp) : ""}</td><td>${k.xp > 0 && s.days >= 0.5 ? shortCoins(k.perDay) : ""}</td></tr>`;
    html += `<h3>Skills</h3><table class="mwia-progress-table"><thead><tr><th>Skill</th><th>Level</th><th>Levels</th><th>XP gained</th><th>XP a day</th></tr></thead><tbody>${gained.map(row).join("")}${rest.length ? `<tr><td colspan="5" class="mwia-dim">No XP in ${span}: ${rest.map((k) => `${esc(skillName(k.skill))} ${n(k.level)}`).join(", ")}</td></tr>` : ""}</tbody></table>`;
    html += sourceLine(all) + "</div>";
    return html;
}

function sourceLine(all) {
    const first = all[0];
    const pi = P.sync.linked ? (P.sync.error ? ` Pi: ${esc(P.sync.error)}.` : P.remote ? " The older points come from your Pi." : " Reading your Pi …") : " Not linked to a Pi: this browser keeps the last two days an hour apart and a point a day before that.";
    return `<p class="mwia-dim">What you own is valued at the usual best bid – the median of the week's bids in the price history your Pi keeps (the bid now where it has none; the vendor's price where that is more) – coins, your inventory, what you wear and what your market orders hold. A point an hour while the game is open with the script${first ? `; the first ${when(first.at)}` : ""}.${pi}</p>`;
}

// A line chart: points [[at, value]], one scale, a crosshair (onPointer) to read it.
function chart(title, points, kind) {
    const values = points.map((p) => p[1]);
    const ticks = niceTicks(Math.min(...values), Math.max(...values), 3, { integer: kind === "level" });
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const t0 = points[0][0];
    const t1 = points[points.length - 1][0];
    const x = (at) => ((at - t0) / Math.max(1, t1 - t0)) * 1000;
    const y = (v) => 100 - ((v - lo) / Math.max(1e-9, hi - lo)) * 100;
    // Levels go up in steps; what you own moves between points.
    let d = `M${x(points[0][0]).toFixed(1)},${y(points[0][1]).toFixed(2)}`;
    for (let i = 1; i < points.length; i++) {
        if (kind === "level") d += `H${x(points[i][0]).toFixed(1)}`;
        d += `${kind === "level" ? "V" : `L${x(points[i][0]).toFixed(1)},`}${y(points[i][1]).toFixed(2)}`;
    }
    const fmt = kind === "coins" ? shortCoins : n;
    const grid = ticks.map((t) => `<div class="mwia-pchart-grid" style="top:${y(t).toFixed(2)}%"><span>${fmt(t)}</span></div>`).join("");
    const spanDays = (t1 - t0) / DAY;
    const xLabels = [t0, (t0 + t1) / 2, t1].map((at, i) => `<span style="left:${i * 50}%">${spanDays > 3 ? day(at) : when(at)}</span>`).join("");
    const data = esc(JSON.stringify({ kind, p: points.map(([at, v]) => [at, v]) }));
    return `<div class="mwia-pchart-box"><div class="mwia-pchart-title">${esc(title)}</div>
      <div class="mwia-pchart" data-chart="${data}" role="img" aria-label="${esc(`${title}: ${fmt(values[0])} to ${fmt(values[values.length - 1])}`)}">
        <div class="mwia-pchart-plot">${grid}
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none"><path d="${d}" vector-effect="non-scaling-stroke"/></svg>
          <div class="mwia-pchart-cross mwia-hidden"></div><div class="mwia-pchart-dot mwia-hidden"></div><div class="mwia-pchart-tip mwia-hidden"></div>
        </div>
        <div class="mwia-pchart-x">${xLabels}</div>
      </div></div>`;
}

function onPointer(event) {
    const box = event.target.closest?.(".mwia-pchart");
    for (const other of document.querySelectorAll(".mwia-pchart.mwia-pchart-hover")) if (other !== box) hideCross(other);
    if (!box) return;
    let data;
    try {
        data = JSON.parse(box.dataset.chart);
    } catch {
        return;
    }
    const plot = box.querySelector(".mwia-pchart-plot");
    const rect = plot.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const t0 = data.p[0][0];
    const t1 = data.p[data.p.length - 1][0];
    const at = t0 + f * (t1 - t0);
    let best = 0;
    for (let i = 1; i < data.p.length; i++) if (Math.abs(data.p[i][0] - at) < Math.abs(data.p[best][0] - at)) best = i;
    const [pAt, value] = data.p[best];
    const left = ((pAt - t0) / Math.max(1, t1 - t0)) * 100;
    const values = data.p.map((p) => p[1]);
    const ticks = niceTicks(Math.min(...values), Math.max(...values), 3, { integer: data.kind === "level" });
    const top = 100 - ((value - ticks[0]) / Math.max(1e-9, ticks[ticks.length - 1] - ticks[0])) * 100;
    const fmt = data.kind === "coins" ? shortCoins : n;
    const change = value - data.p[0][1];
    box.classList.add("mwia-pchart-hover");
    const cross = box.querySelector(".mwia-pchart-cross");
    const dot = box.querySelector(".mwia-pchart-dot");
    const tip = box.querySelector(".mwia-pchart-tip");
    cross.classList.remove("mwia-hidden");
    dot.classList.remove("mwia-hidden");
    tip.classList.remove("mwia-hidden");
    cross.style.left = `${left}%`;
    dot.style.left = `${left}%`;
    dot.style.top = `${top}%`;
    tip.innerHTML = `<b>${fmt(value)}</b> <span class="mwia-dim">${when(pAt)}${best ? ` · ${signed(change, fmt)} since the start` : ""}</span>`;
    tip.style.left = `${Math.min(Math.max(left, 18), 82)}%`;
}

function hideCross(box) {
    box.classList.remove("mwia-pchart-hover");
    for (const el of box.querySelectorAll(".mwia-pchart-cross, .mwia-pchart-dot, .mwia-pchart-tip")) el.classList.add("mwia-hidden");
}

