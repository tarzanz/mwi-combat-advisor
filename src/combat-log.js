// Fights in the game's Loot & XP Log: what each one gave – its drops at the
// market, less the food and drinks it ate (as the advisor's last analysis of
// the zone has them an hour) – and its XP, and both a day at that pace.

export const HOURS_PER_DAY = 24;
const COIN = "/items/coin";

const pad = (n) => String(n).padStart(2, "0");
// What the game may show as a job's start: its own locale's form (in English
// "11/30/2026, 5:05:43 PM"; a Swedish phone "2026-11-30 17:05:43"), so each of them.
export function startStamps(ms, locales = [undefined, "en-US", "sv-SE", "en-GB", "de-DE"]) {
    const d = new Date(ms);
    const out = new Set([`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`]);
    for (const locale of locales) {
        try {
            out.add(normalStamp(d.toLocaleString(locale)));
        } catch {
            // a locale the browser lacks
        }
    }
    return [...out];
}

// Spaces as the game's text may have them (a narrow no-break space before PM).
export const normalStamp = (text) => String(text).replace(/[\s  ]+/g, " ").trim();

// The drops' "hrid::level" keys.
function splitKey(key) {
    const [hrid, level] = String(key).split("::");
    return { itemHrid: hrid, level: Number(level) || 0 };
}

// e: a combat entry of the log; hours: how long it ran.
// prices: value(hrid, level) – what a drop sells for, after tax; cost(hrid) – what a consumable costs.
// perHour: { hrid: count an hour } of food and drinks (the advisor's last analysis of the zone), or null.
export function combatResult(e, hours, prices, perHour = null) {
    const loot = [];
    for (const [key, n] of Object.entries(e.drops || {})) {
        const qty = Number(n) || 0;
        if (!qty) continue;
        const { itemHrid, level } = splitKey(key);
        const unit = itemHrid === COIN ? 1 : prices.value(itemHrid, level) || 0;
        loot.push({ itemHrid, level, qty, unit, total: qty * unit });
    }
    loot.sort((a, b) => b.total - a.total);
    const used = perHour
        ? Object.entries(perHour)
              .filter(([, n]) => n > 0)
              .map(([itemHrid, n]) => {
                  const qty = n * hours;
                  const unit = prices.cost(itemHrid) || 0;
                  return { itemHrid, qty, unit, total: qty * unit };
              })
              .sort((a, b) => b.total - a.total)
        : null;
    const xp = {};
    for (const [skill, n] of Object.entries(e.xpGains || {})) if (Number(n) > 0) xp[String(skill).split("/").pop()] = Number(n);
    const lootValue = loot.reduce((s, l) => s + l.total, 0);
    const usedValue = used ? used.reduce((s, u) => s + u.total, 0) : 0;
    const xpTotal = Object.values(xp).reduce((s, n) => s + n, 0);
    const day = hours > 0 ? HOURS_PER_DAY / hours : null;
    return {
        hours,
        loot,
        lootValue,
        used,
        usedValue,
        net: lootValue - usedValue,
        xp,
        xpTotal,
        netPerDay: day === null ? null : (lootValue - usedValue) * day,
        xpPerDay: day === null ? null : xpTotal * day,
    };
}

// All the log's fights together: their time, net, XP and the pace a day.
// Fights without food and drinks counted are said so (uncounted).
export function combatSummary(results) {
    const hours = results.reduce((s, r) => s + r.hours, 0);
    const net = results.reduce((s, r) => s + r.net, 0);
    const lootValue = results.reduce((s, r) => s + r.lootValue, 0);
    const usedValue = results.reduce((s, r) => s + r.usedValue, 0);
    const xp = {};
    for (const r of results) for (const [skill, n] of Object.entries(r.xp)) xp[skill] = (xp[skill] || 0) + n;
    const xpTotal = Object.values(xp).reduce((s, n) => s + n, 0);
    const day = hours > 0 ? HOURS_PER_DAY / hours : null;
    return {
        fights: results.length,
        hours,
        lootValue,
        usedValue,
        net,
        xp,
        xpTotal,
        netPerDay: day === null ? null : net * day,
        xpPerDay: day === null ? null : xpTotal * day,
        uncounted: results.filter((r) => !r.used).length,
    };
}
