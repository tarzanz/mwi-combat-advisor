// The Task Board: a task's time, costs, sales, reward and balance; the cards paired with
// the tasks; a task token's worth; the zones a monster lives in; and a combat task judged.

import { readFileSync } from "node:fs";
import { actionTaskEstimate, fightOption, judgeMonsterTask, matchCards, monsterZones, randomTasks, taskRewards, taskShopping, taskTokenValue } from "../src/task-board.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));
const load = (name) => JSON.parse(readFileSync(new URL(`../engine/data/${name}.json`, import.meta.url)));
const data = {
    actionDetailMap: load("actionDetailMap"),
    itemDetailMap: load("itemDetailMap"),
    combatMonsterDetailMap: load("combatMonsterDetailMap"),
    openableLootDropMap: {},
    taskShopItemDetailMap: {
        "/task_shop_items/a": { hrid: "/task_shop_items/a", itemHrid: "/items/large_meteorite_cache", cost: { itemHrid: "/items/task_token", count: 30 } },
        "/task_shop_items/b": { hrid: "/task_shop_items/b", itemHrid: "/items/task_crystal", cost: { itemHrid: "/items/task_token", count: 50 } },
    },
    shopItemDetailMap: {
        "/shop_items/c": { itemHrid: "/items/cheese", costs: [{ itemHrid: "/items/coin", count: 10 }] },
    },
};

// A market: asks and bids per item; sell at the ask less 4%.
const book = { "/items/gobo_hide": { a: 100, b: 90 }, "/items/gobo_leather": { a: 300, b: 280 }, "/items/large_meteorite_cache": { a: 60000, b: 55000 }, "/items/task_crystal": { a: 50000, b: 40000 }, "/items/tailoring_tea": { a: 500, b: 400 } };
const market = {
    buy: (hrid) => (hrid === "/items/coin" ? 1 : book[hrid]?.a ?? null),
    sell: (hrid) => (book[hrid] ? { price: book[hrid].a * 0.96, ask: book[hrid].a, bid: book[hrid].b, source: "ask" } : { price: 0, source: "vendor", note: "unsellable" }),
};

// ----- tasks and rewards -----
const quest = (id, over) => ({ id, category: "/quest_category/random_task", status: "/quest_status/in_progress", currentCount: 0, ...over });
const leather = quest(7, { type: "/quest_type/action", actionHrid: "/actions/tailoring/gobo_leather", goalCount: 566, currentCount: 385, itemRewardsJSON: JSON.stringify([{ itemHrid: "/items/coin", count: 17454 }, { itemHrid: "/items/task_token", count: 6 }]) });
const stabby = quest(9, { type: "/quest_type/monster", monsterHrid: "/monsters/gobo_stabby", goalCount: 120, itemRewardsJSON: JSON.stringify([{ itemHrid: "/items/coin", count: 9000 }, { itemHrid: "/items/task_token", count: 4 }]) });
const tutorial = { id: 3, category: "/quest_category/tutorial", status: "/quest_status/in_progress" };
const claimed = quest(11, { status: "/quest_status/claimed", type: "/quest_type/action", actionHrid: "/actions/tailoring/gobo_leather", goalCount: 5 });
const tasks = randomTasks({ characterQuests: [leather, tutorial, stabby, claimed] });
check("the board's tasks, newest first, no tutorial or claimed", tasks.map((q) => q.id).join() === "9,7", tasks.map((q) => q.id).join());
const rewards = taskRewards(leather);
check("rewards: coins and tokens apart", rewards.coins === 17454 && rewards.tokens === 6 && !rewards.items.length, JSON.stringify(rewards));
check("rewards: bad JSON is no reward", taskRewards({ itemRewardsJSON: "{oops" }).coins === 0);

