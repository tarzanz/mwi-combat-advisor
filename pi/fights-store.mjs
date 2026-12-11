// Your fights (src/fights.js): each finished fight of the game's Loot & XP Log with the party it
// was fought in, from whichever device saw it. One file a character, data/fights/<character>.jsonl,
// a fight a line; read back newest first, at most FIGHTS_KEPT, and the file rewritten when it has
// grown well past that.

import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { FIGHTS_KEPT, mergeFights, validFight } from "../src/fights.js";

export const MAX_FIGHTS_BYTES = 256 * 1024;
export const MAX_FIGHTS_SENT = 100;
const REWRITE_AT = 3 * FIGHTS_KEPT;
const MAX_CHARACTERS = 20;

export function openFightsStore(dataDir) {
    const dir = path.join(dataDir, "fights");
    mkdirSync(dir, { recursive: true });
    const cache = new Map(); // character -> { fights, lines }
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    const file = (character) => path.join(dir, `${character}.jsonl`);

    function load(character) {
        if (cache.has(character)) return cache.get(character);
        const read = [];
        try {
            for (const line of readFileSync(file(character), "utf8").split("\n")) {
                if (!line) continue;
                try {
                    read.push(JSON.parse(line));
                } catch {
                    // a line cut short
                }
            }
        } catch {
            // none yet
        }
        const entry = { fights: mergeFights(read.filter(validFight), []), lines: read.length };
        cache.set(character, entry);
        return entry;
    }

    return {
        add(character, fights) {
            character = character === undefined || character === null ? "" : String(character);
            if (!validCharacter(character)) return { ok: false, error: "character wanted" };
            if (!Array.isArray(fights) || fights.length > MAX_FIGHTS_SENT) return { ok: false, error: `fights: a list of at most ${MAX_FIGHTS_SENT}` };
            if (!cache.has(character) && cache.size >= MAX_CHARACTERS) return { ok: false, error: "too many characters" };
            const entry = load(character);
            const known = new Map(entry.fights.map((f) => [f.key, f]));
            const fresh = fights.filter((f) => validFight(f) && JSON.stringify(known.get(f.key) || null) !== JSON.stringify(f));
            if (fresh.length) {
                appendFileSync(file(character), fresh.map((f) => JSON.stringify(f) + "\n").join(""));
                entry.lines += fresh.length;
                entry.fights = mergeFights(entry.fights, fresh);
                if (entry.lines > REWRITE_AT) {
                    const tmp = file(character) + ".tmp";
                    writeFileSync(tmp, entry.fights.map((f) => JSON.stringify(f) + "\n").join(""));
                    renameSync(tmp, file(character));
                    entry.lines = entry.fights.length;
                }
            }
            return { ok: true, accepted: fresh.length };
        },
        get(character) {
            character = String(character ?? "");
            if (!validCharacter(character)) return { fights: [] };
            return { fights: load(character).fights };
        },
    };
}
