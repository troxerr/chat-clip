"use strict";

// Development only (not packaged): a fake window.hd so the window can be opened
// in a normal browser and screenshotted. Scenes are chosen with ?scene=<name>.

(function () {
  const params = new URLSearchParams(location.search);
  const scene = params.get("scene") || "idle";
  const listeners = {};
  const base = { phase: "idle", message: "Not recording.", channel: "", mediaTime: 0, chatConnected: false, clipsSaved: 0, lastClipPath: "", lastError: "" };
  const capture = {
    idle: base,
    watching: { ...base, phase: "watching", channel: "somestreamer", mediaTime: 754, chatConnected: true, clipsSaved: 3, message: "Watching chat and recording. Highlights are saved automatically." },
    exporting: { ...base, phase: "exporting", channel: "somestreamer", mediaTime: 760, chatConnected: true, clipsSaved: 3, message: "Saving a highlight…" },
    buffering: { ...base, phase: "buffering", channel: "somestreamer", mediaTime: 2, message: "Filling the video buffer. A highlight can be saved in a few seconds." },
    error: { ...base, phase: "error", channel: "somestreamer", lastError: "Missing streamlink. Install it with: winget install Streamlink.Streamlink", message: "Missing streamlink. Install it with: winget install Streamlink.Streamlink" }
  }[["watching", "exporting", "buffering", "error"].includes(scene) ? scene : "idle"];
  const license = {
    development: { required: false, valid: true, mode: "development", message: "Development build. Every feature is unlocked.", hasKey: false, checkoutUrl: "" },
    trial: { required: true, valid: true, mode: "trial", daysLeft: 5, message: "Trial: 5 days left.", hasKey: false, checkoutUrl: "https://shop.example/buy", priceLabel: "$39" },
    licensed: { required: true, valid: true, mode: "licensed", message: "Licensed to streamer@example.com.", hasKey: true, checkoutUrl: "https://shop.example/buy", priceLabel: "$39" },
    expired: { required: true, valid: false, mode: "expired", message: "The trial has ended. Enter a license key to keep capturing.", hasKey: false, checkoutUrl: "https://shop.example/buy", priceLabel: "$39" }
  }[params.get("license") || "development"];
  const clips = params.has("empty") ? [] : [
    { id: "1", channel: "somestreamer", createdAt: "2026-11-18T21:14:00Z", reason: "Chat spike: 82 chatters", available: true, rating: "up" },
    { id: "2", channel: "somestreamer", createdAt: "2026-11-18T20:41:00Z", reason: "Manual highlight", available: true, rating: "" },
    { id: "3", channel: "otherchannel", createdAt: "2026-11-17T19:02:00Z", reason: "Raid", available: false, rating: "down" },
    { id: "5", channel: "otherchannel", createdAt: "2026-11-17T18:50:00Z", reason: "Uploaded highlight", available: false, status: "uploaded", webLink: "https://example.com/clip", rating: "" },
    { id: "4", channel: "somestreamer", createdAt: "2026-11-17T18:30:00Z", reason: "Chat spike: 47 chatters", available: true, rating: "" }
  ];
  // ?vod=running|words|saved|batch|error picks what the VOD export tab shows.
  const vod = {
    running: { running: true, status: "Downloading the selected range…" },
    words: { running: true, status: "Waiting for your word selection.", pending: { requestId: "stub", words: [{ text: "stealing", start: 2.1 }, { text: "stacks", start: 2.6 }, { text: "ancients", start: 3.4 }] } },
    saved: { running: false, status: "Saved to your clip folder.", saved: { id: "1" } },
    batch: { running: false, status: "Saved 3 clips.", saved: { id: "4", file: "third.mp4" }, savedClips: [{ id: "1", file: "first.mp4" }, { id: "2", file: "second.mp4" }, { id: "4", file: "third.mp4" }] },
    error: { running: false, error: "That VOD range could not be downloaded." }
  }[params.get("vod")] || { running: false };
  const state = { vod, capture, license, settings: { launchAtLogin: false, permissionAcknowledged: params.has("ack"), outputFolder: "C:\\Users\\streamer\\Videos\\ClipSpike" }, version: "0.1.6", versions: { electron: "45.3.4", node: "24.1.0" } };
  const updateStatus = params.get("update") || "idle";
  let updateState = {
    status: updateStatus,
    version: ["downloading", "ready"].includes(updateStatus) ? "0.1.1" : null,
    percent: updateStatus === "downloading" ? 42 : null,
    error: updateStatus === "error" ? "net::ERR_INTERNET_DISCONNECTED" : null
  };
  const fire = (name, value) => (listeners[name] || []).forEach((fn) => fn(value));
  window.__hdStub = { state, fire };
  // Feed the live meter a run of chat samples once the window has drawn.
  if (capture.chatConnected) {
    const feed = () => {
      if (!window.__hdReady) return setTimeout(feed, 20);
      [9, 11, 8, 12, 10, 13, 12, 9, 14, 11, 10, 15, 13, 12, 11, 16, 19, 27, 41, 52, 38, 24, 17, 14, 12, 13, 11, 10, 12, 14, 13, 15]
        .forEach((participants, i) => fire("capture", { ...state.capture, mediaTime: 600 + i * 5, chatSample: { participants, sampleMs: 5000, threshold: 30 } }));
    };
    feed();
  }
  window.hd = {
    vod: {
      start: async () => { Object.assign(state.vod, { running: true, status: "Downloading the selected range…", saved: undefined, error: "" }); fire("vod", structuredClone(state.vod)); },
      stop: async () => { fire("vod", { running: false, status: "Export cancelled." }); },
      select: async () => { fire("vod", { running: false, status: "Saved to your clip folder.", saved: { id: "1" } }); }
    },
    getState: async () => structuredClone(state),
    start: async (input, opts) => {
      if (!state.settings.permissionAcknowledged && !(opts && opts.acknowledge)) throw new Error("Confirm that you have permission to record this channel.");
      state.settings.permissionAcknowledged = true;
      state.capture = { ...base, phase: "starting", channel: input, message: "Starting the recorder…" };
      return structuredClone(state);
    },
    stop: async () => { state.capture = base; return structuredClone(state); },
    saveHighlight: async () => true,
    exportSample: async () => true,
    markMissed: async () => { fire("missed-moment", { marked: true, message: "Marked this moment for review." }); return true; },
    monitor: { missedMoments: async () => params.has("empty") ? [] : [{ at: "2026-11-18T21:20:00Z", channel: "somestreamer", mediaTime: 754 }] },
    clips: {
      preview: async () => "../../site/media/sample-highlight.mp4",
      trim: async () => true, list: async () => structuredClone(clips), open: async () => true, openCloud: async () => true, reveal: async () => true, rate: async (id, r) => { const c = clips.find((x) => x.id === id); c.rating = c.rating === r ? "" : r; return c.rating; } },
    license: { activate: async () => { throw new Error("That license key could not be activated."); }, validate: async () => structuredClone(state.license), deactivate: async () => structuredClone(state.license), buy: async () => true },
    settings: {
      chooseOutput: async () => { Object.assign(state.settings, { outputFolder: "D:\\Clips", customOutputFolder: true }); },
      resetOutput: async () => { Object.assign(state.settings, { outputFolder: "C:\\Users\\streamer\\Videos\\ClipSpike", customOutputFolder: false }); },
      set: async (c) => { Object.assign(state.settings, c); return structuredClone(state.settings); } },
    // ?update=disabled|idle|checking|downloading|ready|up-to-date|error picks the starting state.
    update: {
      state: async () => structuredClone(updateState),
      check: async () => { updateState = { status: "up-to-date", version: null, percent: null, error: null }; fire("update", updateState); return structuredClone(updateState); },
      install: async () => { window.__hdInstalls = (window.__hdInstalls || 0) + 1; return true; }
    },
    openClipFolder: async () => true,
    openLink: async () => true,
    sendFeedback: async () => true,
    on: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); return () => {}; }
  };
})();
