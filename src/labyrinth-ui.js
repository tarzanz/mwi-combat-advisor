// The Labyrinth tab: which combat rooms you win at a room level and with which of your
// loadouts, which to shroud or go around, what would take you further, and a loadout
// built for the rooms one attack style is for.

import { abilityName, getClientData, itemName, monsterName } from "./game-data.js";
import { esc, listRow, shortCoins } from "./format.js";
import {
    ATTACK_STYLES,
    CRATE_KINDS,
    SHOP_COMBAT,
    CRATE_TIERS,
    FLOOR_ONE_LEVEL,
    FLOOR_STEP,
    RISKY_WIN,
    SAFE_WIN,
    floorAt,
    floorLevel,
    monsterAttack,
    monstersFor,
    nearestPoint,
    weakTo,
    winAt,
    yourMatch,
} from "./labyrinth.js";
import { SKIP_NEVER, SKIP_SLACK } from "./labyrinth-skip.js";
import { bestRule } from "./labyrinth-run-ui.js";
import { describeTriggers } from "./triggers.js";
import { allOpen, labyInfo, labySection } from "./laby-sections.js";

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const pctText = (x) => `${Math.round(100 * x)}%`;
const lvl = (x) => (x === null || x === undefined ? "–" : String(Math.round(x)));
const FLOORS = 10;

export const roomLevelSetting = (settings) => Math.max(1, Math.min(300, Math.round(Number(settings.labyLevel) || FLOOR_ONE_LEVEL)));
export const buildStyleSetting = (settings) => (ATTACK_STYLES.includes(settings.labyStyle) ? settings.labyStyle : "ranged");

