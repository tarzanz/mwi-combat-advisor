// 🎯 A small line in the game's action window (gathering and production): type
// the level you want and the count box gets the actions it takes, with how long
// they run; without a level, the level the count in the box reaches. Worked out
// like the Skilling tab's, with the teas the 🍵 box advises for the job (you
// queue it and switch teas after), else the ones in your slots. Only the
// count box is filled in – you press the game's Start / Add to Queue. The level
// asked for is kept per skill (and synced through the Pi).

import { getClientData, itemName } from "./game-data.js";
import { state } from "./game-state.js";
import { openActionPanels, panelCount, setReactInput } from "./game-nav.js";
import { evaluateAction, skillingCharacter } from "./skilling.js";
import { durationText } from "./action-time.js";
import { actionsToLevel, levelAfter, skillXp } from "./target-level.js";
import { prefsChanged } from "./synced-prefs.js";
import { enableTapTips } from "./touch.js";

export const TARGETS_KEY = "mwia-target-levels";
const COUNT_INPUT = 'div[class*="SkillActionDetail_maxActionCountInput"] input';
const TICK_MS = 500;
const NO_PRICES = { sell: () => ({ price: 0 }), buy: () => 0 };
const JOB = /\/action_functions\/(gathering|production)$/;

const t = { timer: null, advised: null, teas: new Map() };
const TEAS_MS = 30 * 1000;

// advised(actionHrid) -> the teas the 🍵 box advises for the job, or null (ui.js sets it).
export function setTargetTeas(advised) {
    t.advised = advised;
}

// The advised teas for the job (kept a while: the advice ranks the whole skill), else null.
function advisedFor(actionHrid) {
    const kept = t.teas.get(actionHrid);
    if (kept && Date.now() - kept.at < TEAS_MS) return kept.teas;
    let teas = null;
    try {
        teas = t.advised?.(actionHrid) || null;
    } catch (error) {
        console.warn("[MWI Advisor] target level", error);
    }
    // No advice yet (prices loading): asked again next time.
    if (teas) t.teas.set(actionHrid, { at: Date.now(), teas });
    return teas;
}
const n = (x) => x.toLocaleString("en-US");

function targets() {
    try {
        const all = JSON.parse(localStorage.getItem(TARGETS_KEY) || "{}");
        return all && typeof all === "object" && !Array.isArray(all) ? all : {};
    } catch {
        return {};
    }
}
function saveTarget(skill, level) {
    const all = targets();
    if (level) all[skill] = level;
    else delete all[skill];
    try {
        localStorage.setItem(TARGETS_KEY, JSON.stringify(all));
    } catch {
        return;
    }
    prefsChanged();
}

const actionByName = (data, name) => Object.values(data.actionDetailMap).find((a) => a.name === name && JOB.test(a.function || "") && a.levelRequirement) || null;

// The job's numbers now: { skill, level, xpNow, xpPerAction, actionsPerHour, table } or null.
function numbers(action) {
    const data = getClientData();
    const table = data?.levelExperienceTable;
    if (!state.character || !Array.isArray(table)) return null;
    const who = skillingCharacter(state.character, state.items, data);
    const advised = advisedFor(action.hrid);
    const r = evaluateAction(action, who, data, NO_PRICES, advised || who.drinks[action.type] || []);
    if (!(r.xpPerAction > 0)) return null;
    const skill = action.levelRequirement.skillHrid;
    return { skill, level: who.levels[skill] ?? 1, xpNow: skillXp(table, who, skill), xpPerAction: r.xpPerAction, actionsPerHour: r.actionsPerHour, table, teas: r.teas, advised: !!advised };
}

const teasText = (c) => `${c.advised ? "With the advised teas" : "With the teas in your slots"}: ${c.teas.map(itemName).join(", ") || "none"}`;
const hours = (count, c) => durationText((count / c.actionsPerHour) * 3600);

