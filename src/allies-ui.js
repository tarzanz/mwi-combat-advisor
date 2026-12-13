// The 📚 library of other players in the page (src/allies.js does the sums): every profile you open
// (profile_shared) and every trial sign-up's View Loadout (loadout_shared) is kept, classed, and
// sent to the Pi, which keeps them for all your devices; a short "📚 saved" line in the game's
// window says what it was classed as. Read back from the Pi once a page.

import { onRawMessage, state } from "./game-state.js";
import { getClientData } from "./game-data.js";
import { piConfig, piStatus } from "./pi-sync.js";
import { allyFromLoadout, allyFromProfile, classLabel, mergeAllies } from "./allies.js";

const LOCAL_KEY = "mwia-allies"; // only without a Pi, and only a few
const LOCAL_KEPT = 30;
const A = { list: [], pending: [], loaded: false, last: null, sending: null };
const characterId = () => state.character?.character?.id ?? null;

export const alliesList = () => A.list;
export const allyByName = (name) => A.list.find((a) => a.name === name) || null;

function keepLocal() {
    if (piConfig()) return;
    try {
        localStorage.setItem(LOCAL_KEY, JSON.stringify(A.list.slice(0, LOCAL_KEPT)));
    } catch {
        // for this page
    }
}

function note(ally) {
    if (!ally) return;
    A.list = mergeAllies(A.list, [ally], getClientData());
    const merged = allyByName(ally.name);
    A.pending = [...A.pending.filter((a) => a.name !== ally.name), merged];
    A.last = { name: ally.name, at: Date.now() };
    keepLocal();
    send();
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
            A.list = mergeAllies(JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]"), A.list, getClientData());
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
        const answer = await response.json();
        A.list = mergeAllies(answer.allies || [], A.list, getClientData());
    } catch (error) {
        A.loaded = false;
        console.warn("[MWI Advisor] allies from the Pi", error);
    }
}

// "📚 Saved: magic · support" in the game's profile or loadout window just opened.
function markWindow() {
    if (!A.last || Date.now() - A.last.at > 60000) return;
    const header = [...document.querySelectorAll('[class*="SharableProfile_header"]')].find((h) => h.textContent.includes(A.last.name));
    if (!header) return;
    const ally = allyByName(A.last.name);
    const text = `📚 Saved: ${classLabel(ally)}${ally?.combatLevel ? ` · combat ${ally.combatLevel}` : ""}`;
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
    setInterval(() => {
        load();
        send();
        markWindow();
    }, 2000);
}
