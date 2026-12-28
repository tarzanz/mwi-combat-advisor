// The ⚔ Plan tab: the combat plan the Pi worked out (src/combat-plan.js) – what to do now as a
// checklist that turns green as the game shows it done (buy, put in the loadout, set the
// triggers, fight there), how far the plan gets against fighting as you are, and every phase.

import { abilityName, actionName, getClientData, itemName } from "./game-data.js";
import { esc, shortCoins } from "./format.js";
import { clockText } from "./action-time.js";
import { state } from "./game-state.js";
import { buildProfile, combatLoadouts, slotCounts } from "./profile.js";
import { heldStock } from "./skilling.js";
import { cleanTriggers, describeTriggers } from "./triggers.js";
import { queuedFight } from "./loadout-advice.js";
import { COMBAT_PLAN_DAYS, CONSUMABLE_HOURS_MAX } from "./combat-plan.js";
export { CONSUMABLE_HOURS_MAX };
import { combatPlanOptions, combatPlanState } from "./combat-plan-sync.js";

export const RESERVE_CHOICES = [0, 5e6, 20e6, 50e6, 100e6, 250e6];
const SLOTS = ["main_hand", "two_hand", "off_hand", "head", "body", "legs", "feet", "hands", "neck", "earrings", "ring", "back", "charm", "belt", "pouch"];

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayText = (d) => (Math.round(d * 3) / 3).toFixed(1).replace(/\.0$/, "");
const zoneText = (z) => `${esc(actionName(z.zoneHrid))}${z.tier ? ` T${z.tier}` : ""}`;
const plus = (hrid, level) => `${esc(itemName(hrid))}${level ? ` +${level}` : ""}`;
const ok = (good) => (good ? `<span class="mwia-cp-ok">✓</span>` : `<span class="mwia-cp-no">✗</span>`);
// What a change gives on its own, as a share of the rate without it (the plan measured each
// change against the same loadout, so they add up only roughly). Shown first on its row.
export function gainText(delta) {
    if (delta == null || !Number.isFinite(delta)) return "";
    const pct = delta * 100;
    const digits = Math.abs(pct) >= 10 ? 0 : 1;
    return (pct < 0 ? "−" : "+") + Math.abs(pct).toFixed(digits) + "%";
}
const gainTag = (delta) => {
    const text = gainText(delta);
    return text ? `<span class="mwia-cp-gain" title="What this change alone gives, as a share of the plan's rate (levels) without it">${text}</span> ` : "";
};
const row = (good, html, delta = null) => `<li class="${good ? "mwia-cp-green" : "mwia-cp-red"}">${ok(good)} ${gainTag(delta)}${html}</li>`;
export function ago(ms) {
    if (!ms) return "—";
    const minutes = Math.round((Date.now() - ms) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 90) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}
export function inTime(ms) {
    const minutes = Math.round((ms - Date.now()) / 60000);
    if (minutes <= 0) return "soon";
    if (minutes < 90) return `in ${minutes} min`;
    return `in ${Math.round(minutes / 60)} h`;
}

// ---------- what you have, from the game ----------

export function ownedNow() {
    const data = getClientData();
    if (!state.character || !data) return null;
    const profile = buildProfile(state.character, state.items, data);
    const gear = [...Object.values(profile.equipment || {}), ...(profile.inventory || [])].filter(Boolean);
    return {
        profile,
        hasGear: (hrid, level) => gear.some((g) => g.hrid === hrid && (g.enhancementLevel || 0) >= (level || 0)),
        abilityLevel: (hrid) => profile.learnedAbilities?.[hrid] || 0,
        room: (hrid) => profile.houseRooms?.[hrid] || 0,
        count: (hrid) => heldStock(state.character, state.items, hrid).inventory,
    };
}

// The game loadout the plan is for, as the advisor reads it: { id, name, profile } or null.
function planLoadout(result, setups) {
    const id = result?.setup?.id;
    return (id && setups.find((s) => s.id === id)) || null;
}

const sameTriggers = (a, b) => JSON.stringify(cleanTriggers(a || [])) === JSON.stringify(cleanTriggers(b || []));
const gearKey = (g) => (g ? `${g.hrid}+${g.enhancementLevel || 0}` : "");
// Worn gear does the plan's job when it is the same item at the plan's +level or higher.
const wearsAtLeast = (worn, want) => !!worn && !!want && worn.hrid === want.hrid && (worn.enhancementLevel || 0) >= (want.enhancementLevel || 0);
const normalAbilities = (list) => (list || []).slice(1).map((a) => a?.hrid || null);

