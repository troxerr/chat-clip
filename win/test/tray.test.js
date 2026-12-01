const test = require("node:test");
const assert = require("node:assert/strict");
const { buildTrayMenu, createTray } = require("../main/tray.js");

const handlers = { toggleWindow() {}, saveHighlight() {}, quit() {} };

test("menu reflects capture and window state", () => {
  const idle = buildTrayMenu({ capturing: false, windowVisible: true, handlers });
  assert.equal(idle[0].label, "Hide ClipSpike");
  assert.equal(idle.find((i) => i.label === "Save highlight now").enabled, false);
  assert.equal(idle.at(-1).label, "Quit ClipSpike");
  const live = buildTrayMenu({ capturing: true, windowVisible: false, handlers });
  assert.equal(live[0].label, "Show ClipSpike");
  assert.equal(live.find((i) => i.label === "Save highlight now").enabled, true);
  assert.equal(live.at(-1).label, "Stop recording and quit");
});

test("tray is created once, refreshes its menu and is destroyed", () => {
  const made = [];
  class FakeTray {
    constructor(image) { made.push(this); this.image = image; this.menus = 0; this.destroyed = false; }
    on() {} setToolTip(t) { this.tip = t; } setContextMenu() { this.menus += 1; } destroy() { this.destroyed = true; }
  }
  let state = { capturing: true, windowVisible: false };
  const tray = createTray({
    Tray: FakeTray, Menu: { buildFromTemplate: (t) => t },
    nativeImage: { createFromPath: () => ({ isEmpty: () => false, resize: () => "img" }) },
    iconPath: "icon.png", handlers, getState: () => state
  });
  tray.show(); tray.show();
  assert.equal(made.length, 1);
  assert.equal(made[0].tip, "ClipSpike is recording");
  state = { capturing: false, windowVisible: true };
  tray.refresh();
  assert.equal(made[0].tip, "ClipSpike");
  tray.destroy();
  assert.equal(made[0].destroyed, true);
  assert.equal(tray.visible, false);
});

test("a missing icon never throws", () => {
  const tray = createTray({
    Tray: class {}, Menu: {}, nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
    iconPath: "nope.png", handlers, getState: () => ({})
  });
  tray.show();
  assert.equal(tray.visible, false);
});
