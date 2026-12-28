// Guild trials: the work model against the first trial seen (2026-12-13), where to sign up, the
// live estimate, and the cheapest guild credits.
// Usage: node test/guild-trials-test.mjs

import { OLD_BASE_SUCCESS, cheapestCredits, cheapestFor, gearRate, gearUnits, guildPlan, planBuffs, scaleOf, trialGear, liveEstimate, liveRate, medianRate, memberFactors, memberRate, nextBuffCosts, runTrial, signupAdvice, skillingPoints, successChance, tierWork } from "../src/guild-trials.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// The four skilling trials of 2026-12-13: sign-up levels, work done, and how far each got.
const DAY = {
    foraging: { levels: [110, 105, 104, 104, 102, 102, 102, 96, 92, 84, 83, 76, 63, 62, 62], work: [77724, 73457, 44298, 50460, 39474, 41004, 40392, 30720, 36040, 19572, 22092, 13629, 6363, 5766, 4340], cleared: 8, progress: 0.0927, points: 904 },
    woodcutting: { levels: [88, 86, 80, 77, 77, 77, 76, 67, 50, 40], cleared: 4, progress: 0.6665, points: 533 },
    alchemy: { levels: [129, 84], cleared: 3, progress: 0.8442, points: 442 },
    crafting: { levels: [81, 68, 50, 50], cleared: 1, progress: 0.9735, points: 248 },
};

check("work a tier: 46 000 / 50 600 / 55 200 with 15", tierWork(1, 15) === 46000 && near(tierWork(2, 15), 50600, 1e-6) && near(tierWork(3, 15), 55200, 1e-6));
check("success before the patch: 82/76/68/…/20 % for Foraging 105 at Lv.100–180", [100, 110, 120, 130, 180].map((l) => Math.round(successChance(105, l, 0, OLD_BASE_SUCCESS) * 100)).join() === "82,76,68,60,20");
check("success since: 70 % at one's level, Challenge Success adds to it, 5 % at least", near(successChance(100, 100), 0.7, 1e-9) && near(successChance(107, 170, 0.291), 0.7 * (1 - 0.63 + 0.291), 1e-9) && successChance(50, 180) === 0.05);

// The three trials of 2026-12-27, the first after the patch: each member's level, gearUnits, Challenge
// Success, from their gear.
const AFTER = {
    foraging: { cleared: 8, progress: 0.7762, members: [[105,269.8,0.12],[112,370.6,0.177],[92,235.9,0.12],[106,331.4,0.177],[73,155.7,0.08],[103,267.8,0.134],[103,267.8,0.134],[103,267.8,0.134],[99,247.4,0.12],[107,409.4,0.291],[84,195.6,0.1],[84,176.7,0.08],[67,154.2,0.1],[66,104.7,0.03],[53,85.4,0.03]] },
    milking: { cleared: 6, progress: 0.6, members: [[65,142.3,0.08],[93,257.7,0.128],[92,241.7,0.122],[88,233,0.122],[91,235.6,0.122],[85,197.9,0.1],[83,193.3,0.1],[80,186.4,0.1],[75,155.4,0.08],[76,157.5,0.08],[78,161.6,0.08],[80,181.3,0.1],[72,137.3,0.06],[61,116.3,0.06],[47,70,0.02],[68,101.3,0.02]] },
    woodcutting: { cleared: 4, progress: 0.1399, members: [[89,211,0.1],[89,204.8,0.1],[91,209.4,0.1],[87,201.9,0.102],[74,155.7,0.08],[70,90.6,0]] },
};
const workTo = (cleared, progress, n) => Array.from({ length: cleared }, (_, i) => tierWork(i + 1, n)).reduce((a, b) => a + b, 0) + progress * tierWork(cleared + 1, n);
for (const [name, t] of Object.entries(AFTER)) {
    const n = t.members.length;
    const run = runTrial(t.members.map(([level, units, success]) => ({ level, rate: scaleOf(name) * units, success })));
    const off = workTo(run.cleared, run.progress, n) / workTo(t.cleared, t.progress, n) - 1;
    check(`2026-12-27 ${name}: the work within 5 % from gear alone, one scale for every skill`, Math.abs(off) <= 0.05, `${(100 * off).toFixed(1)} %`);
}
check("points as the guild got them", [[8, 0.0927, 904], [4, 0.6665, 533], [3, 0.8442, 442], [1, 0.9735, 248]].every(([c, p, pts]) => Math.floor(skillingPoints(c, p)) === pts));
for (const [name, t] of Object.entries(DAY)) {
    const run = runTrial(t.levels.map((level) => ({ level, rate: medianRate(level) })));
    check(`median members: ${name} within ~1 tier of what it got`, Math.abs(run.cleared + run.progress - (t.cleared + t.progress)) <= 1.05 && Math.abs(run.points - t.points) <= 110, `${run.cleared}+${run.progress.toFixed(2)} (${Math.round(run.points)}) vs ${t.cleared}+${t.progress} (${t.points})`);
}
const ids = DAY.foraging.levels.map((_, i) => "m" + i);
const levels = Object.fromEntries(ids.map((id, i) => [id, DAY.foraging.levels[i]]));
const stats = ids.map((id, i) => ({ characterId: id, trialHrid: "/guild_skilling/foraging", workDone: DAY.foraging.work[i] }));
const factors = memberFactors(stats, levels);
const f = (i) => factors["m" + i]["/guild_skilling/foraging"];
check("factors: the two well-geared ones well above the median, the low ones about it", f(0) > 1.3 && f(1) > 1.4 && f(4) > 0.8 && f(4) < 1.3, ids.map((_, i) => f(i).toFixed(2)).join(" "));
const withFactors = runTrial(ids.map((id, i) => ({ level: DAY.foraging.levels[i], rate: memberRate(DAY.foraging.levels[i], f(i)) })));
check("with their factors: Foraging close to what it got", Math.abs(withFactors.cleared + withFactors.progress - 8.09) <= 0.6, `${withFactors.cleared}+${withFactors.progress.toFixed(2)}`);

