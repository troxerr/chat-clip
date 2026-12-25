"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { createStageTimer, recordStage } = require("../lib/stage-timer.js");

test("stage timings show finished, failed and unfinished stages", async () => {
  const stages = [];
  let clock = 0;
  const emit = (type, event) => { assert.equal(type, "vod-stage"); recordStage(stages, event, clock); };
  const stage = createStageTimer({ enabled: true, emit, now: () => clock });
  assert.equal(await stage("cut", async () => { clock += 1500; return "done"; }), "done");
  await stage("reframe", async () => ({ ok: false }));
  await assert.rejects(stage("download", async () => { throw new Error("offline"); }), /offline/);
  stage("transcribe", () => new Promise(() => {}));
  assert.deepEqual(stages, [
    { name: "cut", startedAtMs: 0, ms: 1500, ok: true },
    { name: "reframe", startedAtMs: 1500, ms: 0, ok: false },
    { name: "download", startedAtMs: 1500, ms: 0, ok: false },
    { name: "transcribe", startedAtMs: 1500 }
  ]);
});

test("stage timings stay silent unless enabled", async () => {
  const stage = createStageTimer({ enabled: false, emit: () => assert.fail("emitted while disabled") });
  assert.equal(await stage("cut", async () => 7), 7);
});
