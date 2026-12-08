// 🔍 Read order books: the materials the top of the Skilling list buys, read
// from the market one tap each, until every one of them has a fresh book.
//
// The market data the script gets without opening the market (and the Pi's
// history) only has the best ask and bid; how many are for sale at each price
// comes in the order book the game sends when the item is opened on the market.
// A book read caps the job at what is listed and prices it up the book, so the
// list re-ranks – and a job that moves into the top may need a book of its
// own: the round goes on until the top's materials are all read.
//
// One tap opens one item: the game marks a request sent by a script outside a
// real click as automated, so the script never opens the next one by itself.

export const BOOK_CHECK_TOP = 10;
// A book read within this long counts for the round.
export const BOOK_CHECK_FRESH_MS = 30 * 60 * 1000;

// entries: the Skilling list as shown (best first); bookOf(hrid, level) -> { at } | null.
// -> { jobs, materials: [{ itemHrid, level, at, fresh, job }], missing, next, oldest }
export function booksToCheck(entries, bookOf, now = Date.now(), top = BOOK_CHECK_TOP) {
    const jobs = (entries || []).filter((e) => e.valid && e.suggestion?.count > 0).slice(0, top);
    const materials = new Map();
    for (const e of jobs) {
        for (const input of e.suggestion.inputs || []) {
            if (!(input.toBuy > 0) || input.forSale === false) continue;
            const level = input.enhancementLevel || 0;
            // A group (items that transmute alike): each member cheap enough to buy, cheapest first.
            const items = input.pool ? input.pool.filter((h) => (input.unread || []).includes(h) || (input.poolRead || []).includes(h)) : [input.itemHrid];
            for (const itemHrid of items) {
                const key = `${itemHrid}#${level}`;
                if (materials.has(key)) continue;
                const at = bookOf(itemHrid, level)?.at ?? null;
                materials.set(key, { itemHrid, level, at, fresh: at !== null && now - at <= BOOK_CHECK_FRESH_MS, job: e.action?.name || e.hrid });
            }
        }
    }
    const list = [...materials.values()];
    const missing = list.filter((m) => !m.fresh);
    const read = list.filter((m) => m.fresh).map((m) => m.at);
    return { jobs: jobs.length, materials: list, missing, next: missing[0] || null, oldest: read.length ? Math.min(...read) : null };
}
