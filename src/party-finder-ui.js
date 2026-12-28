// 🔍 Group finder in the game's Find Party tab: a box above it with your combat level and the
// group zones and tiers worth a look first (where you do best on your own, from the ⚔ plan's
// nightly look at every zone), each a button that shows that zone's parties – the game's own
// list request, one tap each – plus every group zone and tier, marked with what was seen there.
// In the list the game shows, parties with an empty slot your combat level fits are outlined
// green with the slot's role, the rest dimmed. Nothing is joined or sent on its own.
// With the ⚔ plan's group simulation (partyNow) the zones are ranked by your share in a duo or
// trio of copies of you, against your best zone alone. Your fights (the game's Loot & XP Log,
// with the party each was fought in) are kept on the Pi and set against the simulation.

import { actionName, getClientData } from "./game-data.js";
import { esc } from "./format.js";
import { onStateChange, state } from "./game-state.js";
import { openFindParty } from "./game-nav.js";
import { combatPlanResult, onCombatPlanChange } from "./combat-plan-sync.js";
import { ROLE_NAMES, agoShort, combatLevelOf, keepSeen, partyZones, suggestGroupZones, suggestZones, summarizeList, summarizeParty, zoneTierKey } from "./party-finder.js";
import { fightRecords, mergeFights, simulatedFor, sizeName, trackSessions } from "./fights.js";
import { combatResult } from "./combat-log.js";
import { fightPrices } from "./job-log.js";
import { piConfig, piStatus } from "./pi-sync.js";
import { shortCoins } from "./format.js";

const FIND = '[class*="FindParty_findParty"]';
const PARTY = '[class*="FindParty_party__"]';
const PARTY_NAME = '[class*="FindParty_partyName"]';
const SLOT = '[class*="FindParty_partySlot__"]';
const SEEN_KEY = "mwia-party-seen";
const SESSIONS_KEY = "mwia-party-sessions";
const FIGHTS_KEY = "mwia-fights"; // { character: { fights, sent: [keys] } }
const FIGHTS_IN_BROWSER = 80;
const SEND_AFTER_MS = 4000;
const FIGHTS_SHOWN = 6;
const SCAN_MS = 150;
const TAP_COOLDOWN_MS = 5000; // the game's own Refresh waits 4.9 s

const P = { timer: null, cooldownUntil: 0, note: "", open: false, sendTimer: null, sending: null, read: null };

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
        // kept for this page only
    }
};
const characterId = () => state.character?.character?.id ?? null;

// ---------- your fights ----------

function fightsKept() {
    const all = readJson(FIGHTS_KEY, {});
    return all[characterId()] || { fights: [], sent: [] };
}
function keepFights(entry) {
    const id = characterId();
    if (id === null) return;
    const fights = mergeFights(entry.fights, []).slice(0, FIGHTS_IN_BROWSER);
    const keys = new Set(fights.map((f) => f.key));
    writeJson(FIGHTS_KEY, { ...readJson(FIGHTS_KEY, {}), [id]: { fights, sent: (entry.sent || []).filter((k) => keys.has(k)) } });
}

function noteParty(now = Date.now()) {
    writeJson(SESSIONS_KEY, trackSessions(readJson(SESSIONS_KEY, []), state.character?.partyInfo || null, now));
}

function noteFights(now = Date.now()) {
    const records = fightRecords(state.lootLog, readJson(SESSIONS_KEY, []), state.character?.characterActions, now);
    if (!records.length) return;
    const kept = fightsKept();
    const before = new Map(kept.fights.map((f) => [f.key, JSON.stringify(f)]));
    const changed = records.filter((f) => before.get(f.key) !== JSON.stringify(f)).map((f) => f.key);
    if (!changed.length) return;
    keepFights({ fights: mergeFights(kept.fights, records), sent: kept.sent.filter((k) => !changed.includes(k)) });
    clearTimeout(P.sendTimer);
    P.sendTimer = setTimeout(sendFights, SEND_AFTER_MS);
}

const piFights = () => (piConfig() && piStatus().fights ? piConfig() : null);

function sendFights() {
    const config = piFights();
    if (!config || P.sending) return P.sending;
    P.sending = (async () => {
        await null;
        try {
            const kept = fightsKept();
            const sent = new Set(kept.sent);
            const fresh = kept.fights.filter((f) => !sent.has(f.key)).slice(0, 100);
            if (!fresh.length) return;
            const response = await fetch(`${config.url}/fights`, { method: "POST", headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ character: String(characterId()), fights: fresh }), cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const now = fightsKept();
            keepFights({ fights: now.fights, sent: [...new Set([...now.sent, ...fresh.map((f) => f.key)])] });
        } catch (error) {
            console.warn("[MWI Advisor] fights to the Pi", error);
        } finally {
            P.sending = null;
        }
    })();
    return P.sending;
}

