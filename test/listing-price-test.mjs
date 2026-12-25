// Prices for a listing: match, wall and the 1/8/24-hour prices, and where a price stands.

import { BID_DROP, CONFIDENCE, FILLED, HORIZONS, dayMove, findWall, horizonPrice, listingPrices, otherLevels, standing, takenPerHour } from "../src/listing-price.js";
import { quantile } from "../src/price-history.js";

let failures = 0;
const check = (name, ok, detail = "") => {
    if (!ok) failures++;
    console.log(`${ok ? "PASS" : "FAIL"} ${name}${!ok && detail ? " — " + detail : ""}`);
};

check("quantiles of the week", quantile([[1, 1], [2, 1], [3, 1], [4, 1]], 0.25) === 1 && quantile([[1, 1], [2, 1], [3, 1], [4, 1]], 0.75) === 3 && quantile([], 0.5) === null);

// The order book from the screenshot: 9,552 / 6,082 / 22,886 / 90,000 / 25 listed.
const asks = [{ price: 1096, quantity: 9552 }, { price: 1100, quantity: 6082 }, { price: 1120, quantity: 22886 }, { price: 1140, quantity: 90000 }, { price: 1300, quantity: 25 }];
const bids = [{ price: 1040, quantity: 500 }, { price: 1000, quantity: 10000 }, { price: 800, quantity: 10000 }];
const range = { min: 984, max: 1205 };
const levels = otherLevels(asks, [{ price: 1100, quantity: 82 }], range, "sell");
check("others' levels: own listings out, outside the range dropped", levels.length === 4 && levels[1].quantity === 6000 && !levels.some((l) => l.price === 1300), JSON.stringify(levels));
const wall = findWall(levels);
check("the wall is the first level with a fifth of all", wall.price === 1140 && wall.ahead === 9552 + 6000 + 22886, JSON.stringify(wall));
check("standing: cheaper and at the same price", JSON.stringify(standing(1120, levels, "sell")) === JSON.stringify({ better: 15552, same: 22886 }));

const summary = { hours7: 40, a: { med7: 1150, q75: 1250 }, b: { med7: 990, q25: 950 } };
const sell = listingPrices({ side: "sell", book: { asks, bids }, own: [], best: 1096, range, summary });
const kinds = Object.fromEntries(sell.suggestions.map((s) => [s.kind === "horizon" ? `h${s.horizon}` : s.kind, s]));
check("sell: match, wall and the horizons", kinds.match.price === 1096 && kinds.wall.price === 1140 && kinds.wall.step === -1 && sell.usual === 1150, JSON.stringify(sell.suggestions));
check("no hours: the horizons ask for history", HORIZONS.every((h) => kinds[`h${h}`].price === null && kinds[`h${h}`].why === "history"), JSON.stringify(sell.suggestions));
const buy = listingPrices({ side: "buy", book: { asks, bids }, best: 1040, range, summary });
const bk = Object.fromEntries(buy.suggestions.map((s) => [s.kind, s]));
check("buy: wall one step over", bk.wall.price === 1000 && bk.wall.step === 1 && buy.usual === 990, JSON.stringify(buy.suggestions));
const fresh = listingPrices({ side: "sell", book: null, best: 1096, range, summary: { hours7: 5, a: { med7: 1150, q75: 1250 } } });
check("without history or book: match, and horizons without a price", fresh.suggestions[0].kind === "match" && fresh.suggestions.filter((s) => s.price !== null).length === 1 && fresh.usual === null);

// A week of hours: the lowest ask 100, every fourth hour 104; the best bid 90, every fourth hour 86.
// 200 trade an hour at 98: 80% of them at the ask (98 lies 0.8 of the way from 90 to 100),
// in the fourth hours two thirds (from 86 to 104): 153⅓ an hour from the sell listings.
const week = (opts = {}) => Array.from({ length: 7 * 24 }, (_, hour) => ({ hour, a: hour % 4 === 3 ? 104 : 100, b: hour % 4 === 3 ? 86 : 90, p: 98, v: 200, sold: true, ...(opts.at?.(hour) || {}) }));
const hours = week();
const taken = takenPerHour(hours, "sell");
check("taken an hour: the trades' share at the ask", Math.abs(taken.perHour - 460 / 3) < 1e-9 && Math.abs(takenPerHour(hours, "buy").perHour - 140 / 3) < 1e-9, JSON.stringify(taken));
const spiky = week({ at: (hour) => (hour === 5 ? { v: 100000 } : null) });
check("taken an hour: a huge hour is capped", Math.abs(takenPerHour(spiky, "sell").perHour - (460 / 3 + (600 - 200) * 0.8 / 168)) < 1e-9, String(takenPerHour(spiky, "sell").perHour));
check("taken an hour: too few hours say nothing", takenPerHour(hours.slice(0, 5), "sell") === null);
const at = (horizon, opts = {}) => horizonPrice({ side: "sell", hours, horizon, quantity: 10, best: 104, taken, ...opts });
const h1 = at(1);
// 104 stands 4% over the day's median: the stretches that started that high count (SIMILAR), and in
// them the ask was back at 100 the next hour – 104 would be undercut, 100 (a step under) is first in line.
check("<1h: at a peak, priced where the ask comes back to", h1.price === 100 && h1.chance >= CONFIDENCE, JSON.stringify(h1));
const h8 = at(8);
check("<8h: the best offer itself, reached in every 8 hours", h8.price === 104 && !h8.under && h8.chance === 1, JSON.stringify(h8));
check("a price never reached is never suggested", at(24, { levels: [{ price: 108, quantity: 5 }] }).price === 104);
const many = at(1, { quantity: 1000 });
check("too many to go in time: first in line, said to be slow, and how long all of it takes", many.price === 104 && many.under && many.slow && many.why === "quantity" && Math.abs(many.need / ((1000 * FILLED) / taken.perHour) - 1) < 0.02 && Math.abs(many.hoursAll / (1000 / taken.perHour) - 1) < 0.02, JSON.stringify(many));
check("…but 8 hours of first in line at 104 is too much: 100 is", at(8, { quantity: 800 }).price === 100, JSON.stringify(at(8, { quantity: 800 })));
const odd = at(1, { best: 130 });
check("a best offer far above the week's: priced at the week's, not just under it", odd.price <= 104 && !odd.under, JSON.stringify(odd));
check("the tradable range limits the candidates", at(1, { range: { min: 50, max: 99 } }).price === null && at(8, { range: { min: 50, max: 101 } }).price === 100, JSON.stringify(at(8, { range: { min: 50, max: 101 } })));
const gappy = hours.filter((r) => r.hour % 2 === 0);
check("hours with gaps: a stretch needs half its hours", horizonPrice({ side: "sell", hours: gappy, horizon: 1, best: 104 }).why === "history" && horizonPrice({ side: "sell", hours: gappy, horizon: 8, best: 104 }).price !== null);
const bidAt = (horizon) => horizonPrice({ side: "buy", hours, horizon, quantity: 10, best: 90, taken: takenPerHour(hours, "buy") });
check("buy: the best bid within an hour, never higher within 8", bidAt(1).price === 90 && bidAt(8).price <= 90 && !bidAt(8).slow, JSON.stringify([bidAt(1), bidAt(8)]));

