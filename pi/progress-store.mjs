// 📊 Progress points (src/progress.js): your levels, XP and what you own, a
// point an hour from whichever device has the game open. One file a character,
// data/progress/<character>.jsonl, a point a line – compact: only the skills
// that changed since the line before (compactPoints); read back thinned (every
// hour's last for two weeks, then every day's last) and compact, and the file
// rewritten thinned when it has grown.

import { appendFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import { compactPoint, compactPoints, expandPoints, mergePoints, thinPoints, validPoint } from "../src/progress.js";

export const MAX_PROGRESS_POINTS = 200;
export const MAX_PROGRESS_BYTES = 512 * 1024;
const REWRITE_AT = 3000;
const MAX_CHARACTERS = 20;

export function openProgressStore(dataDir) {
    const dir = path.join(dataDir, "progress");
    mkdirSync(dir, { recursive: true });
    const cache = new Map(); // character -> { points, lines }
    const validCharacter = (c) => typeof c === "string" && /^[\w-]{1,40}$/.test(c);
    const file = (character) => path.join(dir, `${character}.jsonl`);

    function load(character) {
        if (cache.has(character)) return cache.get(character);
        let points = [];
        let lines = 0;
        try {
            for (const line of readFileSync(file(character), "utf8").split("\n")) {
                if (!line) continue;
                lines++;
                try {
                    points.push(JSON.parse(line));
                } catch {
                    // a line cut short
                }
            }
        } catch {
            // none yet
        }
        // In the order written: each line carries on from the one before it.
        const written = expandPoints(points);
        const entry = { points: mergePoints(written, []), lines, tail: written[written.length - 1] || null };
        cache.set(character, entry);
        return entry;
    }

    return {
        add(character, points) {
            character = character === undefined || character === null ? "" : String(character);
            if (!validCharacter(character)) return { ok: false, error: "character wanted" };
            if (!Array.isArray(points) || points.length > MAX_PROGRESS_POINTS) return { ok: false, error: `points: a list of at most ${MAX_PROGRESS_POINTS}` };
            if (!cache.has(character) && cache.size >= MAX_CHARACTERS) return { ok: false, error: "too many characters" };
            const entry = load(character);
            const known = new Set(entry.points.map((p) => p.at));
            const fresh = points.filter((p) => validPoint(p) && p.at < Date.now() + 10 * 60 * 1000 && !known.has(p.at));
            if (fresh.length) {
                const lines = fresh.map((p) => {
                    const line = JSON.stringify(compactPoint({ at: p.at, lv: p.lv, xp: p.xp, w: p.w }, entry.tail));
                    entry.tail = p;
                    return line;
                });
                appendFileSync(file(character), lines.join("\n") + "\n");
                entry.points = mergePoints(entry.points, fresh);
                entry.lines += fresh.length;
                if (entry.lines > REWRITE_AT) {
                    entry.points = thinPoints(entry.points);
                    writeFileSync(file(character) + ".tmp", compactPoints(entry.points).map((p) => JSON.stringify(p)).join("\n") + "\n");
                    entry.tail = entry.points[entry.points.length - 1] || null;
                    renameSync(file(character) + ".tmp", file(character));
                    entry.lines = entry.points.length;
                }
            }
            return { ok: true, accepted: fresh.length, rejected: points.length - fresh.length };
        },
        get(character) {
            character = String(character ?? "");
            return { compact: true, points: validCharacter(character) ? compactPoints(thinPoints(load(character).points)) : [] };
        },
    };
}
