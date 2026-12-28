// 🍵 One tea setup for the jobs that get the same teas (src/queue-teas.js): which jobs those are, each
// weighed by its hours, a tie left as it is.
// Usage: node test/queue-teas-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fixtureCharacter } from "./fixture-character.js";
import { daily, evaluateAction, marketPricer, rankSkilling, skillingCharacter } from "../src/skilling.js";
import { jointTeas, teaGroups } from "../src/queue-teas.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const data = {};
for (const f of readdirSync(path.join(root, "engine/data"))) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(root, "engine/data", f), "utf8"));
let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

// ----- who shares teas -----
const skillOf = (job) => (job.actionHrid.startsWith("/actions/combat/") ? null : job.actionHrid.split("/")[2]);
const loadouts = { 1: { name: "All Skills", actionTypeHrid: "" }, 7: { name: "Cooking", actionTypeHrid: "/action_types/cooking" } };
const job = (name, characterLoadoutID = 0) => ({ actionHrid: `/actions/${name}`, characterLoadoutID });
const show = (groups) => groups.map((g) => `${g.key}=${g.jobs.map((j) => j.actionHrid.split("/").pop()).join("+")}`).join();
check("a loadout's jobs together, the running one not (its teas are in already)", show(teaGroups([job("cooking/donut", 7), job("cooking/cupcake", 7), job("cooking/gummy", 7)], loadouts, skillOf)) === "loadout:7=cupcake+gummy");
check("without a loadout of the skill the slots, the running job's too", show(teaGroups([job("cooking/donut", 1), job("cooking/cupcake")], loadouts, skillOf)) === "slots:cooking=donut+cupcake");
check("nothing waiting, or only fights: nothing", !teaGroups([job("cooking/donut")], loadouts, skillOf).length && !teaGroups([job("combat/fly"), job("combat/fly")], loadouts, skillOf).length);
check("a job about to be queued counts as one", show(teaGroups([job("milking/cow")], loadouts, skillOf, job("cooking/donut", 7))) === "loadout:7=donut");

// ----- the setup for them -----
const character = fixtureCharacter();
character.characterSkills.find((s) => s.skillHrid === "/skills/cooking").level = 90;
const price = (hrid) => (data.itemDetailMap[hrid]?.sellPrice || 1) * (data.itemDetailMap[hrid]?.categoryHrid === "/item_categories/food" ? 60 : 3);
const market = marketPricer((hrid) => ({ a: price(hrid), b: 0.95 * price(hrid) }), data, "ask");
const type = "/action_types/cooking";
const base = skillingCharacter(character, new Map(), data);
const withTeas = (teas, slots = 2) => ({ ...base, drinks: { ...base.drinks, [type]: teas }, slots: { ...base.slots, [type]: slots } });
const make = (name, count, gold) => {
    const action = data.actionDetailMap[`/actions/cooking/${name}`];
    return { action, count, gold, evaluate: (teas) => daily(evaluateAction(action, base, data, market, teas)) };
};
const refs = rankSkilling(withTeas([]), data, market, { skill: "cooking" }).refs[type];
check("(the skill's best is there to score with)", refs?.gold > 1 && refs.xp > 1, JSON.stringify(refs));
const solve = (jobs, teas = []) => jointTeas(jobs, { type, who: withTeas(teas), data, market, refs });
const gold = solve([make("donut", 1e5, 1)]);
const xp = solve([make("donut", 1e5, 0)]);
const key = (teas) => [...teas].sort().join();
check("a job for XP and one for gold want other teas", key(gold.teas) !== key(xp.teas) && gold.wrong, `${key(gold.teas)} / ${key(xp.teas)}`);
check("alone, what the list advises", key(gold.teas) === key(rankSkilling(withTeas([]), data, market, { skill: "cooking" }).available.find((e) => e.hrid === "/actions/cooking/donut").best.result.teas));
check("a long job outweighs a short one", key(solve([make("donut", 1e5, 0), make("cupcake", 5, 1)]).teas) === key(xp.teas) && key(solve([make("donut", 5, 0), make("cupcake", 1e5, 1)]).teas) === key(solve([make("cupcake", 1e5, 1)]).teas));
const right = solve([make("donut", 1e5, 1)], gold.teas);
check("the right teas already there: nothing to change", !right.wrong && Math.abs(right.goldPerDay) < 1e-6);
check("an endless job counts too", solve([make("donut", Infinity, 1)]).teas.length > 0);

console.log(failures ? `${failures} check(s) failed` : "All passed");
process.exit(failures ? 1 : 0);
