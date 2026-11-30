const test = require("node:test");
const assert = require("node:assert/strict");
const { monotonicNow, trialDaysLeft, DAY_MS } = require("../lib/trial.js");

test("monotonicNow ignores a clock set back beyond tolerance but accepts small corrections", () => {
  assert.equal(monotonicNow(1000, NaN), 1000);
  assert.equal(monotonicNow(5000, 1000), 5000);
  assert.equal(monotonicNow(1000 * 60 * 60, 1000 * 60 * 60 * 24), 1000 * 60 * 60 * 24);
  assert.equal(monotonicNow(1000 * 60 * 60 * 24 - 60000, 1000 * 60 * 60 * 24), 1000 * 60 * 60 * 24);
});

test("trialDaysLeft counts whole elapsed days and never goes negative", () => {
  assert.equal(trialDaysLeft({ startedMs: 0, nowMs: 0, trialDays: 7 }), 7);
  assert.equal(trialDaysLeft({ startedMs: 0, nowMs: 6.9 * DAY_MS, trialDays: 7 }), 1);
  assert.equal(trialDaysLeft({ startedMs: 0, nowMs: 30 * DAY_MS, trialDays: 7 }), 0);
  assert.equal(trialDaysLeft({ startedMs: NaN, nowMs: 5, trialDays: 7 }), 0);
});
