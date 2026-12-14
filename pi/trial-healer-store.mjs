// 🩹 The Trial healer's analysis on the Pi: the device sends what the analysis starts from (you in
// the healer loadout, the party, the week's trial, budget …) whenever that changes – a loadout, a
// level, a teammate in the 📚 library, the fit – and the Pi works it out, thoroughly (more attempts a
// run than a phone could), in a process of its own at the lowest priority, never beside the Pi's
// other heavy jobs (gate). The newest result is there to read whenever the tab is opened.
//
// data/trial-healer/<character>/input.json     { input, sig, at, version } as a device sent it
// data/trial-healer/<character>/result.json    the newest analysis
// data/trial-healer/<character>/progress.json  how far a run has got
// data/trial-healer/<character>/status.json    { started, at, ms, error, sig }

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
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
// Changes come in bursts (a loadout edited slot by slot): a run starts when the input has been still this long.
const SETTLE_MS = 2 * 60 * 1000;
// A safety net: a run on its own (not ▶) at most this often – a page that sends too often (its
// signature caught the experience, once) can't keep the Pi busy all day.
const MIN_GAP_MS = 60 * 60 * 1000;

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

export function openTrialHealer(dataDir, { log = () => {}, gate = (job) => job(), memory = memoryNow, now = () => Date.now(), runner = RUNNER, settleMs = SETTLE_MS, minGapMs = MIN_GAP_MS, checkMs = 30 * 1000, workers = null } = {}) {
    const dir = path.join(dataDir, "trial-healer");
    mkdirSync(dir, { recursive: true });
    const dataFile = path.join(dataDir, "labyrinth", "combat", "game-data.json.gz");
    const rawDir = path.join(dataDir, "raw");
    const waiting = new Set();
    const running = new Set();
    const again = new Set();
    const jobs = new Set();
    const due = new Map(); // key -> when the input settles

    const charDir = (key) => path.join(dir, key);
    const status = (key) => readJson(path.join(charDir(key), "status.json")) || {};
    const setStatus = (key, fields) => writeAtomic(path.join(charDir(key), "status.json"), JSON.stringify({ ...status(key), ...fields }));
    const ready = (key) => existsSync(path.join(charDir(key), "input.json")) && existsSync(dataFile);
    const inputSig = (key) => readJson(path.join(charDir(key), "input.json"))?.sig || null;

    function run(key) {
        return new Promise((resolve) => {
            const started = now();
            const sig = inputSig(key);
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
                setStatus(key, { at: now(), ms, error, running: null, sig: lowMemory ? null : sig });
                log(`trial healer ${key}: ${error ? "failed: " + error : "done"} in ${ms} ms`);
                running.delete(key);
                if (lowMemory) due.set(key, now() + 10 * 60 * 1000);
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
            due.delete(key);
            if (status(key).sig !== inputSig(key) || !existsSync(path.join(charDir(key), "result.json"))) start(key);
        }
    }
    const timer = checkMs ? setInterval(tick, checkMs) : null;
    timer?.unref?.();

    // What a device sends: { character: { id }, input, sig, version, now }. A new sig is worked out
    // once it has settled (at once with now).
    function put(body) {
        if (!validBody(body)) return { ok: false, error: "character.id, input (you, zone) and sig" };
        const key = characterKey(body.character.id);
        mkdirSync(charDir(key), { recursive: true });
        const file = path.join(charDir(key), "input.json");
        const changed = inputSig(key) !== body.sig;
        if (changed) writeAtomic(file, JSON.stringify({ input: body.input, sig: body.sig, version: body.version || null, at: now() }));
        const fresh = status(key).sig === body.sig && existsSync(path.join(charDir(key), "result.json"));
        if (body.now && !fresh) {
            due.delete(key);
            start(key);
        } else if (changed) due.set(key, Math.max(now() + settleMs, status(key).started ? status(key).started + minGapMs : 0));
        return { ok: true, character: key, changed, queued: waiting.has(key) || running.has(key) || due.has(key) };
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
                queued: waiting.has(key) || again.has(key) || due.has(key),
                startsAt: due.get(key) ?? null,
                progress: isRunning ? readJson(path.join(charDir(key), "progress.json")) : null,
            },
        };
    }

    return { put, get, tick, idle: () => Promise.all([...jobs]), stop: () => timer && clearInterval(timer) };
}
