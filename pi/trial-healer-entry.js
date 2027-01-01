// 🩹 The Trial healer's analysis for one character on the Pi (analyzeUpgrades with role "trial"):
// bundled by build.mjs into dist/pi-trial-healer.mjs and started by pi/trial-healer-store.mjs at
// the lowest priority when what it starts from changed. More attempts a run and more runs than the
// browser does: the trial's fights are short, so one attempt says little.
//   node dist/pi-trial-healer.mjs <character folder> <game-data.json.gz> <raw market folder>
// MWIA_TRIAL_HEALER_WORKERS: threads (2).

import os from "node:os";
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { runSim, runTrialSim } from "../src/sim-core.js";
import { ThreadPool, loadAdvisor, serveWorker } from "./node-pool.js";
import { changeKey, dueNow, memoriesOf, remember } from "./trial-memory.mjs";

// On the Pi: each run the mean of 8 attempts (the browser 4), and at least 6 runs of yours.
// (MWIA_TRIAL_HEALER_REPEATS / _SEEDS / _SCOPE: fewer for the tests.)
export const PI_TRIAL_REPEATS = Number(process.env.MWIA_TRIAL_HEALER_REPEATS) || 8;
export const PI_TRIAL_SEEDS = Number(process.env.MWIA_TRIAL_HEALER_SEEDS) || 6;

// What the page needs to rate the result (rateUpgrades, buildPlan): not the candidates' whole
// profiles (12 MB for 900) or the teammates – the page doesn't re-run them; a run only what is scored.
const slimRun = (r) => ({ trial: r.trial, hours: r.hours, deaths: r.deaths, healing: r.healing, xp: {}, xpTotal: 0, loot: r.loot || 0, cost: r.cost || 0, profit: r.profit || 0, consumables: {}, seed: r.seed });
export function slimRaw(raw) {
    const { mates, ...zone } = raw.zone || {};
    return {
        ...raw,
        fromPi: true,
        zone: { ...zone, mates: mates ? mates.length : 0 },
        baseRuns: (raw.baseRuns || []).map(slimRun),
        candidates: (raw.candidates || []).map(({ profile: _p, telemetry: _t, runs, result, ...c }) => ({ ...c, runs: (runs || []).map(slimRun), result: result && { ...slimRun(result), partyDeaths: result.partyDeaths, partyXp: result.partyXp } })),
    };
}

async function main() {
    try {
        os.setPriority(19);
    } catch {
        // the parent set it
    }
    const [charDir, dataFile, rawDir] = process.argv.slice(2);
    const started = Date.now();
    const sent = JSON.parse(readFileSync(path.join(charDir, "input.json"), "utf8"));
    const input = sent.input;
    const { hash, data, market } = await loadAdvisor(dataFile, rawDir);
    const { marketEntry } = await import("../src/game-data.js");
    const { marketPricer } = await import("../src/skilling.js");
    const { selfEnhanceCosts } = await import("../src/enhancing.js");
    const { analyzeUpgrades } = await import("../src/analysis.js");

    let enhanceCost = null;
    if (input.who) {
        const pricer = marketPricer((hrid) => marketEntry(hrid), data, "bid");
        enhanceCost = (hrid, starts) => selfEnhanceCosts(hrid, input.who, data, pricer, starts);
    }
    const write = (name, value) => {
        const file = path.join(charDir, name);
        writeFileSync(file + ".tmp", JSON.stringify(value));
        renameSync(file + ".tmp", file);
    };
    let shown = 0;
    const progress = (stage) => (done, total) => {
        if (Date.now() - shown < 3000 && done < total) return;
        shown = Date.now();
        write("progress.json", { stage, done, total, at: shown });
    };

    // The memory of earlier runs, for this trial and the style you heal in.
    const memoryFile = path.join(charDir, "memory.json");
    const memories = memoriesOf(existsSync(memoryFile) ? JSON.parse(readFileSync(memoryFile, "utf8")) : null);
    const memoryKey = `${input.trial?.hrid || "trial"}|${input.you?.equipment?.main_hand?.hrid || input.you?.equipment?.two_hand?.hrid || ""}`;
    const memory = memories[memoryKey] || {};
    let skipped = 0;
    const due = (c) => {
        if (c.kind === "trigger" || dueNow(memory[changeKey(c)], started)) return true;
        skipped++;
        return false;
    };
    const zone = { ...input.zone, trial: { ...input.zone.trial, repeats: PI_TRIAL_REPEATS } };
    const settings = { ...input.settings, seeds: process.env.MWIA_TRIAL_HEALER_SEEDS ? PI_TRIAL_SEEDS : Math.max(PI_TRIAL_SEEDS, Number(input.settings?.seeds) || 0), role: "trial", keepOld: true, enhanceCost, keep: due, ...(process.env.MWIA_TRIAL_HEALER_SCOPE ? { scope: process.env.MWIA_TRIAL_HEALER_SCOPE } : {}) };
    const workers = Math.max(1, Math.min(4, Number(process.env.MWIA_TRIAL_HEALER_WORKERS) || 2));
    const pool = new ThreadPool(workers, dataFile, import.meta.url);
    await pool.start();
    try {
        const raw = await analyzeUpgrades(pool, input.you, zone, settings, progress("Testing changes in the trial"), progress("Re-running uncertain suggestions"));
        raw.party = input.party || null;
        memories[memoryKey] = remember(memory, raw, started);
        writeFileSync(memoryFile + ".tmp", JSON.stringify(memories));
        renameSync(memoryFile + ".tmp", memoryFile);
        write("result.json", {
            at: started,
            finishedAt: Date.now(),
            ms: Date.now() - started,
            sig: sent.sig,
            inputAt: sent.at ?? null,
            trial: input.trial || null,
            dataHash: hash,
            pricesAt: market.timestamp ? market.timestamp * 1000 : null,
            repeats: PI_TRIAL_REPEATS,
            tested: raw.candidates.length,
            skipped,
            seeds: settings.seeds,
            version: sent.version || null,
            raw: slimRaw(raw),
        });
    } finally {
        await pool.terminate();
    }
}

if (!isMainThread) serveWorker(parentPort, workerData, (job) => (job.trial ? runTrialSim(job) : runSim(job)));
else await main();
