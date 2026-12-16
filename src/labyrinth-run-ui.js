// The Labyrinth tab's "How far do you get?": whole runs simulated on your Pi
// (labyrinth-run.js) – the floors you reach and the time they take, what takes you further
// (the shop's upgrades by tokens, skills by XP, supplies, settings, room levels against the
// monsters), what your own attempts say about the skilling formula, and room by room how
// far you get.

import { monsterName } from "./game-data.js";
import { esc, listRow } from "./format.js";
import { labyInfo, labySection } from "./laby-sections.js";
import { shopLevels, shopSteps } from "./labyrinth-shop.js";

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const pct = (x) => `${Math.round(100 * x)}%`;
const signed = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}`;
const short = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n)));
const when = (at) => new Date(at).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const roomName = (r) => (r.type === "combat" ? monsterName(`/monsters/${r.what}`) : cap(r.what));

// The shop's upgrades have a section of their own (🛒), the skip rules a table of their own.
const GROUPS = [
    ["skill", "Skills"],
    ["supply", "Supplies"],
    ["setting", "How you play, and the game's automation"],
    ["combat", "Combat rooms"],
];
// Changes worth a line: at least this many floors more on average.
const WORTH = 0.01;

function numberInput(key, value, min, max, label, title) {
    return `<label title="${esc(title)}">${label} <input data-setting="${key}" type="number" min="${min}" max="${max}" step="1" size="3" value="${value}"></label>`;
}
const hours = (minutes) => (minutes >= 90 ? `${(minutes / 60).toFixed(1)} h` : `${Math.round(minutes)} min`);
const signedMinutes = (minutes) => (Math.abs(minutes) < 1 ? "" : `${minutes > 0 ? "+" : "−"}${hours(Math.abs(minutes))}`);

function costText(c, result) {
    if (c.kind === "shop") {
        const can = c.affordable === null ? "" : c.affordable ? ` <span class="mwia-ok" title="You have ${result.setup.tokens} tokens">✓</span>` : ` <span class="mwia-dim" title="You have ${result.setup.tokens} tokens">(you have ${result.setup.tokens})</span>`;
        return `${c.tokens} tokens${can}`;
    }
    if (c.kind === "skill") return c.xp === null || c.xp === undefined ? "–" : `${short(c.xp)} XP`;
    if (c.kind === "combat") return `<span class="mwia-dim" title="How to get them: What should I improve? and Build a loadout, above and below">${c.loadout ? esc(c.loadout) : ""}</span>`;
    return c.note ? `<span class="mwia-dim">${esc(c.note)}</span>` : "";
}

// A change is listed when it is sure to take you further, or saves a few minutes a run without costing floors.
const listed = (c) => (c.sure && c.floors >= WORTH) || (c.minutes <= -3 && c.floors > -WORTH);

function candidateRows(result) {
    let html = "";
    let hidden = 0;
    for (const [kind, title] of GROUPS) {
        const all = result.candidates.filter((c) => c.kind === kind);
        const list = all.filter(listed);
        hidden += all.length - list.length;
        if (!list.length) continue;
        const extra = kind === "shop" && result.setup.tokens !== null ? ` <span class="mwia-dim">(you have ${result.setup.tokens} tokens)</span>` : "";
        html += `<tr><th colspan="5">${title}${extra}</th></tr>`;
        for (const c of list) {
            const further = c.sure && c.floors >= WORTH;
            const per = further && c.kind === "shop" && c.tokens ? ` <span class="mwia-dim" title="Floors more per 100 tokens">(${((100 * c.floors) / c.tokens).toFixed(2)} / 100 tokens)</span>` : "";
            html += `<tr><td>${esc(c.label)}</td><td title="± ${c.error.toFixed(2)}">${further ? signed(c.floors) + per : "–"}</td><td>${further ? pct(c.reach) : ""}</td><td>${signedMinutes(c.minutes)}</td><td>${costText(c, result)}</td></tr>`;
        }
    }
    return { html, hidden };
}

// What your own attempts say about the formula for skilling rooms.
function calibrationHtml(c) {
    if (!c?.tries) return "";
    const formula = `In the ${c.open} tries at skilling rooms that could go either way the formula expected ${c.expected} wins; you won ${c.won}.`;
    if (c.applied) return `<p><b>Fitted to your ${c.tries} logged skilling tries:</b> ${formula} They fit best with <b>${(100 * c.penalty).toFixed(2)}% success lost per level below the room</b> instead of the formula's 1% – used here and for the map's marks from now on, and fitted again with every run.</p>`;
    return `<p class="mwia-dim">${formula} ${c.open < 15 ? "Too few yet to tell whether the formula is off." : `They would fit ${(100 * c.best).toFixed(2)}% success lost per level below the room slightly better than the formula's 1%, not surely enough to use it.`}</p>`;
}

// run: labyrinth-run-sync.js's runsState(); setup: its runSetup(settings).
export function runsHtml({ run, setup }) {
    const title = "How far do you get?";
    let html = labyInfo("runs", `Whole runs, simulated on your Pi: floor after floor – a torch for each room entered, a lost try costs 2 minutes but no torch – with the skilling rooms'
      chance worked out and the combat rooms' taken from your last <b>Check the rooms</b>; then the same runs again with one thing changed at a time: a level of each
      shop upgrade, +5 and +10 in each skill, better crates, torches and shrouds, other settings, and room levels gained against the monsters.`);
    if (!run.linked) return labySection("runs", title, "needs your own Pi", html + `<p class="mwia-dim">Needs your own Pi with <code>MWIA_ORDERS=1</code> (see pi/README.md): the runs are worked out there, not in the browser.</p>`);
    const auto = setup.autoFloors ? `full automation up to floor ${setup.autoFloors}${setup.rushFloors ? `, rushing for the exit up to floor ${setup.rushFloors}` : ""}, ${setup.maxAttempts} attempt${setup.maxAttempts === 1 ? "" : "s"} a room, shrouds ${setup.shroudWhenStuck ? "when stuck" : "not used by it"}` : "no full automation";
    html += `<div class="mwia-settings">
      ${numberInput("labyPatience", setup.patience, 1, 99, "Tries a room by hand", "How many lost tries (2 minutes each) you give a room before you go another way. On the floors you play by hand a room can be tried again without a new torch.")}
      </div>
      <p class="mwia-dim">As set in the game: ${auto}; ${cap(setup.torchTier)} torches, ${cap(setup.shroudTier)} shrouds, ${setup.teaCrate ? `${cap(setup.teaCrate)} tea crate` : "no tea crate"}.</p>
      <button class="mwia-btn" data-action="laby-runs" ${run.waiting || !run.checked ? "disabled" : ""}>▶ Simulate runs</button>`;
    if (!run.checked) html += ` <span class="mwia-dim">Tap <b>Check the rooms</b> first: the combat rooms' chances come from it.</span>`;
    else if (run.waiting) html += ` <span class="mwia-dim">Your Pi is working on it (a minute or two; longer when it is busy with the 📈 plan)…</span>`;
    if (run.error) html += `<p class="mwia-bad">${esc(run.error)}</p>`;
    const result = run.result;
    // A result of an older version (other rules): simulate again.
    if (!result || result.now?.minutes === undefined) return labySection("runs", title, run.waiting ? "your Pi is working on it" : "▶ simulate whole runs on your Pi", html);

    const s = result.setup;
    const gets = result.now.tokens !== undefined ? ` A run brings ${result.now.chests.toFixed(1)} treasure rooms and about ${Math.round(result.now.tokens)} tokens, with ${result.now.torchesLeft.toFixed(0)} torches left.` : "";
    html += `<p><b>Now:</b> ${result.now.floors.toFixed(1)} floors cleared on average in about ${hours(result.now.minutes)}; you reach <b>floor ${result.target}</b> in <b>${pct(result.now.reach)}</b> of the runs${result.record.floor ? ` (your record: floor ${result.record.floor}${result.record.rooms ? `, ${result.record.rooms} rooms` : ""})` : ""}.${gets}
      <span class="mwia-dim">${result.runs} runs with ${s.torches} ${s.torchTier} torches, ${s.shrouds} ${s.shroudTier} shrouds, ${s.teaCrate ? `${cap(s.teaCrate)} tea crate` : "no tea crate"}, up to ${s.patience} tries a room by hand. ${when(result.at)}${result.checkedAt ? `, rooms checked ${when(result.checkedAt)}` : ""}.</span></p>`;
    const rec = result.recorded;
    if (rec && result.now.tokens !== undefined) html += `<p class="mwia-dim">Your ${rec.runs} recorded run${rec.runs === 1 ? "" : "s"} past floor 1: ${rec.floors.toFixed(1)} floors cleared, ${rec.chests.toFixed(1)} treasure rooms, ${Math.round(rec.tokens)} tokens, ${Math.round(rec.torchesLeft)} torches left on average – the simulation: ${result.now.floors.toFixed(1)}, ${result.now.chests.toFixed(1)}, ${Math.round(result.now.tokens)}, ${Math.round(result.now.torchesLeft)}.${result.now.torchesLeft - rec.torchesLeft > 15 ? " It ends with more torches than you do: by hand you spend them on rooms it gives up on, so what saves torches may be worth more than it shows." : ""}</p>`;
    if (result.now.walled >= 0.05) html += `<p>In <b>${pct(result.now.walled)}</b> of the runs you end with torches left (${result.now.left.toFixed(0)} on average): no way down is left but through rooms you don't get past in ${s.patience} tries, and no shroud that works on them. More torches don't help then – shrouds, levels and combat do.</p>`;
    if (result.shroud) html += `<p>By hand, <b>shroud a room in your way that you'd get past less than ${pct(result.shroud.below)} of the time</b> within your tries; otherwise try again or go around.</p>`;
    html += calibrationHtml(result.calibration);

    html += `<table class="mwia-table"><thead><tr><th>Floor</th><th title="Rooms on the floor, and their room levels${result.model.learnedFloors.length ? " (✓: as your recorded runs showed them)" : ""}">Rooms</th><th title="Share of the runs that get to this floor">Reached</th><th title="Torches spent on the floor, on average: one for each room entered">Torches</th><th title="Time spent on the floor, on average: 2 minutes a lost try, about a minute a won room">Time</th></tr></thead><tbody>
      ${result.reach.filter((f) => f.share >= 0.005).map((f) => `<tr><td>${f.floor}${f.floor === result.record.floor ? ` <span class="mwia-dim">(your record)</span>` : ""}</td><td>${f.rooms} <span class="mwia-dim">Lv.${f.levels[0]}–${f.levels[1]}${f.learned ? " ✓" : ""}</span></td><td>${pct(f.share)}</td><td>${f.torches.toFixed(0)}</td><td>${hours(f.minutes)}</td></tr>`).join("")}</tbody></table>`;

    html += rulesHtml(result);
    const rows = candidateRows(result);
    html += `<p><b>What takes you further</b> (whole runs)</p>`;
    html += rows.html
        ? `<table class="mwia-table"><thead><tr><th>Change</th><th title="Floors cleared more on average, on the same floors with the same luck">Floors more</th><th title="Share of the runs that then reach floor ${result.target}">Reach floor ${result.target}</th><th title="Time a run takes more or less">Time</th><th>Costs</th></tr></thead><tbody>${rows.html}</tbody></table>`
        : `<p class="mwia-dim">Nothing tried takes you measurably further.</p>`;
    if (rows.hidden) html += `<p class="mwia-dim">${rows.hidden} other changes made no difference that is sure (under ${WORTH} floors, or within the luck of ${result.runs} runs) and saved no time.</p>`;
    const seen = result.shroudsSeen;
    if (seen?.used) html += `<p class="mwia-dim">Better shrouds are counted by the wiki's rule (a shroud fails 2% per room level above its cap). In your recorded runs ${seen.used} shroud${seen.used === 1 ? " was" : "s were"} used above the cap and ${seen.worked} worked, where the rule expected about ${seen.expected}${seen.worked > seen.expected + 1 ? " – they may fail less than the rule says, and better shrouds then give less than shown" : ""}.</p>`;

    html += `<details class="mwia-skill-sec"><summary>Room by room</summary><table class="mwia-table"><thead><tr><th>Room</th><th title="The highest room level where you get past it at least half the time within your tries">Passed up to</th><th title="Tries a run">Tries</th><th title="Tries lost a run: 2 minutes each">Lost</th><th title="Shrouds used on it a run">🌫</th><th title="Rooms a run given up after your tries">Given up</th></tr></thead><tbody>
      ${result.rooms.map((x) => `<tr><td>${esc(roomName(x))}${x.loadout ? ` <span class="mwia-dim">${esc(x.loadout)}</span>` : ""}</td><td>Lv.${x.passes}</td><td>${x.tries.toFixed(1)}</td><td>${x.lost.toFixed(1)}</td><td>${x.shrouds ? x.shrouds.toFixed(1) : ""}</td><td>${x.gaveUp ? x.gaveUp.toFixed(2) : ""}</td></tr>`).join("")}</tbody></table>
      <p class="mwia-dim">The weakest first. A room type far below a floor's levels shows few tries: it is gone around or shrouded.</p></details>`;

    const best = result.candidates.filter((c) => c.sure && c.floors >= WORTH).sort((a, b) => b.floors - a.floors)[0];
    const learned = result.model.rooms ? `${result.model.rooms} rooms of ${result.model.runs} recorded run${result.model.runs === 1 ? "" : "s"}${result.model.learnedFloors.length ? ` (floor${result.model.learnedFloors.length > 1 ? "s" : ""} ${result.model.learnedFloors.join(", ")} as recorded)` : " (too few yet to replace the assumed levels)"}` : "none recorded yet";
    html += `<p class="mwia-dim">As your recorded runs showed the game (${learned}): a torch for each room entered – treasure rooms and the way down too – and none for trying a room again; a shroud clears a room without a torch;
      the way down is in the bottom right corner; a floor has as many treasure rooms as its number. Assumed where not recorded: room levels 20 × floor … + 20, every room type as likely.
      Floors by hand are played as the advisor would – a treasure room in reach or a few rooms out of the way first, then the cheapest way down, trying again or going around, a shroud where it saves the most, and with no way down the torches left on the rooms in reach – so they show what careful play gets, not what you did.
      Rewards: 5 × the floor in tokens for each way down and the floor's number for each treasure room (Purdora's boxes not counted). Floors under full automation skip
      rooms as your skip levels in the game say. Beacons aren't counted; a change to gear, abilities or coffee and food crates needs a new <b>Check the rooms</b>.</p>`;
    const line = `floor ${result.target} in ${pct(result.now.reach)} of the runs, ${result.now.floors.toFixed(1)} floors on average${best ? ` · most: ${esc(best.label)} ${signed(best.floors)}` : ""}`;
    return labySection("runs", title, line, html);
}

