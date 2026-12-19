import WORKER_SOURCE from "virtual:worker-source";
import { installSocketHook } from "./game-state.js";
import { mountUI } from "./ui.js";
import { mountPlanTrain } from "./train-ui.js";
import { mountEnhanceLoop } from "./enhance-loop-ui.js";
import { mountAlchemyRun } from "./alchemy-run-ui.js";
import { mountCart } from "./cart-ui.js";
import { startItemDots } from "./item-dots.js";
import { startInventorySort } from "./inventory-sort.js";
import { startActionTimes } from "./action-time-ui.js";
import { startTargetLevels } from "./target-level-ui.js";
import { startItemLevels } from "./item-level.js";
import { startMarketFilter } from "./market-filter-ui.js";
import { startPriceHistory } from "./price-history-ui.js";
import { startListingPrices } from "./listing-price-ui.js";
import { startQuickSell } from "./quick-sell.js";
import { readPairing } from "./pi-sync.js";
import { startOrderLog } from "./order-log.js";
import { startVersionTag } from "./version-tag.js";
import { startExportButton } from "./export.js";
import { startPartyFinder } from "./party-finder-ui.js";
import { startTrialLog } from "./trial-log-ui.js";
import { startGuildTrials } from "./guild-ui.js";
import { startAllies } from "./allies-ui.js";
import { usePageWindow } from "./game-nav.js";

const win = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

installSocketHook(win);
// Guild trials as the game tells them, for the Pi (from the start: the guild comes with the first message).
startTrialLog();
// Guild trials: where to sign up, the running trial, the cheapest guild credits (boxes in the Guild panel).
startGuildTrials(win);
// The 📚 library of players: every profile and trial loadout you open, kept on the Pi.
startAllies();
// The game's React is seen from the page's side, also from a sandbox.
usePageWindow(win);
// Your market orders, for the Pi: listening from the start, so the first full list isn't missed.
startOrderLog();
// A link from the Pi (…#mwia-pi=…) links this browser to it.
readPairing(win);

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => mount());
} else {
    mount();
}

function mount() {
    mountUI(win, WORKER_SOURCE);
    mountPlanTrain(win);
    mountEnhanceLoop(win);
    mountAlchemyRun(win);
    mountCart(win);
    startPriceHistory(win);
    startListingPrices(win);
    startQuickSell(win);
    startItemDots();
    startInventorySort(win);
    startActionTimes();
    startTargetLevels();
    startItemLevels(win);
    startMarketFilter();
    startVersionTag();
    startExportButton(win);
    startPartyFinder();
}
