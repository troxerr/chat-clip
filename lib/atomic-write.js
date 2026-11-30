"use strict";

// Atomic file write (temp file, then rename over the target) that rides out
// brief file locks. On Windows an antivirus scanner, the search indexer or a
// sync client can hold a just-written file open for a moment, so the write or
// the rename fails with EPERM, EACCES or EBUSY even though nothing is wrong.
// Those errors are retried a few times with a growing delay (about 1.5 s in
// all); anything else, or a lock that outlasts the retries, is thrown as is.

const fs = require("node:fs");

// Delays in ms between attempts; one more attempt than entries.
const DEFAULT_DELAYS = Object.freeze([25, 50, 100, 200, 400, 800]);

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
function sleepSync(ms) {
  if (ms > 0) Atomics.wait(sleepCell, 0, 0, ms);
}

// On Windows a sharing violation surfaces as EPERM, EACCES or EBUSY. Elsewhere
// EPERM and EACCES mean a real permission problem, so only EBUSY is retried.
function isTransientLockError(error, platform = process.platform) {
  const code = error && error.code;
  if (code === "EBUSY") return true;
  if (platform === "win32") return code === "EPERM" || code === "EACCES";
  return false;
}

function withRetry(operation, { platform = process.platform, delays = DEFAULT_DELAYS, sleep = sleepSync } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      return operation();
    } catch (error) {
      if (attempt >= delays.length || !isTransientLockError(error, platform)) throw error;
      sleep(delays[attempt]);
    }
  }
}

// Writes data to file atomically. Options: mode for the new file, plus
// platform, delays, sleep and fsImpl for tests.
function writeFileAtomicSync(file, data, { mode, platform = process.platform, delays = DEFAULT_DELAYS, sleep = sleepSync, fsImpl = fs } = {}) {
  const draft = `${file}.partial`;
  const retry = { platform, delays, sleep };
  try {
    withRetry(() => fsImpl.writeFileSync(draft, data, mode === undefined ? undefined : { mode }), retry);
    withRetry(() => fsImpl.renameSync(draft, file), retry);
  } catch (error) {
    try { fsImpl.unlinkSync(draft); } catch {}
    throw error;
  }
  return file;
}

module.exports = { writeFileAtomicSync, withRetry, isTransientLockError, DEFAULT_DELAYS };
