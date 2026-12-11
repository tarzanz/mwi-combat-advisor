// 🔍 Group finder in the game's Find Party tab: a box above it with your combat level and the
// group zones and tiers worth a look first (where you do best on your own, from the ⚔ plan's
// nightly look at every zone), each a button that shows that zone's parties – the game's own
// list request, one tap each – plus every group zone and tier, marked with what was seen there.
// In the list the game shows, parties with an empty slot your combat level fits are outlined
// green with the slot's role, the rest dimmed. Nothing is joined or sent on its own.

import { actionName, getClientData } from "./game-data.js";
import { esc } from "./format.js";
import { onStateChange, state } from "./game-state.js";
import { openFindParty } from "./game-nav.js";
import { combatPlanResult, onCombatPlanChange } from "./combat-plan-sync.js";
import { ROLE_NAMES, agoShort, combatLevelOf, keepSeen, partyZones, suggestZones, summarizeList, summarizeParty, zoneTierKey } from "./party-finder.js";

const FIND = '[class*="FindParty_findParty"]';
const PARTY = '[class*="FindParty_party__"]';
const PARTY_NAME = '[class*="FindParty_partyName"]';
const SLOT = '[class*="FindParty_partySlot__"]';
const SEEN_KEY = "mwia-party-seen";
const SCAN_MS = 150;
const TAP_COOLDOWN_MS = 5000; // the game's own Refresh waits 4.9 s

const P = { timer: null, cooldownUntil: 0, note: "", open: false };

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
    const suggested = suggestZones(zones, plan?.zonesNow);
    const inParty = !!state.character?.partyInfo;
    const list = state.partyList;
    let here = "";
    if (list) {
        const s = summarizeList(list, level, list.receivedAt);
        here = ` · ${esc(zoneName(s.zoneHrid))} T${s.tier}: <b>${s.withRoom}</b> of ${s.parties} ${s.parties === 1 ? "party has" : "parties have"} room for you`;
    }
    let html = `<div class="mwia-pf-head"><b>🔍 Group finder</b> <span>MWI Advisor</span></div>`;
    html += `<div class="mwia-pf-line">Your combat level <b>${level}</b>${here}${inParty ? ` · <span class="mwia-pf-warn">you're in a party</span>` : ""}</div>`;
    if (suggested.length) {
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
    if (!state.character || !getClientData()) return;
    const find = document.querySelector(FIND);
    if (!find) return;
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
        if (type === "party_list_updated") saveSeen(keepSeen(loadSeen(), summarizeList(data, myLevel())));
        if (type === "party_list_updated" || type === "party_updated" || type === "init_character_data" || type === "skills_updated" || type === "character_stats_updated") schedule();
    });
    onCombatPlanChange(schedule);
    schedule();
}
