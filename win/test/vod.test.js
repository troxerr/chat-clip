"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter, once } = require("node:events");
const { PassThrough } = require("node:stream");
const { VodExport, vodArguments } = require("../main/vod");

const input = { url: "https://www.twitch.tv/videos/2950929448", start: "24:37", end: "25:13", mute: "manual", captions: true };

test("desktop export validates a Twitch range and uses the shared renderer switches", () => {
  assert.deepEqual(vodArguments(input), [
    "2950929448", "--clip-range", "--start", "1477", "--end", "1513", "--mute", "manual", "--desktop", "--captions"
  ]);
  assert.throws(() => vodArguments({ ...input, url: "--full" }), /Twitch VOD/);
  assert.throws(() => vodArguments({ ...input, end: "0" }), /later end/);
  assert.throws(() => vodArguments({ ...input, mute: "--desktop" }), /muting option/);
});

test("the Windows bridge sends individual word indices and publishes the saved filename", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const job = new VodExport({ root: "app", spawnImpl: (_exe, args, options) => {
    assert.match(args[0], /vod\.cjs$/);
    assert.equal(options.env.ELECTRON_RUN_AS_NODE, "1");
    return child;
  } });
  assert.equal(job.start(input).running, true);
  child.stdout.write(JSON.stringify({ type: "vod-transcript", requestId: "first", words: [
    { text: "word", start: 0 }, { text: "word", start: 1 }
  ] }) + "\n");
  assert.equal(job.state.pending.requestId, "first");
  assert.throws(() => job.select("old", [1]), /no longer active/);
  assert.throws(() => job.select("first", [2]), /current transcript/);
  await job.select("first", [1]);
  assert.deepEqual(JSON.parse(child.stdin.read().toString()), { type: "vod-mute-selection", requestId: "first", indices: [1] });
  const saved = once(job, "saved");
  child.stdout.write('{"type":"clip-saved","metadata":{"file":"stealing-stacks.mp4","id":"clip"}}\n');
  await saved;
  child.emit("close", 0);
  assert.equal(job.running, false);
  assert.equal(job.state.status, "Saved stealing-stacks.mp4");
});

test("stage timings reach listeners without changing the export state", () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const job = new VodExport({ root: "app", spawnImpl: () => child });
  const state = job.start(input);
  const seen = [];
  job.on("stage", event => seen.push(event.name));
  job.handleEvent({ type: "vod-stage", name: "transcribe", state: "start" });
  assert.deepEqual(seen, ["transcribe"]);
  assert.equal(job.state, state);
  child.emit("close", 0);
});

test("the Windows bridge cancels without accepting a late selection", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const job = new VodExport({ root: "app", spawnImpl: () => child });
  job.start(input);
  const stopped = job.stop();
  assert.equal(job.state.cancelling, true);
  assert.deepEqual(JSON.parse(child.stdin.read().toString()), { type: "cancel" });
  child.stdout.write('{"type":"vod-transcript","requestId":"late","words":[{"text":"word"}]}\n');
  assert.equal(job.state.pending, null);
  child.emit("close", 130);
  await stopped;
  assert.equal(job.state.status, "Export cancelled.");
});

test("a failed transcript write leaves the same selection request available for retry", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const job = new VodExport({ root: "app", spawnImpl: () => child });
  job.start(input);
  const pending = { type: "vod-transcript", requestId: "first", words: [{ text: "word", start: 0 }] };
  job.handleEvent(pending);
  const write = child.stdin.write;
  child.stdin.write = (_command, callback) => queueMicrotask(() => callback(new Error("write failed")));
  await assert.rejects(job.select("first", [0]), /Could not send/);
  assert.equal(job.state.pending, pending);
  child.stdin.write = write;
  await job.select("first", [0]);
  assert.equal(job.state.pending, null);
  assert.deepEqual(JSON.parse(child.stdin.read().toString()).indices, [0]);
  child.emit("close", 0);
});

test("failed cancellation retains the transcript and a retry waits for the exporter to close", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(), kill: () => false
  });
  const job = new VodExport({ root: "app", spawnImpl: () => child });
  job.start(input);
  const pending = { type: "vod-transcript", requestId: "first", words: [{ text: "word", start: 0 }] };
  job.handleEvent(pending);
  const write = child.stdin.write;
  child.stdin.write = (_command, callback) => queueMicrotask(() => callback(new Error("write failed")));
  await assert.rejects(job.stop(), /Could not cancel/);
  assert.equal(job.state.pending, pending);
  assert.equal(job.state.cancelling, false);
  child.stdin.write = write;
  const retry = job.stop();
  assert.equal(job.stop(), retry);
  assert.equal(job.state.pending, pending);
  assert.equal(job.state.cancelling, true);
  child.emit("close", 130);
  await retry;
  assert.equal(job.state.pending, null);
  assert.equal(job.state.status, "Export cancelled.");
});

test("top-moments export uses the selected folder and retains partial results on cancellation", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const batch = { ...input, mode: "moments", top: 3 };
  assert.throws(() => vodArguments({ ...batch, top: 11 }), /1 and 10/);
  const job = new VodExport({ root: "app", spawnImpl: (_exe, args, { env }) => {
    assert.deepEqual(args.slice(1), ["2950929448", "--top", "3", "--mute", "manual", "--desktop", "--captions"]);
    assert.equal(env.CLIPSPIKE_OUTPUT, "chosen");
    return child;
  } });
  job.start(batch, "chosen");
  job.handleEvent({ type: "vod-chat-progress", fraction: 0.5 });
  assert.match(job.state.status, /50%/);
  for (const id of ["first", "second"]) job.handleEvent({ type: "clip-saved", metadata: { id, file: id + ".mp4" } });
  const stopped = job.stop();
  child.emit("close", 130);
  await stopped;
  assert.deepEqual(job.state.savedClips.map(clip => clip.id), ["first", "second"]);
  assert.equal(job.state.status, "Export cancelled.");
});

test("top-moments export reports review progress and clips that failed", async () => {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough()
  });
  const job = new VodExport({ root: "app", spawnImpl: () => child });
  job.start({ ...input, mode: "moments", top: 3 });
  job.handleEvent({ type: "vod-review-progress", index: 2, total: 5 });
  assert.equal(job.state.status, "Reviewing moment 2 of 5…");
  job.handleEvent({ type: "clip-saved", metadata: { id: "first", file: "first.mp4" } });
  job.handleEvent({ type: "clip-failed", error: "Download failed" });
  job.handleEvent({ type: "clip-saved", metadata: { id: "third", file: "third.mp4" } });
  child.emit("close", 0);
  assert.equal(job.state.status, "Saved 2 clips. 1 clip could not be exported.");
});
