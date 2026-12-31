"use strict";

const { EventEmitter } = require("node:events");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { createInterface } = require("node:readline");
const { parseVodUrl, parseTimestamp } = require("../../lib/twitch-vod");

function vodArguments(input = {}) {
  const { url, start, end, mode = "range", top = 3, mute = "off" } = input;
  const vod = typeof url === "string" && url.length <= 256 ? parseVodUrl(url) : null;
  if (!vod) throw new Error("Enter a Twitch VOD link or ID.");
  const options = ["--mute", mute, "--desktop", ...(input.captions === true ? ["--captions"] : [])];
  if (!["off", "auto", "manual"].includes(mute)) throw new Error("Choose a word muting option.");
  if (mode === "moments") {
    if (!Number.isInteger(top) || top < 1 || top > 10) throw new Error("Choose between 1 and 10 top moments.");
    return [vod.id, "--top", String(top), ...options];
  }
  if (mode !== "range") throw new Error("Choose an export mode.");
  const from = typeof start === "string" ? parseTimestamp(start) : null;
  const to = typeof end === "string" ? parseTimestamp(end) : null;
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new Error("Enter a start and a later end in seconds or H:MM:SS.");
  return [vod.id, "--clip-range", "--start", String(from), "--end", String(to), ...options];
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

  start(input, outputFolder) {
    if (this.running) throw new Error("A VOD export is already running.");
    const args = vodArguments(input);
    const env = { ...this.env, CLIPSPIKE_EVENTS: "1", ELECTRON_RUN_AS_NODE: "1" };
    if (outputFolder) env.CLIPSPIKE_OUTPUT = outputFolder;
    const pathKey = Object.keys(env).find(key => key.toLowerCase() === "path") ?? "PATH";
    const runtime = path.join(this.root, "runtime");
    env[pathKey] = [path.join(runtime, "bin"), path.join(runtime, "streamlink", "bin"), env[pathKey]].filter(Boolean).join(path.delimiter);
    const child = this.spawnImpl(this.execPath, [path.join(this.root, "vod.cjs"), ...args], {
      env, stdio: ["pipe", "pipe", "pipe"], windowsHide: true
    });
    this.child = child;
    this.update({ running: true, status: "Looking up the VOD…", pending: null, error: "", saved: null, savedClips: [], clipNumber: 0, failedClips: 0, cancelling: false });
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
      const { saved, savedClips, failedClips, status, error, cancelling } = this.state;
      const failure = !cancelling && code !== 0 ? (error || stderr.trim() || "ClipSpike could not export this clip.") : "";
      const missed = failedClips ? ` ${failedClips} ${failedClips === 1 ? "clip" : "clips"} could not be exported.` : "";
      const summary = savedClips.length > 1 ? `Saved ${savedClips.length} clips.` : saved ? `Saved ${saved.file}${missed ? "." : ""}` : "";
      this.update({ running: false, pending: null, cancelling: false, error: failure,
        status: cancelling ? "Export cancelled." : summary ? summary + missed : code === 0 ? status : "" });
    });
    return this.state;
  }

  handleEvent(event) {
    switch (event?.type) {
      case "vod-chat-progress":
        this.update({ status: `Scanning Twitch chat… ${Math.round((event.fraction || 0) * 100)}%` });
        break;
      case "vod-review-progress": this.update({ status: `Reviewing moment ${event.index} of ${event.total}…` }); break;
      case "clip-requested": {
        const clipNumber = this.state.clipNumber + 1;
        this.update({ clipNumber, status: `Downloading clip ${clipNumber}…` });
        break;
      }
      case "vod-done":
        if (!event.total && !event.saved) this.update({ status: "No exportable moments found." });
        break;
      case "caption-model-progress": {
        const percent = Math.round((event.fraction || 0) * 100);
        this.update({ status: event.done ? "Speech model ready" : `Downloading the speech model… ${percent}%` });
        break;
      }
      case "vod-stage": this.emit("stage", event); break;
      case "caption-progress": this.update({ status: "Transcribing the clip…" }); break;
      case "vod-transcript": this.update({ status: "Choose words to mute.", pending: event }); break;
      case "clip-failed": this.update({ error: event.error || event.message, failedClips: this.state.failedClips + 1 }); break;
      case "fatal":
      case "error": this.update({ error: event.error || event.message }); break;
      case "clip-saved": {
        const saved = { file: event.metadata.file, id: event.metadata.id };
        this.update({ saved, savedClips: [...this.state.savedClips, saved] });
        this.emit("saved", event);
        break;
      }
    }
  }

  select(requestId, indices) {
    const pending = this.state.pending;
    const child = this.child;
    if (!child || this.state.cancelling || !pending || typeof requestId !== "string" || pending.requestId !== requestId) {
      throw new Error("This transcript is no longer active.");
    }
    if (!Array.isArray(indices) || indices.length > pending.words.length ||
      !indices.every(index => Number.isInteger(index) && index >= 0 && index < pending.words.length)) {
      throw new Error("Choose words from the current transcript.");
    }
    if (!child.stdin.writable) throw new Error("Could not send the selection to the exporter.");
    const command = JSON.stringify({ type: "vod-mute-selection", requestId, indices }) + "\n";
    return new Promise((resolve, reject) => {
      child.stdin.write(command, error => {
        if (error) return reject(new Error("Could not send the selection to the exporter."));
        if (this.child === child && this.state.pending === pending && !this.state.cancelling) {
          this.update({ pending: null, status: "Rendering the MP4…" });
        }
        resolve(this.state);
      });
    });
  }

  stop() {
    if (this.stopRequest) return this.stopRequest;
    const child = this.child;
    if (!child) return Promise.resolve();
    const previousStatus = this.state.status;
    this.update({ cancelling: true, status: "Cancelling…" });
    this.stopRequest = new Promise((resolve, reject) => {
      const closed = () => { clearTimeout(timer); resolve(); };
      let forced = false;
      const forceStop = () => {
        if (forced) return;
        forced = true;
        clearTimeout(timer);
        if (this.child !== child || child.exitCode != null || child.signalCode != null) return;
        try { if (child.kill()) return; } catch {}
        child.removeListener("close", closed);
        this.update({ cancelling: false, status: previousStatus });
        reject(new Error("Could not cancel the export. Try again."));
      };
      const timer = setTimeout(forceStop, 5000);
      child.once("close", closed);
      if (!child.stdin.writable) {
        forceStop();
        return;
      }
      try {
        child.stdin.write('{"type":"cancel"}\n', error => { if (error) forceStop(); });
      } catch {
        forceStop();
      }
    }).finally(() => { this.stopRequest = null; });
    return this.stopRequest;
  }
}

module.exports = { VodExport, vodArguments };
