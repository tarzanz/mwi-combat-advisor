// Builds dist/mwi-combat-advisor.user.js:
//  1. bundles the simulator engine + worker into one script (as a string),
//  2. bundles the userscript, embedding that string for a Blob worker.
// Engine JSON imports are redirected to src/data-shim.js so the live game
// data is used instead of the copies in engine/data.

import { build } from "esbuild";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

const root = path.dirname(new URL(import.meta.url).pathname);
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const shim = path.join(root, "src/data-shim.js");

const liveDataPlugin = {
    name: "live-game-data",
    setup(b) {
        b.onResolve({ filter: /\/data\/[A-Za-z]+\.json$/ }, (args) => ({
            path: path.basename(args.path, ".json"),
            namespace: "game-data",
        }));
        b.onLoad({ filter: /.*/, namespace: "game-data" }, (args) => ({
            contents: `import { slot } from ${JSON.stringify(shim)}; export default slot(${JSON.stringify(args.path)});`,
            resolveDir: root,
        }));
    },
};

const worker = await build({
    entryPoints: [path.join(root, "src/worker.js")],
    bundle: true,
    format: "iife",
    target: "es2020",
    minify: true,
    drop: ["console"],
    write: false,
    plugins: [liveDataPlugin],
    legalComments: "none",
});
const workerSource = worker.outputFiles[0].text;
// What the simulation runs – the engine, sim-core and the worker – as one hash: the cache of simulated runs
// (src/sim-cache.js) is kept across releases that don't change it, here and on the Pi.
const simCode = createHash("sha256").update(workerSource).digest("hex").slice(0, 16);

function thirdPartyNotices() {
    const licence = (file) => readFileSync(path.join(root, file), "utf8").trim().replace(/^/gm, "// ");
    return `\n// ---- Third-party licences ----\n// MWICombatSimulator (engine/):\n${licence("engine/LICENSE")}\n//\n// heap-js:\n${licence("node_modules/heap-js/LICENSE")}\n`;
}

// The built script is committed, so userscript managers install and update straight from GitHub.
const UPDATE_URL = "https://raw.githubusercontent.com/tarzanz/mwi-combat-advisor/main/dist/mwi-combat-advisor.user.js";

const header = `// ==UserScript==
// @name         MWI Advisor
// @namespace    local.mwi-combat-advisor
// @version      ${pkg.version}
// @description  Advice for Milky Way Idle: where to fight and what to buy (simulating your own character), what to make, levelling, teas and market prices.
// @match        https://www.milkywayidle.com/*
// @match        https://test.milkywayidle.com/*
// @match        https://www.milkywayidlecn.com/*
// @run-at       document-start
// @grant        none
// @inject-into  page
// @license      MIT
// @homepageURL  https://github.com/tarzanz/mwi-combat-advisor
// @downloadURL  ${UPDATE_URL}
// @updateURL    ${UPDATE_URL}
// ==/UserScript==

// Combat engine: MWICombatSimulator by AmVoidGuy / shykai (MIT licence),
// https://github.com/shykai/MWICombatSimulatorTest. Licences at the end of this file.
`;

await build({
    entryPoints: [path.join(root, "src/main.js")],
    bundle: true,
    format: "iife",
    target: "es2020",
    outfile: path.join(root, "dist/mwi-combat-advisor.user.js"),
    banner: { js: header },
    footer: { js: thirdPartyNotices() },
    legalComments: "none",
    define: { __MWIA_VERSION__: JSON.stringify(pkg.version), __MWIA_UPDATE_URL__: JSON.stringify(UPDATE_URL), __MWIA_SIM_CODE__: JSON.stringify(simCode) },
    plugins: [
        {
            name: "worker-source",
            setup(b) {
                b.onResolve({ filter: /^virtual:worker-source$/ }, () => ({ path: "worker-source", namespace: "virtual" }));
                b.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({
                    contents: `export default ${JSON.stringify(workerSource)};`,
                    loader: "js",
                }));
            },
        },
    ],
});

const size = readFileSync(path.join(root, "dist/mwi-combat-advisor.user.js")).length;
console.log(`Built dist/mwi-combat-advisor.user.js (${(size / 1024).toFixed(0)} KiB)`);

// The Pi's nightly combat runs (pi/labyrinth-combat-store.mjs and pi/combat-plan-store.mjs start
// them): the advisor's own code and the engine for Node, the engine's data from the shim as above.
for (const [entry, out] of [["pi/labyrinth-combat-entry.js", "dist/pi-labyrinth-combat.mjs"], ["pi/combat-plan-entry.js", "dist/pi-combat-plan.mjs"], ["pi/trial-healer-entry.js", "dist/pi-trial-healer.mjs"]]) {
    await build({
        entryPoints: [path.join(root, entry)],
        bundle: true,
        platform: "node",
        mainFields: ["module", "main"],
        format: "esm",
        target: "node20",
        outfile: path.join(root, out),
        banner: { js: `// Built from ${entry} by build.mjs – don't edit.\n// Combat engine: MWICombatSimulator by AmVoidGuy / shykai (MIT licence); heap-js (BSD-3-Clause). Licences at the end of this file.` },
        footer: { js: thirdPartyNotices() },
        legalComments: "none",
        define: { __MWIA_VERSION__: JSON.stringify(pkg.version), __MWIA_SIM_CODE__: JSON.stringify(simCode) },
        plugins: [liveDataPlugin],
    });
    console.log(`Built ${out} (${(readFileSync(path.join(root, out)).length / 1024).toFixed(0)} KiB)`);
}
