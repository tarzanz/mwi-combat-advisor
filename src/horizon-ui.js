// The 📈 Plan tab: the N-day plan the Pi worked out (src/horizon.js), what to
// do in the next 8 hours, how the best plans compare with earning the most
// every block and with keeping to the skill that earns now, and each plan
// step by step.

import { itemName } from "./game-data.js";
import { SKILLING_SKILLS } from "./skilling.js";
import { esc, shortCoins } from "./format.js";
import { horizonOptions, horizonState, markHorizonSeen } from "./horizon-sync.js";

const DAY_CHOICES = [7, 14, 30, 60, 90];
const LEVEL_DAY_CHOICES = [0, 3, 7, 14, 30];

const coins = (n) => (n < 0 ? "−" : "") + shortCoins(Math.abs(n));
const signed = (n) => (n >= 0 ? "+" : "−") + shortCoins(Math.abs(n));
const skillLabel = (hrid) => {
    const name = String(hrid || "").split("/").pop();
    return name.charAt(0).toUpperCase() + name.slice(1);
};
const dayText = (d) => {
    const rounded = Math.round(d * 3) / 3;
    const whole = Math.floor(rounded + 1e-9);
    const third = Math.round((rounded - whole) * 3);
    return third ? `${whole}${third === 1 ? "⅓" : "⅔"}` : String(whole);
};
function ago(ms) {
    if (!ms) return "—";
    const minutes = Math.round((Date.now() - ms) / 60000);
    if (minutes < 1) return "just now";
    if (minutes < 90) return `${minutes} min ago`;
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} days ago`;
}
function inTime(ms) {
    const minutes = Math.round((ms - Date.now()) / 60000);
    if (minutes <= 0) return "now";
    if (minutes < 90) return `in ${minutes} min`;
    return `in ${Math.round(minutes / 60)} h`;
}
// An item at its +level, and a house room by its id ("/house_rooms/log_shed" → Log Shed).
const plusName = (hrid, level) => `${esc(itemName(hrid))}${level ? ` +${level}` : ""}`;
const roomName = (hrid) => String(hrid || "").split("/").pop().split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
// One purchase as a line: day (null: the next 8 hours, said as an order), what is bought or built, what is sold.
function purchaseText(x, day) {
    const when = day === null ? "" : `Day ${dayText(day)}: `;
    const verb = (word) => (day === null ? word.charAt(0).toUpperCase() + word.slice(1) : word);
    const gain = ` (+${coins(x.gainPerDay)}/day)`;
    if (x.kind === "house") return `🏠 ${when}${verb("build")} the ${esc(roomName(x.roomHrid))} to level ${x.level} for ${coins(x.price)}${gain}`;
    const icon = x.gear ? "👕" : "🛠";
    const what = day === null ? `<b>${plusName(x.itemHrid, x.level)}</b>` : plusName(x.itemHrid, x.level);
    const sold = x.sold ? `, sell ${plusName(x.sold, x.soldLevel)} for ${coins(x.resale)}` : "";
    return `${icon} ${when}${x.owned ? `${verb("put on")} ${what} (you have it)` : `${verb("buy")} ${what} for ${coins(x.price)}`}${sold}${gain}`;
}
// The plan's skill limit as a word: null for every skill.
const limitOf = (options) => (options?.skill ? skillLabel(options.skill) : null);
const teaText = (teas) => (teas?.length ? teas.map((t) => esc(itemName(t))).join(", ") : "no teas");

function settingsHtml(settings) {
    const o = horizonOptions(settings);
    const option = (value, label, current) => `<option value="${value}" ${String(current) === String(value) ? "selected" : ""}>${label}</option>`;
    return `<div class="mwia-settings">
      <label title="How far ahead the plan looks.">Days <select data-setting="horizonDays">${DAY_CHOICES.map((d) => option(d, `${d} days`, o.days)).join("")}</select></label>
      <label title="Plan with every gathering and production skill, or keep to one: its jobs, tools, clothes and house room only.">Skill <select data-setting="horizonSkill">${option("all", "All skills", o.skill || "all")}${SKILLING_SKILLS.map((name) => option(name, skillLabel(name), o.skill || "all")).join("")}</select></label>
      <label title="Levels can't be sold, so the plan counts what the character can earn a day at the end, this many times, on top of what it is worth. With 0 a plan never trains near its end.">Levels worth <select data-setting="horizonLevelDays">${LEVEL_DAY_CHOICES.map((d) => option(d, d ? `${d} days of income` : "nothing", o.levelDays)).join("")}</select></label>
      <button class="mwia-btn" data-action="horizon-run" title="Send your character to the Pi now and have it work the plan out (it takes the Pi a minute or two).">▶ Plan now</button>
    </div>`;
}

function statusHtml(st, settings) {
    const lines = [];
    const plan = st.plan;
    if (plan) {
        const o = horizonOptions(settings);
        const planSkill = plan.options?.skill ? String(plan.options.skill).split("/").pop() : null;
        const changed = plan.options && (plan.options.days !== o.days || plan.options.levelDays !== o.levelDays || planSkill !== o.skill);
        lines.push(`Worked out ${ago(plan.at)} (${Math.round((plan.ms || 0) / 100) / 10} s on the Pi, ${plan.weighed ? `${plan.weighed.toLocaleString("en-US")} plans weighed, ${plan.tried} simulated` : `${plan.tried} plans tried`}) from your character as it was ${ago(plan.snapshotAt)}${changed ? ` – <b>with other settings</b> (${limitOf(plan.options) || "all skills"}, ${plan.options.days} days, levels worth ${plan.options.levelDays} days): tap ▶ Plan now` : ""}.`);
    }
    if (st.waiting) lines.push(`<span class="mwia-warn">⏳ The Pi is working the plan out…</span>`);
    else if (st.status?.running) lines.push(`<span class="mwia-warn">⏳ The Pi is working the plan out…</span>`);
    else if (st.status?.next) lines.push(`Next plan ${inTime(st.status.next)}.`);
    if (st.status?.error) lines.push(`<span class="mwia-bad">The Pi's last try failed: ${esc(st.status.error)}</span>`);
    if (st.error) lines.push(`<span class="mwia-bad">${esc(st.error)}</span>`);
    return lines.length ? `<p class="mwia-dim">${lines.join(" ")}</p>` : "";
}

