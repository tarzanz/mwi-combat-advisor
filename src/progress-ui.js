// 📊 Progress tab: how your levels and what you own have grown. A point an hour
// is taken while the game is open (progress.js) – kept here for the last days
// and sent to the Pi, which keeps them all; the tab reads the Pi's when it
// opens. What you own (its total, or where the change came from: items, coins,
// market orders), every skill a line (up to five in colour, the rest grey),
// the skills as a list (tap one to put it on the chart), the level-ups by day –
// and one crosshair across the charts to read any moment.

import { getClientData, loadClientData, loadPrices, marketEntry } from "./game-data.js";
import { loadHistory, recentHours } from "./price-history.js";
import { gameLive, onStateChange, state } from "./game-state.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { esc, shortCoins } from "./format.js";
import { COMBAT_SKILLS, DAY, POINT_EVERY_MS, compactPoints, dropStale, expandPoints, fractionalLevel, levelUps, mergePoints, niceTicks, pointFrom, priceGaps, skillProgress, summarize, thinPoints, totalLevel, usualBid, worth } from "./progress.js";
import { durationText } from "./action-time.js";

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
// What you own in three parts: worn and inventory as one, as a loadout change only moves value between them.
const PARTS = [
    ["items", "Items", "#3987e5"],
    ["coins", "Coins", "#d95926"],
    ["list", "Market orders", "#199e70"],
];
const partValue = (p, key) => (key === "items" ? p.w.inv + p.w.eq : p.w[key]);
// The skills chart's colours, a slot a skill (checked for colour blindness against the panel's #171b2e), and the rest's grey.
const SLOTS = ["#3987e5", "#d95926", "#199e70", "#c98500", "#d55181"];
const GHOST = "#4a5384";
const TOTAL_COLOR = "#dfe3f5";
const VIEW_KEY = "mwia-progress-view";
const LIST_SKILLS = 8;
const LIST_DAYS = 5;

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
    autoSkills: [], // the skills coloured while none are picked: the five that gained most
    more: { skills: false, days: false },
};

