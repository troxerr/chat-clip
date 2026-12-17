"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { createRequire } = require("node:module");

// Exercise the actual capture sampler with a controlled clock/recorder. No
// Twitch connection, subprocess, config, Keychain or user output is touched.
function captureHarness(t, inputSource = "example") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hd-capture-monitor-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.resolve(__dirname, "../background.cjs");
  const localRequire = createRequire(file);
  const records = [];
  const signals = {};
  const context = vm.createContext({ console, Buffer, URL, setInterval, clearInterval, setTimeout, clearTimeout,
    __records: records, __dirname: path.dirname(file),
    process: { argv: ["node", "background.cjs", inputSource], env: { CLIPSPIKE_OUTPUT: dir },
      on: (signal, fn) => { signals[signal] = fn; }, stdout: { on() {}, write() {} }, stderr: { write() {} } },
    require(name) {
      if (name === "./lib/appconfig.js") return { readConfig: () => ({ config: {}, path: "test" }), reframeSettings: () => ({}), storageSettings: () => ({ mode: "local" }) };
      if (name === "./lib/storage/index.js") return { createStorageProvider: () => ({}), storageLabel: () => "Local" };
      if (name === "./lib/jobstore.js") return { createJobStore: () => ({ stateDir: dir }) };
      return localRequire(name);
    }
  });
  const raw = fs.readFileSync(file, "utf8");
  assert.match(raw, /\nstart\(\);\s*$/, "Harness must remove startup before executing the engine");
  const source = raw.replace(/\nstart\(\);\s*$/, "\nglobalThis.captureTick = tick;");
  vm.runInContext(source, context, { filename: file });
  vm.runInContext(`joined = true; encoder = {}; mediaTime = 100; lastFrameAt = Date.now();
    paceHistory = Array(12).fill(10); viewers = new Set(Array.from({length:40}, (_,i)=>i));
    reactors = new Set(Array.from({length:30}, (_,i)=>i)); messageCount = 50;
    monitor = { record: record => __records.push(JSON.parse(JSON.stringify(record))) };`, context);
  return { context, records, dir, signals, run: code => vm.runInContext(code, context) };
}

test("live sampler records high-reaction windows during an export without capturing", async t => {
  const h = captureHarness(t);
  h.run("exporting = {};");
  await h.context.captureTick();
  const window = h.records.find(r => r.kind === "window");
  assert.equal(window.suppression, "exporting");
  assert.equal(window.result.trigger, true);
  assert.equal(window.eligible, false);
  assert.equal(window.accepted, false);
  assert.equal(window.participants, 40);
  assert.equal(h.run("viewers.size"), 0);
});

test("Twitch live and VOD select the same peak and cut for adjacent reactions", async t => {
  const h = captureHarness(t, "https://www.twitch.tv/example");
  const { scanChat } = require("../lib/vodscan.js");
  const { highlightBounds } = require("../dist/reactions.js");
  const comments = [];
  for (let offset = 35; offset < 95; offset += 5) {
    for (let i = 0; i < 10; i++) comments.push({ offset, user: "regular" + i, text: "hello" });
  }
  h.run("viewers.clear(); reactors.clear(); messageCount = 0;");
  for (const [offset, text] of [[95, "lol"], [100, "clip this"], [110, "clip that"]]) {
    for (let i = 0; i < 20; i++) {
      const user = "viewer" + i;
      comments.push({ offset, user, text });
      h.run('handleChatLine(":' + user + '!user@localhost PRIVMSG #example :' + text + '");');
    }
    if (offset === 100) h.run('handleChatLine(":VIEWER0!user@localhost PRIVMSG #example :clip this");');
    h.run("mediaTime = " + (offset + 5));
    await h.context.captureTick();
    if (offset === 100) await h.context.captureTick();
  }
  const scan = scanChat(comments, { start: 35, end: 120, minGapSec: 1 });
  const [first, second] = scan.moments;
  assert.equal(scan.total, 2);
  // A laughing crowd outranks the clip request that follows it, in live and VOD alike.
  assert.equal(first.at, 100);
  assert.equal(second.at, 115);
  const bounds = highlightBounds({
    first: first.reactionStart, last: first.reactionEnd, peak: first.at, windowSec: scan.windowSec
  });
  assert.deepEqual([h.run("pending.start"), h.run("pending.end")], [bounds.start, bounds.end]);
  assert.equal(h.run("pending.center"), 100);
  assert.equal(h.run("pending.burst.peak"), 100);
  assert.equal(h.run("pending.burst.last"), 105);
  assert.equal(h.records.filter(r => r.kind === "window")[1].clipRequests, 20);
  assert.equal(h.run("channel"), "example");
  assert.equal(h.run("streamSource.platform"), "twitch");
});