// The clothes a job is worked in (its loadout), as a short line.
const gearText = (gear, before = " · ") => (gear?.length ? `${before}<span class="mwia-dim">👕 ${gear.map((h) => esc(itemName(h))).join(", ")}</span>` : "");

function firstHtml(plan, best) {
    const first = best.first;
    if (!first?.jobs?.length) return `<p>Nothing pays right now – the plan has no job for the next ${plan.options.blockHours} hours.</p>`;
    const jobs = first.jobs.slice().sort((x, y) => y.hours - x.hours);
    const rows = jobs.map((j) => `<li><b>${esc(j.name)}</b> (${skillLabel(j.skill)}) – ${Math.round(j.hours * 10) / 10} h, about ${j.actions.toLocaleString("en-US")} actions, ${teaText(j.teas)}; ${coins(j.goldPerHour)}/h, ${j.xpPerHour.toLocaleString("en-US")} XP/h${gearText(j.gear, "<br>")}</li>`).join("");
    const buys = best.purchases.filter((x) => x.day === 0).map((x) => `<li>${purchaseText(x, null)}</li>`).join("");
    const idle = first.idle > 0.1 ? `<li class="mwia-dim">${Math.round(first.idle * 10) / 10} h left: your coins or the market don't carry more.</li>` : "";
    return `<p><b>The next ${plan.options.blockHours} hours:</b></p><ul>${buys}${rows}${idle}</ul>`;
}

// The best plan against the two to compare with, in one sentence each.
function compareHtml(plan) {
    const best = plan.plans[plan.best];
    const out = [];
    const against = (index, label) => {
        if (index < 0 || index === plan.best) return;
        const other = plan.plans[index];
        const diff = (n) => (n >= 0 ? `${coins(n)} more` : `${coins(-n)} less`);
        out.push(`${label} (<i>${esc(other.name)}</i>): ${diff(best.gain - other.gain)} in ${plan.options.days} days, ${diff(best.endRate - other.endRate)} a day at the end`);
    };
    against(plan.only, "Against keeping to what earns now");
    against(plan.baseline, "Against earning the most every block");
    if (plan.cautiousBest !== null && plan.cautiousBest !== undefined) out.push(`<span class="mwia-warn">With cautious prices (buying at the week's upper quartile, selling at its lower) <i>${esc(plan.plans[plan.cautiousBest].name)}</i> does best – the choice is close.</span>`);
    if (best.noCommunity) {
        const lost = best.gain - best.noCommunity.gain;
        out.push(`Without the community buffs it would be ${signed(best.noCommunity.gain)} (${coins(lost)} less, ${Math.round((lost / Math.max(1, Math.abs(best.gain))) * 100)}%).`);
    }
    if (plan.noCommunityBest !== null && plan.noCommunityBest !== undefined) out.push(`<span class="mwia-warn">Without the community buffs <i>${esc(plan.plans[plan.noCommunityBest].name)}</i> would do best – this plan leans on them.</span>`);
    return out.length ? `<ul>${out.map((line) => `<li>${line}</li>`).join("")}</ul>` : "";
}

