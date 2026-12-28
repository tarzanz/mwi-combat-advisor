// ⏱ How long the running job has left and when it is done, by the job's name
// at the top of the page – and, in the game's list of queued jobs, each job's
// time and the clock it is done by, plus the whole queue (action-time.js).
// The running job's cycle is the game's own (its progress bar); the others are
// worked out like the Skilling tab's (levels, house, tools, the teas in your
// slots). An alchemy or production job without a count runs until its item or
// materials are used up; any other runs until stopped, so the clocks after it are
// unknown; a fight's length isn't known either.

import { getClientData } from "./game-data.js";
import { state } from "./game-state.js";
import { evaluateAction, skillingCharacter, whoFor } from "./skilling.js";
import { whoByLoadout } from "./skilling-loadouts.js";
import { enhanceRates } from "./enhancing.js";
import { evaluateAlchemy, ALCHEMY_KINDS, ALCHEMY_FUNCTION, bulkOf } from "./alchemy.js";
import { clockText, durationText, materialCount, queueTimes, remainingCount } from "./action-time.js";
import { inputUse } from "./job-materials.js";

const HOST = '[class*="Header_actionName"]';
const CURRENT = '[class*="Header_currentAction"]';
const BAR = '[class*="ProgressBar_progressBar"]';
const LIST = '[class*="QueuedActions_actions"]';
const ROW = '[class*="QueuedActions_action__"]';
const TICK_MS = 1000;
const CACHE_MS = 30 * 1000;

const T = { cache: new Map(), timer: null };

