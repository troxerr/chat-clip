#!/usr/bin/env node
"use strict";

require("./lib/migrate.js").runMigration();

// ClipSpike VOD mode: paste a Twitch VOD link, download its chat replay,
// find the moments chat reacted to, and save each one as a 9:16 clip.
//
//   node vod.cjs <vod link> [--top 15] [--start 1:00:00] [--end 2:30:00]
//                           [--scan-only] [--full] [--sensitivity 1] [--gap 300]
//                           [--ai-rank | --ai-vision]
//                           [--hook] [--hook-text "TEXT"] [--captions] [--mute off|auto|manual]
//                           [--social] [--facecam x,y,w,h]
//
// --social is for clips to post: captions, swear words muted and starred, and a
// TikTok-safe layout. --facecam gives the webcam's place in the stream as
// fractions of the frame; without it the whole frame stays centered.
//
// With CLIPSPIKE_EVENTS=1 it writes the same JSONL event protocol as the
// live recorder so the macOS app can drive it.

const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const { randomUUID } = require("node:crypto");

const { parseVodUrl, parseTimestamp, formatTimestamp, fetchVodInfo, fetchChat } = require("./lib/twitch-vod.js");
const { fetchEmoteNames } = require("./lib/emotes.js");
const { validateVideo } = require("./lib/media-probe.js");
const { withEncoderFallback, videoEncoderArgs } = require("./lib/encoder.js");
const { highlightBounds } = require("./dist/reactions.js");
const { scanChat } = require("./lib/vodscan.js");
const { MAX_CANDIDATES, VISION_MODEL, checkModel, checkVisionModel, suggestVodMoment } = require("./lib/vod-rank.js");
const { readConfig, reframeSettings, storageSettings } = require("./lib/appconfig.js");
const { createJobStore } = require("./lib/jobstore.js");
const { reframeClip, killAll: killReframes, tiktokGeometry } = require("./lib/reframe.js");
const platform = require("./lib/platform.js");
const overlays = require("./lib/overlays.js");
const captions = require("./lib/captions.js");
const vodEdit = require("./lib/vod-edit.js");
const { localVodRange } = require("./lib/vod-playlist.js");
const feedback = require("./lib/feedback.js");
const freeTier = require("./lib/freetier.js");
const { createStageTimer } = require("./lib/stage-timer.js");

const VERSION = "3.0.0";
const EVENTS = process.env.CLIPSPIKE_EVENTS === "1";
const round = (value) => Math.round((Number(value) || 0) * 100) / 100;
const children = new Set();
const temporary = new Set();
const cancellation = new AbortController();
let stopping = false;
let pendingModel;
let feedbackSession = null;

// Logs session-end once (normal finish or cancel) and announces a review when due.
function endFeedbackSession(details = {}) {
  if (!feedbackSession) return;
  const session = feedbackSession;
  feedbackSession = null;
  try {
    const result = session.end(details);
    if (result && result.ready) emit("review-ready", result.ready);
  } catch {}
}

const bundledRuntimeBin = path.join(__dirname, "runtime", "bin");
const useLocalVodMedia = process.platform === "win32" ||
  (process.platform === "darwin" && fs.existsSync(path.join(bundledRuntimeBin, "ffmpeg")));
if (fs.existsSync(bundledRuntimeBin)) {
  process.env.PATH = [bundledRuntimeBin, process.env.PATH].filter(Boolean).join(path.delimiter);
}

function parseArgs(argv) {
  const options = { url: "", top: 15, start: null, end: null, scanOnly: false, full: false, sensitivity: null, pre: 15, post: 15, keepChat: true, gap: 300, hook: false, hookText: "", captions: false, mute: "off" };
  const rest = [...argv];
  while (rest.length) {
    const arg = rest.shift();
    const value = () => rest.shift();
    if (arg === "--top") options.top = Math.max(0, Math.floor(Number(value()) || 0));
    else if (arg === "--start") options.start = parseTimestamp(value());
    else if (arg === "--end") options.end = parseTimestamp(value());
    else if (arg === "--scan-only") options.scanOnly = true;
    else if (arg === "--ai-rank") options.aiRank = true;
    else if (arg === "--ai-vision") options.aiVision = true;
    else if (arg === "--full") options.full = true;
    else if (arg === "--clip-range") options.clipRange = true;
    else if (arg === "--sensitivity") options.sensitivity = Number(value());
    else if (arg === "--gap") options.gap = Math.max(30, Math.min(1800, Number(value()) || 300));
    else if (arg === "--hook") options.hook = true;
    else if (arg === "--hook-text") { options.hook = true; options.hookText = String(value() || "").trim(); }
    else if (arg === "--captions") options.captions = true;
    else if (arg === "--mute") options.mute = value();
    else if (arg === "--desktop") options.desktop = true;
    else if (arg === "--social") options.social = true;
    else if (arg === "--facecam") options.facecam = String(value() || "").split(",").map(Number);
    else if (arg === "--pre") options.pre = Math.max(0, Number(value()) || 0);
    else if (arg === "--post") options.post = Math.max(1, Number(value()) || 1);
    else if (!options.url) options.url = arg;
  }
  if (options.aiVision && !options.clipRange) options.top = 3;
  if (options.social) {
    options.captions = true;
    if (options.mute === "off") options.mute = "auto";
  }
  return options;
}