// A market that fell: 120 for six days, then 100 the last day (the bid 98, 300 a day taken at the ask).
const fell = Array.from({ length: 7 * 24 }, (_, hour) => {
    const low = hour >= 6 * 24;
    return { hour, a: low ? 100 + (hour % 3) : 120 + (hour % 3), b: low ? 98 : 118, p: low ? 100 : 120, v: 20, sold: true };
});
const fellTaken = takenPerHour(fell, "sell");
const fell8 = horizonPrice({ side: "sell", hours: fell, horizon: 8, quantity: 20, best: 100, taken: fellTaken, cross: 98 });
check("a market that fell: priced from today's offer, not the week's old level", fell8.price !== null && fell8.price <= 102 && fell8.price >= 98, JSON.stringify(fell8));
check("the day's move is told", Math.abs(dayMove(fell, "sell") - (100 / 101 - 1)) < 0.03 || dayMove(fell, "sell") < -0.1, String(dayMove(fell, "sell")));

// The best bid is the floor: a listing under it fills the buy orders at once – at its own, lower price.
const floor = horizonPrice({ side: "sell", hours: fell, horizon: 8, quantity: 100000, best: 100, taken: fellTaken, cross: 98 });
check("never under the best bid, even when nothing goes in time", floor.price >= 98 && floor.slow && floor.hoursAll > 8, JSON.stringify(floor));
const deepBid = horizonPrice({ side: "sell", hours: fell, horizon: 8, quantity: 500, best: 100, taken: fellTaken, cross: 98, crossLevels: [{ price: 98, quantity: 400 }, { price: 90, quantity: 5000 }] });
check("buy orders deep enough at the best bid: sold to them at once", deepBid.price === 98 && deepBid.instant === 400 && !deepBid.slow, JSON.stringify(deepBid));

// The same with the bid 8% down: 8 and 24 h stay first in line and tell the bid; an hour still goes to it.
const far = (horizon, cross) => horizonPrice({ side: "sell", hours: fell.map((r) => ({ ...r, b: r.hour >= 6 * 24 ? cross : 110 })), horizon, quantity: 5000, best: 100, taken: fellTaken, cross, crossLevels: [{ price: cross, quantity: 5000 }] });
const farBid = far(8, 92);
check("a best bid far under the ask: first in line instead, the bid told", farBid.price === 100 && farBid.under && farBid.slow && farBid.why === "bid" && farBid.bid.price === 92 && farBid.bid.instant === 5000 && Math.abs(farBid.bid.off + 0.08) < 1e-9 && far(24, 92).why === "bid", JSON.stringify([farBid, far(24, 92)]));
check("…within an hour the bid it is, and a bid at most BID_DROP down too", far(1, 92).price === 92 && !far(1, 92).slow && far(8, 100 * (1 - BID_DROP)).price === 98 && !far(8, 98).slow, JSON.stringify([far(1, 92), far(8, 98)]));
const farList = listingPrices({ side: "sell", book: { asks: [{ price: 100, quantity: 5 }], bids: [{ price: 92, quantity: 5000 }] }, best: 100, hours: fell, quantity: 5000 }).suggestions;
check("the bid is a suggestion of its own, once", farList.filter((s) => s.kind === "bid").length === 1 && farList.at(-1).price === 92, JSON.stringify(farList));
const noRoom = horizonPrice({ side: "sell", hours: fell, horizon: 8, quantity: 5000, best: 100, taken: fellTaken, cross: 92, crossLevels: [{ price: 92, quantity: 5000 }], range: { min: 80, max: 93 } });
check("the range leaves nothing near the ask: still a price", noRoom.price !== null && noRoom.price <= 93, JSON.stringify(noRoom));

// Trading picks up: the last day trades three times the week's, so the stretches count for more.
const busy = week({ at: (hour) => (hour >= 6 * 24 ? { v: 600 } : null) });
const busyTaken = takenPerHour(busy, "sell");
check("taken an hour: the recent pace against the week's", busyTaken.scale > 1.5 && busyTaken.recent > busyTaken.perHour, JSON.stringify(busyTaken));

console.log(failures ? `${failures} check(s) failed` : "All checks passed");
process.exit(failures ? 1 : 0);
