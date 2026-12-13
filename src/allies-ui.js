// The 📚 library of other players in the page (src/allies.js does the sums): every profile you open
// (profile_shared) and every trial sign-up's View Loadout (loadout_shared) is kept, classed, and
// sent to the Pi, which keeps them for all your devices; a short "📚 saved" line in the game's
// window says what it was classed as. The Pi's index (name, class, level) is read once a page; a
// player's whole record only when a party needs it (ensureAllies).

import { onRawMessage, state } from "./game-state.js";
import { getClientData } from "./game-data.js";
import { piConfig, piStatus } from "./pi-sync.js";
import { closeProfile, viewProfile } from "./game-nav.js";
import { guildMembers } from "./guild-ui.js";
import { CLASS_VERSION, allyFromLoadout, allyFromProfile, allyIndex, classLabel, classify, mergeAlly } from "./allies.js";

const LOCAL_KEY = "mwia-allies"; // only without a Pi, and only a few
const LOCAL_KEPT = 30;
// index: name -> { name, at, class, combatLevel, loadout, fights }; full: name -> the whole record.
const A = { index: new Map(), full: new Map(), pending: [], loaded: false, last: null, sending: null, autoClose: null, skipped: new Set() };
const characterId = () => state.character?.character?.id ?? null;

export const alliesList = () => [...A.index.values()].sort((a, b) => (b.at || 0) - (a.at || 0));
export const allyIndexByName = (name) => A.index.get(name) || null;
// The whole record when this page has it (seen here, or fetched by ensureAllies).
export const allyByName = (name) => A.full.get(name) || null;

function keepLocal() {
    if (piConfig()) return;
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify([...A.full.values()].sort((a, b) => b.at - a.at).slice(0, LOCAL_KEPT)));
    } catch {
        // for this page
    }
}

function note(ally) {
    if (!ally) return;
    const merged = mergeAlly(A.full.get(ally.name), ally, getClientData());
    A.full.set(ally.name, merged);
    A.index.set(ally.name, allyIndex(merged));
    A.pending = [...A.pending.filter((a) => a.name !== ally.name), merged];
    A.last = { name: ally.name, at: Date.now() };
    keepLocal();
    send();
    // Opened by "Log next": logged, so the window closes again (a moment later, so the game has drawn it).
    if (A.autoClose && A.autoClose.name === ally.name && Date.now() - A.autoClose.at < 15000) {
        A.autoClose = null;
        setTimeout(closeProfile, 400);
    }
}

// ---------- the Members tab: log the members not in the library (or not seen for 20 days) ----------
const STALE_MS = 20 * 24 * 3600 * 1000;
function membersToLog() {
    const now = Date.now();
    return guildMembers()
        .filter((m) => !m.me && m.name)
        // Logged before the skilling levels were kept (v0.132.0) counts as never logged.
        .map((m) => ({ ...m, seen: A.index.get(m.name)?.skills ? A.index.get(m.name).at || 0 : 0 }))
        .filter((m) => now - m.seen > STALE_MS && !A.skipped.has(m.name))
        .sort((a, b) => a.seen - b.seen || a.name.localeCompare(b.name));
}

function markMembers() {
    const table = document.querySelector('[class*="GuildPanel_membersTableContainer"]');
    if (!table) return;
    let bar = table.parentElement.querySelector(":scope > .mwia-log-members");
    if (!bar) {
        bar = document.createElement("div");
        bar.className = "mwia-log-members";
        bar.style.cssText = "text-align:center;margin:6px 0;font:inherit";
        table.insertAdjacentElement("beforebegin", bar);
    }
    const todo = membersToLog();
    const html = todo.length
        ? `<button class="mwia-log-next" style="font:inherit;font-size:.9em;border:none;border-radius:6px;padding:4px 12px;cursor:pointer;color:#fff;background:#3f8a5a;box-shadow:0 0 8px 2px rgba(90,220,140,.7)" title="Opens the next member's profile; the 📚 library keeps it and the window closes again. Never logged first, then the oldest (over 20 days).">📚 Log next: ${esc(todo[0].name)} · ${todo.length} left</button>`
        : `<span style="font-size:.85em;opacity:.6" title="Every member is in the 📚 library, none older than 20 days.">📚 All members logged ✓</span>`;
    if (bar.dataset.html !== html) {
        bar.innerHTML = html;
        bar.dataset.html = html;
    }
}

