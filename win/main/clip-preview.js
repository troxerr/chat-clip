"use strict";

const fs = require("node:fs");
const { Readable } = require("node:stream");

const SCHEME = "clipspike-preview";

function previewUrl(id) {
  return `${SCHEME}://library/${Buffer.from(String(id)).toString("base64url")}`;
}

function previewHandler(resolveClip) {
  return async (request) => {
    if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405 });
    const match = request.url.match(/^clipspike-preview:\/\/library\/([A-Za-z0-9_-]{1,512})$/);
    if (!match) return new Response(null, { status: 404 });

    let file, size;
    try {
      const id = Buffer.from(match[1], "base64url").toString();
      if (previewUrl(id) !== request.url) return new Response(null, { status: 404 });
      file = resolveClip(id);
      if (!/\.mp4$/i.test(file)) return new Response(null, { status: 404 });
      const stat = await fs.promises.stat(file);
      if (!stat.isFile() || !stat.size) return new Response(null, { status: 404 });
      size = stat.size;
    } catch {
      return new Response(null, { status: 404 });
    }

    const headers = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes", "Cache-Control": "no-store" };
    let start = 0, end = size - 1, status = 200;
    const range = request.headers.get("range");
    if (range) {
      const parts = range.match(/^bytes=(\d*)-(\d*)$/);
      if (parts && (parts[1] || parts[2])) {
        start = parts[1] ? Number(parts[1]) : Math.max(0, size - Number(parts[2]));
        end = parts[1] && parts[2] ? Math.min(end, Number(parts[2])) : end;
      }
      if (!parts || (!parts[1] && !parts[2]) || !Number.isSafeInteger(start) || start > end) {
        return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
      }
      status = 206;
      headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    }
    headers["Content-Length"] = String(end - start + 1);
    const body = request.method === "HEAD" ? null : Readable.toWeb(fs.createReadStream(file, { start, end, signal: request.signal }), {
      strategy: { highWaterMark: 64 * 1024, size: (chunk) => chunk.byteLength }
    });
    return new Response(body, { status, headers });
  };
}

module.exports = { SCHEME, previewUrl, previewHandler };