const characterId = () => state.character?.character?.id ?? null;
const storeKey = () => STORE_PREFIX + (characterId() ?? "unknown");
const n = (v) => Math.round(v).toLocaleString("en-US");
const signed = (v, f = n) => (v > 0 ? "+" : v < 0 ? "−" : "±") + f(Math.abs(v));
const skillName = (s) => s.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const when = (at) => new Date(at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const day = (at) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

// The range: kept with the tab's views (synced with your settings); RANGE_KEY from before that.
function rangeKey() {
    const kept = readView().range;
    if (kept) return kept;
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
    // The charts' crosshair, one moment on every chart drawn.
    document.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("pointerdown", onPointer, { passive: true });
    document.addEventListener("click", onClick);
    onPrefsApplied((what) => what.has("progressView") && P.rerender());
}

// The tab was opened: the Pi's points are read (pi-sync.js listens).
export function progressOpened() {
    ensureOwner();
    P.opened = true;
    if (!P.local.points.length) maybeTake(true);
    emit("opened");
}

// How far a skill got in the last ms, in levels with decimals – 0 when the points don't say.
export function levelsGained(skill, ms) {
    ensureOwner();
    const since = Date.now() - ms;
    const points = mergePoints(P.remote || [], P.local.points).filter((p) => p.at >= since);
    const table = getClientData()?.levelExperienceTable;
    return points.length > 1 ? skillProgress(points, table).find((k) => k.skill === skill)?.gain || 0 : 0;
}

// ----- what the tab shows: kept and synced with your settings (synced-prefs.js) ----

function readView() {
    const base = { mode: "gain", group: "all", worth: "total", gaps: true, skills: null, hidden: [] };
    try {
        return { ...base, ...JSON.parse(localStorage.getItem(VIEW_KEY) || "{}") };
    } catch {
        return base;
    }
}
function saveView(changes) {
    try {
        localStorage.setItem(VIEW_KEY, JSON.stringify({ ...readView(), ...changes }));
    } catch {
        // not remembered
    }
    prefsChanged();
    P.rerender();
}

function onClick(event) {
    const target = event.target.closest?.("[data-progress-range], [data-progress-view], [data-progress-skill], [data-progress-part], [data-progress-more]");
    if (!target) return;
    const d = target.dataset;
    if (d.progressRange) saveView({ range: d.progressRange });
    else if (d.progressView) {
        const [key, value] = d.progressView.split(":");
        saveView({ [key]: key === "gaps" ? !readView().gaps : value });
    } else if (d.progressSkill) {
        // A colour stays with its skill; a sixth replaces the one picked first.
        const picked = [...(readView().skills || P.autoSkills)];
        const i = picked.findIndex((x) => x.skill === d.progressSkill);
        if (i >= 0) picked.splice(i, 1);
        else {
            if (picked.length >= SLOTS.length) picked.shift();
            const used = new Set(picked.map((x) => x.slot));
            picked.push({ skill: d.progressSkill, slot: SLOTS.findIndex((_, k) => !used.has(k)) });
        }
        saveView({ skills: picked });
    } else if (d.progressPart) {
        const hidden = new Set(readView().hidden);
        if (hidden.has(d.progressPart)) hidden.delete(d.progressPart);
        else if (hidden.size < PARTS.length - 1) hidden.add(d.progressPart);
        saveView({ hidden: [...hidden] });
    } else if (d.progressMore) {
        P.more[d.progressMore] = !P.more[d.progressMore];
        P.rerender();
    }
}

// ----- the tab ----------------------------------------------------------------

const seg = (key, options, on) => `<span class="mwia-pseg">${options.map(([value, label]) => `<button class="mwia-link${value === on ? " mwia-progress-on" : ""}" data-progress-view="${key}:${value}">${label}</button>`).join("")}</span>`;
const skillGroup = (skill, group) => group === "all" || (group === "combat") === COMBAT_SKILLS.includes(skill);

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
    const v = readView();
    const shown = all.filter((p) => p.at >= since);
    const gaps = priceGaps(all);
    const gapsShown = gaps.stretches.filter(([, to]) => to >= since).length;
    const owned = v.gaps ? shown.filter((p) => !gaps.ats.has(p.at)) : shown;
    const sw = summarize(owned, since) || s;
    const span = s.days >= 1 ? `${s.days.toFixed(s.days < 10 ? 1 : 0)} days` : `${Math.max(1, Math.round(s.days * 24))} h`;
    const pct = (change, nowValue) => (nowValue - change > 0 ? ` (${signed((change / (nowValue - change)) * 100, (x) => x.toFixed(1))}%)` : "");
    html += `<div class="mwia-progress-heroes">
        <div><div class="mwia-dim">What you own</div><div class="mwia-progress-hero">${shortCoins(sw.worth.now)}</div><div class="${sw.worth.change >= 0 ? "mwia-up" : "mwia-down"}">${signed(sw.worth.change, shortCoins)}${pct(sw.worth.change, sw.worth.now)} in ${span}</div></div>
        <div><div class="mwia-dim">Total level</div><div class="mwia-progress-hero">${n(s.total.now)}</div><div class="${s.total.change >= 0 ? "mwia-up" : "mwia-down"}">${signed(s.total.change)} in ${span}</div></div>
      </div>`;
    if (shown.length < 2) {
        html += `<p class="mwia-dim">One point so far in this range (${when(s.to.at)}) – the lines start with the next, an hour on.</p>`;
        return html + sourceLine(all) + "</div>";
    }
    html += worthSection(owned, v, gapsShown);
    html += skillsSection(shown, v, span, all);
    html += levelUpsSection(shown);
    html += sourceLine(all) + "</div>";
    return html;
}

