// The market's item grid filtered by role and level (pure; src/market-filter-ui.js puts the row in
// the game's Marketplace). An item's roles come from the skills it needs, as the game sets them:
// magic → Magic (the healer's tomes and staves too), ranged → Ranged, attack/melee → Melee, a plain
// defense item (plate, buckler) → Melee and Tank, a bulwark (threat) → Tank only; stamina,
// intelligence and defense charms, pouches and badges → every combat role; the other skills →
// Skilling. Jewellery needs nothing: its stats say (ranged accuracy → Ranged, gathering → Skilling …).

export const MARKET_ROLES = ["melee", "ranged", "magic", "tank", "skilling"];
const COMBAT = ["melee", "ranged", "magic", "tank"];
const STYLE_OF_SKILL = { magic: "magic", ranged: "ranged", attack: "melee", melee: "melee" };
const ALL_COMBAT = new Set(["stamina", "intelligence", "total_level"]);
const NONCOMBAT = new Set(["milking", "foraging", "woodcutting", "cheesesmithing", "crafting", "tailoring", "cooking", "brewing", "alchemy", "enhancing"]);

// What an item needs: [{ skillHrid, level }] (gear: all of them; a book: its one), or null.
export function itemNeeds(detail) {
    const list = detail?.equipmentDetail?.levelRequirements || detail?.abilityBookDetail?.levelRequirements || null;
    const needs = (list || []).filter((r) => r && Number(r.level) > 0).map((r) => ({ skillHrid: r.skillHrid, level: Number(r.level) }));
    return needs.length ? needs : null;
}

export const emptyMarketFilter = () => ({ role: "", min: null, max: null, wearable: false });

const positive = (stats) => Object.entries(stats || {}).filter(([, v]) => typeof v === "number" && v > 0).map(([k]) => k);

// The roles an item is for: a Set, or null for what the filter leaves alone (resources, food …).
export function itemRoles(detail) {
    const e = detail?.equipmentDetail;
    const book = detail?.abilityBookDetail;
    if (!e?.type && !book) return null;
    const needs = (e?.levelRequirements || book?.levelRequirements || []).map((r) => String(r?.skillHrid || "").split("/").pop()).filter(Boolean);
    const roles = new Set();
    const type = String(e?.type || "").split("/").pop();
    const threat = (e?.combatStats?.threat || 0) > 0;
    if (type === "belt") return new Set([...COMBAT, "skilling"]); // what it gives is up to the talismans
    if (needs.length) {
        for (const s of needs) if (STYLE_OF_SKILL[s]) roles.add(STYLE_OF_SKILL[s]);
        if (!roles.size) {
            for (const s of needs) {
                if (NONCOMBAT.has(s)) roles.add("skilling");
                else if (ALL_COMBAT.has(s) || (s === "defense" && type === "charm")) COMBAT.forEach((r) => roles.add(r));
                else if (s === "defense") {
                    roles.add("tank");
                    if (!threat) roles.add("melee");
                }
            }
            if (needs.includes("total_level")) roles.add("skilling");
        }
        return roles;
    }
    // Nothing needed (rings, necklaces, earrings, badges): by the stats.
    const combat = positive(e?.combatStats);
    const skilling = positive(e?.noncombatStats);
    if (combat.some((k) => /^magic/.test(k))) roles.add("magic");
    if (combat.some((k) => /^ranged(Accuracy|Damage)$/.test(k))) roles.add("ranged");
    if (combat.some((k) => /^(stab|slash|smash)(Accuracy|Damage)$/.test(k))) roles.add("melee");
    if (threat) roles.add("tank");
    if (combat.length && !roles.size) COMBAT.forEach((r) => roles.add(r));
    if (skilling.length) roles.add("skilling");
    if (!roles.size) [...COMBAT, "skilling"].forEach((r) => roles.add(r));
    return roles;
}

// Whether the filter shows the item. needs: [{ skillHrid, level }] or null; levels: skillHrid -> level.
export function marketShows(detail, filter, needs, levels) {
    const roles = itemRoles(detail);
    if (!roles) return true;
    if (filter?.role && !roles.has(filter.role)) return false;
    const top = needs?.length ? Math.max(...needs.map((r) => r.level)) : 0;
    if (filter?.min && top && top < filter.min) return false;
    if (filter?.max && top > filter.max) return false;
    if (filter?.wearable && needs && levels && !needs.every((r) => (levels[r.skillHrid] ?? 0) >= r.level)) return false;
    return true;
}

export const filterActive = (f) => !!(f && (f.role || f.min || f.max || f.wearable));
