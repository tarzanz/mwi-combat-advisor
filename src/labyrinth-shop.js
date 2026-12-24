// The Labyrinth shop's upgrades, as the game has them (its LabyrinthUpgradeType: the most
// levels, the tokens for the next level, what a level gives). Pure; used by the browser (the
// Labyrinth tab's shop list, the nightly combat check) and the Pi's run simulation.
//
// The game: getUpgradeCost(type, bought) = cooldown: 800, 1200, 1800, 2600, 3600, 4800;
// torch cap 100 × (bought + 1); shroud cap 80 × …; beacon cap 60 × …; full automation 30 × …;
// skilling and combat upgrades 40 × …; Labyrinth XP 80 × … – nothing at the most levels.
// The level bought is read from characterInfo (labyrinth<Field>): a count for most, the cap
// itself for torches, shrouds and beacons, the hours for the cooldown.

const COOLDOWN_COSTS = [800, 1200, 1800, 2600, 3600, 4800];

// kind: what it helps – "combat" (every fight), "skilling" (every skilling room), "supply"
// (torches, shrouds, beacons a run), "runs" (more runs), "auto" (more floors automated), "xp".
export const SHOP_UPGRADES = {
    torchCap: { name: "Torch capacity", field: "TorchCap", max: 15, per: 100, kind: "supply", step: "+20 torches", level: (v) => Math.floor(((v ?? 100) - 100) / 20) },
    shroudCap: { name: "Shroud capacity", field: "ShroudCap", max: 8, per: 80, kind: "supply", step: "+1 shroud", level: (v) => Math.floor((v ?? 4) - 4) },
    beaconCap: { name: "Beacon capacity", field: "BeaconCap", max: 10, per: 60, kind: "supply", step: "+1 beacon", level: (v) => Math.floor((v ?? 5) - 5) },
    cooldown: { name: "Entry cooldown", field: "CooldownHours", max: 6, cost: (b) => COOLDOWN_COSTS[b] ?? null, kind: "runs", step: "−4 h between entries", level: (v) => Math.floor((72 - (v ?? 72)) / 4) },
    fullAuto: { name: "Full automation", field: "FullAutoLevel", max: 15, per: 30, kind: "auto", step: "+1 floor automated" },
    speed: { name: "Skilling speed", field: "SkillActionSpeedLevel", max: 12, per: 40, kind: "skilling", step: "+1% action speed", run: "speed" },
    efficiency: { name: "Skilling efficiency", field: "SkillingEfficiencyLevel", max: 12, per: 40, kind: "skilling", step: "+1% efficiency", run: "efficiency" },
    success: { name: "Skilling success", field: "SkillingSuccessLevel", max: 12, per: 40, kind: "skilling", step: "+0.5% success", run: "success" },
    double: { name: "Skilling double progress", field: "SkillingDoubleProgressLevel", max: 12, per: 40, kind: "skilling", step: "+1% double progress", run: "double" },
    damage: { name: "Combat damage", field: "CombatDamageLevel", max: 12, per: 40, kind: "combat", step: "+1% damage" },
    attackSpeed: { name: "Attack speed", field: "AttackSpeedLevel", max: 12, per: 40, kind: "combat", step: "+1% attack speed" },
    castSpeed: { name: "Cast speed", field: "CastSpeedLevel", max: 12, per: 40, kind: "combat", step: "+1% cast speed" },
    critRate: { name: "Critical rate", field: "CriticalRateLevel", max: 12, per: 40, kind: "combat", step: "+1% critical rate" },
    experience: { name: "Labyrinth XP", field: "ExperienceLevel", max: 12, per: 80, kind: "xp", step: "+1% XP in the Labyrinth" },
};

// The levels bought, from the character's Labyrinth fields – characterInfo with or without the
// "labyrinth" prefix ({ labyrinthTorchCap: 120 } or { TorchCap: 120 }): { torchCap: 1, … }.
export function shopLevels(info = {}) {
    const out = {};
    for (const [key, u] of Object.entries(SHOP_UPGRADES)) {
        const raw = info[`labyrinth${u.field}`] ?? info[u.field];
        const value = Number.isFinite(Number(raw)) ? Number(raw) : undefined;
        out[key] = Math.max(0, Math.min(u.max, u.level ? u.level(value) : Math.round(value || 0)));
    }
    return out;
}

// The tokens the next level costs (null: at the most levels).
export function shopCost(key, bought) {
    const u = SHOP_UPGRADES[key];
    if (!u || bought >= u.max) return null;
    return u.cost ? u.cost(bought) : u.per * (bought + 1);
}

// One step up of each upgrade: [{ key, name, kind, step, from, to, max, tokens }] (those at their most left out).
export function shopSteps(levels) {
    const out = [];
    for (const [key, u] of Object.entries(SHOP_UPGRADES)) {
        const from = levels?.[key] || 0;
        const tokens = shopCost(key, from);
        if (tokens === null) continue;
        out.push({ key, name: u.name, kind: u.kind, step: u.step, from, to: from + 1, max: u.max, tokens });
    }
    return out;
}

// The rewards a run brings, as the recorded runs show them: the way down from floor f gives
// 5 × f tokens (from floor 6 on 5 × (f − 5)(f − 4) / 2 more: 125 on floor 10), a treasure room on floor f gives f, at most 10 (and now and then a Purdora's box, not counted).
export const tokensForFloor = (floor) => 5 * floor + (floor > 5 ? (5 * (floor - 5) * (floor - 4)) / 2 : 0);
export const tokensForTreasure = (floor) => Math.min(10, floor);
