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
import { planMake, quoteFor } from "./make-ui.js";
import { addToCart } from "./cart-ui.js";
import { esc, shortCoins } from "./format.js";
import { TRIAL_SECONDS, cheapestCredits, liveEstimate, liveRate, medianRate, memberFactors, memberRate, nextBuffCosts, signupAdvice, tierWork } from "./guild-trials.js";

const FACTORS_KEY = "mwia-trial-factors"; // { characterId: { trialHrid: factor } }
const RATES_KEY = "mwia-trial-rates"; // { skill: { rate, level, at } } – your own, measured in a trial
const G = { guild: null, characters: {}, names: {}, levels: {}, weekly: null, buildings: {}, buffs: {}, samples: [], live: null, pricesAsked: false, html: new WeakMap(), win: null };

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
    if (type === "guild_trial_stats_updated") learnFactors(m.guildTrialStatList || []);
    if (type === "new_guild_skilling" || type === "guild_skilling_updated") {
        if (G.live?.trialHrid !== m.trialHrid) G.samples = [];
        G.live = m;
        G.samples.push({ at: Date.now(), tier: m.tier, work: m.currentWorkValue || 0 });
        if (G.samples.length > 200) G.samples.splice(0, G.samples.length - 200);
        noteOwnRate(m);
    }
    if (type === "end_guild_skilling") G.live = null;
}

// Each member's pace against the median of their level, from a finished trial's stats.
function learnFactors(stats) {
    const levels = {};
    for (const [id, l] of Object.entries(G.levels)) if (l.skillingTrialLevel) levels[id] = l.skillingTrialLevel;
    const found = memberFactors(stats.filter((s) => s.workDone > 0), levels);
    if (!Object.keys(found).length) return;
    const all = readJson(FACTORS_KEY, {});
    for (const [id, byTrial] of Object.entries(found)) all[id] = { ...(all[id] || {}), ...byTrial };
    writeJson(FACTORS_KEY, all);
}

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
    const factors = readJson(FACTORS_KEY, {});
    const slots = data.guildBuildingDetailMap?.["/guild_buildings/skilling_encampment"]?.skillingTrialSlotsPerLevel || 0;
    const cap = 20 + slots * (G.buildings["/guild_buildings/skilling_encampment"] || 0);
    return hrids.map((hrid) => {
        const members = Object.values(G.characters)
            .filter((c) => c.status === "joined" && c.signedUpSkillingTrialHrid === hrid && sameWeek(c.signupWeekStartAt, week))
            .map((c) => {
                const level = G.levels[c.characterID]?.skillingTrialLevel || 0;
                return { id: c.characterID, level, rate: memberRate(level, factors[c.characterID]?.[hrid]), known: !!factors[c.characterID]?.[hrid] };
            });
        return { hrid, skill: skillOf(hrid), cap, members };
    });
}
const sameWeek = (a, b) => !!a && !!b && new Date(a).getTime() === new Date(b).getTime();

// Your pace in a skill: measured in a trial (scaled to your level now), your factor from a past
// trial's stats, else the median of your level.
function myRates(trials) {
    const rates = readJson(RATES_KEY, {});
    const factors = readJson(FACTORS_KEY, {})[myId()] || {};
    const out = {};
    for (const t of trials) {
        const level = myLevel(t.skill);
        if (!level) continue;
        const seen = rates[t.skill];
        if (seen?.rate > 0 && seen.level > 0) out[t.skill] = { level, rate: seen.rate * (medianRate(level) / medianRate(seen.level)), measured: true };
        else out[t.skill] = { level, rate: memberRate(level, factors[t.hrid]), measured: !!factors[t.hrid] };
    }
    return out;
}

const cap1 = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const pts = (n) => Math.floor(n).toLocaleString("en-US");

