"use strict";

const { stateDir } = require("./platform.js");

// whisper.cpp plumbing for burned-in VOD captions: find whisper-cli, fetch the
// model once, and turn a clip into word timings.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { Transform } = require("node:stream");
const { pipeline } = require("node:stream/promises");

const MODEL_NAME = "ggml-base.en.bin";
const MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/${MODEL_NAME}`;
const MODEL_MIN_BYTES = 100 * 1024 * 1024; // the real file is about 148 MB

function appSupportDir(env = process.env) {
  return stateDir(env);
}

function modelPath(env = process.env) {
  if (env.CLIPSPIKE_WHISPER_MODEL) return path.resolve(env.CLIPSPIKE_WHISPER_MODEL);
  const dir = env.CLIPSPIKE_MODELS ? path.resolve(env.CLIPSPIKE_MODELS) : path.join(appSupportDir(env), "models");
  return path.join(dir, MODEL_NAME);
}

// whisper-cli on PATH, then in the app's bundled runtime.
function findWhisper({ env = process.env, extraDirs = [path.join(__dirname, "..", "runtime", "bin")] } = {}) {
  const dirs = [...String(env.PATH || "").split(path.delimiter).filter(Boolean), ...extraDirs];
  const names = process.platform === "win32" ? ["whisper-cli.exe", "whisper-cli"] : ["whisper-cli"];
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      try {
        fs.accessSync(candidate, fs.constants.X_OK);
        return candidate;
      } catch {}
    }
  }
  return null;
}

function modelReady(file) {
  try { return fs.statSync(file).size >= MODEL_MIN_BYTES || Boolean(process.env.CLIPSPIKE_WHISPER_MODEL); } catch { return false; }
}

// Downloads the model once into Application Support, reporting progress.
async function ensureModel({ file = modelPath(), url = MODEL_URL, onProgress, signal } = {}) {
  if (modelReady(file)) return { ok: true, path: file, downloaded: false };
  if (process.env.CLIPSPIKE_WHISPER_MODEL) return { ok: false, error: `Model not found: ${file}` };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const partial = `${file}.${randomUUID()}.partial`;
  try {
    const response = await fetch(url, { redirect: "follow", signal });
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);
    const total = Number(response.headers.get("content-length")) || 0;
    let received = 0;
    let lastReport = 0;
    const progress = new Transform({
      transform(chunk, encoding, done) {
        received += chunk.length;
        if (onProgress && Date.now() - lastReport > 500) {
          lastReport = Date.now();
          onProgress({ fraction: total ? received / total : 0, bytes: received, total });
        }
        done(null, chunk);
      }
    });
    await pipeline(response.body, progress, fs.createWriteStream(partial), { signal });
    if (received < MODEL_MIN_BYTES) throw new Error(`download was only ${received} bytes`);
    signal?.throwIfAborted();
    if (!modelReady(file)) fs.renameSync(partial, file);
    onProgress?.({ fraction: 1, bytes: received, total: total || received, done: true });
    return { ok: true, path: file, downloaded: true };
  } catch (error) {
    return { ok: false, error: error.message };
  } finally {
    try { fs.rmSync(partial, { force: true }); } catch {}
  }
}

// `run` is the caller's child-process runner (so cancel kills these too).
// Pass a multilingual model with a language code or "auto" for source-language transcription.
async function transcribeClip({ run, ffmpegPath = "ffmpeg", whisperPath, model, input, workDir, language = "en", wordTimings = true, start, duration, inputArgs = [] }) {
  const wav = path.join(workDir, "audio.wav");
  const extracted = await run(ffmpegPath, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...inputArgs, ...(start === undefined ? [] : ["-ss", String(start)]), "-i", input, ...(duration === undefined ? [] : ["-t", String(duration)]), "-map", "0:a:0", "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", wav]);
  if (extracted.code !== 0) return { ok: false, error: extracted.stderr || "Could not extract audio." };
  const base = path.join(workDir, "words");
  const threads = String(Math.max(1, Math.min(8, os.cpus().length - 1)));
  const args = ["-m", model, "-f", wav, "-l", language, ...(wordTimings ? ["-ml", "1", "-sow"] : []), "-oj", "-of", base, "-np", "-t", threads];
  let result = await run(whisperPath, args);
  if (result.code !== 0 && /(?:ggml|metal|cuda|vulkan|gpu)/i.test(result.stderr || "")) {
    result = await run(whisperPath, [...args, "-ng"]);
  }
  if (result.code !== 0) return { ok: false, error: result.stderr || `whisper-cli exited with ${result.code}` };
  try {
    return { ok: true, json: JSON.parse(fs.readFileSync(base + ".json", "utf8")) };
  } catch (error) {
    return { ok: false, error: `Could not read the transcript: ${error.message}` };
  }
}

// Use an explicit spoken reaction close to the detected action as the opening.
function findSpokenOpening(json, actionOffset) {
  const spokenReaction = /\b(?:laughing (?:his|her|their) (?:ass|head) off|dying laughing|(?:he|she|they) (?:just|actually) (?:won|clutched|hit that|did it))\b/i;
  return (json?.transcription || [])
    .map(segment => ({ start: segment.offsets?.from / 1000, text: segment.text }))
    .filter(segment => segment.start >= 0 && segment.start <= 25 &&
      segment.start >= actionOffset - 10 && segment.start <= actionOffset + 2 &&
      spokenReaction.test(segment.text || ""))
    .sort((a, b) => Math.abs(a.start - actionOffset) - Math.abs(b.start - actionOffset))[0]?.start ?? null;
}

module.exports = { findSpokenOpening, MODEL_NAME, MODEL_URL, modelPath, findWhisper, modelReady, ensureModel, transcribeClip };
