"use strict";

// System tray: lets a capture keep running with the window hidden.

function buildTrayMenu({ capturing, windowVisible, handlers }) {
  return [
    { label: windowVisible ? "Hide ClipSpike" : "Show ClipSpike", click: handlers.toggleWindow },
    { type: "separator" },
    { label: "Save highlight now", enabled: Boolean(capturing), click: handlers.saveHighlight },
    { type: "separator" },
    { label: capturing ? "Stop recording and quit" : "Quit ClipSpike", click: handlers.quit }
  ];
}

function createTray({ Tray, Menu, nativeImage, iconPath, handlers, getState }) {
  let tray = null;
  const render = () => {
    if (!tray) return;
    const { capturing, windowVisible } = getState();
    tray.setToolTip(capturing ? "ClipSpike is recording" : "ClipSpike");
    tray.setContextMenu(Menu.buildFromTemplate(buildTrayMenu({ capturing, windowVisible, handlers })));
  };
  return {
    show() {
      if (tray) return render();
      let image = nativeImage.createFromPath(iconPath);
      if (image.isEmpty()) return;
      image = image.resize({ width: 16, height: 16 });
      tray = new Tray(image);
      tray.on("click", handlers.toggleWindow);
      render();
    },
    refresh: render,
    destroy() { if (tray) { tray.destroy(); tray = null; } },
    get visible() { return tray !== null; }
  };
}

module.exports = { buildTrayMenu, createTray };
