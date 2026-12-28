// 🏠 The advisor's start page: where it opens the first time after the game is loaded. A "Now" strip
// (at most three lines: what needs you, what is new, what the Pi is working on) over a grid of every
// panel – icon, name and one short status line, a dot in the corner for news or something to do, a
// spinner while it is worked out – all on one iPhone screen, no scrolling. ui.js gathers the statuses.

// The panels, in the tab bar's order (icons only there; the name on a hold).
export const PANELS = [
    { tab: "home", icon: "🏠", name: "Home" },
    { tab: "skilling", icon: "🌿", name: "Skilling", group: "Earn" },
    { tab: "oneoffs", icon: "💎", name: "One-offs", group: "Earn" },
    { tab: "make", icon: "🔨", name: "Make", group: "Earn" },
    { tab: "market", icon: "💰", name: "Market", group: "Earn" },
    { tab: "horizon", icon: "📈", name: "Coins", title: "📈 Coin plan", group: "Plan" },
    { tab: "cplan", icon: "⚔️", name: "Combat", title: "⚔ Combat plan", group: "Plan" },
    { tab: "zones", icon: "🗺️", name: "Zones", title: "Where to fight", group: "Plan" },
    { tab: "tiers", icon: "🧮", name: "Tiers", title: "🧮 Tiers: each tier at each +level", group: "Plan" },
    { tab: "upgrades", icon: "⬆️", name: "Upgrades", group: "Fight" },
    { tab: "labyrinth", icon: "🌀", name: "Labyrinth", group: "Fight" },
    { tab: "trial", icon: "🩹", name: "Trial healer", group: "Fight" },
    { tab: "progress", icon: "📊", name: "Progress", group: "Track" },
    { tab: "overview", icon: "🛡️", name: "Character", group: "Track" },
    { tab: "guide", icon: "📖", name: "Guide", group: "Track" },
];
export const panelOf = (tab) => PANELS.find((p) => p.tab === tab) || null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function tabsHtml() {
    return PANELS.map((p) => `<button class="mwia-tab" data-tab="${p.tab}" title="${esc(p.title || p.name)}" aria-label="${esc(p.title || p.name)}">${p.icon}</button>`).join("");
}

// ---------- what was seen: a result newer than your last look at its panel is news ----------
const SEEN_KEY = "mwia-home-seen"; // tab -> when you last opened it (this device only)
function seenLog() {
    try {
        return JSON.parse(localStorage.getItem(SEEN_KEY) || "null");
    } catch {
        return null;
    }
}
export function markSeen(tab) {
    const log = seenLog() || {};
    log[tab] = Date.now();
    try {
        localStorage.setItem(SEEN_KEY, JSON.stringify(log));
    } catch {
        // for this page
    }
}
// Whether a result from at is news on that panel. The first time ever, nothing is (everything counts as seen now).
export function isNew(tab, at) {
    let log = seenLog();
    if (!log) {
        log = { since: Date.now() };
        try {
            localStorage.setItem(SEEN_KEY, JSON.stringify(log));
        } catch {
            // for this page
        }
    }
    return !!at && at > (log[tab] || log.since || 0);
}

// status: tab -> { text, kind: "bad"|"warn"|"ok"|"", badge: "red"|"new"|"run"|"wait"|"" , why }
// now: [{ kind: "red"|"new"|"run", icon, text, tab }]
export function homeHtml(status, now) {
    let html = "";
    if (now.length) {
        html += `<div class="mwia-home-now">${now
            .slice(0, 3)
            .map((n) => `<button class="mwia-home-line mwia-home-${n.kind}" ${n.tab ? `data-tab="${n.tab}"` : n.loadout ? `data-open-loadout="${esc(n.loadout)}"` : ""}><span>${n.icon}</span><span class="mwia-home-t">${esc(n.text)}</span>${n.tab ? `<span class="mwia-dim">${panelOf(n.tab)?.icon || ""} ›</span>` : ""}</button>`)
            .join("")}</div>`;
    }
    const groups = [...new Set(PANELS.filter((p) => p.group).map((p) => p.group))];
    for (const group of groups) {
        const panels = PANELS.filter((x) => x.group === group);
        // A group of four in one row of narrower tiles: the page still fits one screen.
        html += `<div class="mwia-home-group">${esc(group)}</div><div class="mwia-home-grid${panels.length === 4 ? " mwia-home-grid4" : ""}">`;
        for (const p of panels) {
            const s = status[p.tab] || {};
            const badge = s.badge === "run" ? `<span class="mwia-home-spin"></span>` : s.badge === "wait" ? `<span class="mwia-home-clock">🕓</span>` : s.badge ? `<span class="mwia-home-dot mwia-home-${s.badge}"></span>` : "";
            html += `<button class="mwia-home-tile" data-tab="${p.tab}" title="${esc(s.why || p.title || p.name)}">${badge}<span class="mwia-home-top"><span class="mwia-home-i">${p.icon}</span><span class="mwia-home-n">${esc(p.name)}</span></span><span class="mwia-home-s${s.kind ? ` mwia-${s.kind}` : ""}">${esc(s.text || "")}</span></button>`;
        }
        html += `</div>`;
    }
    return html;
}