// Where to sign up: a strong forager adds most where few are, as long as the tiers suit their level.
const trials = [
    { hrid: "/guild_skilling/foraging", skill: "foraging", cap: 20, members: DAY.foraging.levels.slice(2).map((level, i) => ({ id: "f" + i, level, rate: medianRate(level) })) },
    { hrid: "/guild_skilling/alchemy", skill: "alchemy", cap: 20, members: [{ id: "a1", level: 129, rate: medianRate(129) }] },
    { hrid: "/guild_skilling/crafting", skill: "crafting", cap: 4, members: [50, 50, 68, 81].map((level, i) => ({ id: "c" + i, level, rate: medianRate(level) })) },
];
const advice = signupAdvice(trials, { id: "me", rates: { foraging: { level: 105, rate: 45.7 }, alchemy: { level: 95, rate: medianRate(95) } } });
check("advice: sorted by gain, no rate means no number, a full trial is flagged", advice[0].gain >= advice[1].gain && advice.find((a) => a.skill === "crafting").gain === null && advice.find((a) => a.skill === "crafting").full === true, JSON.stringify(advice.map((a) => [a.skill, a.gain && Math.round(a.gain)])));
// A big trial's last tiers are hard for everyone: one more member moves its end a little; a trial of one
// gets a lot more from a second member, even a lower one.
const gainOf = (skill) => advice.find((a) => a.skill === skill).gain;
check("advice: one more in a big trial adds little, a second member in a trial of one a lot", gainOf("foraging") > 10 && gainOf("alchemy") > gainOf("foraging"), JSON.stringify(advice.map((a) => [a.skill, a.gain && Math.round(a.gain)])));
const inIt = signupAdvice([{ ...trials[0], members: [...trials[0].members, { id: "me", level: 105, rate: 45.7 }] }], { id: "me", rates: { foraging: { level: 105, rate: 45.7 } } });
check("advice: the trial you are in counts you once", inIt[0].mine && Math.round(inIt[0].gain) === Math.round(gainOf("foraging")));

check("live rate: your work a second (149, 37 % double, 4.54 s)", near(liveRate({ progressPerAction: 149, doubleProgressChance: 0.3682, actionTimeMs: 4543 }), 44.87, 0.05));
const members = DAY.foraging.levels.map((level) => ({ level, rate: medianRate(level) }));
const samples = [{ at: 0, tier: 3, work: 10000 }, { at: 60000, tier: 3, work: 25000 }];
const live = liveEstimate(samples, members, 2000, 15);
check("live: the tier's end at the pace seen, and where the time left gets to", near(live.pace, 250, 1e-6) && near(live.eta, (55200 - 25000) / 250, 1e-6) && live.end.cleared >= 3, JSON.stringify({ eta: live.eta, end: live.end }));

