// The library of other players (src/allies.js) seen from your devices: per character a folder,
// data/allies/<character>/, with index.json (name, when, class, combat level – what the list needs)
// and one gzipped file a player (~1–2 kB; the whole record, fetched when a party needs it). The
// browser classes and merges; the Pi keeps the newest record of each name, up to KEPT.

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

export const MAX_ALLIES_BYTES = 1024 * 1024;
export const KEPT = 5000;
const MAX_SENT = 50;
const MAX_ASKED = 100;

const fileName = (name) => Buffer.from(name, "utf8").toString("hex") + ".json.gz";
// The index also carries the skilling levels (13 small numbers): the guild's sign-up plan needs them for everyone.
const indexOf = (a) => ({ name: a.name, at: a.at, class: a.class || null, combatLevel: a.combatLevel ?? null, loadout: !!a.loadout, fights: !!(a.loadout || (a.worn && !a.wornSkilling)), skills: a.skills || null });

export function openAlliesStore(dataDir) {
    const root = path.join(dataDir, "allies");
    mkdirSync(root, { recursive: true });
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    const dirOf = (c) => path.join(root, c);
    const cache = new Map(); // character -> index list
    const index = (c) => {
        if (cache.has(c)) return cache.get(c);
        let list = [];
        try {
            list = JSON.parse(readFileSync(path.join(dirOf(c), "index.json"), "utf8"));
        } catch {
            list = [];
        }
        cache.set(c, Array.isArray(list) ? list : []);
        return cache.get(c);
    };
    const valid = (a) => a && typeof a === "object" && typeof a.name === "string" && a.name.length > 0 && a.name.length <= 40 && Number.isFinite(a.at);
    return {
        add(character, allies) {
            character = String(character ?? "");
            if (!validCharacter(character)) return { ok: false, error: "character wanted" };
            if (!Array.isArray(allies) || allies.length > MAX_SENT) return { ok: false, error: `allies: a list of at most ${MAX_SENT}` };
            const dir = dirOf(character);
            mkdirSync(dir, { recursive: true });
            const byName = new Map(index(character).map((a) => [a.name, a]));
            let accepted = 0;
            for (const a of allies.filter(valid)) {
                const old = byName.get(a.name);
                if (old && old.at > a.at) continue;
                writeFileSync(path.join(dir, fileName(a.name)), gzipSync(JSON.stringify(a)));
                byName.set(a.name, indexOf(a));
                accepted++;
            }
            const list = [...byName.values()].sort((a, b) => b.at - a.at);
            for (const gone of list.splice(KEPT)) rmSync(path.join(dir, fileName(gone.name)), { force: true });
            const tmp = path.join(dir, "index.json.tmp");
            writeFileSync(tmp, JSON.stringify(list));
            renameSync(tmp, path.join(dir, "index.json"));
            cache.set(character, list);
            return { ok: true, accepted, kept: list.length };
        },
        // Without names: the index. With names: those players' whole records.
        get(character, names = null) {
            character = String(character ?? "");
            if (!validCharacter(character)) return { allies: [] };
            if (!names) return { allies: index(character) };
            const out = [];
            for (const name of names.slice(0, MAX_ASKED)) {
                const file = path.join(dirOf(character), fileName(String(name)));
                if (!existsSync(file)) continue;
                try {
                    out.push(JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")));
                } catch {
                    // a broken file: as if not there
                }
            }
            return { allies: out };
        },
    };
}
