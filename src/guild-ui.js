// Guild trials in the game's Guild panel (src/guild-trials.js does the sums):
// - Trials tab: where your skilling sign-up gives the guild the most points, with the sign-ups as
//   they are (other members at their sign-up level; their own pace once a past trial's stats were seen).
// - In Progress tab (and the Trials tab while a trial runs): the running tier's end at the pace seen,
//   and how far the time left gets.
// - Shop tab: the cheapest way to each guild credit, and what the next level of each shrine buff the
//   guild allows costs you.
// Everything is read from the game's own messages; nothing is sent.

import { onRawMessage, state } from "./game-state.js";
import { askPrice, getClientData, itemName, loadClientData, loadPrices, pricesStamp, sellValue } from "./game-data.js";
import { inventoryCounts } from "./plan-train.js";
import { setReactInput } from "./game-nav.js";
import { onPrefsApplied, prefsChanged } from "./synced-prefs.js";
import { allyByName, allyIndexByName, ensureAllies } from "./allies-ui.js";
import { planMake, quoteFor } from "./make-ui.js";
import { addToCart } from "./cart-ui.js";
import { esc, shortCoins } from "./format.js";
import { loadoutTalismans, wornTalismans } from "./talismans.js";
import { PATCH_AT } from "./labyrinth-skilling.js";
import { BASE_SUCCESS, GUILD_TOKEN, OLD_BASE_SUCCESS, TRIAL_SECONDS, TYPICAL_CHALLENGE, cheapestCredits, cheapestFor, gearRate, gearUnits, guildPlan, planBuffs, liveEstimate, liveRate, medianRate, memberFactors, nextBuffCosts, scaleOf, signupAdvice, tierWork, trialGear } from "./guild-trials.js";

// The finished trials' Stats, a week each (the last 6), kept on this device: what each member's
// factor is worked out from, with the gear the 📚 library has now.
// [{ week, at, parties: { trialHrid: { cleared, progress } }, levels: { id: level }, stats: [{ characterId, trialHrid, workDone, healingDone }] }]
const HISTORY_KEY = "mwia-trial-history";
const PLAN_KEY = "mwia-shrine-plan"; // { buffHrid: level } – the planner's targets, shared through the Pi
const RATES_KEY = "mwia-trial-rates"; // { skill: { rate, level, at } } – your own, measured in a trial
const G = { guild: null, characters: {}, names: {}, levels: {}, weekly: null, buildings: {}, buffs: {}, samples: [], live: null, pricesAsked: false, html: new WeakMap(), filled: new WeakSet(), win: null };

const readJson = (key, fallback) => {
    try {
        return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
    } catch {
        return fallback;
    }
};
const writeJson = (key, value) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        /* kept for this page */
    }
};

