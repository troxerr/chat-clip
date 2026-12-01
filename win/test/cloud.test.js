const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createCloud, spawnBridge } = require("../main/cloud.js");

function harness({ build = { dropboxAppKey: "dbx", googleClientId: "gid", googleClientSecret: "gsec" }, result } = {}) {
  let config = {};
  const secrets = new Map();
  const calls = [];
  const cloud = createCloud({
    readConfig: () => JSON.parse(JSON.stringify(config)),
    writeConfig: (c) => { config = JSON.parse(JSON.stringify(c)); },
    store: { get: (n) => secrets.get(n) || "", has: (n) => secrets.has(n), set: (n, v) => secrets.set(n, v), delete: (n) => secrets.delete(n) },
    build,
    runBridge: async (options) => { calls.push(options); return result || { ok: true, refreshToken: "refresh-1", account: "me@example.com" }; }
  });
  return { cloud, secrets, calls, config: () => config };
}

test("a build without client ids reports providers as unavailable and refuses to connect", async () => {
  const h = harness({ build: {} });
  assert.equal(h.cloud.state().dropbox.available, false);
  await assert.rejects(h.cloud.connect("dropbox"), /not set up in this build/);
  assert.equal(h.calls.length, 0);
});

test("connecting Dropbox stores the token in the credential store and selects it", async () => {
  const h = harness();
  const state = await h.cloud.connect("dropbox");
  assert.equal(h.secrets.get("dropbox.refresh"), "refresh-1");
  assert.equal(h.config().dropbox.appKey, "dbx");
  assert.equal(h.config().storage.mode, "dropbox");
  assert.equal(JSON.stringify(h.config()).includes("refresh-1"), false);
  assert.deepEqual(state.dropbox, { label: "Dropbox", available: true, connected: true, account: "me@example.com" });
  assert.equal(state.mode, "dropbox");
});

test("Google Drive also keeps the client secret in the credential store, not the config", async () => {
  const h = harness();
  await h.cloud.connect("googleDrive");
  assert.equal(h.secrets.get("google.clientSecret"), "gsec");
  assert.equal(h.config().googleDrive.clientId, "gid");
  assert.equal(JSON.stringify(h.config()).includes("gsec"), false);
});

test("a failed authorization changes nothing", async () => {
  const h = harness({ result: { ok: false, error: "access_denied" } });
  await assert.rejects(h.cloud.connect("dropbox"), /access_denied/);
  assert.equal(h.secrets.size, 0);
  assert.deepEqual(h.config(), {});
});

test("disconnecting removes the token and falls back to local storage", async () => {
  const h = harness();
  await h.cloud.connect("dropbox");
  const state = h.cloud.disconnect("dropbox");
  assert.equal(h.secrets.size, 0);
  assert.equal(state.mode, "local");
  assert.equal(state.dropbox.connected, false);
});

test("setMode only accepts local or a connected provider", async () => {
  const h = harness();
  assert.throws(() => h.cloud.setMode("dropbox"), /Connect that service first/);
  await h.cloud.connect("dropbox");
  assert.equal(h.cloud.setMode("local").mode, "local");
  assert.equal(h.cloud.setMode("dropbox").mode, "dropbox");
  assert.throws(() => h.cloud.setMode("ftp"), /Connect that service first/);
});

test("spawnBridge passes the secret by environment and returns the last JSON line", async () => {
  let seen;
  const spawnImpl = (execPath, args, options) => {
    seen = { execPath, args, options };
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.kill = () => {};
    setImmediate(() => { child.stdout.emit("data", 'noise\n{"ok":true,"refreshToken":"r"}\n'); child.emit("close", 0); });
    return child;
  };
  const run = spawnBridge({ spawnImpl, execPath: "electron.exe", script: "bridge.js" });
  const result = await run({ provider: "google", clientId: "gid", clientSecret: "s3cret" });
  assert.deepEqual(result, { ok: true, refreshToken: "r" });
  assert.equal(seen.args.includes("s3cret"), false);
  assert.equal(seen.options.env.OAUTH_CLIENT_SECRET, "s3cret");
  assert.equal(seen.options.env.ELECTRON_RUN_AS_NODE, "1");
});
