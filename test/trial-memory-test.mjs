// 🩹 The Trial healer's memory on the Pi: a change far from helping waits longer before it is tried
// again (a day around ±0, two weeks at −15 % and worse); one that helped is tried every run.
// Usage: node test/trial-memory-test.mjs

import { changeKey, dueNow, remember, waitDays } from "../pi/trial-memory.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const DAY = 24 * 3600 * 1000;
check("the waits", [0.1, 0.02, 0.01, -0.01, -0.03, -0.05, -0.1, -0.2, -0.9].map(waitDays).join(",") === "0,0,1,2,3,5,8,14,14", [0.1, 0.02, 0.01, -0.01, -0.03, -0.05, -0.1, -0.2, -0.9].map(waitDays).join(","));
check("never measured: due", dueNow(undefined, 0));
check("helped: due at once", dueNow({ at: 1000, gain: 0.05 }, 1000));
check("−20 %: not after a week, due after two", !dueNow({ at: 0, gain: -0.2 }, 7 * DAY) && dueNow({ at: 0, gain: -0.2 }, 14 * DAY));
const hps = (x) => ({ trial: { hps: x } });
const raw = { baseRuns: [hps(10), hps(10)], candidates: [
    { kind: "gear", slot: "body", hrid: "/items/a", enhancementLevel: 3, runs: [hps(8), hps(8)] },
    { kind: "abilityLevel", slot: "ability1", hrid: "/abilities/r", level: 17, runs: [hps(11)] },
    { kind: "trigger", slot: "trigger:x", hrid: "/abilities/x", runs: [hps(5)] },
] };
const m = remember({ old: { at: 1, gain: -0.5 } }, raw, 5000);
check("remembered: each measured change's gain, kept the old ones, not the triggers", Math.abs(m[changeKey(raw.candidates[0])].gain + 0.2) < 1e-9 && Math.abs(m[changeKey(raw.candidates[1])].gain - 0.1) < 1e-9 && m.old.gain === -0.5 && Object.keys(m).length === 3, JSON.stringify(m));
check("the same item at another +level is another change", changeKey({ ...raw.candidates[0], enhancementLevel: 4 }) !== changeKey(raw.candidates[0]));
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
