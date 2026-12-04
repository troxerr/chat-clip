"use strict";

// Shared retry helpers for the exporters, the upload queue and the chat reconnect.

const MAX_RETRY_AFTER_MS = 5 * 60 * 1000;

// Exponential delay with proportional jitter (+/- `jitter`), clamped to [0, capMs].
function backoffDelay(attempt, { baseMs = 500, capMs = 8000, jitter = 0.2, random = Math.random } = {}) {
  const exponent = Math.max(0, Math.min(30, Number(attempt) || 0));
  const raw = Math.min(capMs, baseMs * 2 ** exponent);
  const spread = raw * jitter * (random() * 2 - 1);
  return Math.max(0, Math.min(capMs, Math.round(raw + spread)));
}

// A server-supplied Retry-After must not be able to stall the app indefinitely.
function capRetryAfter(ms, capMs = MAX_RETRY_AFTER_MS) {
  return Math.max(0, Math.min(capMs, Number(ms) || 0));
}

// OAuth errors that retrying can never fix: the user has to reconnect the account.
const REAUTH_ERRORS = new Set(["invalid_grant", "unauthorized_client", "invalid_client"]);

function isReauthRequired(error) {
  if (!error) return false;
  if (error.code === "reauth_required") return true;
  const body = error.body;
  const name = body && typeof body === "object" ? body.error : "";
  return typeof name === "string" && REAUTH_ERRORS.has(name);
}

module.exports = { MAX_RETRY_AFTER_MS, backoffDelay, capRetryAfter, isReauthRequired, REAUTH_ERRORS };