// Credits: per colour, the cheapest to buy and from what you hold.
const items = {
    "/items/a": { hrid: "/items/a", guildCreditConversions: [{ creditItemHrid: "/items/green_guild_credit", itemCount: 10, creditCount: 5 }] },
    "/items/b": { hrid: "/items/b", guildCreditConversions: [{ creditItemHrid: "/items/green_guild_credit", itemCount: 1, creditCount: 2 }] },
    "/items/c": { hrid: "/items/c", guildCreditConversions: [{ creditItemHrid: "/items/blue_guild_credit", itemCount: 1, creditCount: 1 }] },
};
const prices = { ask: (h) => ({ "/items/a": 100, "/items/b": 300, "/items/c": 50 })[h], sell: (h) => ({ "/items/a": 80, "/items/b": 250, "/items/c": 40 })[h] };
const cheap = cheapestCredits(items, prices, new Map([["/items/b", 3]]));
check("credits: cheapest to buy first (a: 200 a credit, b: 150)", cheap["/items/green_guild_credit"].get.map((o) => o.hrid).join() === "/items/b,/items/a" && cheap["/items/green_guild_credit"].get[0].perCredit === 150 && cheap["/items/green_guild_credit"].get[0].route === "buy");
// Made by you when that is cheaper (time counted): a at 60 a unit → 120 a credit beats b's 150; c's making dearer than its ask.
const made = cheapestCredits(items, { ...prices, make: (h) => ({ "/items/a": { unitCost: 60, cash: 20, hours: 0.01 }, "/items/c": { unitCost: 70, cash: 70, hours: 0 } })[h] || null }, new Map());
const green = made["/items/green_guild_credit"].get;
check("credits: make or buy, whichever is cheaper", green[0].hrid === "/items/a" && green[0].route === "make" && green[0].perCredit === 120 && green[0].buyPerCredit === 200 && green[0].make.cashPerCredit === 40 && made["/items/blue_guild_credit"].get[0].route === "buy", JSON.stringify(green));
const onlyMade = cheapestCredits({ x: { hrid: "/items/x", guildCreditConversions: [{ creditItemHrid: "/items/red_guild_credit", itemCount: 1, creditCount: 1 }] } }, { ask: () => null, sell: () => 0, make: () => ({ unitCost: 5, cash: 5, hours: 0 }) });
check("credits: an item nobody sells but you can make", onlyMade["/items/red_guild_credit"].get[0]?.route === "make");
check("credits: what you hold, at what selling it would bring", cheap["/items/green_guild_credit"].held[0].hrid === "/items/b" && cheap["/items/green_guild_credit"].held[0].credits === 6 && cheap["/items/green_guild_credit"].held[0].perCredit === 125);
const buffs = { "/guild_buffs/x": { hrid: "/guild_buffs/x", shrineHrid: "/guild_shrines/s", levelCosts: { 1: { guildTokenCost: 400, creditCosts: [{ itemHrid: "/items/green_guild_credit", count: 100 }, { itemHrid: "/items/blue_guild_credit", count: 10 }] } } }, "/guild_buffs/y": { hrid: "/guild_buffs/y", shrineHrid: "/guild_shrines/none", levelCosts: { 1: { guildTokenCost: 1, creditCosts: [] } } } };
const next = nextBuffCosts(buffs, {}, { "/guild_shrines/s": 1 }, cheap, new Map([["/items/green_guild_credit", 40]]));
check("buffs: only what the guild's shrines allow; credits you lack at the cheapest rate", next.length === 1 && next[0].tokens === 400 && next[0].coins === 27 * 300 + 3 * 250 + 10 * 50, JSON.stringify(next.map((b) => b.coins)));
// (the 3 b you hold at what they sell for, 250, the rest at the ask, 300)
// Items come whole (2026-12-13: 200 red credits "≈780k" at the charm's rate, but a charm gives 1 600 and costs 6.25M).
const red = [
    { hrid: "/items/charm", itemCount: 1, creditCount: 1600, perCredit: 3906, route: "buy" },
    { hrid: "/items/vest", itemCount: 1, creditCount: 5, perCredit: 3872 * 1.2, route: "buy" },
];
const small = cheapestFor(red, 200);
check("whole items: 200 red credits from 40 vests, not a whole charm", small.parts.length === 1 && small.parts[0].way.hrid === "/items/vest" && small.parts[0].units === 40 && near(small.coins, 40 * 5 * 3872 * 1.2, 1e-6), JSON.stringify(small));
const big = cheapestFor(red, 1700);
check("whole items: 1 700 from a charm and 20 vests for the rest", big.parts.map((p) => `${p.way.hrid}×${p.units}`).join() === "/items/charm×1,/items/vest×20" && big.credits === 1700, JSON.stringify(big.parts.map((p) => [p.way.hrid, p.units])));
// What you hold already counts at what selling it brings: bought for the plan, it stays in the plan.
const heldVests = cheapestFor([red[0], { ...red[1], perCredit: 5000, have: 40, sellUnit: 1000 }], 200);
check("held items: the 40 vests you hold beat a dearer-now alternative", heldVests.parts[0].way.hrid === "/items/vest" && heldVests.coins === 40 * 1000, JSON.stringify(heldVests.parts.map((p) => [p.way.hrid, p.units, p.coins])));
const plan = planBuffs({ "/guild_buffs/x": 1 }, buffs, {}, cheap, new Map([["/items/green_guild_credit", 40], ["/items/guild_token", 1598]]));
check("plan: tokens held, a colour's credits less what you hold, whole items", plan.tokens === 400 && plan.tokensHeld === 1598 && plan.colours.find((c) => c.hrid === "/items/green_guild_credit").missing === 60 && plan.coins === 27 * 300 + 3 * 250 + 10 * 50, JSON.stringify(plan));

