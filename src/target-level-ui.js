// 🎯 A small line in the game's action window (gathering and production): type
// the level you want and the count box gets the actions it takes, with how long
// they run; without a level, the level the count in the box reaches. Worked out
// like the Skilling tab's (the teas in your slots, wisdom, efficiency). Only the
// count box is filled in – you press the game's Start / Add to Queue. The level
// asked for is kept per skill (and synced through the Pi).

import { getClientData } from "./game-data.js";
import { state } from "./game-state.js";
import { openActionPanels, panelCount, setReactInput } from "./game-nav.js";
import { evaluateAction, skillingCharacter } from "./skilling.js";
import { durationText } from "./action-time.js";
import { actionsToLevel, levelAfter, skillXp } from "./target-level.js";
import { prefsChanged } from "./synced-prefs.js";

export const TARGETS_KEY = "mwia-target-levels";
const COUNT_INPUT = 'div[class*="SkillActionDetail_maxActionCountInput"] input';
const TICK_MS = 500;
const NO_PRICES = { sell: () => ({ price: 0 }), buy: () => 0 };
const JOB = /\/action_functions\/(gathering|production)$/;

const t = { timer: null };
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
    const r = evaluateAction(action, who, data, NO_PRICES);
    if (!(r.xpPerAction > 0)) return null;
    const skill = action.levelRequirement.skillHrid;
    return { skill, level: who.levels[skill] ?? 1, xpNow: skillXp(table, who, skill), xpPerAction: r.xpPerAction, actionsPerHour: r.actionsPerHour, table };
}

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
        title = `${n(need)} actions to level ${target}, ${Math.round(c.xpPerAction * 10) / 10} XP an action (the teas in your slots)`;
    } else {
        // No level asked for: where the count in the box takes you.
        const reached = count ? levelAfter(c.table, c.xpNow, count, c.xpPerAction) : null;
        if (reached) html = `→ Lv ${Math.floor(reached * 10) / 10} · ⏱ ${hours(count, c)}`;
    }
    if (out.innerHTML !== html) out.innerHTML = html;
    if (out.title !== title) out.title = title;
}

function tick() {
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
        update(line, panel, action);
    }
}

export function startTargetLevels() {
    if (t.timer) return;
    t.timer = setInterval(() => {
        if (document.hidden) return;
        try {
            tick();
        } catch (error) {
            console.warn("[MWI Advisor] target level", error);
        }
    }, TICK_MS);
}
