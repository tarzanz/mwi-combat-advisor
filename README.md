# MWI Advisor

Userscript for [Milky Way Idle](https://www.milkywayidle.com) that tells you where to fight and what to buy (magic,
ranged or melee, by simulating *your own* character), what to make and sell, how to level and which teas to drink.
(It started as *MWI Combat Advisor*; the install and update link is unchanged.)

- **🏠 Home** – where the panel opens the first time after the game is loaded (then where you left it): a *Now*
  strip (at most three lines – 🔴 what needs you, ⏳ what the Pi or this page is working on, ✨ what is new since you
  last opened that panel) over a grid of every panel in four groups – Earn (🌿 Skilling, 💎 One-offs, 🔨 Make, 💰 Market – four in one row of narrower tiles), Plan
  (📈 Coins, ⚔️ Combat, 🗺️ Zones, 🧮 Tiers), Fight (⬆️ Upgrades, 🌀 Labyrinth, 🩹 Trial healer), Track (📊 Progress,
  🛡️ Character – the Overview –, 📖 Guide) – each with one short status (*Jungle T0 · 9.3/d*, *2 behind · 5*,
  *⏳ 40 %*) and a dot for something to do (red) or new (gold), a spinner while it is worked out, 🕓 while it waits.
  All of it fits an iPhone screen without scrolling, and the tabs are icons only (the name on a hold), all in one row.
- **Overview** – your levels, gear, abilities, food/drinks and rule-based tips (empty slots, armour that hurts your
  style's accuracy, a focus charm for your lowest combat skill, a style you hardly trained, …). *Total level* says how
  many levels are left to the next pouch (Medium at 250, Large at 500, Giant at 750 – one more drink slot) and lists
  every skill by the XP its next level needs, cheapest first.
- **Fight as** – Magic, Ranged or Melee, or whatever your weapon is. Another style than your weapon's starts from the
  best weapon for it in your inventory, else the cheapest you can wear on the market (one that trains the style's own
  skill: a bow or crossbow, a sword or mace, a staff). Zones and upgrades are simulated with it, it heads the shopping
  list, and better weapons of the style, armour and charms that suit it are tested as upgrades (a better weapon on
  the list is bought instead of it).
- **Gear from** – your saved combat loadouts: the combat tabs (Overview, Where to fight, Upgrades) work from the
  default combat loadout, or another one you pick, instead of the gear you wear now – its gear, abilities, food,
  drinks and triggers, as the game puts them on (the saved +level with *exact enhancement*, else the highest you have,
  from that slot or the inventory). Gear you wear that the loadout doesn't counts as in your inventory, a slot it
  leaves out is empty, and gear it names that you no longer have is flagged. *Equipped now* uses what you wear; with
  no combat loadouts nothing changes.
- **Count levels, not XP** (Where to fight, Upgrades, Skilling) – the XP is counted as the levels it gives each skill
  from where it is now, over a day of training. Each level needs more XP than the one before, so XP in a low skill (a
  style at level 1, a gathering skill at 45) buys far more levels than in a high one: the fastest way up in total
  level. Zones and upgrades show *Levels/day*, Skilling rows add *lvl/day*; the focus slider weighs levels against gold
  as it does XP. A focus charm on your lowest combat skill is measured the same way. Ticking it re-ranks instantly.
- **Profit and XP are per day** (since v0.176.0) – everywhere, a day being 24 h of the job or fight; only what isn't gold
  or XP is counted per hour (actions, kills, deaths, healing).
- **Focus slider (XP ↔ Gold)** – rank zones and upgrades by XP a day, by profit a day (loot at bid price minus food and
  drink cost), or a mix. Both are measured as a share of a reference (your current setup, or the best zone), so the
  slider simply weights them. Running costs are part of profit, so expensive drinks drop out under a gold focus by
  themselves. Moving the slider re-ranks instantly without simulating again.
- **Deaths** – a death costs 150 s of waiting, which XP, levels and profit already count, so a zone or upgrade where
  you die now and then is judged by what it gives like any other (the deaths an hour are shown, ☠). Zones where you
  kill faster than monsters spawn (max one encounter per 3 s) are marked ⏱ – upgrades hardly help there; a higher tier does.
- **Where to fight** – simulates your current setup in every combat zone (tier 0 up to the chosen max tier) and
  recommends the zone with the most XP a day where you never die. Also shows estimated profit/day.
- **Upgrades** – tries one change at a time (every magic weapon, armour piece, jewellery, pouch, charm – including
  enhanced +N copies for sale – new abilities (in the special slot too: auras, Revive, Invincible, Insanity – since
  v0.123.0, and its triggers since v0.129.0), each ability taken out (its slot left empty – a free swap in that slot
  must clearly beat that, so Revive, which does nothing alone, no longer stands in for a special that hurt), levelling
  equipped abilities with extra books, drinks and food you can use and afford), ranks them by XP gained per coin, builds a shopping list within your budget (type e.g. `500k`
  or `2M`) and simulates the whole list together. *Spending* (Frugal / Balanced / All in) sets how much XP a purchase
  must give per coin; pricier +N versions are only bought when they are clearly better. Changes that make you die
  more often are never recommended. Food and drinks follow the game's rule of one of each kind – one food each for
  HP or mana, at once or over time, and one drink per buff (Intelligence and Super Intelligence Coffee are one
  kind): one of a kind you already use only takes its place, never a free slot (the same for a bigger pouch's slot).
  - **Enhance it yourself** – every +level of an item is priced at the cheaper of the market listing and enhancing it
    yourself: from the copy you wear (Hat +3 → +6), a copy in your inventory, or a +0 bought at the ask. The expected
    attempts, materials and protections are solved exactly (the same maths as the Enhancing tab) with your Enhancing
    level, tool and Observatory, the tea setup and *protect from* +level that cost the least; the row and the list
    say 🔨 with the attempts, hours of Enhancing, protection and teas, and 🛒 adds the +0, materials, protections
    and teas. Essence, crates and the XP the attempts give are not counted.
  - **What you take off is kept** – a new piece costs its whole price, and that is what the budget and *Gain per 1M*
    count: good gear takes long to sell at a fair price, and the piece may be worn in another loadout, so Upgrades
    never counts on selling it (since v0.122.0; the ⚔ plan still weighs selling, at 80 % of the bid).
  - **House rooms** – the combat rooms (Dojo, Gym, Armory, Archery Range, Mystical Study, Library, Dining Room) one
    level up, for their coins and materials at the ask; they go on the shopping list like gear, and 🛒 adds the
    materials. The small wisdom and rare find every room adds are simulated too.
  - **Ability order** – every order of the abilities in your normal slots that the game can cast (up to 24); a better
    one goes on the list as a free change (*Put your abilities in this order: …*). Like the game, the simulation puts
    abilities without a cooldown (Water Strike, Fireball, Entangle) behind the others, so orders that only move those
    are not tried, and an ability whose triggers hold but whose mana isn't there yet stops the rest for an auto attack.
  - **Triggers** – the setup as it is is simulated with measurements: how often an ability's triggers held while its
    mana wasn't there (an auto attack instead – the table lists these as *Waiting for mana*), how often a single-target
    hit lands on a nearly dead monster, how many monsters are up when an area ability goes off, how much a heal or food
    goes past full, and deaths while the HP food waits on its cooldown. From that, a few changes with whole-number
    values are tried, each like any other suggestion – nothing the measurements don't point to:
    *own MP ≥ its cost* (the next ability goes while it waits), *own MP ≥ both costs* on a cheaper ability further
    down (keeps the mana for the one above), *target's HP ≥* half or one typical hit, *enemies up ≥ 1, 2, …* up to
    the most the zone brings at once for area abilities, *own missing HP ≥* half, one or two typical heals, and HP or
    MP food eaten later (less food) or earlier (when you die or run dry). Buffs and coffee keep *is inactive*. The best one per ability and food that is sure
    goes on the list as a free change (*Set the triggers of Heal to own missing HP ≥ 50*). The three best new
    abilities also get a round with their own triggers, and take that setting instead of the game's default only when
    it clearly beats it.
  - **Role: Healer** – for a healer loadout (pick it under *Gear from*): you are simulated in a group with 1–4
    teammates – copies of you in another loadout (*…fighting with*, e.g. your Magic one), since the simulation can't know
    your real teammates – and every change (gear such as Tome of Healing or Luna robes, heal abilities and their books,
    their order and triggers, drinks and food) is ranked by the HP your heals and revives put back into the party an
    hour (only what went into your teammates, not past full; heals on yourself don't count – food covers those). The zone is the one you pick, or *Automatic*: the group zone and tier up to
    Max tier where the whole party gets the most XP with you as you are. The result shows your healing, the party's XP
    and deaths an hour; the budget, spending levels and shopping list work as for damage ("% more healing per 1M").
    Party heals get their own trigger changes: the lowest ally's HP % for Quick Aid (50/60/75/90), the party's missing
    HP – a heal per member, for 1, 2, 3 or 5 members – for Rejuvenate.
  - **Abilities & triggers only** – the button beside *Analyze upgrades* tests only new abilities, ability levels,
    their order and the triggers of your abilities and food: no gear, house rooms, drinks or food to buy, so it is
    much quicker.
  - **▶ Fill in, in the game's trigger window** – a loadout's ⚙ opens the game's Combat Triggers window; the script
    puts a small bar at its top with the advice for that ability or food from the last Upgrades analysis (the sure
    changes on the shopping list, also after a reload) and **▶ Fill in**. That puts the advised conditions into the
    window, as editing it by hand would – into the window's own copy of the conditions, else through its own
    controls (+ Condition, 🗑, the dropdowns, the value) – and checks that the window shows them. **Save** is yours to
    tap: nothing is saved by the script. Set them in the combat loadout you fight with, as the game puts a loadout's
    triggers on when you go into combat with it. When filling in fails, the bar says so and the details are under
    Upgrades, to paste into a chat. The bar's 📋 (and *📋 Read the game's trigger window* under Upgrades) reads how
    the window is built, also to paste into a chat; it changes nothing.
  - **More levels (not for sale)** – +1 and +5 levels in each combat skill your style uses (never the other two
    styles' own skill), with how long they take at the XP that skill gets in the zone now: to weigh a
    purchase against simply levelling. They never go on the shopping list.
- **🛒 Cart** – the advisor's own shopping cart; MWITools' cart isn't needed. Every suggestion gets a **🛒 Add**
  button (and the shopping list an "add all purchases" button) that puts it in the cart, at its +N enhancement level.
  Gear and books are added once; food and drinks as one day of combat. Something already in the cart is topped up to
  the suggested amount rather than added twice. A **🛒** button (drag it anywhere; the number on it is how many items
  wait) opens the list: what is left to buy, ~what it costs at the cheapest asks, ▲ ▼ for the order you go through it
  in, the quantity to change (0 or ✕ takes it out). **▶ Buy** opens the first item on the marketplace, and a bar at
  the bottom of the marketplace takes you through the rest: ◀ ▶ step through the cart, the middle (the item's icon, how many
  to buy and the cost) opens the item, and
  the cart's items are outlined in the market's list. A buy window (Buy Now, Buy Listing) gets the cart's quantity
  filled in – you check it and tap the game's own Buy or Post; what you type after stays. What your buy orders fill
  while the page is open comes off the cart; when an item is all bought the bar stays on it, green with a ✓ and the next item's icon beside it, until you tap to open that one
  (a marketplace page is a request to the game, so it goes in your own tap). Kept per character in
  the browser, and shared between your devices through your Pi (below) when it is linked: a change goes there within
  seconds, and opening the cart fetches the other devices' changes (the later change of an item wins).
- **Settings shared through the Pi** – with a linked Pi (`MWIA_ORDERS=1`) your settings are the Pi's: Skilling's XP/gold
  focus (and each skill's own), sell at, teas, the plan, counting levels, the combat and Labyrinth choices, budget and
  spending, the 📈 and ⚔ plans' settings, the items you keep (🔒 Keep), which loadouts are for the Labyrinth, the
  inventory's sort, the 🧮 Tiers tab's kind and stat and the 🔨 Make tab's plan (each character's: what to make, your make/buy choices, your time). A change on any device goes to the Pi a few seconds later and the others take it when the page
  comes back to the front (or within 15 minutes); a device linked anew takes the Pi's rather than overriding them. What
  only suits one device stays on it: the skill shown, the simulation's accuracy, where buttons sit, what is open.
- **Skilling** – every gathering and production action your levels allow (milking, foraging, woodcutting,
  cheesesmithing, crafting, tailoring, cooking, brewing), ranked by gold per day, with XP per day beside it. It uses
  your levels, the buffs the game sends (house, equipment, community, guild, achievements, Moo Pass, personal) and the
  teas in each skill's drink slots: efficiency from levels above the requirement and from buffs, action speed (3 s
  floor), quantity, Artisan, Processing and Wisdom Tea, 12 drinks an hour (more with a Guzzling Pouch). Materials
  and teas are bought at the cheapest ask; products sell at the ask (a listing) or the best bid (*Sell at*), minus
  the 4% market tax. A listing is never valued above the item's usual (7-day median) ask once 12 hours of prices are
  collected, nor – before that – above 1.5× the best bid, so a troll order at 999B can't top the list. Filter by skill; tap a row for its buttons and short headings (speed, gold, XP, how many, teas) that
  open to the whole calculation. For each action it also tries every tea
  setup that fits your slots (one, plus what your pouch adds – the same as in combat), shows the one that earns the most and what each of its teas earns above its cost; *Teas:
  Best teas* ranks with those setups. ⚠ marks thin markets (no buy orders, or an ask far above the bid),
  materials nobody sells and thin margins (a price drop under 5% wipes out the profit). Once the price history has
  12 hours of sales for an item, the market takes only that many a day: what a whole day of the action makes past
  them is valued at the bid (when listing; the shop price when selling now), so an item few people buy sinks in the
  list. An hour with sales counts for at most 3× the median hour with sales, so one big buyer doesn't make a thin
  item look busy. Crates and caches from rare drops are worth what they hold, a cowbell a tenth of a bag.
  **Plan** sets the job: *Away (8 h)* is careful – materials take at most 60% of your coins on a 🟢 stable market,
  30% on a 🟡 ok one and 10% on a 🔴 thin one, and margins under 5% or under the price's usual swing are left out of
  the list (*Show all* still has them); *Medium (2 h)* plans jobs for when you look in now and then with 70/40/15%
  of the coins, and *Active (30 min)* short jobs while you play with 80/50/20%; both show thin
  margins with a ⚠. The market's rating comes from the last 7 days of collected prices (at least 12 hours): stable
  when there was both a buyer and a seller in ≥ 90% of the hours, the spread was ≤ 5%, the price swung ≤ ±3% and
  something sold in ≥ 75% of the hours; ok with ≥ 75%, ≤ 15%, ≤ ±8% and sales in ≥ 30% of the hours (until 12 hours
  of sales are collected, the lowest ask moving in ≥ 30% of the hours stands in for stable, and ok has no such need);
  thin otherwise, or with too little history. **How many to make:** for each crafted item a row suggests a count
  without opening the market: the planned hours of crafting, never past about a day of the product's sales with what
  you already have in the inventory or on your own sell orders counted in – so what you hold only shortens the job
  when the market can't take it all (an item you already hold a day's sales of shows *you hold a day of sales*;
  without known sales what you hold is taken off the planned hours), smaller on a swinging price, and no more than the rating's share
  of your coins buys materials for (using materials you have first – those count at what they would sell for, the best
  bid after the 4% tax, not at the ask: using them costs you that sale). The materials you still have to buy are rated
  too, and the thinnest market of the product and those materials sets the share. A material you opened on the
  market in the last 12 hours is bought up its order book from the lowest ask while the last action still makes the
  plan's margin (*Away*: 5% and the price's usual swing; *Medium* and *Active*: a profit), and the batch counts what
  each unit costs there – the ranking too, so a job that has to buy far up the book ranks lower; what is listed up to that price (plus what you have) caps the job – worth a look for a 🔴
  material before buying a lot of it. **🔍 Read order books** (at the top of *Best now*) reads those books for the materials the top 10 jobs buy:
  each tap opens the next one without a book from the last 30 minutes on the market and brings the panel back as soon as its
  book has come (*Pathfinder Lodestone (3 of 7)*); the list re-ranks with what is for sale, and a job that moves into the top 10 adds
  its materials, so it goes on until all are read (*✓ Order books read for …*). One tap per item: the game marks a request a
  script sends outside a real click as automated, so it never opens the next one by itself. The game only trades within a price band
  (*Tradable range*) the order book doesn't include, so listings near the top of it may not be buyable. The list is ranked by what the planned hours
  give, so a job your coins or your stock keep short ranks lower, and an item you already hold a whole job of goes
  last. Such a row (Alchemy's too) shows the gold and XP a day for the planned hours (what it is ranked by), with *full 8 h: …/day*
  (or *at the lowest ask: …/day*) under it – when materials you already hold make the difference, *with what you have* and *…/day buying*; a job under 95% of the planned hours has its time in yellow with what cut it (*5.8 h of 8 h – coins*,
  *– 268 in stock*, *– a day of sales*, *– price swings*, *– few Cocoon listed*). The row and *📦 How many* show the rating, what the batch's materials cost (and how much of it you still have
  to buy) and its profit once it sells, and each material to buy with its rating; the product's order book, if you
  saw it on the market, is shown there too, but doesn't set the count. *▶ Make N* opens the action in the game with the count filled in; you click the game's button. **🍵 Buy teas** puts the best teas for the job in the MWITools
  cart (a gathering job runs for the planned hours), less what you have. The **Focus** slider ranks by gold, XP or a mix
  (each as a share of the most any action in the list can give with its best teas in the planned hours within your
  coins – so a fortune your coins can't buy materials for doesn't shrink everything else – not with the teas in your
  slots, so following the advice doesn't change it); a craft that loses gold is planned within your coins too, so its
  XP counts only for what you can afford; the best teas follow it, picked within the action's own skill so they are
  the same whichever skill the list shows, so an XP focus picks Wisdom Tea. Setups within 1 % of the best count as
  equally good, and the one nearest the teas in your slots is advised among them – so the advice doesn't swap
  between near-equal setups with every price update or reload. **Focus per skill** (tick it) gives each skill a focus of its own – Alchemy for XP, Foraging for gold: pick the skill and set its slider; *All skills* sets the focus of the skills without one (the label says *the rest*) and ranks every action with its own skill's focus, and its teas are picked with it (the 🍵 window too). **⛓ Yourself** compares buying the materials with making every one your levels
  allow (gathered or crafted, each step with that skill's teas): gold per day of the whole chain and how the hour
  splits between the steps; a row says when it beats buying. When the chain pays at least as well as buying, **🚂 Train
  N** starts an advisor train for it: the raw materials gathered, the crafted materials made, then the item – N sized
  so the whole chain takes about the planned hours (less what you hold), with what it still buys within the coin
  share of its thinnest market.   **Upgrades that pay back** (pick a skill): every tool,
  skilling top/bottoms, necklace, earrings, ring, charm, cape and pouch your levels allow – also +N copies for sale and
  ones in your inventory – tried in place of the gear in the skill's loadout (its own default, else the one for all skills, else what you wear), plus the skill's house room one level up (a pouch with
  more drink slots is measured with the best teas for both the old and the new number of slots); ranked by days
  until it is earned back on what you'd make – the top of the Skilling list with your settings, not an action your
  coins or the market can't carry – counting what it sells for again at the bid for its +level (with nobody buying that level, the nearest lower level's bid as a floor; else the vendor price). Each +level
  also shows its step over the next lower level for sale: what the step costs and adds a day, and its own payback.
  A tool the next tier replaces before it pays back – that tier unlocks at a level your skill reaches sooner (at the
  XP a day it makes with the tool) and is for sale at the tool's +level or higher – is left out, with a ⏳ line saying
  which tier unlocks when (no Crimson Shears +3 hours before Rainbow Shears unlock).
  🛒 buttons add them to the 🛒 cart. If the item stats
  don't add up to the action speed the game reports for your gear, it says so. **🏪 Market** opens the item on the marketplace (through the game's own handler), which
  also reads its order book (shown under *📦 How many*); closing the market brings the panel back on the same row. Open rows and headings stay
  open while you switch around.
  **🧪 Craft, then decompose:** a craft whose item gives more decomposed (Alchemy, with the teas in your Alchemy
  slots) than it sells for – the guide's Snake Fang Dirk, crafted for its Cheesesmithing XP and decomposed for its
  fangs and cheese – is ranked that way when it suits the focus: the materials that come back are used again (fewer
  to buy, valued at their ask), the rest is sold, the decompose's coins and catalyst are paid, and gold and XP are
  per day of both skills (the XP is the craft's; Alchemy's is named). The row says *🧪 decompose them: … back*, and
  *🧪 Decompose* shows what one is worth decomposed against selling it. Nothing of the item is sold, so its stock and
  buyers don't limit the job. ▶ makes the items; with some of them in your inventory the row says *🧪 N in your
  inventory to decompose* and **🧪 Decompose N** opens Alchemy's Decompose tab with all of them and the row's
  catalyst (counted again on the click); then craft again with what comes back.
  *Unlocks soon* lists the actions within 10 levels, with how long it takes to get there
  using the skill's fastest XP action you have now. The same formulas as MWITools.
  Your level counts as the game counts it: a level tea (Brewing Tea +3, Super +6, Ultra +8) lifts it for the
  requirement too (Artisan Tea raises the requirement by 5), so an action up to that many levels above you is listed
  – with the best teas when yours don't unlock it, marked *🍵 needs Ultra Brewing Tea* – and *Unlocks soon* counts
  the levels to where the tea unlocks it (*Brewing 95 (87 + Ultra Brewing Tea) · in 8 levels*). The ⛓ chains, the
  🔨 Make tab and the 📈 plan count it the same way.