function sparkline(values) {
    if (!values?.length || values.length < 2) return "";
    const low = Math.min(...values);
    const high = Math.max(...values);
    const span = high - low || 1;
    const points = values.map((v, i) => `${(i / (values.length - 1)) * 100},${28 - ((v - low) / span) * 26}`).join(" ");
    return `<svg class="mwia-horizon-spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-label="Worth day by day"><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`;
}

function stepsHtml(p) {
    const segs = p.segments.map((s) => {
        const xp = Object.entries(s.xp).map(([skill, amount]) => `${skillLabel(skill)} ${shortCoins(amount)} XP`).join(", ");
        const also = s.also.length ? ` <span class="mwia-dim">(also ${s.also.slice(0, 4).map(esc).join(", ")}${s.also.length > 4 ? ", …" : ""} when the first can't fill the hours)</span>` : "";
        return `<tr><td>Day ${dayText(s.from)}–${dayText(s.to)}</td><td><b>${esc(s.name)}</b>${s.skill ? ` (${skillLabel(s.skill)})` : ""}${also}<br><span class="mwia-dim">${teaText(s.teas)}${s.tool ? ` · ${esc(itemName(s.tool))}` : ""}</span>${gearText(s.gear)}</td><td class="mwia-num">${coins(s.gold)}</td><td>${xp}</td></tr>`;
    }).join("");
    const buys = p.purchases.map((x) => `<li>${purchaseText(x, x.day)}</li>`).join("");
    const levels = Object.entries(p.levels).map(([skill, [from, to]]) => `${skillLabel(skill)} ${from} → ${to}`).join(", ");
    const house = Object.entries(p.house || {}).map(([room, [from, to]]) => `${esc(roomName(room))} ${from} → ${to}`).join(", ");
    return `<table class="mwia-horizon-steps"><thead><tr><th>When</th><th>Job</th><th>Gold</th><th>XP</th></tr></thead><tbody>${segs}</tbody></table>
      ${buys ? `<p><b>Tools, clothes and house</b></p><ul>${buys}</ul>` : ""}
      ${levels ? `<p><b>Levels</b>: ${levels}</p>` : ""}
      ${house ? `<p><b>House</b>: ${house}</p>` : ""}
      <p class="mwia-dim">Worth day by day: ${sparkline(p.worthByDay)}</p>`;
}

function plansHtml(plan) {
    return plan.plans.map((p, i) => {
        const tags = [i === plan.best ? "📈 best" : "", i === plan.baseline ? "earn the most" : "", i === plan.only ? "what earns now" : ""].filter(Boolean).join(" · ");
        const cautious = [p.cautious ? `cautious ${signed(p.cautious.gain)}` : "", p.noCommunity ? `no community buffs ${signed(p.noCommunity.gain)}` : ""].filter(Boolean).join(" · ");
        return `<details class="mwia-horizon-plan" ${i === plan.best ? "open" : ""}><summary><b>${esc(p.name)}</b>${tags ? ` <span class="mwia-dim">${tags}</span>` : ""}<br>
          <span class="mwia-num">${signed(p.gain)}</span> in ${plan.options.days} days · ${coins(p.endRate)}/day at the end · score ${coins(p.score)}${cautious ? ` · <span class="mwia-dim">${cautious}</span>` : ""}</summary>
          ${stepsHtml(p)}</details>`;
    }).join("");
}