const TYPES = /^\{"type":"(init_character_data|guild_updated|guild_characters_updated|guild_trial_signup_updated|guild_trial_stats_updated|guild_buffs_updated|new_guild_skilling|guild_skilling_updated|end_guild_skilling)"/;

function onMessage(raw) {
    const type = TYPES.exec(raw.slice(0, 60))?.[1];
    if (!type) return;
    const m = JSON.parse(raw);
    if (type === "init_character_data" || type === "guild_updated") {
        if (m.guild !== undefined) G.guild = m.guild;
        if (m.guildWeeklyTrialSet) G.weekly = m.guildWeeklyTrialSet;
        if (m.guildBuildingLevelMap) G.buildings = m.guildBuildingLevelMap;
    }
    if (m.guildCharacterMap) G.characters = m.guildCharacterMap;
    if (m.guildSharableCharacterMap) G.names = Object.fromEntries(Object.entries(m.guildSharableCharacterMap).map(([id, c]) => [id, c.name]));
    if (m.guildTrialSignupLevelMap) G.levels = m.guildTrialSignupLevelMap;
    if (m.characterGuildBuffMap) G.buffs = m.characterGuildBuffMap;
    if (type === "guild_trial_signup_updated" && G.characters[m.characterId]) G.characters[m.characterId] = { ...G.characters[m.characterId], ...m };
    if (type === "guild_trial_stats_updated") saveTrialStats(m.guildTrialStatList || []);
    if (type === "new_guild_skilling" || type === "guild_skilling_updated") {
        if (G.live?.trialHrid !== m.trialHrid) G.samples = [];
        G.live = m;
        G.samples.push({ at: Date.now(), tier: m.tier, work: m.currentWorkValue || 0 });
        if (G.samples.length > 200) G.samples.splice(0, G.samples.length - 200);
        noteOwnRate(m);
    }
    if (type === "end_guild_skilling") G.live = null;
}

// A finished week's Stats, kept (once the week's trials are done: before that the levels and how
// far each got aren't the ones the Stats are about).
function saveTrialStats(list) {
    const week = G.guild?.currentWeekStartAt;
    let data = null;
    try {
        data = JSON.parse(G.guild?.currentTrialsData || "{}");
    } catch {
        data = null;
    }
    const done = data?.skilling ? data.skilling.status === "completed" : data?.combat?.status === "completed";
    if (!week || !list.length || !done) return;
    const parties = {};
    for (const [hrid, p] of Object.entries({ ...(data.skilling?.parties || {}), ...(data.combat?.parties || {}) })) if (p?.done) parties[hrid] = { cleared: p.highestTier || 0, progress: p.nextTierProgress || 0 };
    const levels = {};
    for (const [id, l] of Object.entries(G.levels)) if (l.skillingTrialLevel) levels[id] = l.skillingTrialLevel;
    const stats = list.filter((s) => s.workDone > 0 || s.healingDone > 0).map((s) => ({ characterId: s.characterId, trialHrid: s.trialHrid, workDone: s.workDone || 0, healingDone: s.healingDone || 0 }));
    const history = readJson(HISTORY_KEY, []).filter((h) => h.week !== week);
    history.push({ week, at: Date.now(), parties, levels, stats });
    history.sort((a, b) => String(a.week).localeCompare(String(b.week)));
    writeJson(HISTORY_KEY, history.slice(-6));
    G.learned = null;
}

// Your healing in a finished combat trial of this week, as the game's Stats count it (on yourself too).
export function myTrialHealing(trialHrid) {
    const week = G.guild?.currentWeekStartAt;
    const h = readJson(HISTORY_KEY, []).find((x) => x.week === week);
    const row = h?.stats.find((s) => String(s.characterId) === String(myId()) && s.trialHrid === trialHrid);
    return row ? row.healingDone : null;
}

// A member's trial gear in a skill: yours from the skilling loadout you signed up with (else the
// best of what you wear and your loadouts), the others' from the 📚 library (what they wore when
// logged – their tools always), else null (the median of their level stands in).
function gearOf(id, skill) {
    const data = getClientData();
    if (!data) return null;
    if (String(id) === String(myId())) return myGear(skill, data);
    const ally = allyByName(G.names[id]);
    return ally?.worn?.equipment ? trialGear(ally.worn.equipment, ally.house, skill, data, ally.worn.talismans, { achievements: ally.achievements, buffs: communityBuffs(skill) }) : null;
}

// The community's buffs in a skill, everyone's (a past week's are taken as today's).
const communityBuffs = (skill) => state.character?.communityActionTypeBuffsMap?.["/action_types/" + skill] || [];

function myGear(skill, data) {
    const house = {};
    for (const room of Object.values(state.character?.characterHouseRoomMap || {})) if (room?.houseRoomHrid) house[room.houseRoomHrid] = room.level || 0;
    const worn = {};
    for (const item of (state.items || new Map()).values()) {
        const where = item.itemLocationHrid?.split("/").pop();
        if (item.itemHrid && where && where !== "inventory") worn[where] = { hrid: item.itemHrid, enhancementLevel: item.enhancementLevel || 0 };
    }
    const fromLoadout = (l) => {
        const eq = {};
        for (const [location, hash] of Object.entries(l?.wearableMap || {})) {
            const parts = String(hash || "").split("::");
            const hrid = parts.find((p) => p.startsWith("/items/"));
            if (hrid) eq[location.split("/").pop()] = { hrid, enhancementLevel: Number(parts[parts.length - 1]) || 0 };
        }
        return eq;
    };
    const loadouts = state.character?.characterLoadoutMap || {};
    const signed = loadouts[G.characters[myId()]?.signedUpSkillingLoadoutID];
    const mine = state.character?.characterTalismans;
    const achievements = Object.fromEntries((state.character?.characterAchievements || []).filter((a) => a.isCompleted).map((a) => [a.achievementHrid, true]));
    const more = { achievements, buffs: [...communityBuffs(skill), ...(state.character?.guildActionTypeBuffsMap?.["/action_types/" + skill] || [])] };
    const gearOfLoadout = (l) => trialGear(fromLoadout(l), house, skill, data, loadoutTalismans(l, mine), more);
    if (signed) return gearOfLoadout(signed);
    return [trialGear(worn, house, skill, data, wornTalismans(mine), more), ...Object.values(loadouts).map(gearOfLoadout)].sort((a, b) => gearUnits(100, b) - gearUnits(100, a))[0];
}

// Each member's factor from the weeks kept (the newest week a member did a
// trial wins), worked out again when the history or the library's records change.
function learned() {
    const history = readJson(HISTORY_KEY, []);
    const names = [...new Set(history.flatMap((h) => h.stats.map((s) => G.names[s.characterId])).filter(Boolean))];
    const have = names.filter((n) => allyByName(n)).length;
    const key = `${history.map((h) => h.at).join()}|${have}|${Object.keys(G.names).length}`;
    if (G.learned?.key === key) return G.learned;
    if (!G.alliesAsked && names.length > have) {
        G.alliesAsked = true;
        ensureAllies(names).then(() => {
            G.learned = null;
            render();
        });
    }
    const factors = {};
    for (const h of history) {
        const skillStats = h.stats.filter((s) => s.workDone > 0 && s.trialHrid.includes("/guild_skilling/"));
        const units = (id, trial, level) => {
            const gear = gearOf(id, skillOf(trial));
            return gear ? gearUnits(level, gear) : null;
        };
        const old = Date.parse(h.week) < PATCH_AT; // (the week its trials were in, not when Stats was opened)
        const found = memberFactors(skillStats, h.levels, {
            parties: h.parties,
            base: old ? OLD_BASE_SUCCESS : BASE_SUCCESS,
            rateOf: (id, trial, level) => {
                const u = units(id, trial, level);
                return u === null ? null : u * scaleOf(skillOf(trial));
            },
            // A trial from before the patch had no Challenge Success.
            successOf: (id, trial) => (old ? 0 : gearOf(id, skillOf(trial))?.success ?? TYPICAL_CHALLENGE),
        });
        for (const [id, byTrial] of Object.entries(found)) factors[id] = { ...(factors[id] || {}), ...byTrial };
    }
    G.learned = { key, factors };
    return G.learned;
}

// A member's pace in a trial (work a second at full success): their gear × the skill's scale, else
// the median of their level; times their own factor from a past week in that trial.
function rateFor(id, level, trialHrid) {
    const { factors } = learned();
    const skill = skillOf(trialHrid);
    const gear = gearOf(id, skill);
    const base = gear ? gearRate(level, gear, scaleOf(skill)) : medianRate(level);
    const f = factors[id]?.[trialHrid];
    return { rate: base * (f > 0 ? f : 1), known: f > 0, gear: !!gear, success: gear?.success ?? TYPICAL_CHALLENGE };
}

const paceOf = (id, level, trialHrid) => {
    const { rate, success } = rateFor(id, level, trialHrid);
    return { level, rate, success };
};

const skillOf = (trialHrid) => getClientData()?.guildTrialDetailMap?.[trialHrid]?.skillHrid?.split("/").pop() || trialHrid.split("/").pop();
const myId = () => state.character?.character?.id ?? null;
function myLevel(skill) {
    return (state.character?.characterSkills || []).find((s) => s.skillHrid === "/skills/" + skill)?.level || 0;
}

function noteOwnRate(update) {
    const rate = liveRate(update);
    if (!rate) return;
    const skill = skillOf(update.trialHrid);
    const rates = readJson(RATES_KEY, {});
    rates[skill] = { rate, level: myLevel(skill), at: Date.now() };
    writeJson(RATES_KEY, rates);
}

// The week's sign-ups: who is in each skilling trial, at what level and pace.
function weekTrials() {
    const data = getClientData();
    const week = G.guild?.currentWeekStartAt;
    const hrids = G.weekly?.skillHrids || [];
    if (!data || !week || !hrids.length) return [];
    const slots = data.guildBuildingDetailMap?.["/guild_buildings/skilling_encampment"]?.skillingTrialSlotsPerLevel || 0;
    const cap = 20 + slots * (G.buildings["/guild_buildings/skilling_encampment"] || 0);
    return hrids.map((hrid) => {
        const members = Object.values(G.characters)
            .filter((c) => c.status === "joined" && c.signedUpSkillingTrialHrid === hrid && sameWeek(c.signupWeekStartAt, week))
            .map((c) => {
                const level = G.levels[c.characterID]?.skillingTrialLevel || 0;
                const r = rateFor(c.characterID, level, hrid);
                return { id: c.characterID, level, rate: r.rate, success: r.success, known: r.known, gear: r.gear };
            });
        return { hrid, skill: skillOf(hrid), cap, members };
    });
}
const sameWeek = (a, b) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();

// Your pace in a skill: measured in a trial (scaled to your level now), else from your gear (with
// your factor from a past trial's Stats), else the median of your level.
function myRates(trials) {
    const rates = readJson(RATES_KEY, {});
    const out = {};
    for (const t of trials) {
        const level = myLevel(t.skill);
        if (!level) continue;
        const seen = rates[t.skill];
        if (seen?.rate > 0 && seen.level > 0) out[t.skill] = { level, rate: seen.rate * (medianRate(level) / medianRate(seen.level)), success: gearOf(myId(), t.skill)?.success ?? TYPICAL_CHALLENGE, measured: true };
        else {
            const r = rateFor(myId(), level, t.hrid);
            out[t.skill] = { level, rate: r.rate, success: r.success, measured: r.known, gear: r.gear };
        }
    }
    return out;
}

const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const count = (n) => Math.floor(n).toLocaleString("en-US");
// Points as the guild gets them: the Treasury adds 2 % a level (2026-12-27: 938 → 957 at level 1).
const pts = (n) => count(n * (1 + (getClientData()?.guildBuildingDetailMap?.["/guild_buildings/treasury"]?.guildTokenBonusPerLevel || 0) * (G.buildings["/guild_buildings/treasury"] || 0)));

function adviceHtml() {
    const trials = weekTrials();
    if (!trials.length) return "";
    const advice = signupAdvice(trials, { id: myId(), rates: myRates(trials) });
    const best = advice.find((a) => a.gain !== null && !a.full);
    const rows = advice
        .map((a) => {
            const gain = a.gain === null ? "–" : `<b>+${pts(a.gain)}</b>`;
            const where = a.with === null ? "" : ` → ${pts(a.with)} (tier ${a.cleared}${a.progress > 0.05 ? ` +${Math.round(a.progress * 100)} %` : ""})`;
            const note = [a.mine ? "you are here" : "", a.full ? "full" : "", a.level ? `you Lv.${a.level}${a.measured ? "" : a.gear ? ", pace from gear" : ", pace guessed"}` : "no level"].filter(Boolean).join(" · ");
            return `<tr${a === best ? ' style="background:rgba(80,200,120,.15)"' : ""}><td>${esc(cap1(a.skill))}</td><td style="text-align:right">${a.members}</td><td style="text-align:right">${pts(a.without)}${where}</td><td style="text-align:right">${gain}</td><td style="opacity:.75">${esc(note)}</td></tr>`;
        })
        .join("");
    const why = "The guild's points from each trial with the sign-ups now, without you and with you. Others at their sign-up level with the pace their gear gives (📚 library: tools, house, what they wore), else the median for the level, each corrected by their own from a past trial's Stats (open Stats after a trial); yours measured in a trial, else from the skilling loadout you signed up with. A big trial gains little from one more member, a small one a lot. Combat barely scores until a party clears tier 1.";
    return `<details class="mwia-guild-box" style="${BOX}">
      <summary style="cursor:pointer" title="${esc(why)}">🏰 ${best ? `Sign up for <b>${esc(cap1(best.skill))}</b>: +${pts(best.gain)} points${best.mine ? " ✓" : ""}` : "No skilling trial to advise"}</summary>
      <table style="width:100%;border-collapse:collapse;margin-top:4px"><tr style="opacity:.7"><td>Trial</td><td style="text-align:right">Others</td><td style="text-align:right">Points</td><td style="text-align:right">You add</td><td></td></tr>${rows}</table>${guildPlanHtml(trials)}</details>`;
}

// 👥 The whole guild's skilling sign-ups: who should move where for the most points in all – the
// members signed up for a skilling trial; their levels from the 📚 library (else they stay put, at
// their sign-up level), their pace from a past trial's Stats when known. Worked out on a tap.
function guildPeople(trials) {
    const week = G.guild?.currentWeekStartAt;
    const mine = myRates(trials);
    return Object.values(G.characters)
        .filter((c) => c.status === "joined" && c.signedUpSkillingTrialHrid && sameWeek(c.signupWeekStartAt, week))
        .map((c) => {
            const id = c.characterID;
            const name = G.names[id] || String(id);
            const me = String(id) === String(myId());
            const skills = me ? null : allyIndexByName(name)?.skills;
            const rates = me ? mine : skills ? Object.fromEntries(trials.filter((t) => skills[t.skill]).map((t) => [t.skill, paceOf(id, skills[t.skill], t.hrid)])) : null;
            const level = G.levels[id]?.skillingTrialLevel || 1;
            return { id, name: me ? "you" : name, at: c.signedUpSkillingTrialHrid, rates, fixed: !rates, ...paceOf(id, level, c.signedUpSkillingTrialHrid) };
        });
}

function guildPlanHtml(trials) {
    const people = guildPeople(trials);
    const key = JSON.stringify([trials.map((t) => t.hrid), people.map((p) => [p.id, p.at, p.level, !!p.rates])]);
    const plan = G.guildPlan?.key === key ? G.guildPlan.plan : null;
    const unknown = people.filter((p) => p.fixed).length;
    const name = (hrid) => cap1(skillOf(hrid));
    if (!plan) return `<div style="margin-top:6px"><button class="mwia-guild-plan" style="font:inherit;font-size:.95em;border:1px solid rgba(255,255,255,.35);border-radius:4px;background:none;color:inherit;padding:2px 10px;cursor:pointer">👥 Plan the guild's sign-ups</button>${unknown ? ` <span style="opacity:.7" title="Their skilling levels aren't in the 📚 library yet (📚 Log next on the Members tab): they stay where they signed up.">${unknown} without levels</span>` : ""}</div>`;
    const moves = plan.moves.length
        ? plan.moves.map((m) => `<div>${esc(m.name)}: ${esc(name(m.from))} → <b>${esc(name(m.to))}</b> <span style="opacity:.7">+${pts(m.gain)}</span></div>`).join("")
        : `<div style="opacity:.8">Everyone is where they add most ✓</div>`;
    const totals = trials.map((t) => `${esc(name(t.hrid))} ${pts(plan.start[t.hrid] || 0)} → ${pts(plan.totals[t.hrid] || 0)}`).join(" · ");
    return `<details style="margin-top:6px" open><summary style="cursor:pointer">👥 Guild: <b>${pts(plan.before)} → ${pts(plan.after)} points</b>${plan.moves.length ? ` with ${plan.moves.length} move${plan.moves.length === 1 ? "" : "s"}` : ""}</summary>${moves}<div style="opacity:.7;margin-top:2px">${totals}${unknown ? ` · ${unknown} without levels stay put` : ""}</div></details>`;
}

function runGuildPlan() {
    const trials = weekTrials();
    const people = guildPeople(trials);
    const key = JSON.stringify([trials.map((t) => t.hrid), people.map((p) => [p.id, p.at, p.level, !!p.rates])]);
    G.guildPlan = { key, plan: guildPlan(trials, people) };
    render();
}

function secondsLeft(trialHrid) {
    try {
        const party = JSON.parse(G.guild?.currentTrialsData || "{}")?.skilling?.parties?.[trialHrid];
        if (party?.budgetRemainingMs >= 0 && party.tierStartedAtMs > 0) return Math.max(0, (party.tierStartedAtMs + party.budgetRemainingMs - Date.now()) / 1000);
    } catch {
        /* below */
    }
    const first = G.samples.find((s) => s.tier === 1);
    return first ? Math.max(0, TRIAL_SECONDS - (Date.now() - first.at) / 1000) : null;
}

const clock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min` : s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`);

