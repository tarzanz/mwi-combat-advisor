// Whole Labyrinth runs, simulated on your Pi when you ask (pi/labyrinth-sim.mjs runs
// labyrinth-run.js): this sends what the simulation starts from – every skill's level and
// buffs, the combat rooms' win curves of your last "Check the rooms", the supplies, the
// shop's upgrades, your tokens and the game's automation settings – and reads the result back.
// The last result is kept in the browser per character, so the tab shows it after a reload.

import { getClientData } from "./game-data.js";
import { state } from "./game-state.js";
import { slottedCrate } from "./labyrinth.js";
import { lastLabyrinthCheck } from "./labyrinth-marks.js";
import { PATIENCE, SKILLS, TIERS } from "./labyrinth-run.js";
import { skillLoadoutPick, skillingWhoWith } from "./labyrinth-skill-loadouts.js";
import { combatLevelOf, crateLevelBoosts, skipRule } from "./labyrinth-skip.js";
import { onPiSync, piConfig, piStatus } from "./pi-sync.js";
import { scriptVersion } from "./version-tag.js";

const KEPT_KEY = "mwia-laby-run";
const POLL_MS = 4000;
const POLLS = 90;
const INVENTORY = "/item_locations/inventory";
const TOKEN = "/items/labyrinth_token";
// The game's data about the Labyrinth sent along (for the Pi's log of what the game holds), at most this big.
const GAME_DATA_CHARS = 150 * 1000;

const r = { result: null, status: null, error: "", asked: 0, polls: 0, sending: null, reading: null, prepare: null, improve: null, listeners: new Set() };

const characterId = () => state.character?.character?.id ?? null;
function kept() {
    try {
        return JSON.parse(localStorage.getItem(KEPT_KEY) || "{}");
    } catch {
        return {};
    }
}
function keep(result) {
    const id = characterId();
    if (id === null) return;
    try {
        localStorage.setItem(KEPT_KEY, JSON.stringify({ ...kept(), [id]: result }));
    } catch {
        // storage full or blocked: read from the Pi again
    }
}

export const onRunsChange = (listener) => r.listeners.add(listener);
const notify = () => r.listeners.forEach((listener) => listener());

// prepare(): loads the game's data; improve(): the last "What should I improve?" (the Pi's nightly or one here).
export function startLabyrinthRuns({ prepare = async () => {}, improve = () => null } = {}) {
    r.prepare = prepare;
    r.improve = improve;
    // Another device's result, after each sync with the Pi.
    onPiSync(() => {
        if (piStatus().labyrinth?.sim && characterId() !== null && !r.asked) readRuns();
    });
}

function held(name) {
    let count = 0;
    for (const item of state.items.values()) if (item.itemHrid === name && item.itemLocationHrid === INVENTORY) count += item.count || 0;
    return count;
}

// The Labyrinth tokens you hold.
export const heldTokens = () => held(TOKEN);

// The tier of a supply you hold the most of (null: none).
export function heldTier(kind) {
    let best = null;
    for (const tier of TIERS) {
        const count = held(`/items/${tier}_${kind}`);
        if (count > 0 && (!best || count >= best.count)) best = { tier, count };
    }
    return best?.tier || null;
}

// The automation's skip levels as set in the game, as the highest room level it tries per room type
// ("skill:milking", "monster:cyclops"): the game skips a room when its level is above your effective
// level (yours plus the crates' level boosts) by the value set or more. A type with nothing set is left out (tries all).
export function skipLimits(character, data, teaCrate, monsters) {
    const setting = character?.characterSetting || {};
    const lab = state.labyrinth;
    const tea = teaCrate ? `/items/${teaCrate}_tea_crate` : null;
    const coffeeTier = lab?.isActive && lab.coffeeCrateItemHrid ? null : slottedCrate(character, "coffee");
    const coffee = lab?.isActive && lab.coffeeCrateItemHrid ? lab.coffeeCrateItemHrid : coffeeTier ? `/items/${coffeeTier}_coffee_crate` : null;
    const boosts = crateLevelBoosts([tea && data?.labyrinthCrateDetailMap?.[tea], coffee && data?.labyrinthCrateDetailMap?.[coffee]]);
    const camel = (name) => name.split("_").map((w) => w[0].toUpperCase() + w.slice(1)).join("");
    const level = (skill) => (character?.characterSkills || []).find((x) => x.skillHrid === `/skills/${skill}`)?.level || 1;
    const out = {};
    const put = (key, name, mine) => {
        const n = Number(setting[`labyrinthSkip${camel(name)}`]);
        if (Number.isFinite(n)) out[key] = mine + n - 1;
    };
    for (const skill of SKILLS) put(`skill:${skill}`, skill, level(skill) + (boosts[skill] || 0));
    const combat = combatLevelOf(character, boosts);
    for (const hrid of monsters) {
        const name = hrid.split("/").pop();
        put(`monster:${name}`, name, combat);
    }
    return out;
}

