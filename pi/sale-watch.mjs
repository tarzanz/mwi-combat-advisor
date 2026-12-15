// 🔔 Your one-offs' sell orders watched from the Pi, so the coins keep working
// while the game is closed: when one has sold – a device saw it filled, or the
// hourly market file's lowest ask for it is above your price – and when
// someone lists it cheaper than you, a notice goes to MWIA_NOTIFY_URL (POST,
// JSON { title, message, kind, item, level, price, ask } – e.g. a Home
// Assistant webhook that sends it to your phone). Each order at most once per
// kind. The orders: what your devices send (order-store.mjs); the jobs: the
// 📒 one-offs log in your synced settings (prefs.json "oneOffLog").

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import path from "node:path";

// A sell order placed this long before a job started still counts (clocks differ).
const SLACK_MS = 5 * 60 * 1000;
// A market file must be this much newer than an order to say anything about it.
const AFTER_MS = 60 * 1000;
// What was notified is kept this long.
const KEEP_MS = 30 * 24 * 3600 * 1000;

const created = (raw) => {
    const t = Date.parse(raw?.createdTimestamp ?? "");
    return Number.isFinite(t) ? t : null;
};

// The latest of each order from the events, oldest first: Map id -> { order, char, created, gone }.
export function latestOrders(events, into = new Map()) {
    for (const e of events) {
        if (!e?.order || e.order.id === undefined) continue;
        const id = String(e.order.id);
        const had = into.get(id);
        if (e.kind === "gone") {
            if (had) had.gone = true;
            continue;
        }
        if (e.kind !== "seen" || !e.order.item) continue;
        into.set(id, { order: e.order, char: String(e.raw?.characterID ?? had?.char ?? ""), created: created(e.raw) ?? had?.created ?? e.at, gone: false });
    }
    return into;
}

const isOpen = (o) => !o.gone && !o.order.done && o.order.side === "sell" && o.order.filled < o.order.quantity;
const jobFor = (jobs, o) => jobs.find((j) => !j.done && String(j.char) === o.char && j.item === o.order.item && (Number(j.level) || 0) === o.order.level && o.created >= j.at - SLACK_MS);

// What to tell: [{ id, kind: "sold"|"undercut", item, level, price, ask }].
// orders: latestOrders; market: the file's marketData (null: only what the
// devices saw); fileMs: when that file was made; told: { id: { kinds } }.
export function saleNotices(jobs, orders, market, fileMs, told = {}) {
    const out = [];
    const running = (jobs || []).filter((j) => j && !j.done);
    if (!running.length) return out;
    for (const [id, o] of orders) {
        if (o.order.side !== "sell" || !jobFor(running, o)) continue;
        const kinds = told[id]?.kinds || [];
        if (kinds.includes("sold")) continue;
        const base = { id, item: o.order.item, level: o.order.level, price: o.order.price };
        // A device saw it filled.
        if (!o.gone && o.order.filled >= o.order.quantity && o.order.quantity > 0) {
            out.push({ ...base, kind: "sold", ask: null, seen: true });
            continue;
        }
        if (!market || !isOpen(o) || fileMs < o.created + AFTER_MS) continue;
        const ask = Number(market[o.order.item]?.[String(o.order.level)]?.a);
        if (!Number.isFinite(ask)) continue;
        // Nobody sells it now, or only dearer than you: yours has gone – sold (you'd have cancelled it in the game, with a device to see it).
        if (ask <= 0 || ask > o.order.price) out.push({ ...base, kind: "sold", ask: ask > 0 ? ask : null, seen: false });
        else if (ask < o.order.price && !kinds.includes("undercut")) out.push({ ...base, kind: "undercut", ask });
    }
    return out;
}

const short = (n) => {
    const a = Math.abs(n);
    const f = (v, s) => `${v >= 100 ? Math.round(v) : v >= 10 ? v.toFixed(1).replace(/\.0$/, "") : v.toFixed(2).replace(/\.?0+$/, "")}${s}`;
    return a >= 1e9 ? f(n / 1e9, "B") : a >= 1e6 ? f(n / 1e6, "M") : a >= 1e3 ? f(n / 1e3, "k") : String(Math.round(n));
};

export function noticeText(n, name) {
    const what = `${name}${n.level ? ` +${n.level}` : ""}`;
    if (n.kind === "sold")
        return {
            title: `💎 ${what} ${n.seen ? "sold" : "has probably sold"}`,
            message: `At ${short(n.price)}${n.ask ? ` – the lowest ask is now ${short(n.ask)}` : ""}. Time for the next one-off.`,
        };
    return { title: `💎 ${what} undercut`, message: `Someone asks ${short(n.ask)}; yours is at ${short(n.price)}.` };
}

const titleCase = (hrid) => hrid.split("/").pop().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

// orders: the order store (latest()), prefs: the prefs store; url: where notices go.
export function openSaleWatch(dataDir, { orders, prefs, url, log = () => {}, send = null }) {
    const file = path.join(dataDir, "sale-watch.json");
    let told = {};
    try {
        told = JSON.parse(readFileSync(file, "utf8")) || {};
    } catch {
        told = {};
    }
    const save = () => {
        writeFileSync(file + ".tmp", JSON.stringify(told));
        renameSync(file + ".tmp", file);
    };
    let names = null;
    const nameOf = (hrid) => {
        if (names === null) {
            names = {};
            try {
                const gz = path.join(dataDir, "labyrinth", "combat", "game-data.json.gz");
                if (existsSync(gz)) for (const [k, v] of Object.entries(JSON.parse(gunzipSync(readFileSync(gz)).toString()).itemDetailMap || {})) names[k] = v.name;
            } catch {
                // the names from the hrids
            }
        }
        return names[hrid] || titleCase(hrid);
    };
    const post = send || (async (body) => {
        const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
    });
    let last = { market: null, fileMs: 0 };

    async function check(market = last.market, fileMs = last.fileMs) {
        if (market) last = { market, fileMs };
        const jobs = prefs.get().prefs?.v?.oneOffLog?.jobs || [];
        const notices = saleNotices(jobs, orders.latest(), market, fileMs, told);
        const now = Date.now();
        let changed = false;
        for (const n of notices) {
            const body = { ...noticeText(n, nameOf(n.item)), kind: n.kind, item: n.item, level: n.level, price: n.price, ask: n.ask };
            try {
                if (url || send) await post(body);
                log("sale watch:", body.title);
            } catch (error) {
                log("sale watch: notice failed", String(error.message || error));
                continue; // tried again with the next file
            }
            const had = told[n.id] || { kinds: [] };
            told[n.id] = { kinds: [...new Set([...had.kinds, n.kind])], at: now };
            changed = true;
        }
        for (const [id, t] of Object.entries(told))
            if (now - t.at > KEEP_MS) {
                delete told[id];
                changed = true;
            }
        if (changed) save();
        return notices;
    }

    return { check, status: () => ({ url: !!url, told: Object.keys(told).length }) };
}
