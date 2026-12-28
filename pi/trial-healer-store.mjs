// 🩹 The Trial healer's analysis on the Pi: the device sends what the analysis starts from (you in
// the healer loadout, the party, the week's trial, budget …) whenever that changes – a loadout, a
// level, a teammate in the 📚 library, the fit – and the Pi works it out, thoroughly (more attempts a
// run than a phone could), in a process of its own at the lowest priority, never beside the Pi's
// other heavy jobs (gate). The newest result is there to read whenever the tab is opened.
//
// data/trial-healer/<character>/input.json     { input, sig, loadout, at, version } as a device sent it
// data/trial-healer/<character>/result.json    the newest analysis
// data/trial-healer/<character>/progress.json  how far a run has got
// data/trial-healer/<character>/status.json    { started, at, ms, error, sig, loadout } (sig, loadout: what the last run was for)

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { autoRunAt } from "./auto-run.mjs";
import { characterKey } from "./plan-store.mjs";
import { memoryNow } from "./combat-plan-store.mjs";

export const MAX_TRIAL_HEALER_BYTES = 3 * 1024 * 1024;
const here = path.dirname(new URL(import.meta.url).pathname);
// MWIA_TRIAL_HEALER_RUNNER: another runner (the tests run a quick one).
const RUNNER = process.env.MWIA_TRIAL_HEALER_RUNNER || path.join(here, "..", "dist", "pi-trial-healer.mjs");
const HEAP_MB = 384;
const LOWEST = 19;
const START_SWAP_MB = 250;
const STOP_SWAP_MB = 60;
const STOP_AVAILABLE_MB = 150;
const GUARD_MS = 5000;
const writeAtomic = (file, text) => {
    writeFileSync(file + ".tmp", text);
    renameSync(file + ".tmp", file);
};
const readJson = (file) => {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch {
        return null;
    }
};
const validBody = (b) => b && typeof b === "object" && characterKey(b.character?.id) && b.input && typeof b.input === "object" && b.input.you && b.input.zone && typeof b.sig === "string";

