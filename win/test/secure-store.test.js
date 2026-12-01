const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { createCredentialStore } = require("../../lib/credentials.js");
const { createSecureStore, FILE } = require("../main/secure-store.js");
const { Engine } = require("../main/engine.js");

// A reversible stand-in for safeStorage; the stored bytes never contain the plain text.
function fakeSafeStorage({ available = true, tamper = false } = {}) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (text) => Buffer.from("enc:" + Buffer.from(text, "utf8").toString("hex")),
    decryptString: (buffer) => {
      const raw = buffer.toString();
      if (!raw.startsWith("enc:")) throw new Error("cannot decrypt");
      const text = Buffer.from(raw.slice(4), "hex").toString("utf8");
      return tamper ? text + "x" : text;
    }
  };
}

// A fake PowerShell DPAPI runner for the legacy store.
const protect = (b64) => "P:" + b64;
const fakeRun = (op, _account, input) => (op === "protect" ? protect(input) : input.replace(/^P:/, ""));
const fakeRunAsync = async (...args) => fakeRun(...args);

function harness({ safe = {}, runFails = false, onReadError } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clipspike-secure-"));
  const run = runFails ? () => { throw new Error("PowerShell took too long."); } : fakeRun;
  const dpapi = createCredentialStore({ platform: "win32", env: {}, dir, run, runAsync: runFails ? async () => { throw new Error("slow"); } : fakeRunAsync, respectDisableFlag: false });
  const seed = createCredentialStore({ platform: "win32", env: {}, dir, run: fakeRun, runAsync: fakeRunAsync, respectDisableFlag: false });
  const safeStorage = fakeSafeStorage(safe);
  const store = createSecureStore({ safeStorage, dpapiStore: dpapi, dir, onReadError });
  return { store, dpapi, seed, dir, safeStorage, file: path.join(dir, FILE), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("secrets are stored with safeStorage, never in plain text, and the old DPAPI copy is removed", () => {
  const h = harness();
  try {
    h.seed.set("dropbox.refresh", "old-token");
    assert.equal(h.store.set("dropbox.refresh", "new-token"), true);
    assert.equal(h.store.get("dropbox.refresh"), "new-token");
    assert.equal(h.store.backend, "safeStorage");
    assert.equal(fs.readFileSync(h.file, "utf8").includes("new-token"), false);
    assert.deepEqual(h.dpapi.list(), []);
    assert.equal(h.store.has("dropbox.refresh"), true);
  } finally { h.cleanup(); }
});

test("when safeStorage is unavailable it falls back to the DPAPI store and keeps working", () => {
  const h = harness({ safe: { available: false } });
  try {
    h.store.set("google.refresh", "tok");
    assert.equal(h.store.get("google.refresh"), "tok");
    assert.equal(fs.existsSync(h.file), false);
    assert.deepEqual(h.dpapi.list(), ["google.refresh"]);
    assert.deepEqual(h.store.engineEnv(), {}); // the recorder reads the DPAPI store itself
  } finally { h.cleanup(); }
});

test("migration moves DPAPI secrets into safeStorage, deletes the old copies, and is idempotent", async () => {
  const h = harness();
  try {
    h.seed.set("license.key", "LICENSE-123");
    h.seed.set("dropbox.refresh", "refresh-abc");
    assert.equal(h.store.get("license.key"), "LICENSE-123"); // readable before migration
    const first = await h.store.migrate();
    assert.deepEqual(first.migrated.sort(), ["dropbox.refresh", "license.key"]);
    assert.deepEqual(first.failed, []);
    assert.deepEqual(h.dpapi.list(), []);
    assert.equal(h.store.get("license.key"), "LICENSE-123");
    assert.equal(h.store.get("dropbox.refresh"), "refresh-abc");
    const raw = fs.readFileSync(h.file, "utf8");
    assert.equal(raw.includes("LICENSE-123") || raw.includes("refresh-abc"), false);
    const second = await h.store.migrate();
    assert.deepEqual(second.migrated, []);
  } finally { h.cleanup(); }
});

test("a secret that cannot be read is left in the DPAPI store, reported, and retried next time", async () => {
  const h = harness({ runFails: true });
  try {
    // Seed through a working store sharing the same file.
    h.seed.set("dropbox.refresh", "keep-me");
    const result = await h.store.migrate();
    assert.equal(result.migrated.length, 0);
    assert.equal(result.failed.length, 1);
    assert.deepEqual(h.dpapi.list(), ["dropbox.refresh"]);
    assert.equal(fs.existsSync(h.file), false);
  } finally { h.cleanup(); }
});

test("a migration that does not verify keeps the original and writes nothing", async () => {
  const h = harness({ safe: { tamper: true } });
  try {
    h.seed.set("dropbox.refresh", "keep-me");
    const result = await h.store.migrate();
    assert.equal(result.failed[0].error, "verification failed");
    assert.deepEqual(h.dpapi.list(), ["dropbox.refresh"]);
    assert.equal(fs.existsSync(h.file), false);
  } finally { h.cleanup(); }
});

test("migration is skipped when safeStorage is unavailable", async () => {
  const h = harness({ safe: { available: false } });
  try {
    h.seed.set("dropbox.refresh", "x");
    assert.equal((await h.store.migrate()).skipped, true);
    assert.deepEqual(h.dpapi.list(), ["dropbox.refresh"]);
  } finally { h.cleanup(); }
});

test("an unreadable safeStorage entry is reported once, never deleted, and still counts as present", () => {
  const errors = [];
  const h = harness({ onReadError: (account) => errors.push(account) });
  try {
    h.store.set("license.key", "abc");
    fs.writeFileSync(h.file, JSON.stringify({ version: 1, entries: { "license.key": Buffer.from("garbage").toString("base64") } }));
    const fresh = createSecureStore({ safeStorage: h.safeStorage, dpapiStore: h.dpapi, dir: h.dir, onReadError: (account) => errors.push(account) });
    assert.equal(fresh.get("license.key"), "");
    assert.equal(fresh.get("license.key"), "");
    assert.equal(fresh.has("license.key"), true);
    assert.deepEqual(errors, ["license.key"]);
    assert.equal(JSON.parse(fs.readFileSync(h.file, "utf8")).entries["license.key"] !== undefined, true);
  } finally { h.cleanup(); }
});

test("engineEnv maps recorder secrets to their environment variables and leaves the rest out", () => {
  const h = harness();
  try {
    h.store.set("dropbox.refresh", "dr");
    h.store.set("dropbox.appSecret", "ds");
    h.store.set("google.refresh", "gr");
    h.store.set("google.clientSecret", "gs");
    h.store.set("kick.relayToken", "kt");
    h.store.set("license.key", "never-for-the-recorder");
    assert.deepEqual(h.store.engineEnv(), {
      DROPBOX_REFRESH_TOKEN: "dr", DROPBOX_APP_SECRET: "ds", GOOGLE_REFRESH_TOKEN: "gr", GOOGLE_CLIENT_SECRET: "gs", CLIPSPIKE_KICK_RELAY_TOKEN: "kt"
    });
  } finally { h.cleanup(); }
});

test("delete removes the secret from both stores and validation rejects bad names", () => {
  const h = harness();
  try {
    h.seed.set("dropbox.refresh", "legacy");
    h.store.set("google.refresh", "g");
    assert.equal(h.store.delete("dropbox.refresh"), true);
    assert.equal(h.store.delete("google.refresh"), true);
    assert.equal(h.store.has("dropbox.refresh"), false);
    assert.deepEqual(h.store.list(), []);
    assert.throws(() => h.store.set("bad name!", "x"), /Invalid credential name/);
    assert.throws(() => h.store.set("google.refresh", ""), /empty secret/);
  } finally { h.cleanup(); }
});

test("the engine gets provider secrets on every launch, with explicit extras winning", () => {
  const seen = [];
  const spawnImpl = (_exec, _args, options) => {
    seen.push(options.env);
    const child = new EventEmitter();
    child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.stdin = new PassThrough();
    child.kill = () => {}; child.pid = 1;
    return child;
  };
  let secret = "first";
  const engine = new Engine({ script: "x.cjs", env: { BASE: "1" }, spawnImpl, envProvider: () => ({ DROPBOX_REFRESH_TOKEN: secret, BASE: "provider" }) });
  engine.start("abc", { EXTRA: "1" });
  assert.equal(seen[0].DROPBOX_REFRESH_TOKEN, "first");
  assert.equal(seen[0].BASE, "provider");
  assert.equal(seen[0].EXTRA, "1");
  assert.equal(seen[0].CLIPSPIKE_EVENTS, "1");
  const throwing = new Engine({ script: "x.cjs", env: { BASE: "1" }, spawnImpl, envProvider: () => { throw new Error("boom"); } });
  throwing.start("abc");
  assert.equal(seen[1].BASE, "1"); // a failing provider never blocks a capture
});