function worthSection(points, v, gapsShown) {
    const parts = PARTS.filter(([key]) => !v.hidden.includes(key));
    const first = points[0];
    const last = points[points.length - 1];
    const sum = (p) => parts.reduce((a, [key]) => a + partValue(p, key), 0);
    const times = points.map((p) => p.at);
    const gapButton = gapsShown || !v.gaps ? `<button class="mwia-link mwia-pgaps" data-progress-view="gaps:toggle">${v.gaps ? "☑" : "☐"} Hide price gaps${gapsShown ? ` (${gapsShown})` : ""}</button>` : "";
    let html = `<div class="mwia-pchart-box"><div class="mwia-pchart-head"><span class="mwia-pchart-title">What you own</span>${seg("worth", [["total", "Total"], ["split", "Where it came from"]], v.worth)}${gapButton}</div>`;
    if (v.worth === "split") {
        const series = [{ label: "Total", color: TOTAL_COLOR, values: points.map((p) => sum(p) - sum(first)) }, ...parts.map(([key, label, color]) => ({ label, color, values: points.map((p) => partValue(p, key) - partValue(first, key)) }))];
        html += chart({ title: "What you own: change since the start", times, series, kind: "change", zero: true, labels: true });
    } else html += chart({ title: "What you own", times, series: [{ label: "", color: SLOTS[0], values: points.map(sum) }], kind: "coins" });
    html += `<div class="mwia-plegend">${PARTS.map(([key, label, color]) => {
        const change = partValue(last, key) - partValue(first, key);
        return `<button class="mwia-link${v.hidden.includes(key) ? " mwia-poff" : ""}" data-progress-part="${key}"><span class="mwia-pswatch" style="background:${color}"></span>${label} ${shortCoins(partValue(last, key))} <span class="${change > 0 ? "mwia-up" : change < 0 ? "mwia-down" : "mwia-dim"}">${signed(change, shortCoins)}</span></button>`;
    }).join("")}</div></div>`;
    return html;
}

function skillsSection(points, v, span, all) {
    const table = getClientData()?.levelExperienceTable;
    const stats = skillProgress(points, table, all);
    P.autoSkills = stats.filter((k) => k.gain > 0).slice(0, SLOTS.length).map((k, slot) => ({ skill: k.skill, slot }));
    const picked = (v.skills || P.autoSkills).filter((x) => x.slot >= 0 && x.slot < SLOTS.length);
    const colorOf = (skill) => SLOTS[picked.find((x) => x.skill === skill)?.slot] || null;
    const first = points[0];
    const level = (p, skill) => fractionalLevel(table, p.xp[skill], p.lv[skill]);
    const skills = stats.map((k) => k.skill).filter((skill) => skillGroup(skill, v.group) || colorOf(skill));
    const series = skills.map((skill) => {
        const start = level(first, skill);
        return { label: skillName(skill), color: colorOf(skill), ghost: !colorOf(skill), values: points.map((p) => (v.mode === "gain" ? level(p, skill) - start : level(p, skill))) };
    });
    let html = `<div class="mwia-pchart-box"><div class="mwia-pchart-head"><span class="mwia-pchart-title">Skills</span>${seg("mode", [["gain", "Levels gained"], ["level", "Level"]], v.mode)}${seg("group", [["all", "All"], ["skilling", "Skilling"], ["combat", "Combat"]], v.group)}</div>`;
    html += chart({ title: v.mode === "gain" ? "Levels gained" : "Levels", times: points.map((p) => p.at), series, kind: v.mode, zero: v.mode === "gain", labels: true, tall: true });
    const listed = stats.filter((k) => skillGroup(k.skill, v.group));
    const cut = P.more.skills ? listed.length : Math.min(listed.length, LIST_SKILLS);
    const rows = [...listed.slice(0, cut), ...listed.slice(cut).filter((k) => colorOf(k.skill))];
    html += `<div class="mwia-rows mwia-pskills">${rows.map((k) => {
        const color = colorOf(k.skill);
        const moved = k.xp > 0;
        const bar = k.frac === null ? "" : `<span class="mwia-pbar"><i style="width:${Math.round(k.frac * 100)}%"></i></span>${Math.floor(k.frac * 100)}% · `;
        // The next level: hours of training at the last job's pace, not at the range's average with the hours spent elsewhere.
        const next = k.nextIn === null ? "" : `<span title="${esc(`${k.level + 1} after ${durationText(k.nextIn / 1000)} of training at ${shortCoins(k.pace.perHour * 24)} XP a day, the pace of its last job (${when(k.pace.at)})`)}">${k.level + 1} in ${durationText(k.nextIn / 1000)} at ${shortCoins(k.pace.perHour * 24)} XP/day</span>`;
        const line2 = bar + [next, moved ? `avg ${shortCoins(k.perDay)} XP/day` : `no XP in ${span}`].filter(Boolean).join(" · ");
        return `<div class="mwia-row mwia-pskill${color ? " mwia-pskill-on" : ""}${moved ? "" : " mwia-dim"}" data-progress-skill="${esc(k.skill)}"><div class="mwia-row-main"><div class="mwia-row-l1"><span class="mwia-row-name"${color ? ` style="color:${color}"` : ""}><span class="mwia-pkey" style="background:${color || GHOST}"></span>${esc(skillName(k.skill))} ${k.level}</span><span class="mwia-row-num">${k.gain >= 0.05 ? `${signed(k.gain, (x) => x.toFixed(1))} lv` : "–"}</span></div><div class="mwia-row-l2 mwia-dim">${line2}</div></div></div>`;
    }).join("")}</div>`;
    if (listed.length > LIST_SKILLS) html += `<button class="mwia-link" data-progress-more="skills">${P.more.skills ? "Fewer" : `All ${listed.length} skills`}</button>`;
    return html + "</div>";
}

