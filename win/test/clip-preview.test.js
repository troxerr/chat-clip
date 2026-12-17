"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { previewUrl, previewHandler } = require("../main/clip-preview");

test("preview serves only library clips and supports byte ranges for seeking", async () => {
  const file = path.resolve(__dirname, "../../site/media/sample-highlight.mp4");
  const bytes = fs.readFileSync(file);
  const handler = previewHandler((id) => id === "clip 1" ? file : null);
  const url = previewUrl("clip 1");
  const head = await handler(new Request(url, { method: "HEAD" }));
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("Content-Length"), String(bytes.length));
  assert.equal(head.body, null);

  for (const [range, start, end] of [["bytes=3-9", 3, 9], ["bytes=-8", bytes.length - 8, bytes.length - 1]]) {
    const response = await handler(new Request(url, { headers: { Range: range } }));
    assert.equal(response.status, 206);
    assert.equal(response.headers.get("Content-Range"), `bytes ${start}-${end}/${bytes.length}`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(start, end + 1));
  }
  assert.equal((await handler(new Request(url, { headers: { Range: "bytes=999999-" } }))).status, 416);
  assert.equal((await handler(new Request(previewUrl("missing")))).status, 404);
  assert.equal((await handler(new Request("clipspike-preview://elsewhere/file.mp4"))).status, 404);
});
