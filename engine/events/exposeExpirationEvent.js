import CombatEvent from "./combatEvent";

class ExposeExpirationEvent extends CombatEvent {
    static type = "exposeExpiration";

    constructor(time, source) {
        super(ExposeExpirationEvent.type, time);
        this.source = source;
    }
}

export default ExposeExpirationEvent;