// ----- the cards -----
const cards = [
    { name: "Crafting - Birch Nature Staff", current: 0, goal: 8 },
    { name: "Tailoring - Gobo Leather", current: 385, goal: 566 },
    { name: "Defeat - Stabby Z5", current: 0, goal: 120 },
];
const matched = matchCards(cards, tasks, data);
check("cards paired by name and count (a task the state lacks gets none)", matched[0] === null && matched[1] === leather && matched[2] === stabby, matched.map((q) => q?.id).join());
const twins = [quest(21, { type: "/quest_type/action", actionHrid: "/actions/tailoring/gobo_leather", goalCount: 100, currentCount: 10 }), quest(20, { type: "/quest_type/action", actionHrid: "/actions/tailoring/gobo_leather", goalCount: 100, currentCount: 50 })];
const pairs = matchCards([{ name: "Tailoring - Gobo Leather", current: 50, goal: 100 }, { name: "Tailoring - Gobo Leather", current: 10, goal: 100 }], twins, data);
check("two of the same task: told apart by the progress", pairs[0].id === 20 && pairs[1].id === 21);

// ----- a token's worth -----
const token = taskTokenValue(data, market);
check("a token: the best coins a token buys in the Task Shop", token.itemHrid === "/items/large_meteorite_cache" && near(token.value, (60000 * 0.96) / 30), JSON.stringify(token));

// ----- a production task -----
const who = { levels: { "/skills/tailoring": 55 }, buffs: { "/action_types/tailoring": [] }, drinks: { "/action_types/tailoring": [] }, concentration: 1 };
const e = actionTaskEstimate(leather, who, data, market, { token });
const perHour = (3600 / 14) * (1 + 0.2); // 20 levels above 35: +20% efficiency
check("time: the actions left at the actions an hour", e.actions === 181 && near(e.hours, 181 / perHour), `${e.actions} ${e.hours}`);
check("materials at the ask", near(e.materialCost, 181 * 2 * 100), String(e.materialCost));
check("sales after the tax", near(e.sales, 181 * 300 * 0.96), String(e.sales));
check("net: sales + reward coins − cost", near(e.net, 181 * 300 * 0.96 + 17454 - 181 * 200), String(e.net));
check("with the tokens", near(e.netWithTokens, e.net + 6 * token.value));
const tea = actionTaskEstimate(leather, who, data, market, { token, teas: ["/items/tailoring_tea"] });
check("teas: bought for the hours the task takes", tea.teaCost > 0 && near(tea.teaCost, 500 * 12 * tea.hours), `${tea.teaCost} ${tea.hours}`);
check("a finished task has nothing left", actionTaskEstimate({ ...leather, currentCount: 566 }, who, data, market).actions === 0);

// ----- what the 🛒 buys -----
const none = () => 0;
const plain = taskShopping(e, [], who, data, none).lines.find((l) => l.hrid === "/items/gobo_hide");
check("🛒 without Artisan: the full recipe", plain.buy === 362, JSON.stringify(plain));
const artisan = actionTaskEstimate(leather, who, data, market, { teas: ["/items/artisan_tea"] });
const lucky = taskShopping(artisan, [], who, data, none).lines;
const hide = lucky.find((l) => l.hrid === "/items/gobo_hide");
const mean = 362 * (1 - artisan.artisan);
check("🛒 with Artisan: a margin above the mean, never above the full recipe", artisan.artisan > 0 && hide.buy > Math.ceil(mean) && hide.buy <= 362, `${artisan.artisan} ${mean} ${JSON.stringify(hide)}`);
const teaLine = lucky.find((l) => l.hrid === "/items/artisan_tea");
check("🛒 buys the teas too", teaLine?.tea && teaLine.buy === Math.ceil(artisan.hours * artisan.drinksPerHour), JSON.stringify(teaLine));
const queue = [
    { actionHrid: "/actions/tailoring/gobo_leather", hasMaxCount: true, maxCount: 100, currentCount: 0 },
    { actionHrid: "/actions/tailoring/gobo_leather", hasMaxCount: false },
];
const own = taskShopping(e, queue, who, data, () => 400).lines.find((l) => l.hrid === "/items/gobo_hide");
check("the task's own job in the queue isn't held back again", own.queued === 0 && own.buy === 0, JSON.stringify(own));
const donutTask = quest(30, { type: "/quest_type/action", actionHrid: "/actions/cooking/donut", goalCount: 50, itemRewardsJSON: "[]" });
const cook = { levels: { "/skills/cooking": 10 }, buffs: { "/action_types/cooking": [] }, drinks: { "/action_types/cooking": [] }, concentration: 1 };
const donuts = actionTaskEstimate(donutTask, cook, data, market);
const cupcakes = { actionHrid: "/actions/cooking/cupcake", hasMaxCount: true, maxCount: 30, currentCount: 10 };
const eggs = taskShopping(donuts, [cupcakes], cook, data, () => 40).lines.find((l) => l.hrid === "/items/egg");
check("another queued job's materials are held back", eggs.need === 50 && eggs.queued === 20 && eggs.buy === 30, JSON.stringify(eggs));

