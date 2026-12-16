// The Labyrinth's combat analyses for one character on the Pi (src/labyrinth-combat.js):
// bundled by build.mjs into dist/pi-labyrinth-combat.mjs (the engine's data from the
// shim, as in the userscript) and started by pi/labyrinth-combat-store.mjs at the lowest
// priority, once a night. The rooms are simulated in worker threads of this same file.
//   node dist/pi-labyrinth-combat.mjs <character folder> <game-data.json.gz> <raw market folder>
// MWIA_LAB_COMBAT_WORKERS: the threads; when not set 3 with at least 500 MB of swap free, else 2.
// The simulated rooms are kept between runs in <character folder>/../sim-cache.json.gz (the
// same seeds give the same rooms, so a loadout that hasn't changed isn't simulated again).

import os from "node:os";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { runLabyrinthSim } from "../src/sim-core.js";
import { ThreadPool, loadAdvisor, serveWorker } from "./node-pool.js";

// A third thread only while there is room for it (~40 MB more): the Pi has rebooted when swap ran out.
const SWAP_FOR_THREE_MB = 500;
// Runs kept between nights: a night is ~20 000 (check, improve, three builds); more than one night's
// so a night that runs everything doesn't push out the start of the next (~0.3 KB each).
const CACHE_RUNS = 60000;
function chooseWorkers(setting, meminfo) {
    const set = Number(setting);
    if (set) return Math.max(1, Math.min(4, Math.round(set)));
    const swapFreeKb = Number(/^SwapFree:\s+(\d+)/m.exec(meminfo || "")?.[1]);
    return swapFreeKb >= SWAP_FOR_THREE_MB * 1024 ? 3 : 2;
}
function readMeminfo() {
    try {
        return readFileSync("/proc/meminfo", "utf8");
    } catch {
        return "";
    }
}

async function main() {
    try {
        os.setPriority(19);
    } catch {
        // already as low as it goes, or not allowed: the parent set it
    }
    const [charDir, dataFile, rawDir] = process.argv.slice(2);
    const started = Date.now();
    const request = JSON.parse(readFileSync(path.join(charDir, "request.json"), "utf8"));
    // The last result: loadouts whose builds still hold are taken from it (src/labyrinth-combat.js).
    let previous = null;
    try {
        previous = JSON.parse(readFileSync(path.join(charDir, "result.json"), "utf8"));
    } catch {
        // none yet
    }
    const { hash, data, market } = await loadAdvisor(dataFile, rawDir);
    const { marketEntry } = await import("../src/game-data.js");
    const { marketPricer } = await import("../src/skilling.js");
    const { selfEnhanceCosts } = await import("../src/enhancing.js");
    const { runLabyrinthCombat } = await import("../src/labyrinth-combat.js");
    const { memoryCacheSnapshot, seedMemoryCache, setMemoryCacheLimit } = await import("../src/sim-cache.js");
    setMemoryCacheLimit(CACHE_RUNS);

    // The rooms simulated before (by any character: a run's key is the fighter and the room).
    const cacheFile = path.join(path.dirname(charDir), "sim-cache.json.gz");
    let cacheKept = 0;
    try {
        cacheKept = seedMemoryCache(JSON.parse(gunzipSync(readFileSync(cacheFile)).toString("utf8")));
    } catch {
        // none yet, or unreadable: simulate everything
    }
    let cacheSaved = 0;
    const saveCache = () => {
        try {
            const snapshot = memoryCacheSnapshot();
            writeFileSync(cacheFile + ".tmp", gzipSync(JSON.stringify(snapshot)));
            renameSync(cacheFile + ".tmp", cacheFile);
            cacheSaved = snapshot.entries.length;
        } catch (error) {
            console.error("sim cache not saved:", error?.message || error);
        }
    };

    let enhanceCost = null;
    if (request.who) {
        const market = marketPricer((hrid) => marketEntry(hrid), data, "bid");
        enhanceCost = (hrid, starts) => selfEnhanceCosts(hrid, request.who, data, market, starts);
    }

    const write = (name, value) => {
        const file = path.join(charDir, name);
        writeFileSync(file + ".tmp", JSON.stringify(value));
        renameSync(file + ".tmp", file);
    };
    const base = { at: started, requestAt: request.at ?? null, character: request.character?.name || null, dataHash: hash, pricesAt: market.timestamp ? market.timestamp * 1000 : null, version: request.version || null };
    let shown = 0;
    const progress = (stage, done, total) => {
        if (Date.now() - shown < 3000 && done < total) return;
        shown = Date.now();
        write("progress.json", { stage, done, total, at: shown });
    };

    const workers = chooseWorkers(process.env.MWIA_LAB_COMBAT_WORKERS, readMeminfo());
    base.workers = workers;
    base.cache = { kept: cacheKept };
    const pool = new ThreadPool(workers, dataFile, import.meta.url);
    await pool.start();
    try {
        const result = await runLabyrinthCombat(pool, request, data, {
            enhanceCost,
            previous,
            onProgress: progress,
            onStage: (stage, partial) => {
                saveCache();
                write("result.json", { ...base, stage, done: false, ...partial });
            },
        });
        saveCache();
        write("result.json", { ...base, stage: "done", done: true, finishedAt: Date.now(), cache: { kept: cacheKept, saved: cacheSaved }, ...result });
    } finally {
        await pool.terminate();
    }
}

// A worker runs rooms; the main thread the analyses.
if (!isMainThread) serveWorker(parentPort, workerData, runLabyrinthSim);
else await main();
