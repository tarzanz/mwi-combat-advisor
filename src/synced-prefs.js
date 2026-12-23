// Which settings your devices share through the Pi (pi-sync.js sends them;
// src/prefs.js merges): the advisor's settings – Skilling's XP/gold focus (and
// per skill), sell at, teas, the plan, the combat and Labyrinth choices, the ⚔
// and 📈 plans' settings … –, the items you keep (🔒 Keep in the sell list),
// which loadouts are for the Labyrinth, the inventory's sort, the shrine planner's levels, the 🎯 target levels, the 🔨 Make plans, the 📒 one-offs you follow, what 📊 Progress shows and how far back the price chart goes. Not shared:
// what only suits a device – the skill shown, the simulation's accuracy
// (a phone is slower), where buttons sit, what is open.
//
// The Pi's settings lead: a device linked anew takes them, a change on any
// device goes to the Pi a few seconds later and the others take it on their
// next sync (on coming back to the page, every 15 minutes).

import { emptyPrefs, notePrefs, prefsToApply } from "./prefs.js";

const SHADOW_KEY = "mwia-prefs-synced"; // the document as last synced
// Settings that stay on the device.
const LOCAL_SETTINGS = new Set(["skillingSkill", "accuracy", "labyFloor"]);
const STORED = { keep: "mwia-keep", loadoutPurpose: "mwia-loadout-purpose", invSort: "mwia-inv-sort", shrinePlan: "mwia-shrine-plan", trialCalibration: "mwia-trial-calibration", marketFilter: "mwia-market-filter", oneOffLog: "mwia-oneoff-log", targetLevels: "mwia-target-levels", progressView: "mwia-progress-view", tiersView: "mwia-tiers", chartRange: "mwia-chart-range" };

const s = { settings: null, listeners: new Set(), applied: new Set(), status: { linked: false, at: null, error: "" } };

const readJson = (key) => {
    try {
        const raw = localStorage.getItem(key);
        return raw === null ? undefined : JSON.parse(raw);
    } catch {
        return undefined;
    }
};
const writeJson = (key, value) => {
    try {
        if (value === null || value === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // not kept
    }
};
const readString = (key) => {
    try {
        return localStorage.getItem(key) ?? undefined;
    } catch {
        return undefined;
    }
};

// The advisor's settings: read() -> the settings now, apply(changes) -> takes them.
export function registerSettings({ read, apply }) {
    s.settings = { read, apply };
}

// Called where a shared setting changes: the Pi gets it a few seconds later.
export function prefsChanged() {
    for (const listener of s.listeners) listener();
}
export function onPrefsChanged(listener) {
    s.listeners.add(listener);
}
// Called after the Pi's settings were taken (what changed: "settings", "keep", …).
export function onPrefsApplied(listener) {
    s.applied.add(listener);
}

// What this device has now, flat: "s.goldWeight", "keep", …
export function currentPrefs() {
    const out = {};
    const settings = s.settings?.read() || {};
    for (const [key, value] of Object.entries(settings)) if (!LOCAL_SETTINGS.has(key) && value !== undefined) out[`s.${key}`] = value;
    const keep = readJson(STORED.keep);
    out.keep = Array.isArray(keep) ? [...keep].sort() : [];
    const purpose = readJson(STORED.loadoutPurpose);
    out.loadoutPurpose = purpose && typeof purpose === "object" && !Array.isArray(purpose) ? purpose : {};
    out.invSort = readString(STORED.invSort) || "bid";
    // The 🏛 shrine buff planner's target levels: { buffHrid: level }.
    const shrines = readJson(STORED.shrinePlan);
    out.shrinePlan = shrines && typeof shrines === "object" && !Array.isArray(shrines) ? shrines : {};
    // The 🩹 Trial healer's fit of the team to the last trial (a few numbers; the week's data is gone after the reset).
    const fit = readJson(STORED.trialCalibration);
    out.trialCalibration = fit && typeof fit === "object" ? fit : null;
    // The Marketplace's role / level filter.
    const market = readJson(STORED.marketFilter);
    out.marketFilter = market && typeof market === "object" && !Array.isArray(market) ? market : null;
    // 📒 The one-offs you follow: what was expected, what sold (a few small entries, every character's).
    const oneOffs = readJson(STORED.oneOffLog);
    out.oneOffLog = oneOffs && typeof oneOffs === "object" && Array.isArray(oneOffs.jobs) ? oneOffs : { jobs: [] };
    // 🎯 The level asked for in the action window, per skill: { milking: 85 }.
    const levels = readJson(STORED.targetLevels);
    out.targetLevels = levels && typeof levels === "object" && !Array.isArray(levels) ? levels : {};
    // 📊 What the Progress tab shows: the range, the views, the skills on the chart.
    const progressView = readJson(STORED.progressView);
    out.progressView = progressView && typeof progressView === "object" && !Array.isArray(progressView) ? progressView : {};
    // 🧮 Tiers: the kind of item on show and the stat weighed for each kind.
    const tiersView = readJson(STORED.tiersView);
    out.tiersView = tiersView && typeof tiersView === "object" && !Array.isArray(tiersView) ? tiersView : {};
    // 📈 How many days the marketplace's price chart shows.
    out.chartRange = Number(readJson(STORED.chartRange)) || 30;
    // The 🔨 Make tab's plan of each character this device has one for: "makePlan.<id>".
    for (const [id, plan] of makePlans()) out[`makePlan.${id}`] = plan;
    return out;
}

// The Make plans kept here ("mwia-make:<character id>"): [[id, plan]].
const MAKE_PREFIX = "mwia-make:";
function makePlans() {
    const out = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            const id = key?.startsWith(MAKE_PREFIX) ? key.slice(MAKE_PREFIX.length) : null;
            if (!id || !/^\d+$/.test(id)) continue;
            const plan = readJson(key);
            if (plan && typeof plan === "object" && !Array.isArray(plan)) out.push([id, plan]);
        }
    } catch {
        // none
    }
    return out;
}

