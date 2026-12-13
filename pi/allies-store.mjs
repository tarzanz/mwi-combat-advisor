// The library of other players (src/allies.js) seen from your devices: one file a character,
// data/allies/<character>.json, a record a name – the newer one kept. The browser classes and
// merges them; the Pi only keeps the latest of each.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

export const MAX_ALLIES_BYTES = 512 * 1024;
const KEPT = 300;
const MAX_SENT = 50;

export function openAlliesStore(dataDir) {
    const dir = path.join(dataDir, "allies");
    mkdirSync(dir, { recursive: true });
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    const file = (c) => path.join(dir, `${c}.json`);
    const load = (c) => {
        try {
            const list = JSON.parse(readFileSync(file(c), "utf8"));
            return Array.isArray(list) ? list : [];
        } catch {
            return [];
        }
    };
    const valid = (a) => a && typeof a === "object" && typeof a.name === "string" && a.name.length > 0 && a.name.length <= 40 && Number.isFinite(a.at);
    return {
        add(character, allies) {
            character = String(character ?? "");
            if (!validCharacter(character)) return { ok: false, error: "character wanted" };
            if (!Array.isArray(allies) || allies.length > MAX_SENT) return { ok: false, error: `allies: a list of at most ${MAX_SENT}` };
            const byName = new Map(load(character).map((a) => [a.name, a]));
            let accepted = 0;
            for (const a of allies.filter(valid)) {
                const old = byName.get(a.name);
                if (old && old.at > a.at) continue;
                byName.set(a.name, a);
                accepted++;
            }
            const list = [...byName.values()].sort((a, b) => b.at - a.at).slice(0, KEPT);
            const tmp = file(character) + ".tmp";
            writeFileSync(tmp, JSON.stringify(list));
            renameSync(tmp, file(character));
            return { ok: true, accepted, kept: list.length };
        },
        get(character) {
            character = String(character ?? "");
            return { allies: validCharacter(character) ? load(character) : [] };
        },
    };
}
