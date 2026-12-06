"use strict";

const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const path = require("node:path");

const probe = promisify(execFile);

async function validateVideo(file, { ffmpegPath = "ffmpeg", width, height, duration, signal } = {}) {
  const extension = process.platform === "win32" ? ".exe" : "";
  const sibling = path.join(path.dirname(ffmpegPath), `ffprobe${extension}`);
  const args = ["-v", "error", "-show_streams", "-show_format", "-of", "json", file];
  let result;
  try {
    try {
      result = await probe(path.dirname(ffmpegPath) === "." ? "ffprobe" : sibling, args, { timeout: 8000, windowsHide: true, signal });
    } catch (error) {
      if (error.code !== "ENOENT" || path.dirname(ffmpegPath) === ".") throw error;
      result = await probe("ffprobe", args, { timeout: 8000, windowsHide: true, signal });
    }
  } catch (error) {
    signal?.throwIfAborted();
    if (error.code === "ENOENT") throw new Error("FFprobe is required to verify exports. Install the complete FFmpeg package.");
    throw new Error("FFprobe could not read the exported MP4. Check the source video and retry.");
  }
  const data = JSON.parse(result.stdout);
  const video = data.streams?.find(stream => stream.codec_type === "video" && !stream.disposition?.attached_pic);
  const seconds = Number(video?.duration || data.format?.duration);
  if (!video?.width || !video.height || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error("Export contains no playable video. Check whether the source range is available.");
  }
  if ((width && video.width !== width) || (height && video.height !== height)) {
    throw new Error(`Export is ${video.width}×${video.height}; expected ${width}×${height}. Check the framing preset.`);
  }
  if (duration && Math.abs(seconds - duration) > Math.max(1, Math.min(3, duration * 0.1))) {
    throw new Error(`Export duration is ${seconds.toFixed(1)}s; expected ${duration.toFixed(1)}s. Check the source timestamps and retry.`);
  }
}

module.exports = { validateVideo };
