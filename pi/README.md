# MWI Advisor price history on a Raspberry Pi

A small server (Node, no dependencies, in Docker) that fetches the game's market
file every 10 minutes around the clock, keeps every new one, and sends linked
browsers the hours they lack. Browsers still save prices themselves; the Pi's
hours replace theirs, theirs fill in where the Pi has none (while it was down).
Switched on, it also keeps what your devices see of your own market orders, to
judge the listing prices by later (see *Your orders*), shares your job results
and purchases between your devices (see *Job results*), and works out the 📈
N-day plan for your character (see *The 📈 plan*).

- **Data** in `pi/data/`: `raw/<date>/<timestamp>.json.gz` – every market file
  as it came (about 0.6 MB a day, 220 MB a year; the backup, from which
  everything can be recomputed) – and `state/` – the same hourly (two weeks) and
  daily (a year) records the userscript keeps (about 7 MB + 12 MB a year) – and,
  with orders on, `orders/<month>.jsonl`.
- **Access**: `GET /history` needs the key (`Authorization: Bearer <key>`) and
  answers only the game's sites (CORS). `GET /status` says only whether it runs
  and how new its prices are. Nothing is written from outside – except, when you
  switch it on, `POST /orders` (the same key, the same sites; only order events,
  at most 500 a request, kept apart from the prices) and `POST /jobs` (job results
  and purchases, at most 300 a request); `GET /jobs` then reads them back; and
  `POST /labyrinth` (Labyrinth attempts, at most 300 a request), read back with
  `GET /labyrinth`; and `POST /labyrinth/states` (the game's Labyrinth states, at
  most 20 a request of 64 kB each) and `POST /labyrinth/sim` (what whole
  Labyrinth runs are simulated from; `GET /labyrinth/sim` reads the result), and
  `POST /labyrinth/combat` and `/labyrinth/combat/data` (the loadouts and the game's
  data the Labyrinth combat run works from; `GET /labyrinth/combat` reads it),
  and `POST /combat-plan` (the ⚔ combat plan's settings; `GET /combat-plan` reads the plan),
  and `POST /trial-healer` (what the 🩹 Trial healer's analysis starts from; `GET /trial-healer` reads it).
- **Secrets** stay on the Pi: the key in `pi/.env` (not in git). Each browser gets
  it once from a link and keeps it in its own storage for the game's site.

## Set up

1. Clone the repository on the Pi, then in it:
   ```sh
   cd pi
   mkdir -p data
   # a new key into .env (see .env.example):
   echo "MWIA_KEY=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')" > .env
   # if your user is not 1000:1000 (id -u / id -g), also: echo "MWIA_UID=$(id -u)" >> .env; echo "MWIA_GID=$(id -g)" >> .env
   docker compose up -d --build
   curl -s http://127.0.0.1:8787/status
   ```
   (`MWIA_UID`/`MWIA_GID` are read by compose from `.env` in this folder.)
2. **Cloudflare Tunnel**: a public hostname (e.g. `mwi-history.example.com`) to
   `http://localhost:8787`. If `cloudflared` itself runs in Docker without host
   networking, point it at the host instead (or put both on one Docker network and
   use `http://mwia-history:8787`). Keep caching off for it (the server sends
   `Cache-Control: no-store`). Optional: a Cloudflare rate-limit rule on the hostname.
3. **Link each browser** (phone, computer): print the link and open it once in the
   browser where you play:
   ```sh
   docker compose exec mwia-history node pi/server.mjs link https://mwi-history.example.com
   ```
   It must open in *that* browser, with the userscript manager: tapping it in a chat
   app may open Safari or an in-app browser instead, so copy it and paste it into the
   address bar. The game opens, the script saves address and key and takes them out
   of the address bar. The link carries the key: wherever it is pasted keeps it too. In the marketplace, the price box (*Chart and details*) then says
   *From your Pi …*, with **↻ Read Pi** and **Unlink Pi**.

## Run it

- Update: `git pull && docker compose up -d --build` (in `pi/`).
- Logs: `docker compose logs -f`. A failed market fetch also shows in the browser's box.
- New key: put a new one in `.env`, `docker compose up -d`, and open a new link on each device.
- Recompute the history from the raw files (e.g. after a change in how it is
  computed): `docker compose stop && docker compose run --rm mwia-history node pi/server.mjs rebuild && docker compose start`.
  Browsers notice and read it all again. Market files that came while it was stopped are missed.
- Backup: copy `pi/data/raw/`, `pi/data/orders/` (and `.env`) somewhere else now and then.
- The history as CSV, with what sold in every hour (the browser's export gives it per day):
  `docker compose exec mwia-history node pi/server.mjs csv > history.csv`.

## The 📈 plan

Switched on with the orders (`MWIA_ORDERS=1`). Each linked device sends what the
game says about your character – a snapshot: levels, XP, buffs, teas, tools,
clothes, coins, and the plan's settings – at most every 30 minutes (`POST /snapshot`), and
after a game patch the part of the game's data the plan needs (under 1 MB). The
Pi works the plan out at most every 4 hours, from the newest snapshot and its
own usual prices (10 minutes after the first snapshot or a game patch, at once
with ▶ Plan now); the devices read it
with `GET /plan?character=<id>`.

- The planning runs as a process of its own (`pi/planner.mjs`) at the lowest
  priority (nice 19), so anything else on the Pi goes first; one plan at a time,
  with at most 384 MB of heap, given back when it is done (up to about two
  minutes on a Pi 4 for 90 days – 30 days take about a third of that). While the
  Pi's load is above its number of cores it waits 10 minutes (up to two hours).
- Files in `data/plan/`: `game-data.json` (the game's data as sent), `prices.json`
  (the usual prices of the last run), and per character `snapshot.json`,
  `plan.json` and `status.json` (when it last ran, how long it took, the error if
  it failed, when it runs next).
- Logs: `plan <character>: done in … ms`, or why it failed.

## Your orders

Off by default. With `MWIA_ORDERS=1` in `.env` (then `docker compose up -d`) every
linked device sends what it sees of your market orders: after each read of the Pi,
and a minute after a change. Each line in `data/orders/<month>.jsonl` is one event:

- `kind`: `seen` – an order first seen or changed (filled more, done) – or `gone` –
  missing from the game's full list while it was open (how it ended isn't known).
- `order`: `id`, `item`, `level`, `side`, `price`, `quantity`, `filled`, `status`, `done`;
  `raw`: the game's own fields as they came (plain values only).
- `at`: when the device saw it (its clock, ms), `received`: when it came (the Pi's),
  `device`: a random id and the kind of device. Each device sends its own events, so
  an order shows up from each device that saw it – the earliest `at` is the closest.
- `prediction`, on the first event of an order placed within 15 minutes of a listing
  window for the same item, side and +level: what that window said – `quantity`,
  `best`, `othersBest`, `takenPerHour`, `usual`, every button (`match`, `wall`, and
  `h` 1/8/24 with `price`, `under` (one step past it), `chance`, `windows`, `need`,
  or `why` there was none) and `clicked`, the button used if any.

The devices only see your orders while the game is open: an order that fills while
every device is closed shows up filled at the next look. Between two looks the
market file (`raw/`, or the CSV above) tells when the lowest ask passed its price.
To judge the <1h/<8h/<24h prices, compare an order's `prediction` with the time
from its first event to the one where `filled` reached 70% of `quantity`.

## Job results

Switched on with the orders (`MWIA_ORDERS=1`). Under each job in the game's *Loot &
XP Log* the userscript works out what the job really gave; those results, and what
your buy orders cost, go to the Pi and back to every linked device, so a purchase
made on one device counts for a job seen on another and each device shows the same.
Each line in `data/jobs/<month>.jsonl` is one record, as the device sent it plus
`device` and `received`:

- `kind: "report"`, `key` (the log entry: the game's action id and start), `report`:
  the result – `name`, `actionHrid`, `item`, `endedAt`, `hours`, `actions`, `made` and
  `used` (item, quantity, unit price, total; `bought`: how many at what you paid),
  `revenue`, `cost`, `teas`, `profit`, `margin`, `perHour`, and `forecast`: the advice
  for the same actions and where the result differed (`parts`).
- `kind: "purchase"`, `uid` (the buy order's id), `purchase`: `key` (item and +level),
  `filled`, `cost` (what all filled cost), `at` (first seen filling), `timed` (seen as it
  filled, not only after), `estimate` (bought at once: priced up the order book seen).

For a log entry the result that saw more of the job wins (more actions, a later end);
for a buy order the one that saw more of it filled. `GET /jobs?after=<seq>` sends the
ones kept since (each kept record gets the next `seq`).

## The 🛒 cart

Switched on with the orders (`MWIA_ORDERS=1`). Each linked device sends its whole
cart (`POST /cart` with `character` and `cart`) a few seconds after a change and
when the cart is opened; the Pi merges it with what it has and sends the result
back, item by item – the later change wins, and a removed item stays a month as a
tombstone so the removal reaches every device. `GET /cart?character=<id>` reads it.
Kept in `data/cart.json`, one cart per character (at most 20).

## Your settings

Switched on with the orders (`MWIA_ORDERS=1`). One document for all your devices,
`{ v: { key: value }, at: { key: when it changed } }` – the advisor's settings as
`s.<name>` (`s.skillingGold`, `s.goldWeight`, `s.cplanDays` …), `keep`,
`loadoutPurpose` and `invSort`. A device sends it (`POST /prefs` with `prefs`) a few
seconds after a change, on each sync and when the page comes back; the Pi merges it key
by key (the later change wins, the Pi's on a tie) and sends the result back, which the
device takes. A device's first sync stamps its values 0, so the Pi's lead. `GET /prefs`
reads it. Kept in `data/prefs.json`; to change a value by hand, stop the server and give
it an `at` later than now.

## 🔔 Your one-offs sold

Switched on with the orders and `MWIA_NOTIFY_URL` in `.env`. The Pi watches the sell
orders of the one-offs you follow (📒 in the 💎 tab, from your settings) and POSTs a
notice there – JSON `{ title, message, kind, item, level, price, ask }` – when one has
sold (a device saw it filled, or the hourly market file's lowest ask for it is above
your price) or is undercut (a lower ask), each once per order (`data/sale-watch.json`).
With Home Assistant: an automation with a webhook trigger (`local_only` is fine when the
container reaches Home Assistant on your network) that sends `trigger.json.title` and
`trigger.json.message` to your phone; `MWIA_NOTIFY_URL=http://<home assistant>:8123/api/webhook/<id>`.

## 📊 Progress

Switched on with the orders (`MWIA_ORDERS=1`). Each linked device sends a point an
hour while the game is open (`POST /progress` with `character` and `points`): `at`,
`lv` and `xp` per skill, and `w` – what you own in coins at the best bid: `coins`,
`inv` (inventory), `eq` (worn), `list` (market orders). One line a point in
`data/progress/<character>.jsonl`; `GET /progress?character=<id>` sends them thinned
(every hour's last for two weeks, then every day's last), and the file is rewritten
thinned when it has grown past 3,000 lines.

## Labyrinth attempts

Switched on with the orders (`MWIA_ORDERS=1`). Every room you fight or skill in the
Labyrinth, as the userscript saw it change; each line in `data/labyrinth/<month>.jsonl`
is `{ attempt, device, received }`, with `attempt`:

- `uid` (the same on every device: character, run start, floor, row, column, and
  `loss` and the fail count, or `end`), `at`, `late` (found on login: it happened
  while the game was closed, so what you had is the last seen before), `run`.
- `floor`, `row`, `col`, `type` (`combat` or `skilling`), `what` (the monster or
  skill), `level` (the room's), `outcome` (`win`, `loss`, `shroud`, or `cleared`
  when it can't be told from a shroud), `fails` (the room's fail count then).
- `levels` (combat skills, or the room's skill), `loadout` (the one the game's
  automation puts on for this room: `id`, `name`, `gear` per slot as
  `item+level`, `abilities`, `food`, `drinks`), `worn` (what you wore), `crates`
  (tea, coffee, food), `shop` (the Labyrinth upgrades' levels).
- `predicted`: the advisor's chance – combat `{ win, how: "check", best,
  bestName, checkedAt, forChosen }` (from its last check, with the loadout it
  found best; `forChosen`: the one chosen), skilling `{ win, how: "formula",
  success, tries, needed }`.

Each `uid` is kept once. `GET /labyrinth?after=<seq>` sends the ones kept since, a
thousand at a time (`more` when there are others).

### The game's Labyrinth states

Every state of the Labyrinth the game sent a device, whole: one line per state in
`data/labyrinth/states-<month>.jsonl`, `{ uid, state, device, received }`, with
`state`:

- `uid` (character, run start and a fingerprint of the state: each is kept once,
  whichever device sent it), `at`, `late` (it came with the login).
- `labyrinth`: what the game sent – the floor, its rooms row by row (`null`: not
  in sight yet) with their type, monster or skill, level, fails and whether they
  are cleared, and the run's other fields as they are.
- `levels` (every skill), `shop` (the Labyrinth upgrades and caps), `setting`
  (the Labyrinth settings: loadouts per room, automation), `supplies` (torches,
  shrouds, beacons and crates in the inventory).

They are only written, never sent back: what the simulation of whole runs learns
the floors' layout from.

### Whole runs, simulated

`POST /labyrinth/sim` with `{ request }` (what the Labyrinth tab's *▶ Simulate
runs* sends: the character's id and name, every skill's level and buffs, the
combat rooms' win curves of its last check, supplies, the shop's upgrades, tokens
and the automation settings – at most 1 MB) starts `pi/labyrinth-sim.mjs` in a
process of its own (nice 19, 256 MB heap), after the 📈 plan if that is running:
the Pi's heavy jobs go one at a time. It plays 2000 runs of the character as it
is and of every change tried (`MWIA_LAB_RUNS` sets another number), on floors
learned from the states above, with the skilling rooms' level penalty fitted to
the character's logged attempts. `GET /labyrinth/sim?character=<id>` reads the
newest result and how the job stands (`running`, `queued`, `error`, `ms`).

    data/labyrinth/sim/<character>/request.json   what a device sent last
    data/labyrinth/sim/<character>/result.json    the newest result
    data/labyrinth/sim/<character>/status.json    { at, ms, error, running }

### The combat rooms, when your loadouts or combat levels change

`POST /labyrinth/combat` with `{ request, now, sig, loadout }` (what the userscript sends when
your loadouts change: the character's id and name, every combat and Labyrinth
loadout as the advisor builds it – gear, abilities, levels, buffs, the gear in the
inventory – the crates, the accuracy, budget and spending, and the character's
skilling levels and buffs for enhancing costs; at most 3 MB) keeps the request.
`POST /labyrinth/combat/data` takes the game's data, gzipped `{ hash, data }` (at
most 8 MB; sent once a game patch). `sig` stands for everything that changes the result (not the
experience, skilling levels, buff timers, how many of a piece you hold, or what you happen to wear
now), `loadout` for only what you chose: gear, talismans, abilities, triggers, food and drinks of each
loadout, the crates and the settings. With **Auto** on (the synced setting) `pi/auto-run.mjs` says when
it is worked out again, the same for 🩹 below: a changed `loadout` once it has been still for 3 minutes,
at most every 6 hours; anything else at most once a day; both counted from the last run's start (▶
too), against what that run was for – changed back, nothing runs. A waiting run outlives a restart.
A game patch queues one the same way, and a run
a week old is done again at night at `MWIA_LAB_COMBAT_HOUR` (UTC, default 3) for the prices; no
other nightly run. At once with `now` (▶ Run on the Pi), or when a character has no result yet,

`dist/pi-labyrinth-combat.mjs` (built from `pi/labyrinth-combat-entry.js` by
`npm run build`: the advisor's code and the combat engine bundled for Node) works
out *Check the rooms*, *What should I improve?* and a *Build a loadout* for each
loadout in use, in a process of its own (nice 19, 384 MB heap) with
`MWIA_LAB_COMBAT_WORKERS` threads (when not set 3 while 500 MB of swap is free,
else 2; 256 MB heap each; about 120 MB in all with 2, a thread more ~40 MB), never beside the 📈 plan or the run simulation,
and not while the Pi's load is above its cores. Prices are the newest market file
the Pi fetched. `GET /labyrinth/combat?character=<id>` reads the newest result (written
as each part is done) and how the run stands (`running` with `progress`, `queued`,
`error`, `ms`, `requestAt`, `startsAt`).

    data/labyrinth/combat/game-data.json.gz        the game's data as a device sent it
    data/labyrinth/combat/sim-cache.json.gz        the rooms simulated so far (up to 60 000 runs, any character),
                                                   kept between nights: an unchanged loadout isn't simulated again;
                                                   another script version or game patch drops it
    data/labyrinth/combat/<character>/request.json  what a device sent last
    data/labyrinth/combat/<character>/result.json   the newest result
    data/labyrinth/combat/<character>/progress.json how far a run has got
    data/labyrinth/combat/<character>/status.json   { started, at, ms, error, sig, loadout }

### The 🩹 Trial healer, whenever your setup changes

The page builds what the Trial healer's analysis starts from – you in the healer loadout, the party
(the 📚 library's players, fitted copies for the rest), the week's combat trial, the budget – every
couple of minutes and, with **Auto** on (▶ Run on the Pi sends it at once), `POST /trial-healer` sends
`{ character: { id }, input, sig, loadout, version, now }` (at most 3 MB; ~200 kB for 21) when it changed:
the loadout at most every 5 minutes, anything else at most every hour. When it is run is
`pi/auto-run.mjs`'s to say, as above: your healer loadout, budget, accuracy or + Tank 3 minutes after the
last change and at most every 6 hours; levels, the party and the trial at most once a day; at once with
`now`. The same input is never run twice.
`dist/pi-trial-healer.mjs` (from `pi/trial-healer-entry.js`) runs `analyzeUpgrades` with role
"trial" – each run the mean of 8 attempts and at least 6 runs of yours (the browser: 4 and 4) – in
a process of its own (nice 19, 384 MB heap, `MWIA_TRIAL_HEALER_WORKERS` threads, default 2), never
beside the other heavy jobs, with the same memory guard as the combat plan. About an hour for a
party of 21 before v0.135.0 left out gear and abilities of another style and dominated gear (~300 changes instead of ~900). `GET /trial-healer?character=<id>&since=<at>` reads how it stands and the result (left
out when it is no newer than `since`); the page keeps it in memory only.

    data/trial-healer/<character>/input.json     { input, sig, loadout, at, version }
    data/trial-healer/<character>/result.json    the newest analysis (raw, rated in the page)
    data/trial-healer/<character>/progress.json  how far a run has got
    data/trial-healer/<character>/status.json    { started, at, ms, error, sig, loadout }

### The ⚔ combat plan, every night

`POST /combat-plan` with `{ character: { id }, settings, version, now }` (style, melee
type, days, coins to keep, charms, the loadout to build in; at most 64 kB) keeps the
settings; new settings, `now` or a character without a plan start a run. Every night at
the same hour as the Labyrinth's combat run (after it), `dist/pi-combat-plan.mjs` (built
from `pi/combat-plan-entry.js`) works the plan out from the Labyrinth's loadouts and game
data, the 📈 plan's snapshot (coins) and best plan (skilling's gold a day) and the newest
market file – in a process of its own (nice 19, 384 MB heap) with `MWIA_COMBAT_PLAN_WORKERS`
threads (default 2), never beside the other heavy jobs. About 150–200 MB and an hour for a
level-60 character. It starts only with 250 MB of swap free and is stopped when swap falls under
60 MB or available memory under 150 MB (the Pi has rebooted when swap ran out); a run stopped
so is tried again once there is room. `GET /combat-plan?character=<id>` reads the plan, the settings and how
the run stands.

    data/combat-plan/<character>/settings.json  { settings, at, version }
    data/combat-plan/<character>/result.json    the newest plan
    data/combat-plan/<character>/progress.json  how far a run has got
    data/combat-plan/<character>/status.json    { started, at, ms, error }