// The game's progress bar: its cycle (the --duration it runs, else its "12,2s") and how far it is.
function liveCycle() {
    const bar = document.querySelector(`${CURRENT} ${BAR}`) || document.querySelector(HOST)?.parentElement?.querySelector(BAR);
    if (!bar) return null;
    let seconds = parseFloat(String(bar.style?.getPropertyValue?.("--duration") || "").replace(",", "."));
    if (!(seconds > 0)) seconds = parseFloat(String(bar.querySelector('[class*="ProgressBar_text"]')?.textContent || bar.textContent || "").replace(",", ".").replace(/[^\d.]/g, ""));
    if (!(seconds > 0)) return null;
    const active = bar.querySelector('[class*="ProgressBar_active"]');
    const transform = active ? getComputedStyle(active).transform || active.style.transform : "";
    const m = /^matrix(?:3d)?\(\s*(-?[\d.]+)/.exec(transform || "") || /scaleX\(\s*(-?[\d.]+)/.exec(transform || "");
    const done = m ? Math.min(1, Math.max(0, Number(m[1]))) : null;
    return { cycleSeconds: seconds, cycleLeft: done === null ? seconds : seconds * (1 - done) };
}

const itemOf = (hash) => String(hash || "").split("::")[2] || null;
const levelOf = (hash) => Number(String(hash || "").split("::")[3]) || 0;
const NO_MARKET = { buy: () => null, sell: () => ({ price: 0, bid: null, ask: null }) };

// The loadout a queued job is done in: null for the running one, and while none is put on before it.
function loadoutOf(job) {
    const list = jobs();
    for (let i = list.findIndex((j) => j === job); i > 0; i--) {
        const id = list[i].characterLoadoutID;
        const loadout = id && state.character.characterLoadoutMap?.[id];
        if (loadout?.wearableMap) return { ...loadout, id };
    }
    return null;
}

// A job's cycle and efficiency as the Skilling tab works them out, or null (a fight, an unknown action).
// The one running now in what you wear; one in the queue in the loadout it names (or the last one named before it).
function computed(job) {
    const loadout = loadoutOf(job);
    const key = `${job.actionHrid}|${job.primaryItemHash || ""}|${loadout?.id ?? ""}`;
    const kept = T.cache.get(key);
    if (kept && Date.now() - kept.at < CACHE_MS) return kept.timing;
    let timing = null;
    try {
        const data = getClientData();
        const detail = data?.actionDetailMap?.[job.actionHrid];
        if (detail && state.character) {
            const options = { scrolls: true };
            const who = loadout ? whoFor(whoByLoadout(state.character, state.items, data, { ...options, loadoutOf: () => loadout }), detail.type) : skillingCharacter(state.character, state.items, data, options);
            const teas = who.drinks[detail.type] || [];
            const kind = job.actionHrid.split("/").pop();
            const item = itemOf(job.primaryItemHash);
            if (detail.function === ALCHEMY_FUNCTION && ALCHEMY_KINDS[kind] && item && data.itemDetailMap[item]) {
                const action = { hrid: job.actionHrid, kind, itemHrid: item, enhancementLevel: levelOf(job.primaryItemHash), type: detail.type, function: ALCHEMY_FUNCTION, levelRequirement: { skillHrid: "/skills/alchemy", level: data.itemDetailMap[item].itemLevel || 1 } };
                const r = evaluateAlchemy(action, who, data, NO_MARKET, teas);
                if (r) timing = { cycleSeconds: r.cycleSeconds, efficiency: r.efficiency };
            } else if (/\/enhancing\//.test(job.actionHrid) && item && data.itemDetailMap[item]) {
                timing = { cycleSeconds: enhanceRates(who, data, teas, data.itemDetailMap[item].itemLevel || 1).cycleSeconds, efficiency: 0 };
            } else if (/\/(gathering|production)$/.test(detail.function || "")) {
                const r = evaluateAction(detail, who, data, NO_MARKET, teas);
                if (r) timing = { cycleSeconds: r.cycleSeconds, efficiency: r.efficiency, artisan: r.artisan };
            }
        }
    } catch (error) {
        console.warn("[MWI Advisor] action time", error);
    }
    T.cache.set(key, { at: Date.now(), timing });
    return timing;
}

function timingOf(job, index) {
    const own = computed(job);
    if (!own) return null;
    const live = index === 0 ? liveCycle() : null;
    return live ? { ...own, cycleSeconds: live.cycleSeconds, cycleLeft: live.cycleLeft } : own;
}

const isAlchemy = (job) => String(job.actionHrid).startsWith("/actions/alchemy/");

function heldOf(itemHrid, level = 0) {
    let held = 0;
    for (const i of state.items.values()) if (i.itemHrid === itemHrid && i.itemLocationHrid === "/item_locations/inventory" && (i.enhancementLevel || 0) === level) held += i.count || 0;
    return held;
}

// A job without a count runs until what it uses is gone: alchemy its item (a bulk an
// action), production its materials (with your Artisan) – unless a job before it in the
// queue makes one of them, as how many there will be then isn't known.
function countOf(job, index) {
    const left = remainingCount(job);
    if (Number.isFinite(left)) return left;
    const data = getClientData();
    if (isAlchemy(job)) {
        const item = itemOf(job.primaryItemHash);
        const detail = item && data?.itemDetailMap?.[item];
        return detail ? Math.floor(heldOf(item, levelOf(job.primaryItemHash)) / bulkOf(detail)) : left;
    }
    const action = data?.actionDetailMap?.[job.actionHrid];
    if (!/\/production$/.test(action?.function || "")) return left;
    const timing = computed(job);
    if (!timing) return left;
    const uses = inputUse(action, timing.artisan);
    const made = new Set(jobs().slice(0, index).flatMap((j) => (data.actionDetailMap[j.actionHrid]?.outputItems || []).map((o) => o.itemHrid)));
    if (uses.some((u) => made.has(u.hrid))) return left;
    // The item it upgrades is the one picked, at its own +level.
    const picked = itemOf(job.primaryItemHash);
    return materialCount(uses, (hrid) => heldOf(hrid, hrid === picked ? levelOf(job.primaryItemHash) : 0));
}

const jobs = () => (state.character?.characterActions || []).filter((a) => !a.isDone);

function put(parent, cls, text, tag = "span", where = "append") {
    let el = parent.querySelector(`:scope > .${cls}`) || (where === "after" ? parent.parentElement?.querySelector(`:scope > .${cls}`) : null);
    if (!text) {
        el?.remove();
        return;
    }
    if (!el) {
        el = document.createElement(tag);
        el.className = cls;
        if (where === "after") parent.insertAdjacentElement("afterend", el);
        else parent.appendChild(el);
    }
    if (el.textContent !== text) el.textContent = text;
}

// The job's text (name, count) in the game's row – the time goes under it there, so the row
// and the list keep the game's own width (a line of its own in the row, a flex row, widened
// the whole list by the time's length on a phone).
function textColumn(row) {
    let best = row;
    let most = -1;
    for (const child of row.children) {
        if (child.matches("button, svg") || child.classList.contains("mwia-eta-row")) continue;
        const n = (child.textContent || "").replace(/⏱.*$/s, "").trim().length;
        if (n > most) {
            most = n;
            best = child;
        }
    }
    return best;
}

const finishText = (t, now) => (t.seconds === Infinity ? "∞" : t.seconds === null ? "" : `${t.held ? "~" : ""}${durationText(t.seconds)}${t.doneAt ? ` · ${clockText(t.doneAt, now)}` : ""}`);

function tick() {
    const host = document.querySelector(HOST);
    const list = document.querySelector(LIST);
    if (!host && !list) return;
    const queue = jobs();
    if (!queue.length || !getClientData()) {
        if (host) put(host, "mwia-eta", "");
        return;
    }
    const now = Date.now();
    const times = queueTimes(queue, timingOf, now, countOf);
    const last = times[times.length - 1];
    const all = times.length > 1 && last.doneAt ? ` · all ${clockText(last.doneAt, now)}` : "";
    if (host) {
        const first = times[0];
        // A fight or a job without a count: nothing to count down.
        put(host, "mwia-eta", first.seconds > 0 && Number.isFinite(first.seconds) ? `⏱ ${finishText(first, now)}${all}` : "");
    }
    if (list) {
        const rows = [...list.querySelectorAll(`:scope > ${ROW}`)];
        if (rows.length !== queue.length - 1) return;
        rows.forEach((row, i) => {
            const t = times[i + 1];
            // An endless job says "∞ times" itself; after one only the job's own length is known.
            const text = t.seconds === Infinity || t.seconds === null ? "" : `⏱ ${t.doneAt ? finishText(t, now) : durationText(t.seconds)}${t.held ? ` · ${t.count.toLocaleString("en-US")} ${isAlchemy(queue[i + 1]) ? "held" : "times"}` : ""}`;
            put(textColumn(row), "mwia-eta-row", text, "div");
        });
        const known = times.filter((t) => Number.isFinite(t.seconds));
        const sum = known.reduce((s, t) => s + t.seconds, 0);
        const endless = times.some((t) => t.seconds === Infinity);
        const total = last.doneAt ? `⏱ All done ${clockText(last.doneAt, now)} (${durationText(sum)})` : sum > 0 ? `⏱ ${durationText(sum)}${endless ? " + ∞" : ""}` : "";
        put(list, "mwia-eta-total", total, "div", "after");
    }
}

export function startActionTimes() {
    if (T.timer) return;
    T.timer = setInterval(() => {
        if (document.hidden) return;
        try {
            tick();
        } catch (error) {
            console.warn("[MWI Advisor] action time", error);
        }
    }, TICK_MS);
}