function liveHtml() {
    const m = G.live;
    if (!m || !G.samples.length) return "";
    const trial = weekTrials().find((t) => t.hrid === m.trialHrid);
    const members = trial?.members?.length ? trial.members : (m.participantIds || []).map(() => ({ level: 100, rate: medianRate(100), success: TYPICAL_CHALLENGE }));
    const left = secondsLeft(m.trialHrid);
    const n = (m.participantIds || []).length || members.length;
    const est = liveEstimate(G.samples, members, left ?? 0, n);
    if (!est) return "";
    const mine = liveRate(m) * (m.successRate ?? 1);
    const share = est.pace > 0 && mine > 0 ? ` · you ≈ ${Math.round((100 * mine) / est.pace)} % of the pace` : "";
    const end = est.end ? ` · by the end (${clock(left)} left): <b>tier ${est.end.cleared}${est.end.progress > 0.05 ? ` +${Math.round(est.end.progress * 100)} %` : ""}</b> ≈ ${pts(est.end.points)} points` : "";
    return `<div class="mwia-guild-live" style="margin:6px 0;padding:6px 8px;border:1px solid rgba(255,255,255,.15);border-radius:6px;font-size:13px">
      ⏱ <b>${esc(cap1(skillOf(m.trialHrid)))} tier ${est.tier}</b>: ${Math.round(est.progress * 100)} % (${count(m.currentWorkValue || 0)} / ${count(tierWork(est.tier, n))})${est.eta ? ` · next tier in <b>${clock(est.eta)}</b>` : " · measuring the pace…"}${share}${end}</div>`;
}

