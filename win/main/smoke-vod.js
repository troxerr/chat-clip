"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { recordStage } = require("../../lib/stage-timer.js");
const run = promisify(execFile);

async function decode(file) {
  const { stdout } = await run(path.join(__dirname, "../../runtime/bin/ffmpeg.exe"), [
    "-v", "error", "-xerror", "-i", file, "-map", "0:a:0", "-ac", "1", "-ar", "8000", "-f", "s16le", "pipe:1"
  ], { encoding: "buffer", maxBuffer: 1024 * 1024, windowsHide: true, timeout: 45_000 });
  assert.ok(stdout.length > 47 * 8000 * 2, "Expected decoded audio for the 48-second VOD clip");
  const blocks = [];
  for (let offset = 0; offset + 320 <= stdout.length; offset += 320) {
    let sum = 0;
    for (let i = offset; i < offset + 320; i += 2) sum += stdout.readInt16LE(i) ** 2;
    blocks.push(Math.sqrt(sum / 160));
  }
  return blocks;
}

function checkMute(rendered, baseline, from, to) {
  let consecutive = 0;
  for (let i = Math.floor(from * 50); i < Math.min(Math.ceil(to * 50), rendered.length, baseline.length); i++) {
    consecutive = rendered[i] < 8 && baseline[i] > 90 ? consecutive + 1 : 0;
    if (consecutive < 3) continue;
    assert.ok(rendered.slice(Math.max(0, i - 150), i - 3).some(value => value > 100), "Audio before the mute is missing");
    assert.ok(rendered.slice(i + 1, i + 151).some(value => value > 100), "Audio after the mute is missing");
    return { silentAt: (i - 2) / 50, verifiedSilenceAtLeast: 0.06 };
  }
  throw new Error(`No newly silent audio was found between ${from}s and ${to}s`);
}

// `timings` belongs to the caller, so a failed run still reports the stages it reached.
async function runVodSmoke({ win, services, waitFor, shot, timings = {} }) {
  let current;
  services.vod.env = { ...services.vod.env, CLIPSPIKE_TIMINGS: "1" };
  services.vod.on("stage", event => {
    recordStage(current.stages, event, Date.now() - current.startedAt);
    console.log(`[smoke] ${event.name}: ${event.state === "start" ? "started" : `${(event.ms / 1000).toFixed(1)}s${event.ok ? "" : " (failed)"}`}`);
  });
  const script = code => win.webContents.executeJavaScript(code);
  const url = "https://www.twitch.tv/videos/2950929448";
  await waitFor(() => script("window.__hdReady"), 15_000, "VOD controls");
  const results = {};
  for (const mode of ["auto", "manual"]) {
    current = { startedAt: Date.now(), stages: timings[mode] = [] };
    await script(`(() => {
      document.querySelector("#tab-vod").click();
      const form = document.querySelector(".vod-export > form");
      document.querySelector("#vod-url").value = ${JSON.stringify(url)};
      document.querySelector("#vod-start").value = "24:37";
      document.querySelector("#vod-end").value = "25:25";
      document.querySelector("#vod-mute").value = ${JSON.stringify(mode)};
      form.requestSubmit();
    })()`);
    await waitFor(() => {
      if (services.vod.state.error) throw new Error(services.vod.state.error);
      return services.vod.running || services.vod.state.saved;
    }, 10_000, "installed app to start the VOD export");
    if (mode === "manual") {
      const selected = await waitFor(() => script(`(() => {
        const dialog = document.querySelector(".vod-export dialog[open]");
        if (!dialog) return null;
        const word = [...dialog.querySelectorAll(".vod-words label")].find(label => /\\bancients\\b/i.test(label.textContent));
        if (!word) throw new Error("The VOD transcript does not contain the expected word: ancients");
        word.querySelector("input").click();
        return word.textContent;
      })()`), 240_000, "native Windows app transcript dialog");
      results.manualWord = selected;
      await shot("vod-manual-selection");
      await script('document.querySelector(".vod-export dialog form").requestSubmit()');
    }
    const saved = await waitFor(() => {
      const state = services.vod.state;
      if (!state.running && state.error) throw new Error(state.error);
      return !state.running && state.saved;
    }, 240_000, `${mode} VOD MP4`);
    const entry = services.clips.usable(saved.id);
    const file = entry.localPath;
    const filename = path.basename(file);
    const sidecar = file.replace(/-9x16\.mp4$/i, ".json");
    const metadata = JSON.parse(fs.readFileSync(sidecar, "utf8"));
    assert.equal(metadata.audioMute.mode, mode);
    assert.ok(metadata.audioMute.words > 0);
    if (mode === "manual") assert.equal(metadata.audioMute.words, 1);
    assert.match(filename, /stealing-stacks/i, "The filename should describe the clip's stack-stealing commentary");
    assert.equal(filename, metadata.file);
    results[mode] = { filename, title: metadata.title, mutedWords: metadata.audioMute.words, audio: await decode(file) };
    await shot(`vod-${mode}-saved`);
  }
  const manualAt = Number.parseFloat(results.manualWord);
  results.auto.waveform = checkMute(results.auto.audio, results.manual.audio, 9, 47);
  results.manual.waveform = checkMute(results.manual.audio, results.auto.audio, manualAt - 0.08, manualAt + 1.0);
  delete results.auto.audio;
  delete results.manual.audio;
  return { url, range: [1477, 1525], ...results };
}

module.exports = { runVodSmoke };