export function openTrialHealer(dataDir, { log = () => {}, gate = (job) => job(), memory = memoryNow, now = () => Date.now(), runner = RUNNER, gaps = {}, autoOn = () => true, checkMs = 30 * 1000, workers = null } = {}) {
    const dir = path.join(dataDir, "trial-healer");
    mkdirSync(dir, { recursive: true });
    const dataFile = path.join(dataDir, "labyrinth", "combat", "game-data.json.gz");
    const rawDir = path.join(dataDir, "raw");
    const waiting = new Set();
    const running = new Set();
    const again = new Set();
    const jobs = new Set();
    const due = new Map(); // key -> when a changed input is run
    const retry = new Set(); // …those stopped for memory (run whether Auto is on or not)

    const charDir = (key) => path.join(dir, key);
    const status = (key) => readJson(path.join(charDir(key), "status.json")) || {};
    const setStatus = (key, fields) => writeAtomic(path.join(charDir(key), "status.json"), JSON.stringify({ ...status(key), ...fields }));
    const ready = (key) => existsSync(path.join(charDir(key), "input.json")) && existsSync(dataFile);
    const input = (key) => readJson(path.join(charDir(key), "input.json"));
    const inputSig = (key) => input(key)?.sig || null;
    const waitsFor = (key) => (retry.has(key) || autoOn() ? due.get(key) ?? null : null);
    // When what was sent last is due (nothing changed since the last run: not at all).
    function plan(key, sent) {
        if (retry.has(key)) return;
        const at = autoRunAt(status(key), sent, now(), gaps);
        if (at === null) due.delete(key);
        else due.set(key, at);
    }

    function run(key) {
        return new Promise((resolve) => {
            const started = now();
            const { sig = null, loadout = null } = input(key) || {};
            waiting.delete(key);
            running.add(key);
            setStatus(key, { started, running: started });
            const env = { ...process.env, ...(workers ? { MWIA_TRIAL_HEALER_WORKERS: String(workers) } : {}) };
            const child = spawn(process.execPath, [`--max-old-space-size=${HEAP_MB}`, runner, charDir(key), dataFile, rawDir], { stdio: ["ignore", "ignore", "pipe"], env });
            try {
                os.setPriority(child.pid, LOWEST);
            } catch {
                // the runner lowers its own priority too
            }
            let lowMemory = false;
            const guard = setInterval(() => {
                const m = memory();
                if (!m || (m.swapFree >= STOP_SWAP_MB && m.available >= STOP_AVAILABLE_MB)) return;
                lowMemory = true;
                child.kill("SIGKILL");
            }, GUARD_MS);
            guard.unref?.();
            let stderr = "";
            child.stderr.on("data", (chunk) => {
                if (stderr.length < 4000) stderr += chunk;
            });
            child.on("close", (code) => {
                clearInterval(guard);
                const ms = now() - started;
                const lines = stderr.trim().split("\n").filter(Boolean);
                const error = lowMemory ? "stopped: the Pi ran low on memory (tried again later)" : code === 0 ? null : (lines.find((l) => /Error: /.test(l))?.replace(/^.*?Error: /, "") || lines.pop() || `exit ${code}`).slice(0, 300);
                // Done (or failed) for this input: the same input isn't run again; stopped for memory it is.
                setStatus(key, { at: now(), ms, error, running: null, sig: lowMemory ? null : sig, loadout, stopped: lowMemory });
                log(`trial healer ${key}: ${error ? "failed: " + error : "done"} in ${ms} ms`);
                running.delete(key);
                if (lowMemory) {
                    retry.add(key);
                    due.set(key, now() + 10 * 60 * 1000);
                }
                if (again.delete(key)) start(key);
                resolve();
            });
        });
    }

    function start(key) {
        if (waiting.has(key)) return;
        if (running.has(key)) return void again.add(key);
        if (!ready(key)) return;
        waiting.add(key);
        const job = gate(() => run(key)).catch((error) => log(`trial healer ${key}:`, error)).finally(() => jobs.delete(job));
        jobs.add(job);
    }

    // Every little while: an input that has settled and isn't worked out yet is started.
    function tick() {
        const m = memory();
        if (m && m.swapFree < START_SWAP_MB) return;
        for (const [key, at] of due) {
            if (now() < at) continue;
            if (!waitsFor(key)) continue; // Auto is off
            due.delete(key);
            retry.delete(key);
            if (status(key).sig !== inputSig(key) || !existsSync(path.join(charDir(key), "result.json"))) start(key);
        }
    }
    // Waiting runs outlive a restart of the Pi's server; one it cut off is made up for, though not at once
    // (its start still counts: a run that brought the Pi down isn't tried again and again).
    for (const key of readdirSync(dir)) {
        if (status(key).running) setStatus(key, { running: null, sig: null, loadout: null });
        const sent = input(key);
        if (sent) plan(key, sent);
    }
    const timer = checkMs ? setInterval(tick, checkMs) : null;
    timer?.unref?.();

    // What a device sends: { character: { id }, input, sig, loadout, version, now }. A new sig is worked
    // out when autoRunAt says (at once with now).
    function put(body) {
        if (!validBody(body)) return { ok: false, error: "character.id, input (you, zone) and sig" };
        const key = characterKey(body.character.id);
        mkdirSync(charDir(key), { recursive: true });
        const file = path.join(charDir(key), "input.json");
        const changed = inputSig(key) !== body.sig;
        if (changed) writeAtomic(file, JSON.stringify({ input: body.input, sig: body.sig, loadout: typeof body.loadout === "string" ? body.loadout : null, version: body.version || null, at: now() }));
        const fresh = status(key).sig === body.sig && existsSync(path.join(charDir(key), "result.json"));
        if (body.now && !fresh) {
            due.delete(key);
            retry.delete(key);
            start(key);
        } else if (changed) plan(key, body);
        return { ok: true, character: key, changed, queued: waiting.has(key) || running.has(key) || waitsFor(key) !== null };
    }

    // The newest result (left out when it is no newer than since: the device has it) and how a run stands.
    function get(id, since = 0) {
        const key = characterKey(id);
        if (!key || !existsSync(charDir(key))) return { result: null, status: {} };
        const s = status(key);
        const isRunning = running.has(key);
        const sig = inputSig(key);
        const result = readJson(path.join(charDir(key), "result.json"));
        return {
            result: result && result.at > (Number(since) || 0) ? result : null,
            resultAt: result?.at ?? null,
            status: {
                at: s.at ?? null,
                ms: s.ms ?? null,
                error: s.error ?? null,
                sig,
                current: !!sig && s.sig === sig,
                running: isRunning ? s.running : null,
                queued: waiting.has(key) || again.has(key) || waitsFor(key) !== null,
                startsAt: waitsFor(key),
                progress: isRunning ? readJson(path.join(charDir(key), "progress.json")) : null,
            },
        };
    }

    return { put, get, tick, idle: () => Promise.all([...jobs]), stop: () => timer && clearInterval(timer) };
}