const COLOURS = ["green", "brown", "white", "blue", "purple", "red", "silver", "gold"].map((c) => `/items/${c}_guild_credit`);
const BOX = "margin:6px 0;padding:6px 8px;border:1px solid rgba(255,255,255,.15);border-radius:6px;font:inherit;font-size:.9em";

// The credits worked out at most every minute (the make side runs the 🔨 Make tab's sums over every
// item that converts): per colour the cheapest ways, and the next shrine buff levels.
function credits() {
    const data = getClientData();
    if (!data) return null;
    if (!G.pricesAsked) {
        G.pricesAsked = true;
        loadPrices().catch(() => {});
    }
    // Worked out again when the prices, your buffs, the shrines or what you hold of the credits, the
    // guild token or anything that converts change (an exchange, a buy, a level bought).
    const held = inventoryCounts(state.items || new Map());
    G.convertible ||= new Set([...Object.values(data.itemDetailMap).filter((i) => i.guildCreditConversions?.length).map((i) => i.hrid), ...COLOURS, GUILD_TOKEN]);
    const holding = [...held].filter(([h]) => G.convertible.has(h)).map(([h, n]) => h + ":" + n).sort().join(",");
    const key = [pricesStamp(), JSON.stringify(G.buffs || {}), JSON.stringify(G.buildings || {}), holding].join("|");
    if (G.credits && G.credits.key === key && Date.now() - G.credits.at < 60000) return G.credits;
    const make = (h) => {
        const q = quoteFor(h);
        return q?.make ? { unitCost: q.make.unitCost, cash: q.make.cash, hours: q.make.hours } : null;
    };
    const cheap = cheapestCredits(data.itemDetailMap, { ask: (h) => askPrice(h, 0), sell: (h) => sellValue(h), make }, held);
    const next = nextBuffCosts(data.guildBuffDetailMap || {}, Object.fromEntries(Object.entries(G.buffs || {}).map(([h, b]) => [h, b?.level || 0])), G.buildings || {}, cheap, held);
    // Per colour, what the cheapest next buff that needs it still lacks (what 🔨 Make plans for).
    const need = new Map();
    for (const b of next) for (const c of b.credits) if (c.missing > 0 && !need.has(c.itemHrid)) need.set(c.itemHrid, c.missing);
    G.credits = { key, at: Date.now(), cheap, next, need, held, data };
    return G.credits;
}

const shortName = (hrid) => esc(itemName(hrid).replace(" Guild Credit", ""));
const shrineName = (data, hrid) => data?.guildShrineDetailMap?.[hrid]?.name || `Shrine of ${cap1(hrid.split("/").pop())}`;
const EX_STYLE = "font:inherit;font-size:.92em;margin:8px auto;max-width:30em;text-align:center;line-height:1.5";
const BTN = "font:inherit;font-size:.95em;border:none;border-radius:4px;padding:3px 10px;margin:2px 4px;cursor:pointer;color:#fff;background:#3f8a5a";
const LINK = "font:inherit;background:none;border:none;color:inherit;text-decoration:underline;cursor:pointer;padding:0 4px";
const INPUT = "font:inherit;width:5.5em;text-align:right;padding:2px 6px;color:inherit;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.35);border-radius:4px";

// What a plan's parts come to: the items to buy (less what you hold) for the cart, the ones to make for the Make tab.
function partsActions(parts, held) {
    const buy = [];
    const make = [];
    for (const p of parts) {
        if (p.way.route === "make") make.push({ hrid: p.way.hrid, count: p.units });
        else {
            const quantity = Math.max(0, p.units - (held.get(p.way.hrid) || 0));
            if (quantity) buy.push({ hrid: p.way.hrid, quantity });
        }
    }
    return { buy, make };
}
const partsText = (parts) => parts.map((p) => `${p.units.toLocaleString("en-US")} ${itemName(p.way.hrid)}`).join(" + ");

// The buttons for a plan: 🛒 for what is bought, 🔨 for what is made. data-act names what they do.
function actionButtons(act, plan, held) {
    if (!plan?.parts?.length) return "";
    const { buy, make } = partsActions(plan.parts, held);
    const cost = shortCoins(plan.coins);
    const out = [];
    // One item by name; more as a count, the list on a tap (title).
    const list = (rows) => rows.map((r) => `${r.n.toLocaleString("en-US")} ${itemName(r.hrid)}`).join(" + ");
    const label = (rows, noun) => (rows.length === 1 ? list(rows) : `${rows.length} ${noun}`);
    const buys = buy.map((b) => ({ hrid: b.hrid, n: b.quantity }));
    const makes = make.map((m) => ({ hrid: m.hrid, n: m.count }));
    if (buys.length) out.push(`<button class="mwia-gx-act" data-act="${act}" data-kind="buy" title="${esc(list(buys))}" style="${BTN}">🛒 ${esc(label(buys, "items"))}${make.length ? "" : ` · ${cost}`}</button>`);
    if (makes.length) out.push(`<button class="mwia-gx-act" data-act="${act}" data-kind="make" title="${esc(list(makes))}" style="${BTN};background:#5a5a8a">🔨 Plan ${esc(label(makes, "items"))}</button>`);
    if (!out.length) return `<span style="opacity:.8">✓ You have the items</span>`;
    return out.join("");
}

async function runActions(button, plan, held) {
    const { buy, make } = partsActions(plan.parts, held);
    if (button.dataset.kind === "make") {
        for (const m of make) planMake(m.hrid, m.count);
        return;
    }
    const label = button.textContent;
    try {
        const outcome = await addToCart(G.win, buy);
        button.textContent = outcome.failed?.length ? "Couldn't add it" : "✓ In the 🛒 cart";
    } catch {
        button.textContent = "Couldn't add it";
    }
    setTimeout(() => (button.textContent = label), 2500);
}

