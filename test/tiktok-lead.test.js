const test = require("node:test");
const assert = require("node:assert/strict");
const { createHandler } = require("../api/tiktok-lead.js");

const env = {
  LEAD_WEBHOOK_SECRET: "s".repeat(32),
  KV_REST_API_URL: "https://redis.test",
  KV_REST_API_TOKEN: "t",
  LEAD_FORWARD_URL: "https://sheet.test"
};

function fakeFetch({ forwardOk = true } = {}) {
  const data = new Map();
  const forwarded = [];
  const impl = async (url, options) => {
    const body = JSON.parse(options.body);
    if (url === env.LEAD_FORWARD_URL) {
      forwarded.push(body);
      return { ok: forwardOk };
    }
    const [command, key, value] = body;
    let result = null;
    if (command === "SET" && !data.has(key)) { data.set(key, value); result = "OK"; }
    if (command === "EXISTS") result = data.has(key) ? 1 : 0;
    if (command === "DEL") result = data.delete(key) ? 1 : 0;
    return { ok: true, json: async () => ({ result }) };
  };
  return { impl, data, forwarded };
}

async function call(handler, { method = "POST", auth = "Bearer " + env.LEAD_WEBHOOK_SECRET, body } = {}) {
  const res = { setHeader() {}, end(text) { this.body = JSON.parse(text); } };
  await handler({ method, headers: { authorization: auth }, body }, res);
  return res;
}

test("stores and forwards a lead once", async () => {
  const fake = fakeFetch();
  const handler = createHandler(env, fake.impl);
  const body = { email: " Sam@Example.com ", name: "=HYPERLINK(1)", phone: "+1 555 010 0100", extra: "drop" };
  assert.equal((await call(handler, { body })).statusCode, 201);
  assert.deepEqual((await call(handler, { body })).body, { duplicate: true });
  assert.equal(fake.forwarded.length, 1);
  const [lead] = fake.forwarded;
  assert.equal(lead.email, "sam@example.com");
  assert.equal(lead.name, "'=HYPERLINK(1)");
  assert.equal(lead.phone, "+1 555 010 0100");
  assert.equal("extra" in lead, false);
});

test("rejects bad secret, method and email", async () => {
  const handler = createHandler(env, fakeFetch().impl);
  assert.equal((await call(handler, { auth: "Bearer nope", body: {} })).statusCode, 401);
  assert.equal((await call(handler, { method: "GET", body: {} })).statusCode, 405);
  assert.equal((await call(handler, { body: { email: "nope" } })).statusCode, 422);
  assert.equal((await call(handler, { body: "text" })).statusCode, 400);
  assert.equal((await call(createHandler({}, fakeFetch().impl), { body: {} })).statusCode, 503);
});

test("a failed forward can be retried, and a lead can be deleted", async () => {
  const fake = fakeFetch({ forwardOk: false });
  const handler = createHandler(env, fake.impl);
  const body = { email: "sam@example.com" };
  assert.equal((await call(handler, { body })).statusCode, 502);
  assert.equal(fake.data.size, 0);
  const ok = createHandler({ ...env, LEAD_FORWARD_URL: "" }, fake.impl);
  assert.equal((await call(ok, { body })).statusCode, 201);
  assert.deepEqual((await call(ok, { method: "DELETE", body })).body, { deleted: true });
});

test("a deleted address is not stored or forwarded again", async () => {
  const fake = fakeFetch();
  const handler = createHandler(env, fake.impl);
  const body = { email: "sam@example.com" };
  assert.equal((await call(handler, { body })).statusCode, 201);
  await call(handler, { method: "DELETE", body });
  assert.deepEqual((await call(handler, { body: { email: " SAM@example.com" } })).body, { suppressed: true });
  assert.equal(fake.forwarded.length, 1);
  assert.equal([...fake.data].join().includes("sam@example.com"), false);
});