// The guild's plan: a strong alchemist sitting in a crowded foraging trial moves to the empty alchemy one.
const gTrials = [{ hrid: "/guild_skilling/foraging", skill: "foraging", cap: 20 }, { hrid: "/guild_skilling/alchemy", skill: "alchemy", cap: 20 }];
const forager = (i) => ({ id: "f" + i, name: "F" + i, at: "/guild_skilling/foraging", rates: { foraging: { level: 100, rate: medianRate(100) } } });
const people = [...Array.from({ length: 10 }, (_, i) => forager(i)), { id: "x", name: "Alch", at: "/guild_skilling/foraging", rates: { foraging: { level: 70, rate: medianRate(70) }, alchemy: { level: 120, rate: medianRate(120) } } }, { id: "fixed", name: "Fixed", at: "/guild_skilling/alchemy", fixed: true, level: 90, rate: medianRate(90) }];
const gplan = guildPlan(gTrials, people);
check("guild plan: the alchemist moves to alchemy, the guild gains, the fixed one stays", gplan.moves.length >= 1 && gplan.moves[0].name === "Alch" && gplan.moves[0].to === "/guild_skilling/alchemy" && gplan.gain > 0 && !gplan.moves.some((m) => m.name === "Fixed"), JSON.stringify(gplan));
check("guild plan: totals add up", Math.abs(gplan.after - Object.values(gplan.totals).reduce((a, b) => a + b, 0)) < 1e-6 && Math.abs(gplan.after - gplan.before - gplan.gain) < 1e-6);