// One level up of each of the shop's combat upgrades as "What should I improve?" measured it:
// { damage: { from, levels (averaged), perMonster: { cyclops: room levels, … } } }.
export function combatShopGains(improve) {
    const out = {};
    for (const c of improve?.candidates || []) {
        if (c.kind !== "shop" || !c.shopKey || c.to !== c.from + 1) continue;
        const perMonster = {};
        for (const m of c.perMonster || []) perMonster[m.hrid.split("/").pop()] = Math.round(100 * m.levels) / 100;
        out[c.shopKey] = { from: c.from, levels: Math.round(100 * c.levels) / 100, perMonster };
    }
    return out;
}

// What the simulation runs with: the game's own Labyrinth settings (the automation, the
// torches and shrouds chosen, the tea crate), and from the tab how many lost tries you give a
// room by hand.
export function runSetup(settings, character = state.character) {
    const info = character?.characterInfo || {};
    const game = character?.characterSetting || {};
    const whole = (value, fallback, min, max) => (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) ? fallback : Math.max(min, Math.min(max, Math.round(Number(value)))));
    const tier = (hrid, kind) => TIERS.find((t) => hrid === `/items/${t}_${kind}`) || heldTier(kind) || "basic";
    const autoFloors = whole(game.labyrinthFullAutoFloor, Number(info.labyrinthFullAutoLevel) || 0, 0, 99);
    return {
        autoFloors,
        rushFloors: Math.min(autoFloors, whole(game.labyrinthRushForExitFloor, 0, 0, 99)),
        maxAttempts: whole(game.labyrinthMaxAttemptsPerRoom, 1, 1, 99),
        shroudWhenStuck: game.labyrinthShroudAutoUse === undefined ? true : game.labyrinthShroudAutoUse === "when_stuck",
        patience: whole(settings.labyPatience, PATIENCE, 1, 99),
        torchTier: tier(game.labyrinthTorchHrid, "torch"),
        shroudTier: tier(game.labyrinthShroudHrid, "shroud"),
        // The run's tea crate while you are in one, else the one chosen for the next.
        teaCrate: state.labyrinth?.isActive && state.labyrinth.teaCrateItemHrid ? TIERS.find((t) => state.labyrinth.teaCrateItemHrid === `/items/${t}_tea_crate`) || null : slottedCrate(character, "tea"),
    };
}

// What the Pi simulates from (null with why when something is missing).
export function runRequest(settings) {
    const data = getClientData();
    const character = state.character;
    if (!character || !data) return { error: "the game's data isn't loaded yet" };
    const check = lastLabyrinthCheck();
    if (!check?.monsters?.length) return { error: "tap Check the rooms first – the combat rooms' chances come from it" };
    const setup = runSetup(settings, character);
    const skills = {};
    const xp = {};
    for (const skill of SKILLS) {
        // With the best of your loadouts for the skill, as the skip levels and the automation's marks have it.
        const who = skillingWhoWith(character, data, skill, null, skillLoadoutPick(character, data, skill, null).best.id);
        skills[skill] = { level: who.level, buffs: who.buffs, shop: who.shop };
        xp[skill] = (character.characterSkills || []).find((s) => s.skillHrid === `/skills/${skill}`)?.experience ?? null;
    }
    const shop = {};
    for (const [k, v] of Object.entries(character.characterInfo || {})) if (/^labyrinth/.test(k) && Number.isFinite(v)) shop[k.slice(9)] = v;
    // What the game's data says about the Labyrinth besides the crates (the shop, the rooms): kept on the Pi with the request.
    const game = {};
    let size = 0;
    for (const [k, v] of Object.entries(data)) {
        if (!/labyrinth/i.test(k) || k === "labyrinthCrateDetailMap") continue;
        const chars = JSON.stringify(v ?? null).length;
        if (size + chars > GAME_DATA_CHARS) continue;
        size += chars;
        game[k] = v;
    }
    return {
        request: {
            character: { id: characterId(), name: character.character?.name || null },
            at: Date.now(),
            version: scriptVersion(),
            skills,
            xp,
            levelXp: data.levelExperienceTable || null,
            teaCrates: Object.fromEntries(TIERS.map((t) => [t, data.labyrinthCrateDetailMap?.[`/items/${t}_tea_crate`] || []])),
            teaCrate: setup.teaCrate,
            combat: { checkedAt: check.at, monsters: check.monsters.map((m) => ({ hrid: m.hrid, setupName: m.setupName, curve: m.curve })) },
            supplies: { torchTier: setup.torchTier, shroudTier: setup.shroudTier },
            shop,
            tokens: held(TOKEN),
            options: { autoFloors: setup.autoFloors, rushFloors: setup.rushFloors, maxAttempts: setup.maxAttempts, shroudWhenStuck: setup.shroudWhenStuck, patience: setup.patience },
            skip: skipLimits(character, data, setup.teaCrate, check.monsters.map((m) => m.hrid)),
            rule: (({ target, tries }) => ({ target, tries }))(skipRule(settings)),
            combatShop: combatShopGains(r.improve?.()),
            game,
        },
    };
}

