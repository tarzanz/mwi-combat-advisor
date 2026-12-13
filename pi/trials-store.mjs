// Guild trials as the game told them (src/trial-log.js): appended as they come, one file a
// character and day, data/trials/<character>/<YYYY-MM-DD>.jsonl, an entry a line. Kept for
// building a trial feature on later; nothing reads them back yet.

import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { validTrialEntry } from "../src/trial-log.js";

export const MAX_TRIALS_BYTES = 4 * 1024 * 1024;
export const MAX_TRIALS_SENT = 500;

export function openTrialsStore(dataDir) {
    const dir = path.join(dataDir, "trials");
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    return {
        add(character, entries) {
            character = character === undefined || character === null ? "" : String(character);
            if (!validCharacter(character)) return { ok: false, error: "character wanted" };
            if (!Array.isArray(entries) || entries.length > MAX_TRIALS_SENT) return { ok: false, error: `entries: a list of at most ${MAX_TRIALS_SENT}` };
            const good = entries.filter(validTrialEntry);
            const byDay = new Map();
            for (const e of good) {
                const day = new Date(e.at).toISOString().slice(0, 10);
                if (!byDay.has(day)) byDay.set(day, []);
                byDay.get(day).push(JSON.stringify(e) + "\n");
            }
            if (byDay.size) mkdirSync(path.join(dir, character), { recursive: true });
            for (const [day, lines] of byDay) appendFileSync(path.join(dir, character, `${day}.jsonl`), lines.join(""));
            return { ok: true, accepted: good.length };
        },
    };
}