function onLogClick(event) {
    if (!event.target.closest?.(".mwia-log-next")) return;
    event.preventDefault();
    event.stopPropagation();
    const next = membersToLog()[0];
    if (!next) return;
    A.autoClose = { name: next.name, at: Date.now() };
    if (!viewProfile(next.name)) {
        A.autoClose = null;
        return;
    }
    // No profile in 8 s (hidden, or the request lost): passed over on this page, so the button moves on.
    setTimeout(() => {
        if ((A.index.get(next.name)?.at || 0) < A.autoClose?.at || A.autoClose?.name === next.name) A.skipped.add(next.name);
        markMembers();
    }, 8000);
}
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// The whole records of these players, fetched from the Pi when this page doesn't have them.
export async function ensureAllies(names) {
    const config = piConfig();
    const missing = [...new Set(names.filter((n) => n && A.index.has(n) && !A.full.has(n)))];
    if (!config || !piStatus().allies || !missing.length || characterId() === null) return;
    for (let i = 0; i < missing.length; i += 50) {
        const batch = missing.slice(i, i + 50);
        try {
            const response = await fetch(`${config.url}/allies?character=${encodeURIComponent(String(characterId()))}&names=${batch.map(encodeURIComponent).join(",")}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            for (const a of (await response.json()).allies || []) if (a?.name) A.full.set(a.name, mergeAlly(a, A.full.get(a.name), getClientData()));
        } catch (error) {
            console.warn("[MWI Advisor] allies from the Pi", error);
        }
    }
}

function onMessage(raw) {
    const type = /^\{"type":"(profile_shared|loadout_shared)"/.exec(raw.slice(0, 40))?.[1];
    if (!type) return;
    const m = JSON.parse(raw);
    const data = getClientData();
    note(type === "profile_shared" ? allyFromProfile(m.profile, data) : allyFromLoadout(m.loadout, data));
}

function send() {
    const config = piConfig();
    if (!config || !piStatus().allies || A.sending || !A.pending.length || characterId() === null) return;
    const batch = A.pending.slice(0, 50);
    A.sending = (async () => {
        await null;
        try {
            const response = await fetch(`${config.url}/allies`, { method: "POST", headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ character: String(characterId()), allies: batch }), cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            A.pending = A.pending.filter((a) => !batch.includes(a));
        } catch (error) {
            console.warn("[MWI Advisor] allies to the Pi", error);
        } finally {
            A.sending = null;
        }
    })();
}

async function load() {
    if (A.loaded) return;
    const config = piConfig();
    if (!config) {
        try {
            for (const a of JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]")) {
                if (!a?.name || A.full.has(a.name)) continue;
                A.full.set(a.name, a);
                A.index.set(a.name, allyIndex(a));
            }
        } catch {
            // none
        }
        A.loaded = true;
        return;
    }
    if (!piStatus().allies || characterId() === null) return;
    A.loaded = true;
    try {
        const response = await fetch(`${config.url}/allies?character=${encodeURIComponent(String(characterId()))}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(30000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        for (const entry of (await response.json()).allies || []) {
            const here = A.index.get(entry.name);
            if (!here || (here.at || 0) < (entry.at || 0)) {
                A.index.set(entry.name, entry);
                if (here) A.full.delete(entry.name); // a newer one on the Pi: fetched when needed
            }
        }
    } catch (error) {
        A.loaded = false;
        console.warn("[MWI Advisor] allies from the Pi", error);
        return;
    }
    await reclassify();
}

// Records classed by an older rule: fetched, classed again and sent back (the same time, so the Pi takes them).
async function reclassify() {
    const old = [...A.index.values()].filter((a) => (a.class?.v || 0) < CLASS_VERSION).map((a) => a.name);
    if (!old.length) return;
    await ensureAllies(old);
    for (const name of old) {
        const full = A.full.get(name);
        if (!full) continue;
        const again = classify(full, getClientData());
        A.full.set(name, again);
        A.index.set(name, allyIndex(again));
        A.pending = [...A.pending.filter((a) => a.name !== name), again];
    }
    send();
}

// "📚 Saved: magic · support" in the game's profile or loadout window just opened.
function markWindow() {
    if (!A.last || Date.now() - A.last.at > 60000) return;
    const header = [...document.querySelectorAll('[class*="SharableProfile_header"]')].find((h) => h.textContent.includes(A.last.name));
    if (!header) return;
    const ally = allyByName(A.last.name);
    const text = `📚 Saved: ${classLabel(ally)}${ally?.combatLevel ? ` · combat ${ally.combatLevel}` : ""}${ally?.wornSkilling && !ally.loadout ? " (in skilling gear – View Loadout in a trial's sign-ups gives their fighting set)" : ""}`;
    let line = header.parentElement.querySelector(":scope > .mwia-ally-saved");
    if (!line) {
        line = document.createElement("div");
        line.className = "mwia-ally-saved";
        line.style.cssText = "font:inherit;font-size:.8em;opacity:.75;text-align:center;margin:2px 0";
        header.insertAdjacentElement("afterend", line);
    }
    if (line.textContent !== text) line.textContent = text;
    line.title = "Kept in the advisor's library of players (on the Pi): the 🩹 Trial healer uses them as your real teammates.";
}

// Called at document-start (the profile messages can come at any time).
export function startAllies() {
    onRawMessage((raw) => {
        try {
            onMessage(raw);
        } catch (error) {
            console.warn("[MWI Advisor] allies", error);
        }
    });
    document.addEventListener("click", onLogClick, true);
    setInterval(() => {
        load();
        send();
        markWindow();
        markMembers();
    }, 1000);
}