function levelUpsSection(points) {
    const days = levelUps(points);
    if (!days.length) return "";
    const count = days.reduce((a, d) => a + d.ups.reduce((b, u) => b + u.to - u.from + 1, 0), 0);
    const list = P.more.days ? days : days.slice(0, LIST_DAYS);
    let html = `<h3 class="mwia-plevels-head">Level-ups <span class="mwia-dim">${n(count)}</span></h3><div class="mwia-plevels">`;
    html += list.map((d) => `<div class="mwia-plevel"><span class="mwia-dim">${day(d.day)}</span><span>${d.ups.map((u) => `<span class="mwia-pchip">${esc(skillName(u.skill))} ${u.from === u.to ? u.to : `${u.from}–${u.to}`}</span>`).join("")}</span></div>`).join("");
    html += "</div>";
    if (days.length > LIST_DAYS) html += `<button class="mwia-link" data-progress-more="days">${P.more.days ? "Fewer" : `All ${days.length} days`}</button>`;
    return html;
}

function sourceLine(all) {
    const first = all[0];
    const pi = P.sync.linked ? (P.sync.error ? ` Pi: ${esc(P.sync.error)}.` : P.remote ? " The older points come from your Pi." : " Reading your Pi …") : " Not linked to a Pi: this browser keeps the last two days an hour apart and a point a day before that.";
    return `<p class="mwia-dim">What you own is valued at the usual best bid – the median of the week's bids in the price history your Pi keeps (the bid now where it has none; the vendor's price where that is more) – coins, your inventory, what you wear and what your market orders hold. Hide price gaps leaves out stretches where that fell more than 12% and was back inside a day (an item valued far too low while nobody bid on it). Tap a part of what you own to leave it out, a skill to put it on the chart or take it off. Levels have decimals from the game's XP table; the time to the next is hours of training at the pace of the skill's last job. A point an hour while the game is open with the script${first ? `; the first ${when(first.at)}` : ""}.${pi}</p>`;
}

// ----- a chart -----------------------------------------------------------------