// The phase's drinks and food for its hours (at most CONSUMABLE_HOURS_MAX), less what you hold.
export function consumablesToBuy(phase, have) {
    const hours = Math.min(CONSUMABLE_HOURS_MAX, (phase.to - phase.from) * 24);
    const wanted = [...(phase.loadout.drinks || []), ...(phase.loadout.food || [])].filter(Boolean);
    return [...new Set(wanted)].map((hrid) => {
        const need = Math.ceil((phase.rates.consumablesPerHour?.[hrid] || 0) * hours);
        const held = have ? have.count(hrid) : 0;
        return { hrid, need, held, missing: Math.max(0, need - held), hours };
    });
}

// Everything the first combat phase needs that you don't have yet, for the 🛒 cart.
export function missingForCart(phase, have) {
    const items = [];
    for (const b of phase.buys || []) {
        if (b.kind === "gear" && !have.hasGear(b.hrid, b.enhancementLevel)) items.push({ hrid: b.hrid, enhancementLevel: b.enhancementLevel || 0, quantity: 1 });
        if ((b.kind === "ability" || b.kind === "abilityLevel") && b.bookHrid && have.abilityLevel(b.hrid) < b.level) items.push({ hrid: b.bookHrid, quantity: Math.max(1, b.books || 1) - have.count(b.bookHrid) });
        if (b.kind === "house" && have.room(b.hrid) < b.level) for (const m of b.materials || []) items.push({ hrid: m.hrid, quantity: m.count - have.count(m.hrid) });
    }
    for (const c of consumablesToBuy(phase, have)) if (c.missing > 0) items.push({ hrid: c.hrid, quantity: c.missing });
    return items.filter((i) => i.quantity > 0);
}

// ---------- the checklist ----------

function buyRows(phase, have) {
    const rows = [];
    for (const b of phase.buys || []) {
        if (b.kind === "gear") {
            const sold = b.sold?.length ? ` <span class="mwia-dim">(then sell ${b.sold.map((g) => plus(g.hrid, g.enhancementLevel)).join(", ")}${b.resale ? ` – about ${coins(b.resale)} back, counted from the next phase` : ""})</span>` : "";
            rows.push(row(have.hasGear(b.hrid, b.enhancementLevel), `Buy <b>${plus(b.hrid, b.enhancementLevel)}</b> for ${b.slot.replace("_", " ")} – ${coins(b.price)}${sold}`, b.delta));
        } else if (b.kind === "ability") {
            rows.push(row(have.abilityLevel(b.hrid) >= 1, `Buy and read <b>${esc(itemName(b.bookHrid || ""))}</b> – ${coins(b.cost)}`, b.delta));
        } else if (b.kind === "abilityLevel") {
            rows.push(row(have.abilityLevel(b.hrid) >= b.level, `Read ${b.books} × <b>${esc(itemName(b.bookHrid || ""))}</b> for ${esc(abilityName(b.hrid))} ${b.fromLevel} → ${b.level} – ${coins(b.cost)}`, b.delta));
        } else if (b.kind === "house") {
            rows.push(row(have.room(b.hrid) >= b.level, `Build <b>${esc(cap((b.hrid || "").split("/").pop().replace(/_/g, " ")))}</b> level ${b.level} – materials ${coins(b.cost)}`, b.delta));
        }
    }
    for (const c of consumablesToBuy(phase, have)) {
        rows.push(row(c.missing === 0, `${c.need.toLocaleString("en-US")} × <b>${esc(itemName(c.hrid))}</b> for ${Math.round(c.hours)} h <span class="mwia-dim">(you have ${c.held.toLocaleString("en-US")})</span>`, consumableChange(phase, c.hrid)?.delta));
    }
    return rows;
}

// The plan's change that put hrid into a drink or food slot (or, with out, took it out).
const consumableChange = (phase, hrid, out = false) =>
    (phase.changes || []).find((c) => (c.kind === "drinks" || c.kind === "food") && (out ? !c.hrid && c.replaces === hrid : c.hrid === hrid)) || null;