const shadow = () => {
    const saved = readJson(SHADOW_KEY);
    return saved?.v && saved?.at ? saved : emptyPrefs();
};

// What goes to the Pi: { prefs, before } (before: what this device had, to compare after).
export function prefsForPi() {
    if (!s.settings) return null;
    const before = currentPrefs();
    return { prefs: notePrefs(shadow(), before), before };
}

// The Pi's merged settings: taken here, and remembered as the last synced.
// Returns whether something changed here while the sync ran (then send again).
export function prefsFromPi(merged, before) {
    if (!merged?.v || !merged?.at) return false;
    const now = currentPrefs();
    const changes = prefsToApply(merged, now, before);
    // A character's Make plan this device has none of yet: taken as it is.
    for (const [key, value] of Object.entries(merged.v)) if (/^makePlan\.\d+$/.test(key) && !(key in now)) changes[key] = value;
    const settings = {};
    const what = new Set();
    for (const [key, value] of Object.entries(changes)) {
        if (key.startsWith("s.")) settings[key.slice(2)] = value;
        else if (key === "invSort") {
            try {
                localStorage.setItem(STORED.invSort, String(value));
            } catch {
                // not kept
            }
        } else if (key.startsWith("makePlan.")) writeJson(MAKE_PREFIX + key.slice("makePlan.".length), value);
        else if (STORED[key]) writeJson(STORED[key], value);
        what.add(key.startsWith("s.") ? "settings" : key.startsWith("makePlan.") ? "makePlan" : key);
    }
    if (Object.keys(settings).length) s.settings.apply(settings);
    writeJson(SHADOW_KEY, merged);
    for (const listener of s.applied) listener(what);
    return Object.keys(now).some((key) => JSON.stringify(now[key]) !== JSON.stringify(before[key]));
}

export function prefsSyncStatus(status) {
    if (status) s.status = { ...s.status, ...status };
    return s.status;
}
// Unlinked: the next link starts over (takes the Pi's).
export function forgetPrefsSync() {
    writeJson(SHADOW_KEY, null);
}