function update(line, panel, action, fill = false) {
    const c = numbers(action);
    const out = line.querySelector(".mwia-target-out");
    const field = line.querySelector("input");
    if (!c) {
        if (out.innerHTML) out.innerHTML = "";
        return;
    }
    const top = c.table.length - 1;
    field.min = String(Math.min(top, c.level + 1));
    field.max = String(top);
    field.placeholder = String(Math.min(top, c.level + 1));
    const target = Math.floor(Number(field.value));
    const count = panelCount(panel);
    let html = "";
    let title = "";
    if (target > c.level && target <= top) {
        const need = actionsToLevel(c.table, c.xpNow, target, c.xpPerAction);
        const input = panel.querySelector(COUNT_INPUT);
        if (fill && input && need > 0) setReactInput(input, need);
        const time = `⏱ ${hours(need, c)}`;
        html = fill || count === need ? time : `<button type="button" class="mwia-target-fill" title="Fill in the count">${n(need)}</button> ${time}`;
        title = `${n(need)} actions to level ${target}, ${Math.round(c.xpPerAction * 10) / 10} XP an action\n${teasText(c)}`;
    } else {
        // No level asked for: where the count in the box takes you.
        const reached = count ? levelAfter(c.table, c.xpNow, count, c.xpPerAction) : null;
        if (reached) html = `→ Lv ${Math.floor(reached * 10) / 10} · ⏱ ${hours(count, c)}`;
        if (reached) title = teasText(c);
    }
    if (out.innerHTML !== html) out.innerHTML = html;
    if (out.title !== title) out.title = title;
}

// place: only put the line in (no sums) – done as the window appears, before
// it is drawn, so the window's buttons never move under a finger.
function tick(place = false) {
    const data = getClientData();
    if (!data) return;
    for (const { panel, name, buttons } of openActionPanels()) {
        const action = actionByName(data, name);
        let line = panel.querySelector(":scope .mwia-target");
        if (!action) {
            line?.remove();
            continue;
        }
        if (!line || line.dataset.action !== action.hrid) {
            line?.remove();
            line = document.createElement("div");
            line.className = "mwia-target";
            line.dataset.action = action.hrid;
            enableTapTips(line); // the teas it counts with, on a tap
            line.innerHTML = `<label title="The level to reach: fills in the count">🎯 Lv <input type="number" inputmode="numeric" class="mwia-target-level"></label> <span class="mwia-target-out"></span>`;
            const skill = action.levelRequirement.skillHrid.split("/").pop();
            const saved = targets()[skill];
            const level = state.character?.characterSkills?.find((s) => s.skillHrid === action.levelRequirement.skillHrid)?.level ?? 1;
            if (saved > level) line.querySelector("input").value = String(saved);
            line.querySelector("input").addEventListener("input", (event) => {
                const value = Math.floor(Number(event.target.value));
                saveTarget(skill, value > 0 ? value : null);
                update(line, panel, action, true);
            });
            line.addEventListener("click", (event) => {
                if (!event.target.closest(".mwia-target-fill")) return;
                event.preventDefault();
                event.stopPropagation();
                update(line, panel, action, true);
            });
            const before = panel.querySelector(".mwia-guide-box") || buttons;
            if (before?.parentElement) before.insertAdjacentElement("beforebegin", line);
            else panel.appendChild(line);
        }
        if (!place) update(line, panel, action);
    }
}

const PANEL_NAME = '[class*="SkillActionDetail_name"]';
const opened = (records) => records.some((r) => [...r.addedNodes].some((node) => node.nodeType === 1 && !node.closest?.(".mwia-target") && (node.matches(PANEL_NAME) || node.querySelector(PANEL_NAME))));

export function startTargetLevels() {
    if (t.timer) return;
    // A window opening: the line goes in at once (a mutation's callback runs before the page is drawn), its numbers just after.
    new MutationObserver((records) => {
        if (!opened(records)) return;
        try {
            tick(true);
        } catch (error) {
            console.warn("[MWI Advisor] target level", error);
        }
        setTimeout(() => {
            try {
                tick();
            } catch (error) {
                console.warn("[MWI Advisor] target level", error);
            }
        }, 0);
    }).observe(document.body, { childList: true, subtree: true });
    t.timer = setInterval(() => {
        if (document.hidden) return;
        try {
            tick();
        } catch (error) {
            console.warn("[MWI Advisor] target level", error);
        }
    }, TICK_MS);
}