function adviceHtml() {
    const trials = weekTrials();
    if (!trials.length) return "";
    const advice = signupAdvice(trials, { id: myId(), rates: myRates(trials) });
    const best = advice.find((a) => a.gain !== null && !a.full);
    const rows = advice
        .map((a) => {
            const gain = a.gain === null ? "–" : `<b>+${pts(a.gain)}</b>`;
            const where = a.with === null ? "" : ` → ${pts(a.with)} (tier ${a.cleared}${a.progress > 0.05 ? ` +${Math.round(a.progress * 100)} %` : ""})`;
            const note = [a.mine ? "you are here" : "", a.full ? "full" : "", a.level ? `you Lv.${a.level}${a.measured ? "" : ", pace guessed"}` : "no level"].filter(Boolean).join(" · ");
            return `<tr${a === best ? ' style="background:rgba(80,200,120,.15)"' : ""}><td>${esc(cap1(a.skill))}</td><td style="text-align:right">${a.members}</td><td style="text-align:right">${pts(a.without)}${where}</td><td style="text-align:right">${gain}</td><td style="opacity:.75">${esc(note)}</td></tr>`;
        })
        .join("");
    const why = "The guild's points from each trial with the sign-ups now, without you and with you. Others at their sign-up level and the median pace for it, or their own from a past trial's Stats (open Stats after a trial); yours measured in a trial. A big trial gains little from one more member, a small one a lot. Combat barely scores until a party clears tier 1.";
    return `<details class="mwia-guild-box" style="${BOX}">
      <summary style="cursor:pointer" title="${esc(why)}">🏰 ${best ? `Sign up for <b>${esc(cap1(best.skill))}</b>: +${pts(best.gain)} points${best.mine ? " ✓" : ""}` : "No skilling trial to advise"}</summary>
      <table style="width:100%;border-collapse:collapse;margin-top:4px"><tr style="opacity:.7"><td>Trial</td><td style="text-align:right">Others</td><td style="text-align:right">Points</td><td style="text-align:right">You add</td><td></td></tr>${rows}</table></details>`;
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
    const members = trial?.members?.length ? trial.members : (m.participantIds || []).map(() => ({ level: 100, rate: medianRate(100) }));
    const left = secondsLeft(m.trialHrid);
    const n = (m.participantIds || []).length || members.length;
    const est = liveEstimate(G.samples, members, left ?? 0, n);
    if (!est) return "";
    const mine = liveRate(m) * (m.successRate ?? 1);
    const share = est.pace > 0 && mine > 0 ? ` · you ≈ ${Math.round((100 * mine) / est.pace)} % of the pace` : "";
    const end = est.end ? ` · by the end (${clock(left)} left): <b>tier ${est.end.cleared}${est.end.progress > 0.05 ? ` +${Math.round(est.end.progress * 100)} %` : ""}</b> ≈ ${pts(est.end.points)} points` : "";
    return `<div class="mwia-guild-live" style="margin:6px 0;padding:6px 8px;border:1px solid rgba(255,255,255,.15);border-radius:6px;font-size:13px">
      ⏱ <b>${esc(cap1(skillOf(m.trialHrid)))} tier ${est.tier}</b>: ${Math.round(est.progress * 100)} % (${pts(m.currentWorkValue || 0)} / ${pts(tierWork(est.tier, n))})${est.eta ? ` · next tier in <b>${clock(est.eta)}</b>` : " · measuring the pace…"}${share}${end}</div>`;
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
    const key = [pricesStamp(), Object.keys(G.buffs || {}).length, JSON.stringify(G.buildings || {})].join("|");
    if (G.credits && G.credits.key === key && Date.now() - G.credits.at < 60000) return G.credits;
    const held = inventoryCounts(state.items || new Map());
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

// "Emp Tea Leaf 182" – with 🔨 Make when making it is cheaper.
function wayHtml(o, colour, need) {
    const count = o.itemCount * Math.max(1, Math.ceil((need.get(colour) || o.creditCount) / o.creditCount));
    const make = o.route === "make" ? ` <button class="mwia-guild-make" data-hrid="${esc(o.hrid)}" data-count="${count}" title="Cheaper made than bought (${o.buyPerCredit === null ? "not for sale" : `buy ${shortCoins(o.buyPerCredit)}`}): into the 🔨 Make tab" style="font-size:11px;padding:0 4px">🔨 Make</button>` : "";
    return `<b>${esc(itemName(o.hrid))}</b> ${shortCoins(o.perCredit)}${make}`;
}
const shortName = (hrid) => esc(itemName(hrid).replace(" Guild Credit", ""));

// The Shop tab: one line a colour – the cheapest way – and the next buff levels; the rest on a tap.
function creditsHtml() {
    const c = credits();
    if (!c) return "";
    const rows = COLOURS.filter((h) => c.cheap[h]?.get[0])
        .map((h) => `<div>${shortName(h)}: ${wayHtml(c.cheap[h].get[0], h, c.need)}</div>`)
        .join("");
    const buffs = c.next
        .map((b) => {
            const name = (c.data.guildShrineDetailMap?.[b.shrineHrid]?.name || b.shrineHrid.split("/").pop()).replace("Shrine of ", "");
            return `<div>${esc(name)} ${b.isCombat ? "combat" : "skilling"} Lv.${b.level}: ${b.tokens} tokens${b.coins > 0 ? ` + ≈${shortCoins(b.coins)}` : ""}</div>`;
        })
        .join("");
    return `<details class="mwia-guild-box" style="${BOX}"><summary style="cursor:pointer" title="Coins a credit: bought at the ask, or 🔨 made by you (materials, teas and your time, as the 🔨 Make tab counts) when that is cheaper. Equipment converts at +0.">💱 <b>Cheapest credits</b></summary>
      ${rows}${buffs ? `<div style="margin-top:6px;opacity:.85"><b>Next buff levels</b>${buffs}</div>` : ""}</details>`;
}

// The game's exchange window for one colour, under its description: the cheapest item, how many
// credits you want (the next shrine buff's lack to begin with) and one button – 🛒 to the cart when
// buying is cheapest, 🔨 into the Make tab when making it is; the other items to pick on a tap.
// Built once per colour and choice, so typing in the field isn't undone by the next render.
const EX_STYLE = "font:inherit;font-size:.92em;margin:8px auto;max-width:28em;text-align:center;line-height:1.5";
const BTN = "font:inherit;font-size:.95em;border:none;border-radius:4px;padding:3px 10px;margin-left:6px;cursor:pointer;color:#fff;background:#3f8a5a";

function exchangeColour(content) {
    // The colour is in the window's title: the nearest ancestor naming exactly one (higher up, the Shop's tiles name them all).
    for (let node = content, up = 0; node && up < 6; node = node.parentElement, up++) {
        const named = COLOURS.filter((h) => node.textContent.includes(itemName(h)));
        if (named.length === 1) return named[0];
        if (named.length > 1) return null;
    }
    return null;
}

function exchangeWays(colour) {
    const c = credits();
    const ways = c?.cheap[colour]?.get || [];
    const ex = (G.ex ||= {});
    if (ex.colour !== colour) Object.assign(ex, { colour, pick: 0, credits: c?.need.get(colour) || (ways[0] ? ways[0].creditCount * 10 : 100) });
    return { c, ways, ex, way: ways[Math.min(ex.pick, ways.length - 1)] };
}

// What the button does for that many credits: units of the item, less what you hold when buying.
function exchangePlan(way, credits, held) {
    const units = Math.ceil(Math.max(1, credits) / way.creditCount) * way.itemCount;
    const have = held.get(way.hrid) || 0;
    const unitCost = (way.perCredit * way.creditCount) / way.itemCount;
    const toGet = way.route === "make" ? units : Math.max(0, units - have);
    return { units, have, toGet, coins: toGet * unitCost };
}

function exchangeLabel(way, plan) {
    if (way.route === "make") return `🔨 Plan ${plan.units.toLocaleString("en-US")} ${itemName(way.hrid)}`;
    if (!plan.toGet) return `✓ You have the ${plan.units.toLocaleString("en-US")}`;
    return `🛒 ${plan.toGet.toLocaleString("en-US")} ${itemName(way.hrid)} · ${shortCoins(plan.coins)}`;
}

function exchangeBox(content, colour) {
    const { c, ways, ex, way } = exchangeWays(colour);
    if (!way) return null;
    const plan = exchangePlan(way, ex.credits, c.held);
    const others = ways
        .map((o, i) => (i === ex.pick ? "" : `<button class="mwia-gx-pick" data-pick="${i}" style="font:inherit;background:none;border:none;color:inherit;text-decoration:underline;cursor:pointer;padding:0 4px">${esc(itemName(o.hrid))} ${shortCoins(o.perCredit)}${o.route === "make" ? " 🔨" : ""}</button>`))
        .filter(Boolean)
        .join("");
    const how = way.route === "make" ? ` <span title="Cheaper made than bought${way.buyPerCredit === null ? " (not for sale)" : ` (${shortCoins(way.buyPerCredit)} bought)`}: materials, teas and your time, as the 🔨 Make tab counts">🔨</span>` : "";
    return `<div><span style="opacity:.75">${ex.pick ? "Picked" : "Cheapest"}:</span> <b>${esc(itemName(way.hrid))}</b>${how} · ${shortCoins(way.perCredit)} a credit${plan.have ? ` <span style="opacity:.75">(you have ${plan.have.toLocaleString("en-US")})</span>` : ""}</div>
      <div style="margin-top:4px"><input class="mwia-gx-credits" type="number" inputmode="numeric" min="1" value="${ex.credits}" style="font:inherit;width:5.5em;text-align:right;padding:2px 6px;color:inherit;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.35);border-radius:4px"> credits<button class="mwia-gx-go" style="${BTN}">${esc(exchangeLabel(way, plan))}</button></div>
      ${others ? `<div style="opacity:.75;margin-top:2px">or ${others}</div>` : ""}`;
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
    const key = [colour, G.ex?.pick, G.credits?.at].join("|");
    const typing = document.activeElement?.classList?.contains("mwia-gx-credits") && box.contains(document.activeElement);
    if (box.dataset.key === key || typing) return;
    const html = exchangeBox(content, colour);
    if (!html) return box.remove();
    box.innerHTML = html;
    box.dataset.key = [colour, G.ex.pick, G.credits?.at].join("|");
}

function onExchangeInput(event) {
    const input = event.target.closest?.(".mwia-gx-credits");
    if (!input) return;
    event.stopPropagation();
    const value = Math.max(1, Math.floor(Number(input.value) || 0));
    G.ex.credits = value;
    const { c, way } = exchangeWays(G.ex.colour);
    const button = input.parentElement.querySelector(".mwia-gx-go");
    if (way && button) button.textContent = exchangeLabel(way, exchangePlan(way, value, c.held));
}

async function onExchangeClick(event) {
    const pick = event.target.closest?.(".mwia-gx-pick");
    const go = event.target.closest?.(".mwia-gx-go");
    if (!pick && !go) return;
    event.preventDefault();
    event.stopPropagation();
    if (pick) {
        G.ex.pick = Number(pick.dataset.pick) || 0;
        const box = pick.closest(".mwia-guild-exchange");
        if (box) delete box.dataset.key;
        return render();
    }
    const { c, way } = exchangeWays(G.ex.colour);
    if (!way) return;
    const plan = exchangePlan(way, G.ex.credits, c.held);
    if (way.route === "make") return planMake(way.hrid, plan.units);
    if (!plan.toGet) return;
    const label = go.textContent;
    try {
        const outcome = await addToCart(G.win, [{ hrid: way.hrid, quantity: plan.toGet }]);
        go.textContent = outcome.failed?.length ? "Couldn't add it" : "✓ In the 🛒 cart";
    } catch {
        go.textContent = "Couldn't add it";
    }
    setTimeout(() => (go.textContent = label), 2500);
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
        const open = box.querySelector("details")?.open;
        box.innerHTML = html;
        if (open !== undefined && box.querySelector("details")) box.querySelector("details").open = open;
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
            place(shop, "mwia-guild-shop", creditsHtml(), "afterbegin");
            markBuffTiles(shop);
        }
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
    // The exchange window's field and buttons (in capture: the game's window doesn't see them).
    document.addEventListener("click", onExchangeClick, true);
    document.addEventListener("input", onExchangeInput, true);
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
