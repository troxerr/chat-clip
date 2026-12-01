"use strict";

// Credential store for the Windows app, backed by Electron's safeStorage (no PowerShell, so no antivirus
// prompts, no 15 s timeouts, and reads are synchronous and fast). On Windows safeStorage is DPAPI under
// the hood, so the protection is the same: only the signed-in Windows user can decrypt. It is only usable
// in the Electron main process, so:
//   - the recorder (a plain Node child) gets its secrets from the main process through environment
//     variables (engineEnv()), which lib/appconfig.js already reads before it tries a store;
//   - the PowerShell DPAPI store stays as the fallback when safeStorage is unavailable and as the source
//     for a one-time, verified migration of existing credentials;
//   - command-line tools (npm run dropbox:auth) keep writing to the DPAPI store and are migrated on the
//     next app start.
// It exposes the same interface as lib/credentials.js so license.js and cloud.js need no changes.

const fs = require("node:fs");
const path = require("node:path");
const { writeFileAtomicSync } = require("../../lib/atomic-write.js");
const { ACCOUNT } = require("../../lib/credentials.js");

const STORE_VERSION = 1;
const FILE = "credentials.safe.json";

// Accounts the recorder needs, and the environment variable lib/appconfig.js / kick-chat.js reads for each.
const ENGINE_ENV = {
  "dropbox.refresh": "DROPBOX_REFRESH_TOKEN",
  "dropbox.appSecret": "DROPBOX_APP_SECRET",
  "google.refresh": "GOOGLE_REFRESH_TOKEN",
  "google.clientSecret": "GOOGLE_CLIENT_SECRET",
  "kick.relayToken": "CLIPSPIKE_KICK_RELAY_TOKEN"
};

function readFile(file) {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && parsed.version === STORE_VERSION && parsed.entries && typeof parsed.entries === "object") return parsed;
  } catch {}
  return { version: STORE_VERSION, entries: {} };
}

function writeFile(file, store) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileAtomicSync(file, JSON.stringify(store, null, 2) + "\n", { mode: 0o600 });
}

function createSecureStore({ safeStorage, dpapiStore, dir, onReadError = null }) {
  const file = path.join(dir, FILE);
  const cache = new Map();
  const failing = new Set();
  const check = (account) => {
    if (!ACCOUNT.test(String(account || ""))) throw new Error(`Invalid credential name: ${account}`);
    return account;
  };
  const available = () => { try { return Boolean(safeStorage && safeStorage.isEncryptionAvailable()); } catch { return false; } };
  const encrypt = (text) => safeStorage.encryptString(text).toString("base64");
  const decrypt = (blob) => safeStorage.decryptString(Buffer.from(blob, "base64"));
  const reportOnce = (account, error) => {
    if (failing.has(account)) return;
    failing.add(account);
    try { if (onReadError) onReadError(account, error); } catch {}
  };

  function readSafe(account) {
    const blob = readFile(file).entries[account];
    if (!blob) { cache.delete(account); return null; }
    const hit = cache.get(account);
    if (hit && hit.blob === blob) return hit.value;
    const value = decrypt(blob);
    cache.set(account, { blob, value });
    failing.delete(account);
    return value;
  }

  const hasSafe = (account) => Boolean(readFile(file).entries[account]);

  function get(account) {
    if (!ACCOUNT.test(String(account || ""))) return "";
    if (hasSafe(account)) {
      try { return readSafe(account) || ""; } catch (error) { reportOnce(account, error); return ""; }
    }
    return dpapiStore.get(account); // not migrated yet (or safeStorage was unavailable when it was saved)
  }

  const has = (account) => ACCOUNT.test(String(account || "")) && (hasSafe(account) || dpapiStore.has(account));

  async function warm(account) {
    if (hasSafe(account)) { try { return Boolean(readSafe(account)); } catch { return false; } }
    return dpapiStore.warm(account);
  }

  function prepareSet(account, secret) {
    check(account);
    if (!available()) return dpapiStore.prepareSet(account, secret);
    const text = String(secret ?? "");
    if (!text) throw new Error("Refusing to store an empty secret.");
    const blob = encrypt(text);
    if (decrypt(blob) !== text) throw new Error("The credential store could not verify the encrypted secret.");
    return () => {
      const store = readFile(file);
      store.entries[account] = blob;
      writeFile(file, store);
      cache.set(account, { blob, value: text });
      // The old copy must not linger (or be read again if this one is ever removed).
      try { dpapiStore.delete(account); } catch {}
      return true;
    };
  }

  const set = (account, secret) => prepareSet(account, secret)();

  function remove(account) {
    check(account);
    const store = readFile(file);
    const existed = account in store.entries;
    if (existed) { delete store.entries[account]; writeFile(file, store); }
    cache.delete(account);
    let legacy = false;
    try { legacy = dpapiStore.delete(account); } catch {}
    return existed || Boolean(legacy);
  }

  const list = () => [...new Set([...Object.keys(readFile(file).entries), ...dpapiStore.list()])].sort();

  // Moves credentials from the PowerShell DPAPI store into safeStorage. Each value is decrypted, encrypted
  // again, and read back before the old copy is deleted; anything that fails is left where it was so the
  // next start can retry. Never throws.
  async function migrate() {
    const result = { migrated: [], failed: [], skipped: false };
    if (!available()) { result.skipped = true; return result; }
    let accounts = [];
    try { accounts = dpapiStore.list(); } catch { return result; }
    for (const account of accounts) {
      try {
        if (hasSafe(account)) { dpapiStore.delete(account); continue; } // newer copy already present
        await dpapiStore.warm(account);
        const value = dpapiStore.get(account);
        if (!value) throw new Error("could not read the existing secret");
        const blob = encrypt(value);
        if (decrypt(blob) !== value) throw new Error("verification failed");
        const store = readFile(file);
        if (!store.entries[account]) { store.entries[account] = blob; writeFile(file, store); }
        cache.delete(account);
        dpapiStore.delete(account);
        result.migrated.push(account);
      } catch (error) {
        result.failed.push({ account, error: error.message });
      }
    }
    return result;
  }

  // Secrets the recorder child needs, for its environment. Only accounts held in safeStorage appear here:
  // anything still in the DPAPI store the recorder can read itself.
  function engineEnv() {
    const env = {};
    for (const [account, variable] of Object.entries(ENGINE_ENV)) {
      if (!hasSafe(account)) continue;
      try { const value = readSafe(account); if (value) env[variable] = value; } catch (error) { reportOnce(account, error); }
    }
    return env;
  }

  return {
    get backend() { return available() ? "safeStorage" : dpapiStore.backend; },
    canWrite: true,
    writable: () => available() || dpapiStore.writable(),
    get, has, warm, set, prepareSet, delete: remove, list, migrate, engineEnv
  };
}

module.exports = { createSecureStore, ENGINE_ENV, FILE };
