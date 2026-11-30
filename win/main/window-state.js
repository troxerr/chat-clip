"use strict";

// Remembers the window's size and position and makes sure it is still on a screen
// the next time (a monitor may have been unplugged or the resolution changed).

const DEFAULT_SIZE = { width: 1100, height: 720 };
const MIN_SIZE = { width: 760, height: 560 };

const finite = (n) => typeof n === "number" && Number.isFinite(n);

// `displays` are Electron workArea rectangles: [{ x, y, width, height }].
function restoreBounds(saved, displays, { defaults = DEFAULT_SIZE, min = MIN_SIZE } = {}) {
  const areas = (displays || []).filter((d) => d && finite(d.width) && finite(d.height) && d.width > 0 && d.height > 0);
  const base = { width: defaults.width, height: defaults.height };
  if (!saved || !finite(saved.width) || !finite(saved.height)) return { ...base, maximized: false };

  const primary = areas[0];
  let width = Math.max(min.width, Math.round(saved.width));
  let height = Math.max(min.height, Math.round(saved.height));
  const maximized = saved.maximized === true;
  if (!primary) return { width, height, maximized };

  if (!finite(saved.x) || !finite(saved.y)) {
    return { width: Math.min(width, primary.width), height: Math.min(height, primary.height), maximized };
  }
  const x = Math.round(saved.x);
  const y = Math.round(saved.y);
  // Require a usable part of the title bar area to overlap a display, otherwise recentre on the primary one.
  const visible = areas.find((a) => x + 120 < a.x + a.width && x + width - 120 > a.x && y >= a.y - 8 && y + 40 < a.y + a.height);
  const area = visible || primary;
  width = Math.min(width, area.width);
  height = Math.min(height, area.height);
  if (!visible) {
    return { width, height, x: area.x + Math.round((area.width - width) / 2), y: area.y + Math.round((area.height - height) / 2), maximized };
  }
  return {
    width, height, maximized,
    x: Math.min(Math.max(x, area.x), area.x + area.width - width),
    y: Math.min(Math.max(y, area.y), area.y + area.height - height)
  };
}

// Persists through readState/writeState (the app's config "app.window" section), debounced.
function createWindowState({ read, write, setTimer = setTimeout, clearTimer = clearTimeout, delayMs = 400 }) {
  let timer = null;
  function save(win) {
    if (!win || win.isDestroyed()) return;
    const maximized = win.isMaximized();
    const bounds = maximized || win.isMinimized() ? (read() || {}) : win.getBounds();
    const next = { ...bounds, maximized };
    if (maximized && finite(bounds.width)) { next.width = bounds.width; next.height = bounds.height; }
    try { write(next); } catch {}
  }
  function track(win) {
    const schedule = () => {
      if (timer) clearTimer(timer);
      timer = setTimer(() => { timer = null; save(win); }, delayMs);
    };
    win.on("resize", schedule);
    win.on("move", schedule);
    win.on("close", () => { if (timer) { clearTimer(timer); timer = null; } save(win); });
  }
  return { save, track };
}

module.exports = { restoreBounds, createWindowState, DEFAULT_SIZE, MIN_SIZE };
