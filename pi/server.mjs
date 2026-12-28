// MWI Advisor's price history on a Raspberry Pi (or any always-on machine):
// fetches the game's market file every 10 minutes, keeps every new one, and
// sends the userscript the hours and days it lacks. With MWIA_ORDERS=1 it also
// keeps what your devices send about your own market orders (order-store.mjs),
// and your job results and purchases, shared between your devices (job-store.mjs),
// and your Labyrinth attempts and the game's Labyrinth states (labyrinth-store.mjs), and works out the 📈 N-day
// plan for your character from what a device sends about it (plan-store.mjs), and
// simulates whole Labyrinth runs when a device asks (labyrinth-sim-store.mjs), and works out
// the Labyrinth's combat rooms for your loadouts every night (labyrinth-combat-store.mjs).
// No dependencies.
//
//   node pi/server.mjs              serve (the default)
//   node pi/server.mjs rebuild      recompute the history from the raw files
//   node pi/server.mjs csv          print the history as CSV, with what sold every hour
//   node pi/server.mjs link <url>   print the link that connects a browser (url: this server's https address)
//   node pi/server.mjs key          print a new random key for MWIA_KEY
//
// Settings (environment): MWIA_KEY (required to serve, at least 24 characters),
// MWIA_DATA (default /data), PORT (default 8787), MWIA_MARKET_URL, MWIA_ORIGINS
// (the game's sites allowed to read, comma separated), MWIA_ORDERS (1: take your
// devices' order events, job results and purchases, Labyrinth attempts, and the 📈 plan), MWIA_LOG_REQUESTS (0: don't log each request; the key is never logged),
// MWIA_LAB_COMBAT_HOUR (the hour, UTC, of the nightly Labyrinth combat run; default 3), MWIA_LAB_COMBAT_WORKERS (its threads; default 3 while 500 MB of swap is free, else 2).

import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { gzipSync } from "node:zlib";
import { openStore } from "./history-store.mjs";
import { MAX_EVENTS, openOrderStore } from "./order-store.mjs";
import { MAX_JOB_RECORDS, openJobStore } from "./job-store.mjs";
import { MAX_ATTEMPTS, MAX_STATES, openLabyrinthStore } from "./labyrinth-store.mjs";
import { MAX_SNAPSHOT_BYTES, openPlanStore } from "./plan-store.mjs";
import { MAX_SIM_BYTES, openLabyrinthSim } from "./labyrinth-sim-store.mjs";
import { MAX_COMBAT_BYTES, MAX_COMBAT_DATA_BYTES, openLabyrinthCombat } from "./labyrinth-combat-store.mjs";
import { oneAtATime } from "./one-at-a-time.mjs";
import { MAX_CART_BYTES, openCartStore } from "./cart-store.mjs";
import { MAX_PREFS_BYTES, openPrefsStore } from "./prefs-store.mjs";
import { openSaleWatch } from "./sale-watch.mjs";
import { MAX_PROGRESS_BYTES, openProgressStore } from "./progress-store.mjs";
import { MAX_FIGHTS_BYTES, openFightsStore } from "./fights-store.mjs";
import { MAX_TRIALS_BYTES, openTrialsStore } from "./trials-store.mjs";
import { MAX_ALLIES_BYTES, openAlliesStore } from "./allies-store.mjs";
import { MAX_COMBAT_PLAN_BYTES, openCombatPlan } from "./combat-plan-store.mjs";
import { MAX_TRIAL_HEALER_BYTES, openTrialHealer } from "./trial-healer-store.mjs";

const DATA = process.env.MWIA_DATA || "/data";
const PORT = Number(process.env.PORT || 8787);
const KEY = process.env.MWIA_KEY || "";
const MARKET_URL = process.env.MWIA_MARKET_URL || "https://www.milkywayidle.com/game_data/marketplace.json";
const ORIGINS = new Set((process.env.MWIA_ORIGINS || "https://www.milkywayidle.com,https://test.milkywayidle.com,https://www.milkywayidlecn.com").split(",").map((o) => o.trim()).filter(Boolean));
const GAME_URL = "https://www.milkywayidle.com/";
const POLL_MS = 10 * 60 * 1000;
const LOG_REQUESTS = process.env.MWIA_LOG_REQUESTS !== "0";
const ORDERS = process.env.MWIA_ORDERS === "1";
// A request with order events may be at most this big.
const MAX_BODY = 1024 * 1024;
// A request with Labyrinth states (at most 20 of 64 KB each).
const MAX_STATES_BODY = 1536 * 1024;

