// 🩹 The Trial healer on the Pi: the store keeps a device's input, starts a run once a new input has
// settled (or at once when asked), doesn't run the same input twice, and gives the result back only
// when it is newer than the device's.
// Usage: node test/trial-healer-store-test.mjs

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { openTrialHealer } from "../pi/trial-healer-store.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const dir = mkdtempSync(path.join(tmpdir(), "mwia-th-"));
mkdirSync(path.join(dir, "labyrinth", "combat"), { recursive: true });
writeFileSync(path.join(dir, "labyrinth", "combat", "game-data.json.gz"), "x");
// A runner that writes a result for the input it finds.
const runner = path.join(dir, "runner.mjs");
writeFileSync(runner, `import { readFileSync, writeFileSync } from "node:fs";
const [charDir] = process.argv.slice(2);
const sent = JSON.parse(readFileSync(charDir + "/input.json", "utf8"));
writeFileSync(charDir + "/result.json", JSON.stringify({ at: Date.now(), sig: sent.sig, raw: { role: "trial" } }));`);
let clock = 1_000_000;
let runs = 0;
let auto = true;
const H = 3600000;
const store = openTrialHealer(dir, { runner, now: () => clock, autoOn: () => auto, checkMs: 0, memory: () => null, log: (m) => /done/.test(m) && runs++ });
const body = (sig, now = false, loadout = "l1") => ({ character: { id: 7 }, input: { you: { levels: {} }, zone: { trial: {} } }, sig, loadout, now });

check("a bad body is refused", !store.put({ character: { id: 7 } }).ok);
let r = store.put(body("a"));
check("a new input waits to settle", r.ok && r.changed && r.queued);
store.tick();
await store.idle();
check("…and doesn't run before", runs === 0 && !store.get(7).result);
clock += 181000;
store.tick();
await store.idle();
let g = store.get(7);
check("after it settled it runs once", runs === 1 && g.result?.sig === "a" && g.status.current, JSON.stringify(g.status));
r = store.put(body("a"));
store.tick();
await store.idle();
check("the same input again: no run", !r.changed && runs === 1);
check("since: the result left out when the device has it", store.get(7, g.result.at).result === null && store.get(7, g.result.at - 1).result?.sig === "a");
store.put(body("b"));
check("levels rose: not current any more, run a day after the last", store.get(7).status.current === false && store.get(7).status.startsAt === clock + 24 * H, JSON.stringify(store.get(7).status));
store.put(body("c", false, "l2"));
check("the loadout changed: 6 h after the last", store.get(7).status.startsAt === clock + 6 * H, JSON.stringify(store.get(7).status));
{
    const restarted = openTrialHealer(dir, { runner, now: () => clock, checkMs: 0, memory: () => null });
    check("…still so after the server restarted", restarted.get(7).status.startsAt === clock + 6 * H, JSON.stringify(restarted.get(7).status));
}
store.put(body("a"));
check("changed back before it ran: nothing to run", store.get(7).status.startsAt === null && store.get(7).status.current);
store.put(body("c", false, "l2"));
auto = false;
clock += 7 * H;
store.tick();
await store.idle();
check("Auto turned off meanwhile: not run, not shown as waiting", runs === 1 && store.get(7).status.startsAt === null && !store.get(7).status.queued);
store.put(body("b", true));
await store.idle();
g = store.get(7);
check("asked now: runs at once, Auto on or not", runs === 2 && g.result?.sig === "b" && g.status.current);
store.put(body("b", true));
await store.idle();
check("asked now with a fresh result: no run", runs === 2);
// The server went down in the middle of a run: made up for, 6 h after it started.
{
    const file = path.join(dir, "trial-healer", "7", "status.json");
    const s = JSON.parse(readFileSync(file, "utf8"));
    writeFileSync(file, JSON.stringify({ ...s, started: clock, running: clock }));
    const cutOff = openTrialHealer(dir, { runner, now: () => clock, checkMs: 0, memory: () => null });
    check("a run cut off by a restart: again, 6 h after it started", cutOff.get(7).status.startsAt === clock + 6 * H, JSON.stringify(cutOff.get(7).status));
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
