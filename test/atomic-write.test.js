const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { writeFileAtomicSync, withRetry, isTransientLockError, DEFAULT_DELAYS } = require("../lib/atomic-write.js");
const { writeConfig, readConfig } = require("../lib/appconfig.js");
const { createLicenseManager } = require("../win/main/license.js");

function lockError(code = "EPERM") {
  return Object.assign(new Error(`${code}: operation not permitted, rename`), { code });
}

// Real fs, except the next `times` calls to `method` fail with a lock error.
function lockingFs(method, times, code = "EPERM") {
  const state = { left: times, calls: 0 };
  const fake = {
    ...fs,
    [method]: (...args) => {
      state.calls++;
      if (state.left > 0) { state.left--; throw lockError(code); }
      return fs[method](...args);
    }
  };
  return { fake, state };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clipspike-atomic-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("lock errors are transient on Windows; only EBUSY elsewhere", () => {
  for (const code of ["EPERM", "EACCES", "EBUSY"]) assert.equal(isTransientLockError({ code }, "win32"), true, code);
  for (const code of ["ENOENT", "ENOSPC", "EROFS", "EISDIR", undefined]) assert.equal(isTransientLockError({ code }, "win32"), false, String(code));
  assert.equal(isTransientLockError({ code: "EBUSY" }, "darwin"), true);
  assert.equal(isTransientLockError({ code: "EPERM" }, "darwin"), false);
  assert.equal(isTransientLockError({ code: "EACCES" }, "linux"), false);
  assert.equal(isTransientLockError(null, "win32"), false);
});

test("withRetry backs off with growing delays and stops after the last one", () => {
  const slept = [];
  let calls = 0;
  assert.throws(() => withRetry(() => { calls++; throw lockError(); }, { platform: "win32", sleep: (ms) => slept.push(ms) }), { code: "EPERM" });
  assert.equal(calls, DEFAULT_DELAYS.length + 1);
  assert.deepEqual(slept, [...DEFAULT_DELAYS]);
  for (let i = 1; i < slept.length; i++) assert.ok(slept[i] > slept[i - 1]);
  assert.ok(slept.reduce((a, b) => a + b, 0) <= 2000, "total wait stays bounded");
});

test("withRetry does not retry a real failure", () => {
  const slept = [];
  let calls = 0;
  assert.throws(() => withRetry(() => { calls++; throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); }, { platform: "win32", sleep: (ms) => slept.push(ms) }), { code: "ENOSPC" });
  assert.equal(calls, 1);
  assert.deepEqual(slept, []);
});

test("a transient lock on the rename is retried and the file is replaced", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, "old");
  const { fake, state } = lockingFs("renameSync", 2);
  const slept = [];
  writeFileAtomicSync(file, "new", { platform: "win32", fsImpl: fake, sleep: (ms) => slept.push(ms) });
  assert.equal(fs.readFileSync(file, "utf8"), "new");
  assert.equal(state.calls, 3);
  assert.deepEqual(slept, [25, 50]);
  assert.equal(fs.existsSync(`${file}.partial`), false);
});

test("a transient lock on the temp file write is retried too", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "store.json");
  const { fake, state } = lockingFs("writeFileSync", 1, "EBUSY");
  writeFileAtomicSync(file, "data", { platform: "linux", fsImpl: fake, sleep: () => {} });
  assert.equal(fs.readFileSync(file, "utf8"), "data");
  assert.equal(state.calls, 2);
});

test("a lock that outlasts the retries surfaces and keeps the old file", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "config.json");
  fs.writeFileSync(file, "old");
  const { fake } = lockingFs("renameSync", Infinity);
  assert.throws(() => writeFileAtomicSync(file, "new", { platform: "win32", fsImpl: fake, sleep: () => {} }), { code: "EPERM" });
  assert.equal(fs.readFileSync(file, "utf8"), "old");
  assert.equal(fs.existsSync(`${file}.partial`), false, "the temp file is cleaned up");
});

test("a real permission error off Windows fails at once", (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, "config.json");
  const { fake, state } = lockingFs("renameSync", 1, "EACCES");
  assert.throws(() => writeFileAtomicSync(file, "x", { platform: "darwin", fsImpl: fake, sleep: () => assert.fail("should not wait") }), { code: "EACCES" });
  assert.equal(state.calls, 1);
});

test("the default sleep really waits", () => {
  const started = Date.now();
  assert.throws(() => withRetry(() => { throw lockError("EBUSY"); }, { delays: [20] }), { code: "EBUSY" });
  assert.ok(Date.now() - started >= 15);
});

test("writeConfig rides out a brief lock on the config file", (t) => {
  const dir = tempDir(t);
  const filePath = path.join(dir, "config.json");
  const { fake } = lockingFs("renameSync", 3);
  writeConfig({ license: { instance: "inst-1" } }, { filePath, writeOptions: { platform: "win32", fsImpl: fake, sleep: () => {} } });
  assert.deepEqual(readConfig({ filePath }).config, { license: { instance: "inst-1" } });
});

test("license activation survives a brief lock on the config save and does not deactivate", async (t) => {
  const dir = tempDir(t);
  const filePath = path.join(dir, "config.json");
  // Each save locks briefly once, as an antivirus scan of the freshly written file would.
  const writeCfg = (config) => {
    const { fake } = lockingFs("renameSync", 1);
    writeConfig(config, { filePath, writeOptions: { platform: "win32", fsImpl: fake, sleep: () => {} } });
  };
  const secrets = new Map();
  const calls = [];
  const manager = createLicenseManager({
    readConfig: () => readConfig({ filePath }).config,
    writeConfig: writeCfg,
    store: { get: (n) => secrets.get(n) || "", has: (n) => secrets.has(n), set: (n, v) => secrets.set(n, v), prepareSet: (n, v) => () => secrets.set(n, v), delete: (n) => secrets.delete(n) },
    request: async (action) => { calls.push(action); return { valid: true, instanceId: "inst-1", customerEmail: "a@b.c", productName: "ClipSpike" }; },
    now: () => new Date("2026-11-01T00:00:00.000Z"),
    build: { licenseRequired: true },
    env: {}
  });
  const state = await manager.activate("KEY-1");
  assert.equal(state.mode, "licensed");
  assert.deepEqual(calls, ["activate"]);
  assert.equal(secrets.get("license.key"), "KEY-1");
  assert.equal(readConfig({ filePath }).config.license.instance, "inst-1");
});
