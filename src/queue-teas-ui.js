// 🍵 A small glowing button by the running job at the top of the page while a job waits in the queue whose
// loadout holds the wrong teas (or worse gear than you own): a tap opens that loadout, its slots marked
// green and red (loadout-advice.js). Jobs without a loadout of their skill drink what is in the skill's
// slots: the button opens the skill's page, marked by tea-slots.js. Shows and opens only – the game's own
// taps change the teas.

import { getClientData, pricesFile, pricesStamp } from "./game-data.js";
import { state } from "./game-state.js";
import { LEVELING_SKILLS, SKILLING_SKILLS, daily, evaluateAction, levelProgress, skillType } from "./skilling.js";
import { skillLoadout, whoByLoadout } from "./skilling-loadouts.js";
import { focusFor, itemOfHash, levelOfHash, settingsKey, skillLabel, skillRefs, skillingAdvice, skillingMarket, topActionHrid } from "./skilling-ui.js";
import { quickKey } from "./quick-wins.js";
import { gearKnown } from "./quick-wins-ui.js";
import { jointTeas, teaGroups } from "./queue-teas.js";
import { remainingCount } from "./action-time.js";
import { teaFocusOf } from "./tea-focus.js";
import { openLoadout, openSkillPage } from "./game-nav.js";
import { openForTeas } from "./loadout-gear.js";
import { esc } from "./format.js";

const HOST = '[class*="Header_actionName"]';
const TICK_MS = 1500;
const RETRY_MS = 60 * 1000;
const q = { deps: null, rests: new Map(), found: { at: -1, key: "", list: [] }, loading: 0 };

const queue = () => (state.character?.characterActions || []).filter((a) => !a.isDone);
const skillOfJob = (job) => {
    const skill = getClientData()?.actionDetailMap?.[job.actionHrid]?.type?.split("/").pop();
    return SKILLING_SKILLS.includes(skill) || LEVELING_SKILLS.includes(skill) ? skill : null;
};
const nameOf = (job) => getClientData().actionDetailMap[job.actionHrid]?.name || "";

// What a skill's jobs are worked out with, kept until it changes. The teas there now aren't part of
// it: trying others in a loadout costs nothing.
function rests(skill, loadout, settings) {
    const data = getClientData();
    const bare = (l) => ({ ...l, drinkItemHrids: [] });
    const character = { ...state.character, actionTypeDrinkSlotsMap: null, characterLoadoutMap: Object.fromEntries(Object.entries(state.character.characterLoadoutMap || {}).map(([id, l]) => [id, bare(l)])) };
    const id = `${skill}|${loadout?.id || ""}`;
    const key = [quickKey([skill], { character, items: state.items, data }), JSON.stringify(loadout?.wearableMap || null), pricesFile(), settingsKey(settings)].join("|");
    let kept = q.rests.get(id);
    if (kept?.key !== key) {
        const who = whoByLoadout(state.character, state.items, data, { loadoutOf: (s) => (s === skill ? loadout : null) });
        kept = { key, who, market: skillingMarket(settings.skillingSellAt), refs: skillRefs(settings, skill), xpOf: levelProgress(who, data, !!settings.countLevels), runs: new Map(), advice: new Map() };
        q.rests.set(id, kept);
    }
    return kept;
}

// The teas a group of teaGroups should have: jointTeas' answer with the group, or null.
function solve(group, settings) {
    const data = getClientData();
    const { skill, loadout, jobs } = group;
    const type = skillType(skill);
    const r = rests(skill, loadout, settings);
    const slots = r.who.slots[type];
    const current = (loadout ? loadout.drinkItemHrids || [] : (state.character.actionTypeDrinkSlotsMap?.[type] || []).map((s) => s?.itemHrid)).slice(0, loadout ? slots : undefined).filter(Boolean);
    const out = (answer) => ({ ...group, ...answer, current, names: [...new Set(jobs.map(nameOf))] });
    // Enhancing and Alchemy: the longest job's advice (its item decides the sums).
    if (LEVELING_SKILLS.includes(skill)) {
        const job = [...jobs].sort((a, b) => remainingCount(b) - remainingCount(a))[0];
        const id = `${job.actionHrid}|${job.primaryItemHash}|${job.enhancingMaxLevel || 0}`;
        if (!r.advice.has(id)) r.advice.set(id, skillingAdvice(job.actionHrid, settings, { itemHrid: itemOfHash(job.primaryItemHash), target: job.enhancingMaxLevel, level: levelOfHash(job.primaryItemHash) })?.best?.result?.teas || null);
        const teas = r.advice.get(id);
        return teas && out({ teas, wrong: teas.length !== current.length || teas.some((t) => !current.includes(t)), goldPerDay: 0, xpPerDay: 0 });
    }
    // A 🔨 plan with one setup for all its jobs of the skill: that one.
    const plans = jobs.map((job) => teaFocusOf(job.actionHrid));
    if (plans.every((p) => p?.teas)) return out({ teas: plans[0].teas, wrong: plans[0].teas.length !== current.length || plans[0].teas.some((t) => !current.includes(t)), goldPerDay: 0, xpPerDay: 0 });
    const list = jobs.map((job, i) => {
        const action = data.actionDetailMap[job.actionHrid];
        return {
            action,
            count: job.count ?? remainingCount(job),
            gold: (plans[i]?.focus === "gold" ? 100 : focusFor(settings, skill)) / 100,
            evaluate(teas) {
                const id = `${action.hrid}|${[...teas].sort().join()}`;
                if (!r.runs.has(id)) r.runs.set(id, daily(evaluateAction(action, r.who, data, r.market, teas)));
                return r.runs.get(id);
            },
        };
    });
    return out(jointTeas(list, { type, who: { ...r.who, drinks: { ...r.who.drinks, [type]: current }, slots: { ...r.who.slots, [type]: Math.max(slots, loadout ? 0 : current.length) } }, data, market: r.market, refs: r.refs, xpOf: r.xpOf }));
}

