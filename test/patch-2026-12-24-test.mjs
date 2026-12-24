// The 2026-12-24 patch, in Node: bundles test/patch-2026-12-24-check.js with the engine (its data from the shim, as
// the userscript does) and runs it against the engine's data.
// Usage: node test/patch-2026-12-24-test.mjs [dataDir]
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const shim = path.join(root, "src/data-shim.js");
const out = path.join(mkdtempSync(path.join(process.env.TMPDIR || tmpdir(), "mwia-")), "patch.mjs");
await build({
    entryPoints: [path.join(root, "test/patch-2026-12-24-check.js")],
    bundle: true,
    platform: "node",
    format: "esm",
    mainFields: ["module", "main"],
    outfile: out,
    define: { __MWIA_VERSION__: '"test"' },
    drop: ["console"],
    banner: { js: "globalThis.__log = console.log;" },
    plugins: [{
        name: "live-game-data",
        setup(b) {
            b.onResolve({ filter: /\/data\/[A-Za-z]+\.json$/ }, (a) => ({ path: path.basename(a.path, ".json"), namespace: "game-data" }));
            b.onLoad({ filter: /.*/, namespace: "game-data" }, (a) => ({ contents: `import { slot } from ${JSON.stringify(shim)}; export default slot(${JSON.stringify(a.path)});`, resolveDir: root }));
        },
    }],
});
const [dataDir = path.join(root, "engine/data")] = process.argv.slice(2);
execFileSync("node", ["--max-old-space-size=512", out, dataDir, path.join(root, "test/fixtures/patch-2026-12-24.json")], { stdio: "inherit" });