function loadoutRows(phase, game) {
    const rows = [];
    const changes = [...(phase.buys || []), ...(phase.changes || [])];
    const order = (phase.changes || []).filter((c) => c.kind === "order").pop() || null;
    const want = phase.loadout;
    const has = game?.profile || null;
    const data = getClientData();
    for (const slot of SLOTS) {
        const w = want.equipment?.[slot] || null;
        const g = has?.equipment?.[slot] || null;
        if (!w && !g) continue;
        if (!w) {
            rows.push(row(false, `${slot.replace("_", " ")}: take off ${plus(g.hrid, g.enhancementLevel)}`, changes.find((c) => c.kind === "gear" && c.replaces === g.hrid)?.delta));
            continue;
        }
        const gear = changes.find((c) => c.kind === "gear" && c.hrid === w.hrid && (c.enhancementLevel || 0) === (w.enhancementLevel || 0));
        const good = wearsAtLeast(g, w);
        const note = g && gearKey(w) !== gearKey(g) ? ` <span class="mwia-dim">(${good ? "you wear" : "now"} ${plus(g.hrid, g.enhancementLevel)})</span>` : "";
        rows.push(row(good, `${slot.replace("_", " ")}: <b>${plus(w.hrid, w.enhancementLevel)}</b>${note}`, gear?.delta));
    }
    const wantAbilities = normalAbilities(want.abilities);
    // Where the loadout holds them, empty slots kept (Spike Shell after an empty slot 3 is in slot 4, not 3).
    const hasAbilities = has?.slotAbilities ? has.slotAbilities.slice(1) : normalAbilities(has?.abilities);
    const abilityCount = Math.max(wantAbilities.length, hasAbilities.length);
    Array.from({ length: abilityCount }, (_, i) => wantAbilities[i] || null).forEach((hrid, i) => {
        if (!hrid && !hasAbilities[i]) return;
        const good = hrid === (hasAbilities[i] || null);
        // A new ability's own gain; else, out of place, what the plan's order gives.
        const added = changes.find((c) => c.kind === "ability" && (hrid ? c.hrid === hrid : !c.hrid && c.replaces === hasAbilities[i]));
        const delta = added ? added.delta : !good && order && (order.order || []).includes(hrid) ? order.delta : null;
        rows.push(row(good, !hrid && hasAbilities[i] ? `Ability ${i + 1}: take out ${esc(abilityName(hasAbilities[i]))}` : `Ability ${i + 1}: <b>${hrid ? esc(abilityName(hrid)) : "empty"}</b>${!good && hasAbilities[i] ? ` <span class="mwia-dim">(now ${esc(abilityName(hasAbilities[i]))})</span>` : ""}`, delta));
    });
    // The special slot: what the plan puts in or takes out, with its gain (a swap's or taking it out's).
    const wantSpecial = want.abilities?.[0]?.hrid || null;
    const hasSpecial = has?.abilities?.[0]?.hrid || null;
    if (wantSpecial || hasSpecial) {
        const good = wantSpecial === hasSpecial;
        const change = changes.find((c) => c.kind === "ability" && c.slot === "ability0" && (c.hrid || null) === wantSpecial);
        const text = !wantSpecial ? `Special: take out ${esc(abilityName(hasSpecial))}` : `Special: <b>${esc(abilityName(wantSpecial))}</b>${!good && hasSpecial ? ` <span class="mwia-dim">(now ${esc(abilityName(hasSpecial))})</span>` : ""}`;
        rows.push(row(good, text, change?.delta));
    }
    const slots = data && has ? slotCounts(has, data) : null;
    for (const [kind, label] of [["drinks", "Drink"], ["food", "Food"]]) {
        const w = (want[kind] || []).filter(Boolean);
        const g = (has?.[kind] || []).slice(0, slots ? slots[kind] : undefined).filter(Boolean);
        for (const hrid of w) rows.push(row(g.includes(hrid), `${label}: <b>${esc(itemName(hrid))}</b>`, consumableChange(phase, hrid)?.delta));
        for (const hrid of g) if (!w.includes(hrid)) rows.push(row(false, `${label}: take out ${esc(itemName(hrid))}`, consumableChange(phase, hrid, true)?.delta));
    }
    return rows;
}