function emit(type, data = {}) {
  if (EVENTS) {
    try { process.stdout.write(JSON.stringify({ type, at: new Date().toISOString(), ...data }) + "\n"); } catch {}
    return;
  }
  if (type === "vod-info") console.log(`${data.channelName}: “${data.title}” (${formatTimestamp(data.lengthSeconds)})`);
  else if (type === "vod-chat-progress" && data.done) console.log(`Chat replay: ${data.comments} messages.`);
  else if (type === "vod-review-progress") console.log(`Reviewing moment ${data.index} of ${data.total}…`);
  else if (type === "vod-ai-progress") console.log(`Reviewing extra candidate ${data.index} of ${data.total} with Ollama…`);
  else if (type === "vod-ai-status") console.log(data.message);
  else if (type === "vod-ai-suggestion") {
    console.log(`${data.aiReview.framesUsed ? "Vision" : "AI"} suggestion at ${formatTimestamp(data.offset)} (spike #${data.aiReview.spikeRank}, ${data.aiReview.score}/100)`);
    console.log(`  ${data.aiReview.reason}\n  ${data.url}`);
  }
  else if (type === "vod-moments") {
    console.log(`Found ${data.moments.length} moment${data.moments.length === 1 ? "" : "s"} (${data.strong} would have triggered live).`);
    for (const moment of data.moments) {
      console.log(`  ${formatTimestamp(moment.at)}  ${moment.strong ? "★" : " "} ${moment.reason}  (score ${moment.score})`);
    }
  } else if (type === "clip-saved") console.log(`Saved ${data.path}`);
  else if (type === "vod-download-progress" && data.done) console.log(`Saved full VOD to ${data.path}`);
  else if (type === "clip-failed") console.error(`Clip failed at ${formatTimestamp(data.at)}: ${data.error}`);
  else if (type === "error" || type === "fatal") console.error(data.message);
  else if (type === "caption-model-progress" && data.done) console.log(`Downloaded the captions model (${Math.round(data.bytes / 1e6)} MB).`);
  else if (type === "caption-progress") console.log(`  Captions for clip ${data.index}: ${data.stage}${data.cues != null ? ` (${data.cues} captions)` : ""}`);
  else if (type === "vod-done") console.log(`Done. ${data.saved} clip${data.saved === 1 ? "" : "s"} in ${data.folder}`);
}

const stage = createStageTimer({ enabled: EVENTS && process.env.CLIPSPIKE_TIMINGS === "1", emit });

function fatal(message) {
  emit("fatal", { message });
  shutdown(1);
}

function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  cancellation.abort();
  endFeedbackSession({ exitCode: code, cancelled: code === 130 || code === 143 });
  const active = [...children];
  const closed = active.map(child => new Promise(resolve => {
    child.once("close", resolve);
    child.kill("SIGKILL");
  }));
  closed.push(killReframes());
  if (pendingModel) closed.push(pendingModel.catch(() => {}));
  // Give child handles a chance to close before removing files, especially on Windows.
  let timer;
  Promise.race([Promise.all(closed), new Promise(resolve => { timer = setTimeout(resolve, 1500); })])
    .finally(() => {
      clearTimeout(timer);
      for (const file of temporary) removeTemporary(file);
      // process.exit() can cut off output that is still queued on a pipe (at 64 KB), so wait for it to flush.
      const exit = () => process.exit(code);
      try {
        if (process.stdout.writableLength) process.stdout.write("", exit);
        else exit();
      } catch { exit(); }
    });
}

function removeTemporary(file) {
  try {
    fs.rmSync(file, { recursive: true, force: true });
    temporary.delete(file);
  } catch {}
}

process.on("SIGINT", () => shutdown(130));
process.on("SIGTERM", () => shutdown(143));

function have(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8", timeout: 8000 });
  return result.error && result.error.code === "ENOENT" ? null : result;
}