test("Twitch command clipping still accepts moderators and ignores ordinary viewers", t => {
  const h = captureHarness(t);
  h.run('handleChatLine(":viewer!user@localhost PRIVMSG #example :!clip");');
  assert.equal(h.run("pending"), null);
  h.run('handleChatLine("@badges=moderator/1;mod=1 :mod!user@localhost PRIVMSG #example :!clip");');
  assert.equal(h.run("pending.trigger"), "command");
  assert.equal(h.run("pending.start"), 85);
  assert.equal(h.run("pending.end"), 115);
});

test("a slow export cannot hold the chat sampler open", async t => {
  const h = captureHarness(t);
  h.run("pending = {}; maybeExport = async () => new Promise(() => {});");
  let timer;
  await Promise.race([h.context.captureTick(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Sampler blocked on export")), 100); })]).finally(() => clearTimeout(timer));
  assert.equal(h.records.find(r => r.kind === "window").suppression, "clip-pending");
});

test("accepted live clips carry the same window ID used for later ratings", async t => {
  const h = captureHarness(t);
  await h.context.captureTick();
  const window = h.records.find(r => r.kind === "window");
  assert.equal(window.accepted, true);
  assert.equal(h.run("pending.windowId"), window.id);
  assert.equal(h.run("pending.trigger"), "auto");
  assert.equal(h.records.filter(r => r.event === "clip-requested").length, 1);
});

test("cooldown and disconnected chat are logged without losing their reason", async t => {
  const h = captureHarness(t);
  h.run("lastAuto = Date.now();");
  await h.context.captureTick();
  assert.equal(h.records.find(r => r.kind === "window").suppression, "cooldown");
  assert.equal(h.records.find(r => r.kind === "window").accepted, false);
  h.run("joined = false;");
  await h.context.captureTick();
  assert.equal(h.records.filter(r => r.kind === "window").at(-1).suppression, "chat-disconnected");
});

test("live, desktop replay and web prefer crowd laughter to a larger generic reaction", async t => {
  const h = captureHarness(t, "https://www.twitch.tv/example");
  const { scanChat } = require("../lib/vodscan.js");
  const { detect } = require("../server/vod-checker/detect.js");
  const comments = [];
  h.run("viewers.clear(); reactors.clear(); messageCount = 0;");
  for (let offset = 0; offset < 210; offset += 5) {
    const live = offset === 95 || offset === 100;
    const count = offset === 95 ? 21 : live ? 20 : 10;
    for (let i = 0; i < count; i++) {
      const user = "fan" + i;
      const text = offset === 95 ? "bruh" : offset === 100 ? ["HAHAHA", "🤣", "LMAOOO"][i % 3] : "hello";
      comments.push({ offset, user, text });
      if (live) h.run(`handleChatEvent({type:"chat", channel, nick:"${user}", text:"${text}"});`);
    }
    if (live) {
      h.run("mediaTime = " + (offset + 5));
      await h.context.captureTick();
      assert.equal(h.run("expressive.size"), 0);
    }
  }
  assert.equal(h.run("pending.burst.peak"), 105);
  assert.equal(scanChat(comments).moments[0].at, 105);
  assert.equal(detect({ lengthSeconds: 210 }, comments).spikes[0].chatSeconds, 100);
});