const FORMATS = {
    coins: { axis: shortCoins, tip: shortCoins, integer: false },
    change: { axis: (x) => (x > 0 ? "+" : "") + shortCoins(x), tip: (x) => signed(x, shortCoins), integer: false },
    gain: { axis: (x) => (x > 0 ? "+" : "") + n(x), tip: (x) => signed(x, (y) => y.toFixed(1)), integer: true },
    level: { axis: n, tip: (x) => x.toFixed(1), integer: true },
};

// Lines on one scale: series [{ label, color, values (one a time), ghost }] – ghosts thin and grey, for
// context; the others coloured, named at their end (labels) and read by the crosshair (onPointer).
function chart({ title, times, series, kind, zero = false, labels = false, tall = false }) {
    const f = FORMATS[kind];
    const values = series.flatMap((x) => x.values).filter(Number.isFinite);
    if (zero) values.push(0);
    const ticks = niceTicks(Math.min(...values), Math.max(...values), 3, { integer: f.integer });
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const t0 = times[0];
    const t1 = times[times.length - 1];
    const x = (at) => ((at - t0) / Math.max(1, t1 - t0)) * 1000;
    const y = (value) => 100 - ((value - lo) / Math.max(1e-9, hi - lo)) * 100;
    const path = (vals) => vals.map((value, i) => `${i ? "L" : "M"}${x(times[i]).toFixed(1)},${y(value).toFixed(2)}`).join("");
    const ghosts = series.filter((x) => x.ghost);
    const lines = series.filter((x) => !x.ghost);
    const svg = [
        ...ghosts.map((g) => `<path class="mwia-pchart-ghost" d="${path(g.values)}" style="stroke:${GHOST}" vector-effect="non-scaling-stroke"/>`),
        ...lines.map((l) => `<path class="mwia-pchart-ring" d="${path(l.values)}" vector-effect="non-scaling-stroke"/><path d="${path(l.values)}" style="stroke:${l.color}" vector-effect="non-scaling-stroke"/>`),
    ].join("");
    const grid = ticks.map((t) => `<div class="mwia-pchart-grid${zero && t === 0 ? " mwia-pchart-zero" : ""}" style="top:${y(t).toFixed(2)}%"><span>${f.axis(t)}</span></div>`).join("");
    const spanDays = (t1 - t0) / DAY;
    const xLabels = [t0, (t0 + t1) / 2, t1].map((at, i) => `<span style="left:${i * 50}%">${spanDays > 3 ? day(at) : when(at)}</span>`).join("");
    // The names at the lines' ends, pushed apart to stay readable (13 px at the plot's height).
    let ends = "";
    if (labels && lines.length) {
        const gap = 1300 / (tall ? 180 : 150);
        const placed = lines.map((l) => ({ l, top: y(l.values[l.values.length - 1]) })).sort((a, b) => a.top - b.top);
        for (let i = 1; i < placed.length; i++) placed[i].top = Math.max(placed[i].top, placed[i - 1].top + gap);
        ends = placed.map((p) => `<span class="mwia-pchart-end" style="top:${p.top.toFixed(1)}%;color:${p.l.color}">${esc(p.l.label)}</span>`).join("");
    }
    const data = esc(JSON.stringify({ kind, t: times, lo, hi, s: lines.map((l) => ({ l: l.label, c: l.color, v: l.values.map((value) => Math.round(value * 1000) / 1000) })) }));
    const last = lines[0]?.values;
    const aria = lines.length === 1 && last ? `${title}: ${f.tip(last[0])} to ${f.tip(last[last.length - 1])}` : `${title}: ${lines.map((l) => l.label).join(", ")}`;
    return `<div class="mwia-pchart${labels && ends ? " mwia-pchart-labels" : ""}${tall ? " mwia-pchart-tall" : ""}" data-chart="${data}" role="img" aria-label="${esc(aria)}">
        <div class="mwia-pchart-plot">${grid}
          <svg viewBox="0 0 1000 100" preserveAspectRatio="none">${svg}</svg>${ends}
          <div class="mwia-pchart-cross mwia-hidden"></div><div class="mwia-pchart-dots"></div><div class="mwia-pchart-tip mwia-hidden"></div>
        </div>
        <div class="mwia-pchart-x">${xLabels}</div>
      </div>`;
}

