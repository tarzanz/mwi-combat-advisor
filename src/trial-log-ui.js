// The guild trial log (src/trial-log.js) in the page: listens from the start, sends what it kept
// to the Pi every little while, and shows a line under the Guild panel's Trials text saying what
// it has. Kept in memory only (the iPhone's storage is tight): what isn't sent is lost on reload.

import { onRawMessage, state } from "./game-state.js";
import { piConfig, piStatus } from "./pi-sync.js";
import { dropSent, makeTrialLog, noteTrialMessage, takeBatch } from "./trial-log.js";

const SEND_EVERY_MS = 15000;
const T = { log: makeTrialLog(), kept: 0, sent: 0, sentAt: null, error: "", sending: null };

const characterId = () => state.character?.character?.id ?? null;

function send() {
    const config = piConfig();
    if (!config || !piStatus().trials || T.sending || !T.log.entries.length || characterId() === null) return;
    T.sending = (async () => {
        await null;
        try {
            const batch = takeBatch(T.log);
            const response = await fetch(`${config.url}/trials`, { method: "POST", headers: { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ character: String(characterId()), entries: batch }), cache: "no-store", signal: AbortSignal.timeout?.(30000) });
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            dropSent(T.log, batch);
            T.sent += batch.length;
            T.sentAt = Date.now();
            T.error = "";
        } catch (error) {
            T.error = String(error?.message || error);
            console.warn("[MWI Advisor] trial log to the Pi", error);
        } finally {
            T.sending = null;
        }
    })();
}

function statusText() {
    const waiting = T.log.entries.length;
    if (!piConfig()) return "📼 Trial log: no Pi linked";
    if (!piStatus().trials) return "📼 Trial log: the Pi doesn't take it yet";
    if (T.error) return `📼 Trial log: ${waiting} waiting (${T.error})`;
    return `📼 Trial log: ${T.sent} sent${waiting ? `, ${waiting} waiting` : ""}`;
}

function showStatus() {
    const info = document.querySelector('[class*="GuildPanel_trialsInfo"]');
    if (!info) return;
    let line = info.parentElement?.querySelector(":scope > .mwia-trial-log");
    if (!line) {
        line = document.createElement("div");
        line.className = "mwia-trial-log";
        line.style.cssText = "font-size:12px;opacity:.8;margin:4px 0 6px;";
        info.insertAdjacentElement("afterend", line);
    }
    const text = statusText();
    if (line.textContent !== text) line.textContent = text;
    line.title = `${T.kept} kept on this page. Keep the game open while the trials run: only what this tab sees is logged.`;
}

// Called at document-start, so the first init_character_data (with the guild) is seen.
export function startTrialLog() {
    onRawMessage((raw) => {
        if (noteTrialMessage(T.log, raw)) T.kept++;
    });
    setInterval(send, SEND_EVERY_MS);
    setInterval(showStatus, 2000);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && send());
}