// ---------- the skip rules ----------

const ruleKey = (target, tries) => `${target === null ? "never" : Math.round(1000 * target)}:${tries}`;

// The skip rules tried for the automation: per rule the tokens, treasure rooms and floors a run
// against the skip levels as set in the game now, the best (most tokens a run, surely) first.
// The rule that brings the most tokens a run, and whether it surely beats the one set: { best, mine, better } or null.
export function bestRule(result) {
    const rules = (result?.candidates || []).filter((c) => c.kind === "rule");
    if (!rules.length) return null;
    const best = [...rules].sort((a, b) => b.tokensMore - a.tokensMore || a.minutes - b.minutes)[0];
    const now = result.rule ? ruleKey(result.rule.target, result.rule.tries) : null;
    const mine = now ? rules.find((c) => ruleKey(c.target, c.tries) === now) || null : null;
    const better = best.tokensMore > 2 * (best.tokensError || 0) && (!mine || best.tokensMore - mine.tokensMore > 2 * (best.tokensError || 0)) && best !== mine;
    return { best, mine, better };
}

export function rulesHtml(result) {
    const rules = (result.candidates || []).filter((c) => c.kind === "rule");
    if (!rules.length) return "";
    const now = result.rule ? ruleKey(result.rule.target, result.rule.tries) : null;
    const sorted = [...rules].sort((a, b) => b.tokensMore - a.tokensMore || a.minutes - b.minutes);
    const best = sorted[0];
    const sure = (c) => c.tokensMore > 2 * (c.tokensError || 0);
    let html = `<p><b>Skip rule for the automation</b> <span class="mwia-dim">(floors under full automation: the rooms it tries, and Max attempts per room = the tries; against your skip levels as set in the game now${result.skipSent ? "" : " – not sent: none set"})</span></p><div class="mwia-rows">`;
    for (const c of sorted.slice(0, 8)) {
        const mine = now && ruleKey(c.target, c.tries) === now;
        const tokens = `<b>${c.tokensMore >= 0 ? "+" : "−"}${Math.abs(c.tokensMore).toFixed(1)}</b> tokens`;
        const line = `${c.chests >= 0 ? "+" : "−"}${Math.abs(c.chests).toFixed(2)} treasure rooms · ${signed(c.floors)} floors · torches left ${c.torchesLeft >= 0 ? "+" : "−"}${Math.abs(c.torchesLeft).toFixed(0)}${signedMinutes(c.minutes) ? ` · ${signedMinutes(c.minutes)}` : ""}${sure(c) ? "" : ` <span class="mwia-dim">(within the luck: ±${(2 * (c.tokensError || 0)).toFixed(1)})</span>`}`;
        const use = c.target === null ? "" : mine ? `<span class="mwia-dim">set</span>` : `<button class="mwia-btn" data-action="laby-rule" data-target="${Math.round(1000 * c.target) / 10}" data-tries="${c.tries}" title="Make this the rule the skip levels are set by (then ✎ Fill in the skip levels and set Max attempts per room to ${c.tries} in the game)">Use</button>`;
        html += listRow(`${esc(c.label)}${mine ? " ✓" : ""}`, `${tokens} <span class="mwia-dim">a run</span>`, line, use, c === best && sure(c) ? "mwia-ok" : "");
    }
    html += `</div>`;
    const mineRow = now ? rules.find((c) => ruleKey(c.target, c.tries) === now) : null;
    if (best && sure(best) && (!mineRow || best.tokensMore - mineRow.tokensMore > 2 * (best.tokensError || 0))) {
        const how = best.target === null ? `Set every skip level to ${100} (never skip) and Max attempts per room to ${best.tries} in the game.` : `<b>Use</b> it, then ✎ Fill in the skip levels and set Max attempts per room to ${best.tries} in the game.`;
        html += `<p>👉 <b>${esc(best.label)}</b> brings the most: about ${best.tokensMore.toFixed(1)} tokens and ${best.chests.toFixed(1)} treasure rooms a run more than the skip levels you have now. ${how}</p>`;
    }
    else html += `<p class="mwia-dim">No rule brings surely more than the skip levels you have now.</p>`;
    return html;
}

