# Built from the repository root (the history code is shared with the userscript):
#   docker compose -f pi/docker-compose.yml up -d --build
# Every file copied below must also be let through in /.dockerignore.
FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src/price-history.js src/history-wire.js src/cart.js src/progress.js src/prefs.js src/fights.js src/trial-log.js ./src/
# The 📈 plan's maths, the same files as the userscript's Skilling tab.
COPY src/horizon.js src/skilling.js src/skilling-upgrades.js src/levels.js src/alchemy.js src/alchemy-chain.js src/enhancing.js ./src/
# The Labyrinth run simulation, the same files as the userscript's Labyrinth tab.
COPY src/labyrinth-run.js src/labyrinth-skilling.js src/labyrinth-shop.js ./src/
# The Labyrinth's combat rooms every night: the advisor's code and the engine, bundled by build.mjs.
# The ⚔ combat plan every night too, bundled the same way.
COPY dist/pi-labyrinth-combat.mjs dist/pi-combat-plan.mjs dist/pi-trial-healer.mjs ./dist/
COPY pi/history-store.mjs pi/order-store.mjs pi/sale-watch.mjs pi/job-store.mjs pi/labyrinth-store.mjs pi/plan-store.mjs pi/planner.mjs pi/labyrinth-sim-store.mjs pi/labyrinth-sim.mjs pi/labyrinth-combat-store.mjs pi/combat-plan-store.mjs pi/trial-healer-store.mjs pi/one-at-a-time.mjs pi/auto-run.mjs pi/cart-store.mjs pi/prefs-store.mjs pi/progress-store.mjs pi/fights-store.mjs pi/trials-store.mjs pi/allies-store.mjs pi/server.mjs ./pi/
ENV MWIA_DATA=/data PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=5m --timeout=10s CMD wget -qO- http://127.0.0.1:8787/status >/dev/null || exit 1
CMD ["node", "pi/server.mjs"]