const log = (...args) => console.log(new Date().toISOString(), ...args);
const digest = (text) => createHash("sha256").update(text).digest();
// One line per request: what was asked, the answer, and who asked (never the key).
// The container's own health check (/status from inside) is left out.
const logRequest = (req, res, url, started) => {
    const local = !req.headers["cf-ray"] && ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
    if (local && url.pathname === "/status") return;
    const history = url.pathname === "/history";
    const fields = {
        // What the browser already had: nothing (it gets everything), or its newest hour and day.
        from: history && !url.searchParams.get("epoch") ? "start" : null,
        hour: history && url.searchParams.get("hour"),
        day: history && url.searchParams.get("day"),
        events: res.mwiaEvents,
        key: req.headers.authorization ? (res.statusCode === 401 ? "wrong" : "ok") : "none",
        origin: req.headers.origin,
        country: req.headers["cf-ipcountry"],
        agent: req.headers["user-agent"] && JSON.stringify(req.headers["user-agent"].slice(0, 160)),
    };
    const details = Object.entries(fields).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(" ");
    log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started} ms ${details}`);
};
const authorized = (req) => {
    const header = req.headers.authorization || "";
    return header.startsWith("Bearer ") && timingSafeEqual(digest(header.slice(7)), digest(KEY));
};

const [command = "serve", arg] = process.argv.slice(2);

if (command === "key") {
    console.log(randomBytes(24).toString("base64url"));
} else if (command === "link") {
    if (!arg || !/^https:\/\//.test(arg) || !KEY) throw new Error("Usage: MWIA_KEY=… node pi/server.mjs link https://<this server's address>");
    const pairing = Buffer.from(JSON.stringify({ u: arg.replace(/\/+$/, ""), k: KEY })).toString("base64url");
    console.log(`${GAME_URL}#mwia-pi=${pairing}`);
} else if (command === "rebuild") {
    openStore(DATA).rebuild(log);
} else if (command === "csv") {
    process.stdout.write(openStore(DATA).csv());
} else if (command === "serve") {
    serve();
} else {
    throw new Error(`Unknown command ${command}`);
}

