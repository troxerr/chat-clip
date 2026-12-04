const test = require("node:test");
const assert = require("node:assert/strict");
const { restoreBounds, createWindowState } = require("../main/window-state.js");

const one = [{ x: 0, y: 0, width: 1920, height: 1040 }];
const two = [...one, { x: 1920, y: 0, width: 1280, height: 1000 }];

test("no saved state gives the default size", () => {
  assert.deepEqual(restoreBounds(null, one), { width: 1100, height: 720, maximized: false });
});

test("a saved position on a connected display is kept", () => {
  assert.deepEqual(restoreBounds({ x: 2000, y: 50, width: 900, height: 600 }, two), { width: 900, height: 600, x: 2000, y: 50, maximized: false });
});

test("a window left on an unplugged monitor is recentred on the primary display", () => {
  const b = restoreBounds({ x: 2000, y: 50, width: 900, height: 600 }, one);
  assert.equal(b.x, 510);
  assert.equal(b.y, 220);
});

test("size is clamped to the display and to the minimum", () => {
  assert.equal(restoreBounds({ x: 0, y: 0, width: 5000, height: 4000 }, one).width, 1920);
  assert.equal(restoreBounds({ x: 0, y: 0, width: 100, height: 100 }, one).height, 560);
});

test("a window dragged mostly off screen is pulled back", () => {
  const b = restoreBounds({ x: 1850, y: 10, width: 1000, height: 600 }, one);
  assert.ok(b.x + b.width <= 1920);
});

test("the maximized flag survives and an empty display list does not throw", () => {
  assert.equal(restoreBounds({ x: 0, y: 0, width: 900, height: 600, maximized: true }, one).maximized, true);
  assert.equal(restoreBounds({ x: 0, y: 0, width: 900, height: 600 }, []).width, 900);
});

test("window state saves debounced bounds and flushes on close", () => {
  let stored = null;
  const handlers = {};
  const timers = [];
  const win = {
    isDestroyed: () => false, isMaximized: () => false, isMinimized: () => false,
    getBounds: () => ({ x: 10, y: 20, width: 800, height: 600 }),
    on: (name, fn) => { handlers[name] = fn; }
  };
  const state = createWindowState({ read: () => stored, write: (v) => { stored = v; }, setTimer: (fn) => { timers.push(fn); return timers.length; }, clearTimer: () => {} });
  state.track(win);
  handlers.move(); handlers.resize();
  assert.equal(stored, null);
  timers[timers.length - 1]();
  assert.deepEqual(stored, { x: 10, y: 20, width: 800, height: 600, maximized: false });
  stored = null;
  handlers.close();
  assert.equal(stored.width, 800);
});
