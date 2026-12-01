"use strict";

// Connects Dropbox and Google Drive for the Windows app. The browser sign-in runs in tools/oauth-bridge.js
// (PKCE with a loopback redirect, the same bridge the Mac app uses); this module stores the result:
// the refresh token in the credential store, everything else in the shared config the engine reads.
// OAuth client ids are public app identifiers supplied by the build (win/build-config.json); a build
// without them reports the provider as unavailable instead of failing mid-flow.

const PROVIDERS = {
  dropbox: { label: "Dropbox", section: "dropbox", tokenAccount: "dropbox.refresh", bridge: "dropbox" },
  googleDrive: { label: "Google Drive", section: "googleDrive", tokenAccount: "google.refresh", secretAccount: "google.clientSecret", bridge: "google" }
};

function createCloud({ readConfig, writeConfig, store, build = {}, runBridge }) {
  const clientFor = (provider) => provider === "dropbox"
    ? { clientId: String(build.dropboxAppKey || ""), clientSecret: "" }
    : { clientId: String(build.googleClientId || ""), clientSecret: String(build.googleClientSecret || "") };
  const config = () => readConfig() || {};
  const mode = () => {
    const storage = config().storage;
    const value = storage && typeof storage === "object" ? storage.mode : "";
    return value === "dropbox" || value === "googleDrive" ? value : "local";
  };

  function providerState(provider) {
    const meta = PROVIDERS[provider];
    const section = config()[meta.section];
    const info = section && typeof section === "object" ? section : {};
    const connected = typeof store.has === "function" ? store.has(meta.tokenAccount) : Boolean(store.get(meta.tokenAccount));
    return {
      label: meta.label,
      available: Boolean(clientFor(provider).clientId),
      connected,
      account: connected && typeof info.account === "string" ? info.account : ""
    };
  }

  function state() {
    return { mode: mode(), dropbox: providerState("dropbox"), googleDrive: providerState("googleDrive") };
  }

  const save = (patch) => writeConfig({ ...config(), ...patch });

  async function connect(provider) {
    const meta = PROVIDERS[provider];
    if (!meta) throw new Error("Unknown storage provider.");
    const { clientId, clientSecret } = clientFor(provider);
    if (!clientId) throw new Error(`${meta.label} sign-in is not set up in this build.`);
    const result = await runBridge({ provider: meta.bridge, clientId, clientSecret });
    if (!result || !result.ok) throw new Error((result && result.error) || "The browser authorization did not complete.");
    if (!result.refreshToken) throw new Error("The provider did not return a refresh token.");
    store.set(meta.tokenAccount, result.refreshToken);
    if (meta.secretAccount && clientSecret) store.set(meta.secretAccount, clientSecret);
    const current = config();
    const section = current[meta.section] && typeof current[meta.section] === "object" ? current[meta.section] : {};
    const clientKey = provider === "dropbox" ? { appKey: clientId } : { clientId };
    save({
      [meta.section]: { ...section, ...clientKey, enabled: true, account: result.account || result.displayName || "" },
      storage: { ...(current.storage && typeof current.storage === "object" ? current.storage : {}), mode: provider }
    });
    return state();
  }

  function disconnect(provider) {
    const meta = PROVIDERS[provider];
    if (!meta) throw new Error("Unknown storage provider.");
    store.delete(meta.tokenAccount);
    const current = config();
    const section = { ...(current[meta.section] && typeof current[meta.section] === "object" ? current[meta.section] : {}) };
    delete section.account;
    const storage = { ...(current.storage && typeof current.storage === "object" ? current.storage : {}) };
    if (storage.mode === provider) storage.mode = "local";
    save({ [meta.section]: section, storage });
    return state();
  }

  function setMode(next) {
    if (next !== "local" && !(PROVIDERS[next] && providerState(next).connected)) throw new Error("Connect that service first.");
    const current = config();
    save({ storage: { ...(current.storage && typeof current.storage === "object" ? current.storage : {}), mode: next } });
    return state();
  }

  return { state, connect, disconnect, setMode, PROVIDERS };
}

// Runs tools/oauth-bridge.js as a child (Electron's own Node) and returns its last JSON line.
function spawnBridge({ spawnImpl, execPath, script, timeoutMs = 330000 }) {
  return ({ provider, clientId, clientSecret }) => new Promise((resolve, reject) => {
    const args = [script, "--provider", provider, "--client-id", clientId];
    const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
    if (clientSecret) env.OAUTH_CLIENT_SECRET = clientSecret; // never on the command line
    const child = spawnImpl(execPath, args, { env, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => { try { child.kill(); } catch {} reject(new Error("Sign-in timed out.")); }, timeoutMs);
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", () => {
      clearTimeout(timer);
      const line = out.split(/\r?\n/).reverse().find((text) => text.trim().startsWith("{"));
      try { resolve(line ? JSON.parse(line) : { ok: false, error: "The sign-in did not finish." }); } catch { resolve({ ok: false, error: "The sign-in did not finish." }); }
    });
  });
}

module.exports = { createCloud, spawnBridge, PROVIDERS };