function aboutHtml(plan) {
    const o = plan.options;
    const unknown = plan.unknownSales?.length ? ` No sales are known yet for ${plan.unknownSales.slice(0, 5).map((h) => esc(itemName(h))).join(", ")}${plan.unknownSales.length > 5 ? ", …" : ""}: the market takes any number of them.` : "";
    return `<details><summary class="mwia-dim">How the plan is worked out</summary><p class="mwia-dim">
      Time goes in ${o.blockHours}-hour blocks. In each the character runs the job that earns the most – or, while a plan trains a skill to a level where a job or tool unlocks, that skill's job with the most gold or the fastest XP; when your coins or the market cut a job short, the rest of the block goes to the next best one queued behind it (two jobs at most, none under an hour).
      Prices are the usual ones, not today's: the week's median ask to buy and to list at (never above 1.5× the usual bid), the median bid as the floor.
      The market takes ${Math.round(o.marketShare * 100)}% of what sells of an item a day: the rest waits in stock and sells first in later blocks; the same share caps what you can buy of a material.
      A better tool for the skill you work is bought when its extra gold over the days left (on a detour: until it ends) pays for it (less what it sells for again); the old one is sold at the bid. Any tier your level allows, at +0 or at a +level the market has had for sale this week (at its usual ask); it has to pay back before the skill reaches the next tier when that tier is for sale at the same +level or higher – enhancing it yourself isn't weighed.
      Each skill is worked in a loadout of its own: of each slot, the clothes, jewellery, charm or cape you own (worn or in the inventory) that earn the most on its best job – switch loadouts in the game as the plan switches skill. A piece for the skill you work is bought the same way as a tool, also at a +level (a lower level of the same piece is sold); what it replaces is kept for other skills. The pouch and task badges stay as they are.
      The skill's house room goes up a level when its extra gold over the days left pays for the coins and materials (at the ask, no more of a material than the market sells in a week); it can't be sold again.
      Worth = coins + tools and clothes at the bid for their +level + stock (at the bid for up to a day of sales, the shop price for the rest). The score adds ${o.levelDays} days of what the character earns a day at the end, so levels and house rooms count.
      Prices stay as they are now for the whole plan, and so do the community buffs${plan.community ? " – the best plans are also run without them (“no community buffs”)" : ""}.
      Plans compared: up to three detours – a skill to a level where a job, tool or clothes unlock (or a multiple of 5), earning in it or at its fastest XP – and then one skill to the end. Each skill is first run on its own to the end; any such plan is then valued by looking up those runs (a search over hundreds of thousands of plans), and the best few dozen are simulated as they are, with earning the most every block and keeping to each skill. A purchase made on a detour pays only until the detour ends. Of plans within 0.25% of the best, the simplest is shown first. ${o.skill ? `This plan keeps to ${esc(limitOf(o))}: other skills' jobs aren't weighed, and their levels stay as they are. ` : ""}Gathering and production only – no Enhancing, Alchemy or combat yet, and materials are bought, not gathered yourself.${unknown}
    </p></details>`;
}

export function renderHorizon(settings) {
    const st = horizonState();
    const o = horizonOptions(settings);
    let html = `<h3>📈 Plan ${o.days} days ahead${o.skill ? ` in ${skillLabel(o.skill)}` : ""}</h3>`;
    if (!st.linked) return html + `<p>The plan is worked out on your own Pi, a few times a day: link this browser to it first (the price box in the marketplace, <i>Chart and details</i>; setup in <code>pi/README.md</code>).</p>`;
    if (st.piOk && !st.makesPlans) return html + `<p>Your Pi doesn't make plans: it needs <code>MWIA_ORDERS=1</code> in <code>pi/.env</code> and the newest server (<code>git pull && docker compose up -d --build</code> in <code>pi/</code>).</p>`;
    html += settingsHtml(settings) + statusHtml(st, settings);
    const plan = st.plan;
    if (!plan?.plans?.length) return html + `<p>No plan yet. ${st.makesPlans ? "Your character goes to the Pi with the next sync (every 15 minutes) and the plan comes 10 minutes later – or tap <b>▶ Plan now</b>." : "Waiting for the Pi…"}</p>`;
    markHorizonSeen();
    const best = plan.plans[plan.best];
    const limit = limitOf(plan.options);
    html += `<div class="mwia-horizon-best"><p>📈 <b>${esc(best.name)}</b>${limit && !best.phases?.length ? ` in ${esc(limit)}` : ""}: ${signed(best.gain)} in ${plan.options.days} days, then ${coins(best.endRate)}/day.</p>${firstHtml(plan, best)}${compareHtml(plan)}</div>`;
    html += `<h3>Plans</h3>${plansHtml(plan)}${aboutHtml(plan)}`;
    return html;
}