// What the tab shows: the result (the Pi's, else the one kept), and how things stand.
export function runsState() {
    const id = characterId();
    const result = r.result || (id === null ? null : kept()[id]) || null;
    return { linked: !!piConfig(), simulates: !!piStatus().labyrinth?.sim, checked: !!lastLabyrinthCheck()?.monsters?.length, result, status: r.status, error: r.error, waiting: r.asked > 0 };
}

// Asks the Pi to simulate now; the result is read until it is the one asked for.
export function askRuns(settings) {
    const config = piConfig();
    if (!config) return Promise.resolve(false);
    r.sending ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        try {
            await r.prepare?.();
            const built = runRequest(settings);
            if (built.error) throw new Error(built.error);
            const response = await fetch(`${config.url}/labyrinth/sim`, {
                method: "POST",
                headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
                body: JSON.stringify({ request: built.request }),
                cache: "no-store",
                signal: AbortSignal.timeout?.(60000),
            });
            if (response.status === 404 || response.status === 405) throw new Error("your Pi doesn't simulate runs yet – update it (git pull, docker compose up -d --build)");
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            r.asked = built.request.at;
            r.polls = 0;
            r.error = "";
            setTimeout(poll, POLL_MS);
            return true;
        } catch (error) {
            r.error = `Asking the Pi: ${error.message || error}`;
            return false;
        } finally {
            r.sending = null;
            notify();
        }
    })();
    return r.sending;
}

function poll() {
    r.polls++;
    readRuns().then(() => {
        if (!r.asked) return;
        if (r.result?.requestAt === r.asked) r.asked = 0;
        else if (r.status?.error && !r.status.running && !r.status.queued) {
            r.error = `The Pi: ${r.status.error}`;
            r.asked = 0;
        } else if (r.polls >= POLLS) {
            r.error = "The Pi hasn't answered yet – it may be busy with the 📈 plan; the result shows here when it is done.";
            r.asked = 0;
        } else setTimeout(poll, POLL_MS);
        notify();
    });
}

// Reads the newest result of this character from the Pi.
export function readRuns() {
    const config = piConfig();
    const id = characterId();
    if (!config || id === null) return Promise.resolve();
    r.reading ||= (async () => {
        await null; // never done before the latch is set (an early return would leave it set for good)
        try {
            const response = await fetch(`${config.url}/labyrinth/sim?character=${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const answer = await response.json();
            r.status = answer.status || null;
            const have = r.result || kept()[id] || null;
            if (answer.result && !(have?.at >= answer.result.at)) {
                r.result = answer.result;
                keep(answer.result);
            }
        } catch (error) {
            if (r.asked) r.error = `Reading from the Pi: ${error.message || error}`;
        } finally {
            r.reading = null;
            notify();
        }
    })();
    return r.reading;
}

// The success lost per level below a skilling room as your attempts have it (undefined: as the formula has it).
export function fittedPenalty() {
    const calibration = runsState().result?.calibration;
    return calibration?.applied ? calibration.penalty : undefined;
}
