const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createEncoderCache, cacheKey } = require("../lib/encoder-cache.js");
const { resolveEncoderInfoAsync, canEncodeAsync, resetEncoderMemo } = require("../lib/encoder.js");

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), "clipspike-enc-")); }

// A fake ffmpeg that "succeeds" for the codecs in `works`, and counts invocations.
function fakeExec(works) {
  const calls = [];
  const impl = (_bin, args, _options, callback) => {
    const codec = args[args.indexOf("-c:v") + 1];
    calls.push(codec);
    setImmediate(() => callback(works.includes(codec) ? null : new Error("encoder failed")));
  };
  impl.calls = calls;
  return impl;
}

test("cache entries expire, survive a new cache object, and can be cleared", () => {
  const dir = tmp();
  try {
    let now = 1_000_000;
    const cache = createEncoderCache({ dir, now: () => now, ttlMs: 1000 });
    assert.equal(cache.get("k"), null);
    cache.set("k", "h264_nvenc");
    assert.equal(createEncoderCache({ dir, now: () => now, ttlMs: 1000 }).get("k"), "h264_nvenc");
    now += 2000;
    assert.equal(cache.get("k"), null);
    now = 1_000_000;
    assert.equal(cache.get("k"), "h264_nvenc");
    cache.clear();
    assert.equal(cache.get("k"), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a corrupt cache file is ignored, and a missing directory never throws", () => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, "encoder-cache.json"), "{not json");
    assert.equal(createEncoderCache({ dir }).get("k"), null);
    assert.doesNotThrow(() => createEncoderCache({}).set("k", "x"));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the cache key changes when the FFmpeg binary changes", () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, "ffmpeg");
    fs.writeFileSync(bin, "one");
    const a = cacheKey({ ffmpegPath: bin, platform: "linux", order: ["x"] });
    fs.writeFileSync(bin, "longer contents");
    const b = cacheKey({ ffmpegPath: bin, platform: "linux", order: ["x"] });
    assert.notEqual(a, b);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("async resolution probes once, then a fresh process reuses the cached choice without probing", async () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, "ffmpeg"); fs.writeFileSync(bin, "x");
    const cache = createEncoderCache({ dir });
    const first = fakeExec(["h264_amf"]);
    const a = await resolveEncoderInfoAsync({ ffmpegPath: bin, platform: "win32", execImpl: first, env: {}, cache, refresh: true });
    assert.deepEqual(a, { codec: "h264_amf", probed: true, forced: false, cached: false });
    assert.deepEqual(first.calls, ["h264_nvenc", "h264_qsv", "h264_amf"]);

    resetEncoderMemo(); // simulate a new process: only the disk cache remains
    const second = fakeExec([]);
    const b = await resolveEncoderInfoAsync({ ffmpegPath: bin, platform: "win32", execImpl: second, env: {}, cache });
    assert.deepEqual(b, { codec: "h264_amf", probed: true, forced: false, cached: true });
    assert.equal(second.calls.length, 0);

    // A changed binary invalidates the entry and forces a real probe.
    resetEncoderMemo();
    fs.writeFileSync(bin, "a different, larger ffmpeg build");
    const third = fakeExec(["h264_qsv"]);
    const c = await resolveEncoderInfoAsync({ ffmpegPath: bin, platform: "win32", execImpl: third, env: {}, cache });
    assert.equal(c.codec, "h264_qsv");
    assert.equal(c.cached, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("refresh ignores the cache, and an unproven fallback is never cached", async () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, "ffmpeg2"); fs.writeFileSync(bin, "x");
    const cache = createEncoderCache({ dir });
    const key = cacheKey({ ffmpegPath: bin, platform: "win32", order: ["h264_nvenc", "h264_qsv", "h264_amf", "h264_mf", "libopenh264"] }, { env: {} });
    cache.set(key, "h264_nvenc");
    const exec = fakeExec([]);
    const info = await resolveEncoderInfoAsync({ ffmpegPath: bin, platform: "win32", execImpl: exec, env: {}, cache, refresh: true });
    assert.equal(info.probed, false);
    assert.equal(info.codec, "h264_mf");
    assert.equal(exec.calls.length, 5);
    assert.equal(cache.get(key), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a forced encoder skips probing entirely and a hung probe does not block other work", async () => {
  const exec = fakeExec([]);
  const forced = await resolveEncoderInfoAsync({ ffmpegPath: "ff-forced-async", platform: "win32", execImpl: exec, env: { CLIPSPIKE_ENCODER: "libx264" } });
  assert.equal(forced.codec, "libx264");
  assert.equal(exec.calls.length, 0);

  let ticks = 0;
  const timer = setInterval(() => { ticks += 1; }, 1);
  const slow = (_b, _a, _o, cb) => setTimeout(() => cb(new Error("timeout")), 30);
  await canEncodeAsync("ff", "h264_nvenc", slow);
  clearInterval(timer);
  assert.ok(ticks > 3, "the event loop kept running during the probe");
});
