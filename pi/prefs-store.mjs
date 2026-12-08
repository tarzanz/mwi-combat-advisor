// Your settings, shared between your devices (src/prefs.js, the same code as
// the userscript's): one document, merged key by key – the later change wins,
// the Pi's on a tie –, in data/prefs.json. Edit it by hand only with the
// server stopped; a value you change there wants a later "at" than the devices'.

import { readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { emptyPrefs, mergePrefs } from "../src/prefs.js";

export const MAX_PREFS_BYTES = 512 * 1024;

export function openPrefsStore(dataDir) {
    mkdirSync(dataDir, { recursive: true });
    const file = path.join(dataDir, "prefs.json");
    let prefs = emptyPrefs();
    try {
        prefs = mergePrefs(JSON.parse(readFileSync(file, "utf8")), null);
    } catch {
        prefs = emptyPrefs();
    }
    const write = () => {
        writeFileSync(file + ".tmp", JSON.stringify(prefs));
        renameSync(file + ".tmp", file);
    };
    return {
        get: () => ({ prefs }),
        // A device's settings merged in: what both now hold.
        put(body) {
            const doc = body?.prefs;
            if (!doc?.v || typeof doc.v !== "object" || Array.isArray(doc.v) || !doc.at || typeof doc.at !== "object") return { ok: false, error: "prefs { v, at } wanted" };
            const merged = mergePrefs(prefs, doc);
            const changed = JSON.stringify(merged) !== JSON.stringify(prefs);
            prefs = merged;
            if (changed) write();
            return { ok: true, changed, prefs };
        },
        status: () => ({ keys: Object.keys(prefs.v).length }),
    };
}
