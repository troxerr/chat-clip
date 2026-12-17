const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = fs.readFileSync(path.join(__dirname, "..", "site", "home.js"), "utf8");

function element() {
  return {
    hidden: false, textContent: "", href: "", dateTime: "", className: "", children: [], attrs: {},
    classList: { add() {} },
    setAttribute(name, value) { this.attrs[name] = value; },
    addEventListener() {}, append(...kids) { this.children.push(...kids); },
    replaceChildren(...kids) { this.children = kids; }, replaceWith() {}, focus() {}
  };
}

// Runs site/home.js against a fake page and fake feeds; resolves once the loader has settled.
async function run(feeds) {
  const ids = {};
  const get = (id) => (ids[id] ||= element());
  for (const id of ["featured-media", "featured-link", "featured-fallback", "featured-skeleton", "featured-meta", "featured-streamer", "featured-game", "featured-time"]) get(id);
  ids["featured-fallback"].hidden = true;
  const warnings = [];
  const context = {
    document: { getElementById: get, createElement: () => element() },
    fetch: async (url) => {
      const feed = feeds[url];
      if (feed instanceof Error) throw feed;
      if (feed === undefined) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => feed };
    },
    console: { warn: (...args) => warnings.push(args.map(String).join(" ")) },
    location: { hostname: "clipspike.com" },
    URLSearchParams, Intl, Date, Number, Array, encodeURIComponent, window: {}
  };
  vm.runInNewContext(source, context);
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
  return { ids, warnings };
}

const clip = (id, views, extra = {}) => ({
  id, slug: id, title: `Clip ${id}`, streamer: "S", game: "G", createdAt: "2026-12-01T00:00:00Z", duration: 12, views,
  thumbnailUrl: "https://img.example/x.jpg", ...extra
});

test("a usable featured.json is shown and the skeleton and fallback text are hidden", async () => {
  const { ids } = await run({ "/app/data/featured.json": clip("Pinned", 5) });
  assert.equal(ids["featured-link"].textContent, "Clip Pinned");
  assert.equal(ids["featured-link"].hidden, false);
  assert.equal(ids["featured-fallback"].hidden, true);
  assert.equal(ids["featured-skeleton"].hidden, true);
  assert.equal(ids["featured-media"].attrs["aria-busy"], "false");
});

test("when featured.json is missing, the most-viewed eligible clip in the feed is used", async () => {
  const { ids, warnings } = await run({
    "/app/data/clips.json": { clips: [clip("Low", 10), clip("Top", 900), clip("Mature", 5000, { mature: true }), clip("Labelled", 4000, { matureLabels: ["Mature"] }), clip("NoThumb", 3000, { thumbnailUrl: "http://insecure/x.jpg" }), clip("bad slug!", 2000, { slug: "bad slug!" })] }
  });
  assert.equal(ids["featured-link"].textContent, "Clip Top");
  assert.equal(ids["featured-fallback"].hidden, true);
  assert.equal(warnings.length, 1);
});

test("a mature or unusable featured clip is ignored in favor of the feed", async () => {
  const { ids } = await run({ "/app/data/featured.json": clip("Pinned", 1, { mature: true }), "/app/data/clips.json": { clips: [clip("Fine", 7)] } });
  assert.equal(ids["featured-link"].textContent, "Clip Fine");
});

test("with no eligible clip anywhere, the empty text shows and the skeleton goes away", async () => {
  const { ids } = await run({ "/app/data/clips.json": { clips: [clip("M", 1, { mature: true })] } });
  assert.equal(ids["featured-fallback"].hidden, false);
  assert.equal(ids["featured-skeleton"].hidden, true);
  assert.equal(ids["featured-media"].hidden, true);
  assert.equal(ids["featured-link"].textContent, "");
});

test("a network failure on both feeds shows the empty text and logs the failure instead of hiding it", async () => {
  const { ids, warnings } = await run({ "/app/data/featured.json": new Error("offline"), "/app/data/clips.json": new Error("offline") });
  assert.equal(ids["featured-fallback"].hidden, false);
  assert.equal(ids["featured-skeleton"].hidden, true);
  assert.ok(warnings.some((w) => /failed to load/i.test(w)));
});
