// ❤ What a food or drink that restores HP or MP gives: per second of its
// cooldown (you can use one at most that often – food haste shortens a food's,
// as in the combat engine) and per coin at its price (pure).

const NS = 1e9;

// { hp, mp, cooldown, perSecond: { hp, mp }, perCoin: { hp, mp } | null } or null when it restores nothing.
export function foodValue(item, price, foodHaste = 0) {
    const c = item?.consumableDetail;
    const hp = Number(c?.hitpointRestore) || 0;
    const mp = Number(c?.manapointRestore) || 0;
    if (!(hp > 0 || mp > 0) || !(c.cooldownDuration > 0)) return null;
    const food = String(item.categoryHrid || "").includes("food");
    const cooldown = c.cooldownDuration / NS / (food && foodHaste > 0 ? 1 + foodHaste : 1);
    return {
        hp,
        mp,
        cooldown,
        perSecond: { hp: hp / cooldown, mp: mp / cooldown },
        perCoin: price > 0 ? { hp: hp / price, mp: mp / price } : null,
    };
}

// Two significant figures, no exponent: 5.0, 0.12, 0.0041, 12.
export function fewDigits(x) {
    if (!Number.isFinite(x) || x === 0) return "0";
    const digits = Math.max(0, 1 - Math.floor(Math.log10(Math.abs(x))));
    return x.toFixed(Math.min(digits, 6));
}

// "5.0 HP/s · 0.12 HP/coin" (and the same for MP), one part per kind it restores.
export function foodText(v) {
    if (!v) return "";
    const part = (kind, key) => `${fewDigits(v.perSecond[key])} ${kind}/s${v.perCoin ? ` · ${fewDigits(v.perCoin[key])} ${kind}/coin` : ""}`;
    return [v.hp > 0 ? part("HP", "hp") : "", v.mp > 0 ? part("MP", "mp") : ""].filter(Boolean).join(" · ");
}
