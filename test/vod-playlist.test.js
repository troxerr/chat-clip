const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { loadVodPlaylist, localVodRangeFromSegments } = require("../lib/vod-playlist");

test("two ranges reuse one redirected playlist and materialize their own media", async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "vod-playlist-test-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const playlist = "https://replay.example/playlist";
  const redirected = "https://cdn.example/vod/stream.m3u8";
  const requests = [];
  t.mock.method(globalThis, "fetch", async url => {
    requests.push(url);
    if (url !== playlist) return new Response(url);
    const response = new Response("#EXTM3U\n#EXTINF:10,\na.ts\n#EXTINF:10,\nb.ts\n#EXT-X-ENDLIST");
    Object.defineProperty(response, "url", { value: redirected });
    return response;
  });
  const signal = new AbortController().signal;
  const segments = await loadVodPlaylist(playlist, signal);
  const results = await Promise.all([1, 13].map(async start => {
    const folder = await fs.mkdtemp(path.join(root, "clip-"));
    const { input, seek } = await localVodRangeFromSegments(segments, { folder, start, duration: 4, signal });
    assert.match(await fs.readFile(input, "utf8"), /#EXTINF:10,\nmedia-0\.ts\n#EXT-X-ENDLIST/);
    return [seek, await fs.readFile(path.join(folder, "media-0.ts"), "utf8")];
  }));
  assert.deepEqual(results, [[1, "https://cdn.example/vod/a.ts"], [3, "https://cdn.example/vod/b.ts"]]);
  assert.deepEqual(requests.toSorted(), [playlist, "https://cdn.example/vod/a.ts", "https://cdn.example/vod/b.ts"].toSorted());
});