const chartData = new WeakMap();
function dataOf(box) {
    const raw = box.dataset.chart;
    const kept = chartData.get(box);
    if (kept && kept.raw === raw) return kept.data;
    try {
        const data = JSON.parse(raw);
        chartData.set(box, { raw, data });
        return data;
    } catch {
        return null;
    }
}

// The pointer over a chart reads that moment on every chart; anywhere else it clears them.
function onPointer(event) {
    const box = event.target.closest?.(".mwia-pchart");
    const charts = document.querySelectorAll(".mwia-pchart");
    if (!box) {
        for (const other of document.querySelectorAll(".mwia-pchart.mwia-pchart-hover")) hideCross(other);
        return;
    }
    const data = dataOf(box);
    if (!data?.t?.length) return;
    const rect = box.querySelector(".mwia-pchart-plot").getBoundingClientRect();
    const share = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    const at = data.t[0] + share * (data.t[data.t.length - 1] - data.t[0]);
    for (const c of charts) showCross(c, at);
}

function showCross(box, at) {
    const data = dataOf(box);
    if (!data?.t?.length || !data.s.length) return hideCross(box);
    const t0 = data.t[0];
    const t1 = data.t[data.t.length - 1];
    let best = 0;
    for (let i = 1; i < data.t.length; i++) if (Math.abs(data.t[i] - at) < Math.abs(data.t[best] - at)) best = i;
    const left = ((data.t[best] - t0) / Math.max(1, t1 - t0)) * 100;
    const top = (value) => 100 - ((value - data.lo) / Math.max(1e-9, data.hi - data.lo)) * 100;
    const f = FORMATS[data.kind];
    box.classList.add("mwia-pchart-hover");
    const cross = box.querySelector(".mwia-pchart-cross");
    const dots = box.querySelector(".mwia-pchart-dots");
    const tip = box.querySelector(".mwia-pchart-tip");
    cross.classList.remove("mwia-hidden");
    tip.classList.remove("mwia-hidden");
    cross.style.left = `${left}%`;
    dots.innerHTML = data.s.map((x) => `<div class="mwia-pchart-dot" style="left:${left}%;top:${top(x.v[best])}%;background:${x.c}"></div>`).join("");
    if (data.s.length === 1 && !data.s[0].l) {
        const value = data.s[0].v[best];
        tip.className = "mwia-pchart-tip";
        tip.innerHTML = `<b>${f.tip(value)}</b> <span class="mwia-dim">${when(data.t[best])}${best ? ` · ${signed(value - data.s[0].v[0], f.tip)} since the start` : ""}</span>`;
        tip.style.left = `${Math.min(Math.max(left, 18), 82)}%`;
        tip.style.right = "";
        return;
    }
    // Several lines: the moment, then each line's value (biggest first), beside the crosshair.
    const rows = data.s.map((x) => [x, x.v[best]]).sort((a, b) => b[1] - a[1]);
    tip.className = "mwia-pchart-tip mwia-pchart-tip-in";
    tip.innerHTML = `<div class="mwia-dim">${when(data.t[best])}</div>${rows.map(([x, value]) => `<div><span class="mwia-pkey" style="background:${x.c}"></span><b>${f.tip(value)}</b> <span class="mwia-dim">${esc(x.l)}</span></div>`).join("")}`;
    if (left > 55) {
        tip.style.left = "";
        tip.style.right = `calc(${100 - left}% + 8px)`;
    } else {
        tip.style.right = "";
        tip.style.left = `calc(${left}% + 8px)`;
    }
}

function hideCross(box) {
    box.classList.remove("mwia-pchart-hover");
    for (const el of box.querySelectorAll(".mwia-pchart-cross, .mwia-pchart-tip")) el.classList.add("mwia-hidden");
    const dots = box.querySelector(".mwia-pchart-dots");
    if (dots) dots.innerHTML = "";
}
