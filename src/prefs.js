// Your settings, shared between your devices through the Pi (pure – the same
// code on the Pi, pi/prefs-store.mjs, and in the userscript, synced-prefs.js).
// One document: { v: { key: value }, at: { key: when it was changed } }; two
// are merged key by key, the later change winning (the Pi's on a tie). A
// device's first sync stamps what it has with 0, so a newly linked device
// takes the Pi's settings rather than overriding them.

export const MAX_PREFS = 200;
export const MAX_PREF_BYTES = 32 * 1024;
const KEY = /^[\w.-]{1,60}$/;

export const emptyPrefs = () => ({ v: {}, at: {} });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fits = (value) => value !== undefined && JSON.stringify(value).length <= MAX_PREF_BYTES;

// a and b as one; on a tie a's value stays (the Pi passes its own as a).
export function mergePrefs(a, b) {
    const out = emptyPrefs();
    for (const doc of [a, b]) {
        if (!doc?.v || typeof doc.v !== "object" || !doc.at || typeof doc.at !== "object") continue;
        for (const key of Object.keys(doc.v)) {
            if (!KEY.test(key) || !fits(doc.v[key])) continue;
            const at = Number(doc.at[key]);
            if (!Number.isFinite(at) || at < 0) continue;
            if (key in out.v && !(at > out.at[key])) continue;
            if (!(key in out.v) && Object.keys(out.v).length >= MAX_PREFS) continue;
            out.v[key] = doc.v[key];
            out.at[key] = at;
        }
    }
    return out;
}

// The last synced document with what this device has now: a value that
// differs from it was changed here, stamped now (0 on the first sync).
export function notePrefs(shadow, current, now = Date.now()) {
    const first = !shadow || !Object.keys(shadow.v || {}).length;
    const out = { v: { ...(shadow?.v || {}) }, at: { ...(shadow?.at || {}) } };
    for (const [key, value] of Object.entries(current)) {
        if (value === undefined || (key in out.v && same(out.v[key], value))) continue;
        out.v[key] = value;
        out.at[key] = first ? 0 : now;
    }
    return out;
}

// What to change here: the merged values that differ from what this device has,
// leaving out the keys changed here while the sync ran (before: what was sent).
export function prefsToApply(merged, current, before = current) {
    const out = {};
    for (const [key, value] of Object.entries(merged?.v || {})) {
        if (!(key in current) || same(current[key], value)) continue;
        if (!same(current[key], before[key])) continue;
        out[key] = value;
    }
    return out;
}
