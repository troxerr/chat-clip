"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { videoEncoderArgs, withEncoderFallback } = require("./encoder.js");
const { validateVideo } = require("./media-probe.js");
const { applyPriority } = require("./priority.js");

const activeChildren = new Set();

function buildConcatInput(files) {
  return "concat:" + files.join("|");
}

function buildArgs({ files, inputFile, offset, duration, target, encoder, bitrate = "8M" }) {
  return [
    "-hide_banner",
    "-loglevel", "error",
    "-nostdin",
    "-y",
    "-fflags", "+genpts",
    "-i", inputFile ?? buildConcatInput(files),
    "-ss", String(offset),
    "-t", String(duration),
    "-map", "0:v:0",
    "-map", "0:a?",
    ...videoEncoderArgs({ codec: encoder, bitrate }),
    "-pix_fmt", "yuv420p",
    "-c:a", "aac",
    "-b:a", "160k",
    "-af", "aresample=async=1",
    "-movflags", "+faststart",
    "-f", "mp4",
    target
  ];
}

function exportClip(options) {
  return withEncoderFallback(options, encodeClip);
}

function encodeClip({
  files,
  inputFile,
  offset,
  duration,
  target,
  ffmpegPath = "ffmpeg",
  encoder,
  bitrate = "8M",
  priority,
  signal,
  timeoutMs = 120000
}) {
  if (!inputFile && (!Array.isArray(files) || !files.length)) {
    return Promise.resolve({ ok: false, error: "No input segments." });
  }
  if (!target) return Promise.resolve({ ok: false, error: "No output target." });
  if (!Number.isFinite(offset) || offset < 0) return Promise.resolve({ ok: false, error: "Invalid offset." });
  if (!Number.isFinite(duration) || duration <= 0) return Promise.resolve({ ok: false, error: "Invalid duration." });

  if (signal?.aborted) return Promise.resolve({ ok: false, error: "Export cancelled." });
  const draft = target + ".partial";
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.rmSync(draft, { force: true });
  } catch (error) {
    return Promise.resolve({ ok: false, error: error.message });
  }

  return new Promise((resolve) => {
    let settled = false;
    let stderr = "";
    let timer = null;
    let interrupt;
    let abort;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (abort) signal?.removeEventListener("abort", abort);
      if (!result.ok) {
        try { fs.rmSync(draft, { force: true }); } catch {}
      }
      resolve(result);
    };

    let child;
    try {
      child = spawn(ffmpegPath, buildArgs({ files, inputFile, offset, duration, target: draft, encoder, bitrate }), {
        stdio: ["ignore", "ignore", "pipe"]
      });
    } catch (error) {
      finish({ ok: false, error: error.message });
      return;
    }

    applyPriority(child, priority);
    activeChildren.add(child);
    const stop = message => {
      interrupt = message;
      try { child.kill("SIGKILL"); } catch {}
    };
    abort = () => stop("Export cancelled.");
    signal?.addEventListener("abort", abort, { once: true });
    timer = setTimeout(() => stop(`FFmpeg timed out after ${Math.round(timeoutMs / 1000)}s.`), timeoutMs);

    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });

    child.on("error", (error) => {
      activeChildren.delete(child);
      finish({ ok: false, error: error.message });
    });

    child.on("close", async (code) => {
      activeChildren.delete(child);
      if (settled) return;
      if (interrupt) return finish({ ok: false, error: interrupt });
      let size = 0;
      try { size = fs.statSync(draft).size; } catch {}
      if (code !== 0 || size <= 0) {
        finish({ ok: false, error: stderr.trim() || `FFmpeg exited with code ${code}.` });
        return;
      }
      clearTimeout(timer);
      try {
        await validateVideo(draft, { ffmpegPath, duration, signal });
        if (signal?.aborted) return finish({ ok: false, error: "Export cancelled." });
        fs.renameSync(draft, target);
      } catch (error) {
        finish({ ok: false, error: error.message });
        return;
      }
      finish({ ok: true, path: target, bytes: size });
    });
  });
}

function sidecarPath(target) {
  return target.replace(/\.[^.\\/]+$/, "") + ".json";
}

function writeSidecar(target, metadata) {
  const file = sidecarPath(target);
  const draft = file + ".partial";
  fs.writeFileSync(draft, JSON.stringify(metadata, null, 2));
  fs.renameSync(draft, file);
  return file;
}

function killAll() {
  return Promise.all([...activeChildren].map(child => new Promise(resolve => {
    child.once("close", resolve);
    try { child.kill("SIGKILL"); } catch {}
  })));
}

module.exports = {
  buildConcatInput,
  buildArgs,
  exportClip,
  sidecarPath,
  writeSidecar,
  killAll
};
