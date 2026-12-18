import { fill } from "./data-shim.js";
import { runLabyrinthFrom, runLabyrinthSim, runSim, runTrialSim } from "./sim-core.js";
import { spellNumbers } from "./spell-numbers.js";

self.onmessage = async (event) => {
    const message = event.data;
    if (message.type === "init") {
        fill(message.data);
        self.postMessage({ type: "ready" });
        return;
    }
    if (message.type === "sim") {
        try {
            const result = message.job.spells ? spellNumbers(message.job) : message.job.trial ? await runTrialSim(message.job) : message.job.from ? await runLabyrinthFrom(message.job) : message.job.monsterHrid ? await runLabyrinthSim(message.job) : await runSim(message.job);
            self.postMessage({ type: "result", id: message.id, result });
        } catch (error) {
            self.postMessage({ type: "error", id: message.id, error: String(error?.stack || error) });
        }
    }
};
