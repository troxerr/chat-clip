"use strict";

const { EventEmitter } = require("node:events");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { parseVodUrl, parseTimestamp } = require("../../lib/twitch-vod");

function vodArguments(input = {}) {
  const { url, start, end, mute = "off" } = input;
  const vod = typeof url === "string" && url.length <= 256 ? parseVodUrl(url) : null;
  if (!vod) throw new Error("Enter a Twitch VOD link or ID.");
  const from = typeof start === "string" ? parseTimestamp(start) : null;
  const to = typeof end === "string" ? parseTimestamp(end) : null;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new Error("Enter a start and a later end in seconds or H:MM:SS.");
  if (!["off", "auto", "manual"].includes(mute)) throw new Error("Choose a word muting option.");
  return [vod.id, "--clip-range", "--start", String(from), "--end", String(to), "--mute", mute, "--desktop",
    ...(input.captions === true ? ["--captions"] : [])];
}

class VodExport extends EventEmitter {
  constructor({ root, spawnImpl = spawn, execPath = process.execPath, env = process.env }) {
    super();
    this.root = root;
    this.spawnImpl = spawnImpl;
    this.execPath = execPath;
    this.env = env;
    this.state = { running: false };
  }

  get running() { return Boolean(this.child); }

  update(changes) {
    this.state = { ...this.state, ...changes };
    this.emit("state", this.state);
  }

  start(input) {
    if (this.running) throw new Error("A VOD export is already running.");
    const args = vodArguments(input);
    const env = { ...this.env, CLIPSPIKE_EVENTS: "1", ELECTRON_RUN_AS_NODE: "1" };
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === "path") ?? "PATH";
    const runtime = path.join(this.root, "runtime");
    env[pathKey] = [path.join(runtime, "bin"), path.join(runtime, "streamlink", "bin"), env[pathKey]].filter(Boolean).join(path.delimiter);
    const child = this.spawnImpl(this.execPath, [path.join(this.root, "vod.cjs"), ...args], {
      env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true
    });
    this.child = child;
    this.update({ running: true, status: "Looking up the VOD…", pending: null, error: "", saved: null, cancelling: false });
    let stderr = "";
    child.stderr.on("data", chunk => { stderr = (stderr + chunk).slice(-1500); });
    child.stdin.on("error", () => {});
    createInterface({ input: child.stdout }).on("line", line => {
      if (this.child !== child || this.state.cancelling) return;
      let event;
      try { event = JSON.parse(line); } catch { return; }
      this.handleEvent(event);
    });
    child.once("error", error => { if (this.child === child) this.update({ error: error.message }); });
    child.once("close", code => {
      if (this.child !== child) return;
      this.child = null;
      const { saved, error, cancelling } = this.state;
      const failure = !cancelling && code !== 0 ? (error || stderr.trim() || "ClipSpike could not export this clip.") : "";
      this.update({ running: false, pending: null, cancelling: false, error: failure,
        status: cancelling ? "Export cancelled." : saved ? `Saved ${saved.file}` : "" });
    });
    return this.state;
  }

  handleEvent(event) {
    switch (event?.type) {
      case "clip-requested": this.update({ status: "Downloading the selected clip…" }); break;
      case "caption-model-progress": {
        const percent = Math.round((event.fraction || 0) * 100);
        this.update({ status: event.done ? "Speech model ready" : `Downloading the speech model… ${percent}%` });
        break;
      }
      case "caption-progress": this.update({ status: "Transcribing the clip…" }); break;
      case "vod-transcript": this.update({ status: "Choose words to mute.", pending: event }); break;
      case "clip-failed":
      case "fatal":
      case "error": this.update({ error: event.error || event.message }); break;
      case "clip-saved": this.update({ saved: { file: event.metadata.file, id: event.metadata.id } }); this.emit("saved", event); break;
    }
  }

  select(requestId, indices) {
    const pending = this.state.pending;
    if (!this.child?.stdin.writable || !pending || typeof requestId !== "string" || pending.requestId !== requestId) {
      throw new Error("This transcript is no longer active.");
    }
    if (!Array.isArray(indices) || indices.length > pending.words.length ||
      !indices.every(index => Number.isInteger(index) && index >= 0 && index < pending.words.length)) {
      throw new Error("Choose words from the current transcript.");
    }
    this.child.stdin.write(JSON.stringify({ type: "vod-mute-selection", requestId, indices }) + "\n");
    this.update({ pending: null, status: "Rendering the MP4…" });
    return this.state;
  }

  stop() {
    const child = this.child;
    if (!child) return Promise.resolve();
    this.update({ cancelling: true, status: "Cancelling…", pending: null });
    return new Promise(resolve => {
      const timer = setTimeout(() => child.kill(), 5000);
      child.once("close", () => { clearTimeout(timer); resolve(); });
      child.stdin.end('{"type":"cancel"}\n');
    });
  }
}

module.exports = { VodExport, vodArguments };
