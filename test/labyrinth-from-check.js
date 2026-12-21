// 🧭 A Labyrinth fight from where it stands (sim-core.js runLabyrinthFrom; bundled and run by
// test/labyrinth-from-test.mjs): your abilities as the game has them – one still cooling down isn't cast.
import { readFileSync, readdirSync } from "node:fs";
import { fill } from "../src/data-shim.js";
import { runLabyrinthFrom } from "../src/sim-core.js";
import { engineTables, loadClientData } from "../src/game-data.js";
import { buildProfile } from "../src/profile.js";
import { roomFighter } from "../src/labyrinth.js";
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
const profile = buildProfile(character, items, data);
const abilities = profile.abilities.filter(Boolean).map((a) => a.hrid);
check("the fixture fights with abilities", abilities.length > 0, JSON.stringify(profile.abilities));
const fighter = roomFighter(profile, data, {});
// The monster at a tenth of its HP, 8 s left: what you can still throw at it decides.
const job = (readyIn) => ({ player: fighter.player, extraBuffs: fighter.extraBuffs, monsterHrid: "/monsters/giant_scorpion", roomLevel: 1, from: { monsterHp: 0.1, hp: 1, mp: 1, seconds: 8, ...(readyIn ? { abilityReadyIn: readyIn } : {}) }, attempts: 40, seed: 11 });
const ready = await runLabyrinthFrom(job(null));
const cooling = await runLabyrinthFrom(job(Object.fromEntries(abilities.map((h) => [h, 60]))));
const soon = await runLabyrinthFrom(job(Object.fromEntries(abilities.map((h) => [h, 0.1]))));
check("abilities ready: the same as before (none named)", ready.attempts === 40 && JSON.stringify(ready) === JSON.stringify(await runLabyrinthFrom(job({}))), JSON.stringify(ready));
check("abilities cooling down for a minute: fewer wins than ready", cooling.wins < ready.wins, JSON.stringify({ ready, cooling }));
// Not ready at the fight's next action is not ready: an attack goes first (as in the game).
check("ready sooner: at least as many wins as in a minute, no more than ready", soon.wins >= cooling.wins && soon.wins <= ready.wins, JSON.stringify({ ready, soon, cooling }));

globalThis.__log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
