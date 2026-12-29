const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "site", "home.js"), "utf8");

function element() {
  return {
    hidden: false, textContent: "", children: [], attrs: {},
    setAttribute(name, value) { this.attrs[name] = value; },
    addEventListener() {}, append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; }
  };
}

// Runs site/home.js against a fake page; resolves once the loader has settled.
async function run(fetchImpl) {
  const ids = {};
  const get = (id) => (ids[id] ||= element());
  get("featured-fallback").hidden = true; // as shipped in index.html
  vm.runInNewContext(source, {
    document: { getElementById: get, createElement: () => element() },
    fetch: fetchImpl, location: { hostname: "clipspike.com" },
    URLSearchParams, Intl, Date, Number, Math, String, encodeURIComponent, window: {}
  });
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return ids;
}

const reply = (body, ok = true) => async () => ({ ok, json: async () => body });
const clip = { id: "A", slug: "A", title: "T", streamer: "S", game: "G", duration: 12, createdAt: "2026-12-01T00:00:00Z", thumbnailUrl: "https://img.example/x.jpg" };

test("a featured clip replaces the placeholder and never shows the empty text", async () => {
  const ids = await run(reply(clip));
  assert.equal(ids["featured-fallback"].hidden, true);
  assert.equal(ids["featured-media"].hidden, false);
  assert.equal(ids["featured-media"].attrs["aria-busy"], "false");
  assert.equal(ids["featured-media"].children.length, 1);
});

for (const [name, fetchImpl] of [
  ["a missing feed", reply({}, false)],
  ["a null feed", reply(null)],
  ["a mature clip", reply({ ...clip, mature: true })],
  ["a network failure", async () => { throw new Error("offline"); }]
]) {
  test(`${name} removes the placeholder and shows the empty text`, async () => {
    const ids = await run(fetchImpl);
    assert.equal(ids["featured-fallback"].hidden, false);
    assert.equal(ids["featured-media"].hidden, true);
  });
}
