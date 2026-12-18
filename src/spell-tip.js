// 🧭 A line in the game's own ability tooltip: what the ability heals or hits for per cast, on
// average, worked out in the simulation worker (src/spell-numbers.js) for the setup it is cast
// with – the loadout open in the Loadouts panel, else what you wear – with its drinks on. A damage
// ability is reckoned against the monsters of the fight in your action queue (by how often each
// is met); with no fight queued, before the enemy's defence.

import { actionName, getClientData, monsterName } from "./game-data.js";
import { onStateChange, state } from "./game-state.js";
import { esc } from "./format.js";
import { applyLoadout, buildProfile, toDTO } from "./profile.js";
import { findLoadoutPanel, queuedFight, shownLoadout } from "./loadout-advice.js";

const TOOLTIP = ".MuiTooltip-popper";
const KEEP = 12; // setups whose numbers are kept
const RECHECK_MS = 3000;

// cache: setup key -> { promise, spells: hrid#level -> numbers, stats }
const S = { deps: null, timer: null, cache: new Map(), names: null };

const n = (v) => Math.round(v).toLocaleString("en-US");
const leaves = (root) => [...root.querySelectorAll("*")].filter((el) => !el.children.length && el.textContent.trim());

function nameMap(data) {
    if (S.names?.data !== data) S.names = { data, map: new Map(Object.values(data.abilityDetailMap || {}).map((a) => [a.name, a.hrid])) };
    return S.names.map;
}

// The ability a tooltip is about: { hrid, level, nameEl, effectEl } or null (an item's tooltip, say).
export function readAbilityTooltip(popper, data) {
    const map = nameMap(data);
    const cells = leaves(popper);
    const nameEl = cells.find((el) => map.has(el.textContent.trim()));
    if (!nameEl) return null;
    const text = popper.textContent;
    if (!/cooldown/i.test(text) || !/mp cost/i.test(text)) return null;
    const level = Number(text.match(/Level:\s*(\d+)/i)?.[1]) || null;
    // The Effect line: the outermost element (below the tooltip) whose text starts with "Effect:".
    let effectEl = cells.find((el) => /^effect:/i.test(el.textContent.trim())) || null;
    while (effectEl && effectEl.parentElement && effectEl.parentElement !== popper && /^effect:/i.test(effectEl.parentElement.textContent.trim())) effectEl = effectEl.parentElement;
    return { hrid: map.get(nameEl.textContent.trim()), level, nameEl, effectEl };
}

// The setup the ability is cast with: the loadout the Loadouts panel shows, else what you wear.
function setup(data) {
    const base = buildProfile(state.character, state.items, data);
    const found = findLoadoutPanel();
    const loadout = found ? shownLoadout(found, state.character) : null;
    const profile = loadout ? applyLoadout(base, loadout, state.items, data) : base;
    const fight = queuedFight(state.character);
    return { profile, label: loadout ? loadout.name || "Loadout" : "what you wear", fight };
}

function request(entry, key, job) {
    entry.promise = S.deps
        .simulate(job)
        .then((result) => {
            entry.stats = result.stats;
            for (const { hrid, level } of job.spells) entry.spells.set(hrid + "#" + level, result.spells[hrid] || null);
        })
        .catch((error) => {
            console.warn("[MWI Advisor] 🧭 spell numbers", error);
            S.cache.delete(key);
        })
        .finally(() => {
            entry.promise = null;
            schedule();
        });
}

// The numbers for an ability in this setup, or undefined while they are worked out.
function numbersFor(hrid, level, data) {
    const { profile, label, fight } = setup(data);
    const dto = toDTO(profile, data);
    const key = JSON.stringify([dto, profile.extraBuffs, fight?.zoneHrid || null, fight?.tier || 0]);
    let entry = S.cache.get(key);
    if (!entry) {
        entry = { spells: new Map(), stats: null, promise: null };
        S.cache.set(key, entry);
        while (S.cache.size > KEEP) S.cache.delete(S.cache.keys().next().value);
    }
    const id = hrid + "#" + level;
    if (!entry.spells.has(id) && !entry.promise) {
        // Every ability you know at once, so the next tooltip is there at once too.
        const spells = Object.entries(profile.learnedAbilities || {}).map(([h, l]) => ({ hrid: h, level: l }));
        if (!spells.some((s) => s.hrid === hrid && s.level === level)) spells.push({ hrid, level });
        request(entry, key, { spells, player: dto, extraBuffs: profile.extraBuffs || [], zoneHrid: fight?.zoneHrid || null, tier: fight?.tier || 0 });
    }
    if (!entry.spells.has(id)) return undefined;
    return { numbers: entry.spells.get(id), stats: entry.stats, label, fight };
}

const HEAL_TO = { self: "", lowestHpAlly: " to the lowest ally", allAllies: " to each ally" };
const tier = (fight) => (fight?.tier ? ` T${fight.tier}` : "");