const ready = () => !!(state.character && getClientData() && pricesStamp());

// Every group with a job waiting.
function groups() {
    if (!ready()) return [];
    const settings = q.deps.settings();
    const key = settingsKey(settings);
    if (q.found.at !== state.updatedAt || q.found.key !== key) {
        q.found = { at: state.updatedAt, key, list: teaGroups(queue(), state.character.characterLoadoutMap, skillOfJob).map((g) => solve(g, settings)).filter(Boolean) };
    }
    return q.found.list;
}

// For the Loadouts panel: the teas a skill's own loadout should hold – for the jobs waiting with it, else the skill's best job now.
export function loadoutTeas(loadout) {
    if (!q.deps || !ready()) return null;
    const waiting = groups().find((g) => g.key === `loadout:${loadout.id}`);
    if (waiting) return waiting;
    const skill = String(loadout.actionTypeHrid || "").split("/").pop();
    if (!SKILLING_SKILLS.includes(skill)) return null;
    const settings = q.deps.settings();
    const r = rests(skill, { ...loadout, id: String(loadout.id) }, settings);
    r.top ??= topActionHrid(settings, skill);
    return r.top ? solve({ key: "", kind: "loadout", skill, loadout: { ...loadout, id: String(loadout.id) }, jobs: [{ actionHrid: r.top, count: Infinity }] }, settings) : null;
}

// For the skill's page: the teas for all its jobs that drink what is in the slots, when several do.
export const slotTeas = (skill) => groups().find((g) => g.key === `slots:${skill}` && g.names.length > 1)?.teas || null;

// For an action window: the settings to advise with – the setup that suits it and the jobs waiting with the same teas –
// and how many those are. count: what its box says (null: endless).
export function withQueue(action, count, settings) {
    const skill = action.type.split("/").pop();
    if (!q.deps || !ready() || !SKILLING_SKILLS.includes(skill)) return { settings, others: 0 };
    const own = skillLoadout(skill, state.character, state.items, getClientData()).loadout;
    const extra = { actionHrid: action.hrid, characterLoadoutID: own?.actionTypeHrid ? own.id : 0, count: count ?? Infinity };
    const key = own?.actionTypeHrid ? `loadout:${own.id}` : `slots:${skill}`;
    const group = teaGroups(queue(), state.character.characterLoadoutMap, skillOfJob, extra).find((g) => g.key === key);
    const others = new Set(group.jobs.map((j) => j.actionHrid).filter((hrid) => hrid !== action.hrid)).size;
    if (!others) return { settings, others };
    return { settings: { ...settings, planTeas: { [action.type]: solve(group, settings).teas } }, others };
}

// The loadouts and skills in the queue with something wrong, first to start first.
function wrongs() {
    const out = groups().filter((g) => g.wrong).map((g) => ({ loadout: g.loadout?.id || null, skill: g.skill, name: g.loadout?.name || skillLabel(g.skill), teas: true, gear: false, jobs: g.names }));
    // Gear only where ⚡ has already looked: nothing heavy starts for the button.
    const gear = gearKnown();
    for (const job of queue().slice(1)) {
        const swaps = gear?.get(String(job.characterLoadoutID || ""));
        if (!swaps?.swaps) continue;
        const had = out.find((w) => w.loadout === swaps.id);
        if (had) had.gear = true;
        else out.push({ loadout: swaps.id, skill: null, name: swaps.name, teas: false, gear: true, jobs: [nameOf(job)] });
    }
    return out;
}

function tick() {
    const host = document.querySelector(HOST);
    if (!host) return;
    if (queue().length > 1 && !ready() && Date.now() - q.loading > RETRY_MS) {
        q.loading = Date.now();
        q.deps.prepare().catch(() => {});
    }
    const list = ready() ? wrongs() : [];
    let button = host.querySelector(":scope > .mwia-queue-fix");
    if (!list.length) return button?.remove();
    const [w] = list;
    if (!button) {
        button = document.createElement("button");
        button.className = "mwia-queue-fix";
        host.insertBefore(button, host.querySelector(":scope > .mwia-eta"));
    }
    const what = [w.teas ? "teas" : "", w.gear ? "gear" : ""].filter(Boolean).join(" and ");
    const html = `${w.teas ? "🍵" : "👕"}<span> ${esc(w.name)}</span>${list.length > 1 ? `<i>${list.length}</i>` : ""}`;
    const title = `${w.name}: other ${what} for ${w.jobs.join(", ")} in the queue. Tap to change (MWI Advisor)`;
    if (button.dataset.html !== html) {
        button.dataset.html = html;
        button.innerHTML = html;
    }
    if (button.title !== title) {
        button.title = title;
        button.setAttribute("aria-label", title);
    }
    button.dataset.loadout = w.loadout || "";
    button.dataset.skill = w.skill || "";
    button.dataset.teas = w.teas ? "1" : "";
}

const safely = () => {
    try {
        tick();
    } catch (error) {
        console.warn("[MWI Advisor] queue teas", error);
    }
};

// deps: settings(), prepare() -> loads the game data and prices, before() -> hides the advisor's panel.
export function startQueueTeas(deps) {
    q.deps = deps;
    setInterval(() => document.hidden || safely(), TICK_MS);
    document.addEventListener(
        "click",
        (event) => {
            const button = event.target.closest?.(".mwia-queue-fix");
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            deps.before();
            if (button.dataset.loadout) (button.dataset.teas ? openForTeas : openLoadout)(button.dataset.loadout).catch(() => false);
            else openSkillPage(button.dataset.skill);
        },
        true,
    );
}