// The Pi's fights (from every device), once a page.
function readFights() {
    const config = piFights();
    if (!config || P.read || characterId() === null) return;
    P.read = (async () => {
        await null;
        try {
            const response = await fetch(`${config.url}/fights?character=${encodeURIComponent(String(characterId()))}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const answer = await response.json();
            const kept = fightsKept();
            const theirs = answer.fights || [];
            keepFights({ fights: mergeFights(theirs, kept.fights), sent: [...new Set([...kept.sent, ...theirs.map((f) => f.key)])] });
            schedule();
        } catch (error) {
            console.warn("[MWI Advisor] fights from the Pi", error);
        }
    })();
}

const short = (n) => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + "M" : n >= 1e3 ? Math.round(n / 1e3) + "k" : String(Math.round(n)));
const duration = (h) => (h >= 1 ? `${Math.floor(h)}h${String(Math.round((h % 1) * 60)).padStart(2, "0")}` : `${Math.max(1, Math.round(h * 60))}m`);

function fightsHtml(plan) {
    const fights = fightsKept().fights.slice(0, FIGHTS_SHOWN);
    if (!fights.length) return "";
    let prices = null;
    try {
        prices = fightPrices();
    } catch {
        prices = null;
    }
    const rows = fights.map((f) => {
        const r = prices ? combatResult({ drops: f.drops, xpGains: f.xp }, f.hours, prices) : null;
        const xpDay = r ? (r.xpTotal / f.hours) * 24 : null;
        const lootDay = r ? (r.lootValue / f.hours) * 24 : null;
        const sim = simulatedFor(f, plan?.zonesNow, plan?.partyNow);
        const vs = (perHour) => (perHour ? ` <span class="mwia-pf-dimtext">(sim ${short(perHour * 24)})</span>` : "");
        return `<tr><td>${esc(zoneName(f.zoneHrid))}${f.tier !== null ? ` T${f.tier}` : ""}</td><td>${sizeName(f.size)}</td><td>${duration(f.hours)}</td><td>${xpDay !== null ? short(xpDay) + vs(sim?.xpPerHour) : "–"}</td><td>${lootDay !== null ? shortCoins(lootDay) + vs(sim?.lootPerHour) : "–"}</td></tr>`;
    });
    return `<details class="mwia-pf-fights"><summary>Your fights (the game's log, kept on the Pi): XP and loot a day against the simulation</summary><table class="mwia-pf-table"><tr><th>Zone</th><th>Party</th><th>Time</th><th>XP/day</th><th>Loot/day</th></tr>${rows.join("")}</table></details>`;
}

function loadSeen() {
    try {
        return keepSeen(JSON.parse(localStorage.getItem(SEEN_KEY) || "{}"), null);
    } catch {
        return {};
    }
}

function saveSeen(seen) {
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch {
        // kept for nothing; the next list is seen anyway
    }
}

const myLevel = () => combatLevelOf(state.character);
const zoneName = (hrid) => actionName(hrid) || String(hrid).split("/").pop();
const roleText = (roles) => roles.map((r) => ROLE_NAMES[r] || r).join(", ");

function seenText(s) {
    if (!s) return "not looked at yet";
    return `seen ${agoShort(s.at)} ago: ${s.parties} ${s.parties === 1 ? "party" : "parties"}, ${s.withRoom} with room for you${s.roles?.length ? ` (${roleText(s.roles)})` : ""}`;
}

function chip(zoneHrid, tier, label, seen, extra = "", title = "") {
    const s = seen[zoneTierKey(zoneHrid, tier)];
    const here = state.partyList && zoneTierKey(state.partyList.actionHrid, state.partyList.difficultyTier) === zoneTierKey(zoneHrid, tier);
    const mark = !s ? "" : s.withRoom ? `<span class="mwia-pf-ok">✓${s.withRoom}</span>` : `<span class="mwia-pf-none">–</span>`;
    const cls = ["mwia-pf-chip", s ? (s.withRoom ? "mwia-pf-room" : "mwia-pf-noroom") : "", here ? "mwia-pf-here" : ""].filter(Boolean).join(" ");
    const tip = [title, seenText(s)].filter(Boolean).join(" · ");
    return `<button class="${cls}" data-pf-zone="${esc(zoneHrid)}" data-pf-tier="${tier}" title="${esc(tip)}">${esc(label)}${extra}${mark}</button>`;
}

function boxHtml() {
    const data = getClientData();
    const zones = partyZones(data);
    const seen = loadSeen();
    const level = myLevel();
    const plan = combatPlanResult();
    const grouped = plan?.partyNow?.length ? suggestGroupZones(zones, plan.partyNow, plan.zonesNow) : null;
    const suggested = grouped ? grouped.list : suggestZones(zones, plan?.zonesNow);
    const inParty = !!state.character?.partyInfo;
    const list = state.partyList;
    let here = "";
    if (list) {
        const s = summarizeList(list, level, list.receivedAt);
        here = ` · ${esc(zoneName(s.zoneHrid))} T${s.tier}: <b>${s.withRoom}</b> of ${s.parties} ${s.parties === 1 ? "party has" : "parties have"} room for you`;
    }
    let html = `<div class="mwia-pf-head"><b>🔍 Group finder</b> <span>MWI Advisor</span></div>`;
    html += `<div class="mwia-pf-line">Your combat level <b>${level}</b>${here}${inParty ? ` · <span class="mwia-pf-warn">you're in a party</span>` : ""}</div>`;
    if (grouped && suggested.length) {
        const best = grouped.soloBest;
        html += `<div class="mwia-pf-label">Where a party gives <b>you</b> the most – your share in a duo or trio of players like you${plan?.settings?.style ? ` (${esc(plan.settings.style)}, the ⚔ plan's loadout)` : ""}${best ? `; your best alone: ${esc(zoneName(best.zoneHrid))} T${best.tier}, <b>${best.levelsPerDay.toFixed(1)}</b> levels a day` : ""}. Green: more than that.</div><div class="mwia-pf-chips">`;
        for (const z of suggested) {
            const line = (r, name) => (r ? `${name} ${r.levelsPerDay.toFixed(2)} levels a day, ${short((r.xpPerHour || 0) * 24)} XP and ${shortCoins((r.lootPerHour || 0) * 24)} loot a day, ${(r.deathsPerHour || 0).toFixed(1)} deaths an hour` : "");
            const title = [line(z.duo, "Duo:"), line(z.trio, "Trio:"), z.solo ? line(z.solo, "Alone:") : "Alone: not simulated"].filter(Boolean).join(" · ");
            html += chip(z.zoneHrid, z.tier, `${zoneName(z.zoneHrid)} T${z.tier}`, seen, `<small${z.beats ? ' class="mwia-pf-better"' : ""}>${z.best.levelsPerDay.toFixed(1)}/d ${z.best.size === 2 ? "duo" : "trio"}</small>`, title);
        }
        html += `</div>`;
    } else if (suggested.length) {
        const style = plan?.settings?.style ? ` (${esc(plan.settings.style)}, the ⚔ plan's loadout)` : "";
        html += `<div class="mwia-pf-label">Look here first – where you do best on your own${style}; ↑ a tier up, which a party may carry:</div><div class="mwia-pf-chips">`;
        for (const z of suggested) {
            const solo = z.solo ? `<small>${z.solo.levelsPerDay.toFixed(1)}/d</small>` : "";
            const title = z.solo ? `Solo: ${z.solo.levelsPerDay.toFixed(2)} levels a day, ${(z.solo.deathsPerHour || 0).toFixed(1)} deaths an hour` : "A tier above one you do well in alone";
            html += chip(z.zoneHrid, z.tier, `${zoneName(z.zoneHrid)} T${z.tier}${z.up ? " ↑" : ""}`, seen, solo, title);
        }
        html += `</div>`;
    } else {
        html += `<div class="mwia-pf-dim">Which zones suit you comes with the ⚔ plan's next run on the Pi (its first look simulates every zone and tier with your loadout). Meanwhile every group zone is below.</div>`;
    }
    html += `<details class="mwia-pf-all"${P.open || !suggested.length ? " open" : ""}><summary>All group zones</summary>`;
    for (const z of zones) {
        html += `<div class="mwia-pf-row"><span class="mwia-pf-zone">${esc(zoneName(z.zoneHrid))}${z.isDungeon ? " <small>dungeon</small>" : ""}</span><span class="mwia-pf-chips">${z.tiers.map((t) => chip(z.zoneHrid, t, `T${t}`, seen)).join("")}</span></div>`;
    }
    html += `</details>`;
    html += fightsHtml(plan);
    html += `<div class="mwia-pf-dim">One tap shows that zone's parties (the game's own list, one request). ✓n: parties with an empty slot for level ${level}; –: none when last seen.${P.note ? ` <span class="mwia-pf-warn">${esc(P.note)}</span>` : ""}</div>`;
    return html;
}

function ensureBox(find) {
    let box = find.parentElement?.querySelector(":scope > .mwia-pf-box");
    if (!box) {
        box = document.createElement("div");
        box.className = "mwia-pf-box";
        box.addEventListener("click", onBoxClick);
        box.addEventListener("toggle", (e) => {
            if (e.target.matches?.("details.mwia-pf-all")) P.open = e.target.open;
        }, true);
        find.parentElement.insertBefore(box, find);
    }
    const html = boxHtml();
    if (box.dataset.html !== html) {
        box.dataset.html = html;
        box.innerHTML = html;
    }
}

function onBoxClick(event) {
    const button = event.target.closest?.("[data-pf-zone]");
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (Date.now() < P.cooldownUntil) {
        P.note = "Wait a few seconds between lists (as the game's Refresh does).";
        schedule();
        return;
    }
    P.cooldownUntil = Date.now() + TAP_COOLDOWN_MS;
    const ok = openFindParty(button.dataset.pfZone, Number(button.dataset.pfTier) || 0);
    P.note = ok ? "" : "Couldn't show it – pick the zone and tier in the game's Find Party.";
    schedule();
}

// The game's party cards: green with the slot's role where an empty slot fits your level, dimmed otherwise.
function markParties(find) {
    const list = state.partyList;
    if (!list) return;
    const level = myLevel();
    const infos = [...(list.linkedPartyInfo ? [list.linkedPartyInfo] : []), ...(list.partyInfoList || [])];
    const parties = infos.map((info) => summarizeParty(info, level)).filter((p) => p.leader);
    for (const card of find.querySelectorAll(PARTY)) {
        const name = card.querySelector(PARTY_NAME)?.textContent || "";
        const party = parties.find((p) => name.startsWith(p.leader + "'")) || parties.find((p) => name.includes(p.leader));
        if (!party) continue;
        const mark = party.fits ? "fit" : "nofit";
        if (card.dataset.mwiaParty !== mark) card.dataset.mwiaParty = mark;
        let tag = card.querySelector(":scope > .mwia-pf-tag");
        if (!tag) {
            tag = document.createElement("div");
            tag.className = "mwia-pf-tag";
            card.insertBefore(tag, card.firstChild);
        }
        const text = party.fits ? `✓ Room for you (level ${level}): ${roleText(party.roles)}` : party.empty ? `No empty slot for level ${level}` : "Full";
        if (tag.textContent !== text) tag.textContent = text;
        card.querySelectorAll(SLOT).forEach((slot, i) => {
            const fit = party.slots[i]?.fits ? "1" : "";
            if ((slot.dataset.mwiaSlotFit || "") !== fit) {
                if (fit) slot.dataset.mwiaSlotFit = fit;
                else delete slot.dataset.mwiaSlotFit;
            }
        });
    }
}

function scan() {
    P.timer = null;
    const find = document.querySelector(FIND);
    if (!find) return;
    if (!state.character || !getClientData()) {
        P.timer = setTimeout(scan, 1000); // the game's data still loading: look again
        return;
    }
    readFights();
    try {
        ensureBox(find);
        markParties(find);
    } catch (error) {
        console.warn("[MWI Advisor] group finder", error);
    }
}

function schedule() {
    if (P.timer) return;
    P.timer = setTimeout(scan, SCAN_MS);
}

export function startPartyFinder() {
    new MutationObserver((records) => {
        if (records.every((r) => r.target.closest?.(".mwia-pf-box, .mwia-pf-tag"))) return;
        schedule();
    }).observe(document.body, { childList: true, subtree: true });
    onStateChange((type, data) => {
        try {
            if (type === "init_character_data" || type === "party_updated") noteParty();
            if (type === "loot_log_updated" || type === "init_character_data") noteFights();
        } catch (error) {
            console.warn("[MWI Advisor] fights", error);
        }
        if (type === "party_list_updated") saveSeen(keepSeen(loadSeen(), summarizeList(data, myLevel())));
        if (type === "party_list_updated" || type === "party_updated" || type === "loot_log_updated" || type === "init_character_data" || type === "skills_updated" || type === "character_stats_updated") schedule();
    });
    onCombatPlanChange(schedule);
    schedule();
}
