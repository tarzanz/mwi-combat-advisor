import CombatEvent from "./combatEvent";

class FortifyExpirationEvent extends CombatEvent {
    static type = "fortifyExpiration";

    constructor(time, stacks, source) {
        super(FortifyExpirationEvent.type, time);
        this.stacks = stacks;
        this.source = source;
    }
}

export default FortifyExpirationEvent;
