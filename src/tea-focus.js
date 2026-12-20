// 🍵 Whose focus a job's teas follow. By default the Skilling tab's (its XP–gold
// focus, per skill when that is on). A 🔨 Make plan set to "teas for gold" takes
// the jobs of its own chain – the parts, their parts, what is gathered for them –
// so the action window's 🍵 box, the tea icons, 🚂 and the plan's own costs pick
// their teas for gold, whatever the tab's focus for that skill is. make-ui.js
// says which jobs (setTeaFocus).

// With "one setup for the plan" the plan also says the setup ({ teas }), which then counts as the best for the job.
let provider = () => null; // actionHrid -> null | { focus: "gold", by, teas? }
let version = 0;

export function setTeaFocus(fn) {
    provider = fn;
    version++;
}

// The plan changed (its jobs or its mode): what was worked out with the old one is stale.
export function teaFocusChanged() {
    version++;
}

// For caches of tea advice.
export const teaFocusKey = () => version;

// While fn runs, no job follows the 🔨 plan: each its own teas for the settings given
// (💎 One-offs works out each item's own one setup from those).
let bypass = 0;
export function withoutPlanTeas(fn) {
    bypass++;
    try {
        return fn();
    } finally {
        bypass--;
    }
}

export function teaFocusOf(actionHrid) {
    if (bypass) return null;
    try {
        return provider(actionHrid) || null;
    } catch {
        return null;
    }
}

// The settings with the focus on gold (one-offs, a plan's jobs).
export const goldOnly = (settings) => ({ ...settings, skillingGold: 100, skillingFocusPerSkill: false, countLevels: false, skillingPayBack: false });