// ---------- the shop ----------

const perHundred = (c) => (c.tokens ? (100 * c.tokensMore) / c.tokens : 0);
const shopSure = (c) => c.tokensMore > 0 && c.tokensMore > 2 * (c.tokensError || 0);

// 🛒 Every upgrade of the Labyrinth shop, one level up at a time, by what it brings for its tokens.
// run: runsState(); info: characterInfo (the levels bought); tokens: the tokens you hold.
export function shopHtml({ run, info, tokens }) {
    const title = "🛒 Labyrinth shop";
    const steps = shopSteps(shopLevels(info || {}));
    let html = labyInfo("shop", `Every upgrade of the game's Labyrinth shop, <b>one level up</b> at a time, for the tokens that level costs. What it is worth is what a run brings
      more – tokens (5 × the floor for each way down, the floor's number for each treasure room, as your recorded runs show), treasure rooms and floors – from whole runs
      simulated on your Pi (<b>▶ Simulate runs</b> under How far do you get?): a skilling upgrade worked out, more torches and shrouds as runs with them, a combat
      upgrade with the room levels against each monster that <b>What should I improve?</b> measured for that level (the Pi's nightly combat check). They are listed
      by tokens back per 100 spent; <i>pays back</i> is the runs until it has brought its own cost. Those runs don't show – a shorter cooldown, more floors automated,
      beacons, XP – are listed below with what they give.`);
    if (!steps.length) return labySection("shop", title, "everything bought", html + `<p>Every upgrade is at its most.</p>`);
    const result = run?.result?.now?.tokens !== undefined ? run.result : null;
    const byKey = new Map((result?.candidates || []).filter((c) => c.kind === "shop").map((c) => [c.what, c]));
    const notRun = new Map((result?.shopNotRun || []).map((c) => [c.what, c]));
    const have = Number.isFinite(tokens) ? tokens : null;
    const rows = steps.map((step) => {
        const c = byKey.get(step.key);
        const fresh = c && c.from === step.from;
        return { step, c: fresh ? c : null, why: !result ? null : !c && notRun.get(step.key)?.from === step.from ? notRun.get(step.key).why : c && !fresh ? "bought since the runs were simulated – ▶ Simulate runs again" : !c ? "not in the last simulation – ▶ Simulate runs again" : null };
    });
    const ranked = rows.filter((r) => r.c && shopSure(r.c)).sort((a, b) => perHundred(b.c) - perHundred(a.c));
    const flat = rows.filter((r) => r.c && !shopSure(r.c));
    const other = rows.filter((r) => !r.c);
    const cost = (step) => {
        const afford = have === null ? "" : have >= step.tokens ? ` <span class="mwia-ok" title="You have ${have}">✓</span>` : "";
        return `${step.tokens} tokens${afford}`;
    };
    const name = (step) => `${esc(step.name)} ${step.from} → ${step.to} <span class="mwia-dim">${esc(step.step)}</span>`;
    // The ranking comes from the runs: the button is here too, with the Pi's answer when it failed.
    const button = `<button class="mwia-btn" data-action="laby-runs" ${run?.waiting || !run?.checked ? "disabled" : ""}>▶ Simulate runs</button>`;
    const state = !run?.linked ? "Needs your own Pi (see How far do you get?)."
        : run.waiting ? "Your Pi is simulating the runs…"
        : !run.checked ? "Tap <b>Check the rooms</b> first, then ▶ Simulate runs."
        : result ? `Ranked by runs simulated ${when(result.at)}.`
        : "<b>Not ranked yet:</b> ▶ Simulate runs to rank them by tokens a run back per 100 spent.";
    html += `<p>${have !== null ? `<span class="mwia-dim">You have ${have} tokens.</span> ` : ""}${state} ${run?.linked ? button : ""}</p>`;
    if (run?.error) html += `<p class="mwia-bad">${esc(run.error)}</p>`;
    if (ranked.length) {
        html += `<div class="mwia-rows">`;
        for (const { step, c } of ranked) {
            const back = c.tokensMore > 0 ? Math.ceil(step.tokens / c.tokensMore) : null;
            const combat = c.roomLevels !== undefined ? ` · ≈ +${c.roomLevels.toFixed(1)} room levels in fights` : "";
            html += listRow(name(step), cost(step), `<b>+${c.tokensMore.toFixed(2)}</b> tokens a run (${perHundred(c).toFixed(2)} per 100 spent${back ? `, pays back in ${back} runs` : ""}) · +${c.chests.toFixed(2)} treasure rooms · ${signed(c.floors)} floors${combat}`);
        }
        html += `</div>`;
    } else if (result) html += `<p>No upgrade brings surely more tokens a run.</p>`;
    if (flat.length) html += `<p class="mwia-dim">No sure gain in ${result.runs} runs: ${flat.map(({ step, c }) => `${esc(step.name)} ${step.from} → ${step.to} (${step.tokens} tokens; ${c.tokensMore >= 0 ? "+" : "−"}${Math.abs(c.tokensMore).toFixed(2)} ± ${(2 * (c.tokensError || 0)).toFixed(2)} a run${c.roomLevels !== undefined ? `, ≈ ${c.roomLevels >= 0 ? "+" : ""}${c.roomLevels.toFixed(1)} room levels in fights` : ""})`).join(", ")}.</p>`;
    if (other.length) {
        html += `<p class="mwia-dim" style="margin-bottom:0">${result ? "Not counted in the runs:" : "One level up of each, not ranked:"}</p><div class="mwia-rows">`;
        for (const { step, why } of other) html += listRow(name(step), cost(step), why ? `<span class="mwia-dim">${esc(why)}</span>` : "");
        html += `</div>`;
    }
    const top = ranked[0];
    const line = top ? `best for its tokens: ${esc(top.step.name)} ${top.step.from} → ${top.step.to} (${top.step.tokens} tokens)` : result ? "no upgrade brings surely more" : `${steps.length} upgrades, one level up each – ▶ Simulate runs to rank them`;
    return labySection("shop", title, line, html);
}

