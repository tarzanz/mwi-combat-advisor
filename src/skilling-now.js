// You as the game has you now, for weighing jobs: every skill in its loadout's gear (skilling-loadouts.js).

import { getClientData } from "./game-data.js";
import { state } from "./game-state.js";
import { skillType, skillingCharacter, whoFor } from "./skilling.js";
import { whoByLoadout } from "./skilling-loadouts.js";

const kept = { character: null, at: 0, data: null, who: null };

export function whoNow() {
    const data = getClientData();
    if (!kept.who || kept.character !== state.character || kept.at !== state.updatedAt || kept.data !== data) Object.assign(kept, { character: state.character, at: state.updatedAt, data, who: whoByLoadout(state.character, state.items, data) });
    return kept.who;
}

// You as you are, in what you wear and with the teas in the slots: for the job running now.
export const whoWorn = () => skillingCharacter(state.character, state.items, getClientData());

// You at one skill only (Enhancing's costs, also for the Pi): its gear in the plain fields.
export function whoAt(skill) {
    const { own, ...who } = whoFor(whoNow(), skillType(skill));
    return who;
}