// ---------- the game's exchange window for one colour ----------
// Under its description: the cheapest way to the credits you ask for (the next shrine buff's lack to
// begin with) – whole items, the cheapest one or a bulk item plus another for the rest – and its
// button; one other item to use instead on a tap. Built once per choice, so typing isn't undone.

function exchangeColour(content) {
    // The colour is in the window's title: the nearest ancestor naming exactly one (higher up, the Shop's tiles name them all).
    for (let node = content, up = 0; node && up < 6; node = node.parentElement, up++) {
        const named = COLOURS.filter((h) => node.textContent.includes(itemName(h)));
        if (named.length === 1) return named[0];
        if (named.length > 1) return null;
    }
    return null;
}

function exchangeState(colour) {
    const c = credits();
    const ways = c?.cheap[colour]?.get || [];
    const ex = (G.ex ||= {});
    if (ex.colour !== colour) Object.assign(ex, { colour, pick: null, credits: c?.need.get(colour) || 100 });
    const n = Math.max(1, ex.credits);
    const picked = ex.pick ? ways.find((w) => w.hrid === ex.pick) : null;
    const plan = picked ? cheapestFor([picked], n) : cheapestFor(ways, n);
    // Single items for that many credits, cheapest first: the ones to pick instead.
    const singles = ways.map((w) => ({ way: w, plan: cheapestFor([w], n) })).sort((a, b) => a.plan.coins - b.plan.coins);
    return { c, ways, ex, n, plan, singles };
}

function exchangeBox(colour) {
    const { c, ex, n, plan, singles } = exchangeState(colour);
    if (!plan?.parts?.length) return null;
    const spare = plan.credits - n;
    const others = singles
        .filter((s) => !(plan.parts.length === 1 && s.way.hrid === plan.parts[0].way.hrid))
        .slice(0, 2)
        .map((s) => `<button class="mwia-gx-pick" data-pick="${esc(s.way.hrid)}" style="${LINK}">${esc(itemName(s.way.hrid))} ${shortCoins(s.plan.coins)}</button>`)
        .join("");
    const back = ex.pick ? `<button class="mwia-gx-pick" data-pick="" style="${LINK}">cheapest</button>` : "";
    return `<div><input class="mwia-gx-credits" type="number" inputmode="numeric" min="1" value="${n}" style="${INPUT}"><span class="mwia-gx-what"> credits: <b>${esc(partsText(plan.parts))}</b> · ${shortCoins(plan.coins)}${spare > 0 ? ` <span style="opacity:.7">(+${spare.toLocaleString("en-US")} spare)</span>` : ""}</span></div>
      <div class="mwia-gx-buttons">${exchangeNext(plan, c.held)}</div>
      <div class="mwia-gx-others" style="opacity:.75">${others || back ? `or ${others}${back}` : ""}</div>`;
}

// With the items in hand: ▶ Fill in picks the item and the count in the game's window (the first part
// of the plan; the next comes after that exchange) – Exchange stays yours to tap. Else the buttons to get them.
function exchangeNext(plan, held) {
    if (!plan.parts.every((p) => (held.get(p.way.hrid) || 0) >= p.units)) return actionButtons("exchange", plan, held);
    const p = plan.parts[0];
    const more = plan.parts.length > 1 ? ` <span style="opacity:.7">(then ${esc(partsText(plan.parts.slice(1)))})</span>` : "";
    return `<span style="color:#6c6">✓ In hand:</span> ${p.units.toLocaleString("en-US")} ${esc(itemName(p.way.hrid))}${more}<button class="mwia-gx-fill" data-hrid="${esc(p.way.hrid)}" data-units="${p.units}" style="${BTN}">▶ Fill in</button><span class="mwia-gx-filled" style="opacity:.8"></span>`;
}

// The game's exchange window, filled in as a person would: open its "Select Item", tap the item in
// the list, type the count. All on the page – nothing is sent; the Exchange button is the player's.
const MENU = '[class*="ItemSelector_menu"]';
const MENU_ITEM = '[class*="ItemSelector_itemContainer"]';
const iconItem = (el) => {
    const use = el?.querySelector("svg use");
    const id = (use?.getAttribute("href") || use?.getAttribute("xlink:href") || "").split("#")[1];
    return id ? "/items/" + id : null;
};
const until = async (find, ms = 2500) => {
    for (const end = Date.now() + ms; Date.now() < end; ) {
        const found = find();
        if (found) return found;
        await new Promise((r) => setTimeout(r, 80));
    }
    return null;
};

async function fillExchange(content, hrid, units) {
    const selector = content.querySelector('[class*="GuildPanel_exchangeRow"] [class*="ItemSelector_itemSelector"]');
    if (!selector) return "the window's item picker wasn't found";
    if (iconItem(selector) !== hrid) {
        selector.click();
        const entry = await until(() => [...document.querySelectorAll(`${MENU} ${MENU_ITEM}`)].find((el) => iconItem(el) === hrid));
        if (!entry) {
            if (document.querySelector(MENU)) selector.click(); // closes the list again
            return `${itemName(hrid)} isn't in the window's list`;
        }
        // The game's item takes the tap on its inner "Item_item Item_clickable", not on the "Item_itemContainer" around it.
        (entry.querySelector('[class*="Item_clickable"]') || entry.querySelector('[class*="Item_item__"]') || entry).click();
        if (!(await until(() => iconItem(selector) === hrid))) return `couldn't pick ${itemName(hrid)}`;
    }
    const input = await until(() => content.querySelector('[class*="GuildPanel_inputContainer"] input'));
    if (!input) return "the count field wasn't found";
    input.focus();
    setReactInput(input, units);
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", keyCode: 13, bubbles: true }));
    input.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    input.blur();
    const shown = await until(() => (content.textContent.replace(/[\s,]/g, "").includes(`${units}${itemName(hrid)}`.replace(/[\s,]/g, "")) ? true : null), 1500);
    return shown ? "" : "filled in – check the count before you tap Exchange";
}

async function runFill(button) {
    const content = button.closest('[class*="GuildPanel_exchangeModalContent"]');
    const note = button.parentElement?.querySelector(".mwia-gx-filled");
    if (!content) return;
    button.disabled = true;
    const problem = await fillExchange(content, button.dataset.hrid, Number(button.dataset.units));
    button.disabled = false;
    if (note) note.textContent = problem ? ` ${problem}` : " ✓ tap Exchange";
}