function serve() {
    if (KEY.length < 24) throw new Error("Set MWIA_KEY to a secret of at least 24 characters (node pi/server.mjs key makes one).");
    const store = openStore(DATA);
    const orders = ORDERS ? openOrderStore(DATA) : null;
    const jobs = ORDERS ? openJobStore(DATA) : null;
    const labyrinth = ORDERS ? openLabyrinthStore(DATA) : null;
    const carts = ORDERS ? openCartStore(DATA) : null;
    const prefs = ORDERS ? openPrefsStore(DATA) : null;
    // Auto as your devices share it: a run waiting while it is off isn't started.
    const autoOn = (key) => () => prefs?.get().prefs.v["s." + key] !== false;
    // 🔔 Your one-offs' sell orders: a notice when one sells or is undercut (MWIA_NOTIFY_URL, e.g. a Home Assistant webhook).
    const saleWatch = ORDERS && process.env.MWIA_NOTIFY_URL ? openSaleWatch(DATA, { orders, prefs, url: process.env.MWIA_NOTIFY_URL, log }) : null;
    const watchSales = (...args) => saleWatch?.check(...args).catch((error) => log("sale watch failed:", String(error.message || error)));
    const progress = ORDERS ? openProgressStore(DATA) : null;
    const fights = ORDERS ? openFightsStore(DATA) : null;
    const trials = ORDERS ? openTrialsStore(DATA) : null;
    const allies = ORDERS ? openAlliesStore(DATA) : null;
    // The heavy jobs (the plan, the Labyrinth runs) go one at a time.
    const plans = ORDERS ? openPlanStore(DATA, { typical: store.typical, log, gate: oneAtATime }) : null;
    const labyrinthSim = ORDERS ? openLabyrinthSim(DATA, { log, gate: oneAtATime }) : null;
    const combatHour = Number.isFinite(Number(process.env.MWIA_LAB_COMBAT_HOUR)) && process.env.MWIA_LAB_COMBAT_HOUR !== "" ? Number(process.env.MWIA_LAB_COMBAT_HOUR) : 3;
    const labyrinthCombat = ORDERS ? openLabyrinthCombat(DATA, { log, gate: oneAtATime, hour: combatHour, autoOn: autoOn("labyAuto") }) : null;
    // The ⚔ combat plan: the same night, after the Labyrinth run (its loadouts and game data).
    const combatPlan = ORDERS ? openCombatPlan(DATA, { log, gate: oneAtATime, hour: combatHour }) : null;
    const trialHealer = ORDERS ? openTrialHealer(DATA, { log, gate: oneAtATime, autoOn: autoOn("trialAuto") }) : null;
    const health = { lastFetch: null, lastError: null };

    async function poll() {
        try {
            const response = await fetch(MARKET_URL, { cache: "no-store", signal: AbortSignal.timeout(60000) });
            if (!response.ok) throw new Error(`market file: HTTP ${response.status}`);
            const text = await response.text();
            const added = store.addFile(text);
            health.lastFetch = new Date().toISOString();
            health.lastError = null;
            if (added) log("new market file", store.status());
            if (saleWatch) {
                const json = JSON.parse(text);
                watchSales(json.marketData, Number(json.timestamp) * 1000);
            }
        } catch (error) {
            health.lastError = String(error.message || error);
            log("fetch failed:", health.lastError);
        }
    }
    poll();
    setInterval(poll, POLL_MS);

    // The request's body as JSON, or null when it is too big.
    const readJson = (req, limit = MAX_BODY) => new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size <= limit) chunks.push(chunk);
        });
        req.on("end", () => {
            if (size > limit) return resolve(null);
            try {
                resolve(JSON.parse(Buffer.concat(chunks).toString() || "null"));
            } catch (error) {
                reject(Object.assign(error, { status: 400 }));
            }
        });
        req.on("error", reject);
    });

    // The request's body as bytes, or null when it is too big.
    const readBytes = (req, limit) => new Promise((resolve, reject) => {
        const chunks = [];
        let size = 0;
        req.on("data", (chunk) => {
            size += chunk.length;
            if (size <= limit) chunks.push(chunk);
        });
        req.on("end", () => resolve(size > limit ? null : Buffer.concat(chunks)));
        req.on("error", reject);
    });

    const server = http.createServer(async (req, res) => {
        const origin = req.headers.origin;
        if (origin && ORIGINS.has(origin)) {
            res.setHeader("Access-Control-Allow-Origin", origin);
            res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
            res.setHeader("Access-Control-Allow-Methods", ORDERS ? "GET, POST" : "GET");
            res.setHeader("Access-Control-Max-Age", "86400");
        }
        res.setHeader("Vary", "Origin");
        const send = (status, body) => {
            const text = JSON.stringify(body);
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-store");
            if (/\bgzip\b/.test(req.headers["accept-encoding"] || "") && text.length > 1024) {
                res.setHeader("Content-Encoding", "gzip");
                res.writeHead(status).end(gzipSync(text));
            } else res.writeHead(status).end(text);
        };
        const url = new URL(req.url, "http://localhost");
        if (LOG_REQUESTS) {
            const started = Date.now();
            res.on("finish", () => logRequest(req, res, url, started));
        }
        try {
            if (req.method === "OPTIONS") return res.writeHead(204).end();
            // Your devices' order events: the only thing written from outside, and only when switched on.
            if (req.method === "POST" && url.pathname === "/orders" && orders) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req);
                if (!body) return send(413, { error: "too big" });
                if (!Array.isArray(body.events) || body.events.length > MAX_EVENTS) return send(400, { error: `events: a list of at most ${MAX_EVENTS}` });
                const result = orders.add(body.device, body.events);
                if (result.accepted) watchSales();
                res.mwiaEvents = `${result.accepted}+${result.duplicates}dup${result.rejected ? `+${result.rejected}bad` : ""}`;
                return send(200, result);
            }
            // Your job results and purchases from a device (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/jobs" && jobs) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req);
                if (!body) return send(413, { error: "too big" });
                const reports = body.reports ?? [];
                const purchases = body.purchases ?? [];
                if (!Array.isArray(reports) || !Array.isArray(purchases) || reports.length + purchases.length > MAX_JOB_RECORDS) return send(400, { error: `reports and purchases: lists of at most ${MAX_JOB_RECORDS} together` });
                const result = jobs.add(body.device, { reports, purchases });
                res.mwiaEvents = `${result.accepted}+${result.kept}kept${result.rejected ? `+${result.rejected}bad` : ""}`;
                return send(200, { ...result, seq: jobs.since(Infinity).seq });
            }
            // Your Labyrinth attempts from a device (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/labyrinth" && labyrinth) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req);
                if (!body) return send(413, { error: "too big" });
                if (!Array.isArray(body.attempts) || body.attempts.length > MAX_ATTEMPTS) return send(400, { error: `attempts: a list of at most ${MAX_ATTEMPTS}` });
                const result = labyrinth.add(body.device, body.attempts);
                res.mwiaEvents = `${result.accepted}+${result.duplicates}dup${result.rejected ? `+${result.rejected}bad` : ""}`;
                return send(200, result);
            }
            // The game's Labyrinth states from a device, whole (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/labyrinth/states" && labyrinth) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_STATES_BODY);
                if (!body) return send(413, { error: "too big" });
                if (!Array.isArray(body.states) || body.states.length > MAX_STATES) return send(400, { error: `states: a list of at most ${MAX_STATES}` });
                const result = labyrinth.addStates(body.device, body.states);
                res.mwiaEvents = `${result.accepted}+${result.duplicates}dup${result.rejected ? `+${result.rejected}bad` : ""}`;
                return send(200, result);
            }
            // What whole Labyrinth runs are simulated from; the simulation starts at once (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/labyrinth/sim" && labyrinthSim) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_SIM_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = labyrinthSim.put(body);
                res.mwiaEvents = result.ok ? "runs asked" : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // The loadouts and settings the nightly Labyrinth combat run starts from (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/labyrinth/combat" && labyrinthCombat) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_COMBAT_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = labyrinthCombat.put(body);
                res.mwiaEvents = result.ok ? `combat${body.now ? " now" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // The game's data for it, gzipped, once a game patch.
            if (req.method === "POST" && url.pathname === "/labyrinth/combat/data" && labyrinthCombat) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const bytes = await readBytes(req, MAX_COMBAT_DATA_BYTES);
                if (!bytes) return send(413, { error: "too big" });
                const result = labyrinthCombat.putData(bytes);
                res.mwiaEvents = result.ok ? `data ${bytes.length}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // The ⚔ combat plan's settings (style, days, reserve …); now: work it out at once.
            if (req.method === "POST" && url.pathname === "/combat-plan" && combatPlan) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_COMBAT_PLAN_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = combatPlan.put(body);
                res.mwiaEvents = result.ok ? `combat plan${result.started ? " run" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // 🩹 The Trial healer's input (you, the party, the trial …); worked out when it changed (now: at once).
            if (req.method === "POST" && url.pathname === "/trial-healer" && trialHealer) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_TRIAL_HEALER_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = trialHealer.put(body);
                res.mwiaEvents = result.ok ? `trial healer${result.changed ? " new" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // A device's 🛒 cart: merged with what the Pi has, and the result sent back (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/cart" && carts) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_CART_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = carts.put(body);
                res.mwiaEvents = result.ok ? `cart${result.changed ? " changed" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // A device's settings: merged with the Pi's, and the result sent back (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/prefs" && prefs) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_PREFS_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = prefs.put(body);
                if (result.changed) watchSales();
                res.mwiaEvents = result.ok ? `prefs${result.changed ? " changed" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // 📊 Progress points from a device: levels, XP and what you own (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/progress" && progress) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_PROGRESS_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = progress.add(body.character, body.points);
                res.mwiaEvents = result.ok ? `${result.accepted} points` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // Your fights with the party they were fought in, for the 🔍 group finder (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/fights" && fights) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_FIGHTS_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = fights.add(body.character, body.fights);
                res.mwiaEvents = result.ok ? `${result.accepted} fights` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // The library of other players you've looked at (profiles, trial loadouts), for the 🩹 Trial healer.
            if (req.method === "POST" && url.pathname === "/allies" && allies) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_ALLIES_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = allies.add(body.character, body.allies);
                res.mwiaEvents = result.ok ? `${result.accepted} allies` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // Guild trials as the game told them, kept for later (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/trials" && trials) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_TRIALS_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = trials.add(body.character, body.entries);
                res.mwiaEvents = result.ok ? `${result.accepted} trial entries` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            // What a device sees of your character, for the 📈 plan (switched on with the orders).
            if (req.method === "POST" && url.pathname === "/snapshot" && plans) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const body = await readJson(req, MAX_SNAPSHOT_BYTES);
                if (!body) return send(413, { error: "too big" });
                const result = plans.put(body);
                res.mwiaEvents = result.ok ? `snapshot${body.data ? "+data" : ""}${body.run ? "+run" : ""}` : "bad";
                return send(result.ok ? 200 : 400, result);
            }
            if (req.method !== "GET") return send(405, { error: ORDERS ? "GET, or POST to /orders, /jobs, /labyrinth, /labyrinth/states, /labyrinth/sim, /labyrinth/combat, /labyrinth/combat/data, /combat-plan, /trial-healer, /cart, /prefs, /progress, /fights, /trials, /allies or /snapshot" : "GET only" });
            if (url.pathname === "/plan" && plans) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, plans.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/labyrinth/combat" && labyrinthCombat) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, labyrinthCombat.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/trial-healer" && trialHealer) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, trialHealer.get(url.searchParams.get("character"), url.searchParams.get("since")));
            }
            if (url.pathname === "/combat-plan" && combatPlan) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, combatPlan.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/labyrinth/sim" && labyrinthSim) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, labyrinthSim.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/labyrinth" && labyrinth) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, labyrinth.since(url.searchParams.get("after")));
            }
            if (url.pathname === "/allies" && allies) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                const names = url.searchParams.get("names");
                return send(200, allies.get(url.searchParams.get("character"), names ? names.split(",").map((n) => n.trim()).filter(Boolean) : null));
            }
            if (url.pathname === "/fights" && fights) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, fights.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/progress" && progress) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, progress.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/prefs" && prefs) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, prefs.get());
            }
            if (url.pathname === "/cart" && carts) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, carts.get(url.searchParams.get("character")));
            }
            if (url.pathname === "/jobs" && jobs) {
                if (!authorized(req)) return send(401, { error: "wrong or missing key" });
                return send(200, jobs.since(url.searchParams.get("after")));
            }
            // Says whether it runs, not what it holds.
            if (url.pathname === "/status") return send(200, { ok: true, newest: store.status().newest, lastError: health.lastError });
            if (url.pathname !== "/history") return send(404, { error: "not found" });
            if (!authorized(req)) return send(401, { error: "wrong or missing key" });
            return send(200, { ...store.since(Object.fromEntries(url.searchParams)), status: { ...store.status(), ...health, orders: orders ? orders.status() : null, jobs: jobs ? jobs.status() : null, labyrinth: labyrinth ? { ...labyrinth.status(), sim: true, combat: labyrinthCombat ? { dataHash: labyrinthCombat.dataHash(), hour: combatHour } : null } : null, combatPlan: !!combatPlan, trialHealer: !!trialHealer, cart: !!carts, prefs: !!prefs, saleWatch: saleWatch ? saleWatch.status() : null, progress: !!progress, fights: !!fights, trials: !!trials, allies: !!allies, plan: plans ? plans.status() : null } });
        } catch (error) {
            if (error.status === 400) return send(400, { error: "not JSON" });
            log("request failed:", error);
            return send(500, { error: "server error" });
        }
    });
    server.listen(PORT, () => log(`listening on ${PORT}, data in ${DATA}`, store.status(), orders ? { orders: orders.status(), jobs: jobs.status(), labyrinth: labyrinth.status() } : "orders and jobs off"));
}
