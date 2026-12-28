// When Auto works something out again on its own – the same for 🩹 the Trial healer and 🌀 the
// Labyrinth. A loadout (or a setting) you changed: once it has been still for a few minutes, at most
// every 6 hours. Anything else that moves the result (levels, ability levels, the party, what you
// own): at most once a day. Measured against what the last run started from, so it is the same
// whichever device sends, and a change undone before its run is no change.

export const SETTLE_MS = 3 * 60 * 1000;
export const LOADOUT_GAP_MS = 6 * 3600 * 1000;
export const STATS_GAP_MS = 24 * 3600 * 1000;

// last: { started, sig, loadout, stopped } of the last run (stopped: nothing came of it, so it doesn't count);
// sent: { sig, loadout } now. Returns when to run, or null when nothing changed.
export function autoRunAt(last, sent, now, { settleMs = SETTLE_MS, loadoutGapMs = LOADOUT_GAP_MS, statsGapMs = STATS_GAP_MS } = {}) {
    if (!sent?.sig || last?.sig === sent.sig) return null;
    const started = last?.stopped ? 0 : last?.started || 0;
    // (a device with an older script says nothing of its loadout: once a day)
    const gap = sent.loadout && sent.loadout !== last?.loadout ? loadoutGapMs : statsGapMs;
    return Math.max(now + settleMs, started ? started + gap : 0);
}
