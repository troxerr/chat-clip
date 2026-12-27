"use strict";

// CI check: transcribes one sample with each bundled Windows speech build, using
// the same options as the app. Both must hear the same words, and the AVX2 build
// must be faster. Usage: node tools/check-whisper-win.js <sample.wav>

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const captions = require("../lib/captions.js");
const { wordsFromWhisperJson } = require("../lib/overlays.js");

const bin = path.join(__dirname, "..", "runtime", "bin");

async function main(input) {
  assert.ok(input && fs.existsSync(input), "Pass a sample audio file.");
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "whisper-check-"));
  try {
    const model = await captions.ensureModel({ file: path.join(workDir, captions.MODEL_NAME) });
    assert.ok(model.ok, model.error);
    const results = [];
    for (const build of ["whisper-cli.exe", "whisper-cli-avx2.exe"]) {
      let ms = 0;
      // Runs exactly this build, so a broken fast build cannot hide behind the fallback.
      const run = async (command, args) => {
        const speech = path.basename(command).startsWith("whisper-cli");
        const started = Date.now();
        const child = spawnSync(speech ? path.join(bin, build) : path.join(bin, "ffmpeg.exe"), args, { encoding: "utf8", timeout: 180_000, windowsHide: true });
        if (speech) ms += Date.now() - started;
        return { code: child.status, stderr: child.stderr || child.error?.message || "" };
      };
      const result = await captions.transcribeClip({ run, whisperPath: path.join(bin, "whisper-cli.exe"), model: model.path, input, workDir });
      assert.ok(result.ok, `${build}: ${result.error}`);
      const words = wordsFromWhisperJson(result.json);
      console.log(`${build}: ${(ms / 1000).toFixed(1)}s, ${words.length} words: ${words.map(word => word.text).join(" ")}`);
      results.push({ ms, words });
    }
    const [any, fast] = results;
    assert.ok(any.words.length > 5, "The sample should contain speech.");
    assert.deepEqual(fast.words.map(word => word.text), any.words.map(word => word.text));
    fast.words.forEach((word, index) => assert.ok(Math.abs(word.start - any.words[index].start) <= 0.2, `"${word.text}" moved from ${any.words[index].start}s to ${word.start}s`));
    assert.ok(fast.ms < any.ms, "The AVX2 build should be faster.");
    console.log(`The AVX2 build is ${(any.ms / fast.ms).toFixed(1)}x faster.`);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