export function runsExportLines(result) {
    if (!result) return [];
    if (result.now?.minutes === undefined) return [];
    const lines = [`Runs: ${result.now.floors.toFixed(2)} floors on average in ${hours(result.now.minutes)}, floor ${result.target} reached in ${pct(result.now.reach)}, ${pct(result.now.walled)} end with torches left (${result.runs} runs, ${result.setup.torches} ${result.setup.torchTier} torches, ${result.setup.shrouds} ${result.setup.shroudTier} shrouds, automation to floor ${result.setup.autoFloors}, ${result.setup.patience} tries a room, ${result.model.rooms} rooms recorded)`];
    if (result.calibration?.tries) lines.push(`Skilling formula against ${result.calibration.tries} tries: expected ${result.calibration.expected} wins of ${result.calibration.open} open ones, won ${result.calibration.won}; fitted penalty ${(100 * result.calibration.best).toFixed(2)}% a level${result.calibration.applied ? " (used)" : ""}`);
    lines.push(`Floors reached: ${result.reach.filter((f) => f.share >= 0.005).map((f) => `${f.floor}: ${pct(f.share)}`).join(", ")}`);
    for (const c of result.candidates.filter(listed).slice(0, 15)) lines.push(`Further: ${c.label} ${signed(c.floors)} floors${signedMinutes(c.minutes) ? `, ${signedMinutes(c.minutes)}` : ""}${c.tokens ? ` for ${c.tokens} tokens` : ""}${c.xp ? ` for ${short(c.xp)} XP` : ""}`);
    return lines;
}
