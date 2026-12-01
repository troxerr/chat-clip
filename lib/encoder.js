"use strict";

const { spawnSync, execFile } = require("node:child_process");
const { cacheKey } = require("./encoder-cache.js");

const DEFAULT_BITRATE = "8M";
const HARDWARE = ["h264_nvenc", "h264_qsv", "h264_amf"];
// h264_mf is the Windows Media Foundation encoder; it is on every Windows PC
// except "N" editions without the Media Feature Pack. libopenh264 is a software
// encoder built into the bundled LGPL FFmpeg, so those PCs can still make clips.
const PROBE_ORDER = {
  win32: [...HARDWARE, "h264_mf", "libopenh264"],
  // Software encoders follow VideoToolbox so a Mac without a working hardware session (some VMs, a
  // misbehaving media engine) still makes clips when the bundled FFmpeg has one.
  darwin: ["h264_videotoolbox", "libx264", "libopenh264"],
  linux: []
};
// What to return when no probe succeeds (the encode will then report the real error).
const FALLBACK = { win32: "h264_mf", darwin: "h264_videotoolbox" };
const SUPPORTED = new Set(["auto", "h264_videotoolbox", "h264_nvenc", "h264_qsv", "h264_amf", "h264_mf", "libopenh264", "libx264"]);

function bitrateFor(width = 1080, height = 1920) {
  const pixels = Math.max(1, Number(width) || 1080) * Math.max(1, Number(height) || 1920);
  const bits = Math.round(Math.min(16_000_000, Math.max(4_000_000, pixels * 30 * 0.12)));
  return `${Math.round(bits / 100000) / 10}M`;
}

function rateArgs(bitrate) {
  return ["-b:v", bitrate, "-maxrate", bitrate, "-bufsize", bitrate];
}

function videoEncoderArgs({ codec = process.env.CLIPSPIKE_ENCODER || "auto", bitrate = DEFAULT_BITRATE } = {}) {
  if (codec === "auto") codec = resolveEncoder();
  switch (codec) {
    case "libx264":
      return ["-c:v", "libx264", "-preset", "veryfast", "-crf", "20"];
    case "h264_videotoolbox":
      return ["-c:v", "h264_videotoolbox", ...rateArgs(bitrate), "-allow_sw", "1"];
    case "h264_nvenc":
      return ["-c:v", "h264_nvenc", "-preset", "p4", "-rc", "vbr", ...rateArgs(bitrate)];
    case "h264_qsv":
      return ["-c:v", "h264_qsv", ...rateArgs(bitrate)];
    case "h264_amf":
      return ["-c:v", "h264_amf", "-quality", "speed", "-rc", "vbr_peak", ...rateArgs(bitrate)];
    case "h264_mf":
      return ["-c:v", "h264_mf", "-b:v", bitrate];
    case "libopenh264":
      return ["-c:v", "libopenh264", "-b:v", bitrate];
    default:
      throw new Error(`Unsupported video encoder: ${codec}`);
  }
}

function normalizedEncoder(value, platform = process.platform) {
  if (SUPPORTED.has(value)) return value;
  return platform === "darwin" ? "h264_videotoolbox" : "auto";
}

// Try a one-second test encode. Hardware encoders are listed by ffmpeg even
// when the PC has no matching GPU, so only an actual encode proves one works.
function canEncode(ffmpegPath, codec, spawnImpl = spawnSync) {
  const args = [
    "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "color=c=black:s=256x256:r=30:d=1",
    "-frames:v", "10",
    ...videoEncoderArgs({ codec, bitrate: "1M" }),
    "-pix_fmt", "yuv420p", "-f", "null", "-"
  ];
  try {
    const result = spawnImpl(ffmpegPath, args, { encoding: "utf8", timeout: 15000, windowsHide: true });
    return result.status === 0;
  } catch {
    return false;
  }
}

const resolved = new Map();

