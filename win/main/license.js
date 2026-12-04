"use strict";

// Trial and license state for the Windows app. Port of the Mac app's rules:
//   - a development build (licenseRequired false) is always unlocked;
//   - otherwise a trial starts on first run (7 days by default);
//   - a license is a key plus an activation instance, validated by the provider; it counts as fresh for 14 days after the last good validation
//     (offline grace) and is re-checked in the background when stale.
// The key is a secret and lives in the credential store; dates and the instance
// id are not secret and live in the config's "license" section.
// Everything with side effects (clock, config, store, network) is injected.

const { monotonicNow, trialDaysLeft } = require("../../lib/trial.js");

const DAY_MS = 86400000;
const GRACE_DAYS = 14;

function looksOffline(error) {
  if (error && error.transient === true) return true;
  const text = `${error && error.name} ${error && error.message}`;
  return /TypeError|TimeoutError|AbortError|fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|EAI_AGAIN|network|timed out|License service (failed|unavailable) \((5\d\d|429)\)/i.test(text);
}

function createLicenseManager({
  readConfig,       // () => config object
  writeConfig,      // (config) => void
  store,            // { get(name), set(name, value), prepareSet(name, value), delete(name) }
  request,          // (action, options) => result, as tools/license.js licenseRequest
  now = () => new Date(),
  build = {},       // { licenseRequired, trialDays, productId, checkoutUrl, priceLabel }
  env = process.env,
  deviceName = "Windows PC"
}) {
  const KEY = "license.key";
  const TRIAL_KEY = "license.trialStart";
  const required = build.licenseRequired === true;
  // Selects the licensing provider and API host (e.g. Polar sandbox) from the build config.
  const providerOptions = {};
  if (build.provider) providerOptions.provider = String(build.provider);
  if (build.apiBase) providerOptions.apiBase = String(build.apiBase);
  const trialDays = (() => {
    const fromEnv = Number(env.CLIPSPIKE_TRIAL_DAYS);
    if (Number.isFinite(fromEnv) && env.CLIPSPIKE_TRIAL_DAYS !== undefined && env.CLIPSPIKE_TRIAL_DAYS !== "") return Math.max(0, Math.floor(fromEnv));
    return Number(build.trialDays) > 0 ? Math.floor(Number(build.trialDays)) : 7;
  })();

  const section = () => {
    const config = readConfig() || {};
    return config.license && typeof config.license === "object" ? config.license : {};
  };
  const save = (changes) => {
    const config = readConfig() || {};
    const next = { ...(config.license && typeof config.license === "object" ? config.license : {}), ...changes };
    for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key];
    writeConfig({ ...config, license: next });
  };
  const parse = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : null; };

  // The trial start is kept in the credential store as well as the config, so deleting the config's
  // "license" section does not reset the trial. Store failures never block the app.
  function ensureTrialStarted() {
    if (!required) return;
    const inConfig = parse(section().trialStartedAt);
    let inStore = null;
    try { inStore = parse(store.get(TRIAL_KEY)); } catch {}
    if (inConfig === null) {
      const restored = inStore !== null ? new Date(inStore).toISOString() : now().toISOString();
      save({ trialStartedAt: restored });
    }
    if (inStore === null) {
      try { store.set(TRIAL_KEY, section().trialStartedAt); } catch {}
    }
  }

  // Latest clock reading we have seen. A system clock set backwards cannot extend a trial or the offline grace.
  function clock() {
    const current = now().getTime();
    const seen = parse(section().lastSeenAt);
    const effective = monotonicNow(current, seen === null ? NaN : seen);
    if (seen === null || effective - seen >= 60000) {
      try { save({ lastSeenAt: new Date(effective).toISOString() }); } catch {}
    }
    return effective;
  }

  function daysLeft(nowMs = clock()) {
    return trialDaysLeft({ startedMs: parse(section().trialStartedAt) ?? NaN, nowMs, trialDays });
  }

  function state() {
    if (!required) {
      return { required: false, valid: true, mode: "development", trialDays, daysLeft: trialDays, hasKey: false, stale: false,
        message: "Development build. Every feature is unlocked.", email: "", productName: "", checkoutUrl: build.checkoutUrl || "",
        priceLabel: String(build.priceLabel || "").trim() };
    }
    ensureTrialStarted();
    const s = section();
    const key = store.get(KEY);
    const instance = typeof s.instance === "string" ? s.instance : "";
    const nowMs = clock();
    const left = daysLeft(nowMs);
    // A saved key that cannot be decrypted right now (a slow first PowerShell start, antivirus) is not
    // "no key": showing the trial and the Activate box would invite a second activation.
    const keyUnreadable = !key && Boolean(instance) && typeof store.has === "function" && store.has(KEY);
    const hasKey = Boolean((key || keyUnreadable) && instance);
    const lastOk = parse(s.lastValidatedAt);
    const fresh = lastOk !== null && nowMs - lastOk <= GRACE_DAYS * DAY_MS;
    let valid, mode, message;
    if (hasKey) {
      valid = fresh || left > 0;
      mode = fresh ? "licensed" : (left > 0 ? "licensed-unverified" : "expired");
      message = keyUnreadable ? `Licensed${s.email ? ` to ${s.email}` : ""}. The saved license key could not be read just now; ClipSpike will try again.`
        : fresh ? `Licensed${s.email ? ` to ${s.email}` : ""}.`
        : left > 0 ? "Licensed. The license could not be checked recently; it will be checked again when you are online."
        : "The license could not be checked for over 14 days. Connect to the internet to keep using the app.";
    } else {
      valid = left > 0;
      mode = left > 0 ? "trial" : "expired";
      message = left > 0 ? `Trial: ${left} day${left === 1 ? "" : "s"} left.` : "The trial has ended. Enter a license key to keep capturing.";
    }
    return { required: true, valid, mode, trialDays, daysLeft: left, hasKey, keyUnreadable, stale: hasKey && !fresh,
      message, email: s.email || "", productName: s.productName || "", checkoutUrl: build.checkoutUrl || "",
      priceLabel: String(build.priceLabel || "").trim() };
  }

  let activationPending = false;
  async function activate(rawKey) {
    const licenseKey = String(rawKey || "").trim();
    if (!licenseKey) throw new Error("Enter your license key.");
    if (activationPending) throw new Error("License activation is already in progress.");
    activationPending = true;
    try {
      const previousKey = store.get(KEY);
      const previousInstance = section().instance;
      const commitKey = store.prepareSet(KEY, licenseKey);
      const options = { licenseKey, productId: build.productId || "", ...providerOptions };
      const result = await request("activate", { ...options, instanceName: `ClipSpike (${deviceName})` });
      if (!result || !result.valid || !result.instanceId) throw new Error("That license key could not be activated.");
      let keySaved = false;
      try {
        commitKey();
        keySaved = true;
        save({ instance: result.instanceId, email: result.customerEmail || "", productName: result.productName || "", lastValidatedAt: now().toISOString() });
      } catch (error) {
        if (keySaved && previousKey !== licenseKey) {
          try {
            if (previousKey) store.set(KEY, previousKey);
            else store.delete(KEY);
          } catch {}
        }
        if (result.instanceId !== previousInstance) {
          try { await request("deactivate", { ...options, instanceId: result.instanceId }); } catch {}
        }
        throw error;
      }
      return state();
    } finally {
      activationPending = false;
    }
  }

  // Re-checks the license. Returns the new state. Never throws for network
  // trouble (the grace period covers it); a license the service says is bad
  // stops counting as validated.
  async function validate() {
    const key = store.get(KEY);
    const instance = section().instance;
    if (!key || !instance) return state();
    try {
      const result = await request("validate", { licenseKey: key, instanceId: instance, productId: build.productId || "", ...providerOptions });
      if (result && result.valid) save({ lastValidatedAt: now().toISOString() });
      else save({ lastValidatedAt: undefined });
    } catch (error) {
      if (!looksOffline(error)) save({ lastValidatedAt: undefined });
    }
    return state();
  }

  async function deactivate() {
    const key = store.get(KEY);
    const instance = section().instance;
    // Never forget the local record of an activation that could not be released remotely.
    if (!key && instance && typeof store.has === "function" && store.has(KEY)) {
      throw new Error("The saved license key could not be read, so this activation cannot be released yet. Try again in a moment.");
    }
    if (key && instance) await request("deactivate", { licenseKey: key, instanceId: instance, productId: build.productId || "", ...providerOptions });
    store.delete(KEY);
    save({ instance: undefined, email: undefined, productName: undefined, lastValidatedAt: undefined });
    return state();
  }

  return { state, activate, validate, deactivate, ensureTrialStarted, GRACE_DAYS };
}

module.exports = { createLicenseManager, looksOffline, GRACE_DAYS };