function run(command, args, { onStdoutLine, timeoutMs = 180_000 } = {}) {
  cancellation.signal.throwIfAborted();
  return new Promise((resolve) => {
    let stderr = "";
    let stdout = "";
    let child;
    try {
      child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (error) {
      resolve({ code: -1, stdout: "", stderr: error.message });
      return;
    }
    children.add(child);
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    let buffer = "";
    child.stdout.on("data", (chunk) => {
      const text = chunk.toString();
      stdout += text;
      if (stdout.length > 20000) stdout = stdout.slice(-20000);
      if (!onStdoutLine) return;
      buffer += text;
      const lines = buffer.split("\n");
      buffer = lines.pop().slice(-20000);
      for (const line of lines) onStdoutLine(line);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (error) => { stderr += error.message; });
    child.on("close", (code) => {
      clearTimeout(timer);
      children.delete(child);
      resolve({ code, stdout, stderr: timedOut ? `${command} timed out. Try a shorter range or retry the download.` : stderr.trim() });
    });
  });
}

function clipStamp(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}h${m}m${s}s`;
}

function uniquePath(directory, filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext);
  let candidate = path.join(directory, filename);
  for (let n = 2; fs.existsSync(candidate); n += 1) candidate = path.join(directory, `${base}-${n}${ext}`);
  return candidate;
}

function reserveClipStem(folder, base) {
  for (let suffix = 1; ; suffix++) {
    const stem = path.join(folder, suffix === 1 ? base : `${base}-${suffix}`);
    const lock = stem + ".exporting";
    try {
      fs.mkdirSync(lock);
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }
    temporary.add(lock);
    if (![".mp4", "-9x16.mp4", ".json"].some(extension => fs.existsSync(stem + extension))) return { stem, lock };
    removeTemporary(lock);
  }
}

function ffmpegSupportsHttps() {
  const result = have("ffmpeg", ["-hide_banner", "-protocols"]);
  return Boolean(result && /\bhttps\b/.test(result.stdout || ""));
}

// Short clips use accurate seek and re-encode. Full downloads retain the source
// streams to avoid re-encoding hours of footage.
async function downloadRange({ vodUrl, playlist, start, duration, target, onProgress, accurate = false }) {
  const partial = target + ".partial";
  const ts = target + ".ts.partial";
  const mediaDir = target + ".media";
  temporary.add(partial);
  const progress = onProgress && (line => {
    if (!line.startsWith("out_time_us=")) return;
    const seconds = Number(line.slice(12)) / 1e6;
    if (Number.isFinite(seconds) && duration) onProgress(Math.max(0, Math.min(1, seconds / duration)));
  });
  const timeoutMs = Math.max(180_000, (duration || 3600) * 2000);
  try {
    let input = playlist;
    let seek = start;
    if (accurate && useLocalVodMedia) {
      if (!playlist) throw new Error("Could not resolve Twitch’s playlist for an accurate VOD export.");
      fs.mkdirSync(mediaDir);
      temporary.add(mediaDir);
      ({ input, seek } = await stage("download video", () => localVodRange({
        playlist, start, duration, folder: mediaDir, signal: cancellation.signal
      })));
    } else if (!input) {
      temporary.add(ts);
      const base = accurate ? Math.max(0, Math.floor(start) - 6) : Math.floor(start);
      seek = start - base;
      const args = ["--force", "--hls-start-offset", formatTimestamp(base), "-o", ts, vodUrl, "best"];
      if (duration) args.splice(1, 0, "--hls-duration", formatTimestamp(Math.ceil(duration + seek) + 4));
      const fetched = await stage("download video", () => run("streamlink", args, { timeoutMs }));
      if (fetched.code !== 0) throw new Error(fetched.stderr || "Streamlink could not download the selected range.");
      input = ts;
    }
    const encode = codec => run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-fflags", "+genpts",
      ...(input === playlist ? ["-rw_timeout", "15000000"] : []),
      ...(input.endsWith("selected.m3u8") ? ["-allowed_extensions", "ALL"] : []),
      ...(input === playlist || accurate ? ["-ss", String(seek)] : []), "-i", input,
      ...(duration ? ["-t", String(duration)] : []),
      ...(progress ? ["-progress", "pipe:1"] : []),
      "-map", "0:v:0", "-map", "0:a?",
      ...(accurate ? [
        ...videoEncoderArgs({ codec }), "-pix_fmt", "yuv420p", "-c:a", "aac", "-af", "aresample=async=1"
      ] : ["-c", "copy", "-bsf:a", "aac_adtstoasc"]),
      "-avoid_negative_ts", "make_zero", "-movflags", "+faststart", "-f", "mp4", partial
    ], { onStdoutLine: progress, timeoutMs });
    const encodeRange = async ({ encoder } = {}) => {
      const result = await encode(encoder);
      cancellation.signal.throwIfAborted();
      return { ok: result.code === 0, error: result.stderr || `FFmpeg exited with code ${result.code}.` };
    };
    const result = await stage("cut clip", () => accurate
      ? withEncoderFallback({ signal: cancellation.signal, retryTimeout: input !== playlist }, encodeRange)
      : encodeRange());
    if (!result.ok) throw new Error(result.error);
    await validateVideo(partial, { duration: accurate ? duration : undefined, signal: cancellation.signal });
    cancellation.signal.throwIfAborted();
    const { size: bytes } = fs.statSync(partial);
    fs.renameSync(partial, target);
    return { ok: true, path: target, bytes };
  } catch (error) {
    cancellation.signal.throwIfAborted();
    return { ok: false, error: error.message };
  } finally {
    removeTemporary(partial);
    if (temporary.has(ts)) removeTemporary(ts);
    if (temporary.has(mediaDir)) removeTemporary(mediaDir);
  }
}

// Decide once per run which overlays can be burned in.
function planOverlays(options, reframeConfig) {
  const plan = { hook: false, captions: false, ffmpeg: null };
  if (!options.hook && !options.captions) return plan;
  if (!reframeConfig.enabled) {
    emit("error", { message: "Hook lines and captions need the 9:16 reframe, which is turned off. Saving clips without them." });
    return plan;
  }
  let wantHook = options.hook;
  let wantCaptions = options.captions;
  if (wantHook && !overlays.findFont()) {
    emit("error", { message: "The hook line needs a bold system font (Arial Bold). Saving clips without it." });
    wantHook = false;
  }
  if (wantHook && !overlays.overlayFfmpeg({ needText: true })) {
    emit("error", { message: "The hook line needs an FFmpeg with drawtext: brew install ffmpeg-full" });
    wantHook = false;
  }
  if (wantCaptions && !overlays.overlayFfmpeg({ needSubtitles: true })) {
    emit("error", { message: "Captions need an FFmpeg with libass: brew install ffmpeg-full" });
    wantCaptions = false;
  }
  plan.ffmpeg = overlays.overlayFfmpeg({ needText: wantHook, needSubtitles: wantCaptions });
  if (!plan.ffmpeg && wantHook && wantCaptions) {
    // No single build has both; keep captions (the bigger win) if possible.
    emit("error", { message: "No FFmpeg here has both drawtext and libass: brew install ffmpeg-full. Skipping the hook line." });
    wantHook = false;
    plan.ffmpeg = overlays.overlayFfmpeg({ needSubtitles: true });
  }
  plan.hook = wantHook && Boolean(plan.ffmpeg);
  plan.captions = wantCaptions && Boolean(plan.ffmpeg);
  return plan;
}

// Builds this clip's extra filter steps. Never throws: a failed overlay is
// reported and the clip is saved without it.
async function buildClipOverlays({ plan, options, moment, comments, emotes, words, width, height, hookBottom, metadata }) {
  const none = { filters: [], cleanup() {} };
  if (!plan.hook && !plan.captions) return none;
  let dir;
  try { dir = overlays.makeOverlayDir(); } catch (error) {
    emit("error", { message: error.message });
    return none;
  }
  temporary.add(dir);
  const filters = [];
  if (plan.hook) {
    try {
      let text = options.hookText || overlays.pickHookText(comments, moment.at, { emotes });
      if (options.mute !== "off") text = vodEdit.censorText(text);
      if (text) {
        const prepared = overlays.prepareHook(dir, text, { width, height, hookBottom });
        if (prepared) {
          filters.push(...prepared.filters);
          metadata.hook = { text, lines: prepared.lines, source: options.hookText ? "manual" : "chat", burned: true };
        }
      }
    } catch (error) {
      emit("error", { message: `Hook line skipped: ${error.message}` });
    }
  }
  if (plan.captions && words.length) {
    try {
      const cues = overlays.groupWords(words, { maxWords: 3 });
      if (cues.length) {
        const assFile = path.join(dir, "captions.ass");
        fs.writeFileSync(assFile, overlays.buildAss(cues, { width, height }));
        filters.push(overlays.buildCaptionFilter({ assFile }));
      }
      metadata.captions = { cues: cues.length, words: words.length, model: path.basename(captions.modelPath()), burned: cues.length > 0, text: cues.map((cue) => cue.text).join(" "), lines: cues.map((cue) => ({ start: round(cue.start), end: round(cue.end), text: cue.text })) };
    } catch (error) {
      emit("error", { message: `Captions skipped for this clip: ${error.message}` });
    }
  }
  return {
    filters,
    cleanup() { removeTemporary(dir); }
  };
}

async function prepareTranscript({ required, wantCaptions, desktop }) {
  const whisperPath = captions.findWhisper();
  const model = captions.modelPath();
  if (!required && !wantCaptions && !desktop) {
    return whisperPath && captions.modelReady(model) ? { whisperPath, model } : null;
  }
  if (!whisperPath) throw new Error("Transcription needs whisper.cpp (whisper-cli on PATH).");
  if (!captions.modelReady(model)) emit("caption-model-progress", { fraction: 0, bytes: 0, total: 0 });
  pendingModel = captions.ensureModel({
    file: model,
    signal: cancellation.signal,
    onProgress: (progress) => emit("caption-model-progress", { ...progress, fraction: round(progress.fraction) })
  });
  const result = await pendingModel.finally(() => { pendingModel = undefined; });
  cancellation.signal.throwIfAborted();
  if (!result.ok) throw new Error(`Could not prepare the speech model: ${result.error}`);
  return { whisperPath, model: result.path };
}

async function editSpeech({ input, workDir, transcript, mute, selectWords, duration, index, at }) {
  if (!transcript) return { words: [], selected: new Set() };
  emit("caption-progress", { index, stage: "transcribing", at });
  let result;
  try {
    result = await stage("transcribe", () => captions.transcribeClip({ run, ...transcript, input, workDir }));
  } catch (error) {
    result = { ok: false, error: error.message };
  }
  cancellation.signal.throwIfAborted();
  if (!result.ok || !Array.isArray(result.json?.transcription)) {
    const error = result.error || "Whisper did not return a transcript.";
    if (mute !== "off") throw new Error(`Could not transcribe the clip for muting: ${error}`);
    emit("error", { message: `Could not transcribe the clip: ${error}` });
    return { words: [], selected: new Set() };
  }
  const words = overlays.wordsFromWhisperJson(result.json, {
    onMissingTiming() {
      if (mute !== "off") throw new Error("The transcript contained speech without usable word timings.");
    }
  }).filter(word => word.end > 0 && word.start < duration);
  let selected = new Set();
  if (mute === "auto") {
    words.forEach((word, position) => {
      if (vodEdit.isProfane(word.text)) selected.add(position);
    });
  } else if (mute === "manual" && words.length) {
    selected = await selectWords(words, { index, at, duration });
  }
  const intervals = vodEdit.muteIntervals(words, selected, duration);
  if (!intervals.length) return { words, selected, input };
  let renders = 0;
  let checks = 0;
  const render = (ranges) => stage(`mute audio ${++renders}`, () => vodEdit.renderMutedClip({ run, input, workDir, intervals: ranges, signal: cancellation.signal }));
  let draft;
  if (mute === "auto") {
    const listen = async (file) => {
      const again = await stage(`re-check muted audio ${++checks}`, () => captions.transcribeClip({ run, ...transcript, input: file, workDir }));
      cancellation.signal.throwIfAborted();
      if (!again.ok || !Array.isArray(again.json?.transcription)) throw new Error("Could not check the muted audio.");
      return overlays.wordsFromWhisperJson(again.json).filter(word => word.end > 0 && word.start < duration);
    };
    const result = await vodEdit.muteUntilClean({ intervals, duration, render, listen });
    if (result.remaining) emit("error", { message: "A swear word may still be audible in this clip. Listen before posting it." });
    draft = result.output;
  } else {
    draft = await render(intervals);
  }
  await validateVideo(draft, { duration, signal: cancellation.signal });
  cancellation.signal.throwIfAborted();
  return { words, selected, input: draft };
}

function momentBounds(moment, windowSec, { start, end, pre, post }) {
  return highlightBounds({
    first: moment.reactionStart, last: moment.reactionEnd, peak: moment.at,
    windowSec, from: start, to: end, pre, post
  });
}

// A clear spoken opening makes a cleaner clip, but it only breaks near-ties.
// A funny or shocking crowd (rank gaps of a point or more) must still win.
const SPOKEN_OPENING_BONUS = 0.25;

// A moment chat classified and found neither funny, shocking nor hyped, that
// nobody asked to clip and where the streamer said nothing funny or shocked, is
// only a volume spike. Better to export fewer clips than pad with those.
function isWeakMoment(moment) {
  return Boolean(moment.vibe) && !moment.vibe.label && !(moment.signals?.clipMentions > 0) &&
    !moment.speech?.funny && !moment.speech?.shock;
}

function selectReviewedMoments(moments, limit) {
  const score = (moment) => moment.rank + captions.speechAdjust(moment.speech) +
    (Number.isFinite(moment.spokenOpening) ? SPOKEN_OPENING_BONUS : 0);
  const byScore = [...moments].sort((a, b) => score(b) - score(a) || a.at - b.at);
  // Always keep the best moment, even when nothing stands out.
  const strong = byScore.filter(moment => !isWeakMoment(moment));
  return (strong.length ? strong : byScore.slice(0, 1))
    .slice(0, limit || moments.length)
    .sort((a, b) => a.at - b.at);
}

async function reviewVodMoments(scan, { playlist, start, end, options, whisperPath, model }) {
  const ranked = [...scan.moments].sort((a, b) => b.rank - a.rank || a.at - b.at);
  // Review the leaders and the picks immediately around the export cutoff.
  const shortlist = new Set([...ranked.slice(0, 4), ...ranked.slice(Math.max(0, options.top - 2), options.top + 2)]);
  let index = 0;
  for (const moment of shortlist) {
    cancellation.signal.throwIfAborted();
    emit("vod-review-progress", { index: ++index, total: shortlist.size });
    const bounds = momentBounds(moment, scan.windowSec, { start, end, pre: options.pre, post: options.post });
    let dir;
    try {
      dir = overlays.makeOverlayDir();
      temporary.add(dir);
      const result = await captions.transcribeClip({
        run, whisperPath, model, input: playlist, workDir: dir, wordTimings: false,
        start: bounds.start, duration: Math.min(28, bounds.end - bounds.start)
      });
      if (!result.ok) continue;
      moment.spokenOpening = captions.findSpokenOpening(result.json, moment.actionAt - bounds.start);
      moment.speech = captions.speechSignal(result.json);
    } catch {
      cancellation.signal.throwIfAborted();
    } finally {
      if (dir) removeTemporary(dir);
    }
  }
  return selectReviewedMoments(ranked, options.top);
}

async function readRankingEvidence(moment, { scan, playlist, start, end, options, whisperPath, model }) {
  if (!playlist || !whisperPath || !captions.modelReady(model)) return null;
  const bounds = momentBounds(moment, scan.windowSec, { start, end, pre: options.pre, post: options.post });
  const audioStart = Math.max(bounds.start, moment.actionAt - 20);
  const duration = Math.min(45, bounds.end - audioStart);
  if (duration <= 0) return null;
  let dir;
  try {
    dir = overlays.makeOverlayDir();
    temporary.add(dir);
    const localMedia = useLocalVodMedia || options.aiVision;
    const media = localMedia
      ? await localVodRange({ playlist, start: audioStart, duration, folder: dir,
        signal: options.aiVision
          ? AbortSignal.any([cancellation.signal, AbortSignal.timeout(25_000)])
          : cancellation.signal })
      : { input: playlist, seek: audioStart };
    const result = await captions.transcribeClip({
      run: (command, args) => run(command, args, { timeoutMs: 45_000 }),
      whisperPath, model, input: media.input, workDir: dir, wordTimings: false,
      start: media.seek, duration,
      inputArgs: localMedia ? ["-allowed_extensions", "ALL"] : ["-rw_timeout", "15000000"]
    });
    const transcript = (result.json?.transcription || []).map(segment => segment.text).join(" ").trim();
    if (!options.aiVision) return { transcript };
    if (!result.ok) return null;
    const frames = [];
    for (const fraction of [0.2, 0.5, 0.8]) {
      const file = path.join(dir, "review.jpg");
      const frame = await run("ffmpeg", [
        "-hide_banner", "-loglevel", "error", "-nostdin", "-y", "-allowed_extensions", "ALL",
        "-ss", String(media.seek + duration * fraction), "-i", media.input,
        "-vf", "scale=640:-2", "-frames:v", "1", "-q:v", "4", "-update", "1", file
      ], { timeoutMs: 22_000 });
      if (frame.code !== 0 || !fs.existsSync(file) || !fs.statSync(file).size) return null;
      frames.push(fs.readFileSync(file).toString("base64"));
      fs.unlinkSync(file);
    }
    return { transcript, frames };
  } catch {
    cancellation.signal.throwIfAborted();
    return null;
  } finally {
    if (dir) removeTemporary(dir);
  }
}

async function trimToSpokenOpening({ input, actionOffset, duration }) {
  const whisperPath = captions.findWhisper();
  const model = captions.modelPath();
  if (!whisperPath || !captions.modelReady(model)) return 0;

  let dir;
  try {
    dir = overlays.makeOverlayDir();
    temporary.add(dir);
    const result = await captions.transcribeClip({ run, whisperPath, model, input, workDir: dir, wordTimings: false });
    cancellation.signal.throwIfAborted();
    if (!result.ok) return 0;
    const opening = captions.findSpokenOpening(result.json, actionOffset);
    if (opening === null || opening < 2 || duration - opening < 10) return 0;

    // Keep the original end. Stage alongside the export for an atomic replacement.
    const draft = input + ".opening.mp4";
    temporary.add(draft);
    try {
      const trimmed = await withEncoderFallback({ signal: cancellation.signal }, async ({ encoder }) => {
        const result = await run("ffmpeg", [
          "-v", "error", "-nostdin", "-y", "-ss", String(opening), "-i", input,
          "-map", "0:v:0", "-map", "0:a?", ...videoEncoderArgs({ codec: encoder }),
          "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", draft
        ]);
        return { ok: result.code === 0, error: result.stderr };
      });
      if (!trimmed.ok) return 0;
      await validateVideo(draft, { duration: duration - opening, signal: cancellation.signal });
      cancellation.signal.throwIfAborted();
      fs.renameSync(draft, input);
      return opening;
    } finally {
      removeTemporary(draft);
    }
  } catch {
    cancellation.signal.throwIfAborted();
    return 0;
  } finally {
    if (dir) removeTemporary(dir);
  }
}

function emitVodMoments(scan) {
  emit("vod-moments", {
    total: scan.total, strong: scan.strong, moments: scan.moments,
    activity: scan.activity, windowSec: scan.windowSec, incomplete: scan.incomplete
  });
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!["off", "auto", "manual"].includes(options.mute)) return fatal("Use --mute off, --mute auto, or --mute manual.");
  if (options.mute !== "off" && (options.scanOnly || options.full)) {
    return fatal("Word muting is available for clip exports. Remove --scan-only or --full.");
  }
  if (options.desktop && !EVENTS) return fatal("Desktop VOD export needs JSON events.");
  if (options.mute === "manual" && !options.desktop && (EVENTS || !process.stdin.isTTY || !process.stdout.isTTY)) {
    return fatal("Manual word muting requires an interactive terminal.");
  }
  if (options.facecam) {
    const [x, y, w, h] = options.facecam;
    if (!options.social || options.facecam.length !== 4 || !(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 1.001 && y + h <= 1.001)) {
      return fatal("Use --facecam x,y,w,h (fractions of the frame) together with --social.");
    }
  }
  const parsed = parseVodUrl(options.url);
  if (!parsed) {
    console.error("Paste a Twitch VOD link, like https://www.twitch.tv/videos/1234567890");
    process.exit(2);
  }
  const major = Number(process.versions.node.split(".")[0]);
  if (major < 22) return fatal(`Node 22 or newer is required (found ${process.versions.node}).`);
  const selectWords = options.desktop
    ? vodEdit.desktopTranscriptInput({ input: process.stdin, emit, signal: cancellation.signal, cancel: () => shutdown(130) })
    : (words) => vodEdit.chooseWords(words);
  const needsVideo = !options.scanOnly;
  const aiRequested = (options.aiRank || options.aiVision) && !options.clipRange && options.top > 0;
  if (!have("ffmpeg", ["-version"]) && needsVideo) return fatal("Missing ffmpeg. Install it with: brew install ffmpeg");
  if (!have("ffprobe", ["-version"]) && needsVideo) return fatal("Missing FFprobe. Install the full FFmpeg package.");
  if (!have("streamlink", ["--version"]) && needsVideo) return fatal("Missing streamlink. Install it with: brew install streamlink");

  const configResult = readConfig();
  let reframeConfig = reframeSettings(configResult.config);
  if (options.social) {
    const [x, y, w, h] = options.facecam ?? [];
    reframeConfig = { ...reframeConfig, layout: options.facecam ? "tiktok" : "blur", facecam: options.facecam ? { x, y, w, h } : null };
  }
  const storageConfig = storageSettings(configResult.config);
  const jobStore = createJobStore();

  let info;
  try {
    info = await stage("look up VOD", () => fetchVodInfo(parsed.id, { signal: cancellation.signal }));
  } catch (error) {
    return fatal(error.message);
  }
  const vodUrl = `https://www.twitch.tv/videos/${info.id}`;
  emit("vod-info", { ...info, url: vodUrl, version: VERSION });

  const start = Math.max(0, options.start ?? parsed.startAt ?? 0);
  // (feedback session starts below, once the range is known)
  const end = Math.min(info.lengthSeconds || Infinity, options.end ?? Infinity);
  if (options.clipRange && (options.scanOnly || options.full || options.start === null || options.end === null)) {
    return fatal("Use --clip-range with explicit --start and --end times to export one clip.");
  }
  if (!(end > start)) return fatal("The end time must be after the start time and inside the VOD.");
  if (!options.scanOnly) {
    feedbackSession = feedback.startSession({
      mode: "vod",
      channel: info.channel || "",
      vodId: info.id,
      extra: { rangeStartSec: start, rangeEndSec: Number.isFinite(end) ? end : null, top: options.top, gapSec: options.gap, hook: options.hook, captions: options.captions }
    });
  }

  const outputRoot = platform.outputRoot();
  const channel = info.channel || "twitch";
  const folder = path.join(outputRoot, channel);
  const vodFolder = path.join(folder, `vod-${info.id}`);
  fs.mkdirSync(vodFolder, { recursive: true });

  // Resolve the playlist once, in parallel with the chat download.
  const canReviewMedia = needsVideo || (aiRequested && have("ffmpeg", ["-version"]) && have("streamlink", ["--version"]));
  const playlistPromise = canReviewMedia
    ? (useLocalVodMedia || ffmpegSupportsHttps()
      ? stage("find video stream", () => run("streamlink", ["--stream-url", vodUrl, "best"])).then((result) => {
        const url = (result.stdout || "").trim().split("\n").pop();
        return result.code === 0 && /^https?:\/\//.test(url) ? url : null;
      })
      : Promise.resolve(null))
    : Promise.resolve(null);

  if (options.full) {
    const playlist = await playlistPromise;
    const target = uniquePath(vodFolder, `${channel}-vod${info.id}${start || Number.isFinite(options.end) ? `-${clipStamp(start)}-${clipStamp(end)}` : ""}.mp4`);
    const duration = Number.isFinite(end) ? end - start : 0;
    emit("vod-download-progress", { fraction: 0, path: target });
    let lastSent = 0;
    const result = await downloadRange({
      vodUrl, playlist, start, duration, target,
      onProgress: (fraction) => {
        if (Date.now() - lastSent < 500) return;
        lastSent = Date.now();
        emit("vod-download-progress", { fraction: round(fraction), path: target });
      }
    });
    if (!result.ok) return fatal(`VOD download failed: ${result.error}`);
    emit("vod-download-progress", { fraction: 1, path: target, done: true, bytes: result.bytes });
  }

  // Up to 10 minutes of chat before the start only warm up the detector's baseline.
  const chatStart = Math.max(0, start - 600);
  let comments = [];
  let chatFile;
  let emoteNames = [];
  let scan;
  let incomplete = false;
  let densePage = false;
  let missingChat = false;
  const whisperPath = aiRequested || (!options.scanOnly && !options.clipRange && options.top > 0) ? captions.findWhisper() : null;
  const model = whisperPath ? captions.modelPath() : null;
  const reviewSpeech = !options.scanOnly && options.top > 0 && model && captions.modelReady(model);
  if (options.clipRange) {
    scan = { moments: [{ at: start, reason: "Selected VOD range", topEmotes: [] }] };
  } else {
    emit("vod-chat-progress", { fraction: 0, comments: 0 });
    let lastSent = 0;
    try {
      comments = await fetchChat(info.id, {
        start: chatStart,
        signal: cancellation.signal,
        onDensePage: () => { densePage = true; },
        onMissingChat: () => { missingChat = true; },
        end: Number.isFinite(end) ? end : start + 86400,
        onProgress: ({ fraction, comments: count }) => {
          if (Date.now() - lastSent < 500) return;
          lastSent = Date.now();
          emit("vod-chat-progress", { fraction: round(fraction), comments: count });
        }
      });
    } catch (error) {
      return fatal(`Could not download chat: ${error.message}`);
    }
    incomplete = densePage || missingChat;
    if (densePage) emit("error", { message: "Twitch returned a full chat page within one second. Some messages may be missing." });
    if (missingChat) emit("error", { message: "Twitch stopped returning chat, so part of this replay may be missing. Scan it again in a few minutes. A replay with chat turned off looks the same." });
    chatFile = path.join(vodFolder, `chat-${clipStamp(chatStart)}-${clipStamp(Number.isFinite(end) ? end : comments.length ? comments[comments.length - 1].offset : start)}.json`);
    fs.writeFileSync(chatFile, JSON.stringify({ vod: info, start, end, incomplete, comments }, null, 0));
    emit("vod-chat-progress", { fraction: 1, comments: comments.length, done: true, path: chatFile });

    emoteNames = await fetchEmoteNames(info.channelId).catch(() => []);
    const scanOptions = {
      emotes: emoteNames,
      start: chatStart,
      reportFrom: start,
      end,
      limit: reviewSpeech ? options.top + 2 : options.top,
      incomplete,
      minGapSec: options.gap,
      settings: Number.isFinite(options.sensitivity) ? { sensitivity: options.sensitivity } : {}
    };
    scan = scanChat(comments, scanOptions);
    if (!options.scanOnly) {
      const playlist = await playlistPromise;
      scan.moments = reviewSpeech && playlist
        ? await reviewVodMoments(scan, { playlist, start, end, options, whisperPath, model })
        : selectReviewedMoments(scan.moments, options.top);
      scan.total = scan.moments.length;
    }
    emitVodMoments(scan);

    if (aiRequested && scan.moments.length) {
      try {
        const expanded = scanChat(comments, { ...scanOptions, limit: MAX_CANDIDATES });
        let speechModel = model;
        let playlist;
        const suggestion = await suggestVodMoment(scan.moments, expanded.moments, comments, {
          signal: cancellation.signal,
          check: async (signal) => {
            await (options.aiVision ? checkVisionModel : checkModel)(signal);
            playlist = await playlistPromise;
            if (playlist && whisperPath && !captions.modelReady(model)) {
              try {
                speechModel = (await prepareTranscript({ wantCaptions: true })).model;
              } catch {
                signal.throwIfAborted();
              }
            }
          },
          onProgress: (index, total) => emit("vod-ai-progress", { index, total }),
          readEvidence: async moment => {
            const evidence = await readRankingEvidence(moment, {
              scan: expanded, playlist, start, end, options, whisperPath, model: speechModel
            });
            return evidence ?? (options.aiVision ? null : { transcript: "" });
          }
        });
        if (suggestion) {
          const bounds = momentBounds(suggestion, expanded.windowSec, { start, end, pre: options.pre, post: options.post });
          emit("vod-ai-suggestion", {
            offset: suggestion.at,
            url: `${vodUrl}?t=${clipStamp(bounds.start)}`,
            aiReview: suggestion.aiReview
          });
        } else {
          emit("vod-ai-status", { applied: false, message: options.aiVision
            ? "No extra vision suggestion available. The beta needs accessible video and audio for a candidate."
            : "No additional spike candidates to review." });
        }
      } catch (error) {
        cancellation.signal.throwIfAborted();
        emit("vod-ai-status", { applied: false,
          message: error.name === "TimeoutError"
            ? "Ollama timed out while reviewing the candidate."
            : `AI suggestion unavailable. Check that Ollama is running with ${options.aiVision ? VISION_MODEL : "qwen3:4b"} installed.` });
      }
    }

  }

  if (options.scanOnly) {
    emit("vod-done", { saved: 0, folder: vodFolder, chat: chatFile });
    return shutdown(0);
  }

  const playlist = await playlistPromise;
  const overlayPlan = planOverlays(options, reframeConfig);
  let transcript;
  try {
    if (scan.moments.length) {
      transcript = await stage("prepare speech model", () => prepareTranscript({ required: options.mute !== "off", wantCaptions: overlayPlan.captions, desktop: options.desktop }));
    }
  } catch (error) {
    if (options.mute !== "off") return fatal(error.message);
    emit("error", { message: error.message });
  }
  let saved = 0;
  for (const moment of scan.moments) {
    const { start: plannedStart, end: clipEnd } = options.clipRange ? { start, end }
      : momentBounds(moment, scan.windowSec, { start, end, pre: options.pre, post: options.post });
    const reviewedTrim = moment.spokenOpening >= 2 && clipEnd - plannedStart - moment.spokenOpening >= 10
      ? moment.spokenOpening : 0;
    let clipStart = plannedStart + reviewedTrim;
    const workDir = fs.mkdtempSync(path.join(folder, ".clipspike-edit-"));
    temporary.add(workDir);
    const staged = path.join(workDir, "clip.mp4");
    emit("clip-requested", { reason: moment.reason, trigger: "vod", at: moment.at });
    if (!EVENTS) console.log(`Exporting ${formatTimestamp(clipStart)}–${formatTimestamp(clipEnd)}…`);
    const cut = await downloadRange({ vodUrl, playlist, start: clipStart, duration: clipEnd - clipStart, target: staged, accurate: true });
    if (!cut.ok) {
      removeTemporary(workDir);
      emit("clip-failed", { at: moment.at, reason: moment.reason, error: cut.error });
      continue;
    }

    const openingTrim = options.clipRange || moment.spokenOpening !== undefined ? 0 : await trimToSpokenOpening({
      input: staged, actionOffset: (moment.actionAt ?? moment.at) - clipStart, duration: clipEnd - clipStart
    });
    clipStart += openingTrim;
    const duration = clipEnd - clipStart;
    let speech;
    try {
      speech = await editSpeech({
        input: staged, workDir, transcript, mute: options.mute, selectWords, duration, index: saved + 1, at: moment.at
      });
    } catch (error) {
      removeTemporary(workDir);
      cancellation.signal.throwIfAborted();
      emit("clip-failed", { at: moment.at, reason: moment.reason, error: error.message });
      continue;
    }
    const title = vodEdit.clipTitle({
      ...speech, actionOffset: (moment.actionAt ?? moment.at) - clipStart, reason: moment.reason, vodTitle: info.title
    });
    const base = `${channel}-vod${info.id}-${clipStamp(clipStart)}-${vodEdit.titleSlug(title)}`;
    const { stem, lock } = reserveClipStem(folder, base);
    const rawTarget = stem + ".mp4";
    cancellation.signal.throwIfAborted();
    fs.renameSync(speech.input ?? staged, rawTarget);
    removeTemporary(workDir);
    const captionWords = vodEdit.maskWords(speech.words, speech.selected);
    const metadata = {
      version: 3,
      id: randomUUID(),
      channel,
      createdAt: new Date().toISOString(),
      source: "vod",
      title,
      ...(options.mute !== "off" && { audioMute: { mode: options.mute, words: speech.selected.size } }),
      vod: { id: info.id, url: `${vodUrl}?t=${clipStamp(clipStart)}`, title: info.title, createdAt: info.createdAt },
      vodOffsetSec: round(reviewedTrim || openingTrim ? clipStart : moment.actionAt ?? moment.at),
      trigger: "vod",
      reason: moment.reason,
      durationSec: round(clipEnd - clipStart),
      preRollSec: round(Math.max(0, moment.at - clipStart)),
      postRollSec: round(clipEnd - moment.at),
      score: moment.score,
      participants: moment.participants,
      reactions: moment.reactions,
      messages: moment.messages,
      topEmotes: moment.topEmotes,
      reframed: false,
      raw: { file: path.basename(rawTarget) },
      vertical: null,
      file: path.basename(rawTarget)
    };

    let primary = rawTarget;
    if (reframeConfig.enabled) {
      const verticalTarget = stem + "-9x16.mp4";
      const extras = await buildClipOverlays({
        plan: overlayPlan, options, moment, comments, emotes: emoteNames,
        words: captionWords, width: reframeConfig.width, height: reframeConfig.height, metadata,
        hookBottom: reframeConfig.layout === "tiktok" ? tiktokGeometry({ width: reframeConfig.width, height: reframeConfig.height, facecam: reframeConfig.facecam }).camTop - 24 : null
      });
      // Free plan: after the weekly allowance, clips carry a watermark.
      cancellation.signal.throwIfAborted();
      const tier = freeTier.status({ dir: jobStore.stateDir });
      const watermark = tier.watermark ? freeTier.prepareWatermark() : null;
      if (tier.watermark && !watermark) emit("error", { message: "Could not prepare the free-plan watermark. Saving this clip without it." });
      const reframeOptions = {
        input: rawTarget,
        output: verticalTarget,
        signal: cancellation.signal,
        watermark,
        width: reframeConfig.width,
        height: reframeConfig.height,
        crf: reframeConfig.crf,
        preset: reframeConfig.preset,
        blur: reframeConfig.blur,
        encoder: reframeConfig.encoder,
        bitrate: reframeConfig.bitrate,
        layout: reframeConfig.layout,
        camHeightRatio: reframeConfig.camHeightRatio,
        facecamCorner: reframeConfig.facecamCorner,
        facecam: reframeConfig.facecam,
        gameplay: reframeConfig.gameplay,
        priority: reframeConfig.priority
      };
      temporary.add(verticalTarget + ".partial");
      let reframe = await stage("make vertical clip", () => reframeClip({ ...reframeOptions, extraFilters: extras.filters, ffmpegPath: extras.filters.length ? overlayPlan.ffmpeg : "ffmpeg" }));
      if (!reframe.ok && extras.filters.length) {
        emit("error", { message: `Could not burn in the overlay (${reframe.error.split("\n").pop()}). Saving the clip without it.` });
        if (metadata.hook) metadata.hook.burned = false;
        if (metadata.captions) metadata.captions.burned = false;
        reframe = await stage("make vertical clip without overlay", () => reframeClip(reframeOptions));
      }
      extras.cleanup();
      removeTemporary(verticalTarget + ".partial");
      cancellation.signal.throwIfAborted();
      if (reframe.ok) {
        primary = verticalTarget;
        metadata.reframed = true;
        metadata.watermarked = Boolean(watermark);
        if (tier.plan === "free" && !tier.watermark) freeTier.recordClip({ dir: jobStore.stateDir });
        if (tier.plan === "free") emit("free-tier", freeTier.status({ dir: jobStore.stateDir }));
        metadata.vertical = { file: path.basename(verticalTarget), width: reframeConfig.width, height: reframeConfig.height };
        metadata.file = path.basename(verticalTarget);
        if (!storageConfig.keepRaw) {
          try { fs.rmSync(rawTarget, { force: true }); } catch {}
        }
      } else {
        metadata.reframeError = reframe.error;
        emit("error", { message: `Reframe failed: ${reframe.error}. Keeping the landscape clip.` });
      }
    }
    metadata.storage = { provider: "local", path: primary, file: path.basename(primary) };
    const sidecar = rawTarget.replace(/\.mp4$/, ".json");
    try { fs.writeFileSync(sidecar, JSON.stringify(metadata, null, 2) + "\n"); } catch {}
    removeTemporary(lock);

    saved += 1;
    if (feedbackSession) {
      feedbackSession.countClip();
      feedback.logClipCreated({
        clipId: metadata.id,
        sessionId: feedbackSession.sessionId,
        mode: "vod",
        channel,
        vodId: info.id,
        vodOffsetSec: metadata.vodOffsetSec,
        path: primary,
        signals: moment.signals || { score: moment.score, chatters: moment.participants, messages: moment.messages, topEmotes: moment.topEmotes },
        hook: metadata.hook && metadata.hook.burned !== false ? metadata.hook : null,
        captions: metadata.captions && metadata.captions.burned ? metadata.captions : null
      });
    }
    try {
      jobStore.addHistory({
        id: metadata.id,
        channel,
        createdAt: metadata.createdAt,
        reason: `VOD ${formatTimestamp(moment.at)} · ${title}`,
        provider: "local",
        localPath: primary,
        remotePath: null,
        webLink: metadata.vod.url,
        deletedLocal: false,
        status: "local",
        updatedAt: new Date().toISOString()
      });
      emit("history-updated", { items: jobStore.listHistory() });
    } catch (error) {
      emit("error", { message: `Could not update clip history: ${error.message}` });
    }
    emit("clip-saved", {
      path: primary,
      provider: "local",
      storageProvider: "local",
      remotePath: null,
      webLink: metadata.vod.url,
      deletedLocal: false,
      reframed: metadata.reframed,
      queued: false,
      sidecar,
      metadata,
      count: saved
    });
  }

  endFeedbackSession({ moments: scan.moments.length });
  emit("vod-done", { saved, total: scan.moments.length, folder, chat: chatFile });
  shutdown(scan.moments.length && !saved ? 1 : 0);
}

if (require.main === module) {
  main().catch((error) => fatal(error.stack || error.message));
}

module.exports = { parseArgs, clipStamp, selectReviewedMoments, isWeakMoment };