// CLIPSPIKE_ENCODER=<name> forces an encoder (development, and CI proving a
// specific one). Otherwise: the first encoder that really encodes on this
// machine, and if none does, FALLBACK so callers always get a name.
function resolveEncoderInfo({ ffmpegPath = "ffmpeg", platform = process.platform, spawnImpl = spawnSync, order, refresh = false, env = process.env } = {}) {
  const forced = String(env.CLIPSPIKE_ENCODER || "");
  if (forced && forced !== "auto" && SUPPORTED.has(forced)) return { codec: forced, probed: true, forced: true };
  const list = order || PROBE_ORDER[platform] || [];
  const key = `${ffmpegPath}|${platform}|${list.join(",")}`;
  if (!refresh && resolved.has(key)) return resolved.get(key);
  let choice = null;
  for (const codec of list) {
    if (canEncode(ffmpegPath, codec, spawnImpl)) { choice = codec; break; }
  }
  const probed = Boolean(choice);
  if (!choice) choice = (!order && FALLBACK[platform]) || list[list.length - 1] || "libx264";
  const info = { codec: choice, probed, forced: false };
  resolved.set(key, info);
  return info;
}

// `probed` is false when no encoder passed a test encode and the platform fallback was returned unproven.
function resolveEncoder(options) {
  return resolveEncoderInfo(options).codec;
}


function encodeArgs(codec) {
  return [
    "-hide_banner", "-loglevel", "error",
    "-f", "lavfi", "-i", "color=c=black:s=256x256:r=30:d=1",
    "-frames:v", "10",
    ...videoEncoderArgs({ codec, bitrate: "1M" }),
    "-pix_fmt", "yuv420p", "-f", "null", "-"
  ];
}

// Same test encode as canEncode, but it never blocks the event loop (a bad driver can hang for the full timeout).
function canEncodeAsync(ffmpegPath, codec, execImpl = execFile) {
  return new Promise((resolve) => {
    try {
      execImpl(ffmpegPath, encodeArgs(codec), { timeout: 15000, windowsHide: true }, (error) => resolve(!error));
    } catch {
      resolve(false);
    }
  });
}

// Non-blocking resolveEncoderInfo with an optional on-disk cache (see encoder-cache.js). A cached choice is
// reused only while the FFmpeg binary is unchanged and the entry is fresh; `refresh` forces a new probe.
async function resolveEncoderInfoAsync({ ffmpegPath = "ffmpeg", platform = process.platform, execImpl = execFile, order, refresh = false, env = process.env, cache = null } = {}) {
  const forced = String(env.CLIPSPIKE_ENCODER || "");
  if (forced && forced !== "auto" && SUPPORTED.has(forced)) return { codec: forced, probed: true, forced: true, cached: false };
  const list = order || PROBE_ORDER[platform] || [];
  const memoryKey = `${ffmpegPath}|${platform}|${list.join(",")}`;
  if (!refresh && resolved.has(memoryKey)) return { ...resolved.get(memoryKey), cached: false };
  const diskKey = cache ? cacheKey({ ffmpegPath, platform, order: list }, { env }) : "";
  if (cache && !refresh) {
    const hit = cache.get(diskKey);
    if (hit && list.includes(hit)) {
      const info = { codec: hit, probed: true, forced: false };
      resolved.set(memoryKey, info);
      return { ...info, cached: true };
    }
  }
  let choice = null;
  for (const codec of list) {
    if (await canEncodeAsync(ffmpegPath, codec, execImpl)) { choice = codec; break; }
  }
  const probed = Boolean(choice);
  if (!choice) choice = (!order && FALLBACK[platform]) || list[list.length - 1] || "libx264";
  const info = { codec: choice, probed, forced: false };
  resolved.set(memoryKey, info);
  if (cache) { if (probed) cache.set(diskKey, choice); else cache.clear(); }
  return { ...info, cached: false };
}

module.exports = {
  DEFAULT_BITRATE,
  SUPPORTED,
  PROBE_ORDER,
  FALLBACK,
  bitrateFor,
  videoEncoderArgs,
  normalizedEncoder,
  canEncode,
  resolveEncoder,
  resolveEncoderInfo,
  resolveEncoderInfoAsync,
  canEncodeAsync,
  // Forgets in-process results (tests, and a forced re-probe from the UI).
  resetEncoderMemo: () => resolved.clear()
};