function crateSelect(settings, kind, slotted) {
    const key = kind === "coffee" ? "labyCoffee" : "labyFood";
    const value = settings[key] || "slots";
    const options = [["slots", `As chosen in the game (${slotted ? cap(slotted) : "none"})`], ["none", "None"], ...CRATE_TIERS.map((t) => [t, cap(t)])];
    return `<label title="Opened when you enter the Labyrinth; its buffs last the whole run">${CRATE_KINDS[kind]}
      <select data-setting="${key}">${options.map(([k, v]) => `<option value="${k}" ${value === k ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label>`;
}

function floorSelect(level) {
    const options = Array.from({ length: FLOORS }, (_, i) => i + 1).map((f) => `<option value="${f}" ${floorLevel(f) === level ? "selected" : ""}>Floor ${f} (≈ level ${floorLevel(f)})</option>`);
    const custom = !options.some((o) => o.includes("selected"));
    return `<label title="Roughly: floor 1 at room level ${FLOOR_ONE_LEVEL} and about ${FLOOR_STEP} levels more per floor (a recorded run: floor 1 at 21–40, floor 2 at 40–60, floor 3 at 61–80, floor 4 at 80–100). Type the room level the game shows for a room.">Floor
      <select data-setting="labyFloor">${custom ? `<option selected value="">Room level ${level}</option>` : ""}${options.join("")}</select></label>`;
}

const floorText = (level) => (level === null ? "" : floorAt(level) ? ` <span class="mwia-dim">(fl. ${floorAt(level)})</span>` : ` <span class="mwia-dim">(below fl. 1)</span>`);

function verdict(win, point) {
    if (win === null) return "–";
    if (win >= SAFE_WIN) return `<span class="mwia-ok" title="You win ${pctText(win)} of these rooms">✅ fight ${pctText(win)}</span>`;
    const dies = point && point.deaths >= point.timeouts;
    const why = point ? (dies ? " · you die" : " · too slow") : "";
    const title = point ? (dies ? "Most lost rooms end with you dead" : "Most lost rooms end when the 2 minutes run out: more damage needed") : "";
    if (win >= RISKY_WIN) return `<span class="mwia-warn" title="${title}">⚠ risky ${pctText(win)}${why}</span>`;
    return `<span class="mwia-bad" title="Shroud it or go around. ${title}">✖ shroud ${pctText(win)}${why}</span>`;
}

export function weakText(data, hrid) {
    const weak = weakTo(data, hrid);
    if (weak.thorns) return `<span title="It dodges every style and attacks very fast: the wiki says damage back when it hits you beats it">Thorns / Retaliation</span>`;
    return weak.styles.map((s) => (s.types.length === 1 && s.types[0] === "physical" ? cap(s.style) : `${cap(s.style)} <span class="mwia-dim">(${s.types.join(", ")})</span>`)).join(" · ");
}

function matchHtml(profile, data, hrid) {
    const m = profile && yourMatch(profile, data, hrid);
    if (!m) return "–";
    const what = m.what.startsWith("/abilities/") ? abilityName(m.what) : m.what.startsWith("/items/") ? itemName(m.what) : m.what;
    const label = `${cap(m.style)} · ${m.type}`;
    if (m.share >= 0.5) return `<span class="mwia-ok" title="Your best hit against it: ${esc(what)}">${label} ✓</span>`;
    return `<span class="mwia-bad" title="Your best hit (${esc(what)}) does about ${Math.max(1, Math.round(1 / Math.max(1e-3, m.share)))}× worse than its weakness">${label} ✗</span>`;
}

// The room guide: one tile per room type with the loadout to put on, or to shroud it.
function roomGuide(lab, data, level) {
    const tiles = lab.monsters.map((m) => {
        const win = winAt(m.curve, level);
        const kind = win >= SAFE_WIN ? "ok" : win >= RISKY_WIN ? "warn" : "bad";
        const action = kind === "bad" ? "Shroud or go around" : esc(m.setupName);
        const reach = m.safe === null ? "never safe" : floorAt(m.safe) ? `safe to floor ${floorAt(m.safe)}` : `safe to level ${lvl(m.safe)}`;
        return `<div class="mwia-laby-tile mwia-laby-${kind}" title="${esc(monsterName(m.hrid))}: ${pctText(win)} of the rooms won at room level ${level} with ${esc(m.setupName)}">
          <div class="mwia-laby-tile-name">${esc(monsterName(m.hrid))}</div>
          <div class="mwia-laby-tile-action">${kind === "bad" ? "✖" : kind === "warn" ? "⚠" : "✅"} ${action}</div>
          <div class="mwia-dim">${kind === "bad" ? `best: ${esc(m.setupName)} · ` : ""}${pctText(win)} · ${reach}</div></div>`;
    });
    return `<div class="mwia-laby-guide">${tiles.join("")}</div>`;
}

function summaryHtml(lab, level) {
    const groups = { fight: [], risky: [], skip: [] };
    for (const m of lab.monsters) {
        const win = winAt(m.curve, level);
        (win >= SAFE_WIN ? groups.fight : win >= RISKY_WIN ? groups.risky : groups.skip).push(esc(monsterName(m.hrid)));
    }
    const line = (label, list, cls) => (list.length ? `<br><span class="${cls}">${label}</span> ${list.join(", ")}` : "");
    const floor = floorAt(level) && floorLevel(floorAt(level)) === level ? ` (floor ${floorAt(level)}, roughly)` : "";
    return `<div class="mwia-reco"><b>At room level ${level}${floor}</b>, each room type with its best loadout:
      ${line("✅ Fight:", groups.fight, "mwia-ok")}${line("⚠ Risky:", groups.risky, "mwia-warn")}${line("✖ Shroud or go around:", groups.skip, "mwia-bad")}
      ${groups.fight.length === lab.monsters.length ? "<br>You win every room type here safely – try a deeper floor." : ""}</div>`;
}

function monsterTable(lab, profileOf, data, level, improve) {
    const swaps = improve ? bestSwaps(improve) : new Map();
    const several = lab.setups.length > 1;
    // One row each, as the market's: name · safe and 50% levels; at the level, win time, loadout → your hit; what it attacks with and is weak to.
    let html = `<p class="mwia-dim" style="margin-bottom:0"><span title="Highest room level where you win at least ${pctText(SAFE_WIN)} of the rooms (the floor is rough)">safe</span> ·
      <span title="Room level where you win half the rooms">50%</span> · at level ${level}: you, the <span title="Typical time to win a room at this level (the limit is 2 minutes)">win time</span>${several ? ", the loadout that goes furthest" : ""} and
      <span title="That loadout's best way of hitting it: ✓ when it is (close to) its weakness">your hit</span> · what it attacks with and is weak to</p><div class="mwia-rows mwia-laby-rooms">`;
    for (const m of lab.monsters) {
        const attack = monsterAttack(data, m.hrid);
        const point = nearestPoint(m.curve, level);
        const time = point?.medianWinSeconds;
        const col = (name, inner) => `<span data-col="${name}">${inner}</span>`;
        const safe = m.safe === null ? '<span class="mwia-bad">below 5</span>' : `<b>${lvl(m.safe)}</b>${floorText(m.safe)}`;
        const half = m.half === null ? '<span class="mwia-bad">below 5</span>' : `<b>${lvl(m.half)}</b>`;
        const numbers = `<span class="mwia-dim">safe</span> ${col("safe", safe)} <span class="mwia-dim">· 50%</span> ${col("half", half)}`;
        const now = [col("verdict", verdict(winAt(m.curve, level), point)), time ? col("time", `${Math.round(time)} s`) : "", `${several ? `${col("loadout", esc(m.setupName))} → ` : ""}${col("hit", matchHtml(profileOf(m.setupId), data, m.hrid))}`].filter(Boolean).join(" · ");
        const about = `<span class="mwia-dim">attacks ${col("attacks", `${cap(attack.style)} · ${attack.type}`)} · weak to</span> ${col("weak", weakText(data, m.hrid))}`;
        const better = swaps.get(m.hrid);
        html += listRow(col("name", esc(monsterName(m.hrid))), numbers, [now, about, better ? `💡 ${col("better", better)}` : ""]);
    }
    return html + `</div>`;
}

// Every loadout against every monster: where each wins half the rooms.
function loadoutMatrix(lab) {
    if (lab.setups.length < 2) return "";
    let html = `<details class="mwia-skill-sec"><summary>All your loadouts: room level where each wins half the rooms</summary>
      <table class="mwia-table mwia-wide"><thead><tr><th>Monster</th>${lab.setups.map((s) => `<th class="mwia-num">${esc(s.name)}</th>`).join("")}</tr></thead><tbody>`;
    lab.monsters.forEach((best, i) => {
        html += `<tr><td>${esc(monsterName(best.hrid))}</td>${lab.setups
            .map((s) => {
                const m = s.monsters[i];
                const text = m.half === null ? "below 5" : lvl(m.half);
                return `<td class="mwia-num">${s.id === best.setupId ? `<b>${text}</b>` : `<span class="mwia-dim">${text}</span>`}</td>`;
            })
            .join("")}</tr>`;
    });
    return html + `</tbody></table></details>`;
}

// Per monster, an ability you know in place of one its loadout uses, if clearly better.
// An ability in place of another only counts when it beats taking the other off (the gain
// can be all from the old one gone, as Fireball in a crossbow loadout).
function bestSwaps(improve) {
    const out = new Map();
    const dropOf = (c, hrid) => improve.candidates.find((d) => d.kind === "swap" && !d.hrid && d.replaces === c.replaces && d.setupName === c.setupName)?.perMonster.find((m) => m.hrid === hrid);
    for (const c of improve.candidates) {
        if (c.kind !== "swap") continue;
        for (const m of c.perMonster) {
            if (m.levels < 1 || m.after <= m.before) continue;
            const drop = c.hrid && c.replaces ? dropOf(c, m.hrid) : null;
            if (drop && m.levels < drop.levels + 1) continue;
            const known = out.get(m.hrid);
            if (!known || m.levels > known.levels) out.set(m.hrid, { levels: m.levels, label: c.label });
        }
    }
    return new Map([...out].map(([hrid, s]) => [hrid, `${esc(s.label)} <span class="mwia-dim">(≈ +${s.levels.toFixed(1)} levels)</span>`]));
}

// The shop's upgrades have their own section (🛒 Labyrinth shop): not among these.
const improvable = (c) => c.kind !== "swap" && c.kind !== "shop";

function improveLine(improve) {
    if (!improve) return "tests crates, skill and ability levels";
    const best = improve.candidates.filter((c) => improvable(c) && c.levels >= 0.5).sort((a, b) => b.levels - a.levels).slice(0, 2);
    return best.length ? best.map((c) => `${esc(c.label)} +${c.levels.toFixed(1)}`).join(", ") : "nothing tested takes you clearly further";
}

function improveHtml(improve) {
    const general = improve.candidates.filter(improvable).sort((a, b) => b.levels - a.levels);
    const useful = general.filter((c) => c.levels >= 0.5);
    let html = labyInfo("improve", `Each change is simulated against every monster, with the loadout you'd use for it, at the room level where you now win about
      half the rooms (${improve.rooms} rooms each). The gain is shown as room levels: how much deeper you could go for the same win rate, averaged over
      all ten room types. A monster's stats grow in proportion to the room level (at level 20 one level more is 5% stronger), so low down the gains look small.
      💡 in the room list: an ability you know in place of one that monster's loadout uses. The Labyrinth shop's upgrades are measured here too, one level up each,
      and listed by what they are worth for their tokens in 🛒 Labyrinth shop.`);
    if (!useful.length) html += `<p>None of the crates, skill levels or ability levels tested here takes you clearly further.</p>`;
    else {
        html += `<p class="mwia-dim" style="margin-bottom:0">Work on – ≈ room levels gained (averaged over the ten room types), and where most:</p><div class="mwia-rows">`;
        for (const c of useful) {
            const most = [...c.perMonster].filter((m) => m.levels >= 1).sort((a, b) => b.levels - a.levels).slice(0, 4);
            const where = most.map((m) => `${esc(monsterName(m.hrid))} <span class="mwia-dim">+${m.levels.toFixed(1)}</span>`).join(" · ") || '<span class="mwia-dim">spread out</span>';
            html += listRow(esc(c.label), `<b title="Room levels gained, averaged over the ten room types">+${c.levels.toFixed(1)}</b>`, where);
        }
        html += `</div>`;
    }
    const flat = [...new Set(general.filter((c) => c.levels < 0.5).map((c) => c.label))].map(esc);
    if (flat.length) html += `<p class="mwia-dim">No clear effect (within the noise): ${flat.join(", ")}.</p>`;
    return html;
}

// ---------- the loadout builder ----------

const triggerText = (list) => (getClientData() ? describeTriggers(list, getClientData()) : `${list.length} conditions`);

function pickText(p, coins) {
    const gear = (hrid, level) => `${esc(itemName(hrid))}${level ? " +" + level : ""}`;
    const levels = `<span class="mwia-dim">≈ +${p.levels.toFixed(1)} room levels</span>`;
    const price = p.cost ? coins(p.cost) : p.owned ? '<span class="mwia-ok">you own it</span>' : "free";
    if (p.kind === "gear") {
        const how = p.enhance ? ` <span class="mwia-dim">(🔨 enhance it yourself)</span>` : "";
        return `${cap(p.slot.replace("_", " "))}: <b>${gear(p.hrid, p.enhancementLevel)}</b>${p.replaces ? ` instead of ${gear(p.replaces.hrid, p.replaces.enhancementLevel)}` : ""}${how} – ${price} · ${levels}`;
    }
    if (p.kind === "ability") return `Ability: <b>${esc(abilityName(p.hrid))}</b>${p.replaces ? ` instead of ${esc(abilityName(p.replaces))}` : " in an empty slot"}${p.cost ? " (book)" : ""} – ${price} · ${levels}`;
    if (p.kind === "abilityLevel") return `Level <b>${esc(abilityName(p.hrid))}</b> ${p.fromLevel} → ${p.level} (${p.books} book${p.books === 1 ? "" : "s"}) – ${price} · ${levels}`;
    if (p.kind === "triggers") return `Run your abilities <b>without triggers</b> (cast as soon as they're ready) – free · ${levels}`;
    if (p.kind === "drop") return `Take <b>${esc(abilityName(p.hrid))}</b> off – free · ${levels}`;
    if (p.kind === "dropAll") return `Take <b>all abilities</b> off (auto attacks only) – free · ${levels}`;
    if (p.kind === "abilityOrder") return `Abilities in this order: <b>${p.order.map((h) => esc(abilityName(h))).join(" → ")}</b> – free · ${levels}`;
    if (p.kind === "trigger") return `Triggers of <b>${esc(abilityName(p.hrid))}</b>: ${esc(triggerText(p.triggers))} <span class="mwia-dim">(was ${esc(triggerText(p.was))})</span> – free · ${levels}`;
    return "";
}

function cartOf(build) {
    const items = [];
    if (build.starter && !build.starter.owned) items.push({ hrid: build.starter.hrid, quantity: 1, enhancementLevel: build.starter.enhancementLevel });
    for (const p of build.picks) {
        if (p.kind === "gear" && !p.owned && !p.enhance) items.push({ hrid: p.hrid, quantity: 1, enhancementLevel: p.enhancementLevel });
        if ((p.kind === "ability" || p.kind === "abilityLevel") && p.cost && p.bookHrid) items.push({ hrid: p.bookHrid, quantity: p.books || 1, enhancementLevel: 0 });
    }
    return items;
}

function buildHtml(build, data, settings, busy, settingsHtml, cartButton, coins) {
    const style = buildStyleSetting(settings);
    const targets = monstersFor(data, style).map((h) => esc(monsterName(h)));
    let html = `${labyInfo("build", `Starts from your gear (<b>Gear from</b>) with a weapon for the style – yours, else the cheapest – and tries every piece of gear, every ability
      (new, or levelled with books), taking abilities off and running them without triggers – and at the end their order and triggers – against the room types weak to that style, at the room level where you now
      win about half. Ranked by room levels per coin – for winning 2-minute duels, not for XP or loot.`)}
      <div class="mwia-settings"><label title="The attack style to build for; the room types weak to it are the targets">Fight as
        <select data-setting="labyStyle">${ATTACK_STYLES.map((s) => `<option value="${s}" ${s === style ? "selected" : ""}>${cap(s)}</option>`).join("")}</select></label></div>
      ${settingsHtml(["gear", "budget", "spending"])}
      <p class="mwia-dim">For: ${targets.join(", ") || "no room type"}.</p>
      <button class="mwia-btn" data-action="laby-build" ${busy ? "disabled" : ""}>Build loadout</button>`;
    const done = build && build.style === style;
    if (done) html += builtHtml(build, `<b>${cap(build.style)} loadout</b>`, cartButton, coins, "own");
    const line = done ? `${cap(style)}: ${buildLine(build, coins)}` : `for one attack style (${cap(style)}: ${targets.join(", ") || "no room type"})`;
    return labySection("build", "Build a loadout yourself", line, html);
}

// A build in a line: what it gains and costs.
function buildLine(build, coins) {
    if (!build.picks.length && !build.starter) return "nothing to change";
    const gain = build.picks.reduce((sum, p) => sum + (p.levels || 0), 0);
    return `${build.picks.length} change${build.picks.length === 1 ? "" : "s"}, ≈ +${gain.toFixed(1)} room levels${build.spent ? `, ${coins(build.spent)}` : ", free"}`;
}

// A built loadout: what to buy or change, the room levels before and after.
function builtHtml(build, title, cartButton, coins, key) {
    const before = new Map(build.before.map((m) => [m.hrid, m]));
    let html = `<div class="mwia-reco">${title} – ${build.picks.length || build.starter ? `for ${coins(build.spent)} of your ${coins(build.budget)}` : "nothing to buy"}`;
    if (build.starter) html += `<br>Weapon: <b>${esc(itemName(build.starter.hrid))}${build.starter.enhancementLevel ? " +" + build.starter.enhancementLevel : ""}</b> ${build.starter.owned ? '<span class="mwia-ok">you own it</span>' : "– " + coins(build.starter.cost)}`;
    html += `<ol class="mwia-plan">${build.picks.map((p) => `<li>${pickText(p, coins)}</li>`).join("") || "<li>Nothing tested takes these rooms clearly further within the budget.</li>"}</ol>`;
    const cart = cartOf(build);
    if (cart.length) html += cartButton(cart, "🛒 Add all to the cart");
    html += `</div>`;
    let rooms = `<table class="mwia-table mwia-wide mwia-laby-built"><thead><tr><th>Monster</th><th class="mwia-num" title="Highest room level with at least ${pctText(SAFE_WIN)} of the rooms won">Safe: now</th><th class="mwia-num">Safe: built</th><th class="mwia-num" title="Room level where you win half the rooms">50%: now</th><th class="mwia-num">50%: built</th></tr></thead><tbody>`;
    for (const m of build.after) {
        const b = before.get(m.hrid);
        const cell = (x) => (x === null ? "below 5" : lvl(x));
        rooms += `<tr><td>${esc(monsterName(m.hrid))}</td><td class="mwia-num">${cell(b.safe)}</td><td class="mwia-num"><span><b>${cell(m.safe)}</b>${floorText(m.safe)}</span></td>
          <td class="mwia-num">${cell(b.half)}</td><td class="mwia-num"><b>${cell(m.half)}</b></td></tr>`;
    }
    rooms += `</tbody></table>`;
    if (build.nearMisses?.length) rooms += `<p><b>Also tested</b>, the closest that didn't make the list (on top of it):</p><ul>${build.nearMisses.map((p) => `<li>${pickText(p, coins)}</li>`).join("")}</ul>`;
    rooms += `<p class="mwia-dim">"Now" is the loadout's gear${build.starter ? " with the weapon above" : ""}. Put the list on in the game, save it as a
      loadout and pick it for these room types in the Labyrinth automation. ${build.tested} changes tested; each has to take you at least half a room level further
      (and a purchase, under <b>Spending</b>, Frugal: 2 levels per 1M, Balanced: 0.5, All in: anything within the budget).</p>`;
    const half = build.after.filter((m) => m.half !== null).map((m) => `${esc(monsterName(m.hrid))} ${lvl(m.half)}`);
    return html + labySection("built-" + key, "Room levels per monster", half.length ? `50% at ${half.join(", ")}` : "", rooms);
}

// ---------- worked out on your Pi ----------

const whenText = (at) => (at ? new Date(at).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "–");
const STAGES = { check: "checking the rooms", improve: "testing improvements", build: "building loadouts" };

// The line at the top of the tab: when the Pi worked it out, Auto, and a run now – the rest on a hold.
export function piCombatHtml(combat, busy, auto = true) {
    if (!combat.linked) return `<p class="mwia-dim">With your own Pi (<code>MWIA_ORDERS=1</code>, see pi/README.md) all of this is worked out there, ready when you look.</p>`;
    if (!combat.works) return `<p class="mwia-dim">🥧 Your Pi can work all of this out – update it (git pull, docker compose up -d --build).</p>`;
    const { result, status } = combat;
    let line = result ? `🥧 ${whenText(result.finishedAt || result.at)}${!result.done ? " (part)" : ""}` : "🥧 –";
    if (status?.running) {
        const p = status.progress;
        line = `⏳ ${p ? `${esc(STAGES[p.stage] || p.stage)} ${Math.round((100 * p.done) / Math.max(1, p.total))}%` : "…"}`;
    } else if (status?.startsAt) line += ` · next ${new Date(status.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
    else if (status?.queued) line += " · ⏳ queued";
    const why = `Check the rooms, What should I improve? and a build for each loadout in use${auto ? " – worked out again a few minutes after a loadout, crate or setting changes (at most every 6 h), when your levels rise (once a day at most), after a game patch, and at night once a week for the prices" : " – Auto is off: ▶ runs it (and at night once a week for the prices)"}. Loadouts as of ${whenText(result?.requestAt)}.${status?.startsAt && !status.running ? ` Next run at ${new Date(status.startsAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} – ▶ runs it now.` : ""}`;
    const failed = (status?.error && !status.running) || combat.error;
    return `<p class="mwia-reco" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:4px 0">
      <span class="${failed ? "mwia-bad" : "mwia-dim"}" title="${esc(failed ? status?.error || combat.error : why)}">${failed ? "⚠ " : ""}${line}</span>
      <label title="Work it out again a few minutes after a loadout changes, at most every 6 h; when your levels rise, once a day at most."><input type="checkbox" data-setting="labyAuto" ${auto ? "checked" : ""}> Auto</label>
      <button class="mwia-btn" data-action="laby-combat-now" ${combat.waiting || combat.sending || busy || status?.running ? "disabled" : ""}>▶ Run on the Pi</button></p>`;
}

// The Pi's build for each loadout in use, in that loadout's attack style.
export function piBuildsHtml(result, data, cartButton, coins = shortCoins) {
    if (!result?.builds?.length) return "";
    let html = labyInfo("pi-builds", `For every loadout the check picks for some room type – one per attack style, a 🌀 Labyrinth loadout standing in for the others of its style: starting from what it wears, every piece of gear, ability and book within your
      budget (${coins(result.builds.find((b) => b.build)?.build.budget || 0)}) tried against the room types weak to its attack style – as <b>Build a loadout yourself</b> does. Worked out ${whenText(result.at)}.`);
    for (const b of result.builds) {
        const title = `<b>${esc(b.setupName)}</b> <span class="mwia-dim">(${cap(b.style)}: ${monstersFor(data, b.style).map((h) => esc(monsterName(h))).join(", ") || "no room type"})</span>`;
        if (b.error || !b.build) html += `<div class="mwia-reco">${title}: <span class="mwia-bad">${esc(b.error || "no result")}</span></div>`;
        else html += builtHtml(b.build, b.reused && b.builtAt ? `${title} <span class="mwia-dim" title="The loadout, crates and budget are as they were: its build is kept (a week at most; ▶ on the Pi builds all again)">· built ${whenText(b.builtAt)}</span>` : title, cartButton, coins, b.setupId);
    }
    const line = result.builds.map((b) => `${esc(b.setupName)}: ${b.build ? buildLine(b.build, coins) : "no result"}`).join(" · ");
    return labySection("pi-builds", "Upgrades for each loadout", line, html);
}

// Your attempts, as the log kept them (labyrinth-log.js): per monster or skill how often you
// won against the chance the advisor gave, and the latest few.
const OUTCOME = { win: "✅ won", loss: "✖ lost", shroud: "🌫 shrouded", cleared: "cleared" };
function attemptName(a) {
    return a.type === "combat" ? monsterName(`/monsters/${a.what}`) : cap(a.what);
}
const xpText = (x) => (x >= 10000 ? `${(x / 1000).toFixed(1)}k` : String(Math.round(x)));

export function attemptsHtml(summary, recent) {
    let html = "";
    if (!summary.length) {
        return labySection("attempts", "Your attempts", "none logged yet", `<p class="mwia-dim">Each room you fight or skill in the Labyrinth is logged here from now on (and sent to your Pi when it takes them):
          won, lost or shrouded, at what room level, with your levels, the loadout chosen for it, crates and shop upgrades, and the chance the advisor gave it.</p>`);
    }
    const levels = (s) => (s.minLevel === null ? "–" : s.minLevel === s.maxLevel ? String(s.minLevel) : `${s.minLevel}–${s.maxLevel}`);
    html += `<table class="mwia-table"><thead><tr><th>Room</th><th title="Room levels tried">Level</th><th title="Fights or skilling tries (shrouds not counted)">Tries</th>
      <th title="Share of the tries won">Won</th><th title="The advisor's average chance for those tries (combat: with the loadout the last check found best)">Advisor said</th><th title="Rooms shrouded">🌫</th><th title="XP a cleared room gave, on average (in its skill; a combat room's in all its combat skills) – logged since v0.114.0">XP</th></tr></thead><tbody>
      ${summary.map((s) => `<tr><td>${esc(attemptName(s))}</td><td>${levels(s)}</td><td>${s.tries}</td><td>${s.won === null ? "–" : `${pctText(s.won)} <span class="mwia-dim">(${s.wins}/${s.tries})</span>`}</td>
        <td>${s.predicted === null ? "–" : pctText(s.predicted)}</td><td>${s.shrouds || ""}</td><td>${s.xpPerWin === null ? "–" : xpText(s.xpPerWin)}</td></tr>`).join("")}</tbody></table>`;
    html += `<details class="mwia-skill-sec"><summary>The latest ${recent.length}</summary><ol class="mwia-plan">${recent
        .map((a) => `<li>${new Date(a.at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · floor ${a.floor} · Lv.${a.level} ${esc(attemptName(a))}: ${OUTCOME[a.outcome] || a.outcome}${a.xp ? ` · +${xpText(Object.values(a.xp).reduce((sum, x) => sum + x, 0))} XP` : ""}${a.loadout?.name ? ` · ${esc(a.loadout.name)}` : ""}${a.predicted ? ` · advisor ${pctText(a.predicted.win)}${a.predicted.forChosen === false ? " (another loadout)" : ""}` : ""}${a.late ? ` <span class="mwia-dim" title="Found on login: it happened while the game was closed">(late)</span>` : ""}</li>`)
        .join("")}</ol></details>`;
    const tries = summary.reduce((sum, x) => sum + x.tries, 0);
    const wins = summary.reduce((sum, x) => sum + (x.wins || 0), 0);
    return labySection("attempts", "Your attempts", `${tries} tr${tries === 1 ? "y" : "ies"} logged, ${tries ? pctText(wins / tries) : "–"} won`, html);
}

// The skip levels for the game's automation ("Skip if room level is above my skill level by ≥ N"):
// per room type the highest room level you clear by the rule, and the value to set.
// advice: labyrinth-marks.js's skipAdviceNow(); maxAttempts: the game's Max attempts per room.
export function skipHtml(advice, settings, maxAttempts, runs = null) {
    const rule = advice?.rule;
    const fromRuns = bestRule(runs);
    let html = `${labyInfo("skip", `The game's automation skips a room whose level is above yours by the value set for its room type. Set so it only tries rooms you
      clear at least <b>this often within this many tries</b> – the rest it goes around or shrouds – then <b>Max attempts per room</b> can go up without wasting
      time on rooms you don't get past. On the game's Labyrinth → Automation tab each row gets 👉 the value to set (✓ when it is set), and
      <b>✎ Fill in … skip levels</b> above the table fills them in row by row (Edit and the value) – you tap the game's Save, as the game takes a setting only from a real tap.`)}
      <div class="mwia-settings">
        <label title="The share of the rooms you should clear within the tries">Clear at least <input data-setting="labySkipTarget" type="number" min="50" max="99.9" step="1" size="3" value="${rule ? Math.round(1000 * rule.target) / 10 : 95}">%</label>
        <label title="How many tries the share counts on – usually the game's Max attempts per room">within <input data-setting="labySkipTries" type="number" min="1" max="20" step="1" size="2" value="${rule ? rule.tries : 3}"> tries</label>
        <label title="A skip level set this close to the advice is left as it is – a level or so is mostly the simulation's noise. 0: always the exact value">leave values within ±<input data-setting="labySkipSlack" type="number" min="0" max="20" step="1" size="2" value="${rule ? rule.slack : SKIP_SLACK}"></label></div>`;
    const title = "Skip levels for the automation";
    if (!advice) return labySection("skip", title, "needs the game's Labyrinth", html + `<p class="mwia-dim">Needs the game's data and your character – open the game's Labyrinth once.</p>`);
    // The whole runs on the Pi (How far do you get?): a rule that brings more tokens a run with your torches.
    if (fromRuns?.better) {
        const b = fromRuns.best;
        const how = b.target === null ? `Set every skip level to ${SKIP_NEVER} and Max attempts per room to ${b.tries} in the game.` : `<button class="mwia-btn" data-action="laby-rule" data-target="${Math.round(1000 * b.target) / 10}" data-tries="${b.tries}">Use it</button>`;
        html += `<p>🎯 For your torches, <b>${esc(b.label)}</b> brings about ${b.tokensMore.toFixed(1)} tokens and ${b.chests.toFixed(1)} treasure rooms a run more than the skip levels you have now (whole runs on your Pi). ${how}</p>`;
    }
    const fewTries = maxAttempts !== null && maxAttempts !== undefined && maxAttempts < rule.tries;
    if (fewTries) html += `<p class="mwia-warn">⚠ The automation gives a room ${maxAttempts} attempt${maxAttempts === 1 ? "" : "s"} (Max attempts per room in the game); these levels count on ${rule.tries} – raise it to ${rule.tries}.</p>`;
    const name = (r) => (r.type === "combat" ? monsterName(r.hrid) : cap(r.skill));
    const levelCell = (r) => (r.baseLevel !== undefined && r.baseLevel !== r.myLevel ? `<span title="${r.baseLevel} + ${r.myLevel - r.baseLevel} from the crate">${r.myLevel}</span>` : `${r.myLevel}`);
    const rows = advice.rows.map((r) => `<tr><td>${esc(name(r))}${r.loadout ? ` <span class="mwia-dim">${esc(r.loadout)}</span>` : ""}</td><td>${levelCell(r)}</td>
      <td>${r.highest === null ? "–" : `Lv.${r.highest}`}</td><td><b>≥ ${r.value}</b></td></tr>`);
    html += `<table class="mwia-table"><thead><tr><th>Room</th><th title="The level the game compares the room with: your level plus the run's crate (tea crate for skilling; coffee crate on every combat skill, for combat)">Your level</th>
      <th title="The highest room level you clear ${Math.round(1000 * rule.target) / 10}% of the time within ${rule.tries} tries">Tried up to</th><th title="Skip if room level is above my skill level by ≥ this">Skip if above by</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
    if (!advice.checkedAt) html += `<p class="mwia-dim">Combat rooms need a <b>Check the rooms</b> first.</p>`;
    html += labyInfo("skip-how", `Skilling rooms: worked out exactly with your level and buffs, the run's tea crate and the best of your loadouts for the skill (shown beside it –
      the game's Automation table says 👉 Pick when the loadout set for the skill isn't it). Combat rooms: from the last <b>Check the rooms</b>, with the loadout it found best
      (put it on for the room type). "Your level" is what the game compares a room with: your level plus the run's crate – the tea crate's levels for a skilling room, and for
      a combat room the combat level with the coffee crate's levels on every combat skill (${advice.baseCombatLevel ?? advice.combatLevel} → ${advice.combatLevel}).
      A value of ${SKIP_NEVER} never skips.`, "Where the values come from");
    const line = fewTries ? `<span class="mwia-warn">⚠ Max attempts per room is ${maxAttempts} – raise it to ${rule.tries}</span>` : `clear ${Math.round(1000 * rule.target) / 10}% within ${rule.tries} tries, ${advice.rows.length} room types`;
    return labySection("skip", title, line, html);
}

export function renderLabyrinth({ lab, improve, build, profileOf, data, settings, busy, settingsHtml, slotted, setupsNote, cartButton, coins = shortCoins, attempts = "", runs = "", skip = "", shop = "", pi = "", piBuilds = "" }) {
    const level = roomLevelSetting(settings);
    let html = `<div class="mwia-laby-top"><button class="mwia-link" data-action="laby-sections" title="Show or fold every section">${allOpen() ? "▸ Fold all" : "▾ Open all"}</button>
      ${labyInfo("about", `<p>Simulates your combat loadouts against each of the ten Labyrinth monsters, room level by room level, as the game fights a combat room:
      1 against 1, scaled to the room level, from full HP and mana, <b>no food or drinks</b> (only the crates you open on entry) and <b>2 minutes</b> to win.
      The game's Labyrinth automation can put on a loadout for each room type, so every monster is judged with the loadout that does best against it.</p>
      <p>Each monster hardly dodges one or two attack styles and takes far more of one damage type (<b>Weak to</b>): the Labyrinth wants
      magic for some rooms, ranged for others and melee (stab, slash or smash) for the rest. Single-target damage is what counts in a 1-against-1 room.
      Shrouds clear a room without a fight (Basic: 2% fail chance per level above 50, Advanced above 100, Expert never fails).
      Floors are rough (floor 1 ≈ room level ${FLOOR_ONE_LEVEL}, +${FLOOR_STEP} a floor; rooms on a floor differ). Estimates from the community simulator's Labyrinth rules – the game can differ.</p>`, "How the rooms are simulated")}</div>
      ${pi}${settingsHtml(["accuracy"])}${setupsNote}
      <div class="mwia-settings">${crateSelect(settings, "coffee", slotted.coffee)}${crateSelect(settings, "food", slotted.food)}${floorSelect(level)}
      <label title="The room level to judge the rooms at; changing it needs no new simulation">Room level
        <input data-setting="labyLevel" type="number" min="1" max="300" step="1" size="4" value="${level}"></label></div>
      <button class="mwia-btn" data-action="laby-check" ${busy ? "disabled" : ""}>Check the rooms</button>`;
    if (lab) {
        const crates = Object.entries(lab.crates).filter(([k, t]) => t && CRATE_KINDS[k]).map(([k, t]) => `${cap(t)} ${CRATE_KINDS[k]}`);
        const shop = Object.entries(lab.crates.shop || {}).map(([k, level]) => `${SHOP_COMBAT[k]?.label.replace("1%", `${level}%`) || k}`);
        if (shop.length) crates.push(`the shop's ${shop.join(", ")}`);
        html += `<p class="mwia-dim">Simulated with ${crates.length ? crates.join(" and ") : "no crates"}, ${lab.rooms} rooms per monster and room level, ${lab.setups.length} loadout${lab.setups.length === 1 ? "" : "s"}${lab.fromPi ? ` – worked out on your Pi ${whenText(lab.fromPi)}` : ""}.</p>`;
        html += summaryHtml(lab, level);
        html += roomGuide(lab, data, level);
        const safe = lab.monsters.filter((m) => m.safe !== null).length;
        html += labySection("rooms", "Every room type in detail", `weaknesses, your hit, safe and 50% levels, win times – ${safe} of ${lab.monsters.length} safe somewhere`, monsterTable(lab, profileOf, data, level, improve) + loadoutMatrix(lab));
        html += labySection("improve", "What should I improve?", improveLine(improve), `<button class="mwia-btn" data-action="laby-improve" ${busy ? "disabled" : ""}>${improve ? "Test again" : "What should I improve?"}</button>${improve ? improveHtml(improve) : ""}`);
    }
    html += piBuilds;
    html += skip;
    html += shop;
    html += runs;
    html += buildHtml(build, data, settings, busy, settingsHtml, cartButton, coins);
    html += attempts;
    html += labySection("tools", "Tools", "📋 read the game's Labyrinth for a report", `<p class="mwia-dim">For marks on the game's Labyrinth map and its automation the script learns how the game shows the Labyrinth: it keeps what the game sends about it while you play. After a run (or with the Labyrinth
      open – on its Automation tab for the per-room settings), tap this and paste the report into the chat – it only reads, nothing is changed.</p>
      <button class="mwia-btn" data-action="laby-read">📋 Read the game's Labyrinth</button>`);
    return html;
}

export function labyrinthExportLines(lab, improve, build, settings) {
    const lines = [];
    const level = roomLevelSetting(settings);
    if (lab) {
        lines.push(`Crates: coffee ${lab.crates.coffee || "none"}, food ${lab.crates.food || "none"} · room level ${level} · loadouts ${lab.setups.map((s) => s.name).join(", ")}`);
        for (const m of lab.monsters) {
            lines.push(`${monsterName(m.hrid)} (${m.setupName}): safe up to ${m.safe ?? "<5"} · 50% at ${m.half === null ? "<5" : Math.round(m.half)} · at ${level}: ${pctText(winAt(m.curve, level))}`);
        }
    }
    if (improve) for (const c of improve.candidates.filter((c) => improvable(c) && c.levels >= 0.5).sort((a, b) => b.levels - a.levels)) lines.push(`Work on: ${c.label} ≈ +${c.levels.toFixed(1)} room levels`);
    if (build) {
        lines.push(`Built ${build.style} loadout for ${shortCoins(build.spent)}${build.starter ? ` with ${itemName(build.starter.hrid)}` : ""}: ${build.picks.map((p) => (p.kind === "triggers" ? "no triggers" : p.kind === "abilityOrder" ? "order " + p.order.map(abilityName).join(">") : p.kind === "trigger" ? `${abilityName(p.hrid)} triggers ${triggerText(p.triggers)}` : p.kind === "dropAll" ? "no abilities" : p.kind === "drop" ? "without " + abilityName(p.hrid) : p.kind === "gear" ? itemName(p.hrid) + (p.enhancementLevel ? " +" + p.enhancementLevel : "") : abilityName(p.hrid) + (p.kind === "abilityLevel" ? ` ${p.level}` : ""))).join(", ") || "nothing"}`);
        for (const m of build.after) lines.push(`  ${monsterName(m.hrid)}: 50% at ${m.half === null ? "<5" : Math.round(m.half)}`);
    }
    return lines;
}
