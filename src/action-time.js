// How long the jobs in the game's queue take (pure; action-time-ui.js draws it
// by the running job and in the queue's list). A job of N counts takes N /
// (1 + efficiency) cycles (efficiency repeats a cycle's count); the running one
// is through part of its cycle already.

// What a job still has to do: Infinity for one without a count.
export function remainingCount(job) {
    if (!job?.hasMaxCount) return Infinity;
    return Math.max(0, (Number(job.maxCount) || 0) - (Number(job.currentCount) || 0));
}

// How many actions the materials last: the scarcest decides. uses: [{ hrid, mean }] an
// action (job-materials.js inputUse); held(hrid): what you have. Infinity without materials.
export function materialCount(uses, held) {
    return (uses || []).reduce((least, use) => (use.mean > 0 ? Math.min(least, Math.floor((held(use.hrid) || 0) / use.mean + 1e-9)) : least), Infinity);
}

// Seconds a job takes: null when its timing isn't known, Infinity without a count.
// timing: { cycleSeconds, efficiency }; cycleLeft: what is left of the running cycle.
export function jobSeconds(count, timing, cycleLeft = null) {
    if (!Number.isFinite(count)) return Infinity;
    if (!(timing?.cycleSeconds > 0)) return null;
    if (count <= 0) return 0;
    const cycles = Math.max(1, count / (1 + Math.max(0, Number(timing.efficiency) || 0)));
    const left = Number.isFinite(cycleLeft) && cycleLeft >= 0 ? Math.min(cycleLeft, timing.cycleSeconds) : timing.cycleSeconds;
    return left + (cycles - 1) * timing.cycleSeconds;
}

// The queue, the running job first: each job's seconds, and when it is done
// (null after a job without a count or one whose timing isn't known).
// timingOf(job, index) -> { cycleSeconds, efficiency, cycleLeft } or null.
// countOf(job, index): what a job without a count can still do (an alchemy job runs out
// of its item, a production job of its materials), else Infinity.
export function queueTimes(jobs, timingOf, now = Date.now(), countOf = remainingCount) {
    let at = now;
    let known = true;
    return (jobs || []).map((job, index) => {
        const timing = timingOf(job, index);
        const count = countOf(job, index);
        const seconds = jobSeconds(count, timing, timing?.cycleLeft ?? null);
        const out = { id: job.id, count, held: !job.hasMaxCount && Number.isFinite(count), seconds, doneAt: null, after: known ? null : "earlier" };
        if (known && Number.isFinite(seconds)) {
            at += seconds * 1000;
            out.doneAt = at;
        } else known = false;
        return out;
    });
}

// 38s / 12m / 2h 14m / 3d 4h.
export function durationText(seconds) {
    if (seconds === Infinity) return "∞";
    if (!Number.isFinite(seconds)) return "?";
    const s = Math.max(0, Math.round(seconds));
    if (s < 60) return `${s}s`;
    const m = Math.round(s / 60);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    if (h < 24) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
    return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// When it is done, by the clock: 14:32, tomorrow 02:10, Tue 14:32 (in the week), else a date.
export function clockText(at, now = Date.now()) {
    const d = new Date(at);
    const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    const day = (t) => {
        const x = new Date(t);
        return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    };
    const days = Math.round((day(at) - day(now)) / 86400000);
    if (days <= 0) return hm;
    if (days === 1) return `tomorrow ${hm}`;
    if (days < 7) return `${d.toLocaleDateString("en-GB", { weekday: "short" })} ${hm}`;
    return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })} ${hm}`;
}
