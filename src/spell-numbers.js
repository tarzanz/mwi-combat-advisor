// What an ability does per cast, worked out the way the engine does it (CombatUtilities.processHeal
// and processAttack), as expected values instead of rolls. Runs in the simulation worker, where the
// engine and the game data are.
//
// A heal rolls evenly between amplify × (1 + flat) and amplify × (ratio × magic max damage + flat):
// no hit roll, no crits, and what goes over the target's max HP is lost.
// A hit rolls evenly between multiplier × (1 + flat) and multiplier × (ratio × style max damage + flat)
// (a crit is the max × (1 + crit damage)), times the ability damage bonus, then hits with
// accuracy^1.4 / (accuracy^1.4 + evasion^1.4) and is cut to 100 / (100 + resistance).
import actionDetailMap from "../engine/data/actionDetailMap.json";
import Ability from "../engine/ability";
import Monster from "../engine/monster";
import Player from "../engine/player";

const STYLE = {
    "/combat_styles/stab": "stab",
    "/combat_styles/slash": "slash",
    "/combat_styles/smash": "smash",
    "/combat_styles/ranged": "ranged",
    "/combat_styles/magic": "magic",
};
const ELEMENT = {
    "/damage_types/physical": { amplify: "physicalAmplify", resistance: "totalArmor", penetration: "armorPenetration" },
    "/damage_types/water": { amplify: "waterAmplify", resistance: "totalWaterResistance", penetration: "waterPenetration" },
    "/damage_types/nature": { amplify: "natureAmplify", resistance: "totalNatureResistance", penetration: "naturePenetration" },
    "/damage_types/fire": { amplify: "fireAmplify", resistance: "totalFireResistance", penetration: "firePenetration" },
};

// The player as a fight starts: gear, levels, house, achievements, the zone's and other buffs,
// and every drink's buff on (drink concentration as the engine gives it).
export function fighter(dto, extraBuffs = [], zoneBuffs = []) {
    const player = Player.createFromDTO(structuredClone(dto));
    player.zoneBuffs = zoneBuffs;
    player.extraBuffs = extraBuffs;
    player.generatePermanentBuffs();
    player.reset(0);
    for (const drink of player.drinks) {
        for (const buff of drink?.buffs || []) {
            const b = structuredClone(buff);
            const concentration = player.combatDetails.combatStats.drinkConcentration || 0;
            b.ratioBoost *= 1 + concentration;
            b.flatBoost *= 1 + concentration;
            player.addBuff(b, 0);
        }
    }
    return player;
}

const round = (n) => Math.round(n);

// One heal effect: { min, max, avg } HP.
export function healOf(player, effect) {
    const stats = player.combatDetails.combatStats;
    const amp = 1 + (stats.healingAmplify || 0);
    const min = amp * (1 + effect.damageFlat);
    const max = amp * (effect.damageRatio * player.combatDetails.magicMaxDamage + effect.damageFlat);
    return { min: Math.min(min, max), max: Math.max(min, max), avg: (min + max) / 2 };
}

// One damage effect before the target: { min, max, avg } – avg with the crits (ranged's 30 % of
// hits needs the target, so it is left out here), and the bits the engine adds on.
function rollOf(player, effect, critChance = player.combatDetails.combatStats.criticalRate || 0) {
    const d = player.combatDetails;
    const stats = d.combatStats;
    const style = STYLE[effect.combatStyleHrid];
    const element = ELEMENT[effect.damageType];
    if (!style || !element) return null;
    const mult = 1 + (stats[element.amplify] || 0);
    const armorFlat = (effect.armorDamageRatio || 0) * d.totalArmor + (effect.overallResistanceDamageRatio || 0) * d.totalOverallResistance;
    const min = mult * (1 + effect.damageFlat + armorFlat);
    const max = mult * (effect.damageRatio * d[style + "MaxDamage"] + effect.damageFlat + armorFlat);
    const lo = Math.min(min, max);
    const hi = Math.max(min, max);
    const crit = Math.min(1, Math.max(0, critChance));
    const extra = (1 + (stats.taskDamage || 0)) * (1 + (stats.abilityDamage || 0));
    const avg = ((1 - crit) * (lo + hi) / 2 + crit * hi * (1 + (stats.criticalDamage || 0))) * extra;
    return { min: lo * extra, max: hi * extra, avg, style, element };
}

