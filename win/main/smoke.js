"use strict";

// Scripted self-test of the real window, used by CI (CLIPSPIKE_SMOKE=<dir>).
// It feeds a local video and deterministic chat spike to the packaged recorder,
// verifies the automatic highlight, and writes screenshots and <dir>/result.json.
// Exit code 0 means every step passed.

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { app } = require("electron");

const runBinary = promisify(execFile);
const binDir = path.resolve(__dirname, "../../runtime/bin");

async function verifyClip(file) {
  const { stdout } = await runBinary(path.join(binDir, "ffprobe.exe"), [
    "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration", "-of", "json", file
  ], { windowsHide: true, timeout: 15000 });
  const { streams, format } = JSON.parse(stdout);
  const video = streams.find((stream) => stream.codec_type === "video");
  const duration = Number(format?.duration);
  // The synthetic spike runs on a one-second window after a full pre-roll.
  // Default desktop padding is 15s on each side, with 8s/3s reaction-lag compensation.
  const expectedDuration = 36;
  if (video?.width !== 1080 || video.height !== 1920 ||
      !streams.some((stream) => stream.codec_type === "audio") ||
      !Number.isFinite(duration) || Math.abs(duration - expectedDuration) > 1) {
    throw new Error(`Expected a ~${expectedDuration}-second 1080×1920 clip with audio. ffprobe: ${stdout}`);
  }
  await runBinary(path.join(binDir, "ffmpeg.exe"), [
    "-nostdin", "-v", "error", "-xerror", "-i", file, "-map", "0:v:0", "-map", "0:a:0", "-f", "null", "-"
  ], { windowsHide: true, timeout: 60000 });
  return { width: video.width, height: video.height, duration, audio: true };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(check, ms, label) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${label}`);
    await sleep(500);
  }
}

async function run({ win, services, dir, send }) {
  const result = { steps: [], ok: false, node: process.versions.node, electron: process.versions.electron, execPath: process.execPath, dir,
    portableFile: process.env.PORTABLE_EXECUTABLE_FILE || "", portableDir: process.env.PORTABLE_EXECUTABLE_DIR || "",
    userData: app.getPath("userData"), defaultDataDir: path.join(app.getPath("appData"), "ClipSpike") };
  const shots = path.join(dir, "screenshots");
  fs.mkdirSync(shots, { recursive: true });
  const step = (name, detail) => { result.steps.push({ name, detail: detail || "" }); console.log(`[smoke] ${name}${detail ? `: ${detail}` : ""}`); };
  const shot = async (name) => {
    await sleep(400);
    const image = await win.webContents.capturePage();
    fs.writeFileSync(path.join(shots, `${name}.png`), image.toPNG());
    step("screenshot", name);
  };
  const page = async (name) => { send("navigate", name); await sleep(300); };
  let finished = false;
  const watchdog = setTimeout(() => finish(new Error("overall time limit reached")), process.env.CLIPSPIKE_SMOKE_VOD ? 540000 : 240000);

  async function finish(error) {
    if (finished) return;
    finished = true;
    clearTimeout(watchdog);
    if (error) { result.error = String(error.stack || error.message || error); console.error("[smoke] FAILED", result.error); }
    else result.ok = true;
    try { fs.writeFileSync(path.join(dir, "result.json"), JSON.stringify(result, null, 2)); } catch {}
    await Promise.allSettled([services.core.shutdown(), services.vod.stop()]);
    app.exit(result.ok ? 0 : 1);
  }

  try {
    await new Promise((resolve) => (win.webContents.isLoading() ? win.webContents.once("did-finish-load", resolve) : resolve()));
    step("window loaded", win.getTitle());
    if (Number(process.versions.node.split(".")[0]) < 22) throw new Error(`Node ${process.versions.node} is too old for the recorder (needs 22+)`);
    if (process.env.CLIPSPIKE_SMOKE_VOD === "1") {
      result.cpus = require("node:os").availableParallelism();
      result.timings = {};
      result.vod = await require("./smoke-vod.js").runVodSmoke({ win, services, waitFor, shot, timings: result.timings });
      step("real VOD automatic and manual muting", result.vod.manualWord);
      await finish();
      return;
    }
    if (!process.env.CLIPSPIKE_INPUT || !fs.existsSync(process.env.CLIPSPIKE_INPUT)) throw new Error("CLIPSPIKE_INPUT must point at a test video");

    await shot("capture-idle");
    await page("clips"); await shot("clips-empty");
    await page("settings"); await shot("settings");
    await page("capture");

    await services.core.start("smoke_channel", { acknowledge: true });
    step("capture started");
    await waitFor(() => services.core.snapshot().capture.phase === "watching" && services.core.snapshot().capture.mediaTime >= 6, 90000, "6 seconds of recorded video");
    await shot("capture-watching");
    await page("settings");
    await win.webContents.executeJavaScript(`
      window.clipSpikeSmoke = {
        licenseHeading: document.querySelector("#license-card h2"),
        buffer: document.querySelector("#buffered-time").textContent
      };
      if (!window.clipSpikeSmoke.licenseHeading) throw new Error("License heading missing");
      true;
    `);
    await waitFor(() => win.webContents.executeJavaScript(
      'document.querySelector("#buffered-time").textContent !== window.clipSpikeSmoke.buffer'
    ), 10000, "a capture update in Settings");
    const settingsStable = await win.webContents.executeJavaScript(`
      window.clipSpikeSmoke.licenseHeading === document.querySelector("#license-card h2")
    `);
    if (!settingsStable) throw new Error("A capture update rebuilt the Settings license form");
    step("settings stayed mounted during capture");
    await page("capture");

    const clip = await waitFor(
      () => services.core.clips.list().find((item) => item.available && item.reason.startsWith("Chat spike")),
      120000, "the automatic chat-spike clip"
    );
    const media = await verifyClip(clip.localPath);
    result.clip = { path: clip.localPath, bytes: fs.statSync(clip.localPath).size, ...media };
    step("automatic clip decoded", `${media.width}×${media.height} · ${media.duration}s · audio`);

    await page("clips"); await shot("clips-with-clip");
    await waitFor(() => win.webContents.executeJavaScript(`
      (() => {
        const button = Array.from(document.querySelectorAll("#page-clips [data-clip-preview]"))
          .find((item) => item.dataset.clipPreview === ${JSON.stringify(String(clip.id))});
        if (!button || button.disabled) return false;
        button.click();
        return true;
      })()
    `), 10000, "clip preview button");
    await waitFor(() => win.webContents.executeJavaScript(`
      (() => {
        const video = document.querySelector("#clip-preview video");
        return video && !video.hidden && video.videoWidth === 1080 && video.videoHeight === 1920;
      })()
    `), 15000, "inline 1080×1920 preview");
    await win.webContents.executeJavaScript('document.querySelector("#clip-preview video").currentTime = 12; true;');
    await waitFor(() => win.webContents.executeJavaScript(`
      (() => {
        const video = document.querySelector("#clip-preview video");
        return video && video.readyState >= 2 && !video.seeking && Math.abs(video.currentTime - 12) < 0.1;
      })()
    `), 15000, "inline preview seek");
    await shot("clips-inline-preview");
    step("inline vertical preview loaded and sought");
    await page("capture");
    await services.core.stop();
    step("capture stopped");
    await finish();
  } catch (error) {
    try { await shot("failure"); } catch {}
    await finish(error);
  }
}

module.exports = { run };
