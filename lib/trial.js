"use strict";

// Pure trial/clock rules shared by the desktop license managers.

const DAY_MS = 86400000;
const CLOCK_TOLERANCE_MS = 5 * 60 * 1000;

// Time never runs backwards for licensing: if the system clock reads earlier than the latest time we
// have already seen (beyond a small tolerance for clock corrections), the latest seen time is used.
function monotonicNow(nowMs, lastSeenMs, toleranceMs = CLOCK_TOLERANCE_MS) {
  if (!Number.isFinite(lastSeenMs)) return nowMs;
  return nowMs < lastSeenMs - toleranceMs ? lastSeenMs : Math.max(nowMs, lastSeenMs);
}

function trialDaysLeft({ startedMs, nowMs, trialDays }) {
  if (!Number.isFinite(startedMs)) return 0;
  const used = Math.floor(Math.max(0, nowMs - startedMs) / DAY_MS);
  return Math.max(0, trialDays - used);
}

module.exports = { DAY_MS, CLOCK_TOLERANCE_MS, monotonicNow, trialDaysLeft };
