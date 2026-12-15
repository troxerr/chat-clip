"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { pipeline } = require("node:stream/promises");

function parseVodSegments(text, base) {
  const segments = [];
  let position = 0;
  let duration;
  let init;
  let discontinuity = false;
  if (!text.startsWith("#EXTM3U")) throw new Error("Twitch did not return an HLS playlist.");
  for (const line of text.split(/\r?\n/).map(value => value.trim()).filter(Boolean)) {
    if (line.startsWith("#EXTINF:")) {
      duration = Number(line.slice(8).split(",")[0]);
    } else if (line.startsWith("#EXT-X-MAP:")) {
      const uri = /URI="([^"]+)"/.exec(line)?.[1];
      if (!uri || line.includes("BYTERANGE=")) throw new Error("Unsupported Twitch initialization segment.");
      init = new URL(uri, base).href;
    } else if (line.startsWith("#EXT-X-BYTERANGE:") || (line.startsWith("#EXT-X-KEY:") && !line.includes("METHOD=NONE"))) {
      throw new Error("This Twitch replay uses an unsupported media segment format.");
    } else if (line === "#EXT-X-DISCONTINUITY") {
      discontinuity = true;
    } else if (!line.startsWith("#")) {
      if (!Number.isFinite(duration) || duration <= 0) throw new Error("Twitch returned an invalid media segment duration.");
      segments.push({ start: position, end: position + duration, duration, uri: new URL(line, base).href, init, discontinuity });
      position += duration;
      duration = undefined;
      discontinuity = false;
    }
  }
  return segments;
}

async function fetchMedia(url, signal) {
  if (!/^https?:\/\//i.test(url)) throw new Error("Twitch returned an invalid media URL.");
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
  if (!response.ok || !response.body) throw new Error(`Twitch media returned HTTP ${response.status}.`);
  return response;
}

async function loadVodPlaylist(playlist, signal) {
  const response = await fetchMedia(playlist, signal);
  return parseVodSegments(await response.text(), response.url || playlist);
}

async function localVodRange(options) {
  const playlistSegments = await loadVodPlaylist(options.playlist, options.signal);
  return localVodRangeFromSegments(playlistSegments, options);
}

async function localVodRangeFromSegments(playlistSegments, { start, duration, folder, signal }) {
  const segments = playlistSegments.filter(segment => segment.end > start && segment.start < start + duration);
  if (!segments.length || segments.at(-1).end + 0.25 < start + duration) {
    throw new Error("Twitch did not return media for the whole selected range.");
  }
  const files = new Map();
  function localMedia(url, extension) {
    if (!files.has(url)) files.set(url, `media-${files.size}.${extension}`);
    return files.get(url);
  }
  const lines = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-PLAYLIST-TYPE:VOD",
    `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...segments.map(segment => segment.duration)))}`];
  let previousInit;
  for (const segment of segments) {
    if (segment.discontinuity) lines.push("#EXT-X-DISCONTINUITY");
    if (segment.init && segment.init !== previousInit) {
      previousInit = segment.init;
      lines.push(`#EXT-X-MAP:URI="${localMedia(segment.init, "mp4")}"`);
    }
    lines.push(`#EXTINF:${segment.duration},`, localMedia(segment.uri, segment.init ? "m4s" : "ts"));
  }
  const entries = [...files];
  for (let position = 0; position < entries.length; position += 4) {
    const results = await Promise.allSettled(entries.slice(position, position + 4).map(async ([url, name]) => {
      const media = await fetchMedia(url, signal);
      await pipeline(media.body, fs.createWriteStream(path.join(folder, name)), { signal });
    }));
    const failure = results.find(result => result.status === "rejected");
    if (failure) throw failure.reason;
  }
  lines.push("#EXT-X-ENDLIST", "");
  const input = path.join(folder, "selected.m3u8");
  fs.writeFileSync(input, lines.join("\n"));
  return { input, seek: Math.max(0, start - segments[0].start) };
}

module.exports = { localVodRange, loadVodPlaylist, localVodRangeFromSegments, parseVodSegments };