// The line: { text, sub, title } or null when the ability neither heals nor hits.
export function spellLine({ numbers, stats, label, fight }) {
    if (!numbers) return null;
    const parts = [];
    const titles = [];
    if (numbers.heal) {
        const h = numbers.heal;
        parts.push(`≈ ${n(h.avg)} HP a cast${HEAL_TO[h.targets] ?? ""} (${n(h.min)}–${n(h.max)})`);
        titles.push("A heal lands every time, evenly between its min and max; it never crits, and what goes over max HP is lost.");
    }
    if (numbers.revive) parts.push(`revives with ≈ ${n(numbers.revive.avg)} HP`);
    if (numbers.damage) {
        const d = numbers.damage;
        const each = d.aoe ? " on each enemy" : "";
        if (d.vs) {
            parts.push(`≈ ${n(d.vs.avg)} dmg a cast${each} vs ${actionName(fight.zoneHrid)}${tier(fight)} (${Math.round(d.vs.hit * 100)} % hit)`);
            titles.push(
                "Expected damage of a cast in the queued fight, misses counted as 0, crits and damage over time in, after each monster's armour or resistance: " +
                    d.vs.each.map((e) => `${monsterName(e.hrid)}${e.boss ? " (boss)" : ""} ${n(e.avg)} (${Math.round(e.hit * 100)} %)`).join(", ") +
                    `. Before the enemy's defence: ≈ ${n(d.avg)} (${n(d.min)}–${n(d.max)}).`
            );
        } else {
            parts.push(`≈ ${n(d.avg)} dmg a cast${each} before the enemy's defence`);
            titles.push(`Rolls ${n(d.min)}–${n(d.max)}, crits in; queue a fight to see it against its monsters (hit chance, armour, resistance).`);
        }
    }
    if (!parts.length) return null;
    const text = parts.join(" · ");
    return {
        text: text[0].toUpperCase() + text.slice(1),
        sub: `${label} · Magic dmg ${n(stats.magicMaxDamage)}${stats.healingAmplify ? ` · heal +${Math.round(stats.healingAmplify * 100)} %` : ""}`,
        title: `For ${label}, drinks on. ` + titles.join(" "),
    };
}

function decorate(popper, data) {
    const found = readAbilityTooltip(popper, data);
    let line = popper.querySelector(".mwia-spell-tip");
    if (!found) return line?.remove();
    const level = found.level || state.character?.characterAbilities?.find((a) => a.abilityHrid === found.hrid)?.level || 1;
    // The game redraws around an open tooltip all the time (the action bar): a finished line stands a few seconds.
    const sig = found.hrid + "#" + level;
    if (line && line.dataset.sig === sig && line.dataset.done && Date.now() - Number(line.dataset.at) < RECHECK_MS) return;
    const got = numbersFor(found.hrid, level, data);
    const shown = got === undefined ? { text: "≈ …", sub: "", title: "" } : spellLine(got);
    if (!shown) return line?.remove();
    const html = `🧭 ${esc(shown.text)}${shown.sub ? `<small>${esc(shown.sub)}</small>` : ""}`;
    if (!line) {
        line = document.createElement("div");
        line.className = "mwia-spell-tip";
        // Right after the Effect line, at its size (else after the name, at the size of the other lines).
        const after = found.effectEl || found.nameEl;
        const sample = found.effectEl || leaves(popper).find((el) => el !== found.nameEl);
        if (sample) line.style.fontSize = getComputedStyle(sample).fontSize;
        after.after(line);
    }
    if (line.dataset.html !== html) {
        line.dataset.html = html;
        line.innerHTML = html;
    }
    line.title = shown.title;
    line.dataset.sig = sig;
    line.dataset.at = String(Date.now());
    if (got !== undefined) line.dataset.done = "1";
    else delete line.dataset.done;
}

function scan() {
    S.timer = null;
    const data = getClientData();
    if (!state.character) return;
    if (!data) {
        // The game's data isn't read until the advisor needs it: read it now, then look again.
        if (Date.now() - (S.loadingAt || 0) > 60000) {
            S.loadingAt = Date.now();
            S.deps.prepare().then(schedule, () => {});
        }
        return;
    }
    for (const popper of document.querySelectorAll(TOOLTIP)) {
        try {
            decorate(popper, data);
        } catch (error) {
            console.warn("[MWI Advisor] 🧭 spell tip", error);
        }
    }
}

function schedule() {
    if (!S.timer) S.timer = setTimeout(scan, 60);
}

// deps: simulate(job) -> the worker's result (the Labyrinth's one-worker pool), prepare() -> reads the game's data.
export function startSpellTips(deps) {
    S.deps = deps;
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-spell-tip, .mwia-panel"))) return;
        if (document.querySelector(TOOLTIP)) schedule();
    }).observe(document.body, { childList: true, subtree: true });
    // A new character state (another loadout saved, a level up): the setup is read again at the next tooltip.
    onStateChange(() => document.querySelector(TOOLTIP) && schedule());
}
