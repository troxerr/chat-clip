"use strict";

// Remembers which video encoder passed a test encode, so a restart does not repeat up to five
// one-second probes. An entry is tied to the exact FFmpeg binary (path, size, modified time) and expires
// after a day, because a graphics driver update can change what works.

const fs = require("node:fs");
const path = require("node:path");
const { writeFileAtomicSync } = require("./atomic-write.js");

const TTL_MS = 24 * 60 * 60 * 1000;
const FILE = "encoder-cache.json";

// Finds an executable on PATH the way the shell would (so the key follows the binary that will actually run).
function locateBinary(name, { env = process.env, platform = process.platform } = {}) {
  if (path.isAbsolute(name)) return fs.existsSync(name) ? name : null;
  const exts = platform === "win32" ? ["", ...String(env.PATHEXT || ".EXE").split(";").filter(Boolean)] : [""];
  for (const dir of String(env.PATH || env.Path || "").split(platform === "win32" ? ";" : ":").filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, name + ext);
      try { if (fs.statSync(candidate).isFile()) return candidate; } catch {}
    }
  }
  return null;
}

function cacheKey({ ffmpegPath, platform, order }, options = {}) {
  const located = locateBinary(ffmpegPath, { platform, ...options });
  let stamp = "unlocated";
  if (located) {
    try { const stat = fs.statSync(located); stamp = `${located}:${stat.size}:${Math.floor(stat.mtimeMs)}`; } catch {}
  }
  return `${platform}|${stamp}|${(order || []).join(",")}`;
}

function createEncoderCache({ dir, now = Date.now, ttlMs = TTL_MS } = {}) {
  const file = dir ? path.join(dir, FILE) : null;
  const load = () => {
    if (!file) return {};
    try { const parsed = JSON.parse(fs.readFileSync(file, "utf8")); return parsed && typeof parsed === "object" ? parsed : {}; } catch { return {}; }
  };
  return {
    get(key) {
      const entry = load()[key];
      if (!entry || typeof entry.codec !== "string" || !Number.isFinite(entry.at)) return null;
      if (now() - entry.at > ttlMs || entry.at > now() + 60000) return null;
      return entry.codec;
    },
    set(key, codec) {
      if (!file) return;
      const entries = load();
      entries[key] = { codec, at: now() };
      // Keep the file small: drop entries for binaries that no longer exist.
      for (const k of Object.keys(entries)) if (now() - entries[k].at > ttlMs * 7) delete entries[k];
      try {
        fs.mkdirSync(dir, { recursive: true });
        writeFileAtomicSync(file, JSON.stringify(entries) + "\n");
      } catch {}
    },
    clear() { if (file) { try { fs.rmSync(file, { force: true }); } catch {} } }
  };
}

module.exports = { createEncoderCache, cacheKey, locateBinary, TTL_MS, FILE };
