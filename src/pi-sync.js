// Price history from your own always-on server (pi/server.mjs, e.g. on a
// Raspberry Pi): it collects the market file around the clock, and every
// device linked to it fetches the hours it lacks every 15 minutes. Its hours
// replace the ones collected here; these fill in where it has none (while it
// was down, say). Linked once per device by opening the link the server
// prints (…milkywayidle.com/#mwia-pi=…); address and key stay in this
// browser's storage for the game's site, across script updates. When the Pi
// takes them (MWIA_ORDERS=1), the events of your own market orders go to it
// too (order-log.js): after each sync, and a minute after a change. So do your
// job results and purchases (job-log.js), read back by every device: after each
// sync, a minute after a change, and when the Loot & XP Log opens. And your
// Labyrinth attempts (labyrinth-log.js): sent and read back the same way. The game's
// Labyrinth states (labyrinth-states.js) are sent only, a few seconds after each.

import { loadHistory, mergeFromPi, piReceived } from "./price-history.js";
import { unpackRecord } from "./history-wire.js";
import { deviceName, dropQueued, onOrderEvents, queuedOrders } from "./order-log.js";
import { jobsForPi, jobsFromPi, jobsPiSeq, jobsSentToPi, onJobsChanged, useJobSync } from "./job-log.js";
import { attemptsForPi, attemptsFromPi, attemptsPiSeq, attemptsSentToPi, onAttemptsChanged } from "./labyrinth-log.js";
import { onStatesChanged, statesForPi, statesSentToPi } from "./labyrinth-states.js";
import { cartForPi, cartFromPi, cartSyncStatus, onCartChanged } from "./cart-ui.js";
import { forgetPrefsSync, onPrefsChanged, prefsForPi, prefsFromPi, prefsSyncStatus } from "./synced-prefs.js";
import { onProgressChanged, progressForPi, progressFromPi, progressSentToPi, progressSyncStatus, progressWanted } from "./progress-ui.js";

const CONFIG_KEY = "mwia-pi";
const SYNC_EVERY_MS = 15 * 60 * 1000;
const FIRST_SYNC_MS = 3000;
const ORDERS_AFTER_MS = 60 * 1000;
// Order events per request, and requests per send.
const ORDER_BATCH = 100;
const ORDER_BATCHES = 10;
// Job results and purchases per request.
const JOB_BATCH = 25;
// Labyrinth attempts per request.
const ATTEMPT_BATCH = 100;
// The game's Labyrinth states per request, and how soon after one they go (a phone's tab
// doesn't live long in the background).
const STATE_BATCH = 10;
const STATES_AFTER_MS = 5 * 1000;
// The 🛒 cart: a few seconds after a change, when it opens, and on coming back to the page.
const CART_AFTER_MS = 4 * 1000;
const CART_FRESH_MS = 5 * 1000;

// status: ok (null before the first try), at: the last good sync, error, newest: the Pi's newest file, piError: its own last fetch error,
// orders: null (the Pi doesn't take them) or { at: the last send, sent: in it, waiting, error }.
// jobs, labyrinth: null (the Pi doesn't take them) or { at: the last sync, error }; plan: whether the Pi makes 📈 plans; combatPlan: ⚔ combat plans.
const NO_STATUS = { ok: null, at: null, error: "", newest: null, piError: null, orders: null, jobs: null, labyrinth: null, plan: false, combatPlan: false, cart: null, progress: null, prefs: null, fights: false, trials: false, allies: false, trialHealer: false };
const p = { running: null, sending: null, jobSync: null, labSync: null, labTimer: null, statesTimer: null, cartTimer: null, cartSync: null, prefsTimer: null, prefsSync: null, progressTimer: null, progressSync: null, ordersTimer: null, jobsTimer: null, tried: 0, status: { ...NO_STATUS }, listeners: new Set() };

