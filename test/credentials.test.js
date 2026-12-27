const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createCredentialStore, dpapiRunner } = require("../lib/credentials.js");
const { readConfig, writeConfig } = require("../lib/appconfig.js");
const { createLicenseManager } = require("../win/main/license.js");
const cli = require("../tools/credentials.js");

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "hd-cred-"));

// Stand-in for the DPAPI script: reversible, and bound to the account name the
// way the real entropy is, so a blob copied to another name cannot be read.
function fakeRun() {
  const calls = [];
  const run = (op, account, input) => {
    calls.push(op);
    if (op === "protect") return Buffer.from(`ENC|${account}|${input}`).toString("base64");
    const [tag, boundTo, payload] = Buffer.from(input, "base64").toString().split("|");
    if (tag !== "ENC" || boundTo !== account) throw new Error("The data is invalid.");
    return payload;
  };
  return { run, calls };
}

const make = (extra = {}) => {
  const dir = tempDir();
  const fake = fakeRun();
  const store = createCredentialStore({ platform: "win32", env: {}, dir, run: fake.run, respectDisableFlag: false, ...extra });
  return { dir, store, ...fake };
};

test("a secret round-trips and is not stored in plain text", () => {
  const { dir, store } = make();
  try {
    assert.equal(store.backend, "dpapi");
    assert.equal(store.get("google.refresh"), "");
    assert.equal(store.set("google.refresh", "1//refresh-token-value"), true);
    assert.equal(store.get("google.refresh"), "1//refresh-token-value");
    assert.equal(store.has("google.refresh"), true);
    const onDisk = fs.readFileSync(path.join(dir, "credentials.json"), "utf8");
    assert.equal(onDisk.includes("refresh-token-value"), false);
    // a fresh store (a new process) reads the same file
    const again = createCredentialStore({ platform: "win32", env: {}, dir, run: fakeRun().run, respectDisableFlag: false });
    assert.equal(again.get("google.refresh"), "1//refresh-token-value");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("PowerShell reads one newline-terminated secret over stdin", () => {
  const input = Buffer.from("test secret").toString("base64");
  const run = dpapiRunner({
    platform: "win32",
    spawn: (_binary, args, options) => {
      const script = Buffer.from(args.at(-1), "base64").toString("utf16le");
      assert.match(script, /Console\]::In\.ReadLine\(\)/);
      assert.equal(options.input, input + "\n");
      assert.ok(!args.includes(input));
      return { status: 0, stdout: "encrypted" };
    }
  });
  assert.equal(run("protect", "license.key", input), "encrypted");
});

test("preparing a credential does not write it until committed", () => {
  const { dir, store, calls } = make();
  try {
    const commit = store.prepareSet("license.key", "secret");
    assert.deepEqual(calls, ["protect"]);
    assert.equal(store.has("license.key"), false);
    commit();
    assert.equal(store.get("license.key"), "secret");
    assert.deepEqual(calls, ["protect"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("list, delete and has", () => {
  const { dir, store } = make();
  try {
    store.set("dropbox.refresh", "a");
    store.set("google.refresh", "b");
    assert.deepEqual(store.list(), ["dropbox.refresh", "google.refresh"]);
    assert.equal(store.delete("dropbox.refresh"), true);
    assert.equal(store.delete("dropbox.refresh"), false);
    assert.equal(store.has("dropbox.refresh"), false);
    assert.equal(store.get("dropbox.refresh"), "");
    assert.deepEqual(store.list(), ["google.refresh"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("invalid names and empty secrets are rejected", () => {
  const { dir, store } = make();
  try {
    for (const bad of ["", "Has Space", "../escape", "-leading", "a/b", "a".repeat(80)]) {
      assert.throws(() => store.set(bad, "x"), /Invalid credential name/);
      assert.equal(store.get(bad), "");
    }
    assert.throws(() => store.set("google.refresh", ""), /empty secret/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("every name the recorder reads is a valid credential name", () => {
  const { ACCOUNT } = require("../lib/credentials.js");
  for (const name of ["dropbox.refresh", "dropbox.appSecret", "google.refresh", "google.clientSecret", "kick.clientSecret", "kick.relayToken", "license.key"]) {
    assert.ok(ACCOUNT.test(name), `${name} must be accepted`);
  }
  const { dir, store } = make();
  try {
    store.set("dropbox.appSecret", "s1");
    store.set("dropbox.appsecret", "s2");
    assert.equal(store.get("dropbox.appSecret"), "s1", "names are case-sensitive");
    assert.equal(store.get("dropbox.appsecret"), "s2");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a blob copied to another name cannot be decrypted", () => {
  const { dir, store } = make();
  try {
    store.set("dropbox.refresh", "dropbox-secret");
    const file = path.join(dir, "credentials.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    data.entries["google.refresh"] = data.entries["dropbox.refresh"];
    fs.writeFileSync(file, JSON.stringify(data));
    assert.equal(store.get("google.refresh"), "");
    assert.equal(store.get("dropbox.refresh"), "dropbox-secret");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a corrupt or foreign store file reads as empty and can be rewritten", () => {
  const { dir, store } = make();
  try {
    const file = path.join(dir, "credentials.json");
    fs.writeFileSync(file, "{not json");
    assert.equal(store.get("google.refresh"), "");
    assert.deepEqual(store.list(), []);
    fs.writeFileSync(file, JSON.stringify({ version: 99, entries: { "google.refresh": "x" } }));
    assert.equal(store.has("google.refresh"), false);
    store.set("google.refresh", "ok");
    assert.equal(store.get("google.refresh"), "ok");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a failing PowerShell never throws from get, and surfaces from set", () => {
  const { dir } = make();
  try {
    const store = createCredentialStore({ platform: "win32", env: {}, dir, respectDisableFlag: false,
      run: () => { throw new Error("Could not run PowerShell: ENOENT"); } });
    assert.throws(() => store.set("google.refresh", "x"), /PowerShell/);
    fs.writeFileSync(path.join(dir, "credentials.json"), JSON.stringify({ version: 1, entries: { "google.refresh": "AAAA" } }));
    assert.equal(store.get("google.refresh"), "");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("decrypted values are reused until the stored blob changes", () => {
  const { dir, store, calls } = make();
  try {
    store.set("google.refresh", "v1");
    const base = calls.length;
    store.get("google.refresh"); store.get("google.refresh");
    assert.equal(calls.length, base, "no decrypt while the blob is unchanged");
    // another process (the UI) saves a new token
    const other = createCredentialStore({ platform: "win32", env: {}, dir, run: fakeRun().run, respectDisableFlag: false });
    other.set("google.refresh", "v2");
    assert.equal(store.get("google.refresh"), "v2");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("CLIPSPIKE_KEYCHAIN=0 disables the store", () => {
  const { dir } = make();
  try {
    const fake = fakeRun();
    const on = createCredentialStore({ platform: "win32", env: {}, dir, run: fake.run, respectDisableFlag: false });
    on.set("google.refresh", "secret");
    const off = createCredentialStore({ platform: "win32", env: { CLIPSPIKE_KEYCHAIN: "0" }, dir, run: fake.run });
    assert.equal(off.get("google.refresh"), "");
    assert.equal(off.has("google.refresh"), false);
    assert.deepEqual(off.list(), []);
    assert.throws(() => off.set("google.refresh", "x"), /disabled/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("macOS reads Keychain through security, uncached, and cannot write from the engine", () => {
  const seen = [];
  const security = (bin, args) => { seen.push([bin, args]); return { status: 0, stdout: `token-${seen.length}\n` }; };
  const store = createCredentialStore({ platform: "darwin", env: {}, security, respectDisableFlag: false });
  assert.equal(store.backend, "keychain");
  assert.equal(store.get("google.refresh"), "token-1");
  assert.equal(store.get("google.refresh"), "token-2");
  assert.deepEqual(seen[0], ["/usr/bin/security", ["find-generic-password", "-w", "-s", "com.clipspike.app.credentials", "-a", "google.refresh"]]);
  assert.throws(() => store.set("google.refresh", "x"), /macOS/);
});

test("platforms without a store return nothing", () => {
  const store = createCredentialStore({ platform: "linux", env: {}, respectDisableFlag: false });
  assert.equal(store.backend, "none");
  assert.equal(store.get("google.refresh"), "");
  assert.throws(() => store.set("google.refresh", "x"), /no credential store/);
});

test("credentials CLI: has, delete, list, and refusal without a store", async () => {
  const { dir, store } = make();
  const log = console.log;
  const lines = [];
  console.log = (line) => lines.push(line);
  try {
    store.set("google.refresh", "x");
    assert.equal(await cli.main(["has", "google.refresh"], store), 0);
    assert.equal(await cli.main(["has", "nope"], store), 1);
    assert.equal(await cli.main(["list"], store), 0);
    assert.deepEqual(lines, ["google.refresh"]);
    assert.equal(await cli.main(["delete", "google.refresh"], store), 0);
    assert.equal(await cli.main(["bogus"], store), 2);
    const none = createCredentialStore({ platform: "linux", env: {}, respectDisableFlag: false });
    const error = console.error; console.error = () => {};
    assert.equal(await cli.main(["set", "x"], none), 2);
    console.error = error;
  } finally { console.log = log; fs.rmSync(dir, { recursive: true, force: true }); }
});

// Runs only on Windows, where the Windows CI job exercises the real DPAPI path.
test("real Windows DPAPI round trip, including Unicode and name binding", { skip: process.platform !== "win32" }, () => {
  const dir = tempDir();
  try {
    const store = createCredentialStore({ dir, respectDisableFlag: false });
    const secret = "tökén-✓-1//abc";
    store.set("google.refresh", secret);
    store.set("dropbox.refresh", "other");
    assert.equal(fs.readFileSync(path.join(dir, "credentials.json"), "utf8").includes("abc"), false);
    const fresh = createCredentialStore({ dir, respectDisableFlag: false });
    assert.equal(fresh.get("google.refresh"), secret);
    const file = path.join(dir, "credentials.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    data.entries["dropbox.refresh"] = data.entries["google.refresh"];
    fs.writeFileSync(file, JSON.stringify(data));
    assert.equal(createCredentialStore({ dir, respectDisableFlag: false }).get("dropbox.refresh"), "");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a stored secret that cannot be read is reported once, and still counts as present", () => {
  const reports = [];
  let broken = false;
  const dir = tempDir();
  const inner = fakeRun();
  const run = (op, account, input, legacy) => {
    if (broken && op === "unprotect") throw new Error("Could not run PowerShell: spawnSync powershell.exe ETIMEDOUT");
    return inner.run(op, account, input, legacy);
  };
  let clock = 0;
  const store = createCredentialStore({ platform: "win32", env: {}, dir, run, respectDisableFlag: false, now: () => clock, onReadError: (account, error) => reports.push([account, error.message]) });
  try {
    store.set("license.key", "SECRET-VALUE");
    broken = true;
    const fresh = createCredentialStore({ platform: "win32", env: {}, dir, run, respectDisableFlag: false, now: () => clock, onReadError: (account, error) => reports.push([account, error.message]) });
    assert.equal(fresh.get("license.key"), "", "an unreadable secret reads as empty");
    assert.equal(fresh.has("license.key"), true, "but the entry is still there, so callers can tell it from no key");
    fresh.get("license.key");
    fresh.get("license.key");
    assert.equal(reports.length, 1, "reported once, not on every read");
    assert.match(reports[0][1], /ETIMEDOUT/);
    broken = false;
    clock += 61000;
    assert.equal(fresh.get("license.key"), "SECRET-VALUE", "a later read works again");
    broken = true;
    const again = createCredentialStore({ platform: "win32", env: {}, dir, run, respectDisableFlag: false, onReadError: (a, e) => reports.push([a, e.message]) });
    again.get("license.key");
    assert.equal(reports.length, 2, "a new failure after a success is reported again");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a missing secret is not a read failure, and a throwing reporter cannot break a read", () => {
  const reports = [];
  const { dir, store } = make({ onReadError: () => { reports.push(1); throw new Error("reporter bug"); } });
  try {
    assert.equal(store.get("license.key"), "");
    assert.equal(reports.length, 0, "no entry means nothing to report");
    store.set("license.key", "v");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a damaged store is set aside, not silently overwritten, before a write", () => {
  const { dir, store } = make();
  try {
    const file = path.join(dir, "credentials.json");
    fs.writeFileSync(file, "{ not json");
    store.set("dropbox.refresh", "new-token");
    assert.equal(store.get("dropbox.refresh"), "new-token");
    const backups = fs.readdirSync(dir).filter((name) => name.startsWith("credentials.json.damaged-"));
    assert.equal(backups.length, 1);
    assert.equal(fs.readFileSync(path.join(dir, backups[0]), "utf8"), "{ not json");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("saving one secret keeps the others", () => {
  const { dir, store } = make();
  try {
    store.set("license.key", "KEY-1");
    store.set("dropbox.refresh", "token");
    assert.equal(store.get("license.key"), "KEY-1");
    assert.deepEqual(store.list(), ["dropbox.refresh", "license.key"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a store that cannot be read makes a write fail instead of dropping the other secrets", () => {
  const { dir, store } = make();
  try {
    fs.mkdirSync(path.join(dir, "credentials.json")); // readFileSync fails with EISDIR
    assert.throws(() => store.set("license.key", "KEY-1"), /could not be read/);
    assert.ok(fs.statSync(path.join(dir, "credentials.json")).isDirectory());
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Fails the next `times` reads of one file. EBUSY is retried as a brief lock; EIO is not.
function failReads(t, file, times, code) {
  const read = fs.readFileSync;
  t.mock.method(fs, "readFileSync", (target, ...rest) => {
    if (target === file && times-- > 0) throw Object.assign(new Error(`${code}: read failed`), { code });
    return read(target, ...rest);
  });
}

test("a brief lock while saving one secret keeps the license key", (t) => {
  const { dir, store } = make();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  store.set("license.key", "KEY-1");
  failReads(t, path.join(dir, "credentials.json"), 1, "EBUSY");
  store.set("dropbox.refresh", "token");
  assert.equal(store.get("license.key"), "KEY-1");
  assert.equal(store.get("dropbox.refresh"), "token");
});

test("a brief lock on the settings file is not read as empty settings", (t) => {
  const dir = tempDir();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, "config.json");
  writeConfig({ license: { instance: "inst-1" } }, { filePath });
  failReads(t, filePath, 1, "EBUSY");
  assert.deepEqual(readConfig({ filePath }), { config: { license: { instance: "inst-1" } }, path: filePath, error: null });
});

function licensed(t) {
  const { dir, store } = make();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let config = { license: { trialStartedAt: "2026-01-01T00:00:00.000Z", instance: "inst-1" } };
  const calls = [];
  store.set("license.key", "KEY-1");
  const manager = createLicenseManager({
    readConfig: () => config, writeConfig: (value) => { config = value; }, store,
    request: async (action, options) => { calls.push([action, options.instanceId]); return { valid: true, instanceId: "inst-2" }; },
    build: { licenseRequired: true }, env: {}
  });
  return { store, manager, calls, file: path.join(dir, "credentials.json"), instance: () => config.license.instance };
}

test("removing a license while the store cannot be read keeps the activation", async (t) => {
  const { store, manager, calls, file, instance } = licensed(t);
  failReads(t, file, Infinity, "EIO");
  await assert.rejects(manager.deactivate(), /could not be read/);
  t.mock.restoreAll();
  assert.equal(instance(), "inst-1");
  assert.deepEqual(calls, []);
  assert.equal(store.get("license.key"), "KEY-1");
});

test("activating while the store cannot be read releases the new seat and keeps the old key", async (t) => {
  const { store, manager, calls, file, instance } = licensed(t);
  failReads(t, file, Infinity, "EIO");
  await assert.rejects(manager.activate("KEY-2"), /could not be read/);
  t.mock.restoreAll();
  assert.deepEqual(calls, [["activate", undefined], ["deactivate", "inst-2"]]);
  assert.equal(instance(), "inst-1");
  assert.equal(store.get("license.key"), "KEY-1");
});