function triggerRows(phase, game) {
    const data = getClientData() || {};
    const want = phase.loadout;
    const has = game?.profile || null;
    const rows = [];
    const tuned = new Map((phase.triggers || []).map((t) => [t.hrid, t]));
    const abilities = (want.abilities || []).map((a) => a?.hrid).filter(Boolean);
    for (const hrid of abilities) {
        const w = want.abilityTriggers?.[hrid];
        if (!w) continue;
        const good = has ? sameTriggers(w, has.abilityTriggers?.[hrid]) : false;
        rows.push(row(good, `${esc(abilityName(hrid))}: <b>${esc(describeTriggers(w, data))}</b>${tuned.has(hrid) ? " <span class=\"mwia-dim\">(tuned)</span>" : ""}`, tuned.get(hrid)?.delta));
    }
    for (const hrid of [...(want.food || []), ...(want.drinks || [])].filter(Boolean)) {
        const w = want.consumableTriggers?.[hrid];
        if (!w) continue;
        const good = has ? sameTriggers(w, has.consumableTriggers?.[hrid]) : false;
        rows.push(row(good, `${esc(itemName(hrid))}: <b>${esc(describeTriggers(w, data))}</b>${tuned.has(hrid) ? " <span class=\"mwia-dim\">(tuned)</span>" : ""}`, tuned.get(hrid)?.delta));
    }
    return rows;
}

// How far the coins are from what the skilling phase ends with (the plan's purchases at full
// price, before anything is sold, the fight's drinks and food until the next phase and Keep).
function farmTarget(target, held) {
    const toGo = target - held;
    const head = `Farm until you have <b>${coins(target)}</b> coins`;
    if (toGo <= 0) return `${head} – you have ${coins(held)}: <span class="mwia-cp-ok">enough, buy and fight</span>.`;
    return `${head} – you have ${coins(held)}, <b>${coins(toGo)}</b> to go.`;
}

function nextHtml(result, setups) {
    const phases = result.phases || [];
    const first = phases[0];
    const fight = phases.find((p) => p.kind === "combat");
    const have = ownedNow();
    if (!first || !have) return "";
    const game = planLoadout(result, setups);
    const parts = [];
    if (first.kind === "skilling") {
        parts.push(`<p><b>First: ${dayText((first.to - first.from) * 24)} h of skilling</b>${first.job ? ` – ${esc(first.job)}` : ""} (as the 📈 plan says) for ${coins(first.gold)}: ${first.why === "saving up" ? "the plan saves up for gear before it fights" : "it pays for the purchases below"}.</p>`);
        parts.push(`<p>${farmTarget(first.coins, have.count("/items/coin"))}</p>`);
    }
    if (!fight) return parts.join("") + `<p>The plan doesn't fight within its days.</p>`;
    const buys = buyRows(fight, have);
    const loadout = loadoutRows(fight, game);
    const triggers = triggerRows(fight, game);
    const queued = queuedFight(state.character);
    const zoneGood = queued && queued.zoneHrid === fight.zone.zoneHrid && (queued.tier || 0) === (fight.zone.tier || 0);
    const done = (rows) => rows.every((r) => r.includes("mwia-cp-green"));
    const head = (n, title, rows) => `<h4 class="${done(rows) ? "mwia-cp-head-ok" : "mwia-cp-head-no"}">${done(rows) ? "✓" : n} ${title}</h4>`;
    const cart = missingForCart(fight, have);
    parts.push(`<div class="mwia-cp-next">`);
    parts.push(`<p><b>Then fight in ${zoneText(fight.zone)}</b> for ${dayText(fight.to - fight.from)} days – ${fight.rates.levelsPerDay.toFixed(2)} levels a day, ${coins(fight.rates.profitPerHour * 24)}/day.</p>`);
    parts.push(head(1, "Buy", buys) + (buys.length ? `<ul class="mwia-cp-list">${buys.join("")}</ul>` : `<p class="mwia-dim">Nothing to buy.</p>`));
    if (cart.length) parts.push(`<button class="mwia-btn" data-action="cplan-cart" title="${esc(cart.map((i) => `${i.quantity} ${itemName(i.hrid)}${i.enhancementLevel ? ` +${i.enhancementLevel}` : ""}`).join(", "))}">🛒 Add the ${cart.length} missing to the 🛒 cart</button>`);
    parts.push(head(2, `Loadout ${game ? `“${esc(game.name)}”` : ""}`, loadout) + (game ? `<ul class="mwia-cp-list">${loadout.join("")}</ul>` : `<p class="mwia-warn">The loadout the plan was made for isn't among yours any more – pick one under Loadout.</p>`));
    parts.push(head(3, "Triggers", triggers) + (triggers.length ? `<ul class="mwia-cp-list">${triggers.join("")}</ul><p class="mwia-dim">The loadout's ⚙ in the game opens its trigger window; ▶ Fill in there puts these in, and you tap Save.</p>` : `<p class="mwia-dim">No triggers to set.</p>`));
    parts.push(head(4, "Fight", [row(zoneGood, "")]) + `<ul class="mwia-cp-list">${row(zoneGood, `${zoneText(fight.zone)}${queued && !zoneGood ? ` <span class="mwia-dim">(queued now: ${zoneText(queued)})</span>` : ""}`)}</ul>`);
    parts.push(`</div>`);
    return parts.join("");
}

