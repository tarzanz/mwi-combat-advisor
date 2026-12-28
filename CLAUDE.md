# Working in this repository

- Commit and push directly to `main`. Do not create feature branches or pull requests unless asked.
- Each release bumps `version` in `package.json`, rebuilds `dist/` (`npm run build`) and updates `README.md`;
  the commit message ends with the version, e.g. `(v0.35.1)`.
- Tests run on GitHub Actions (`.github/workflows/tests.yml`: every browser test its own job with Chrome, the unit
  tests, the simulator with `test/fixtures/marketplace.json`), not on the Pi – it is slow, short of memory and busy
  with the Labyrinth and planner runs. Push the release to a `ci/<topic>` branch first, watch it
  (`gh run watch <id> --exit-status`), and when it is green push the same commit to `main`
  (`git push origin HEAD:main`), then delete the branch. A failed job's screenshots are its `shots-<test>` artifact.
  Never force-push (`git push -f`/`--force`) and never rewrite pushed commits (`--amend`, rebase): a fix after a CI
  run is a new commit pushed normally to the same `ci/<topic>` branch; something entirely new gets a new branch
  (`ci/<topic>-2`).
  A single quick test may still be run locally while working
  (`BROWSER_PATH=<chromium> node test/<name>-browser-test.mjs <screenshot-dir>`).

## Principles for the advisor

- **Your choices follow you between devices.** Anything the player sets or plans (settings, targets, choices such as
  the shrine planner's levels or which loadouts are for the Labyrinth) is kept in localStorage *and* synced through the
  Pi with the shared settings (`src/synced-prefs.js` → `POST/GET /prefs`). Add a new kind of choice there (a key in
  `STORED` and in `currentPrefs`) instead of keeping it in memory or on one device only. Keep it small: settings
  and choices, not data the advisor can work out again, caches or logs (those have their own Pi stores when they
  are worth keeping at all).
- **Short in the game, more on a tap.** Show the result, not the sums: one line with the answer where it is used
  (in the game's own window for it if possible), the explanation or the table behind a tap (`<details>`, a title).
  Match the game's look (`font: inherit`), and fill in the game's own fields where that saves the player work –
  but the button that sends something (Save, Exchange, Upgrade, Buy) is always the player's tap.
- **Made for an iPhone as much as a computer.** Every view must work at 390 px wide (the panel fills the screen there,
  tabs at the bottom) as well as in a desktop browser. Keep things dense: a list item is one or two lines (name and
  numbers on the first, the status or advice on the second, small buttons on the right – `.mwia-rows`/`.mwia-row`),
  not a card with a label per cell; long notes go in a `title` or behind `<details>`. A wide table that becomes
  `.mwia-wide` cards on a phone is fine for a few rows of numbers, not for long lists. Check new or changed views
  with a screenshot at 390×844 (`MOBILE=1` in the browser tests) as well as on a desktop.
- **Fit into the game's windows without changing them.** A line added to the game's UI goes inside an existing text
  column (under the job's text) or as a row of its own above the window's buttons – never as an extra flex item in
  one of the game's rows: a popup the game sizes to its content (the queue list) grows by the added text's width,
  off the screen on a phone. A line in such a popup gets `contain: inline-size` so it never widens it. Check it in
  the browser test: the line sits inside its row, and the game's box is as wide with it as without it.
- **Don't repeat the game.** Leave out what the game already shows (a job's "∞ times", the count in its box) and say
  only what it doesn't (the time, the level it reaches).
- **Nothing changes by itself.** Opening a window never fills in or changes a game field; a kept choice (a target
  level, the hours of fights) is offered as a button the player taps. Typing in the advisor's own field may fill the
  game's field it belongs to – that sends nothing.
- **One calculation everywhere.** Numbers in the game's windows come from the same functions as the tabs
  (`evaluateAction`, `advisedTeas`, …), so the window and the tab never disagree. A job yet to start is worked out
  with the teas the 🍵 box advises for it (the player queues it and switches teas after); what is already running or
  queued, with the teas in the slots now.
- **Same words and formats.** UI text in English and short; numbers `toLocaleString("en-US")`; times and clocks with
  `durationText`/`clockText` (`⏱ 35m · 16:50`); profit and XP rates always per day (`/day`), never per hour;
  each feature its emoji as its mark (⏱ times, 🎯 level, 🍵 teas,
  🛒 cart, 🔨 Make).
- **iPhone details.** A text input's font is at least 16 px (Safari zooms in on a smaller one); boxes added to the game
  set `text-size-adjust: 100%`; a `title` needs `enableTapTips` on its box, as a phone has no hover.
