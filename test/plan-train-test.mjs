// 🚂 counts (src/plan-train.js): gathering and production counted with your
// gathering bonuses and Gourmet, about nine times in ten enough.
// Usage: node test/plan-train-test.mjs
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { buildTrain, gatherCount, makeCount } from "../src/plan-train.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dataDir = path.join(root, "engine/data");
const data = {};
for (const f of readdirSync(dataDir)) data[f.replace(".json", "")] = JSON.parse(readFileSync(path.join(dataDir, f), "utf8"));

let failures = 0;
const check = (name, ok, detail = "") => {
    console.log((ok ? "PASS " : "FAIL ") + name + (detail ? " — " + detail : ""));
    if (!ok) failures++;
};

check("makeCount without Gourmet: one item an action", makeCount(574, 1, 0) === 574);
const g = makeCount(574, 1, 0.12);
check("makeCount with 12 % Gourmet: ~513 plus a margin, well under 574", g >= 513 && g <= 530, `${g}`);
check("makeCount: nothing needed, nothing made", makeCount(0, 1, 0.12) === 0);
check("makeCount with Gourmet above 1: the whole part is sure", makeCount(100, 1, 1) === 50);

// Artisan Tea ×574 (Brewing 68: 2 Emp Tea Leaf, 2 Mooberry, 1 Crimson Milk), Mooberry gathered (1–8 a drop, 4.5 on average).
const goals = [{ kind: "item", hrid: "/items/artisan_tea", target: 574 }];
const policies = new Map([["/items/artisan_tea", "chain"]]);
const skills = { "/skills/brewing": 79, "/skills/foraging": 105 };
const owned = new Map([["/items/mooberry", 271]]);
const plain = buildTrain({ goals, policies }, data, { owned, skills });
const yields = (action) => (action.type === "/action_types/brewing" ? { quantity: 0.12, keep: 1 } : { quantity: 0.465, keep: 1 });
const yours = buildTrain({ goals, policies }, data, { owned, skills, yields });
const brew = (t) => t.stops.find((s) => s.itemHrid === "/items/artisan_tea");
const moo = (t) => t.gather.find((s) => s.itemHrid === "/items/mooberry");
check("without yields: 574 brews and Mooberry for 1,148 – 271 = 877", brew(plain).count === 574 && moo(plain).need === 877, `${brew(plain).count} ${moo(plain).need}`);
check("with Gourmet: ~513 brews, Mooberry for ~1,030 – 271", brew(yours).count < 535 && moo(yours).need === 2 * brew(yours).count - 271, `${brew(yours).count} ${moo(yours).need}`);
const perAction = 4.5 * 1.465;
check("Mooberry gathered at your 6.59 a drop: about need / 6.59 actions, not need / 4.5", moo(yours).count <= Math.ceil(moo(yours).need / perAction) + 10 && moo(yours).count < moo(plain).count * 0.65, `${moo(yours).count} vs ${moo(plain).count}`);
check("gatherCount unchanged for the plain mean", gatherCount(877, { mean: 4.5, variance: 5.25 }) >= 195);

console.log(failures ? `\n${failures} failed` : "\nall passed");
process.exit(failures ? 1 : 0);