// ---------- the rest ----------

function settingsHtml(settings, setups) {
    const o = combatPlanOptions(settings);
    const option = (value, label, current) => `<option value="${esc(String(value))}" ${String(current) === String(value) ? "selected" : ""}>${esc(label)}</option>`;
    const loadouts = combatLoadouts(state.character);
    return `<div class="mwia-settings">
      <label title="The style the plan trains and fights in; it never switches.">Style <select data-setting="cplanStyle">${["magic", "ranged", "melee"].map((s) => option(s, cap(s), o.style)).join("")}</select></label>
      ${o.style === "melee" ? `<label title="Keep to one melee style, or let the plan pick the weapon.">Melee <select data-setting="cplanMelee">${["any", "stab", "slash", "smash"].map((s) => option(s, s === "any" ? "Any weapon" : cap(s), o.meleeType)).join("")}</select></label>` : ""}
      <label title="How far ahead the plan looks.">Days <select data-setting="cplanDays">${COMBAT_PLAN_DAYS.map((d) => option(d, `${d} days`, o.days)).join("")}</select></label>
      <label title="Coins never go below this; everything above it, and what skilling earns, may be spent.">Keep <select data-setting="cplanReserve">${RESERVE_CHOICES.map((r) => option(r, r ? coins(r) : "nothing", o.reserve)).join("")}</select></label>
      <label title="The game loadout the plan builds in (its gear, abilities, drinks, food and triggers).">Loadout <select data-setting="cplanSetup">${option("auto", "Auto (the style's)", o.setupId)}${loadouts.map((l) => option(l.id, l.name || "Loadout", o.setupId)).join("")}</select></label>
      <label title="Charms put extra XP into one skill only; off, the plan never buys one."><input type="checkbox" data-setting="cplanCharms" ${o.charms ? "checked" : ""}> Charms</label>
      <button class="mwia-btn" data-action="cplan-run" title="Have the Pi work the plan out now with these settings (it takes the Pi about an hour; it runs every night anyway). A run going with other settings is stopped; a changed setting on its own starts a run after 2 minutes without more changes.">▶ Work it out now</button>
    </div>`;
}

function statusHtml(st) {
    const lines = [];
    const r = st.result;
    if (r) lines.push(`Worked out ${ago(r.finishedAt || r.at)} (${Math.round((r.ms || 0) / 60000)} min on the Pi, from your loadouts as they were ${ago(r.loadoutsAt)}).`);
    if (st.stale && !st.status?.startsAt) lines.push(`<span class="mwia-warn">Made with other settings – tap ▶ Work it out now (or wait for the night).</span>`);
    const p = st.status?.progress;
    // Changed settings wait for more changes; a run going with the old ones starts over then.
    const starts = st.status?.startsAt ? `${st.status.running ? "Starts over" : "⏳ Starts"} at ${clockText(st.status.startsAt)} with your new settings – another change waits again, ▶ starts at once.` : "";
    if (st.status?.running) lines.push(`<span class="mwia-warn">⏳ The Pi is working the plan out${p ? ` – ${esc(p.stage)} ${p.done}/${p.total}` : ""}…${starts ? ` ${starts}` : ""}</span>`);
    else if (starts) lines.push(`<span class="mwia-warn">${starts}</span>`);
    else if (st.waiting) lines.push(`<span class="mwia-warn">⏳ Waiting for the Pi (it runs one heavy job at a time)…</span>`);
    else if (st.status?.next) lines.push(`Next plan ${inTime(st.status.next)}.`);
    if (st.status?.error) lines.push(`<span class="mwia-bad">The Pi's last try failed: ${esc(st.status.error)}</span>`);
    if (st.error) lines.push(`<span class="mwia-bad">${esc(st.error)}</span>`);
    return lines.length ? `<p class="mwia-dim">${lines.join(" ")}</p>` : "";
}