// One damage effect on a monster: { avg, hit } – the expected damage of a cast (misses as 0,
// damage over time added), and the chance to hit.
export function hitOn(player, effect, monster) {
    const d = player.combatDetails;
    const style = STYLE[effect.combatStyleHrid];
    const accuracy = d[style + "AccuracyRating"] * (1 + (effect.bonusAccuracyRatio || 0));
    const evasion = monster.combatDetails[style + "EvasionRating"];
    const hit = Math.pow(accuracy, 1.4) / (Math.pow(accuracy, 1.4) + Math.pow(evasion, 1.4));
    const crit = (style === "ranged" ? 0.3 * hit : 0) + (d.combatStats.criticalRate || 0);
    const roll = rollOf(player, effect, crit);
    if (!roll) return null;
    let resistance = monster.combatDetails[roll.element.resistance] || 0;
    const penetration = d.combatStats[roll.element.penetration] || 0;
    if (penetration > 0 && resistance > 0) resistance /= 1 + penetration;
    const taken = resistance < 0 ? (100 - resistance) / 100 : 100 / (100 + resistance);
    const damageTaken = 1 + (monster.combatDetails.combatStats.damageTaken || 0);
    const done = Math.min(roll.avg * damageTaken * taken + 0.5, monster.combatDetails.maxHitpoints);
    return { avg: hit * done * (1 + (effect.damageOverTimeRatio || 0)), hit };
}

// The monsters of a zone and how often each is met: the random spawns by their rate, the boss
// (if any) once every 10 fights. [{ hrid, tier, share }]
export function zoneMonsters(zoneHrid, tier = 0) {
    const info = actionDetailMap[zoneHrid]?.combatZoneInfo?.fightInfo;
    if (!info) return [];
    const spawns = info.randomSpawnInfo?.spawns || [];
    const total = spawns.reduce((sum, s) => sum + s.rate, 0) || 1;
    const bosses = info.bossSpawns || [];
    const bossShare = bosses.length ? 0.1 : 0;
    return [
        ...spawns.map((s) => ({ hrid: s.combatMonsterHrid, tier: (s.difficultyTier || 0) + tier, share: ((1 - bossShare) * s.rate) / total })),
        ...bosses.map((b) => ({ hrid: b.combatMonsterHrid, tier: (b.difficultyTier || 0) + tier, share: bossShare / bosses.length, boss: true })),
    ];
}

// job: { spells: [{ hrid, level }], player (DTO), extraBuffs, zoneHrid?, tier? }
// → { stats: { magicMaxDamage, healingAmplify }, spells: { [hrid]: { heal?, revive?, damage? } } }
// heal: { min, max, avg, targets } per target; damage: { min, max, avg, aoe, vs?: { avg, hit, each } }.
export function spellNumbers(job) {
    const zone = job.zoneHrid ? actionDetailMap[job.zoneHrid] : null;
    const player = fighter(job.player, job.extraBuffs || [], zone?.buffs || []);
    const monsters = job.zoneHrid
        ? zoneMonsters(job.zoneHrid, job.tier || 0).map((m) => {
              const unit = new Monster(m.hrid, m.tier);
              unit.reset(0);
              return { ...m, unit };
          })
        : [];
    const spells = {};
    for (const { hrid, level } of job.spells || []) {
        let ability;
        try {
            ability = new Ability(hrid, level || 1);
        } catch {
            continue;
        }
        const out = {};
        for (const effect of ability.abilityEffects) {
            if (effect.effectType === "/ability_effect_types/heal" || effect.effectType === "/ability_effect_types/revive") {
                const heal = healOf(player, effect);
                const key = effect.effectType.endsWith("revive") ? "revive" : "heal";
                out[key] = { min: round(heal.min), max: round(heal.max), avg: round(heal.avg), targets: effect.targetType };
            } else if (effect.effectType === "/ability_effect_types/damage") {
                const roll = rollOf(player, effect);
                if (!roll) continue;
                const damage = (out.damage ||= { min: 0, max: 0, avg: 0, aoe: false });
                damage.min += round(roll.min);
                damage.max += round(roll.max);
                damage.avg += round(roll.avg * (1 + (effect.damageOverTimeRatio || 0)));
                damage.aoe ||= effect.targetType === "allEnemies";
                if (monsters.length) {
                    const each = monsters.map((m) => ({ hrid: m.hrid, boss: !!m.boss, share: m.share, ...hitOn(player, effect, m.unit) }));
                    // The chance to hit is the first damage effect's (an ability's later hits share it).
                    const vs = (damage.vs ||= { avg: 0, hit: each.reduce((sum, e) => sum + e.share * e.hit, 0), each: each.map((e) => ({ hrid: e.hrid, boss: e.boss, avg: 0, hit: e.hit })) });
                    each.forEach((e, i) => {
                        vs.each[i].avg += e.avg;
                        vs.avg += e.share * e.avg;
                    });
                }
            }
        }
        if (out.damage?.vs) {
            out.damage.vs.avg = round(out.damage.vs.avg);
            out.damage.vs.each.forEach((e) => (e.avg = round(e.avg)));
        }
        if (Object.keys(out).length) spells[hrid] = out;
    }
    const stats = player.combatDetails.combatStats;
    return { stats: { magicMaxDamage: round(player.combatDetails.magicMaxDamage), healingAmplify: stats.healingAmplify || 0 }, spells };
}
