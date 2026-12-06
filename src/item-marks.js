// What the inventory's 🟢 dots mark: the gear your loadouts wear (pure; item-dots.js draws them).

// "character::location::/items/x::level" -> { itemHrid, level }.
const fromHash = (hash) => {
    const parts = String(hash || "").split("::");
    const itemHrid = parts.find((p) => p.startsWith("/items/"));
    const last = parts[parts.length - 1];
    return itemHrid ? { itemHrid, level: /^\d+$/.test(last) ? Number(last) : 0 } : null;
};

// Gear your loadouts wear: itemHrid -> [{ level|null, names }]. A loadout
// without exact enhancement takes the highest you have of the item, so that
// one is marked; with it, the level saved.
export function loadoutGear(loadoutMap, items) {
    const highest = new Map();
    for (const i of items) {
        if (!(i.count > 0) || i.itemLocationHrid === undefined) continue;
        highest.set(i.itemHrid, Math.max(highest.get(i.itemHrid) ?? -1, i.enhancementLevel || 0));
    }
    const gear = new Map();
    for (const loadout of Object.values(loadoutMap || {})) {
        if (!loadout) continue;
        for (const hash of Object.values(loadout.wearableMap || {})) {
            const item = fromHash(hash);
            if (!item) continue;
            const level = loadout.useExactEnhancement ? item.level : highest.get(item.itemHrid) ?? item.level;
            const key = `${item.itemHrid}::${level}`;
            if (!gear.has(key)) gear.set(key, []);
            if (loadout.name && !gear.get(key).includes(loadout.name)) gear.get(key).push(loadout.name);
        }
    }
    return gear;
}