function summaryHtml(r) {
    const skills = r.skills || [];
    const levels = skills.map((s) => `${cap(s)} ${Math.floor(r.start.levels[s])} → <b>${Math.floor(r.end.levels[s])}</b>`).join(", ");
    const base = r.baseline;
    const vs = base ? ` Fighting as you are (nothing bought): +${base.gained.toFixed(1)} levels, so the plan gives <b>${(r.gained - base.gained >= 0 ? "+" : "−") + Math.abs(r.gained - base.gained).toFixed(1)}</b>.` : "";
    const days = r.settings.days;
    const skilling = r.stats.skillingBlocks ? ` ${dayText(r.stats.skillingBlocks / 3)} of the ${days} days go to skilling (${coins(r.stats.skillingGold)} for purchases).` : "";
    return `<p><b>In ${days} days: +${r.gained.toFixed(1)} levels</b> (${levels}).${vs}${skilling} Spends ${coins(r.stats.spent)}; combat ${r.stats.combatProfit >= 0 ? "earns" : "costs"} ${coins(Math.abs(r.stats.combatProfit))}; coins at the end ${coins(r.end.coins)}. Skilling in the combat time would have earned ${coins(r.skillingForgone)}.</p>`;
}

// "Att Def Int Sta +2.0 · Mag +1.7": skills with the same gain together.
function gainedText(gained) {
    const by = new Map();
    for (const [s, v] of Object.entries(gained || {})) {
        if (!(v >= 0.05)) continue;
        const key = v.toFixed(1);
        by.set(key, [...(by.get(key) || []), cap(s).slice(0, 3)]);
    }
    return [...by].sort((a, b) => b[0] - a[0]).map(([v, names]) => `${names.join(" ")} +${v}`).join(" · ");
}

function phasesHtml(r) {
    const rows = (r.phases || []).map((p) => {
        const when = `<td style="white-space:nowrap">${dayText(p.from)}–${dayText(p.to)}</td>`;
        if (p.kind === "skilling") return `<tr>${when}<td>🌿 Skilling${p.job ? `: ${esc(p.job)}` : ""}<br><span class="mwia-dim">+${coins(p.gold)}, until ${coins(p.coins)}</span></td><td class="mwia-dim">–</td><td>${coins(p.coins)}</td></tr>`;
        const buys = (p.buys || []).map((b) => (b.kind === "gear" ? plus(b.hrid, b.enhancementLevel) : b.kind === "house" ? esc(cap(b.hrid.split("/").pop().replace(/_/g, " "))) + ` ${b.level}` : `${esc(abilityName(b.hrid))} ${b.level}`)).join(", ");
        const total = Object.values(p.gained || {}).reduce((sum, v) => sum + (v > 0 ? v : 0), 0);
        const each = gainedText(p.gained);
        return `<tr>${when}<td>⚔ ${zoneText(p.zone)}${buys ? `<br><span class="mwia-dim">buy ${buys}</span>` : ""}${each ? `<br><small class="mwia-dim">${each}</small>` : ""}</td><td style="white-space:nowrap"><b>+${total.toFixed(1)}</b><br><small class="mwia-dim">${p.rates.levelsPerDay.toFixed(2)}/day</small></td><td>${coins(p.coins)}</td></tr>`;
    });
    return `<details><summary>Every phase</summary><table class="mwia-table"><tr><th>Day</th><th>What</th><th>Levels</th><th>Coins after</th></tr>${rows.join("")}</table></details>`;
}

export function renderCombatPlan(settings, setups) {
    const st = combatPlanState();
    if (!st.linked) return `<p>The combat plan is worked out on your Pi (see the Guide tab: <i>Your Pi</i>). Link one first.</p>`;
    if (!st.works) return `<p>Your Pi doesn't work out combat plans yet – update it (git pull, then docker compose up -d --build in pi/).</p>`;
    let html = settingsHtml(settings, setups) + statusHtml(st);
    const r = st.result;
    if (!r) return html + `<p>No plan yet. It needs your loadouts on the Pi (they go with the Labyrinth's requests) and is worked out at night, or now with ▶.</p>`;
    html += summaryHtml(r);
    if (r.starter) html += `<p class="mwia-warn">Your loadout has no ${esc(r.settings.style)} weapon: the plan starts with ${plus(r.starter.hrid, r.starter.enhancementLevel)}${r.starter.owned ? " from your inventory" : ` for ${coins(r.starter.cost)}`}.</p>`;
    html += nextHtml(r, setups);
    html += phasesHtml(r);
    html += `<p class="mwia-dim">Levels in ${(r.skills || []).map(cap).join(", ")} count; the triggers and ability order are tuned for the first fight only, the next night tunes the next one. Drinks and food are bought for the phase, at most ${CONSUMABLE_HOURS_MAX} h.</p>`;
    return html;
}