// Gear (2026-12-20): tarzwall's Foraging as the game sent it – work an action 149 at Lv.105
// (efficiency 0.4214: the clothes' 0.3614 and Garden 4's 6 %), 4.543 s an action (speed 1.048).
const gearData = {
    enhancementLevelTotalBonusMultiplierTable: [0, 1, 2.1, 3.3, 4.6, 6, 7.5, 9.1, 10.8],
    itemDetailMap: {
        "/items/shears": { equipmentDetail: { noncombatStats: { foragingSpeed: 0.6 }, noncombatEnhancementBonuses: { foragingSpeed: 0.068 } } },
        "/items/top": { equipmentDetail: { noncombatStats: { foragingEfficiency: 0.1 }, noncombatEnhancementBonuses: { foragingEfficiency: 0.007 } } },
        "/items/neck": { equipmentDetail: { noncombatStats: { skillingSpeed: 0.04 } } },
        "/items/sword": { equipmentDetail: { combatStats: { stabDamage: 0.5 } } },
    },
    houseRoomDetailMap: { "/house_rooms/garden": { usableInActionTypeMap: { "/action_types/foraging": true }, actionBuffs: [{ typeHrid: "/buff_types/efficiency", flatBoost: 0.015, flatBoostLevelBonus: 0.015 }] } },
};
const g = trialGear({ foraging_tool: { hrid: "/items/shears", enhancementLevel: 6 }, body: { hrid: "/items/top", enhancementLevel: 8 }, neck: { hrid: "/items/neck" }, main_hand: { hrid: "/items/sword" } }, { "/house_rooms/garden": 4, "/house_rooms/forge": 3 }, "foraging", gearData);
check("trial gear: tool speed + enhancement, clothes' efficiency, the house room's 1.5 % a level, nothing from combat gear", near(g.speed, 0.6 + 0.068 * 7.5 + 0.04, 1e-9) && near(g.efficiency, 0.1 + 0.007 * 10.8 + 0.06, 1e-9), JSON.stringify(g));
check("trial gear: another skill gets none of it but the necklace", JSON.stringify(trialGear({ foraging_tool: { hrid: "/items/shears", enhancementLevel: 6 }, neck: { hrid: "/items/neck" } }, { "/house_rooms/garden": 4 }, "woodcutting", gearData)) === JSON.stringify({ efficiency: 0, speed: 0.04, success: 0, double: 0 }));
// Double progress: his gathering gear, the community's buff at level 20 and the first achievement tier, 0.3682 as the game sent it.
const gatherData = {
    ...gearData,
    itemDetailMap: { "/items/ring": { equipmentDetail: { noncombatStats: { gatheringQuantity: 0.0532 } } } },
    achievementDetailMap: { a: { hrid: "/achievements/a", tierHrid: "/achievement_tiers/beginner" }, b: { hrid: "/achievements/b", tierHrid: "/achievement_tiers/beginner" } },
    achievementTierDetailMap: { x: { hrid: "/achievement_tiers/beginner", buff: { typeHrid: "/buff_types/gathering", flatBoost: 0.02 }, usableInActionTypeMap: { "/action_types/foraging": true } } },
};
const doubleOf = (skill, done) => trialGear({ ring: { hrid: "/items/ring" } }, {}, skill, gatherData, [], { achievements: Object.fromEntries(done.map((x) => ["/achievements/" + x, true])), buffs: skill === "foraging" ? [{ typeHrid: "/buff_types/gathering", flatBoost: 0.295 }, { typeHrid: "/buff_types/wisdom", flatBoost: 0.3 }] : [] }).double;
check("trial gear: double progress 0.3682 for tarzwall's Foraging; a tier not all done gives nothing, nor does gathering in Alchemy", near(doubleOf("foraging", ["a", "b"]), 0.3682, 1e-9) && near(doubleOf("foraging", ["a"]), 0.3482, 1e-9) && doubleOf("alchemy", ["a", "b"]) === 0);
check("gear pace: tarzwall's Foraging (Lv.105, eff 0.4214, speed 1.048) ≈ 149 × 1.3682 / 4.543 s", near(gearRate(105, { efficiency: 0.4214, speed: 1.048, double: 0.3682 }, scaleOf("foraging")) / ((149 * 1.3682) / 4.543), 1, 0.06));
check("scale: one for every skill but Enhancing", scaleOf("foraging") === scaleOf("alchemy") && scaleOf("enhancing") > scaleOf("foraging"));

// Factors from a trial whose members' gear is known: a party at a true 0.15 (one member 1.3× their gear)
// against a base of 0.13 – each factor 0.15/0.13, the strong one's 1.3× that; and by the old chance as by the new.
const gMembers = [100, 95, 90, 85, 80].map((level, i) => ({ id: "g" + i, level, units: gearUnits(level, { efficiency: 0.1 * i, speed: 0.5 + 0.1 * i }), boost: i === 2 ? 1.3 : 1 }));
const gRun = runTrial(gMembers.map((m) => ({ level: m.level, rate: 0.15 * m.units * m.boost })));
const gTimeline = [0, ...gRun.tierEnds, 3600];
const gStats = gMembers.map((m) => {
    let w = 0;
    for (let i = 0; i + 1 < gTimeline.length; i++) w += 0.15 * m.units * m.boost * successChance(m.level, 100 + 10 * i) * (gTimeline[i + 1] - gTimeline[i]);
    return { characterId: m.id, trialHrid: "/guild_skilling/alchemy", workDone: w };
});
const gF = memberFactors(gStats, Object.fromEntries(gMembers.map((m) => [m.id, m.level])), { parties: { "/guild_skilling/alchemy": { cleared: gRun.cleared, progress: gRun.progress } }, rateOf: (id) => 0.13 * gMembers.find((m) => m.id === id).units });
const gf = gMembers.map((m) => gF[m.id]["/guild_skilling/alchemy"]);
check("factors from gear: how much faster than their gear each one worked", gf.every((f, i) => near(f, (0.15 / 0.13) * (i === 2 ? 1.3 : 1), 0.01)), gf.map((f) => f.toFixed(3)).join(" "));
const back = runTrial(gMembers.map((m, i) => ({ level: m.level, rate: 0.13 * m.units * gf[i] })));
check("factors from gear: base × factor climbs as far as the trial did", near(back.cleared + back.progress, gRun.cleared + gRun.progress, 0.02), `${back.cleared}+${back.progress.toFixed(3)} vs ${gRun.cleared}+${gRun.progress.toFixed(3)}`);

console.log(failures ? `${failures} FAILED` : "guild trials: all passed");
process.exit(failures ? 1 : 0);