function markExchange(content) {
    const colour = exchangeColour(content);
    const anchor = content.querySelector('[class*="GuildPanel_creditDescription"]') || content.firstElementChild;
    let box = content.querySelector(".mwia-guild-exchange");
    if (!colour || !anchor) return box?.remove();
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-guild-exchange";
        box.style.cssText = EX_STYLE;
        anchor.insertAdjacentElement("afterend", box);
    }
    const key = [colour, G.ex?.colour === colour ? G.ex.pick : "", G.ex?.colour === colour ? G.ex.credits : "", G.credits?.at].join("|");
    const typing = document.activeElement?.classList?.contains("mwia-gx-credits") && box.contains(document.activeElement);
    if (box.dataset.key === key || typing) return;
    const html = exchangeBox(colour);
    if (!html) return box.remove();
    box.innerHTML = html;
    box.dataset.key = [colour, G.ex.pick, G.ex.credits, G.credits?.at].join("|");
    // A window just opened with the items in hand is filled in at once (once per opening).
    const fill = box.querySelector(".mwia-gx-fill");
    if (fill && !G.filled.has(content)) {
        G.filled.add(content);
        runFill(fill);
    }
}

// ---------- the game's window for a shrine buff ----------
// Under its costs: what the credits you lack cost (whole items), and the buttons to get them.

function buffOfWindow(costs) {
    const c = credits();
    for (let node = costs, up = 0; node && up < 6; node = node.parentElement, up++) {
        // The window's text runs together ("Shrine of TempoCombatLevel 0 → …"): the shrine by its name, the domain by its word.
        const text = node.textContent;
        const buffs = Object.values(c?.data.guildBuffDetailMap || {});
        const shrines = [...new Set(buffs.map((b) => b.shrineHrid))].filter((h) => text.includes(shrineName(c.data, h)));
        if (!shrines.length) continue;
        if (shrines.length > 1) return null;
        const combat = text.includes("Combat");
        if (combat === text.includes("Skilling")) continue;
        return buffs.find((b) => b.shrineHrid === shrines[0] && !!b.isCombat === combat) || null;
    }
    return null;
}

function buffWindowPlan(buff) {
    const c = credits();
    const level = (G.buffs?.[buff.hrid]?.level || 0) + 1;
    return planBuffs({ [buff.hrid]: level }, c.data.guildBuffDetailMap, Object.fromEntries(Object.entries(G.buffs || {}).map(([h, b]) => [h, b?.level || 0])), c.cheap, c.held);
}

function markBuffWindow(costs) {
    const buff = buffOfWindow(costs);
    let box = costs.parentElement?.querySelector(":scope > .mwia-guild-buff");
    if (!buff || !credits()) return box?.remove();
    const plan = buffWindowPlan(buff);
    const parts = plan.colours.flatMap((x) => x.plan?.parts || []);
    const html = parts.length
        ? `<div>Credits you lack: <b>≈${shortCoins(plan.coins)}</b> <span style="opacity:.7">(${esc(partsText(parts))})</span></div><div>${actionButtons("buff", { parts, coins: plan.coins }, credits().held)}</div>`
        : `<div style="opacity:.8">✓ You have the credits</div>`;
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-guild-buff";
        box.style.cssText = EX_STYLE;
        costs.insertAdjacentElement("afterend", box);
    }
    if (G.html.get(box) !== html) {
        box.innerHTML = html;
        box.dataset.buff = buff.hrid;
        G.html.set(box, html);
    }
}

// ---------- the Shop tab: a planner for shrine buffs ----------
// Each buff your guild's shrines allow, its level now → the level you aim for (− +); the tokens against
// yours, the credits you lack for all of it (pooled per colour, whole items) and one 🛒 / 🔨 for all.

function plannerState() {
    const c = credits();
    const mine = Object.fromEntries(Object.entries(G.buffs || {}).map(([h, b]) => [h, b?.level || 0]));
    const rows = Object.values(c.data.guildBuffDetailMap || {})
        .map((b) => ({ buff: b, now: mine[b.hrid] || 0, cap: Math.min(G.buildings?.[b.shrineHrid] || 0, Math.max(0, ...Object.keys(b.levelCosts || {}).map(Number))) }))
        .filter((r) => r.cap > r.now);
    const targets = (G.targets ||= readJson(PLAN_KEY, {}));
    for (const r of rows) targets[r.buff.hrid] = Math.max(r.now, Math.min(r.cap, targets[r.buff.hrid] ?? r.now));
    const plan = planBuffs(targets, c.data.guildBuffDetailMap, mine, c.cheap, c.held);
    return { c, rows, targets, plan };
}

// The planner, step by step: the levels you aim for (− +); then per credit colour what you have, what
// to exchange for the rest and whether you hold it (✓ / buy / make) with Exchange ▸ – the game's window
// for that colour, the amount filled in; then each level to buy with Open ▸ – the buff's window, where
// you tap Upgrade. One 🛒 / 🔨 for everything still missing.
const OPEN = "font:inherit;font-size:.9em;border:1px solid rgba(255,255,255,.35);border-radius:4px;background:none;color:inherit;padding:1px 8px;margin-left:6px;cursor:pointer";

