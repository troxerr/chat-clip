const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createPowerGuard } = require("../main/power.js");

function setup() {
  const started = new Set();
  const blocker = { start: () => { started.add(1); return 1; }, stop: (id) => started.delete(id), isStarted: (id) => started.has(id) };
  const monitor = new EventEmitter();
  const records = [];
  let resumed = 0;
  const guard = createPowerGuard({ blocker, monitor, record: (e) => records.push(e), onResume: () => { resumed += 1; } });
  return { guard, started, monitor, records, resumed: () => resumed };
}

test("blocks suspension only while a capture is running", () => {
  const { guard, started } = setup();
  guard.update("idle");
  assert.equal(started.size, 0);
  guard.update("live");
  guard.update("live");
  assert.equal(started.size, 1);
  assert.equal(guard.active, true);
  guard.update("idle");
  assert.equal(started.size, 0);
  assert.equal(guard.active, false);
});

test("an error phase releases the lock", () => {
  const { guard, started } = setup();
  guard.update("live");
  guard.update("error");
  assert.equal(started.size, 0);
});

test("suspend and resume are recorded and resume calls back", () => {
  const { guard, monitor, records, resumed } = setup();
  monitor.emit("suspend");
  monitor.emit("resume");
  assert.deepEqual(records, ["power.suspend", "power.resume"]);
  assert.equal(resumed(), 1);
  guard.dispose();
  monitor.emit("resume");
  assert.equal(resumed(), 1);
});
