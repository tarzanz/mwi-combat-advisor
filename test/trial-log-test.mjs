// The guild trial log: which messages are kept, the skilling and combat summaries, batches, and
// the Pi's store.
// Usage: node test/trial-log-test.mjs

import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { BATTLE_EVERY_MS, SKILLING_EVERY_MS, dropSent, guildPart, makeTrialLog, noteTrialMessage, takeBatch, trialType, validTrialEntry } from "../src/trial-log.js";
import { openTrialsStore } from "../pi/trials-store.mjs";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};
const msg = (o) => JSON.stringify(o);

check("types: the trials' and init, not the rest", trialType(msg({ type: "guild_skilling_updated" })) === "guild_skilling_updated" && trialType(msg({ type: "init_character_data" })) === "init_character_data" && trialType(msg({ type: "items_updated" })) === null && trialType(msg({ type: "guild_chat_history_updated" })) === null && trialType(null) === null);

const init = { type: "init_character_data", character: { id: 5, name: "me", gameMode: "x" }, guild: { id: 1, currentTrialsData: "{}" }, guildCharacterMap: { 5: { signedUpSkillingLoadoutID: 11, signedUpCombatLoadoutID: 12 } }, guildChatHistory: [1, 2], characterLoadoutMap: { 11: { name: "Forage" }, 12: { name: "Magic" }, 13: { name: "Other" } }, characterItems: [1, 2, 3] };
const part = guildPart(init);
check("init: the guild fields, who you are and your signed-up loadouts only", part.guild.id === 1 && part.character.name === "me" && !part.guildChatHistory && !part.characterItems && Object.keys(part.signedUpLoadouts).join() === "11,12", JSON.stringify(part));
let log = makeTrialLog();
check("init without a guild: nothing", noteTrialMessage(log, msg({ type: "init_character_data", character: { id: 5 } }), 0) === false && log.entries.length === 0);
noteTrialMessage(log, msg(init), 0);
check("init with a guild: kept as guild_init", log.entries.length === 1 && log.entries[0].type === "guild_init");

log = makeTrialLog();
const sk = (tier, n) => msg({ type: "guild_skilling_updated", trialHrid: "/guild_skilling/foraging", tier, work: n });
noteTrialMessage(log, sk(1, 1), 0);
noteTrialMessage(log, sk(1, 2), 1000); // too soon
noteTrialMessage(log, sk(2, 3), 2000); // new tier: kept
noteTrialMessage(log, sk(2, 4), 2000 + SKILLING_EVERY_MS); // time: kept
noteTrialMessage(log, sk(2, 5), 2500 + SKILLING_EVERY_MS); // too soon, held
noteTrialMessage(log, msg({ type: "end_guild_skilling" }), 3000 + SKILLING_EVERY_MS);
const works = log.entries.filter((e) => e.type === "guild_skilling_updated").map((e) => JSON.parse(e.raw).work);
check("skilling: every few seconds, every new tier, and the last before the end", works.join() === "1,3,4,5" && log.entries.at(-1).type === "end_guild_skilling", works.join());

log = makeTrialLog();
noteTrialMessage(log, msg({ type: "new_guild_battle", tier: 1, players: [{ currentHitpoints: 100, maxHitpoints: 100, currentManapoints: 50, maxManapoints: 50 }], monsters: [{ currentHitpoints: 1000, maxHitpoints: 1000, currentManapoints: 0, maxManapoints: 0 }] }), 0);
const upd = (tier, pHP, mHP) => msg({ type: "guild_battle_updated", tier, pMap: { 0: { cHP: pHP, mHP: 100, cMP: 50, mMP: 50 } }, mMap: { 0: { cHP: mHP, mHP: 1000, cMP: 0, mMP: 0 } } });
noteTrialMessage(log, upd(1, 90, 900), 100); // b.at was 0 at new battle -> too soon
noteTrialMessage(log, upd(1, 80, 800), BATTLE_EVERY_MS + 10); // kept
noteTrialMessage(log, upd(1, 70, 700), BATTLE_EVERY_MS + 20); // too soon
noteTrialMessage(log, upd(1, 0, 650), BATTLE_EVERY_MS + 30); // someone fell: kept
noteTrialMessage(log, upd(2, 100, 2000), BATTLE_EVERY_MS + 40); // new tier: kept
noteTrialMessage(log, upd(2, 95, 1900), BATTLE_EVERY_MS + 50); // too soon, dirty
noteTrialMessage(log, msg({ type: "end_guild_battle" }), BATTLE_EVERY_MS + 60);
const hp = log.entries.filter((e) => e.type === "guild_battle_hp").map((e) => `${e.data.tier}:${e.data.p[0][0]}/${e.data.m[0][0]}${e.data.fell ? "!" : ""}${e.data.last ? "." : ""}`);
check("combat: an HP summary every few seconds, when someone falls, on a new tier and at the end", hp.join(" ") === "1:80/800 1:0/650! 2:100/2000 2:95/1900.", hp.join(" "));
check("combat: the start and end kept whole", log.entries[0].type === "new_guild_battle" && log.entries.at(-1).type === "end_guild_battle");

const big = makeTrialLog();
for (let i = 0; i < 10; i++) noteTrialMessage(big, msg({ type: "guild_updated", pad: "x".repeat(1000) }), i);
const batch = takeBatch(big, 100, 3500);
check("a batch: about the bytes asked, at least one", batch.length === 3, String(batch.length));
dropSent(big, batch);
check("sent entries go", big.entries.length === 7);
check("valid entries", validTrialEntry(batch[0]) && validTrialEntry(log.entries.find((e) => e.data)) && !validTrialEntry({ at: 1, type: "BAD" }) && !validTrialEntry({ at: 1, type: "x" }));

const dir = mkdtempSync(path.join(tmpdir(), "trials-"));
const store = openTrialsStore(dir);
const day = Date.UTC(2026, 11, 13, 12);
const r = store.add("713560", [{ at: day, type: "guild_updated", raw: "{}" }, { at: day + 86400000, type: "guild_battle_hp", data: { tier: 1 } }, { at: 1, type: "BAD", raw: "" }]);
const files = readdirSync(path.join(dir, "trials", "713560")).sort();
check("store: valid entries appended, a file a day", r.ok && r.accepted === 2 && files.join() === "2026-12-13.jsonl,2026-12-14.jsonl" && JSON.parse(readFileSync(path.join(dir, "trials", "713560", files[0]), "utf8")).type === "guild_updated", JSON.stringify(r) + files.join());
check("store: bad character or list refused", !store.add("../x", []).ok && !store.add("1", "no").ok);

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
