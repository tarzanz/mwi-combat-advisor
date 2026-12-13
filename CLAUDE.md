# Working in this repository

- Commit and push directly to `main`. Do not create feature branches or pull requests unless asked.
- Each release bumps `version` in `package.json`, rebuilds `dist/` (`npm run build`) and updates `README.md`;
  the commit message ends with the version, e.g. `(v0.35.1)`.
- Before pushing, run the unit tests (`node test/*-test.mjs`) and the browser test of what changed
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
