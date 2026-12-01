const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { backoffDelay, capRetryAfter, isReauthRequired, MAX_RETRY_AFTER_MS } = require("../lib/backoff.js");
const { createJobStore } = require("../lib/jobstore.js");
const { createDropboxClient } = require("../lib/dropbox.js");
const { createGoogleDriveClient } = require("../lib/google-drive.js");

test("backoffDelay grows exponentially, is capped and jittered within bounds", () => {
  const mid = () => 0.5; // zero jitter
  assert.equal(backoffDelay(0, { baseMs: 500, capMs: 8000, random: mid }), 500);
  assert.equal(backoffDelay(2, { baseMs: 500, capMs: 8000, random: mid }), 2000);
  assert.equal(backoffDelay(20, { baseMs: 500, capMs: 8000, random: mid }), 8000);
  assert.equal(backoffDelay(1, { baseMs: 1000, capMs: 8000, jitter: 0.2, random: () => 0 }), 1600);
  assert.equal(backoffDelay(1, { baseMs: 1000, capMs: 8000, jitter: 0.2, random: () => 1 }), 2400);
  for (let i = 0; i < 50; i += 1) assert.ok(backoffDelay(30, { capMs: 8000 }) <= 8000);
});

test("capRetryAfter bounds server supplied waits", () => {
  assert.equal(capRetryAfter(2000), 2000);
  assert.equal(capRetryAfter(24 * 3600 * 1000), MAX_RETRY_AFTER_MS);
  assert.equal(capRetryAfter(-5), 0);
  assert.equal(capRetryAfter("nope"), 0);
});

test("isReauthRequired recognises revoked OAuth grants only", () => {
  assert.equal(isReauthRequired({ body: { error: "invalid_grant" } }), true);
  assert.equal(isReauthRequired({ code: "reauth_required" }), true);
  assert.equal(isReauthRequired({ body: { error: "temporarily_unavailable" } }), false);
  assert.equal(isReauthRequired(null), false);
});

const reply = (body, status) => ({ ok: status < 300, status, headers: { get: () => null }, async text() { return JSON.stringify(body); } });

test("a revoked Dropbox refresh token surfaces as reauth_required", async () => {
  const client = createDropboxClient(
    { refreshToken: "r", appKey: "k" },
    { fetchImpl: async () => reply({ error: "invalid_grant" }, 400), sleep: async () => {} }
  );
  await assert.rejects(client.getAccessToken(true), (error) => error.code === "reauth_required" && isReauthRequired(error));
});

test("a revoked Google refresh token surfaces as reauth_required", async () => {
  const client = createGoogleDriveClient(
    { refreshToken: "r", clientId: "k", clientSecret: "s" },
    { fetchImpl: async () => reply({ error: "invalid_grant" }, 400), sleep: async () => {} }
  );
  await assert.rejects(client.getAccessToken(true), (error) => error.code === "reauth_required");
});

test("failed and needs-reauth jobs leave due() and are revived on demand", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "clipspike-backoff-"));
  try {
    const store = createJobStore({ stateDir: dir });
    store.enqueue({ id: "a", status: "failed", attempts: 10 });
    store.enqueue({ id: "b", status: "needs-reauth", attempts: 1 });
    store.enqueue({ id: "c", status: "pending", attempts: 0 });
    assert.deepEqual(store.due().map((item) => item.id), ["c"]);
    store.revive();
    assert.deepEqual(store.due().map((item) => item.id).sort(), ["a", "b", "c"]);
    assert.equal(store.listQueue().find((item) => item.id === "a").attempts, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