- **Each job in its loadout's gear** (since v0.179.0) – the game puts a loadout on for each job (the skill's own default,
  else the one for all skills), so that gear, its pouch and its task badge are what a job is counted with everywhere: the
  Skilling list, your time's worth, 🔨 Make, 💎 One-offs, 🚂 trains, the 🍵 box, 🎯 Level to reach, the Task Board, the
  Enhancing plan and what enhancing gear yourself costs. What you happen to wear now changes nothing; it counts only
  without loadouts, and for the time of the job running now. A queued job's ⏱ goes by the loadout it was queued with.
  A loadout for one skill also puts its own teas in as the job starts (one for all skills only holds gear – the game's
  own guide), so the 🍵 box compares with those and its button opens the loadout to change them (since v0.180.0).
  **🍵 The right teas for the queue** (since v0.181.0) – while a job waits in the queue whose loadout holds other teas than
  it should (or worse gear than you own), a small glowing button shows by the running job at the top of the page. A tap
  opens that loadout with its tea slots green and red; tap a red one and the right teas glow in the game's picker. All
  waiting jobs of the skill get the same teas, so they are the best for those jobs together, each weighed by its hours
  (at most a day; Enhancing and Alchemy: the longest job's), and the 🍵 box in an action window counts the queue in too.
  A setup within 1% of the best is left alone. Jobs without a loadout of their skill use the skill's own slots: the button
  opens its page. From an action window *Change them in the … loadout ›* does the same, with *‹ Donut* to go back.
  ⚠️ A loadout made for a skill, with none for that skill ticked as the default, is never put on by itself: 🏠 Home and
  the skill's action window say so, a tap opens it and the game's *Set as the default loadout* box is outlined.
- **⚡ Quick wins** (since v0.175.0) – with *All skills* picked, a line on top of the Skilling list that opens to the gear
  and house rooms, over every skill, that pay for themselves within five days of use – quickest first; the 🏠 Home tile
  counts them. The time is hours spent on that skill and doesn't depend on what you trained lately (only Enhancing and
  Alchemy, slow to work out, are left out when you haven't trained them for a week). An XP is worth the gold you give up
  to get it – what your best gold job makes more than the skill, per XP, both measured in their own loadouts with everything bought (or the time value set in 🔨 Make) – so no focus has to be
  set; in the skill that earns the most only gold counts. One row a slot: the highest +level whose last step still
  pays within the limit, and beside it a lower one that pays back in less than half the time; a piece or a room that helps several skills is one row that names them,
  a better one you own is free, what costs more than your coins is only counted. A piece that gives the skill no more than the one you wear in
  anything is never offered (here nor under *Upgrades that pay back*). Each skill is measured in the loadout
  the game puts on for it (its own default, else the one for all skills, else what you wear).
  Worked out again (⏳) when nothing has changed for 5 seconds, so several changes in a row – a loadout's gear – count once,
  and only for what can move the sums: a new price file (not the same one read again), your skilling gear, the pieces
  and teas a skill's loadout uses, levels, house rooms, settings. Another skill's tool or a combat loadout doesn't.
  **👕 Own loadout** – the skills sharing a loadout that would gain at least 2% of your time's worth from gear the others
  lose by (another top, their own charm): what to wear, what it costs, and the most cowbells a loadout slot may cost
  to pay back within five days of that skill.
  **👕 The loadout's gear in the game** (since v0.178.0) – a skill's loadout (or *All Skills*) open in the game's Loadouts
  panel has its gear slots marked by the same sums: **red** where you own something better, **yellow** where something for
  sale pays back within five days of use, no mark where nothing beats it. A box under the gear names the pieces (tap a row
  for what each skill gains), with 🛒 for the ones to buy; tap a red slot and the piece glows green in the game's picker.
  On a shared loadout a piece that costs another skill more than half of what it gives is left out. When you own better
  than a loadout holds, a small button – *👕 Cooking: 2 to swap ›* – shows in that skill's action window and on 🏠 Home and
  opens the loadout. Things to buy never bring up the button. Only default loadouts are checked.
- **Levelling Enhancing and Alchemy** – two more choices in the Skilling tab's *Skill* list (not part of *All
  skills*). These skills mostly cost gold, so the **Focus** slider weighs time against money there: *Gold only* ranks
  the cheapest coins per XP first, *XP only* the most XP a day whatever it costs, and in between each counts as a
  share of the best in the list (coins per XP against the cheapest, XP a day against the fastest). Every row shows its
  coins per XP; tap it for the whole calculation, with your level, buffs and the best teas.
  - **⏱ Pay back** (on by default; *Pay back* above the Focus) – levelling for XP, but not at any cost: what a job
    costs is earned back with your best gold job (the top of *All skills*, e.g. Foraging at 60M/day, or the time value
    set in 🔨 Make), and the list ranks by the XP over all that time – the job's hours plus the hours of earning its
    cost back: XP ÷ (1 − gold ÷ your best gold). A job at 2.4M XP/day costing 24M/day (+24 min of Foraging an hour) beats
    one at 3.12M XP/day costing 72M/day (+72 min): 1.71M against 1.42M XP a day of your time. The item, tea setup, target,
    protection, catalyst and ⛓ chain are all picked by it, and the Focus slider is set aside. Each row says the time
    it takes to earn back (*⏱ +24 min Foraging/h*, *⏱ saves 12 min Foraging/h* when it earns) and *⏱ 1.71M XP/day*
    over all the time; a job that earns as much as your best gold job, or more, says *⏱ beats Foraging's gold* and
    ranks first. *Upgrades that pay back* count an XP at what it costs you this way, on the best job you could keep at
    with everything bought (⚡ Quick wins too): one costly item in your inventory can top the list, but is soon used up.
  - **Enhancing:** enhance an item towards a target +level again and again. A failure drops it back to +0, so the
    item is bought once per success while every attempt costs its enhancing materials; at the target the +level is
    sold and a new item bought. **Protection:** for every target each *protect from* +level (+2 and up) is tried
    too – a failure there drops one level and uses up one protection item, the cheapest of a copy of the item, a
    Mirror of Protection and the item's own protection items – and the one that suits the focus is used (the row
    says *protect from +N*, the detail how many protections a +level takes, 🛒 buys them). The expected attempts,
    XP and protections are solved exactly (checked against a Markov solve), Blessed Tea included. One row per item, at the target (+1 … +20) that suits the focus –
    *🎚 Targets* lists them all with attempts, gold and XP a day. Success = the game's rate for the +level × (1 + 0.05%
    per level above the item, or −50% × (1 − level / item level) below it, + the tool's and the Observatory's success);
    12 s / (1 + speed, +1% per level above the item); XP 1.4 × (1 + +level) × (10 + item level) × wisdom, a tenth on a
    failure; Blessed Tea's double steps; Enhancing Essence ((100 + item level) / 1000) and Artisan's Crates on every
    attempt (checked against the game's Enhancing window). The attempts per target come from a closed formula (the same as a Markov
    solve). The +level sells at the lowest ask, never above its usual ask at that level (from the price history), or
    at the bid (*Sell at*) – a listing only counts when a buyer at that +level, its usual ask or its sales back it, so
    a lone listing nobody buys from is ignored; otherwise the nearest lower +level's bid is a floor. The market takes
    only so many a day (its sales, once collected): the rest is valued at the floor. An item you
    have at +0 is used first, valued at its bid. Within your coins as with crafting (*Plan*): the item and the planned
    hours of materials and teas may take the share of your coins that the item's market allows; a row whose item you
    can't afford fades and goes last, one your coins carry only part of the hours ranks by that part. **▶ Enhance to +N** opens Enhancing with the item from your inventory in the slot
    and the target set (without it, the page opens and says to buy it first); **🛒 Materials** adds what the planned
    hours use. **🧪 Decompose instead of selling:** at every target the +level is also decomposed (Alchemy, with the
    teas in your Alchemy slots: its odds, coins, catalyst, the materials and the Enhancing Essence a +level gives);
    when that gives more for the item than selling it and suits the focus better, the row says *→ +N 🧪 decompose*
    and its gold and XP are per day of both skills – the hours split between enhancing and decomposing (the Alchemy
    XP is named, not counted). A job that decomposes only a few is marked ⚠: each is one roll. With some of the
    +target in your inventory the row says *🧪 N × +6 in your inventory to decompose* and **🧪 Decompose N × +6**
    opens Alchemy's Decompose tab with all of them (counted again on the click) and the catalyst the row counts on; you
    start it in the game. Its 🛒 Materials then plans the attempts the enhancing share of the hours allows, and adds
    that catalyst for the +levels they make.
    **🔁 Loop N:** the game stops an enhancing job when its item reaches the target, so each item is a job of its
    own – and they can be queued one after another from the +0 stack. 🔁 takes the N you hold at +0, opens the first
    in Enhancing (target and protection set) and shows a small panel: click the game's *Add to queue* again for each
    while the window stays open (outlined); the panel counts the jobs the game confirms (*2/10 queued*), ▶ Next opens
    the window again (after a full queue, say). When all are done it offers **🧪 Decompose N × +6** (Alchemy, the +target
    and the catalyst); once that is queued, **🛒 N more** adds the next round (the items, their materials and
    protections over the attempts one takes, the catalyst) to the 🛒 cart, less what you have, and **🔁 Again**
    starts over. The panel opens nothing by itself, and is kept in the browser per character over a reload.
    **➖** shrinks it to a floating 🧪 icon (only there while a loop runs, dragged anywhere like 🧭) so it doesn't
    cover the game's queue: it shows the progress (*4/14*, then *+6*), gets a red dot when the +target waits to be
    decomposed, and a tap opens the panel again.
  - **Alchemy:** every coinify, decompose and transmute of an item on the market, bought at the ask. Success = base
    (70%, 60%, the item's transmute rate) × (1 + catalyst + Catalytic Tea + 0.9 / item level per level below the item);
    20 s / (1 + speed) with efficiency +1% per level above the item; the bulk size (10 essences at once), the coins it
    costs (decompose 5 × (10 + item level), transmute max(50, sell price / 5)), XP 1.0 / 1.4 / 1.6 × (10 + item level),
    a tenth on a failure, Alchemy Essence ((100 + item level) / 1800) and Artisan's Crates. The catalyst (none, the
    action's own or Prime) that suits the focus is picked; it is used up only on a success, so the count is binomial and
    the average runs short in half of all jobs: 🛒 Materials and *How many* buy enough for 90% of jobs (2,265 Jade coinified
    at 80.5%: 1,847 rather than 1,824), while the batch counts the average used (the rest is kept for the next job). A transmute that gives the
    item back saves buying one. *Plan*, the market's rating and *How many* work as for crafting; **▶ Coinify N**
    (Decompose, Transmute) opens that tab with the item from your inventory and the count filled in.
    **⛓ Chains:** what an action gives may be worth more processed further than sold (Pearl → … → Sunstone → Star
    Fragments or a Philosopher's Stone; catalysts transmuted up to a Prime Catalyst). For every item its outputs lead
    to (up to six steps on), the row tries selling it and coinifying, decomposing or transmuting it again with its
    teas, and keeps a further step only when it gives more than selling, counting its hours at the chain's own gold an
    hour (solved until the choices settle; an hour is never counted below 0, so a chain that loses gold doesn't spend
    time just to lose less). When the chain suits the focus better, the row is ranked by it: gold and XP per day of
    the whole chain, *⛓ then Transmute Sunstone, …* under its name, and *⛓ Further* lists each step an hour, what is
    sold, the gold and XP against selling it all, and what continuing each item costs a point of XP against selling
    it (c/XP). The further steps' coins and catalysts are inputs of the row (*⛓ for the further steps* in *Each
    action uses*), so *How many*, its coins in and 🛒 Materials cover the whole chain. Levelling at a price: the chain
    is also worked out with an XP worth 3, 10, 30 and 100 coins (a step that loses a little gold but gives XP counts
    then), and the skill's focus picks among them. *How many* plans it for the chain's hours.
    **Items that transmute alike are one row:** the ten level-20 ability books (or a tier of charms, essences,
    gems …) have the same odds, coins and drop table, so any of them is as good to put in – *Transmute Cleave & 9
    alike* is worked out with the cheapest one's ask and buys from the cheapest asks of all of them: the order books
    of the members you have read (🔍 Read order books goes through the ones cheap enough) are one, bought up while the
    last action keeps its margin, and what you have of any member counts. *To buy* says how many of each – *180 Cleave,
    120 Impale – a Buy Listing of each at 1,050* – one price for all, the last ask taken: a Buy Listing at it buys
    the cheaper asks at theirs ("less if better offers exist") and leaves the rest as a buy order. 🛒 Materials puts
    each book in the 🛒 cart with that price, and a Buy Listing window gets both filled in (you tap Post); ⛓ Run
    chain transmutes every book bought or held.
    **⛓ Run chain** (▶ is then the row's own action alone) opens a small panel that keeps the action queue filled
    with the chain: every item of it is a job without a count (∞) – it runs until that item is used up, the ones the
    chain makes meanwhile and the ones you had before it too, and the next job takes over. **▶ Transmute Heal ∞ (12)**
    opens Alchemy with the item you have most of (its job runs longest), its catalyst and ∞; you tap the game's *Add
    to queue*. Since every book of the chain you have is used, the panel counts the catalysts they take to the end of
    the chain (enough for 9 batches in 10) against what you have – red with **🛒 N** when short – and 🛒 Materials on
    the row adds those for the books you already have too. An item the chain hasn't made yet shows up
    a minute or so in. Your endless job (Asteroid Belt foraging, …; the last job without a count when the chain
    starts, or the first queued later) is the reserve: a slot is kept for it, **▶ Asteroid Belt ∞** puts it back when
    it's gone, and since the game adds a job at the end, **⇅ Put Asteroid Belt last** moves it behind the chain's jobs
    (when it runs first, **⇅ Start Flame Arrow before Asteroid Belt**) – one move a tap, sent in that tap. The queue's
    size is the game's (the running job counts). When ▶ has opened the game's window the panel steps aside to its ⛓ icon (on a phone it covered the item slot) and comes back once the job is queued. The panel shrinks to a ⛓ icon (➖) with the chain's jobs in the
    queue and a red dot when there is something to do; when the chain has run dry it lists what to sell (🏪). What is
    left when you end it (✕) stays in the inventory for the next batch.
    **Enhanced items:** equipment you have, or can buy, at +1 and up is decomposed as a row of its own (*Decompose
    Cheese Sword +5*): the same materials, plus round(2 × (0.5 + 0.1 × 1.05^item level) × 2^+level) Enhancing Essence
    on a success (the game client's formula). One for sale is bought at its ask at that +level – until you have opened it on the
    market (🏪 opens that +level), only one is counted as listed, so a lone cheap listing doesn't top the list; one
    only you have counts at what it would sell for, and a job decomposes no more than you have. With fewer than 10 in a job the row
    is marked ⚠ – each is one roll, and a failure loses the item.
    When a ▶ button can't get there, or breaks on the way, the panel comes back scrolled to a notice that lists
    what each step found (the item in your inventory, the game's handler, the menu link, the window, the tab) or
    the error; **📋 Copy** copies it with the script's version and your browser, to paste into a chat. When the game's
    handlers can't be found it also says where the script runs (the userscript manager and its sandbox), and it
    looks for the game's React from the page's side too (the page's document, or a sandbox's wrappedJSObject).
    Current game builds keep React only on `#root._reactRootContainer`: the game's handlers and the Enhancing and
    Alchemy windows are found by walking React's tree from there.
    ▶ also puts in the catalyst an Alchemy row counts on, and the protection item and *protect from* +level of an
    Enhancing row, when you have them at +0 (their slots are found by the window's method names, and checked after);
    what it couldn't put in is said when you come back to the panel.
  - Only the 40 items that do best without teas in gold, in XP and in XP per coin (and those you have) are tried with
    every tea setup, so the list stays quick.
  - **Upgrades that pay back** work here too: enhancers and alembics, the skill's clothes, charms, capes, jewellery
    (rare and essence find), pouches and the Observatory or Laboratory one level up, measured on the top row of the
    list – its target (Enhancing) or catalyst (Alchemy) picked again with the upgrade. These skills mostly cost gold,
    so the XP an upgrade adds counts at the top row's coins per XP – what that XP would cost you otherwise – and a
    charm that only adds XP pays back too: payback = cost after resale ÷ (extra gold + extra XP × coins per XP) a
    day. When the top row earns gold, only the gold counts. Enhancing's success from the tool and the Observatory
    is counted.
- **Teas, coffee and food in the action window** – when you open an action in the game, a box above the *Start*
  button says which teas to have in the skill's slots for it – one line when yours are right (*🍵 ✓ Best teas ·
  Wisdom 149 · Efficiency 264*, yellow under a day's worth, 🛒 when some are short), a line each only for a tea to
  put in (➕) or take out (➖); what it rests on (the job, your focus, what each tea adds, the slots) shows on a tap
  (phone) or hover. With a count in the
  window's box (yours, or the one MWITools fills in from a task) it lists the **materials and teas for that many**
  instead – counted with the advised teas, not the ones in your slots now, so it doesn't matter whether you change
  the teas before or after – with what you have and what to buy, and 🛒 puts it all in the 🛒 cart. Artisan
  saves materials at random: the count covers its bad luck 999 times in 1000 (never above the full recipe), small
  jobs too. As the game does it: an action asks for the reduced count (its window shows "/ 12.6" of 14) and uses it
  rounded up or down at random, so 12.6 is 12 or 13 and a whole one (30 → 27) is exact. What you hold that the queue still needs – the materials and teas of the jobs with a count, enhancing
  costs, alchemy items – is held back first (a job of the same skill counted with the smaller Artisan saving of
  your teas and the advised ones); a queued job without a count is named, as it can't be held back. For a combat zone it
  shows the drinks and food from the latest advice for that zone – the ⚔ plan's (when it fights there) or your latest
  *Analyze upgrades*, whichever came last, named at the top (kept per zone, also after a reload) – and buys what you
  lack for a day. With a combat loadout picked in the window it compares that loadout's drinks and food (the fight
  puts it on) instead of your slots now. The box is kept short so the window's enemies stay in view: one line (✓, or
  *Change your slots* / *Change the Magic loadout* with how many run out within a day), a line only for each drink or
  food to put in or take out, and one row with a *⏱ Fights for…* picker (0.5 … 12 h) that fills in the *Fight* count
  for that many hours at the pace the analysis simulated, and the 🛒 that buys for those hours (else a day). The
  source, its age and every item with what you have and use a day are in the first line's title (a tap on a phone).
  The picker shows only when the window's difficulty is the tier that was analysed.
- **Enhancing plan under the Enhancing window** – for the item in the slot, enhanced to use rather than to level
  the skill: press **🎲 Simulate** (it says *Simulating…* first – it can take a few seconds) and every target from
  the +level the item has to +20 gets a row with what it **typically** costs (half the time less: the median), what
  it costs with **bad luck** (9 times in 10 less) and the typical time. Thousands of tries are simulated with the
  window's odds – your Enhancing level, tool, Observatory and the teas in your Enhancing slots, Blessed Tea's double
  steps included; the line on top shows the success per +level and an attempt's seconds and cost to compare with the
  game. **Protection** 🛡 is the one that costs the least on average – the cheapest of a copy, a Mirror of Protection
  and the item's own – from the +level where it starts to pay (or none, with what it saves against going without).
  Everything is priced at the ask, also what you already have. Tap a row for the materials, protections, teas and
  coins it typically takes (and with bad luck) against what you have – *short* or *to spare* – with **▶ Set +N**
  (the target, and the protection from +N when you have one) and 🛒 for what's short. *With your coins and what
  you have* names the highest target your coins carry typically and with bad luck (that row is green, the ones past
  it dim). Targets that take more than 100,000 attempts on average show only the average (≈). The plan is kept for
  the item; when prices, your teas or your Enhancing change, it says so and offers to simulate again. Whether a +level
  is worth it in combat is the Labyrinth tab's *Build a loadout* (it tests +levels you enhance yourself).
- **Better tools on the Equipment page** – one line under the equipment (*⬆ 3 better tools · +5.8M/day*), placed
  after the game's slots, never among them; tap it for the list. It names only the tools worth it: where your skill
  level now allows a higher tier than the tool you wear (or an empty slot) and it makes more gold or XP a day on what
  you'd make (the top of the skill's Skilling list), or a better one already in your inventory (equip it). Each with
  its price, the gain a day and when it pays back (counting a resale at the bid), a 🛒 button each and one for all.
  The line stays open or shut as you left it; ✕ hides it until another tool turns up.
- **The Task Board** (Tasks → Task Board) – under each task one line says what it takes and whether it pays back;
  tap it for the rest; 🛒 with what the missing materials cost sits on the line itself. A gathering or production task: *⏱ time left · Cost … · Net …* – the time from your level,
  buffs and the teas in the skill's slots (and the task badge in the skill's loadout: its task speed multiplies the rest, as the game does), the materials and teas at the ask, the net with what you make sold as the
  Skilling tab sells it (after the market's 4%) and the reward's coins, green or red, and in brackets with the task
  tokens too, each worth the best coins a token brings in the Task Shop. Tapped: the actions, sales, reward and net an
  hour, every material (and how many you have), drink and product. The 🛒 buys as the action window does: a margin
  for Artisan's luck (covered 999 times in 1000, never above the full recipe), the teas in the skill's slots, and
  what other jobs in the queue still need held back from the inventory (the task's own job is the task).
  A *Defeat …* task is checked by itself (one at a time, when the advisor runs nothing else; the switch *⚔ Check
  fights automatically* above the list turns that off, and **⚔ Check my loadouts** then does it on a tap): it simulates each combat loadout (and what you wear) in every zone and tier
  up to *Max tier* the monster lives in (fast accuracy; the task badge in each loadout adds its task damage against that monster, not the others in the zone) and sums it up in one line – ⚔ the best loadout, the time, the
  share of fights won when under 100% and the coins with the loot. Best is on time and coins alone: the coins it leaves less its hours at your best
  skilling's gold (as in 🔨 Make); deaths count only through the time they cost. ❌ *Reroll* only when no loadout kills it – with every loadout a tap away. The
  check is kept in the browser while the task lasts; a reroll (the game keeps the task, with a new monster) or another badge is checked anew.
- **Tea slots on a skill page** – the first job in your queue for that skill decides which teas are right (the same
  ones the action window suggests: the Skilling tab's best setup with your focus, or the teas you have when nothing
  scores better). On the Enhancing and Alchemy pages it is the item in that job, and for Enhancing the target set
  for it; the Enhancing and Alchemy windows get the same tea box, for the item in the slot (and the target or tab). A slot with a wrong tea, or an empty one while a right tea is missing, glows red. Tap it and in the
  game's tea picker the right teas glow green ("Remove" does when a wrong tea has nothing to replace it). Right teas
  you don't have are named in the picker, and those that last less than a day with the time left; **🛒 1 d of teas** tops
  all of them up to a day in the 🛒 cart. **🛒 More…** is always there and tops them up to 2, 3, 5 or 7 days:
  only what is missing for that long goes in the cart, so a tea you have plenty of is not bought (✓: enough of all of them).
  With no job for the skill in the queue, the job you last opened in an action window (in the last half hour)
  decides – so you can set the teas for a job before you queue it; else nothing shows.
- **Food and drink slots on the combat page** – the same marks for combat: right is what your latest *Analyze
  upgrades* picked for the zone you fight in (or the zone you analysed last). A slot with food or a drink it doesn't
  use, or an empty one while something is missing, glows red; in the game's picker the right ones glow green, and
  those you don't have or that last less than a day are named, with the same 🛒 buttons, at the pace of the analysis.
- **🧭 What a spell does (the game's ability tooltip)** – one line under the tooltip's *Effect*: what the ability heals
  or hits for per cast on average, and a small line with the setup it is reckoned for and its magic damage
  (*≈ 112 HP a cast (38–186)* · *Healer · Magic dmg 268*). The setup is the loadout the Loadouts panel shows, else
  what you wear, with its drinks on (drink concentration in), house, achievements and community buffs, as the
  simulator builds it. A heal rolls evenly between amplify × (1 + flat) and amplify × (ratio × magic max damage +
  flat): it never misses or crits, and HP over the target's max is lost. Damage is reckoned against the fight in your
  action queue – each monster's chance to be hit (accuracy^1.4 against evasion^1.4), crits, its armour or resistance
  and damage over time, averaged by how often each is met (the boss one fight in ten), per monster on a hover; with
  no fight queued, before the enemy's defence. Worked out in a simulation worker for every ability you know at once.
- **Loadout for your next fight (the game's Loadouts panel)** – when a fight is in your action queue (running or
  waiting behind other jobs), the Loadouts panel gets a box for the loadout that fight uses: the one the queued
  fight names, else your default combat loadout. With another loadout open – known by the name the panel shows; one
  without abilities and food (*All Skills*) counts as another – the box says which one to open; when the fight's
  loadout is the ⚔ combat plan's, it says so, and with that loadout open the box is the plan's (below), not a
  simulation of its own. The box reads only the Loadouts panel (the box around *Equip Loadout* that holds *View All
  Loadouts*), never the combat window's own abilities and consumables beside it. With
  that loadout open it simulates it in the queued zone and tier by itself – abilities you know (no books to buy),
  their order, drinks and food, a round at a time: each round puts in what is sure to help and the next starts from
  there, at most 3 rounds, with the Upgrades tab's focus, always at the *Fast* accuracy.
  To keep a full loadout quick, a round first measures the loadout without each of its abilities (the special's
  too), drinks and food – each of those is also a change it can advise: take it out – and then tries new ones in an empty slot, in place of one of their kind, or in place of the weakest; drinks that
  only raise another style's level (Magic Coffee with a bow and no magic abilities) are left out. It lists what to keep
  (✓), put in (➕) and take out (➖), the casting order when it changes, and the gain in XP and profit a day over the
  loadout as it is; slots in the panel the advice takes out glow red, and abilities it moves to another slot amber.
  Abilities are checked slot by slot from the left (the casting order), empty slots counted (an ability after an empty
  slot 3 is in slot 4), for the ⚔ plan's and the Labyrinth build's loadout too – as the ⚔ checklist counts them:
  green only in the slot advised, amber when the ability is advised for another slot, an empty slot the advice fills
  glowing green. Tap a slot and in the game's picker what the
  advice puts in glows green (for an amber or red slot, the ability that belongs in that slot) – or *Remove*, when the slot tapped is red and nothing it wants is in the list (the same
  for the ⚔ plan's and the Labyrinth build's loadout). **🛒 8 h** and **🛒 24 h** top every advised
  drink and food up to that many hours in the 🛒 cart, at the pace the simulation used them, less what you
  have. The advice is kept in the browser until the loadout's gear, abilities, drinks or food, the zone or the
  focus change (once you've saved the advised loadout it says ✓ without simulating again); *↻ Simulate again*
  works it out anew. Nothing is changed in the game: you set the slots and save the loadout.
  - **🩹 Trial** – a third choice beside them, for the loadout picked as *Your loadout* in the 🩹 Trial healer tab (and
    chosen from the start, unless the loadout is the ⚔ plan's or the next fight's too): the tab's newest advice for it –
    ability slots green, amber (in another slot) or red, the ability for the slot you tap glowing in the game's picker,
    what to put in, the order, the triggers (▶ Fill in) and gear – against the loadout as it is now, so it turns green as you change it.
  - **⚔ Fights or 🌀 Labyrinth** – at the top of the box, for every combat loadout open in the panel (with a fight
    queued or not): what the loadout is built for, kept in the browser per loadout. *⚔ Fights* is all of the above
    (the ⚔ plan's loadout, else the next fight simulated). *🌀 Labyrinth* shows the Pi's Labyrinth build for
    it instead – the abilities to put in and take out (slots green, amber or red), their order, the triggers to set (the
    trigger window's ▶ Fill in fills in the build's), the gear to wear and 🛒 for what to buy – compared with the
    loadout as it is now, so it turns green as you change it; drinks and food aren't used there (only the crates).
    The Pi builds every loadout marked 🌀, whatever room types the check picks it for; the box says which
    those are, to set in the game's Labyrinth automation. A loadout marked 🌀 is *the* Labyrinth loadout of its attack
    style: another loadout of that style the check picks isn't built (mark the old one ⚔ Fights and only the new one is
    worked out). A loadout the Pi hasn't built yet (one just made) shows the build of a loadout of its style – the one
    wearing most of the same gear – said to be borrowed, with ▶ to build it on the Pi now. A loadout that is also the
    ⚔ plan's is said to be: the plan and the Labyrinth want other abilities and triggers, so a loadout of its own for
    the Labyrinth saves switching back and forth. A Labyrinth-type loadout is always for the Labyrinth.
- **📈 Plan (N days ahead, worked out on your Pi)** – which order of 8-hour skilling jobs leaves your character
  worth the most in 30 days (7 to 90): keep to what earns most now (say Tailoring), or first level another skill
  towards a job or a tool that unlocks soon. **Skill** keeps the plan to one skill (All skills, or say Foraging): only
  its jobs, tools, clothes and house room are weighed, its detours train that skill, and the other skills' levels
  stay as they are – the best way to earn within a style you want to keep to. The browser sends your character (levels, XP, buffs, teas, tools,
  clothes, coins) to your Pi at most every 30 minutes, and after a game patch the part of the game's data the plan
  needs (under 1 MB); the Pi works the plan out every 4 hours from the newest snapshot and prices (10 minutes after
  the first snapshot or a game patch), in a process of its own at the lowest priority (nice 19, given back when done), and the tab reads it with every
  sync.
  **▶ Plan now** sends your character and has it worked out at once (about two minutes for 90 days on a Pi 4). The model:
  - Time goes in **8-hour blocks**: one job, and at most one more queued behind it when coins or materials cut the
    first short – no job under an hour. Each block runs the job that earns the most, or, while a plan trains a
    skill towards a level, that skill's job with the most gold (*earning in it*) or the fastest XP.
  - **Usual prices, not today's**: the week's median ask to buy materials and teas and to list at (never above 1.5×
    the usual bid), the median bid as the floor – from the Pi's own history. The plans shown first are also run
    with **cautious prices** (buying at the week's upper quartile, listing at its lower); when another plan does
    best then, the tab says the choice is close.
  - **The market takes only so much**: of each product 50% of what sells a day; the rest waits in stock and sells
    first in later blocks (a job is chosen by what sells in its block, so stock doesn't pile up). The same share
    caps what you can buy of a material in a block. Coins pay for a block's materials and teas when it starts.
    Jobs are ranked by the gold an hour the market leaves of them, so gear worth a fortune on paper that sells a
    few a day doesn't push a job that earns out of the ones tried.
  - **Levels and tools**: XP becomes levels as the game's table gives them, and with them new jobs and tools. A
    better tool for the skill being worked is bought when its extra gold over the days left (on a detour: until it
    ends; within the market's limits) pays for it, less what it sells for again (the old one is sold at the bid; one in your inventory is put
    on for nothing); it may take at most half your coins unless a block of the job's materials is still paid for.
    Of every tier your level allows, at +0 or at any **+level the market has had asks for this week** (bought at
    its usual ask), the one that pays the most – a Holy Hatchet +10 may beat a Celestial at +0. A tool is counted
    only until the skill reaches the next tier when that tier is for sale at the same +level or higher (it is
    replaced then), so nothing is bought hours before a better tier unlocks. Enhancing it yourself isn't weighed.
  - **Clothes, jewellery, charms and capes**: each skill is worked in a **loadout of its own** – of each slot, what
    you own (worn or in the inventory, at its +level) that earns the most on the skill's best job; you switch
    loadouts in the game as the plan switches skill. A piece for the skill being worked is bought the same way as a
    tool (at +0 or a +level for sale, when its extra gold within the market's limits over the days left pays for
    it, less what it sells for again); what it replaces is kept, since another skill may wear it, but a lower level
    of the same piece is sold. The pouch (it sets the drink slots) and task badges stay as they are.
  - **House**: the skill being worked gets its house room (Log Shed, Sewing Parlor …) a level up when the extra gold
    over the days left pays for the coins and materials of that level – bought at the usual ask, and no more of a
    material than the market's share of a week's sales. A room can't be sold again, so it isn't in the worth;
    its gold after the plan counts through the score.
  - **Worth** = coins + tools and clothes at the bid for their +level (with nobody buying that level, the nearest
    lower one's) + stock (at the bid for up to a day of sales, the shop price for the rest).
    Levels and rooms can't be sold, so the **score** adds *Levels worth* days (7 by default) of the gold a day the character
    earns at the end – otherwise a plan would never train near its end.
  - **Community buffs** (gathering quantity, production efficiency, XP) are counted as they are now, but last only
    as long as players keep buying them: the plans shown first are also run **without them** – the tab says what the
    best plan would gain then, and when another plan would do best, that the plan leans on them.
  - **Plans compared – a search over detours**: a plan is up to three *detours* (a skill to a level where a job, a
    tool or clothes unlock, or a multiple of 5 – earning in it or at its fastest XP) and then one skill earned in
    to the end. Each skill is first simulated on its own to the end, earning and training (and, for the best final
    skills, with another skill's level reached that unlocks clothes for them – Collector's Boots want Woodcutting
    60 for Foraging); the worth, XP and level after every block of those runs then value any detour (from where
    its XP stands to where it reaches its level) and any final stretch by looking them up – dynamic programming
    over the detours, a beam of 250 per depth, some 600,000 plans in a few seconds. Coins, the market's limits
    shared between skills and clothes bought in one skill worn in another aren't in the lookups, so the best few
    dozen proposals (each also without its detours in the final skill, the best also ending in *earning the most
    every block*) are simulated as they are, with earning the most every block and keeping to each skill
    (*Only Tailoring*). A tool, piece of clothing or room bought on a detour pays back only until the detour ends.
    Of plans within 0.25% of the best score, the one with the fewest phases is shown as the best.
  - **Purchases weighed, not just greedy**: tools, clothes and rooms are first bought as above – what pays the most
    at that moment. Then, in the plans within 3% of the best (ten at most, each also with *Only* its final skill),
    every purchase is weighed against what could take its place: the next two best, buying nothing then, saving up
    (nothing else bought, for up to three days) for one of the two dearer pieces that pay more, or never buying it –
    each by running the rest of the plan from that block, the best kept, in two passes. So a plan is never worse
    than buying greedily, and a detour no longer wins only because its blocks happen to shift what greedy buying
    picks (Holy Shears +8 kept to the end against +7 and soon +10). The cautious run and the run without community
    buffs make the same purchases where they can.
  The tab shows the best plan with **the next 8 hours** (jobs, hours, about how many actions, teas, the clothes to
  wear, a tool, a piece of clothing or a house room to buy, build or put on), how it compares with keeping to what earns now and with earning the most every block, and every plan
  shown step by step: from which day to which each job runs, its gold, XP and loadout, tools, clothes (with their +level) and house rooms bought, levels and room levels reached and the
  worth day by day. A plan you haven't seen puts a **blue dot** on the 🧭 button (the red one is the Market tab's);
  opening the tab clears it. Gathering and production only (no Enhancing or Alchemy; combat has its own ⚔ Plan); materials are
  bought, not gathered yourself; prices stay as they are now for the whole plan. Needs a Pi with `MWIA_ORDERS=1` ([pi/README.md](pi/README.md)).
- **⚔ Plan (N days of combat, worked out on your Pi)** – the 📈 plan's counterpart for combat, but not for gold: the
  levels your chosen style trains (*Style*: magic, ranged or melee – with melee you can keep to stab, slash or smash –
  its own skill and the attack, defense, stamina and intelligence the game gives XP with it) in 7 to 90 days, with
  the coins above *Keep* (5M by default) and what skilling earns spent on getting there faster. Worked out every night
  after the Labyrinth's run (at the Pi's lowest priority, one heavy job at a time, about an hour), or now with ▶; a
  changed setting starts a run once the settings have stood still for 2 minutes (each change waits again, so you can
  set several in a row – the tab says when it starts), a run still going with older settings is then stopped and
  started over, and ▶ stops it and starts over at once; the loadouts go with the Labyrinth's requests, the coins and skilling's gold a day come from the 📈 plan.
  - Time goes in 8-hour blocks of combat (a zone and tier, the loadout of the moment) or skilling (the 📈 plan's job
    of that day, for its gold – skilling levels count for nothing here). About ten times in a plan the character is
    looked at again at its levels then: the zones near the best (every zone and tier the first time) and every
    upgrade one at a time in the best one, as Upgrades does – gear at +0 or a +level for sale, ability books and
    levels, drinks, food, combat house rooms, the ability order (after the first look, only what helped before or
    wasn't tried yet – newly unlocked or affordable). Charms only with *Charms* ticked (they put the XP into one
    skill), dungeons not at all.
  - How many blocks of skilling to put in first is chosen by the levels each choice gives by the end – fewer combat
    blocks against a faster rate – plus 7 days of the rate at the end; the purchases its coins reach are bought
    best levels a coin first, put on, the zones looked at again and the fight run at the rate measured. Coins never
    go below *Keep*. Combat's own loot and costs come and go with it.
  - Each choice's purchases are judged by the rate **measured with all of them on**, not their gains added up
    (they overlap – faster kills run into the spawns). The sum seldom falls short of the measure, so it bounds it:
    the choices are measured best sum first until a measured one beats every sum left – one or two simulations a
    look, and a list two choices share is measured once (the one bought is measured again for the fight, from the
    cache).
  - **Fight first**: when the coins above *Keep* buy something now, skilling waits for the next look unless what
    skilling first buys gives more than twice what you can buy now, or starting it a look later would cost over 1%
    of the plan. When you skill hardly matters, when you start fighting does – with 150M and weak gear the plan buys
    what fits and fights; skilling comes when the next purchase needs it.
  - A purchase has to be worth it, so the plan doesn't swing on small gains from one night to the next: a coin is
    worth the skilling it spares (a purchase must give more levels than fighting for the time its price takes to
    earn), anything bought must give at least 1% faster levels on its own – a swap whose old piece sells for more
    than the new one costs too – and gear that takes off a piece you wear 2%; what the old piece fetches counts at
    80% of the bid after tax in the decision (the bid may be gone, a +N sells slowly), at the whole bid in the coins.
  - The triggers and the ability order are tuned for the first fight only (the *Abilities & triggers* analysis on
    the loadout it will have); the next night tunes the next one.
  - The tab shows what the plan reaches against fighting as you are (nothing bought), the skilling it puts in and
    what skilling would have earned in the combat time, every phase, and **what to do now as a checklist that turns
    green as the game shows it done**: ① buy (each piece, book, house room and the drinks and food for the phase, at
    most 72 h, against what you hold; 🛒 puts everything missing in the 🛒 cart), ② the loadout (*Loadout*: the
    game loadout the plan builds in, by default the first whose weapon fits the style – every gear slot, ability in
    order, drink and food against what that loadout holds), ③ the triggers of each ability and food, ④ the fight
    queued. Red is what still differs. Each row a change makes starts with what that change gives on its own
    (+3.4% = 3.4% faster levels than without it, measured against the same loadout, so they add up only roughly):
    a purchase, gear or ability it puts in or takes out (the special slot too), drink or food, trigger, and an
    ability out of place the order's gain –
    to see how much each matters. Plans from before v0.106.0 have it on purchases and gear only.
  - In the game the same plan lights up: the Loadouts panel showing the plan's loadout marks its abilities, drinks
    and food green (as planned) or red (take it out) and lists what to put in, wear and set the triggers of – without
    simulating anything in the browser; tap a slot and the game's picker shows the plan's choice in green (*Remove*
    for a red slot the plan leaves empty); the trigger window's ▶ Fill in fills in the plan's triggers; the combat page's
    drink and food slots glow as for the last Upgrades analysis.
- **🔍 Group finder (in the game's Find Party tab)** – a box above the game's own party list. Only 15 combat zones
  take a party (11 zones of up to 3 with tiers 0–5, the 4 dungeons of up to 5 with tiers 0–2), and the game sends the
  parties of one zone and tier at a time, so the box helps you pick where to look:
  - **Where a party gives you the most**: in a party the game gives each monster's XP and drops to one member at
    a time with equal chance, and as many monsters come as alone – so a party pays where it lets you fight what
    you can't alone, mostly a higher tier. The ⚔ plan's first look of the night simulates every group zone and tier
    with a duo and a trio of copies of you (same gear, abilities, triggers; `partySize` in sim-core.js) as well as
    every zone alone; the box ranks the group zones and tiers by your share at the better size, shows your best
    zone alone to beat (green where a party gives more), and each button's tooltip has the duo, trio and solo
    numbers (levels a day, XP, loot and deaths an hour). Before the plan has done that, the zones you do best in
    alone and the tier above (↑) are shown instead. The game also gives less to a member who is more than 20% and
    at least 10 levels below the party's highest combat level – the copies of you never are.
  - **Your fights**: each finished fight in the game's Loot & XP Log is kept – zone, tier, time, XP and drops –
    with the party it was fought in (from the game's party messages: a party fight when the party was fighting for
    at least half of it), sent to the Pi (`POST/GET /fights`, `data/fights/<character>.jsonl`) and shown under the
    box with XP and loot a day next to what the simulation said for that zone, tier and party size.
  - **All group zones**: every zone and tier as a button.
  - A button shows that zone's parties: **one tap, one request** – the game's own zone and tier pickers are told
    the zone (or, with another tab open, the game's own "go to Find Party"); a second tap within 5 s sends nothing,
    as the game's Refresh waits too. Nothing is joined or sent on its own.
  - In the list: a party with an empty slot your combat level fits (the game's own formula, the same it checks the
    slots with) is outlined green with the slot's role (Damage, Support, Tank, Any role), the slot too; the rest are
    dimmed. Each zone's button shows what was seen there last (✓n parties with room for you, – none), kept 12 h.
- **📊 Progress** – how your levels and what you own have grown: a point an hour while the game is open (the
  first about 20 seconds after it loads). What you own is valued at the usual best bid: the median of the week's
  bids in the price history (the Pi's hours, merged into the browser's; the bid now where there is none; a +level
  nobody bids on takes +0's; the vendor's price where that is more), so an expensive +N item whose bid is gone for
  a few hours no longer drops out and drags the line down: coins, the inventory, what you wear and what your market orders hold (items not sold, coins not spent,
  what waits to be collected). The tab shows both with their change over 24 h, 7 days, 30 days or all, then:
  - *What you own* as its total, or *Where it came from*: the change since the range's start of items (worn and
    inventory as one – a loadout change only moves value between them), coins and market orders beside the total's.
    The legend gives each part now and its change; a tap leaves a part out. *Hide price gaps* (on) leaves out
    stretches where the total fell more than 12% and was back inside a day – an item valued far too low while nobody
    bid on it, as in points taken before the usual bid.
  - *Skills*: every skill a line, *Levels gained* (all from 0 at the range's start, so a level-52 and a level-105 skill
    compare) or *Level*, with decimals from the game's XP table; up to five in colour and named at their end in the
    line's colour (at first the five that gained most; the list names them in it too), the rest thin and grey; All, Skilling or Combat. Below, the skills as a list – level
    with a bar to the next, the hours of training to it at the pace of the skill's last job (the XP a day while it was
    trained, not the range's average with the hours spent on other skills), levels gained and XP a day (eight, the rest behind
    a tap); a tap on one puts it on the chart or takes it off (a sixth replaces the first picked).
  - *Level-ups* by day (the last five days, the rest behind a tap).
  - One crosshair: touching or hovering a chart reads that moment on both. What the tab shows (the range, the views,
    the skills picked) follows you to your other devices with your settings. A point is taken only from a tab the game is talking to now (one another device's login cut off, or
  a phone just woken, keeps old levels), and a point with less XP in a skill than one before it is left out. The browser keeps the last two days an hour apart and
  a point a day before that; a linked Pi (`MWIA_ORDERS=1`) keeps them all (every hour for two weeks, then every day)
  for every device, and the tab reads them when it opens.
- **Market** – your own orders and what to sell, one compact two-line row each (name and numbers, then the standing or
  the advice; 🏪/📌 on the right) that fits an iPhone as well as a computer; how it is judged behind a tap.
  - *Your orders*: every open sell and buy order with its standing. ✅ first in line (or sharing the price); a few
    better offers first; ⛔ behind a wall – more than a day of sales comes before yours (from the sales the price
    history saved; until it knows them: at least 20% of what others offer within the tradable range). How much comes first
    is read from the order book, which the game sends when you open the item on the market (🏪), and counts for 6 h;
    without one only the best price is known, and an order is ⛔ when that is more than 10% better than yours. 💤
    marks an order that sold (or bought) nothing for 12 h; a price far below the usual ask (or a bid far above the
    usual bid) is flagged too. Any ⛔ puts a red dot on the 🧭 button. While you have orders the market file is read
    every 10 minutes (when the game is open).
  - *Sell from your inventory*: what is worth selling, by value after the 4% tax: **Sell now** at the bid when
    listing would gain under 5%, else **List** at the lowest ask (never above the week's usual ask, or 1.5× the bid
    without history), with a note when buyers pay well above usual, the price is well below usual, it is more
    than a day of sales, or some are already listed. Gear one of your loadouts wears (the inventory's 🟢 dot), teas, food and drinks in any slot, materials for your queued
    actions (and the item being enhanced and its materials) or a running train, coins, untradable items and what
    you pin with 📌 are never offered; amounts under 10k wait behind *Show all*.
- **The Labyrinth's scrolls** (since v0.172.0) – they last half an hour each, so Skilling, 💎 One-offs, 🔨 Make, 📈 and the
  teas advised are worked out without them; only ⏱ the time of the jobs running and queued counts them.
- **🔮 Talismans and belts** (since v0.171.0) – the talismans in your belt's slots count everywhere: fights, the
  Labyrinth, guild trials, a loadout's own talismans, other players' from the 📚 library. The belt sets the slots and
  raises every modifier (more with its +level); the unique ones (✦ Smite, Overkill, Echo, Shatter, Fortify,
  Consistency; Abundance, Prosperity, Invigoration, Conservation, Epiphany) follow the game guide, and only the
  highest grade of each counts. A better belt is tried among the upgrades once you have a combat talisman, with your
  others in its new slots. *Which modifiers help you?* (Upgrades) simulates each combat modifier on your setup: the
  gain at G1 and G6, and what a new talisman's random modifier gives on average.
- **🏰 Guild trials** – boxes in the game's Guild panel, from the game's own messages:
  - *Trials tab – Where to sign up*: for each skilling trial this week, the guild's points with the sign-ups as they
    are and with you in it (out of the one you are in), the best one marked. A tier needs 40 000 × (1 + 10 % a
    tier) × (1 + 1 % a participant) work (exact so far). A member's chance an action counts is 70 % at their level,
    1 % of it less a level the tier is above them, their Challenge Success added – as in the Labyrinth (80 % before the
    patch of 2026-12-24). Their work a second at full success is level × (1 + efficiency), whole, × (1 + speed) ×
    (1 + double progress) × one scale for every skill but Enhancing: efficiency from the gear, the house room, the
    achievements and the community's production buff; speed from the tool and gear; double progress in the gathering
    skills from gathering quantity (gear, the community's buff, achievements); no teas. From the 📚 library for the
    others (their tools, house and what they wore when logged), from the skilling loadout you signed up with for you.
    Each member's own factor from a past trial's Stats takes what that doesn't explain (clothes not seen). Learned from
    the first two weeks alone it gave 2026-12-27 within 1 % of its points (2 207 against 2 218). The guild's Treasury
    adds 2 % a level to the points. Without gear in
    the library, the median of the level (~27 × (level/102)^1.6). The week's Stats are kept on the device (6 weeks;
    open the trial's Stats once after it ends). Yours is measured live in a trial when you have been in one.
    One more member in a big trial moves its end a little; a small trial gains a lot from a second member.
    **👥 Plan the guild's sign-ups** (on a tap): who of those signed up for a skilling trial should move where for
    the most points in all – their skilling levels from the 📚 library, their pace from a past trial's Stats; one
    move at a time where it adds most, until none adds 2 points; members without levels stay where they are.
  - *While a trial runs* (Trials and In Progress tabs): the tier's progress, when it ends at the pace seen (the last
    2 minutes), your share of the pace, and how far the time left gets (the model scaled to the pace seen).
  - *In the game's exchange window for a credit*, under its description: a field for how many credits you want
    (what the next shrine buff lacks to begin with), the cheapest whole items for that many – items come whole: an
    Advanced Defense Charm gives 1 600 red credits, so 200 red credits are cheaper from 40 Gator Vests; one item, or a
    bulk item and another for the rest – and the buttons: 🛒 puts what you lack in the cart, 🔨 Plan puts what is
    cheaper made in the 🔨 Make tab; the next cheapest items to use instead on a tap.
  - *In the game's window for a shrine buff*, under its costs: what the credits you lack cost (whole items), with 🛒/🔨.
  - *Shop tab – 🏛 Shrine buff planner*, step by step: each buff your guild's shrines allow, − / + to the level you
    aim for (kept, and shared with your other devices through the Pi like the settings); the guild tokens against yours (⚠ when they won't cover it); **1. Credits** – per colour what you have
    of what you need, the items to exchange for the rest (pooled over all the buffs, whole items; what you already
    hold counts at what it sells for, so things bought for the plan stay in it) and whether you hold them (✓ in
    hand / 🛒 buy N / 🔨 make N), with **Exchange ▸** once you do – the game's window for that colour opens with the
    item and the count filled in (its item picker opened, the item tapped, the count typed – Exchange is yours to
    tap; the window filled in the same way whenever it opens with the items in hand, or on ▶ Fill in); one 🛒/🔨 for everything still missing; **2. Buy the levels** – each
    level with **Open ▸**, the buff's window, where you tap Upgrade.
  - *Shop tab – shrine buff tiles*: ≈ coins under each tile your guild's shrine lets you raise – the credits you
    lack for its next level, whole items; its tokens and credits on a tap.
  - *Shop tab – Cheapest credits*: one line a colour, the cheapest item to exchange (coins a credit at the
    ask, or 🔨 made by you when that is cheaper – the 🔨 Make tab's sums: materials and teas, less what else the job
    drops, plus your time at the Skilling list's top job; its 🔨 Make puts the item into that tab, as many as the
    next shrine buff needs; equipment converts at +0) and the best from your inventory (at what selling it brings), and the next level
    of each shrine buff your guild's shrines allow: its tokens and the credits you lack at the cheapest rate.
- **🩹 Trial healer** (tab) – you as the healer of a guild combat trial, every change – gear, heal abilities and
  their books, their order and triggers (party heals by the lowest ally's HP or the party's missing HP; Revive held
  until 1, 2, 3 or 5 are down – it takes the first dead ally, which can't be chosen) – ranked by the **HP you heal**
  into the others in a whole trial (only HP that went in; not per second, which favoured falling sooner: without
  Heal the fight is shorter, so more a second but less healed; how far the party gets – the points – is
  shown, not ranked: a party this far from a tier would make every healer upgrade look worthless). Healing on
  yourself is shown apart and not ranked; the game's trial Stats count it too, so the fit holds your healing with
  it against the Stats (2026-12-20 Jellyfish, 29: 54 HP/s simulated, 52 in the game – 42 into the others alone). Each run is the mean of 4 attempts (one attempt, to the first wipe, swings ±20 %). **Worked out on your Pi only**: with **Auto** on (synced) the Pi works it out again 3 minutes after the healer loadout (or the budget, accuracy or + Tank) last changed, at most every 6 h; when anything else that counts changes – your levels, the party, the trial – at most once a day; **▶ Run on the Pi** sends it at once. The Pi runs it thoroughly (8 attempts a run) and the tab shows the newest – *🥧 12 min ago*, *⏳ 1200/2300* (more on a hold). The copies are fitted to the week's finished trial on their own. A healer's analysis tries only gear and damage abilities of its own style (a mage healer: robes, staves, tomes – no plate, leather, Cleave), and no piece is tried that what you wear (or a piece costing no more) beats or matches in every stat that counts – ~300 changes instead of ~900, about a third of the time. Changes that look like less than +2 % get no extra runs (most of them sit around ±0 and were run up to 18 times), and each change's last gain is kept: one far from helping waits before it is tried again – a day around ±0, up to two weeks at −15 % and worse – so the long tail is spread over a fortnight. Stuns hardly work on a trial boss (tenacity 3000: Entangle's 10 % becomes 0.3 %). The week's trial
  (its monsters scaled to each tier like Labyrinth monsters and to the party's size: +1 % HP, +2 % attack and cast
  speed, +2 haste a member; no food or drinks, +3 % HP/MP regen), the party as signed up (or a size you pick): each
  member from the 📚 library when seen – their own gear, abilities and triggers –, the rest copies of you in a loadout,
  fitted to how the guild's party really did in the week's finished combat trial (damage taken × so it falls as fast,
  damage × so it gets as far; kept and shared through the Pi); **+ Tank** adds one (a 📚 tank or one of your
  loadouts) to see what a tank would do. Checked against 2026-12-13 (Chameleon, 19, unfitted): 0.46–0.78 % of tier 1
  in 62–80 s, healing 0.3–3k, against 0.66 % in 73 s and 2.3k healed.
- **📚 Library of players** – every profile you open in the game (its levels – combat and skilling –, worn gear with +levels, abilities,
  house, achievements) and every trial sign-up's **View Loadout** (that loadout's gear, abilities and triggers) is
  kept per name and sent to the Pi (`POST/GET /allies`: `data/allies/<character>/` – an index of name, class and
  combat level, and a gzipped file a player of ~1–2 kB; up to 5 000), classed by its weapon – magic, ranged, melee –
  and as support (Quick Aid, Rejuvenate or Revive – heals on others – or healing gear), tank (threat: Provoke or Taunt, or gear with threat – the
  bulwarks, Anchorbound plate; Toughness and the like don't make one) or skilling (two or
  more of head, body, legs, feet are skilling gear – a weapon often stays on while skilling; such a profile isn't
  used to fight, its trial loadout is); "📚 Saved: magic · support" shows in the game's window. The newest sighting
  of each part wins (a profile's levels with a trial loadout's gear). A page reads the index; a player's whole
  record is fetched when a trial party needs it. **📚 Log next** over the guild's Members tab (lit while any are
  left: members never logged, then those last seen over 20 days ago) opens the next one's profile – the game's own
  "view profile", one request a tap – and closes the window again once it is kept; a profile that doesn't come
  within 8 s (hidden) is passed over on that page.
- **📼 Guild trial log** – from the page's start, everything the game says about the weekly guild trials is kept
  and sent to the Pi every 15 s (`POST /trials`, `data/trials/<character>/<day>.jsonl`), to build a trial feature on
  later: the guild's part of the character data (the trials, sign-ups, buildings, the signed-up loadouts), the
  skilling pool (every 5 s and on every new tier), each combat tier's start and end with everyone's HP every 5 s (and
  when someone falls), and the stats afterwards. A short line under the Guild panel's Trials text says what it has sent. Kept in memory only: keep the game open while the trials run.
- **Labyrinth** – the Labyrinth's combat rooms, simulated as the game fights them: 1 against 1 with one monster scaled
  to the room level (its stats are built for level 100 and grow in proportion), from full HP and mana, no food or
  drinks – only the coffee and food crate opened on entry (*As chosen in the game*, none, or a tier) – and 2 minutes to
  win. The game's Labyrinth automation can put on a loadout for each room type, so the tab works per room type.
  - **Worked out on your Pi** – with a Pi linked (`MWIA_ORDERS=1`), *Check the rooms*, *What should I
    improve?* and a *Build a loadout* for **each loadout in use** (every loadout the check picks for a room type, in its
    own attack style, from what it wears, with your budget and spending) are worked out there, so the tab shows a
    result at once. With **☑ Auto** (synced) the Pi works it out again 3 minutes after a loadout, crate or setting
    last changed, at most every 6 hours; when only your levels or what you own changed, at most once a day (what you
    happen to wear now is no loadout); after a game patch, and at night once a week for the prices; no other
    nightly run. **▶ Run on the Pi** runs it at once. The page sends your loadouts as they are (gear, abilities,
    levels, buffs; of the inventory only the gear), the crates and the settings when they change (at most every 10
    minutes), and the game's data gzipped once a game patch; at least the *normal* accuracy is used. A build tries only
    gear and damage abilities of its own style (a mage build no plate, leather or Cleave). The Pi keeps the rooms it has
    simulated (the same seeds give the same rooms), so a run after little changed takes minutes, and only a changed
    loadout is simulated again. **A loadout's build is kept** while its gear, abilities, triggers, what you own, the crates and the budget are as they were and it is under a week old – a rise in your combat levels (what most of Auto's runs are for) no longer builds every loadout again, which was ~75 of a run's ~95 minutes; *▶ Run on the Pi* builds all again, and the build says when it was made. The game's data is told apart by a hash without its `currentTimestamp`, so two devices with the same game's data cached on different days no longer look like a game patch (which had every character worked out again). A change to the simulation itself (the engine and its runner – the build hashes them) or a game patch starts afresh, a new version that leaves them alone doesn't (before v0.148.1 every version did, so a night after a release took ~1.5 h again). It uses 3 threads while 500 MB of swap is
    free, else 2. The tab's line is short – *🥧 Mon 04:55 · ☑ Auto · ▶ Run on the Pi*, *⏳ building loadouts 40 %* –
    with the rest on a hold. The Pi's check is used like your own: for the room guide, the
    automation's marks, the skip levels and the map – unless you tap *Check the rooms* here afterwards, which is then
    newer until the Pi's next run. Under *Upgrades for each loadout* every built loadout is shown as *Build a loadout*
    shows one: what to buy or change, with 🛒, and the room levels before and after. Loadouts marked 🌀 Labyrinth in
    the game's Loadouts panel are built too, picked by the check or not (marking one sends the loadouts at once).
  - **Room guide** – one tile per room type: the loadout to put on (✅ / ⚠) or *Shroud or go around* (✖, with the
    best loadout and its win rate), at the floor or room level you pick, and the deepest floor where it is safe.
  - **Check the rooms** – every saved combat (and Labyrinth) loadout, and what you wear now if no loadout matches it,
    against all ten monsters at room levels 5, 10, 20 … 200, then every 2 levels where you go from winning safely to
    hardly ever. Per monster: its attack, what it is weak to as the wiki puts it (the attack styles it hardly dodges
    and the damage types its resistances let through – Cyclops: magic with fire or water, Dryad: ranged, Pyre
    Hunter: slash or smash, Mimic: Thorns / Retaliation) – a compact row each (name, safe and 50% levels; the verdict,
    win time, loadout and your hit; its attack and weakness; 💡 a better ability where one helps) –, the **loadout** that goes furthest against it (set that one
    for the room type in the automation), how that loadout hits it, *Safe up to* (≥ 90% of the rooms won), *50% at*,
    and at a **floor** or **room level** (re-read without simulating again): ✅ fight, ⚠ risky or ✖ shroud or go
    around, with why rooms are lost (*you die* or *too slow*) and the typical time to win. *All your loadouts* shows
    every loadout against every monster. Floor 1 ≈ room level 30 and about 20 levels a floor (a recorded run: floor 1 at
    21–40, floor 2 at 40–60, floor 3 at 61–80, floor 4 at 80–100, floor 5 at 101–120). The crates are the ones chosen
    on the game's Labyrinth page; the **Labyrinth shop's combat upgrades** you have bought count in every room fight as
    the game's Labyrinth info shows them (+1% damage and +1% attack speed a level, +1% cast speed and +1% critical rate
    a level).
  - **What should I improve?** – the next coffee and food crates, +5 in each combat skill, +5 levels in each ability,
    taking an ability off and an ability you know in place of one you use – each against every monster with the
    loadout you'd use for it, at the room level where you win about half the rooms; the gain is shown as room levels.
    The setup now gets four runs with other seeds, so its luck in one run doesn't count for or against every change.
    The shop's combat upgrades are measured here too – **one level up** each, with the setup's four seeds (a level is
    a small change) – and listed in 🛒 Labyrinth shop, not here.
  - **🛒 Labyrinth shop** – every upgrade of the game's Labyrinth shop (its own list: torch, shroud and beacon
    capacity, the entry cooldown, full automation, the four skilling and four combat upgrades, Labyrinth XP), **one
    level up at a time** at the game's price for that level (cooldown 800–4800, torch cap 100 × the next level,
    shroud cap 80 ×, beacon cap 60 ×, full automation 30 ×, skilling and combat 40 ×, XP 80 ×), ranked by **tokens a run
    back per 100 tokens spent** from *How far do you get?* – with the runs until it has paid for itself, the treasure
    rooms and floors it adds, and ✓ when you can afford it. A combat upgrade is run with the room levels *What should
    I improve?* measured for that very level (the Pi's nightly check), per monster. Those a run can't show – a shorter
    cooldown (more runs, not better ones), more floors automated, beacons, XP – are listed apart with why; so are
    upgrades with no sure gain within the luck of the runs. Until runs are simulated the list is not ranked: the
    section says so and has its own *▶ Simulate runs*, and shows the Pi's error when a simulation fails.
  - **How far do you get?** – whole runs, simulated on your Pi when you tap *▶ Simulate runs* (it needs the Pi and a
    *Check the rooms*; a minute or two, at the Pi's lowest priority and never beside the 📈 plan). A run goes as your
    recorded runs showed the game: floor after floor – a grid of rooms (4 × 4 on floor 1, a row and a column more per
    floor up to 8 × 8), in at the top left, the way down at the bottom right; a room next to a cleared one can be
    entered, **the first time for a torch, again for nothing but the time** (2 minutes a lost try), and is won with
    that room's chance (a skilling room's worked out exactly, a combat room's read off the win rates of the last
    check); treasure rooms (as many as the floor's number) and the way down cost a torch and nothing else; a shroud
    clears a room without a torch or a try – until the torches are gone or nothing leads on. Floors under the game's
    full automation are played as it plays them (a treasure room in reach first, then the nearest way down through
    rooms not given up on after *max attempts* and not left alone by **your skip levels in the game** (sent as the
    highest room level tried per room type: your effective level + the value − 1), then every other room in reach
    unless it rushes for the exit – also while no way down is open yet; stuck, a shroud on the room in the way, and
    with none left you take over); the other floors as the advisor would by hand – a treasure room in reach first and
    one up to 6 rooms out of the way (as you play: the treasure of the floor you can't get past takes the torches left),
    always the room the cheapest way down starts with, trying again or going around, a room given up after
    *Tries a room by hand* lost tries (10 unless you say otherwise), a shroud where a room costs more than a shroud
    is worth (that worth is tried out too, and the tab says under which chance to shroud). The automation, the
    torches and shrouds and the tea crate are the ones set in the game. It shows the floors cleared on average and
    the time a run takes, how often you reach the first floor that fewer than half the runs get to (the changes are
    measured at that floor too), per floor how many runs reach it with the torches and time it takes, how often you
    end with torches left because only rooms you don't get past lead on, and room by room up to which room level you
    get past it. Then the same runs again – the same floors, the same luck – with one thing changed, best first, each
    with the floors it gives and the time it adds or saves:
    - **the Labyrinth shop**: one level up of every upgrade – shown in 🛒 Labyrinth shop;
    - **skills**: +5 and +10 levels in each skilling skill, with the XP they take;
    - **supplies**: the next tea crates, Advanced or Expert torches (kept 10% / 20% of the time) and shrouds;
    - **how you play, and the game's automation**: twice the tries a room, rushing for the exit, no full automation,
      three attempts a room;
    - **combat rooms**: 5 and 15 room levels better against each monster and against all of them (how to get them:
      *What should I improve?* and *Build a loadout*).
    Only changes that are sure to help (more than twice the luck of the runs) or that save a few minutes a run are
    listed. A run also counts its **rewards** – 5 × the floor in tokens for each way down, the floor's number for each
    treasure room (as your recorded runs show them; Purdora's boxes not counted) – and the treasure rooms and torches
    left, set beside what **your recorded runs** came to on average.
    **Skip rule for the automation**: the same runs with the skip levels set by each rule – cleared 50/70/80/90/95% of
    the time within 1, 2, 3 or 5 tries (Max attempts per room set to the tries), and never skipping – against the skip
    levels in the game now, the most tokens a run first, with the treasure rooms, floors, torches left and time;
    **Use** makes one the rule the skip levels are set by (then ✎ Fill in, and Max attempts per room in the game), and
    the skip levels' section points to a rule that surely brings more. **The skilling formula is checked against your own attempts**: of the logged tries at skilling rooms that
    could go either way, how many the formula expected you to win and how many you won, and the success lost per
    level below the room under which what happened was the likeliest; when that fits surely better than the formula's
    1% (at least 15 such tries), it is used for the simulation and for the map's marks, and fitted again with every
    run. The shrouds you used above their cap are counted against the wiki's 2%-a-level rule the same way (shown, not
    fitted). What isn't recorded yet is assumed: room levels 20 × floor … + 20 and every room type as likely, until
    20 rooms of a floor were seen.
  - **Build a loadout for the Labyrinth** – *Fight as* stab, slash, smash, ranged or magic: the room types weak to it
    are the targets. Starts from *Gear from* with a weapon for the style (yours, else the cheapest) and tests every
    piece of gear and ability (new, or levelled with books) within the budget, taking abilities off (spells in a
    crossbow loadout can cost more than they give) and running abilities without triggers. At the end, free, the
    abilities' order and triggers are tuned for the rooms: the rooms at the edge are measured (an ability waiting for
    its mana, hits on a nearly dead monster, heals past full, an area spell set for more monsters than a room ever
    holds – "enemies up ≥ 3" never goes off against one) and those trigger changes and every other order are tried,
    up to 3, each at least half a room level. Round by round, the best
    change is taken – free ones first, then the most room levels per coin, as *Spending* allows (Frugal 2 levels per
    1M, Balanced 0.5, All in anything) – after a second check with other seeds, and the rest are measured again from
    there, until nothing takes you half a level further. Nothing is sold: what the loadout replaces is still worn in
    your other loadouts. Shows the list with 🛒, the safe and 50% levels before and after, and the closest changes
    that didn't make it. Ranked for winning 2-minute duels, not for XP or loot. An ability in place of another only
    counts when it beats simply taking the other off (here and under 💡 in the room list): the gain of, say, Scratch in
    place of Fireball in a crossbow loadout is all Fireball gone.
  - **Marks in the game's Labyrinth automation** – on the game's Labyrinth → Automation tab (Per-Room Settings, which
    works without Full Automation), each monster's loadout chooser gets a line: ✅ when the loadout chosen is the one
    that goes furthest against it, 👉 *Pick …* when another saved loadout does, ⚠ when even that wins under 90%, and
    ✖ *Shroud or go around* under 50% – with the share of rooms won at the room level set in the Labyrinth tab. A line
    above the table says which level and when the rooms were checked; the last check is kept in this browser, so the
    marks stay after a reload (check again after changing gear). Before the first check the line says to tap
    *Check the rooms*.
    While you are in a run, the marks are for the rooms of the floor you can see (their middle level), not the
    Labyrinth tab's level.
  - **Skip levels for the automation** – the game's *Skip if room level is above my skill level by ≥ N* per room type,
    set so the automation only tries rooms you clear at least **95% of the time within 3 tries** (both set in the
    Labyrinth tab): the highest room level where that holds, and N = that level + 1 − your level (at most 100, which
    never skips). With rooms you don't get past skipped, *Max attempts per room* can go up without wasting time on
    them; the tab warns when it is below the tries the rule counts on. Skilling rooms are worked out exactly against
    your level in the skill (with your buffs, the run's tea crate and the **best of your loadouts for the skill** –
    the Automation table's skill rows get ✅ when the loadout set for the skill is that one, else 👉 *Pick …*; the map
    and the attempt log use the loadout set); combat rooms are read off the last *Check the
    rooms* (with the loadout it found best). "Your level" is what the game itself compares a room with (its
    *effective level*): your level plus the run's crate – the tea crate's levels for a skilling room, and for a combat
    room the combat level worked out with the coffee crate's levels on every combat skill (a basic coffee crate: +5
    combat levels; an advanced tea crate: +10 skill levels). Before v0.147.0 the crate was left out, so the automation
    tried rooms 5–10 levels above the rule.
    A value already set within **±1** of the advice (*leave values within ±N* in the tab; 0 for the exact value) is
    left as it is – a level or so is mostly the simulation's noise – and gets ✓ with the advice beside it.
    On the game's Automation tab each row gets 👉 the value to set (✓ when set), and **✎ Fill in N skip levels** above
    the table fills them in row by row in the game itself – Edit and the value (typed, and if the game doesn't take
    what is typed – as on an iPhone – stepped there with the game's − and +) – and **you tap the game's Save**; when
    the game shows it, the next row is filled in (■ Stop ends it). The game takes a setting only from a real tap:
    one sent right after a script's click goes out marked as automated, and the server ignores it. The tab lists them per room type too.
  - **🧭 The live chance in a room** – while the Labyrinth runs, a line under the game's progress bar at the top says
    how likely the room you are in is to be cleared **from where it stands**, so a try going badly can be left and
    started afresh. A skilling room's is worked out exactly from what the game sends after every action (its success
    rate, the work a success adds and the double-progress chance, the work done and needed – or for Enhancing the
    level reached – and the actions left of the 2 minutes): *🧭 64% to clear · 9 successes in 15 actions*. A fight's is
    simulated from the battle messages – the monster's HP left, your HP and MP, the seconds left – with the loadout the
    automation puts on for the monster, the run's crates and the shop's upgrades, 48 fights in a worker of its own
    each time the fight has moved on (3% of the monster's HP, 8% of yours or 6 s): *🧭 48% to win · you die in 30%*
    – with your abilities' cooldowns as the game sends them (`availableTime`; taking them all as ready made a fight's
    last seconds far too hopeful) and the time left on the game's server clock (its pong), not the phone's; until the
    first simulation it shows the last check's
    chance for the room. When starting over clears the room sooner on average than carrying on (the chance a second
    left against a fresh try's chance a room; a fight's by a clear margin), it adds *↻ a fresh try N%*. Each logged
    attempt also keeps the game's own numbers for it (`live`: a skilling room's success rate, work, actions; how far a
    fight got) and the 🧭 chance as that try went (`live.trace`: a point each action – `{a, c}` – or simulation –
    `{s, c, m, hp}`: the second, the chance, the monster's HP and yours – thinned to 60; `live.fresh`, `live.try`),
    to calibrate against, with how the fight began (`live.start`: your HP and MP, the monster's max HP, as the game
    sent them) and – when you tap yourself or the monster in the fight – the game's own combat numbers for it
    (`live.unitMe`, `live.unitMonster`: level, max HP, every stat such as HP regen, the abilities' levels), to set
    against the simulator's, and the fight told from the battle messages (`live.fight`: the HP you lost and got back,
    the monster's HP you took, what you and the monster cast, when it became enraged, how often you were stunned,
    silenced or blinded).
    A try is found by the room's fails before it, so a loss logged after the next try has begun keeps its own
    numbers; the tries are kept in sessionStorage too, so a tab the phone reloads keeps them.
  - **Marks on the Labyrinth map** – in a run, every room with a monster in sight gets a frame in the verdict's
    colour (green: you win at least 90% of such rooms, yellow: at least half, red: less), at that room's own level as
    the game sends it, and the share won in tiny type at its right, halfway down (the rest of the cell is the game's).
    Skilling rooms get their chance to be cleared the same way, worked out exactly (no simulation) with the rules of
    the community's Labyrinth Clear Rate Calculator: 2 minutes of 10 s actions (Enhancing 8 s) sped up by action
    speed; each try succeeds at 70% × (1 + 0.5% a level above the room, −1% a level below, + success bonuses – the shop's and the
    Challenge Success of tools and skilling clothes –, at least 5%) and adds
    your effective level × (1 + efficiency) progress (twice with double progress: crate, shop, Gathering for
    milking/foraging/woodcutting, Gourmet for cooking/brewing) towards room level × 10; Enhancing goes +1 a success
    and −1 a failure up to +5. Your level and buffs come from your equipment, house, community buffs, achievements,
    the Moo Pass, the run's tea crate and the shop's skilling upgrades – not teas (none in the Labyrinth); the
    equipment is what you wear, not the loadout set for the room. Tap-and-hold a room for the details.
    Fog and cleared rooms are left alone. Combat rooms need a *Check the rooms* in the Labyrinth tab first.
  - **Your attempts** – every room you fight or skill in the Labyrinth is logged, from the game's own Labyrinth
    messages as each room changes: *won* (cleared), *lost* (its fail count went up, one attempt per fail) or
    *shrouded* (cleared as a shroud went; with more rooms cleared than shrouds used at once it says *cleared*). Each
    attempt keeps the floor, the room and its level, your levels (combat skills, or the room's skill), the loadout
    chosen for that room in the game's automation (its gear, abilities, food and drinks) and what you wore, the
    run's crates, the shop's upgrades and the chance the advisor gave the room (combat: from the last *Check the
    rooms*, with the loadout it found best – `forChosen` says whether that was the one chosen; skilling: worked out).
    What you have is taken 2 s after anything changes, so an attempt keeps what you had just before it. Rooms that
    changed while the game was closed are found on the next login, marked *late*. Since v0.114.0 an attempt also
    keeps the **XP** its room gave (`xp`: per skill – a skilling room's skill, a combat room's combat skills): the game
    sends it in its own message a little before or after the room's state, and it goes to the room it fits (not
    for late rooms). The tab sums it up per monster or
    skill – tries, the share won, what the advisor said, the XP a cleared room gave on average – with the latest 15; the 📋 export has it too. Kept in this
    browser (the newest 600) and, when your Pi takes them (`MWIA_ORDERS=1`), sent there and shared between your
    devices; once the Pi has one, the browser keeps it in short (room, outcome, levels, the loadout's name, the
    advisor's chance) – the gear, shop and crates stay on the Pi, so the log doesn't fill the phone's storage. A cleared room the game sends without its monster or skill counts as won, as the room it was.
  - **The run itself, for your Pi** – every state of the Labyrinth the game sends (each floor's rooms as they come
    into sight, are failed and cleared, the supplies left) goes to your Pi whole, a few seconds after it changes,
    with your levels and every skill's XP, the shop's upgrades, the Labyrinth settings and the torches, shrouds, beacons and crates you
    hold. It is what *How far do you get?* learns the floors from – room levels per floor, how often each room type
    comes.
    Each state is kept once and waits in this browser (up to about 800 kB) until the Pi has it.
  - **📋 Read the game's Labyrinth** – the first step towards marks on the game's Labyrinth map (and its automation
    settings): the script keeps every message the game sends that mentions the Labyrinth (a few of each type, in
    this browser), and the button reports their types and the shape of their data, the character's Labyrinth
    fields, the tables on the Labyrinth page (every row of the Automation tab's per-room settings with its loadout
    chooser and Edit button, and one row as HTML), the page's elements and the React components with room or floor
    data – to paste into the chat.
    It only reads.
- **Guide** – short explanation of how combat XP, skills, abilities and consumables work.
- **💎 One-offs** – a tab of its own (it was under *Best now* in Skilling). They are for gold, not a skill's XP:
  expensive items (1M and up to make) worth making one or a few at a time – also made and then enhanced to a +level
  the market has, when that pays more. The parts are made or bought as 🔨 Make has it (your time at your best
  skilling's gold an hour, the teas picked for gold whatever your Focus); the item is sold at the least of its ask
  now, its usual ask and what it really sold for lately, read back until about 10 sales are seen (6 hours for a busy
  item, up to the week for a slow one), so a price lifted by a shortage counts and is marked ⚡ (half a day's sales at
  most). Only items that sell (a fifth a day or more), with a 5% margin (or the price's usual swing) – and 2% more
  for each day the batch is expected to take to sell, as the price may fall or others list under you while you wait
  (one that sells twice a week needs 12% for a single unit). An item that sells less than once a day says how thin
  its sales are on the row (*· 2 sold in 7 d*); the tap says the margin the wait asks for and the one it has. However long it takes – weeks of making the
  parts – a job is listed when it beats your skilling over those hours; the row says how long, and it is yours to
  decide. How many (since v0.185.0): the least of 80% of your coins, a day of its sales, and what may cost at most 2%
  of your coins if the price falls and the batch goes to the best bid instead (a single one is always allowed; with no
  bid, now or usually, all it cost is at stake). The sales are those buyers took from the sellers' listings, not what
  others sold to the bids: where an hour's average price lies between the bid and the ask says how its sales split.
  The wait for buyers is counted with the same rate, and the tap says it and what the best bid would lose. Ranked by what it gives over your skilling in the same
  time; a tap shows how it is made, enhanced and sold; 🔨 puts it in the Make tab (on top of what you have, made and
  enhanced) for 🛒, 🚂 and ⚒. When your coins are what stops a better one: *💰 With 274M: Cheesemaker's Bottoms +5 ×1
  +36M*. On 🏠 the tile shows the best one and how many you follow; the best is a 💎 line in *Now*, with a dot until
  you have looked.
  - **📒 Followed: how they really went.** 🔨 also starts following the job here (*On the go* first in the tab, *How
    they went* last), with what was expected then: a unit's cost, its sale price after tax, its hours, the parts to
    buy. The count is the Make plan's while the item is in it – make 1 where 💎 said 8 and 1 is followed (*💎 said
    ×8; the plan makes 1*). Your buy orders for its parts filled since (the Loot log's purchases, each counted once,
    the oldest job first) are its cost at what you paid; the rest – parts you had, teas, enhancing – at the expected
    prices. The whole tree 💎 counted with is kept, the parts it had you make too: one you buy instead – the 🔨 plan
    may well say buy it, and a part made from hours of gathering looks nearly free in coins, its other drops counted –
    counts at what you paid, its expected coins and hours out, and what it is made of is no longer wanted. The
    result is after your time (at your skilling's gold an hour when you started), so making and buying compare: the
    hours you didn't spend are no longer counted. Your sell orders for the item at its +level placed since are its sales (at their price less the tax, or the
    coins waiting to be collected when more). A row says where it stands – *🔨 in the making*, *💰 ready – you have 1:
    list it* (a 💰 line in 🏠 *Now* too; **💰** on the row closes the advisor and opens the item on the marketplace with a
    new sell listing for what is left to sell, priced one step under the lowest ask of others – first in line – or,
    for an item that sells 24 or more a day, at the listing window's <8h price; the line on top says what a unit gives
    after tax, ⚠ when that is under its cost, and you tap Post Sell Listing), *📋 1 listed at 12M (💎 12.5M)* (the price 💎 counted with, when yours differs), *✓ sold 1 for 11.5M* – and a tap what was expected,
    bought and sold, and the real result against the expected (*sale −0.5M, parts −0.8M*). Sold out, it is done;
    ✓ stops one early (what sold counts), ↺ follows a stopped one again (its sales from then on count), ✕ forgets it. *How they went* sums the sold ones: *3 sold: +3.1M real
    against +4.2M expected – 74 % of it*. An item you planned in 🔨 Make yourself can be followed too (*📒 follow up*
    under it: what it would give now, since it was planned). Kept for every character, synced between your devices
    through the Pi; the latest 25. With your Pi set up for it (`MWIA_NOTIFY_URL`, see `pi/README.md`) you get a
    notice on your phone when a followed job's sell order has sold – *💎 Expert Magic Charm has probably sold* – or
    someone lists it cheaper, while the game is closed, so the coins can go into the next one.
- **🔨 Make** – make or buy, counting your time. An hour spent making parts is an hour not spent on your best
  skilling, so a part made yourself costs its materials and teas (less the essences, rare drops and extra it gives,
  at what they sell for) plus its hours at the gold an hour of the top of the Skilling list (all skills; as the list
  shows it – what a planned job gives when the market and your coins cap it, not a whole day sold at the ask; set it
  yourself in the tab, per day – `1M/h` for a value per hour –, 0 counts your time as free). Each part is made only where that comes to less than its lowest
  ask – the parts' parts first, so it works out how far down the recipe it pays to go – and the rest is bought.
  Each job is counted with the teas the advisor advises for it (the action window's 🍵 box), not the ones in your
  slots now; your slots' for what has no advice (a locked recipe). The plan's counts to make and buy (and its 🛒)
  cover Artisan's random savings as the action window does – 999 times in 1000, never above the full recipe – so a
  27-unit chain isn't one short at the end; a unit's cost stays the mean.
  - **In the game's own item tooltip** (hover, or the game's long press on a phone) one compact line:
    *🔨 buy 1.2M · make 716k (680k + 36k for 12 min)* – a unit bought at the lowest ask against made: in all, then
    the coins in materials and teas (the parts at their best choice – made where that pays, else bought at the ask)
    plus what the hours it takes are worth at your rate (the opportunity cost); a green **✓ make** badge when making it pays (materials + time's worth below the ask). In the
    tooltip's own text colour, so it reads on the game's light tooltip. Nothing else is added, so the game's tooltip
    opens as before. Not on enhanced items or what has no recipe.
  - **Your level, as the game counts it**: a level tea (Brewing Tea +3, Super +6, Ultra +8) lifts your level for
    the requirement too, so a recipe up to that many levels above you counts as yours – with the advised teas,
    or else with the cheapest setup of teas that unlocks it (the tooltip says which tea). Artisan Tea raises the
    requirement by 5. A recipe out of reach even with teas is priced at the lowest level that unlocks it (the
    slowest, with the best level tea): *🔨 🔒 3 levels short · buy 13.9k · make 11.4k (9.8k + 1.6k for 1 min)* and a **would pay**
    badge when making it would beat the ask once you get there. In the Make tab its row reads *buy · 🔒3*; a tap
    plans it as if you had the level (*make 🔒3*), the tree with its parts and time – 🚂 still buys it.
  - **+N items**: the cheapest way to an item at a +level, counting your time the same way – bought ready at
    +N, bought at a lower +k (or at +0) and enhanced yourself, or made at +0 (its parts as above) and enhanced. The
    enhancing is priced as the Upgrades analysis does it: your Enhancing level, tool and house, the cheapest teas and
    protection (or none), the expected attempts and their hours. The tooltip of an enhanced item says it in one line
    (*🔨 +5: buy +3 & enhance 72M + 2 h (≈6M) · buy +5 120M ✓ enhance*); its item menu has 🔨 Make or buy +5; in the
    tab an item gets a **+** field: every route with its total, the cheapest marked, tap one to take it (• yours);
    how it is enhanced (attempts, protection from which +level, teas) and **⚒ Enhance +k → +N**, which opens the
    game's Enhancing window with the item and the target set once you have it at +k. 🛒 buys the item at the +level
    the route starts from and the enhancing materials, protections and teas for the expected attempts; 🚂 makes the
    +0 when the route says make.
  - **In a production window** the same line above the game's buttons, with **🔨 Plan**: the item into the 🔨 Make
    tab with the window's count.
  - **In an item's menu** a **🔨 Make or buy** button with the same line, lit green when making pays: a tap puts
    the item in the 🔨 Make tab.
  - **🍵 Teas for gold, each job** (the Make tab's setting, the default; or *one setup for the plan*, or *as the
    Skilling tab*): the jobs of the plan's chain – the items, their parts and what is gathered for them – pick their
    teas for gold whatever the Skilling tab's XP–gold focus for that skill: in the game's action window (the 🍵 box
    says *· 🔨 plan: gold*), the tea icons, 🚂 and the plan's own costs, as 💎 One-offs counts them. It holds while the
    plan has targets.
  - **🍵 One setup for the plan**: the same teas for all the plan's jobs of a skill, so a long queue (Cotton → Linen →
    … → Radiant Robe Bottoms) runs without swapping teas between its jobs. The setup is the one that makes the whole
    plan cheapest – its coins and your time – among those that unlock every job of that skill; a skill with one job
    keeps that job's own. Each setup is weighed with the plan it gives: a part made with the best teas that comes out
    cheaper bought with these (or the other way round) is counted so, and a setup that leaves a part it would have
    made locked is passed over. The tab names it and what it costs against each job with its own teas for gold (*🍵
    Tailoring: Artisan Tea + Efficiency Tea + Tailoring Tea · +580k (0.9%) against each job its own teas* for a Royal
    Nature Robe Bottoms); the action window's 🍵 box advises it (*· 🔨 plan: one setup*), as do the tea icons, 🚂 and
    the plan's costs and counts. 💎 One-offs follows the setting: its candidates are found as always (each job its
    own teas), then the best are worked out again, each with one setup a skill for its own chain, until the ones shown
    all have been – a row says its setup and what it costs a unit (tap it), and one that no longer pays drops out
    (*🍵 Not with one tea setup: …* under the list).
  - **The 🔨 Make tab** keeps what you plan to make (per character): items with a count, or house rooms to a level,
    found by name. What you have of an item counts towards its count, unless you tick **on top of the N you have**
    under it (off by default): then the count is made on top – for a task that wants N made. The parts you have are
    used either way. Below, the tree of parts with what you need and have, each one *make*/*gather* or *buy* as the
    advisor chooses – tap it to choose yourself (• marks your choice; a third tap gives it back) – with its ask,
    its cost made, the actions and the time. Then the total: coins in materials and teas, hours of making (and
    their worth at your rate), against buying it ready-made, and the XP it gives. **🛒 N to buy** puts what to buy
    in the 🛒 cart; **🚂 Make it** starts the plan train below with the parts made (gathering only what the tab
    gathers), each stop opened with its count – you tap the game's Add to queue. The train runs the tab's own
    counts (since v0.188.0; before, it worked them out again with a margin for Gourmet's luck, so 100 teas the tab
    made in 90 actions were 94 in the train, with 2 of a part you had enough of made first). What you want made is
    counted on average (100 ≈ a few more or less); parts, and what a house room needs, with a margin that is enough
    about nine times in ten – in the tree, 🛒 and 🚂 alike.
  - **The order book in the plan** (since v0.183.0) – a purchase of 1M coins or more is worth little at the lowest ask alone:
    until its order book is read (*🔍 Check order book*, one tap an item, good for 30 minutes) the plan says *at least*. With
    it a purchase is counted up the book, and a part you can make is split: *buy 240 at ≤ 110k*, *make 549* – what is for
    sale under what making one costs is bought, the rest made (under 5% either way isn't split). What a bought part costs
    more goes into what is made of it. 🛒 gets the part to buy with the most to pay, which goes into the Buy Listing window's
    price; 🚂 makes only the rest. Your own sell orders aren't counted as for sale.
  - **The most to pay in the 🛒 cart** (since v0.184.0) – an item with one says *max 110k* in the cart and in the bar on the
    marketplace: green while the lowest ask is under it, amber when it is over. The Buy Now window then says to use a Buy
    Listing at that price instead (cheaper asks are bought at theirs, the rest waits).
  - **🔍 on a 💎 one-off** (since v0.184.0) – is it really worth it? Each tap opens the next order book that decides it: what
    the item sells for first, then the purchases of 1M coins or more. With all read the row says *✓ Worth it: +31M (said
    +36M)* or *✗ Not worth it now*, the whole batch counted up the books, buying and making split as in 🔨 Make.
- **🧮 Tiers** – one kind of item (Melee Charm, Brush, Plate Body, …) in every tier of its ladder (Trainee …
  Grandmaster, Cheese … Celestial, Wooden … Arcane, Rough … Umbral, Cotton … Radiant, Small … Giant pouches) at
  +0, each +level anyone sells of any tier and the +level you wear: a matrix of what each costs and what it gives,
  so a better +level of a cheaper tier can be weighed against a dearer tier at a lower one. What a +level gives is
  the game's (base + enhancement bonus × the multiplier for +N); with more than one stat (tools: speed, rare find,
  XP) a chip picks the one weighed. A cell's cost is the cheapest way to it by the 🔨 Make tab's routes – bought
  ready, bought lower and enhanced yourself, or made (*~*, your time counted as in 🔨 Make) – and its colour how far
  it is over the cheapest cell giving at least as much: green when nothing gives as much for less. Tap a cell (what
  you wear is picked from the start, •): *💡 Expert Melee Charm +5 gives 8% for 45M (−10%)* or *✓ Nothing gives as
  much for less*, the cheapest cell in each tier that does lights up (listed behind *As much in each tier*). Tiers
  you can't wear yet are marked 🔒. Find a kind by name, or tap one you wear under *Yours*; the kind and the stat
  are kept and synced through the Pi. On a phone the tier column stays while the +levels scroll.
- **Plan train** – a **🚂 Plan train** button next to *Calculate Step 3* in the MWITools planning tab. It reads the
  plan's goals (house level / item quantity) and the Full chain / One step / Buy choice of every step-2 row, works out
  the amounts again from the game's recipes and your inventory (the tab rounds large numbers), and orders the
  production steps so every ingredient comes before what is made from it. A small panel then walks through the stops:
  it opens each action (skill page → category tab → action), fills in the count and highlights the game's buttons.
  When the game confirms that the action reached the queue, the next stop opens. If nothing arrives (full queue), it
  waits and says so. On a phone the panel is one line (the stop and ◂ · Open · Next; a tap on the stop unfolds the
  list, ⇅ and ✕), and the game's windows make room for it, at the top or the bottom, so their buttons are never
  under it (since v0.188.0). Progress survives a reload. Raw materials you have the level to gather (foraging, woodcutting,
  milking) become stops of their own at the start, enough actions that the average yield plus a margin covers the need
  about nine times in ten – the yield with your gathering bonuses and the teas the advisor advises for that job (the
  action window's 🍵 box, whatever is in your slots when the train starts; Gathering Tea, community
  and house buffs, Processing), and production counted with your Gourmet the same way (before v0.118.0 both on the
  base drops, which queued ~50 % too much gathering); *buy instead* / *gather* switches each one. The panel also lists the materials left to buy
  (with a 🛒 button for the 🛒 cart) and warns where your skill level is too low. Inputs are counted without Artisan Tea, so you may
  end up with a little spare material (a train from 🔨 Make uses that tab's counts).
- **Material costs** – in the MWITools planning tab, every step-2 row shows what the item costs to *Buy*, to make in
  *One step* (ingredients bought) or with the *Full chain* (only raw materials bought), cheapest in green. Above
  *Calculate Step 3* the same for the whole plan: your current choices, all Buy, all One step, all Full chain. Lowest
  ask prices; what is in your inventory is not bought again (each row on its own, the plan total shared). Coins for
  a house upgrade and Artisan Tea are not counted.
- **Price history** – while the game is open the script saves every item's ask and bid every 30 minutes, each +level
  of an item on its own (one point per hour for two weeks, then one per day for a year; in the browser's IndexedDB, on
  that device only, keeping only what changed since the point before, so prices that stand still take no room), and how
  many of each sold that hour and at what average price, as the market file says. In the game's
  marketplace a box under the open item (at the +level on its icon) shows one summary line – ask and bid now against their usual price, trend and
  typical swing (the usual price is the median of the last 7 days, so one odd listing hardly moves it; the trend arrow
  is this week's median against last week's) – and folds open (*Chart and details*) to one line of the 7- and 30-day
  medians of ask and bid and about how many sell a day, and a chart of ask and bid for 7 days, 30 days or a year (prices up
  the side, dates along the bottom) with **bars of what sold a day** under it on the same dates (90 bars, the most at
  the side; plus 90-day and 1-year medians). Point at the chart, or drag along it on a phone, to read any moment. **Odd
  listings** – the 5M or 1B ask left when every normal offer is sold: over 3× (or under a third of) what the item
  traded at within half a day, or its own median where nothing traded – are left out of the chart and told under it;
  the summary line then says *far above usual* instead of a percentage. Unfolded, the game's tab scrolls past the box
  to the orders, and the next item starts folded. Where the prices come from, and the Pi's and export buttons, are
  under *Data and export*. The Skilling tab warns when a product
  sells more than 10% above or below its usual price, or a material costs more than 10% above it. Until an item has
  12 hours over 2 days of data the box says how far it has come and roughly when it is ready; from 2 hours on it
  already shows its numbers, marked *preliminary* (the Skilling tab warns only once both are reached). Prices that
  swing are taken into account in *How many*: when a product's price usually swings more than ±5% (half the week's
  prices lie within that share of the median) the batch gets smaller – down to 40% – since the price may fall before
  it all sells; when it is also more than 10% above its usual price now the batch is halved again, to sell while it
  lasts; more than 10% below says waiting may pay. A ⚠ warns when the margin is smaller than the price's usual swing.
  **⬇ Export** in the box prepares every stored price as one CSV (hourly rows only where an item's price
  changed, daily rows with low/high, and per day how many sold an hour and at what price – for the last two weeks
  too, in rows of their own), then **Download CSV** or **📋 Copy** – to read in a spreadsheet or hand to an AI.
- **Your own Pi** (optional) – a small server in `pi/` (Docker, e.g. on a Raspberry Pi behind a Cloudflare Tunnel)
  collects the market file around the clock and keeps every one of them as a backup. Each device is linked once by
  opening the link it prints (`…milkywayidle.com/#mwia-pi=…`, a QR code on the phone); from then on the device reads
  the hours it lacks every 15 minutes (the first time a few MB, then about 25 kB an hour). Its hours replace the ones
  the device saved, the device's fill in where it has none – so the device simply goes on saving prices while the Pi
  is down. Should the browser's database not open (Safari now and then), the sync gives the price history up after
  10 s and still does the rest – your settings, cart, progress – asking the Pi for its status only (`/history?none=1`);
  the history is read again on the next sync. The key stays on the Pi and in the browser's storage for the game's site, never in the repository; the
  Pi only answers the game's sites with the key, and nothing but your order events (when switched on) can be written to it. The price box says where the
  prices come from and what synced when, in one line (each minute named once), with **↻ Read Pi** and **Unlink Pi**. Switched on there (`MWIA_ORDERS=1`), each device
  also sends what it sees of your own market orders – placed, filled, done, and for one placed from a listing
  window what its price buttons said – so the listing prices can be judged later; the box says whether they're all
  on the Pi. Your Labyrinth attempts and the game's Labyrinth states go there too, and your character for the 📈 plan, which the Pi works out. Setup: [pi/README.md](pi/README.md).
- **Listing prices** – the game's *Sell Listing* and *Buy Listing* windows get price buttons under the price box:
  **Match** (the best offer now), **Wall** (one price step in front of the first level in the order book holding a
  fifth of everything others offer within the tradable range – passing the small undercuts, staying in front of the
  big pile), and **<1h**, **<8h** and **<24h**: the best price at which, with a 75% chance, at least 70% of the
  quantity in the window has sold (been bought, for a buy listing) by then. Each reads the week's hourly prices as
  *moves*: every past stretch of that length says how the best offer moved from where it stood (+3% after two hours,
  −1% after five …), and those moves are laid on the best offer *now* – so a market that has fallen isn't priced at
  the week's old level. The last two days count most (half the weight every 48 h), and so do the stretches that
  started as far above or below their day's median as the offer is now (a peak isn't read as a new level). In each
  stretch a price is first in line in the hours others' moved offer is worse than it, and sells when what buyers took
  in those hours (the hour's trades, the share at the ask told by their average price; at the bid for buy listings –
  scaled by how much busier or quieter the last day is than the week) covers 70% of it; what others list cheaper in
  the order book now is bought before it. A price better than everyone's now is first in line at once, if it lies
  within the week's usual prices; "<" means one step under the best offer (">" over). Never under the best bid (over
  the best ask, buying): a sell listing at or under it fills those buy orders at once – at your own, lower price –
  so the best bid is the floor, and at it the bids there count as sold at once. Selling in 8 or 24 h goes down to the
  best bid only when it is at most 2% under the lowest ask; further down the button is first in line (orange: about
  how long all of it takes, or its chance to go in time) and **Bid** beside it sells to the buy orders now
  (*9,280 −17%*) – *Sell all* and 💎's 💰 follow the same rule. When no price makes it (too many for
  the time) the button is first in line with **≈N h** in orange – about how long all of it takes at the recent
  pace; too little history (12 stretches of each length, at least half their hours with prices) shows "—". The line
  under the buttons also says how far the best offer moved in 24 h. Backtested on 36 days of hourly market files
  (6,000 random item-hours, the next hours as the outcome): the old way (absolute prices of the week, no floor) sold
  in time 59% of the time for a small pile against 84% now (58% against 79% for 40% of 8 hours of trading), at a higher price (99.1% of the ask against 98.3%), and
  priced under the best bid in up to 16% of big piles; following the last day's trend made it worse, so the price
  doesn't chase it. A tap fills in the price and nothing else; ⓘ in the box's corner then says in short what it rests on. Match and Wall are kept within the tradable range (read with the game's shortening, "98800 – 121K", even where its text runs on into the next label; the order book's exact range wins over a shortened one, and a range read upside down is left out). The game's own −/+
  make the steps, so the price is always one the game takes. A line says how many others offer a better price than
  the one in the box and how it compares with the usual price (after 12 hours of prices). +N items use that
  level's order book, history and tradable range (the range the game sends with the order book when the window
  doesn't show it); open the item at that level on the market first. Buying a material of a job in the Skilling
  list, **🧭 Profit ≤ …** above them sets the most it may cost with the job's last action still making 5% (Away's
  bigger margin on a swinging price): what is listed up to it is bought at once, the rest waits as a buy order at
  that price. It follows the job whose *🛒 Materials* you tapped last, else the highest-ranked job using the
  material (open the Skilling tab first).
- **Dots in the inventory**, halfway down an item's left edge (the corners hold the +level, MWITools' item level, the lock and the count): 🟢 gear one of your loadouts wears (at the saved +level with
  exact enhancement, else the highest you have) – keep it; 🟣 an item of your ⛓ alchemy chain – to alchemise; 🟠
  what the chain makes – to sell. An ended chain's items stay marked while you have them. The item's menu says why
  in a line of its own, and for loadout gear that isn't locked, that the game's 🔒 Lock stops it being sold.
- **❤ Food per second and per coin**: in the game's tooltip of a food or drink that restores HP or MP, one line –
  *❤ 5.0 HP/s · 0.12 HP/coin* – by its cooldown (shortened by your food haste), not the time it heals over, and
  per coin at the market's ask.
- **🎯 Level to reach** (like MWITools'): a small field in the game's window for a gathering or production job. Type
  the level you want and the count box gets the actions it takes, with how long they run (⏱); without a level, the
  line shows the level the count in the box reaches. Worked out like the Skilling tab's, with the teas the 🍵 box
  advises for the job – queue it and switch teas after – else the ones in your slots (a tap on the line says which). The level is kept per skill and synced through the Pi; a later window shows the count as a
  button that fills it in. Only the box is filled in – you press Start or Add to Queue. The line is in before the
  window is first drawn, so the window's buttons don't move under your finger.
- **⏱ Job times** (like MWITools'): by the running job's name at the top, how long it has left and the clock it is
  done by (its cycle from the game's own progress bar), and *all HH:MM* when the whole queue has an end. In the game's
  list of queued jobs, each job's time and when it is done in a small line under the job's text (the list keeps the
  game's own width), and under it the whole queue. A job's time is worked out
  like the Skilling tab's (levels, house, tools, the teas in your slots; efficiency repeats a cycle's count). An
  alchemy job without a count (⛓ Run chain's) runs until its item is used up: *~5m · 20 held*; a production job
  without a count until its materials are, your Artisan counted (*~2h 10m · 14:32 · 1,240 times*) – unless an earlier
  job in the queue makes one of them; any other job
  without a count is ∞ (no line: the game says so), and the clocks after it are unknown (their own time still shows). A fight's length isn't
  known.
- **The level an item needs** on its icon everywhere (inventory, market, equipment, loot …), bottom left (past the
  game's lock and favourite badges), as MWITools did: gear and tools their highest level requirement, ability books the
  level to learn them – red when you don't have it yet, and the item's menu then says which skill and how far you are
  (*🔒 Needs Melee 80 – you have 75*).
- **Market filter by role and level**: a row over the Marketplace's grid of gear and books – *All · Melee · Ranged ·
  Magic · Tank · Skilling*, *Lv from – to* and *Can wear* (every level it needs is yours), with how many it shows
  (*12/87*). The role is the skill the item needs (healer gear such as Tome of Healing is Magic; plate and bucklers
  Melee and Tank; bulwarks Tank; stamina/intelligence/defense charms and pouches every combat role); jewellery goes by
  its stats. Only the tiles are hidden; the choice is kept and synced via the Pi.
- **Inventory sorted by worth** (like MWITools' *Sort items by*): a row above the game's inventory – *Sort by worth:
  Bid · Ask · Off* and what all of it is worth. Each stack's worth (count × the best bid, or the lowest ask; the
  vendor's price where that is more; an enhanced item nobody bids on at its +level at the +0 bid) sits in its top
  right corner, short (93k, 7.6M, 180M; the +level keeps the left), each category's in its heading, and within a category the most worth comes first
  (favourites stay first). Only the tiles' CSS order changes, so *Off* puts the game's order back; the choice is kept.
- **🧭 Sell all · 8 h price** – in an item's menu (the one with *View Marketplace*, e.g. tapping it in the
  inventory), just under *View Marketplace*: one tap opens the item on the marketplace, a new sell listing, the
  quantity at Max and the price at the window's **<8h** price, with a line on top saying what was filled in
  ("Sell all 2,262 at 2,216. Check and tap Post Sell Listing." – or first in line and about how many hours, when
  it's more than goes in 8 h or only a far lower bid would do). You check it and tap the game's own *Post Sell Listing*. *View Marketplace* is
  clicked in the same tap, so the order book it asks for goes out as yours; the price waits up to 4 s for that
  fresh book. The order sent to the Pi says it came this way (`via: "sell-all"`).
- **Job results in the Loot & XP Log** – the game's own log of your last jobs gets a **🧭** line under each finished
  skilling job (not Enhancing; fights below): profit, coins per day and margin against the advice, tap for the rest. It
  takes the log's actions, time and drops – counted by the game, also while the page slept – and adds what they
  used: the action's materials (Artisan's saving as expected); for Alchemy the item, its coins, and the catalyst once
  per success (worked out from what the successes dropped). What it made is priced at the market when the result is
  first worked out (as the job ends if the log is open, else when you open it), the 4% tax off; what it used at what
  you paid – your buy orders' fills, oldest first; one that filled right after you placed it is priced up the order
  book seen for it – else at the advice's price; teas at the advice's rate. The advice is kept as each job begins
  (with your current teas), worked out again at its first finished action – a loadout, or teas changed just before,
  reach the page after the job does – and the line says which teas it counted on; a job that began before the advisor saw it is compared with the advice worked out then,
  and says so. The difference is split into what came out (luck), what it sells for now, what it used and what the
  materials cost. A job still in your queue shows its result *so far* (the log gives a running job an end too: its
  latest action), worked out again each time the log is fetched and using none of your bought lots; once it has
  ended it says *ended – tap Refresh* until the log is fetched again, and then gets its result. A kept result that no
  longer matches its entry is worked out again. Only what the game fetches when you open the log is read. Expanded, a
  line also tells how earlier jobs of the same sort went (the action, and for Alchemy the item): how many, the margin
  over all of them against the expected one, coins per day and the profit in all. What a result used comes off your
  purchases oldest first – a purchase seen filling after a job ended is never what it used – worked out again from
  every kept result, so each device comes to the same. Kept in this browser (60 results in full, 1,000 in short);
  with a Pi that takes orders, the results and purchases are shared between your devices through it: read when the
  log opens (it waits up to 4 s for the Pi) and with every read of the Pi, sent a minute after a change – a
  purchase made on the computer counts for a job seen on the phone, and a result worked out on one device is used as
  it is on the others. The log's cards are found by their start as the game shows it in your browser's language
  (*11/30/2026, 5:05:43 PM* in English, *2026-11-30 17:05:43* in Swedish …).
- **Fights in the Loot & XP Log** – each fight in the log gets a **🧭** line too: what it gave – its drops at the
  market now, the 4% tax off (coins as they are, chests at what they hold), less the food and drinks it ate an hour
  as the latest Upgrades analysis of that zone has them (without one, the loot alone, and it says so) – and its XP,
  each with what a day (24 h) at that fight's pace gives. Tapped: the loot item by item, the food and drinks, the XP
  per skill and the time. Above the jobs, **Fights in this log** adds all the log's fights together: time, net coins
  and XP, and a day of fighting at their pace per skill.
- **Tabs** – Skilling, 📈 Plan and ⚔ Plan first (the panel opens on Skilling), then Overview, Where to fight,
  Upgrades, 📊 Progress, Market, Labyrinth and Guide.
- **Phones** – on a narrow screen the panel fills the screen, its tabs sit at the bottom (in reach of a thumb) and wide tables turn into one card per row. On touch
  screens a tap shows the hints that a mouse would show on hover (dotted underline), the round **🧭** button (44 px on a
  touch screen, 36 px with a mouse) can be
  dragged anywhere, and fewer simulation workers run so the phone doesn't overheat. The plan train starts compact
  (current stop and buttons only; ▸ shows the list) and ⇅ moves it between the top and bottom of the screen.
- **Export for chat** – a **🧭 Export for chat** button under the game's inventory (and on the Overview tab) makes a
  text file with what the advice rests on: version and the prices' age, the settings, levels and XP, gear, drinks,
  food, house, abilities, coins, the inventory (most valuable first, with ask, bid and worth), your market orders,
  the action queue, the Skilling tab's top 10 rows with what each was worked out from (speed, materials, the job's
  count and what cut it, the coins it may use) and the last *Where to fight* and *Upgrades* results. On a phone it
  goes to the share sheet (save to Files, copy, send); on a computer it downloads and is copied. The first tap may
  only load the game data and prices (*Ready – tap again*).
- **Version and updates** – the script's version stands in tiny letters next to your character's name at the top of
  the game. At start (and every 6 hours while the game stays open) the script reads the newest version number from
  GitHub (`package.json`, a few hundred bytes); if there is a newer one the number glows red with *– update*, and a
  tap opens the install link so the script manager can update it. Reload the game afterwards.

The script never buys, equips or queues anything by itself; you always click the game's own buttons.

## Install

1. Install Tampermonkey or Violentmonkey in your browser. On an iPhone, the Orion browser can run Violentmonkey from
   the Firefox add-on store; in Safari, the Userscripts app (by quoid) works too – allow it for milkywayidle.com, open
   the link below in Safari and tap Install in the extension's menu. A browser has its own storage, so link each one to
   your Pi separately (the Pi's link, `#mwia-pi=…`, opened in that browser).
2. Open <https://raw.githubusercontent.com/tarzanz/mwi-combat-advisor/main/dist/mwi-combat-advisor.user.js> and
   confirm the install. Updates come from the same link; "check for updates" in the script manager fetches them.
3. Reload the game. A small round **🧭** button appears at the bottom right (drag it anywhere on a phone).

Pasting `dist/mwi-combat-advisor.user.js` into a new script works too, but then updates are manual.

The script must be running when the page loads (it reads your character from the game's connection), so reload
the game after installing or updating it. It works next to MWITools/Toolasha.

## How it works

- Combat engine: the community [MWICombatSimulator](https://github.com/shykai/MWICombatSimulatorTest) by
  AmVoidGuy/shykai (MIT), copied to `engine/` (see `engine/SOURCE.txt`). It runs in web workers on the game page.
- Game data (items, monsters, zones, abilities) is taken from the game client at runtime, so new patches are picked
  up automatically. Only tables the client lacks fall back to the simulator repository.
- Prices: the game's public `marketplace.json` (lowest ask for buying, best bid for loot value; the Skilling tab
  lets you pick ask or bid for what you sell).
- Every suggestion is simulated several times with different random seeds (many short runs; the current setup gets
  three times as many). A one-sided Welch t-test against the current setup gives the **Sure** column – how certain it
  is that the change really improves your focus. Only suggestions that are at least 90% sure go on the shopping
  list, and a pricier option must also be 90% sure to beat the cheaper one it replaces. Because ~150 suggestions are
  tested at once, some useless ones would pass 90% by luck; so everything promising below 99% automatically gets
  more rounds of fresh runs until none is left that may get more (up to 3× the normal count each) – the button for
  further rounds is only there if any are left.
- **Ruled out early:** every suggestion gets one run first. One that is all but sure (under 2%) to give less than
  the 1% a plan step needs – at both ends of the XP–gold slider, and counting XP or levels – gets no more runs; its
  **Sure** shows ✗. On a test character with decent gear about 30% of the suggestions went out this way (15–20% less
  time for an analysis) and none that would have been on the plan. Skill levels are always run in full.
- **Runs kept in the browser:** every simulation is seeded, so the same job always gives the same result. All runs –
  Upgrades, Where to fight, the loadout box and the Labyrinth – are kept in IndexedDB (up to 20,000, the least
  recently used go first) and taken from there instead of being simulated again: analysing the same setup again
  (after a reload, another budget, *Abilities & triggers only* then the full analysis, the Labyrinth check again)
  takes a second or so. Prices are applied afterwards, so new prices don't need new runs; a new script version or
  game patch starts afresh. Once you change gear every suggestion is a new setup, so that analysis runs in full.

## Limitations

- Solo combat only (no parties, no dungeons). Guild buffs are not modelled by the engine.
- Labyrinth: *Check the rooms*, *What should I improve?* and *Build a loadout* look at combat rooms one at a time.
  *How far do you get?* plays whole runs, but on floors it partly assumes (until your recorded runs show them), with
  no beacons, rewards from a simple rule (5 × the floor a way down, the floor's number a treasure room), and by hand
  as the advisor would play – not as you did: on 2026-12-16 it reached floor 6 in two thirds of the runs and ended
  with ~28 torches where the recorded runs ended on floor 5 with ~2, so it undervalues torches saved (and skip rules
  that save them); a won room is taken to last a minute; a shroud that fails is taken to be lost with the room as it
  was. The level penalty
  fitted to your attempts rests on few tries at first and moves with every run. Enhancing rooms went faster in a
  recorded run than the formula has them (about 6.7 s an action, +5 reached in three). The room rules (no food or drinks, crates, 2 minutes, full HP each room) are the community simulator's, and
  the floors' room levels are a guess. A loadout's skilling gear is read from the loadout as saved (its items at
  their saved +level); slots it leaves empty count as empty. The
  loadout builder adds one change at a time; combinations are only found that way.
- Labyrinth attempt log: a floor's last room (the one whose clearing takes you to the next floor) isn't logged – the
  game sends the next floor instead. How the game reports a lost room isn't seen yet – the log counts a room's fields named
  fail-something (the map shows "Fail: N"), and finds an attempt only when the game sends the room's new state. If
  losses don't show up, a 📋 *Read the game's Labyrinth* after a run shows what the game sends.
- *Fight as* picks one starter weapon; other weapons of the style are tested as upgrades within the budget left after
  it. Levels are counted over a day at today's rate, so a skill you would level past in an hour is still worth a lot.
- At most five enhancement levels per item are tested (those where a higher level also costs more, bought or
  enhanced yourself). House rooms are tested one level up only.
- Ability level-ups need the game's `levelExperienceTable`; if the client lacks it they are skipped (the panel says so).
- New food/drinks use the game's default triggers; your own trigger settings are used for things you already have.
- Trigger changes are tried one at a time against your current ability order; the shopping list applies the best one
  for each ability and food together and simulates the whole list, but combinations are not searched. A changed order
  and changed triggers are worked out separately too. ▶ Fill in has been tried against a stand-in of the game's
  window; in the game it reports what it found if it can't fill it in.
- Results are estimates – a few percent either way is normal.
- The plan train relies on the class names of the MWITools planning tab and the game's action pages; it has only been
  tested against mock-ups of both.
- Skilling: until the price history has 12 hours of an item's sales, its rating rests on prices alone – a calm item
  that sells only a few a day can still look stable. The price history saves how many were sold each hour (the market file's `v`, with the average
  trade price `p`); the sales a day cap how many to make, value what is made past them lower and, by how often
  something sells, rate the market. Until 12 hours of sales are collected nothing caps a job.
- Enhancing: no Observatory/Enhancer upgrades under *Upgrades that pay back*. The Enhancing plan's protection is the
  cheapest on average, not the one with the smallest bad luck. Alchemy: no Unrefine.
  The ⛓ chain makes every material it can (by the fastest source), even where buying one of them would pay better.
- The phone layout has been tested at iPhone size in desktop Firefox, not on a real phone. Keep the screen on while
  an analysis runs: a phone pauses the page in the background.

## Development

```bash
npm install
npm run build                                   # -> dist/mwi-combat-advisor.user.js
npm test -- engine/data path/to/marketplace.json          # analysis logic in Node
node test/browser-test.mjs path/to/marketplace.json /tmp [mwitools.user.js]  # full userscript in headless Firefox
node test/train-browser-test.mjs /tmp                     # plan train against a mock planning tab and game
node test/skilling-browser-test.mjs /tmp                  # Skilling tab against a mock game and market
node test/price-history-test.mjs                          # price-history maths in Node
node test/leveling-test.mjs                               # Enhancing and Alchemy rules in Node
node test/enhance-plan-test.mjs                           # the Enhancing plan (simulated tries, protection, stock)
node test/enhance-loop-test.mjs                           # the enhance ⇄ decompose loop (jobs counted, phases, next round)
node test/market-test.mjs                                 # Market tab rules in Node
node test/make-cost-test.mjs                              # 🔨 make or buy: time counted, how far down the chain, your choices, locked recipes, the plan's tree, +N routes
node test/make-browser-test.mjs /tmp                      # 🔨 the tooltip line, the item menu's button, the Make tab (time, choices, +N routes, 🛒, search, 🚂)
node test/spell-numbers-test.mjs                          # 🧭 a spell's expected heal and damage against the engine's own rolls
node test/patch-2026-12-24-test.mjs                      # the 2026-12-24 patch: tiers, first cooldowns, Dragonbreath, Shield Bash, Provoke, weapons, Action Experience, Challenge Success, talismans
node test/talismans-browser-test.mjs /tmp                 # 🔮 talismans on a phone: the belt's slots, a change from the game, the table of modifiers
node test/spell-tip-browser-test.mjs /tmp                 # 🧭 the line in the ability tooltip: the fight, the open loadout, its drinks
node test/cart-test.mjs                                   # the 🛒 cart: topping up, order, what buy orders fill, two devices merged, the Pi's store
node test/cart-browser-test.mjs /tmp                      # the 🛒 cart end to end: button, list, marketplace bar, buy window (and a Buy Listing's price), fills, moving on, shared through a real Pi
node test/trial-memory-test.mjs                          # the Pi's 🩹 memory: far-off changes wait up to 2 weeks
node test/gear-prune-test.mjs                            # gear no better than what you wear, other styles' abilities
node test/trial-healer-store-test.mjs                    # the Pi's 🩹 store: settle, run once, since
BROWSER_PATH=<chromium> node test/trial-healer-pi-browser-test.mjs <marketplace.json>  # page → Pi runner → tab
node test/market-filter-test.mjs                         # which role the market's gear and books are for
node test/market-filter-browser-test.mjs /tmp            # the market's role / Lv / Can wear row
node test/inventory-sort-browser-test.mjs /tmp            # inventory by worth (Bid · Ask · Off, kept), and the level an item needs on its icon
node test/combat-guide-browser-test.mjs /tmp              # the combat window's drinks-and-food box: its source (⚔ plan / Upgrades), a picked loadout compared
node test/action-time-test.mjs                            # ⏱ job times: what is left, cycles with efficiency, the queue's clocks, the texts
node test/action-time-browser-test.mjs /tmp               # ⏱ by the running job (the game's progress bar) and in the queue's list
node test/alchemy-pool-test.mjs                           # items that transmute alike: the groups, one row, the buy from the cheapest asks of all, books to read
node test/alchemy-pool-browser-test.mjs /tmp              # the group row in the Skilling list: the buy, 🛒 with prices, ⛓ Run chain
node test/prefs-test.mjs                                  # shared settings: merged key by key, the Pi's lead on linking, changes made during a sync kept
node test/prefs-browser-test.mjs /tmp                     # shared settings between two devices through a real Pi: focus slider, items kept, inventory sort
node test/party-finder-test.mjs                           # 🔍 group finder: combat level, group zones, party lists, where to look first
node test/fights-test.mjs                                 # your fights: party sessions, the log's fights with their party, the Pi's store
node test/trial-log-test.mjs                              # 📼 guild trial log: what is kept, the skilling and combat summaries, the Pi's store
node test/auto-run-test.mjs                               # when Auto on the Pi runs 🩹 and 🌀 again: a changed loadout, anything else
node test/guild-trials-test.mjs                           # 🏰 guild trials: the work model against 2026-12-13, where to sign up, live estimate, cheapest credits
node test/allies-test.mjs                                 # 📚 library of players: profiles and trial loadouts kept, classed, merged, as fighters, the Pi's store
node test/healer-test.mjs                                 # 🩹 healer role and guild trial runs: a party fights along, your heals counted, the goals, party zones, party-heal and Revive triggers
node test/party-finder-browser-test.mjs /tmp              # 🔍 group finder in a fake Find Party: one tap one list, marks, group ranking, a trio fight kept
node test/progress-test.mjs                               # 📊 progress points: values, thinning, what changed in a range, the Pi's store
node test/progress-browser-test.mjs /tmp                  # 📊 Progress tab against a real Pi: charts, crosshair, ranges, the page's own point (MOBILE=1: tabs at the bottom)
node test/progress-mobile-browser-test.mjs /tmp           # the same at phone size (390×844), for CI
node test/price-history-browser-test.mjs /tmp             # price history: marketplace box and Skilling warnings
node test/pi-server-test.mjs                              # the Pi's history, server, key and CORS in Node
node test/pi-sync-browser-test.mjs /tmp                   # a browser linked to the Pi: link, merge, orders, jobs, Labyrinth attempts, states, the Pi's combat rooms and simulated runs, Pi down, unlink
node test/labyrinth-combat-test.mjs                        # the Pi's Labyrinth combat run (dist/pi-labyrinth-combat.mjs, after npm run build) and its store (Auto, 6 h, weekly prices)
node test/triggers-test.mjs                               # the trigger advice's rules (an area spell set for more monsters than ever come at once)
node test/combat-plan-test.mjs                             # the ⚔ combat plan on the Pi (dist/pi-combat-plan.mjs, after npm run build) and its store
node test/horizon-test.mjs                                # the 📈 plan in Node: one skill only, blocks, the market's share, coins, tools, clothes, +levels, house, training, cautious prices, no community buffs
node test/horizon-browser-test.mjs /tmp                   # the 📈 plan end to end: snapshot to a real Pi, ▶ Plan now, the tab, the blue dot
node test/version-tag-browser-test.mjs /tmp                # the version next to the name, red when a newer one is out
node test/export-browser-test.mjs /tmp                    # Export for chat: under the inventory, share sheet or download
node test/labyrinth-browser-test.mjs /tmp                 # Labyrinth tab: loadouts per room type, floors, improvements, builder
node test/queue-teas-test.mjs                             # one tea setup for the jobs that share them
node test/queue-teas-browser-test.mjs /tmp               # the 🍵 button by the running job, the loadout's teas, back to the job
node test/loadout-gear-browser-test.mjs /tmp              # Loadouts panel: a skill's gear red and yellow, the picker, the 👕 button
node test/trial-loadout-browser-test.mjs /tmp             # Loadouts panel: the 🩹 advice's slots green, amber, red, the picker, the switch
node test/loadout-advice-browser-test.mjs /tmp            # Loadouts panel: the next fight's loadout simulated, marks, 🛒 8 h / 24 h
node test/labyrinth-skilling-test.mjs                      # Labyrinth skilling rooms: exact clear chance against a simulation
node test/labyrinth-run-test.mjs                           # whole Labyrinth runs: floors learned from recorded states, a run's rules, what takes you further
node test/labyrinth-log-test.mjs                           # Labyrinth attempt log: won, lost, shrouded, the loadout chosen, the XP, the summary
node test/labyrinth-skip-test.mjs                          # skip levels for the Labyrinth automation: the rule, the value, per room type
node test/labyrinth-live-test.mjs                          # 🧭 live chance in a Labyrinth room: skilling from the game's progress, a fight's state
node test/labyrinth-from-test.mjs                          # 🧭 a fight from where it stands: abilities still cooling down aren't cast
node test/labyrinth-live-browser-test.mjs /tmp            # 🧭 the line under the progress bar: skilling rooms, a fight simulated as it stands
node test/labyrinth-shop-browser-test.mjs /tmp            # 🛒 the shop one level up each by tokens a run, the skip rules – with a Pi simulating the runs
node test/labyrinth-skill-loadouts-test.mjs                # Labyrinth: skilling rooms with the automation's / best loadout, the shop's combat upgrades
MOBILE=1 node test/browser-test.mjs …                     # any browser test at iPhone size with a touch screen
BROWSER_PATH=/path/to/chromium node test/skilling-browser-test.mjs /tmp  # any browser test in Chromium instead of Firefox
```

Installed scripts update from `dist/` on `main`, so a release is: bump `version` in `package.json`, `npm run build`,
commit and push.

To update the engine, compare `src/combatsimulator` in the simulator's repository with `engine/` and take over what the
game changed: `engine/` has changes of its own (`engine/SOURCE.txt`), and the simulator's branches come and go.
