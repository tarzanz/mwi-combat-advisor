// What a spell does per cast (bundled and run by test/spell-numbers-test.mjs): the expected heal and
// damage of src/spell-numbers.js against the engine's own rolls, many times over.
import { readFileSync, readdirSync } from "node:fs";
import { fill } from "../src/data-shim.js";
import { engineTables, loadClientData } from "../src/game-data.js";
import { buildProfile, toDTO } from "../src/profile.js";
import { fighter, healOf, hitOn, spellNumbers, zoneMonsters } from "../src/spell-numbers.js";
import Ability from "../engine/ability";
import CombatUtilities from "../engine/combatUtilities";
import Monster from "../engine/monster";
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
const near = (a, b, tol) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));

const character = fixtureCharacter();
const items = new Map(character.characterItems.map((i) => ["h:" + i.hash, i]));
const profile = buildProfile(character, items, data);
const dto = toDTO(profile, data);
const player = fighter(dto);

// Heal 25: 37.2 HP + 55.8 % of magic max damage, as the game's tooltip says.
const heal = new Ability("/abilities/heal", 25).abilityEffects[0];
check("Heal 25's numbers", near(heal.damageFlat, 37.2, 1e-9) && near(heal.damageRatio, 0.558, 1e-9), JSON.stringify(heal));
const expected = healOf(player, heal);
const target = { addHitpoints: (n) => n };
let sum = 0;
const N = 200000;
for (let i = 0; i < N; i++) sum += CombatUtilities.processHeal(player, heal, target);
check("heal: the expected value is the engine's average", near(sum / N, expected.avg, 0.01), `${sum / N} vs ${expected.avg}`);
check("heal: min 1 + flat, max ratio × magic max + flat", near(expected.min, 38.2, 1e-6) && near(expected.max, 0.558 * player.combatDetails.magicMaxDamage + 37.2, 1e-6), JSON.stringify(expected));

// Damage: Water Strike on a monster with HP to spare, against the engine's rolls.
const strike = new Ability("/abilities/water_strike", 10).abilityEffects[0];
const monster = new Monster("/monsters/fly", 0);
monster.reset(0);
const big = 1e9;
let dealt = 0;
for (let i = 0; i < N; i++) {
    monster.combatDetails.currentHitpoints = big;
    dealt += CombatUtilities.processAttack(player, monster, strike).damageDone;
}
monster.combatDetails.maxHitpoints = big;
const on = hitOn(player, strike, monster);
check("damage: the expected value (misses as 0) is the engine's average", near(dealt / N, on.avg, 0.02), `${dealt / N} vs ${on.avg} (hit ${on.hit})`);
check("damage: a chance to hit between 0 and 1", on.hit > 0 && on.hit <= 1, String(on.hit));

// The worker's job: the heal for every heal, damage per zone, AoE marked, unknown abilities skipped.
const zone = "/actions/combat/swamp_planet";
const res = spellNumbers({ player: dto, extraBuffs: [], zoneHrid: zone, tier: 0, spells: [{ hrid: "/abilities/heal", level: 25 }, { hrid: "/abilities/rejuvenate", level: 7 }, { hrid: "/abilities/water_strike", level: 10 }, { hrid: "/abilities/flame_blast", level: 1 }, { hrid: "/abilities/nope", level: 1 }] });
check("job: magic max damage given", res.stats.magicMaxDamage > 0, JSON.stringify(res.stats));
check("job: Heal per cast", res.spells["/abilities/heal"]?.heal?.avg === Math.round(expected.avg), JSON.stringify(res.spells["/abilities/heal"]));
check("job: Rejuvenate heals each ally", res.spells["/abilities/rejuvenate"]?.heal?.targets === "allAllies");
const ws = res.spells["/abilities/water_strike"]?.damage;
check("job: Water Strike vs the zone, per monster", ws?.vs?.avg > 0 && ws.vs.each.length === zoneMonsters(zone).length && ws.vs.avg < ws.avg, JSON.stringify(ws));
check("job: Flame Blast hits all enemies", res.spells["/abilities/flame_blast"]?.damage?.aoe === true);
check("job: an unknown ability is left out", !res.spells["/abilities/nope"]);
const noZone = spellNumbers({ player: dto, spells: [{ hrid: "/abilities/water_strike", level: 10 }] });
check("job: without a fight, the damage before the enemy only", noZone.spells["/abilities/water_strike"].damage.avg > 0 && !noZone.spells["/abilities/water_strike"].damage.vs);

// Drinks count: a Super Magic Coffee raises the magic max damage.
const coffee = spellNumbers({ player: { ...dto, drinks: [{ hrid: "/items/super_magic_coffee", triggers: [] }] }, spells: [] });
check("drinks: magic coffee on", coffee.stats.magicMaxDamage > noZone.stats.magicMaxDamage, `${coffee.stats.magicMaxDamage} vs ${noZone.stats.magicMaxDamage}`);

globalThis.__log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
