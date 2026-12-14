// 🩹 The Trial healer worked out on your Pi (pi/trial-healer-store.mjs): every couple of minutes this
// builds what the analysis starts from – you in the healer loadout, the party (the 📚 library's
// players, fitted copies for the rest), the week's trial, budget – and sends it when it changed: a
// loadout, a level, a teammate, the fit. The Pi works it out thoroughly once the changes settle, and
// the newest result is read back for the tab. The result stays in memory only (it is large; the
// iPhone's storage is tight): after a reload it is read from the Pi again.

import { state } from "./game-state.js";
import { onPiSync, piConfig, piStatus } from "./pi-sync.js";
import { scriptVersion } from "./version-tag.js";

const CHECK_MS = 2 * 60 * 1000;
const MIN_SEND_MS = 5 * 60 * 1000; // a changed loadout, party or trial goes at most this often (at once when asked)
// A run takes the Pi the best part of an hour: levels alone (they rise all day) send it at most this often.
const LEVELS_EVERY_MS = 6 * 3600 * 1000;
const SENT_KEY = "mwia-trial-healer-sent"; // character -> { sig, setup, at }
const POLL_MS = 20000;

const h = { deps: null, sig: null, setup: null, result: null, status: null, error: "", building: null, reading: null, polling: null, listeners: new Set() };

const characterId = () => state.character?.character?.id ?? null;
export const onTrialHealerChange = (listener) => h.listeners.add(listener);
// Told only when something the tab shows changed (not every couple of minutes).
let shown = "";
const notify = () => {
    const now = JSON.stringify([h.status, h.result?.at ?? null, h.error, h.sig]);
    if (now === shown) return;
    shown = now;
    h.listeners.forEach((listener) => listener());
};

// cyrb53: a fast 53-bit string hash.
function hash(text) {
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
        const ch = text.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
// What changes the analysis, for the signatures: not the experience (skills' and abilities' – it
// grows with every fight and every cast, and had the Pi start over all day), the skilling levels, how
// many of a piece you hold, buff timers, or the enhancing skills (who).
function stable(input) {
    const you = input.you || {};
    return {
        ...input,
        who: null,
        you: {
            ...you,
            allLevels: null,
            allExperience: null,
            totalLevel: null,
            abilityExperience: null,
            inventory: (you.inventory || []).map((i) => `${i.hrid}+${i.enhancementLevel || 0}`),
            extraBuffs: (you.extraBuffs || []).map((b) => [b.uniqueHrid, b.typeHrid, b.ratioBoost, b.flatBoost].join("|")),
        },
    };
}
// Everything that changes the analysis: sent at most every 6 h when only levels differ.
export const inputSig = (input) => hash(JSON.stringify(stable(input)));
// …and without your levels and ability levels (they rise as you fight): the loadout, the party, the
// trial, the settings – sent within minutes.
export const setupSig = (input) => {
    const x = stable(input);
    return hash(JSON.stringify({ ...x, you: { ...x.you, levels: null, learnedAbilities: null, abilities: (x.you.abilities || []).map((a) => a?.hrid || null) } }));
};

// deps: input() -> Promise<input | null> (null: no trial or not ready); auto() -> whether a change is sent on
// its own (else only ▶); onResult(result) when a newer one came.
export function startTrialHealerSync(deps) {
    h.deps = deps;
    onPiSync(() => check(false));
    setInterval(() => check(false), CHECK_MS);
}

const works = () => !!piConfig() && !!piStatus().trialHealer && characterId() !== null;

// Builds the input; sends it when it changed (now: at once, and the Pi starts at once); then reads the result.
export function check(now) {
    if (!works() || !h.deps) return Promise.resolve();
    h.building ||= (async () => {
        await null;
        try {
            const input = await h.deps.input();
            if (!input) return;
            h.sig = inputSig(input);
            h.setup = setupSig(input);
            const last = sentLog()[characterId()] || {};
            const wait = h.setup !== last.setup ? MIN_SEND_MS : LEVELS_EVERY_MS;
            const auto = h.deps.auto ? h.deps.auto() : true;
            if (now || (auto && h.sig !== last.sig && Date.now() - (last.at || 0) >= wait)) await send(input, now);
            await read();
        } catch (error) {
            h.error = String(error?.message || error);
            console.warn("[MWI Advisor] trial healer on the Pi", error);
        } finally {
            h.building = null;
            notify();
        }
    })();
    return h.building;
}

async function send(input, now) {
    const config = piConfig();
    const response = await fetch(`${config.url}/trial-healer`, {
        method: "POST",
        headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ character: { id: characterId(), name: state.character.character?.name || null }, input, sig: h.sig, version: scriptVersion(), now: !!now }),
        cache: "no-store",
        signal: AbortSignal.timeout?.(60000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    try {
        localStorage.setItem(SENT_KEY, JSON.stringify({ ...sentLog(), [characterId()]: { sig: h.sig, setup: h.setup, at: Date.now() } }));
    } catch {
        // sent again after a reload
    }
    h.error = "";
    pollSoon();
}

function sentLog() {
    try {
        return JSON.parse(localStorage.getItem(SENT_KEY) || "{}") || {};
    } catch {
        return {};
    }
}

// The status always; the whole result only when it is newer than the one here.
async function read() {
    const config = piConfig();
    if (!config || characterId() === null) return;
    h.reading ||= (async () => {
        try {
            const since = h.result?.at || 0;
            const response = await fetch(`${config.url}/trial-healer?character=${encodeURIComponent(characterId())}&since=${since}`, { headers: { Authorization: `Bearer ${config.key}` }, cache: "no-store", signal: AbortSignal.timeout?.(60000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const answer = await response.json();
            h.status = answer.status || null;
            if (answer.result && answer.result.at > since) {
                h.result = answer.result;
                h.deps.onResult?.(h.result);
            }
            if (h.status?.running || h.status?.queued) pollSoon();
        } finally {
            h.reading = null;
            notify();
        }
    })();
    return h.reading;
}

function pollSoon() {
    if (h.polling) return;
    h.polling = setTimeout(() => {
        h.polling = null;
        read().catch(() => null);
    }, POLL_MS);
}

// What the tab shows: the Pi's newest result, whether it is for your setup as it is now, how a run stands.
export function trialHealerState() {
    return {
        works: works(),
        result: h.result,
        current: !!h.result && !!h.sig && h.result.sig === h.sig,
        // Only your levels differ from what it was worked out for (sent again within LEVELS_EVERY_MS).
        levelsOnly: !!h.result && !!h.setup && (sentLog()[characterId()]?.setup === h.setup) && h.result.sig !== h.sig,
        status: h.status,
        error: h.error,
        sig: h.sig,
    };
}