function plannerHtml() {
    const c = credits();
    if (!c) return "";
    const { rows, targets, plan } = plannerState();
    if (!rows.length) return `<details class="mwia-guild-box" style="${BOX}"><summary style="cursor:pointer">🏛 <b>Shrine buff planner</b></summary><div style="opacity:.8">Your guild's shrines allow no higher levels yet.</div></details>`;
    const name = (b) => `${shrineName(c.data, b.shrineHrid).replace("Shrine of ", "")} ${b.isCombat ? "combat" : "skilling"}`;
    const step = (hrid, d, on) => `<button class="mwia-gp-step" data-hrid="${esc(hrid)}" data-d="${d}" ${on ? "" : "disabled"} style="${LINK};text-decoration:none;font-weight:bold;opacity:${on ? 1 : 0.3}">${d > 0 ? "+" : "−"}</button>`;
    const levels = rows
        .map((r) => `<div>${step(r.buff.hrid, -1, targets[r.buff.hrid] > r.now)} <b>${esc(name(r.buff))}</b> Lv.${r.now} → <b>${targets[r.buff.hrid]}</b> <span style="opacity:.6">/ ${r.cap}</span> ${step(r.buff.hrid, 1, targets[r.buff.hrid] < r.cap)}</div>`)
        .join("");
    if (!plan.levels.length) return `<details class="mwia-guild-box mwia-guild-planner" style="${BOX}"><summary style="cursor:pointer">🏛 <b>Shrine buff planner</b></summary>${levels}<div style="opacity:.7;margin-top:4px">Tap + to plan a level.</div></details>`;

    const short = plan.tokens > plan.tokensHeld;
    const tokens = `<div style="margin-top:6px">${short ? "⚠" : "✓"} <b>${plan.tokens.toLocaleString("en-US")} guild tokens</b> <span style="opacity:.7">(you have ${plan.tokensHeld.toLocaleString("en-US")})</span>${short ? ` <span style="color:#e66">${(plan.tokens - plan.tokensHeld).toLocaleString("en-US")} short – not all of this can be bought yet</span>` : ""}</div>`;
    // One row a colour: credits have/need, then what to exchange and whether you hold it.
    const colourRows = plan.colours
        .map((x) => {
            const head = `<b>${shortName(x.hrid)}</b> ${x.have.toLocaleString("en-US")} / ${x.need.toLocaleString("en-US")}`;
            if (!x.missing) return `<div>✓ ${head}</div>`;
            const parts = (x.plan?.parts || []).map((p) => {
                const have = c.held.get(p.way.hrid) || 0;
                const lack = Math.max(0, p.units - have);
                const state = !lack ? `<span style="color:#6c6">✓ in hand</span>` : p.way.route === "make" ? `<span style="color:#e9a">🔨 make ${lack.toLocaleString("en-US")}</span>` : `<span style="color:#e9a">🛒 buy ${lack.toLocaleString("en-US")}</span>`;
                return `${p.units.toLocaleString("en-US")} ${esc(itemName(p.way.hrid))} → ${p.credits.toLocaleString("en-US")} ${state}`;
            });
            const ready = (x.plan?.parts || []).every((p) => (c.held.get(p.way.hrid) || 0) >= p.units);
            return `<div>${ready ? "▸" : "·"} ${head}: exchange ${parts.join(" + ") || "–"}${ready ? `<button class="mwia-gp-open" data-colour="${esc(x.hrid)}" data-credits="${x.missing}" style="${OPEN}">Exchange ▸</button>` : ""}</div>`;
        })
        .join("");
    const parts = plan.colours.flatMap((x) => x.plan?.parts || []);
    const buttons = actionButtons("planner", { parts, coins: plan.coins }, c.held);
    const missing = parts.some((p) => (c.held.get(p.way.hrid) || 0) < p.units);
    // The levels to buy once the credits are there.
    const creditsReady = plan.colours.every((x) => !x.missing);
    const upgrades = plan.levels
        .map((l) => {
            const buff = c.data.guildBuffDetailMap[l.hrid];
            return `<div>${creditsReady && !short ? "▸" : "·"} <b>${esc(name(buff))}</b> Lv.${l.from} → ${l.to}<button class="mwia-gp-open" data-buff="${esc(l.hrid)}" style="${OPEN}">Open ▸</button></div>`;
        })
        .join("");
    return `<details class="mwia-guild-box mwia-guild-planner" style="${BOX};text-align:left"><summary style="cursor:pointer;text-align:center">🏛 <b>Shrine buff planner</b> – ${missing ? `≈${shortCoins(plan.coins)} to get` : creditsReady ? "ready to buy" : "ready to exchange"}${short ? " ⚠" : ""}</summary>
      ${levels}${tokens}
      <div style="margin-top:6px"><b>1. Credits</b></div>${colourRows}
      ${missing ? `<div style="text-align:center">${buttons}</div>` : ""}
      <div style="margin-top:6px"><b>2. Buy the levels</b> <span style="opacity:.7">– Open ▸, then tap Upgrade</span></div>${upgrades}</details>`;
}

// Opens the game's own window for a credit colour or a shrine buff: a tap on its tile in the Shop
// (the game opens it on the page; nothing is sent). The exchange window gets the colour's amount.
function openTile(button) {
    const shop = document.querySelector('[class*="GuildPanel_shopTab"]');
    if (!shop) return;
    const c = credits();
    const tiles = [...shop.querySelectorAll('[class*="GuildPanel_guildTile"]')];
    const nameOf = (t) => t.querySelector('[class*="GuildPanel_tileName"]')?.textContent?.trim();
    let tile = null;
    if (button.dataset.colour) {
        G.ex = { colour: button.dataset.colour, pick: null, credits: Number(button.dataset.credits) || 100 };
        tile = tiles.find((t) => nameOf(t) === itemName(button.dataset.colour));
    } else {
        const buff = c?.data.guildBuffDetailMap[button.dataset.buff];
        if (!buff) return;
        tile = tiles.find((t) => nameOf(t) === shrineName(c.data, buff.shrineHrid) && t.querySelector('[class*="GuildPanel_tileBottom"]')?.textContent.includes(buff.isCombat ? "Combat" : "Skilling"));
    }
    tile?.click();
}

// The cheapest way to each colour, one line each, behind a tap.
function creditsHtml() {
    const c = credits();
    if (!c) return "";
    const rows = COLOURS.filter((h) => c.cheap[h]?.get[0])
        .map((h) => `<div>${shortName(h)}: <b>${esc(itemName(c.cheap[h].get[0].hrid))}</b> ${shortCoins(c.cheap[h].get[0].perCredit)}${c.cheap[h].get[0].route === "make" ? " 🔨" : ""}</div>`)
        .join("");
    return `<details class="mwia-guild-box" style="${BOX}"><summary style="cursor:pointer" title="Coins a credit in bulk: bought at the ask, or 🔨 made by you when that is cheaper. Items come whole – the exchange window works out the cheapest for the number you want.">💱 <b>Cheapest credits</b></summary>${rows}</details>`;
}

function onGuildInput(event) {
    const input = event.target.closest?.(".mwia-gx-credits");
    if (!input) return;
    event.stopPropagation();
    G.ex.credits = Math.max(1, Math.floor(Number(input.value) || 0));
    // Everything but the field follows what is typed (the field itself is left alone).
    const box = input.closest(".mwia-guild-exchange");
    const html = box && exchangeBox(G.ex.colour);
    if (!html) return;
    const fresh = document.createElement("div");
    fresh.innerHTML = html;
    for (const part of [".mwia-gx-what", ".mwia-gx-buttons", ".mwia-gx-others"]) {
        const now = box.querySelector(part);
        const next = fresh.querySelector(part);
        if (now && next) now.innerHTML = next.innerHTML;
    }
    box.dataset.key = [G.ex.colour, G.ex.pick, G.ex.credits, G.credits?.at].join("|");
}

async function onGuildClick(event) {
    const pick = event.target.closest?.(".mwia-gx-pick");
    const act = event.target.closest?.(".mwia-gx-act");
    const step = event.target.closest?.(".mwia-gp-step");
    const open = event.target.closest?.(".mwia-gp-open");
    const fill = event.target.closest?.(".mwia-gx-fill");
    const planButton = event.target.closest?.(".mwia-guild-plan");
    if (!pick && !act && !step && !open && !fill && !planButton) return;
    event.preventDefault();
    event.stopPropagation();
    if (pick) {
        G.ex.pick = pick.dataset.pick || null;
        return render();
    }
    if (open) return openTile(open);
    if (fill) return runFill(fill);
    if (planButton) return runGuildPlan();
    if (step) {
        G.targets[step.dataset.hrid] = (G.targets[step.dataset.hrid] || 0) + Number(step.dataset.d);
        // Kept, and shared with your other devices through the Pi.
        writeJson(PLAN_KEY, G.targets);
        prefsChanged();
        const box = step.closest(".mwia-guild-shop");
        if (box) G.html.delete(box);
        return render();
    }
    const c = credits();
    if (act.dataset.act === "exchange") return runActions(act, exchangeState(G.ex.colour).plan, c.held);
    if (act.dataset.act === "buff") {
        const buff = c.data.guildBuffDetailMap[act.closest(".mwia-guild-buff")?.dataset.buff];
        if (!buff) return undefined;
        const plan = buffWindowPlan(buff);
        return runActions(act, { parts: plan.colours.flatMap((x) => x.plan?.parts || []) }, c.held);
    }
    const plan = plannerState().plan;
    return runActions(act, { parts: plan.colours.flatMap((x) => x.plan?.parts || []) }, c.held);
}

