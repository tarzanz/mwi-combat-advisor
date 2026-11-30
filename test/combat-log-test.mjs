// Fights in the Loot & XP Log: the start as the game shows it in any locale,
// loot at the market less food and drinks, XP, and both a day.

import { combatResult, combatSummary, normalStamp, startStamps } from "../src/combat-log.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

const t = new Date(2026, 10, 30, 17, 5, 43).getTime();
const stamps = startStamps(t);
check("the start in Swedish form (the phone)", stamps.includes("2026-11-30 17:05:43"), JSON.stringify(stamps));
check("…and in English form (Firefox on the computer)", stamps.includes("11/30/2026, 5:05:43 PM"), JSON.stringify(stamps));
check("a narrow no-break space before PM reads as a space", normalStamp("11/30/2026, 5:05:43 PM") === "11/30/2026, 5:05:43 PM");

const prices = { value: (hrid) => ({ "/items/cotton": 10, "/items/jungle_essence": 50 })[hrid] || 0, cost: (hrid) => ({ "/items/spaceberry_cake": 300, "/items/wisdom_coffee": 1000 })[hrid] || 0 };
const entry = { actionHrid: "/actions/combat/jungle_planet", drops: { "/items/coin::0": 6000, "/items/cotton::0": 100, "/items/jungle_essence::0": 20 }, xpGains: { "/skills/magic": 3000, "/skills/stamina": 1000 } };
const r = combatResult(entry, 2, prices, { "/items/spaceberry_cake": 10, "/items/wisdom_coffee": 12 });
check("loot: coins as they are, the rest at its price", r.lootValue === 6000 + 1000 + 1000 && r.loot[0].itemHrid === "/items/coin", JSON.stringify(r.loot));
check("food and drinks for the fight's hours", Math.abs(r.usedValue - (20 * 300 + 24 * 1000)) < 1e-9 && r.net === 8000 - 30000, String(r.usedValue));
check("XP by skill, a day at the pace", r.xpTotal === 4000 && r.xp.magic === 3000 && r.xpPerDay === 48000 && r.netPerDay === -22000 * 12, JSON.stringify(r));
const bare = combatResult(entry, 2, prices, null);
check("without the zone's analysis: loot only, said so", bare.used === null && bare.net === 8000);
const s = combatSummary([r, bare]);
check("the log's fights together", s.fights === 2 && s.hours === 4 && s.net === -22000 + 8000 && s.xpTotal === 8000 && s.xpPerDay === 48000 && s.uncounted === 1 && s.xp.magic === 6000, JSON.stringify(s));

console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
