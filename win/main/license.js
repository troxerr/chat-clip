"use strict";

// Trial and license state for the Windows app. Port of the Mac app's rules:
//   - a development build (licenseRequired false) is always unlocked;
//   - otherwise a trial starts on first run (7 days by default);
//   - a license is a key plus an activation instance, validated by the provider; it counts as fresh for 14 days after the last good validation
//     (offline grace) and is re-checked in the background when stale.
// The key is a secret and lives in the credential store; dates and the instance
// id are not secret and live in the config's "license" section.
// Everything with side effects (clock, config, store, network) is injected.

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

  function ensureTrialStarted() {
    if (!required) return;
    if (parse(section().trialStartedAt) === null) save({ trialStartedAt: now().toISOString() });
  }

  function daysLeft() {
    const started = parse(section().trialStartedAt);
    if (started === null) return 0;
    const used = Math.floor(Math.max(0, now().getTime() - started) / DAY_MS);
    return Math.max(0, trialDays - used);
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
    const left = daysLeft();
    const trialRemaining = `Trial: ${left} day${left === 1 ? "" : "s"} left.`;
    // A saved key that cannot be decrypted right now (a slow first PowerShell start, antivirus) is not
    // "no key": showing the trial and the Activate box would invite a second activation.
    const keyUnreadable = !key && Boolean(instance) && typeof store.has === "function" && store.has(KEY);
    const hasKey = Boolean((key || keyUnreadable) && instance);
    const rejected = hasKey && s.rejected === true;
    const lastOk = parse(s.lastValidatedAt);
    const fresh = !rejected && lastOk !== null && now().getTime() - lastOk <= GRACE_DAYS * DAY_MS;
    let valid, mode, message;
    if (rejected) {
      valid = left > 0;
      mode = "rejected";
      const trial = left > 0 ? ` ${trialRemaining}` : "";
      message = `The saved license was rejected. Check it again or enter a replacement key.${trial}`;
    } else if (hasKey) {
      valid = fresh || left > 0;
      mode = fresh ? "licensed" : (left > 0 ? "licensed-unverified" : "expired");
      const licensed = `Licensed${s.email ? ` to ${s.email}` : ""}.`;
      message = fresh ? licensed : "The license could not be checked recently. Connect to the internet and choose Check now.";
      if (keyUnreadable) {
        const unreadable = "The saved license key could not be read just now. ClipSpike will try again.";
        message = fresh ? `${licensed} ${unreadable}` : unreadable;
      }
      if (!fresh && left > 0) message += ` ${trialRemaining}`;
    } else {
      valid = left > 0;
      mode = left > 0 ? "trial" : "expired";
      message = left > 0 ? trialRemaining : "The trial has ended. Enter a license key to keep capturing.";
    }
    return { required: true, valid, mode, trialDays, daysLeft: left, hasKey, keyUnreadable, stale: hasKey && !fresh && !rejected,
      message, email: s.email || "", productName: s.productName || "", checkoutUrl: build.checkoutUrl || "",
      priceLabel: String(build.priceLabel || "").trim() };
  }

  let pending = "";
  async function activate(rawKey) {
    const licenseKey = String(rawKey || "").trim();
    if (!licenseKey) throw new Error("Enter your license key.");
    if (pending) throw new Error("Another license operation is already in progress.");
    pending = "activate";
    try {
      const previousKey = store.get(KEY);
      const { instance: previousInstance, rejected } = section();
      if (!previousKey && previousInstance && store.has?.(KEY)) {
        throw new Error("The saved license key could not be read. Try again in a moment.");
      }
      const commitKey = store.prepareSet(KEY, licenseKey);
      const options = { licenseKey, productId: build.productId || "", ...providerOptions };
      const result = await request("activate", { ...options, instanceName: `ClipSpike (${deviceName})` });
      if (!result || !result.valid || !result.instanceId) throw new Error("That license key could not be activated.");
      let keySaved = false;
      try {
        commitKey();
        keySaved = true;
        save({ instance: result.instanceId, email: result.customerEmail || "", productName: result.productName || "", lastValidatedAt: now().toISOString(), rejected: undefined });
      } catch (error) {
        if (keySaved && previousKey !== licenseKey) {
          try {
            if (previousKey) store.set(KEY, previousKey);
            else store.delete(KEY);
          } catch {}
        }
        if (result.instanceId !== previousInstance || licenseKey !== previousKey) {
          try { await request("deactivate", { ...options, instanceId: result.instanceId }); } catch {}
        }
        throw error;
      }
      if (rejected && previousKey && previousKey !== licenseKey && previousInstance) {
        // The replacement is already saved. A revoked key may no longer have a slot to release.
        try { await request("deactivate", { ...options, licenseKey: previousKey, instanceId: previousInstance }); } catch {}
      }
      return state();
    } finally {
      pending = "";
    }
  }

  // Only an explicit rejection changes entitlement. Temporary failures retain the last good check.
  async function validate() {
    if (pending) throw new Error("Another license operation is already in progress.");
    const key = store.get(KEY);
    const instance = section().instance;
    if (!key || !instance) return state();
    pending = "validate";
    try {
      const result = await request("validate", { licenseKey: key, instanceId: instance, productId: build.productId || "", ...providerOptions }).catch((error) => {
        if (error.rejected === true) return { valid: false };
        if (looksOffline(error)) return null;
        throw error;
      });
      if (result?.valid === true) save({ lastValidatedAt: now().toISOString(), rejected: undefined });
      if (result?.valid === false) save({ lastValidatedAt: undefined, rejected: true });
      return state();
    } finally {
      pending = "";
    }
  }

  async function deactivate() {
    if (pending) throw new Error("Another license operation is already in progress.");
    const key = store.get(KEY);
    const instance = section().instance;
    // Never forget the local record of an activation that could not be released remotely.
    if (!key && instance && typeof store.has === "function" && store.has(KEY)) {
      throw new Error("The saved license key could not be read, so this activation cannot be released yet. Try again in a moment.");
    }
    pending = "deactivate";
    try {
      if (key && instance) await request("deactivate", { licenseKey: key, instanceId: instance, productId: build.productId || "", ...providerOptions });
      store.delete(KEY);
      save({ instance: undefined, email: undefined, productName: undefined, lastValidatedAt: undefined, rejected: undefined });
      return state();
    } finally {
      pending = "";
    }
  }

  return { state, activate, validate, deactivate, ensureTrialStarted, GRACE_DAYS };
}

module.exports = { createLicenseManager, looksOffline, GRACE_DAYS };