// The Shop's shrine buff tiles: "≈1.2M" under each one your guild lets you raise – the credits you
// lack for its next level at the cheapest rate (made or bought); its tokens and credits on a tap.
function markBuffTiles(shop) {
    const c = credits();
    for (const tile of shop.querySelectorAll('[class*="GuildPanel_guildTile"]')) {
        const name = tile.querySelector('[class*="GuildPanel_tileName"]')?.textContent?.trim();
        const bottom = tile.querySelector('[class*="GuildPanel_tileBottom"]');
        if (!name || !bottom || !/^Shrine of /.test(name)) continue;
        const combat = /Combat/.test(bottom.textContent);
        const shrineName = (hrid) => c.data.guildShrineDetailMap?.[hrid]?.name || `Shrine of ${cap1(hrid.split("/").pop())}`;
        const next = c?.next.find((b) => shrineName(b.shrineHrid) === name && b.isCombat === combat);
        let note = bottom.querySelector(".mwia-buff-cost");
        if (!next) {
            note?.remove();
            continue;
        }
        if (!note) {
            note = document.createElement("div");
            note.className = "mwia-buff-cost";
            note.style.cssText = "font-size:11px;opacity:.8";
            bottom.appendChild(note);
        }
        const text = next.coins > 0 ? `≈${shortCoins(next.coins)}` : "credits ✓";
        if (note.textContent !== text) note.textContent = text;
        const lack = next.credits.filter((x) => x.missing > 0).map((x) => `${x.missing.toLocaleString("en-US")} ${itemName(x.itemHrid).replace(" Guild Credit", "")}`);
        note.title = `Lv.${next.level}: ${next.tokens} tokens${lack.length ? ` + ${lack.join(", ")} credits at the cheapest rate` : ", credits held"}`;
    }
}

// One box per place, rewritten only when its text changes.
function place(anchor, cls, html, where = "afterend") {
    if (!anchor) return;
    const parent = where === "afterbegin" ? anchor : anchor.parentElement;
    let box = parent?.querySelector(`:scope > .${cls}`);
    if (!html) {
        box?.remove();
        return;
    }
    if (!box) {
        box = document.createElement("div");
        box.className = cls;
        anchor.insertAdjacentElement(where, box);
    }
    if (G.html.get(box) !== html) {
        const open = [...box.querySelectorAll("details")].map((d) => d.open);
        box.innerHTML = html;
        box.querySelectorAll("details").forEach((d, i) => open[i] !== undefined && (d.open = open[i]));
        G.html.set(box, html);
    }
}

function render() {
    if (!getClientData() && G.win) loadClientData(G.win).catch(() => {});
    try {
        const info = document.querySelector('[class*="GuildPanel_trialsInfo"]');
        if (info) place(info, "mwia-guild-trials", liveHtml() + adviceHtml());
        const progress = document.querySelector('[class*="GuildPanel_inProgressTab"]');
        if (progress) place(progress, "mwia-guild-progress", liveHtml(), "afterbegin");
        const shop = document.querySelector('[class*="GuildPanel_shopTab"]');
        if (shop) {
            place(shop, "mwia-guild-shop", plannerHtml() + creditsHtml(), "afterbegin");
            markBuffTiles(shop);
        }
        for (const costs of document.querySelectorAll('[class*="GuildPanel_costs"]')) markBuffWindow(costs);
        const exchange = document.querySelector('[class*="GuildPanel_exchangeModalContent"]');
        if (exchange) markExchange(exchange);
    } catch (error) {
        console.warn("[MWI Advisor] guild", error);
    }
}

// Called at document-start (the guild comes with the first message); the boxes appear in the Guild panel.
export function startGuildTrials(win) {
    G.win = win;
    onRawMessage(onMessage);
    // Another device changed the plan: taken on the next render.
    onPrefsApplied((what) => {
        if (!what.has("shrinePlan")) return;
        G.targets = readJson(PLAN_KEY, {});
        const box = document.querySelector(".mwia-guild-shop");
        if (box) G.html.delete(box);
    });
    // The exchange window's field and buttons (in capture: the game's window doesn't see them).
    document.addEventListener("click", onGuildClick, true);
    document.addEventListener("input", onGuildInput, true);
    document.addEventListener("keydown", (event) => event.target.closest?.(".mwia-gx-credits") && event.stopPropagation(), true);
    // 🔨 Make: the item into the Make tab. In capture, before the game's panel sees the click.
    document.addEventListener(
        "click",
        (event) => {
            const button = event.target.closest?.(".mwia-guild-make");
            if (!button) return;
            event.preventDefault();
            event.stopPropagation();
            planMake(button.dataset.hrid, Number(button.dataset.count) || null);
        },
        true,
    );
    setInterval(render, 2000);
}

// The week's combat trials for the 🩹 Trial healer tab: each with its monsters, how many are signed
// up, whether you are, and how its run went this week (tiers, the last one's progress, seconds) once done.
export function guildCombatTrials() {
    const data = getClientData();
    const detail = data?.guildTrialDetailMap || {};
    const week = G.guild?.currentWeekStartAt;
    const weekly = G.weekly?.combatHrids?.length ? G.weekly.combatHrids : Object.keys(detail).filter((h) => detail[h].kind === "combat");
    let runs = {};
    try {
        runs = JSON.parse(G.guild?.currentTrialsData || "{}")?.combat?.parties || {};
    } catch {
        runs = {};
    }
    const me = G.characters[myId()];
    return weekly
        .filter((hrid) => detail[hrid])
        .map((hrid) => {
            const signed = Object.values(G.characters).filter((c) => c.status === "joined" && c.signedUpCombatTrialHrid === hrid && sameWeek(c.signupWeekStartAt, week));
            const roster = signed.length;
            const members = signed.map((c) => ({ id: c.characterID, name: G.names[c.characterID] || null, role: String(c.signedUpCombatRoleHrid || "").split("/").pop() || null, me: String(c.characterID) === String(myId()) }));
            const run = runs[hrid];
            return {
                hrid,
                name: detail[hrid].name,
                monsters: detail[hrid].monsterHrids || [],
                roster,
                members,
                mine: !!me && me.signedUpCombatTrialHrid === hrid && sameWeek(me.signupWeekStartAt, week),
                result: run?.done ? { cleared: run.highestTier || 0, progress: run.nextTierProgress || 0, seconds: Math.max(0, (TRIAL_SECONDS * 1000 - (run.budgetRemainingMs ?? TRIAL_SECONDS * 1000)) / 1000) } : null,
            };
        });
}

// The guild's members (joined), with their names: for the 📚 library's "log next" button.
export function guildMembers() {
    return Object.values(G.characters)
        .filter((c) => c.status === "joined")
        .map((c) => ({ id: c.characterID, name: G.names[c.characterID] || null, me: String(c.characterID) === String(myId()) }));
}
