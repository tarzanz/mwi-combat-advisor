// Finding and opening production actions in the game's own UI. The selectors
// follow the game's CSS-module class names (the same ones MWITools relies on).
// Nothing here queues anything: the player still clicks the game's buttons.

const NAV_LINK = '[class*="NavigationBar_navigationLink"]';
const ACTION_CARD = '[class*="SkillAction_skillAction"]';
const ACTION_CARD_NAME = '[class*="SkillAction_name"]';
const PANEL = 'div[class*="SkillActionDetail_regularComponent"],div[class*="SkillActionDetail_skillActionDetail"]';
const PANEL_NAME = 'div[class*="SkillActionDetail_name"]';
const COUNT_INPUT = 'div[class*="SkillActionDetail_maxActionCountInput"] input';
const BUTTONS = '[class*="SkillActionDetail_buttonsContainer"]';
const TABS = '[role="tab"],[class*="TabsComponent_tab"],[class*="Tab_tab"]';
const NAV_HANDLERS = [
    "handleGoToActionTypeDetail",
    "handleClickActionTypeDetail",
    "handleGoToActionType",
    "handleSelectActionType",
    "handleGoToActionDetail",
    "handleSelectAction",
    "handleClickAction",
    "handleGoToAction",
];

// What the last failed openAction saw, so a player without developer tools can report it.
let lastDiagnostics = "";

// The game's window. A userscript manager may run the script in a sandbox
// (Violentmonkey's "content" mode): the page's elements are shared, but what
// the game's code put on them (React's keys) is only seen from the page's side.
let pageWindow = window;
export function usePageWindow(win) {
    pageWindow = win || window;
}
const attempt = (read, fallback = null) => {
    try {
        return read();
    } catch {
        return fallback;
    }
};
const pageDocument = () => attempt(() => pageWindow.document) || document;
// An element as the game's code sees it (Firefox-style sandboxes hand it over as wrappedJSObject).
const pageView = (node) => attempt(() => node?.wrappedJSObject) || node;
const REACT_KEY = /^__react(Container|Fiber|InternalInstance)\$/;
const reactKeys = (node) => attempt(() => Object.getOwnPropertyNames(node).filter((k) => REACT_KEY.test(k)), []);

// Where the script runs and whether it can see the game's React, for the diagnostics.
export function worldReport() {
    const info = attempt(() => (typeof GM_info !== "undefined" ? GM_info : null));
    const root = document.getElementById("root");
    const doc = pageDocument();
    const pageRoot = doc !== document ? attempt(() => doc.getElementById("root")) : null;
    const wrapped = attempt(() => root?.wrappedJSObject);
    return [
        `${info?.scriptHandler || "manager ?"} ${info?.version || ""} inject ${info?.injectInto || "?"}`.replace(/\s+/g, " "),
        `window ${pageWindow === window ? "own" : "page's"}`,
        `document ${doc === document ? "own" : "page's"}`,
        `#root ${root ? `found, react keys ${reactKeys(root).length}` : "missing"}`,
        pageRoot ? `page #root react keys ${reactKeys(pageRoot).length}` : "",
        wrapped ? `wrapped #root react keys ${reactKeys(wrapped).length}` : "",
        `MWITools ${attempt(() => !!pageWindow.MWITools, "?")}`,
        reactScan(root),
    ].filter(Boolean).join(", ");
}

