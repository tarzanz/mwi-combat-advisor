// The 🔨 Make plans in the shared settings (src/synced-prefs.js): each character's plan kept on a device
// goes to the Pi as "makePlan.<id>", and a device takes another's – also a character it has no plan for yet.
// node test/synced-prefs-test.mjs
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    key: (i) => [...store.keys()][i] ?? null,
    get length() {
        return store.size;
    },
};
const { currentPrefs, onPrefsApplied, prefsForPi, prefsFromPi, registerSettings } = await import("../src/synced-prefs.js");
const { mergePrefs } = await import("../src/prefs.js");
registerSettings({ read: () => ({}), apply: () => {} });
let applied = null;
onPrefsApplied((what) => (applied = what));

const fabric = { targets: [{ kind: "item", hrid: "/items/cotton_fabric", target: 10 }], overrides: {}, time: null };
const robe = { targets: [{ kind: "item", hrid: "/items/cotton_robe_top", target: 1 }], overrides: { "/items/cotton_fabric": "make" }, time: 500000 };

// A device with a plan for character 7 (and the one before the character is known, which stays here).
store.set("mwia-make:7", JSON.stringify(fabric));
store.set("mwia-make:unknown", JSON.stringify(robe));
const now = currentPrefs();
assert.deepEqual(now["makePlan.7"], fabric, "the plan goes along");
assert.ok(!Object.keys(now).some((k) => k.includes("unknown")), "not the one without a character");

// The Pi has the other device's plan for 7 (newer) and one for character 9 this device has none of.
const sent = prefsForPi();
const pi = mergePrefs({ v: { "makePlan.7": robe, "makePlan.9": fabric }, at: { "makePlan.7": Date.now() + 1000, "makePlan.9": Date.now() + 1000 } }, sent.prefs);
prefsFromPi(pi, sent.before);
assert.deepEqual(JSON.parse(store.get("mwia-make:7")), robe, "the newer plan for 7 taken");
assert.deepEqual(JSON.parse(store.get("mwia-make:9")), fabric, "the plan for 9 taken though this device had none");
assert.ok(applied?.has("makePlan"), "the Make tab is told");

// Changed here while the sync ran: kept.
const sent2 = prefsForPi();
store.set("mwia-make:7", JSON.stringify(fabric));
prefsFromPi(mergePrefs({ v: { "makePlan.7": robe }, at: { "makePlan.7": Date.now() + 5000 } }, sent2.prefs), sent2.before);
assert.deepEqual(JSON.parse(store.get("mwia-make:7")), fabric, "a change made during the sync stays");
console.log("synced prefs: all passed");
