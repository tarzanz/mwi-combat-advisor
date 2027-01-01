// The healer role (bundled and run by test/healer-test.mjs): a party fights along, your heals into
// it are counted, healer goals rank by them, zones for a party, and trigger changes for party heals.
import { readFileSync, readdirSync } from "node:fs";
import { fill } from "../src/data-shim.js";
import { runSim, runTrialSim } from "../src/sim-core.js";
import { engineTables, loadClientData } from "../src/game-data.js";
import { buildProfile, cloneProfile, toDTO } from "../src/profile.js";
import { abilityCandidates, analyzeHealerZones, makeGoal, partyMates, pickHealerZone, score } from "../src/analysis.js";
import { triggerChanges } from "../src/triggers.js";
import { fixtureCharacter } from "./fixture-character.js";

const [, , dataDir] = process.argv;
const clientData = {};
for (const file of readdirSync(dataDir)) clientData[file.replace(".json", "")] = JSON.parse(readFileSync(dataDir + "/" + file, "utf8"));
clientData.levelExperienceTable = Array.from({ length: 201 }, (_, level) => Math.round(30 * level ** 2.2));
const data = await loadClientData({ localStorageUtil: { getInitClientData: () => clientData } });
fill(engineTables());

let failures = 0;
const check = (name, ok, detail = "") => {
    globalThis.__log((ok ? "PASS " : "FAIL ") + name + (!ok && detail ? " — " + detail : ""));
    if (!ok) failures++;
};

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const dps = buildProfile(character, items, data);
const healer = cloneProfile(dps);
healer.abilities = [null, { hrid: "/abilities/quick_aid", level: 10 }, { hrid: "/abilities/rejuvenate", level: 10 }, null, null];
healer.abilityTriggers = {};
const mates = partyMates(dps, 2);
check("mates: copies of the setup, at most 4", mates.length === 2 && partyMates(dps, 9).length === 4 && mates[0].player.equipment);

// A zone that hurts a level-20 party.
const zoneHrid = "/actions/combat/swamp_planet";
const job = (profile, seed = 7) => ({ player: toDTO(profile, data), zoneHrid, tier: 0, hours: 1, seed, extraBuffs: [], mates });
const healed = await runSim(job(healer));
const plain = await runSim(job(dps));
check("a healer's party: HP healed into it counted", healed.healing > 0, JSON.stringify({ healing: healed.healing }));
check("no heals: nothing counted", plain.healing === 0, String(plain.healing));
const selfOnly = cloneProfile(dps);
selfOnly.abilities = [null, { hrid: "/abilities/heal", level: 10 }, null, null, null];
selfOnly.abilityTriggers = {};
check("heals on yourself don't count", (await runSim(job(selfOnly))).healing === 0);
check("the party's XP and deaths an hour", healed.partyXp > healed.xpTotal && healed.partyDeaths >= healed.deaths && healed.partySize === 3, JSON.stringify({ partyXp: healed.partyXp, xp: healed.xpTotal, size: healed.partySize }));
const solo = await runSim({ ...job(healer), mates: undefined });
check("solo: no party numbers", solo.healing === undefined && solo.partySize === undefined);

const goal = makeGoal({ role: "healer" }, { xp: 1, gold: 1, healing: healed.healing });
check("a healer's goal: healing as a part of the reference's", Math.abs(score(healed, goal) - 1) < 1e-9 && score({ ...healed, healing: healed.healing * 1.5 }, goal) > 1.49 && score({ xpTotal: 1e9 }, goal) === 0);
check("a damage goal ignores healing", !makeGoal({}, { xp: 1, gold: 1 }).healer);

const zones = await analyzeHealerZones({ runAll: async (jobs, cb) => { const out = []; for (const j of jobs) { out.push(await runSim(j)); cb?.(out.length, jobs.length); } return out; } }, healer, mates, { maxTier: 0, hours: 1 });
const best = pickHealerZone(zones);
check("healer zones: group zones with the mates, the most party XP picked", zones.length >= 3 && zones.every((z) => z.zone.mates === mates && z.result.partySize === 3) && best.result.partyXp === Math.max(...zones.map((z) => z.result.partyXp)), `${zones.length} zones`);

