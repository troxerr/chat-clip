"use strict";

// The only door between the window and the app. The window gets a small set of
// named calls; it never sees Node, the file system or Electron.

const { contextBridge, ipcRenderer } = require("electron");

const call = (name, ...args) => ipcRenderer.invoke("hd:call", name, ...args);
const EVENTS = new Set(["capture", "clips", "navigate", "notice", "update", "vod", "missed-moment"]);

contextBridge.exposeInMainWorld("hd", {
  getState: () => call("getState"),
  start: (input, options) => call("start", input, { acknowledge: Boolean(options && options.acknowledge) }),
  stop: () => call("stop"),
  saveHighlight: () => call("saveHighlight"),
  exportSample: () => call("sample.export"),
  markMissed: () => call("markMissed"),
  monitor: { missedMoments: () => call("monitor.missedMoments") },
  vod: {
    start: (value) => call("vod.start", {
      url: String(value.url), mode: value.mode, top: value.top, start: String(value.start), end: String(value.end),
      mute: String(value.mute), captions: Boolean(value.captions)
    }),
    select: (requestId, indices) => call("vod.select", requestId, indices),
    stop: () => call("vod.stop")
  },
  clips: {
    list: () => call("clips.list"),
    preview: (id) => call("clips.preview", String(id)),
    open: (id) => call("clips.open", String(id)),
    openCloud: (id) => call("clips.openCloud", String(id)),
    trim: (id, start, end) => call("clips.trim", String(id), start, end),
    reveal: (id) => call("clips.reveal", String(id)),
    rate: (id, rating) => call("clips.rate", String(id), String(rating))
  },
  license: {
    activate: (key) => call("license.activate", String(key)),
    validate: () => call("license.validate"),
    deactivate: () => call("license.deactivate"),
    buy: () => call("license.buy")
  },
  settings: { chooseOutput: () => call("settings.chooseOutput"), resetOutput: () => call("settings.resetOutput"), set: (changes) => call("settings.set", {
    launchAtLogin: typeof changes?.launchAtLogin === "boolean" ? changes.launchAtLogin : undefined,
    exportLayout: typeof changes?.exportLayout === "string" ? changes.exportLayout : undefined
  }) },
  update: {
    state: () => call("update.state"),
    check: () => call("update.check"),
    install: () => call("update.install")
  },
  openClipFolder: () => call("openClipFolder"),
  openLink: (url) => call("openLink", String(url)),
  sendFeedback: () => call("sendFeedback"),
  on: (name, fn) => {
    if (!EVENTS.has(name) || typeof fn !== "function") return () => {};
    const listener = (_event, eventName, value) => { if (eventName === name) fn(value); };
    ipcRenderer.on("hd:event", listener);
    return () => ipcRenderer.removeListener("hd:event", listener);
  }
});