// ----- a combat task -----
const zones = monsterZones(data, "/monsters/gobo_stabby");
check("Stabby lives on Gobo Planet and alone in its own zone", zones.some((z) => z.zoneHrid === "/actions/combat/gobo_planet" && !z.alone) && zones.some((z) => z.zoneHrid === "/actions/combat/gobo_stabby" && z.alone), JSON.stringify(zones));
check("no dungeon among them", zones.every((z) => !/den|circus|sanctum|fort/.test(z.zoneHrid)));
const result = (kills, deaths, encounters) => ({ kills: { "/monsters/gobo_stabby": kills }, deaths, encounters, loot: 50000, cost: 10000, xpTotal: 1000 });
const planet = zones.find((z) => z.zoneHrid === "/actions/combat/gobo_planet");
const alone = zones.find((z) => z.zoneHrid === "/actions/combat/gobo_stabby");
const options = [
    fightOption(stabby, { id: "a", name: "Magic" }, planet, 0, result(40, 0, 120), { rewardCoins: 9000 }),
    fightOption(stabby, { id: "a", name: "Magic" }, alone, 0, result(200, 0, 200), { rewardCoins: 9000 }),
    fightOption(stabby, { id: "b", name: "Melee" }, alone, 0, result(150, 0.3, 150), { rewardCoins: 9000 }),
    fightOption(stabby, { id: "c", name: "Naked" }, alone, 1, result(0, 6, 6), { rewardCoins: 9000 }),
];
check("time from the kills of the task's monster", near(options[0].hours, 3) && near(options[1].hours, 0.6));
check("net: loot less food and drinks over the time, plus the reward", near(options[1].net, 40000 * 0.6 + 9000), String(options[1].net));
check("ratings: no deaths safe, a few risky, no kills hard", options[1].rating === "safe" && options[2].rating === "risky" && options[3].rating === "hard");
check("fights won: encounters lived through", near(options[2].winRate, 1 - 0.3 / 150) && options[3].winRate === 0, `${options[2].winRate} ${options[3].winRate}`);
const judged = judgeMonsterTask(options);
check("each loadout's best way: safest, then fastest", judged.setups.length === 3 && judged.setups[0].setupId === "a" && judged.setups[0].zone.zoneHrid === alone.zoneHrid && judged.setups[1].setupId === "b");
check("verdict: fight", judged.verdict === "fight" && judged.best.setupName === "Magic");
check("verdict: risky", judgeMonsterTask(options.slice(2)).verdict === "risky");
check("verdict: reroll", judgeMonsterTask(options.slice(3)).verdict === "reroll");
check("verdict: none without loadouts", judgeMonsterTask([]).verdict === "none");

console.log(failures ? `\n${failures} failed` : "\nAll passed");
process.exit(failures ? 1 : 0);