// Party heals: the lowest ally's HP % (Quick Aid), the party's missing HP (Rejuvenate).
const battle = [{ hrid: "/abilities/quick_aid" }, { hrid: "/abilities/rejuvenate" }];
const stats = { casts: 20, blocked: 0, enemiesAtCast: {}, hits: 0, hitDamage: 0, kills: [], healed: 2000, overheal: 5, heals: 40, healSamples: [50, 50, 60] };
const telemetry = { abilities: { "/abilities/quick_aid": stats, "/abilities/rejuvenate": stats }, consumables: {}, maxEnemies: 3, deaths: 0, deathsFoodWaiting: 0, hours: 1 };
const changes = triggerChanges(healer, battle, telemetry, clientData);
const qa = changes.filter((c) => c.hrid === "/abilities/quick_aid").map((c) => c.triggers.find((t) => t.conditionHrid.endsWith("lowest_hp_percentage"))?.value);
const rj = changes.filter((c) => c.hrid === "/abilities/rejuvenate").map((c) => c.triggers.find((t) => t.dependencyHrid.endsWith("all_allies") && t.conditionHrid.endsWith("missing_hp"))?.value);
check("Quick Aid: the lowest ally's HP % (not its default 75)", qa.join() === "50,60,90", qa.join());
check("Rejuvenate: the party's missing HP, a heal per member", rj.join() === "50,100,150,250", rj.join());

// The special slot: a special ability you know is offered there (it was never tried before v0.123.0).
const special = cloneProfile(healer);
special.learnedAbilities = { ...special.learnedAbilities, "/abilities/mystic_aura": 3, "/abilities/revive": 2 };
const inSpecial = abilityCandidates(special, 0).filter((c) => c.slot === "ability0");
check("special slot: the special abilities you know, in slot 0", inSpecial.map((c) => c.hrid).sort().join() === "/abilities/mystic_aura,/abilities/revive" && inSpecial.every((c) => c.profile.abilities[0]?.hrid === c.hrid && c.replaces === null && c.cost === 0), inSpecial.map((c) => c.hrid).join());
special.abilities[0] = { hrid: "/abilities/revive", level: 2 };
const swap = abilityCandidates(special, 0).filter((c) => c.slot === "ability0");
check("special slot: not the one already there; the other replaces it", swap.length === 1 && swap[0].hrid === "/abilities/mystic_aura" && swap[0].replaces === "/abilities/revive");
check("normal slots never get a special ability", abilityCandidates(special, 0).every((c) => c.slot === "ability0" || !clientData.abilityDetailMap[c.hrid]?.isSpecialAbility));

// A guild combat trial: tiers from level 100, the party scaled, no food; how far it gets, your heals into the others.
const trialJob = (profile, seed = 3) => ({ player: toDTO(profile, data), extraBuffs: [], mates: partyMates(dps, 3), seed, trial: { monsters: ["/monsters/trial_wasp"], participants: 4 } });
const t1 = await runTrialSim(trialJob(healer));
check("trial: a run – tiers, the last one's progress, points, fights", t1.trial && t1.trial.fights >= 1 && t1.trial.score === t1.trial.cleared + t1.trial.progress && t1.trial.progress >= 0 && t1.trial.progress <= 1 && t1.trial.seconds > 0 && t1.xpTotal === 0, JSON.stringify(t1.trial));
check("trial: the healer's heals into the others counted", t1.trial.healing > 0 && t1.healing === t1.trial.healing, String(t1.trial.healing));
const tGoal = makeGoal({ role: "trial" }, { trial: t1.trial.healing });
check("trial goal: the HP your heals put into the others, as a part of the reference's", Math.abs(t1.trial.hps - t1.trial.healing / t1.trial.seconds) < 1e-9 && Math.abs(score(t1, tGoal) - t1.trial.healing / Math.max(10, t1.trial.healing)) < 1e-9, JSON.stringify(t1.trial));
// Falling sooner makes the fight shorter: more a second, less healed – that is worse, not better.
check("trial goal: more healing a second in a shorter fight is no gain", score({ trial: { healing: 2700, seconds: 150, hps: 18 } }, makeGoal({ role: "trial" }, { trial: 3200 })) < score({ trial: { healing: 3200, seconds: 207, hps: 15.5 } }, makeGoal({ role: "trial" }, { trial: 3200 })));
const measuredTrial = await runTrialSim({ ...trialJob(healer), telemetry: true });
check("trial: measured for the trigger advice", measuredTrial.telemetry && measuredTrial.telemetry.hours > 0 && Object.keys(measuredTrial.telemetry.abilities).length > 0);
// Revive: when, not whom – held until more are down.
const reviver = cloneProfile(healer);
reviver.abilities[0] = { hrid: "/abilities/revive", level: 1 };
const rv = triggerChanges(reviver, [{ hrid: "/abilities/revive" }], { abilities: {}, consumables: {}, maxEnemies: 1, deaths: 0, deathsFoodWaiting: 0, hours: 1 }, clientData).filter((c) => c.hrid === "/abilities/revive").map((c) => c.triggers.find((t) => t.conditionHrid.endsWith("number_of_dead_units"))?.value);
check("revive: held until 2, 3 or 5 are down (now 1)", rv.join() === "2,3,5", rv.join());

globalThis.__log(failures ? `${failures} FAILED` : "healer: all passed");
process.exit(failures ? 1 : 0);