// A link from the server: saves its address and key, then takes them out of the address bar.
export function readPairing(win) {
    const match = /(?:^#|&)mwia-pi=([A-Za-z0-9_-]+)/.exec(win.location.hash);
    if (!match) return;
    try {
        const { u, k } = JSON.parse(atob(match[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (typeof u === "string" && /^https?:\/\//.test(u) && typeof k === "string" && k) localStorage.setItem(CONFIG_KEY, JSON.stringify({ url: u.replace(/\/+$/, ""), key: k }));
    } catch (error) {
        console.warn("[MWI Advisor] Pi link", error);
    }
    const rest = win.location.hash.replace(/(^#|&)mwia-pi=[^&]*/, "$1").replace(/^#&/, "#");
    win.history.replaceState(win.history.state, "", win.location.pathname + win.location.search + (rest === "#" ? "" : rest));
}

export function piConfig() {
    try {
        return JSON.parse(localStorage.getItem(CONFIG_KEY) || "null");
    } catch {
        return null;
    }
}

export const piStatus = () => p.status;

// Called after a sync (added: whether new prices came in).
export function onPiSync(listener) {
    p.listeners.add(listener);
}

export function unlinkPi() {
    localStorage.removeItem(CONFIG_KEY);
    p.status = { ...NO_STATUS };
    cartSyncStatus({ linked: false, at: null, error: "" });
    progressSyncStatus({ linked: false, at: null, error: "" });
    prefsSyncStatus({ linked: false, at: null, error: "" });
    forgetPrefsSync();
    notify(false);
}

export function startPiSync() {
    onOrderEvents(() => {
        clearTimeout(p.ordersTimer);
        if (p.status.orders) p.ordersTimer = setTimeout(sendOrders, ORDERS_AFTER_MS);
    });
    onJobsChanged(() => {
        clearTimeout(p.jobsTimer);
        if (p.status.jobs) p.jobsTimer = setTimeout(syncJobs, ORDERS_AFTER_MS);
    });
    onAttemptsChanged(() => {
        clearTimeout(p.labTimer);
        if (p.status.labyrinth && attemptsForPi().length) p.labTimer = setTimeout(syncLabyrinth, ORDERS_AFTER_MS);
    });
    onStatesChanged(() => {
        if (!p.status.labyrinth?.states) return;
        clearTimeout(p.statesTimer);
        p.statesTimer = setTimeout(syncLabyrinth, STATES_AFTER_MS);
    });
    onCartChanged((why) => {
        clearTimeout(p.cartTimer);
        if (!p.status.cart) return;
        p.cartTimer = setTimeout(syncCart, why === "opened" ? 0 : CART_AFTER_MS);
    });
    // Your settings: a few seconds after a change.
    onPrefsChanged(() => {
        clearTimeout(p.prefsTimer);
        if (p.status.prefs) p.prefsTimer = setTimeout(syncPrefs, CART_AFTER_MS);
    });
    // 📊 Progress: a new point goes a few seconds after it is taken; the tab opening reads the Pi's.
    onProgressChanged((why) => {
        clearTimeout(p.progressTimer);
        if (!p.status.progress) return;
        p.progressTimer = setTimeout(() => syncProgress({ read: why === "opened" }), why === "opened" ? 0 : CART_AFTER_MS);
    });
    // The Loot & XP Log reads the Pi first, when it takes jobs.
    useJobSync(() => (piConfig() && p.status.jobs ? syncJobs() : Promise.resolve()));
    setTimeout(syncNow, FIRST_SYNC_MS);
    setInterval(syncNow, SYNC_EVERY_MS);
    // Phones pause timers in the background: catch up on return.
    document.addEventListener("visibilitychange", () => {
        if (document.hidden) return;
        if (Date.now() - p.tried > SYNC_EVERY_MS) syncNow();
        else {
            if (p.status.cart && Date.now() - (p.status.cart.at || 0) > CART_FRESH_MS) syncCart();
            if (p.status.prefs && Date.now() - (p.status.prefs.at || 0) > CART_FRESH_MS) syncPrefs();
        }
    });
}

function notify(added) {
    for (const listener of p.listeners) listener(added);
}

export function syncNow() {
    const config = piConfig();
    if (!config) return Promise.resolve();
    p.running ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        p.tried = Date.now();
        let added = false;
        try {
            // Without the price history here (its database not opening), the rest still syncs: the Pi
            // is asked for its status only (none=1), and the history waits for the next sync.
            const history = await loadHistory().then(
                () => true,
                (error) => (console.warn("[MWI Advisor] price history", error), false),
            );
            const known = history ? piReceived() : null;
            const query = new URLSearchParams(!history ? { none: 1 } : known ? { epoch: known.epoch, items: known.items, hour: known.hour ?? "", day: known.day ?? "" } : {});
            const response = await fetch(`${config.url}/history?${query}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(120000) });
            if (response.status === 401) throw new Error("it refused the key – open a new link from it");
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const wire = await response.json();
            const result = history ? await mergeFromPi(wire, unpackRecord) : { hours: 0, days: 0 };
            added = result.hours > 0 || result.days > 0;
            const takesOrders = !!wire.status?.orders;
            const takesJobs = !!wire.status?.jobs;
            const takesLabyrinth = !!wire.status?.labyrinth;
            // The 📈 plan (horizon-sync.js) reads and sends on its own after each sync.
            const makesPlans = !!wire.status?.plan;
            p.status = { ok: true, at: Date.now(), error: "", newest: wire.status?.newest ?? null, piError: wire.status?.lastError ?? null, orders: takesOrders ? p.status.orders || { at: null, sent: 0, waiting: queuedOrders().length, error: "" } : null, jobs: takesJobs ? p.status.jobs || { at: null, error: "" } : null, labyrinth: takesLabyrinth ? { ...(p.status.labyrinth || { at: null, error: "" }), states: wire.status.labyrinth.states !== undefined, sim: !!wire.status.labyrinth.sim, combat: wire.status.labyrinth.combat || null } : null, plan: makesPlans, combatPlan: !!wire.status?.combatPlan, cart: wire.status?.cart ? p.status.cart || { at: null, error: "" } : null, progress: wire.status?.progress ? p.status.progress || { at: null, error: "" } : null, prefs: wire.status?.prefs ? p.status.prefs || { at: null, error: "" } : null, fights: !!wire.status?.fights, trials: !!wire.status?.trials, allies: !!wire.status?.allies, trialHealer: !!wire.status?.trialHealer };
            // Your settings and cart first: small, and what you see; the uploads that start the Pi's runs after.
            if (p.status.prefs) await syncPrefs();
            else prefsSyncStatus({ linked: false });
            if (p.status.cart) await syncCart();
            else cartSyncStatus({ linked: false });
            if (takesOrders) await sendOrders();
            if (takesJobs) await syncJobs();
            if (takesLabyrinth) await syncLabyrinth();
            if (p.status.progress) await syncProgress({ read: progressWanted() });
            else progressSyncStatus({ linked: false });
        } catch (error) {
            p.status = { ...p.status, ok: false, error: error.message || String(error) };
        } finally {
            p.running = null;
        }
        notify(added);
    })();
    return p.running;
}

// Sends the queued order events, a batch at a time; each batch leaves the queue once the Pi has it.
export function sendOrders() {
    const config = piConfig();
    if (!config || !p.status.orders) return Promise.resolve();
    p.sending ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let sent = 0;
        let error = "";
        try {
            for (let k = 0; k < ORDER_BATCHES; k++) {
                const events = queuedOrders().slice(0, ORDER_BATCH);
                if (!events.length) break;
                const response = await fetch(`${config.url}/orders`, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
                    body: JSON.stringify({ device: deviceName(), events }),
                    cache: "no-store",
                    signal: AbortSignal.timeout?.(60000),
                });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                dropQueued(events.map((event) => event.uid));
                sent += events.length;
            }
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.sending = null;
        }
        p.status = { ...p.status, orders: { at: Date.now(), sent, waiting: queuedOrders().length, error } };
        notify(false);
    })();
    return p.sending;
}

// Job results and purchases: reads what is new on the Pi (other devices'),
// then sends what it lacks, a batch at a time.
export function syncJobs() {
    const config = piConfig();
    if (!config || !p.status.jobs) return Promise.resolve();
    p.jobSync ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let error = "";
        const headers = { Authorization: `Bearer ${config.key}` };
        try {
            const response = await fetch(`${config.url}/jobs?after=${jobsPiSeq()}`, { headers, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            jobsFromPi(await response.json());
            for (let k = 0; k < ORDER_BATCHES; k++) {
                const all = jobsForPi();
                const reports = all.reports.slice(0, JOB_BATCH);
                const purchases = all.purchases.slice(0, Math.max(0, JOB_BATCH * 4 - reports.length));
                if (!reports.length && !purchases.length) break;
                const sent = await fetch(`${config.url}/jobs`, {
                    method: "POST",
                    headers: { ...headers, "Content-Type": "application/json" },
                    body: JSON.stringify({ device: deviceName(), reports, purchases }),
                    cache: "no-store",
                    signal: AbortSignal.timeout?.(30000),
                });
                if (!sent.ok) throw new Error(`HTTP ${sent.status}`);
                jobsSentToPi({ reports: reports.map((r) => r.key), purchases: purchases.map((x) => x.uid) });
            }
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.jobSync = null;
        }
        p.status = { ...p.status, jobs: { at: Date.now(), error } };
        notify(false);
    })();
    return p.jobSync;
}

// Labyrinth attempts: reads what is new on the Pi (other devices'), then sends what it lacks.
export function syncLabyrinth() {
    const config = piConfig();
    if (!config || !p.status.labyrinth) return Promise.resolve();
    p.labSync ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let error = "";
        const headers = { Authorization: `Bearer ${config.key}` };
        try {
            for (let k = 0; k < ORDER_BATCHES; k++) {
                const response = await fetch(`${config.url}/labyrinth?after=${attemptsPiSeq()}`, { headers, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const wire = await response.json();
                attemptsFromPi(wire);
                if (!wire.more) break;
            }
            for (let k = 0; k < ORDER_BATCHES; k++) {
                const attempts = attemptsForPi().slice(0, ATTEMPT_BATCH);
                if (!attempts.length) break;
                const sent = await fetch(`${config.url}/labyrinth`, {
                    method: "POST",
                    headers: { ...headers, "Content-Type": "application/json" },
                    body: JSON.stringify({ device: deviceName(), attempts }),
                    cache: "no-store",
                    signal: AbortSignal.timeout?.(30000),
                });
                if (!sent.ok) throw new Error(`HTTP ${sent.status}`);
                attemptsSentToPi(attempts.map((a) => a.uid));
            }
            // The game's Labyrinth states, whole, when the Pi takes them.
            for (let k = 0; k < ORDER_BATCHES && p.status.labyrinth.states; k++) {
                const states = statesForPi().slice(0, STATE_BATCH);
                if (!states.length) break;
                const sent = await fetch(`${config.url}/labyrinth/states`, {
                    method: "POST",
                    headers: { ...headers, "Content-Type": "application/json" },
                    body: JSON.stringify({ device: deviceName(), states }),
                    cache: "no-store",
                    signal: AbortSignal.timeout?.(60000),
                });
                if (!sent.ok) throw new Error(`HTTP ${sent.status}`);
                statesSentToPi(states.map((x) => x.uid));
            }
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.labSync = null;
        }
        p.status = { ...p.status, labyrinth: { ...p.status.labyrinth, at: Date.now(), error } };
        notify(false);
    })();
    return p.labSync;
}

// The 🛒 cart: sent whole (it is small), merged on the Pi with what other
// devices sent, and the result merged back here.
export function syncCart() {
    const config = piConfig();
    if (!config || !p.status.cart) return Promise.resolve();
    p.cartSync ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let error = "";
        try {
            const mine = cartForPi();
            if (!mine) return;
            const response = await fetch(`${config.url}/cart`, {
                method: "POST",
                headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
                body: JSON.stringify(mine),
                cache: "no-store",
                signal: AbortSignal.timeout?.(30000),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            cartFromPi(mine.character, (await response.json()).cart);
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.cartSync = null;
        }
        p.status = { ...p.status, cart: { at: error ? p.status.cart?.at ?? null : Date.now(), error } };
        cartSyncStatus({ linked: true, at: p.status.cart.at, error });
    })();
    return p.cartSync;
}

// Your settings: what changed here sent, merged on the Pi (the later change
// wins), and the result taken here – the Pi's settings lead.
export function syncPrefs() {
    const config = piConfig();
    if (!config || !p.status.prefs) return Promise.resolve();
    p.prefsSync ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let error = "";
        let again = false;
        try {
            const mine = prefsForPi();
            if (!mine) return;
            const response = await fetch(`${config.url}/prefs`, {
                method: "POST",
                headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
                body: JSON.stringify({ prefs: mine.prefs }),
                cache: "no-store",
                signal: AbortSignal.timeout?.(30000),
            });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            again = prefsFromPi((await response.json()).prefs, mine.before);
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.prefsSync = null;
        }
        p.status = { ...p.status, prefs: { at: error ? p.status.prefs?.at ?? null : Date.now(), error } };
        prefsSyncStatus({ linked: true, at: p.status.prefs.at, error });
        // Changed here while it ran: that goes too.
        if (again) {
            clearTimeout(p.prefsTimer);
            p.prefsTimer = setTimeout(syncPrefs, CART_AFTER_MS);
        }
    })();
    return p.prefsSync;
}

// 📊 Progress points: the new ones sent; read: the Pi's points read back for the tab.
export function syncProgress({ read = false } = {}) {
    const config = piConfig();
    if (!config || !p.status.progress) return Promise.resolve();
    // A read asked for while a send runs comes after it.
    if (p.progressSync) return read ? p.progressSync.then(() => syncProgress({ read: true })) : p.progressSync;
    p.progressSync = (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        let error = "";
        const headers = { Authorization: `Bearer ${config.key}` };
        try {
            const mine = progressForPi();
            if (!mine) return;
            if (mine.points.length) {
                const points = mine.points.slice(0, 200);
                const sent = await fetch(`${config.url}/progress`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ character: mine.character, points }), cache: "no-store", signal: AbortSignal.timeout?.(30000) });
                if (!sent.ok) throw new Error(`HTTP ${sent.status}`);
                progressSentToPi(mine.character, Math.max(...points.map((x) => x.at)));
            }
            if (read) {
                const response = await fetch(`${config.url}/progress?character=${encodeURIComponent(mine.character)}`, { headers, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const answer = await response.json();
                progressFromPi(mine.character, answer.points, !!answer.compact);
            }
        } catch (e) {
            error = e.message || String(e);
        } finally {
            p.progressSync = null;
        }
        p.status = { ...p.status, progress: { at: error ? p.status.progress?.at ?? null : Date.now(), error } };
        progressSyncStatus({ linked: true, at: p.status.progress.at, error });
    })();
    return p.progressSync;
}
