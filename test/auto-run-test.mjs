// When Auto on the Pi works something out again (pi/auto-run.mjs), and what it takes for a changed
// loadout and for anything else (src/loadout-sig.js).
// Usage: node test/auto-run-test.mjs

import { autoRunAt } from "../pi/auto-run.mjs";
import { hash, loadoutPart, stableProfile, trialLoadoutSig as loadoutSig, trialSig as inputSig } from "../src/loadout-sig.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const MIN = 60 * 1000;
const H = 60 * MIN;
const now = 1000 * H;
const ran = (hoursAgo) => ({ started: now - hoursAgo * H, sig: "s1", loadout: "l1" });

check("nothing changed since the last run: none", autoRunAt(ran(100), { sig: "s1", loadout: "l1" }, now) === null);
check("never run: once it has been still for 3 minutes", autoRunAt({}, { sig: "s1", loadout: "l1" }, now) === now + 3 * MIN);
check("a changed loadout: 3 minutes after the last change…", autoRunAt(ran(7), { sig: "s2", loadout: "l2" }, now) === now + 3 * MIN);
check("…but 6 h after the last run", autoRunAt(ran(2), { sig: "s2", loadout: "l2" }, now) === now + 4 * H);
check("stats alone: a day after the last run", autoRunAt(ran(7), { sig: "s2", loadout: "l1" }, now) === now + 17 * H);
check("stats, the last run over a day ago: 3 minutes", autoRunAt(ran(25), { sig: "s2", loadout: "l1" }, now) === now + 3 * MIN);
check("a run stopped for memory doesn't count", autoRunAt({ ...ran(1), sig: null, stopped: true }, { sig: "s1", loadout: "l1" }, now) === now + 3 * MIN);
check("an older script (no loadout said): once a day", autoRunAt(ran(7), { sig: "s2" }, now) === now + 17 * H);

const you = {
    equipment: { body: { hrid: "/items/robe", enhancementLevel: 2 }, feet: null }, talismans: [], food: ["/items/cake"], drinks: [], abilities: [null, { hrid: "/abilities/heal", level: 26 }],
    abilityTriggers: { "/abilities/heal": [{ value: 60 }], "/abilities/poke": [{ value: 1 }] }, consumableTriggers: {}, levels: { magic: 96 }, learnedAbilities: { "/abilities/heal": 26 },
    allExperience: { "/skills/magic": 5 }, abilityExperience: { "/abilities/heal": 9 }, currentZone: null, inventory: [{ hrid: "/items/tome", enhancementLevel: 0, count: 3 }], extraBuffs: [],
};
const input = (change = {}, rest = {}) => ({ you: { ...you, ...change }, zone: { trial: { participants: 29 } }, settings: { budget: 1 }, party: { tank: null }, ...rest });
const same = (sig, a, b) => sig(a) === sig(b);
check("experience, counts and where you fight: no change", same(inputSig, input(), input({ allExperience: { "/skills/magic": 6 }, abilityExperience: {}, currentZone: { zoneHrid: "/actions/combat/fly" }, inventory: [{ hrid: "/items/tome", enhancementLevel: 0, count: 4 }] })));
const level = input({ levels: { magic: 97 }, abilities: [null, { hrid: "/abilities/heal", level: 27 }] });
check("a level, an ability level: a change, not of the loadout", !same(inputSig, input(), level) && same(loadoutSig, input(), level));
const party = input({}, { zone: { trial: { participants: 30 } } });
check("the party: a change, not of the loadout", !same(inputSig, input(), party) && same(loadoutSig, input(), party));
for (const [name, x] of Object.entries({
    "a piece of gear": input({ equipment: { body: { hrid: "/items/robe", enhancementLevel: 3 } } }),
    "an ability": input({ abilities: [null, { hrid: "/abilities/quick_aid", level: 1 }] }),
    "a trigger in use": input({ abilityTriggers: { "/abilities/heal": [{ value: 50 }] } }),
    "the food": input({ food: [] }),
    "the budget": input({}, { settings: { budget: 2 } }),
})) check(`${name}: the loadout changed`, !same(loadoutSig, input(), x) && !same(inputSig, input(), x));
check("another ability's trigger: not the loadout's", same(loadoutSig, input(), input({ abilityTriggers: { "/abilities/heal": [{ value: 60 }], "/abilities/poke": [{ value: 2 }] } })));
check("an empty profile is no error", typeof hash(JSON.stringify([loadoutPart(null), stableProfile(null)])) === "string");

console.log(failures ? `${failures} FAILED` : "auto run: all passed");
process.exit(failures ? 1 : 0);
