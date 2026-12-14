// The Marketplace's role / level filter: which roles the game's gear and books are for.
// Usage: node test/market-filter-test.mjs

import { readFileSync } from "node:fs";
import { itemNeeds, itemRoles, marketShows } from "../src/market-filter.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const items = JSON.parse(readFileSync(new URL("../engine/data/itemDetailMap.json", import.meta.url), "utf8"));
const roles = (h) => [...(itemRoles(items["/items/" + h]) || [])].sort().join(",");
const expect = {
    royal_fire_robe_top: "magic",
    tome_of_healing: "magic",
    rainbow_plate_body: "melee,tank",
    griffin_bulwark: "tank",
    gobo_chaps: "ranged",
    griffin_tunic: "ranged",
    snake_fang_dirk: "melee",
    furious_spear: "melee",
    gatherer_cape: "skilling",
    holy_brush: "skilling",
    ranger_necklace: "ranged",
    ring_of_gathering: "skilling",
    advanced_magic_charm: "magic",
    advanced_stamina_charm: "magic,melee,ranged,tank",
    advanced_foraging_charm: "skilling",
    small_pouch: "magic,melee,ranged,skilling,tank",
};
for (const [h, want] of Object.entries(expect)) check(`${h} → ${want}`, roles(h) === want, roles(h));
check("resources are left alone", itemRoles(items["/items/cheese"]) === null);

const show = (h, f, levels) => marketShows(items["/items/" + h], f, itemNeeds(items["/items/" + h]), levels);
check("role Magic hides plate", !show("rainbow_plate_body", { role: "magic" }) && show("royal_fire_robe_top", { role: "magic" }));
check("role filter leaves cheese", show("cheese", { role: "magic", min: 50 }));
check("Lv 80–100 keeps the 95 robe, not the 65 plate", show("royal_fire_robe_top", { min: 80, max: 100 }) && !show("rainbow_plate_body", { min: 80, max: 100 }));
check("Lv max 90 hides the 95 robe", !show("royal_fire_robe_top", { max: 90 }));
check("Can wear: magic 94 can't, 95 can", !show("royal_fire_robe_top", { wearable: true }, { "/skills/magic": 94 }) && show("royal_fire_robe_top", { wearable: true }, { "/skills/magic": 95 }));
check("a ring needs no level: passes Lv 50–", show("ring_of_critical_strike", { min: 50 }));

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