// Where React's keys are on the page, if anywhere: what #root holds, and the
// first elements that carry a "__react" (or other "__") key.
function reactScan(root) {
    const own = (node) => attempt(() => Object.getOwnPropertyNames(node), []).filter((k) => k.startsWith("_"));
    const prefix = (key) => key.replace(/\$.*$/, "$");
    const parts = [`#root own: ${own(root).map(prefix).join(" ") || "none"}, children ${root?.children.length ?? "–"}`];
    const found = [];
    const other = new Set();
    for (const node of [...document.querySelectorAll("body *")].slice(0, 5000)) {
        const keys = own(node);
        if (keys.some((k) => k.startsWith("__react"))) {
            if (found.length < 2) found.push(`${describe(node)} [${[...new Set(keys.map(prefix))].join(" ")}]`);
        } else keys.forEach((k) => other.size < 6 && other.add(prefix(k)));
    }
    parts.push(found.length ? `react on ${found.join("; ")}` : "no element with __react keys");
    if (other.size) parts.push(`other keys ${[...other].join(" ")}`);
    return parts.join(", ");
}
export function navDiagnostics() {
    return lastDiagnostics;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const clean = (text) => String(text || "").replace(/\s+/g, " ").trim();

export function visible(element) {
    if (!element?.isConnected || element.hidden) return false;
    const style = getComputedStyle(element);
    return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
}

const iconHref = (use) => use.getAttribute("href") || use.getAttribute("xlink:href") || "";

export function iconIds(element) {
    return [...element.querySelectorAll("use")].map((use) => iconHref(use).split("#")[1] || "");
}

export function describe(element) {
    const classes = String(element.className?.baseVal ?? element.className ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2);
    return [element.tagName.toLowerCase(), ...classes].join(".");
}

// The navigation bar as the script sees it, and where the skill's icon really sits.
function navReport(skill) {
    const links = [...document.querySelectorAll(NAV_LINK)];
    const parts = [`nav links: ${links.length} (${links.filter(visible).length} visible)`];
    if (links.length) parts.push("icons: " + links.map((link) => iconIds(link).join("+") || "?").join(","));
    const icons = [...document.querySelectorAll("use")].filter((use) => iconHref(use).endsWith("#" + skill));
    if (icons.length) {
        const chain = [];
        for (let node = icons[0].parentElement; node && node !== document.body && chain.length < 6; node = node.parentElement) chain.push(describe(node));
        parts.push(`#${skill} icons: ${icons.length}, first ${iconHref(icons[0])} in ${chain.join(" < ")}`);
    } else parts.push(`no #${skill} icon on page`);
    return parts;
}

function screenReport(categoryName) {
    const cards = [...document.querySelectorAll(ACTION_CARD)].filter(visible);
    const tabs = [...document.querySelectorAll(TABS)].filter(visible).map((tab) => clean(tab.textContent));
    return [
        `cards: ${cards.length}` + (cards.length ? " (" + cards.slice(0, 6).map((card) => clean(card.querySelector(ACTION_CARD_NAME)?.textContent) || "?").join(", ") + ")" : ""),
        `tabs: ${tabs.length}` + (tabs.length ? " (" + tabs.slice(0, 10).join(", ") + ")" : ""),
        `tab "${categoryName}": ${tabs.includes(categoryName) ? "found" : "missing"}`,
        `panel names: ${[...document.querySelectorAll(PANEL_NAME)].filter(visible).map((name) => clean(name.textContent)).join(", ") || "none"}`,
    ];
}

// The open action panel for this action, if the player has it on screen.
export function findActionPanel(actionName) {
    for (const name of document.querySelectorAll(PANEL_NAME)) {
        if (!visible(name) || clean(name.textContent) !== actionName) continue;
        const panel = name.closest(PANEL) || name.parentElement;
        const input = panel?.querySelector(COUNT_INPUT);
        if (input) return { panel, input, buttons: panel.querySelector(BUTTONS) };
    }
    return null;
}

// The count typed (or filled in) in an action window; null when empty or endless.
export function panelCount(panel) {
    const input = panel?.querySelector(COUNT_INPUT);
    if (!input) return null;
    const n = Number(String(input.value).replace(/[,\s]/g, ""));
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

// Every action window on screen (skilling or combat), with its name and the Start buttons.
export function openActionPanels() {
    const panels = [];
    for (const name of document.querySelectorAll(PANEL_NAME)) {
        if (!visible(name)) continue;
        const panel = name.closest(PANEL) || name.parentElement;
        if (panel) panels.push({ panel, name: clean(name.textContent), buttons: panel.querySelector(BUTTONS) });
    }
    return panels;
}

// Sets a React-controlled input the way a keystroke would.
export function setReactInput(input, value) {
    const previous = input.value;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (setter) setter.call(input, String(value));
    else input.value = String(value);
    input._valueTracker?.setValue(previous);
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

function clickCard(action, itemId) {
    const card = [...document.querySelectorAll(ACTION_CARD)].filter(visible).find((candidate) => {
        const name = clean(candidate.querySelector(ACTION_CARD_NAME)?.textContent);
        return name === action.name || (itemId && iconIds(candidate).includes(itemId));
    });
    card?.click();
    return !!card;
}

function clickTab(label) {
    if (!label) return false;
    const tab = [...document.querySelectorAll(TABS)].filter(visible).find((candidate) => clean(candidate.textContent) === label);
    if (!tab) return false;
    if (tab.getAttribute("aria-selected") !== "true") tab.click();
    return true;
}

// The selector also matches the container around all the links (and around
// groups of links), which holds every icon; only a link without links inside counts.
function clickSkill(skill) {
    const link = [...document.querySelectorAll(NAV_LINK)].find((candidate) => !candidate.querySelector(NAV_LINK) && iconIds(candidate).includes(skill));
    link?.click();
    return link || null;
}

// Last resort: the game's own navigation handlers on its React components.
// Returns what happened, for the diagnostics.
function callGameHandler(win, actionHrid) {
    return callReactHandler(NAV_HANDLERS, [actionHrid]);
}

// The game's React root fibers: the keys React puts on #root (createRoot), or
// its legacy root, #root._reactRootContainer – current MWI builds keep no
// React keys on the other elements.
function rootFibers() {
    for (const doc of [...new Set([document, pageDocument()])]) {
        const fibers = [];
        for (const found of [doc.getElementById("root"), doc.querySelector('[class*="GamePage_gamePage"]')]) {
            const element = pageView(found);
            for (const key of reactKeys(element)) fibers.push(element[key]?.current ?? element[key]);
            const legacy = attempt(() => element?._reactRootContainer);
            const current = legacy?.current ?? legacy?._internalRoot?.current;
            if (current) fibers.push(current);
        }
        if (fibers.length) return fibers;
    }
    return [];
}

// Walks the React tree from the roots until found(fiber) holds: { fiber, roots, seen }.
export function walkFibers(found) {
    const fibers = rootFibers();
    const roots = fibers.length;
    const visited = new Set();
    while (fibers.length && visited.size < 50000) {
        const fiber = fibers.pop();
        if (!fiber || visited.has(fiber)) continue;
        visited.add(fiber);
        if (found(fiber)) return { fiber, roots, seen: visited.size };
        if (fiber.return) fibers.push(fiber.return);
        if (fiber.child) fibers.push(fiber.child);
        if (fiber.sibling) fibers.push(fiber.sibling);
    }
    return { fiber: null, roots, seen: visited.size };
}

// Calls the first of the named methods found on the game's React components.
function callReactHandler(names, args) {
    let called = null;
    const { fiber, roots, seen } = walkFibers((f) => {
        const instance = f.stateNode;
        for (const handler of names) {
            if (instance && typeof instance[handler] === "function") {
                try {
                    instance[handler](...args);
                    called = handler;
                    return true;
                } catch {
                    // try the next one
                }
            }
        }
        return false;
    });
    if (fiber) return `react: ${called} called`;
    return `react: no handler (roots ${roots}, fibers ${seen}; ${worldReport()})`;
}

// Opens the action's panel: skill page, category tab, action card. Resolves
// true once the panel is on screen.
export async function openAction(win, action, data, timeoutMs = 4000) {
    lastDiagnostics = "";
    if (findActionPanel(action.name)) return true;
    const itemId = action.outputItems?.[0]?.itemHrid?.split("/").pop();
    const skill = action.type.split("/").pop();
    const categoryName = data.actionCategoryDetailMap?.[action.category]?.name;
    const report = [];
    if (!clickCard(action, itemId)) {
        const link = clickSkill(skill);
        report.push(...navReport(skill), link ? `clicked ${describe(link)}` : `no nav link with #${skill}`);
        const deadline = Date.now() + timeoutMs;
        let clicked = false;
        while (!clicked && Date.now() < deadline) {
            await sleep(120);
            clicked = clickCard(action, itemId) || (clickTab(categoryName) && (await sleep(120), clickCard(action, itemId)));
        }
        if (!clicked) report.push(...screenReport(categoryName), callGameHandler(win, action.hrid));
    } else report.push("card was on screen and clicked");
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (findActionPanel(action.name)) return true;
        await sleep(100);
    }
    report.push(`no panel for "${action.name}"`);
    lastDiagnostics = report.join(" · ");
    return false;
}

// The skill's page, by its link in the game's navigation bar.
export const openSkillPage = (skill) => !!clickSkill(skill);

// ---------- Enhancing and Alchemy ----------
// The game opens these with an inventory item already in the slot through its
// own handlers (the item menu's Enhance / Alchemize). The item's key is
// "<character id>::/item_locations/inventory::<item>::<+level>".

const ENHANCING_PANEL = '[class*="SkillActionDetail_enhancingComponent"]';
const ALCHEMY_PANEL = '[class*="SkillActionDetail_alchemyComponent"]';

export const inventoryItemHash = (characterId, itemHrid, level = 0) => `${characterId}::/item_locations/inventory::${itemHrid}::${level}`;

// The React component behind an element that has the named method.
function componentWith(element, method) {
    const nodes = element ? [element, ...element.querySelectorAll("input, button, select")].map(pageView) : [];
    const upFrom = (start) => {
        for (let fiber = start, steps = 0; fiber && steps < 60; fiber = fiber.return, steps++) {
            if (typeof fiber.stateNode?.[method] === "function") return fiber.stateNode;
        }
        return null;
    };
    for (const node of nodes) {
        const key = reactKeys(node).find((k) => !k.startsWith("__reactContainer"));
        const found = key && upFrom(node[key]);
        if (found) return found;
    }
    // No keys on the elements (current builds): find their fibers from the root.
    if (!nodes.length) return null;
    const hosts = new Set(nodes);
    return upFrom(walkFibers((f) => hosts.has(f.stateNode)).fiber);
}

async function waitFor(find, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const found = find();
        if (found || Date.now() > deadline) return found || null;
        await sleep(100);
    }
}

// Found from the page's side, where the game's React can be seen.
const visiblePanel = (selector) => [...pageDocument().querySelectorAll(selector)].find(visible) || null;

// The Enhancing and Alchemy windows on screen: the item in the slot, the
// target set (Enhancing) and the selected tab (Alchemy), as the game holds them.
export function levelingPanels() {
    const out = [];
    for (const [kind, selector, method] of [["enhancing", ENHANCING_PANEL, "enhancingMaxLevelChanged"], ["alchemy", ALCHEMY_PANEL, "selectAlchemyItemHandler"]]) {
        for (const panel of pageDocument().querySelectorAll(selector)) {
            if (!visible(panel)) continue;
            const held = componentWith(panel, method)?.state || {};
            const tab = kind === "alchemy" ? [...document.querySelectorAll(TABS)].find((t) => visible(t) && t.getAttribute("aria-selected") === "true" && /^(Coinify|Decompose|Transmute)$/.test(clean(t.textContent))) : null;
            out.push({ panel, kind, itemHash: held.primaryItemHash || null, target: held.enhancingMaxLevel ?? null, tab: tab ? clean(tab.textContent) : null, buttons: panel.querySelector(BUTTONS) });
        }
    }
    return out;
}

// The game's names for a window's extra slots (catalyst, protection) aren't
// known for sure: a method is picked by its name – one that selects or sets,
// never one that removes – and the window's state is checked afterwards.
const SKIP_METHOD = /^(render|constructor|setState|forceUpdate|component|getSnapshot|shouldComponent|UNSAFE_|isReact)|remove|clear|delete|reset/i;
export function componentMethods(component) {
    const names = new Set();
    for (let o = component; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
        for (const name of attempt(() => Object.getOwnPropertyNames(o), [])) {
            if (!SKIP_METHOD.test(name) && attempt(() => typeof component[name] === "function", false)) names.add(name);
        }
    }
    return [...names];
}
const findMethod = (component, ...patterns) => componentMethods(component).find((name) => patterns.every((p) => p.test(name))) || null;
const holds = (component, value) => attempt(() => Object.values(component.state || {}).some((v) => v === value || String(v) === String(value)), false);
const methodList = (component) => `methods: ${componentMethods(component).slice(0, 40).join(", ") || "none"}`;

// Puts an inventory item in a window's slot through the method named for it
// (word: /catalyst/i or /protection/i). One step for the diagnostics, and
// whether it is in.
async function fillSlot(component, word, label, hash) {
    if (!hash) return { ok: false, step: `${label} not in the inventory at +0 – buy it (🛒)` };
    const method = findMethod(component, word, /^(select|set|change|handle|on)/i, /item|hash|select/i) || findMethod(component, word, /^(select|set|change)/i);
    if (!method) return { ok: false, step: `no ${label} method (${methodList(component)})` };
    attempt(() => component[method](hash));
    await sleep(200);
    const ok = holds(component, hash);
    return { ok, step: `${label}: ${method} called${ok ? "" : ` but not in the slot (${methodList(component)})`}` };
}

// Opens Enhancing with the item (one you have at +0) and the target level set.
// Without the item in the inventory it only opens the Enhancing page. Returns
// "item", "page" or false; navDiagnostics() then says what each step found.
// protect: { hash, from } – the protection item to put in (one you have) and the +level to protect from.
export async function openEnhancing(itemHash, target, protect = null, timeoutMs = 4000) {
    const steps = [];
    const done = (result) => ((lastDiagnostics = steps.join(" · ")), result);
    const called = itemHash ? callReactHandler(["handleEnhanceItem"], [itemHash]) : "no item";
    steps.push(called);
    if (!/called/.test(called)) {
        const link = clickSkill("enhancing");
        steps.push(link ? `opened the Enhancing page (${describe(link)})` : "no Enhancing link");
        return done(link ? "page" : false);
    }
    const panel = await waitFor(() => visiblePanel(ENHANCING_PANEL), timeoutMs);
    steps.push(panel ? "enhancing panel" : "no enhancing panel");
    const component = panel && (await waitFor(() => componentWith(panel, "enhancingMaxLevelChanged"), timeoutMs));
    if (!component) {
        if (panel) steps.push("without its component");
        return done(panel ? "page" : false);
    }
    steps.push(`slot held ${component.state?.primaryItemHash ? "an item" : "nothing"}`);
    if (component.state?.primaryItemHash !== itemHash && typeof component.selectEnhancingItemHandler === "function") component.selectEnhancingItemHandler(itemHash);
    await sleep(150);
    return done(await fillEnhancing(component, target, protect, steps));
}

// The target, and the protection item and its +level, in the Enhancing window's component.
async function fillEnhancing(component, target, protect, steps) {
    component.enhancingMaxLevelChanged({ target: { value: String(target) } });
    steps.push(`target +${target} set`);
    if (!protect) return "item";
    await sleep(150);
    const slot = await fillSlot(component, /protect/i, "protection", protect.hash);
    steps.push(slot.step);
    const levelMethod = findMethod(component, /protect/i, /level/i, /change|set/i);
    if (levelMethod) attempt(() => component[levelMethod]({ target: { value: String(protect.from) } }));
    await sleep(200);
    const levelSet = levelMethod && holds(component, protect.from);
    steps.push(levelMethod ? `protect from +${protect.from}: ${levelMethod} called${levelSet ? "" : " but not set"}` : `no protect-level method (${methodList(component)})`);
    return slot.ok && levelSet ? "item" : "partial";
}

// In an Enhancing window already open (the item in its slot): sets the target and, with
// protect { hash, from }, the protection. Returns "item", "partial" or false; navDiagnostics() says why.
export async function setEnhancing(panel, target, protect = null) {
    const steps = [];
    const component = componentWith(panel, "enhancingMaxLevelChanged");
    if (!component) {
        lastDiagnostics = "no enhancing component";
        return false;
    }
    const result = await fillEnhancing(component, target, protect, steps);
    lastDiagnostics = steps.join(" · ");
    return result;
}

// Opens Alchemy on the action's tab with the item (one you have) and the count
// set. Without the item in the inventory it only opens the tab. Returns "item",
// "page" or false; navDiagnostics() then says what each step found.
// catalyst: { hash } – the catalyst to put in (one you have), or null for none.
export async function openAlchemy(itemHash, tabLabel, count, catalyst = null, timeoutMs = 4000) {
    const steps = [];
    const done = (result) => ((lastDiagnostics = steps.join(" · ")), result);
    const called = itemHash ? callReactHandler(["handleAlchemizeItem"], [itemHash]) : "no item";
    steps.push(called);
    if (!/called/.test(called)) {
        const link = clickSkill("alchemy");
        const tab = link && (await waitFor(() => clickTab(tabLabel), timeoutMs));
        steps.push(link ? `opened the Alchemy page (${describe(link)})` : "no Alchemy link");
        if (link) steps.push(tab ? `${tabLabel} tab` : `no ${tabLabel} tab`);
        return done(link ? "page" : false);
    }
    steps.push((await waitFor(() => visiblePanel(ALCHEMY_PANEL), timeoutMs)) ? "alchemy panel" : "no alchemy panel yet");
    // A window that was already open is drawn again first; then the tab, until it is the selected one.
    await sleep(300);
    const selected = () => [...document.querySelectorAll(TABS)].some((tab) => visible(tab) && clean(tab.textContent) === tabLabel && tab.getAttribute("aria-selected") === "true");
    steps.push((await waitFor(() => (clickTab(tabLabel), selected()), timeoutMs)) ? `${tabLabel} tab` : `no ${tabLabel} tab`);
    await sleep(150);
    const panel = await waitFor(() => visiblePanel(ALCHEMY_PANEL), timeoutMs);
    const component = panel && (await waitFor(() => componentWith(panel, "selectAlchemyItemHandler"), timeoutMs));
    if (!component) {
        steps.push(panel ? "alchemy panel without its component" : "no alchemy panel");
        return done(panel ? "page" : false);
    }
    steps.push(`slot held ${component.state?.primaryItemHash ? "an item" : "nothing"}`);
    if (component.state?.primaryItemHash !== itemHash) component.selectAlchemyItemHandler(itemHash);
    await sleep(150);
    if (count === Infinity) {
        // A job without a count: the game's own ∞ button (it only sets the window).
        const ok = typeof component.unlimitedActionCountClicked === "function";
        if (ok) component.unlimitedActionCountClicked();
        steps.push(ok ? "count ∞ set" : "no ∞");
    } else {
        if (count > 0 && typeof component.maxActionCountChanged === "function") component.maxActionCountChanged({ target: { value: String(count) } });
        steps.push(count > 0 ? (typeof component.maxActionCountChanged === "function" ? `count ${count} set` : "no count box") : "no count");
    }
    if (!catalyst) return done("item");
    await sleep(150);
    const slot = await fillSlot(component, /catalyst/i, "catalyst", catalyst.hash);
    steps.push(slot.step);
    return done(slot.ok ? "item" : "partial");
}

// An action window on screen set to no count (∞), as its ∞ button does. True when set.
export function setUnlimitedCount(panel) {
    const component = componentWith(panel, "unlimitedActionCountClicked");
    if (!component) return false;
    component.unlimitedActionCountClicked();
    return true;
}

// Moves a queued job – one message to the game, so call it only in the
// player's own tap (the game marks a message a script sends by itself as
// automated): "front" starts it now (the running job waits behind it),
// "after" puts it right after another queued job. Returns whether the game's
// handler was found.
export function moveQueuedAction(move) {
    const result = move.type === "front" ? callReactHandler(["handleMoveCharacterActionToFront"], [move.id]) : callReactHandler(["handleMoveCharacterAction"], [move.id, move.after]);
    lastDiagnostics = result;
    return /called/.test(result);
}

// Shows the parties of a zone and tier in the game's Find Party tab – the one list request the
// game's own zone and tier pickers send (call it from the player's tap: one tap, one request).
// With Find Party open its component is told the zone and tier, as its pickers do; else the
// game goes to Find Party with them (handleGoToFindParty), which asks for the list on opening.
export function openFindParty(zoneHrid, tier) {
    let how = null;
    walkFibers((f) => {
        const finder = f.stateNode;
        if (!finder || typeof finder.handleViewPartyList !== "function" || typeof finder.renderPartyList !== "function" || typeof finder.setState !== "function") return false;
        try {
            finder.setState({ actionHrid: zoneHrid, difficultyTier: tier }, finder.handleViewPartyList);
            how = "picker";
            return true;
        } catch {
            return false;
        }
    });
    if (how) {
        lastDiagnostics = "react: Find Party told the zone";
        return true;
    }
    const result = callReactHandler(["handleGoToFindParty"], [zoneHrid, tier]);
    lastDiagnostics = result;
    return /called/.test(result);
}

// Shows a saved loadout in the game's Loadouts tab (on the page only: nothing is sent or put on):
// My Stuff when it isn't on screen, its Loadouts tab, then the loadout. Whether it got there.
// The game draws that panel twice, in the main view and in a column of its own that a phone hides:
// only what is on screen is told.
export async function openLoadout(id, timeoutMs = 3000) {
    const shown = (f) => {
        let node = f.child;
        while (node && !(typeof node.type === "string" && node.stateNode?.nodeType === 1)) node = node.child;
        return !node || attempt(() => visible(node.stateNode), false);
    };
    const on = (is, call) => {
        let done = false;
        walkFibers((f) => {
            const c = f.stateNode;
            if (!c || !attempt(() => is(c), false) || !shown(f)) return false;
            done = attempt(() => (call(c), true), false);
            return done;
        });
        return done;
    };
    const until = async (step) => {
        const deadline = Date.now() + timeoutMs;
        while (!step()) {
            if (Date.now() > deadline) return false;
            await sleep(100);
        }
        return true;
    };
    const show = () => on((c) => typeof c.characterLoadoutSelected === "function", (c) => c.characterLoadoutSelected(Number(id)));
    const mine = () => [...document.querySelectorAll('[class*="CharacterManagement_characterManagement"]')].some(visible);
    if (!mine()) callReactHandler(["handleGoToNavTarget"], ["my stuff"]);
    const tab = () => on((c) => typeof c.handleTabChanged === "function" && typeof c.props?.createLoadoutHandler === "function", (c) => c.handleTabChanged("loadouts"));
    const open = () => [...document.querySelectorAll('[class*="LoadoutsPanel_details"]')].some(visible);
    return (await until(tab)) && (await until(show)) && until(open);
}

// Opens the marketplace on an item: the game's own "go to marketplace"
// handler, else MWITools' public API when it is installed.
export function openMarketplace(win, itemHrid, level = 0) {
    if (/called/.test(callReactHandler(["handleGoToMarketplace"], [itemHrid, level]))) return true;
    try {
        const api = win.MWITools?.shopping;
        return typeof api?.openMarketplace === "function" && !!api.openMarketplace(itemHrid, level);
    } catch {
        return false;
    }
}

// A player's profile, as the game's own "View Profile" asks for it: one call on the tap that asked
// (the game's top component sends the request; nothing is clicked). Returns whether it was found.
export function viewProfile(name) {
    let done = false;
    walkFibers((f) => {
        const app = f.stateNode;
        if (!app || typeof app.handleViewProfile !== "function" || typeof app.handleCloseSharableProfile !== "function") return false;
        try {
            app.handleViewProfile(name);
            done = true;
        } catch {
            return false;
        }
        return true;
    });
    return done;
}

// Closes the game's profile window (on the page only).
export function closeProfile() {
    let done = false;
    walkFibers((f) => {
        const app = f.stateNode;
        if (!app || typeof app.handleCloseSharableProfile !== "function") return false;
        try {
            app.handleCloseSharableProfile();
            done = true;
        } catch {
            return false;
        }
        return true;
    });
    return done;
}
