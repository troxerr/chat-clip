"use strict";

// Opt-in timings for slow jobs (CLIPSPIKE_TIMINGS=1). Each stage reports when it
// starts as well as when it ends, so a job that is stopped shows where it was.
function createStageTimer({ enabled, emit, now = () => performance.now() }) {
  return async function stage(name, work) {
    if (!enabled) return work();
    const started = now();
    emit("vod-stage", { name, state: "start" });
    let ok = false;
    try {
      const result = await work();
      ok = result?.ok !== false && !(result?.code > 0);
      return result;
    } finally {
      emit("vod-stage", { name, state: "end", ok, ms: Math.round(now() - started) });
    }
  };
}

// Folds the events into one row per stage. A stage without `ms` never finished.
function recordStage(stages, event, elapsedMs) {
  if (event.state === "start") {
    stages.push({ name: event.name, startedAtMs: elapsedMs });
    return;
  }
  const open = stages.findLast(entry => entry.name === event.name && entry.ms === undefined);
  if (open) Object.assign(open, { ms: event.ms, ok: event.ok });
}

module.exports = { createStageTimer, recordStage };
