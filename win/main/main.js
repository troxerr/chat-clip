"use strict";

// Electron entry point: wires the window, menu and Windows services to the
// app logic in app.js. Kept thin on purpose; the rules are unit-tested there.
// Setting CLIPSPIKE_SMOKE=<folder> runs a scripted self-test (see smoke.js).

const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { exportClip } = require("../../lib/exporter.js");
const { resolveEncoder } = require("../../lib/encoder.js");
const { reframeSettings } = require("../../lib/appconfig.js");
const { app, safeStorage, BrowserWindow, Menu, ipcMain, shell, nativeTheme, dialog, Notification, screen, powerSaveBlocker, powerMonitor, Tray, nativeImage } = require("electron");

const platform = require("../../lib/platform.js");
const { resolveConfigPath, readConfig, writeConfig } = require("../../lib/appconfig.js");
const { createCredentialStore } = require("../../lib/credentials.js");
const { createJobStore } = require("../../lib/jobstore.js");
const feedback = require("../../lib/feedback.js");
const { licenseRequest } = require("../../tools/license.js");
const { Engine } = require("./engine.js");
const { createLicenseManager } = require("./license.js");
const { createSettings } = require("./settings.js");
const { createClips } = require("./clips.js");
const { createApp } = require("./app.js");
const { createDiagnostics } = require("./diagnostics.js");
const { clipSavedNotice, shouldNotifyOs } = require("./clip-notice.js");
const { confirmClose, closeChoice, CLOSE_DIALOG } = require("./close-guard.js");
const { restoreBounds, createWindowState } = require("./window-state.js");
const { createPowerGuard } = require("./power.js");
const { createTray } = require("./tray.js");
const { createCloud, spawnBridge } = require("./cloud.js");
const { createSecureStore } = require("./secure-store.js");

require("../../lib/legacy.js").mirrorLegacyEnv();
const SMOKE = process.env.CLIPSPIKE_SMOKE || "";
// Moves a pre-rename "ChatClip" or "Highlight Desk" profile (state and Electron userData share one folder) before it is used.
if (!SMOKE) require("../../lib/migrate.js").runMigration();
const ROOT = path.join(__dirname, "..", "..");
const SAMPLE_CLIP = path.join(ROOT, "site", "media", "sample-highlight.mp4");
const INDEX = path.join(__dirname, "..", "renderer", "index.html");

const userData = SMOKE ? path.join(SMOKE, "electron") : path.join(app.getPath("appData"), "ClipSpike");
fs.mkdirSync(userData, { recursive: true });
app.setPath("userData", userData);
const record = createDiagnostics(userData);

if (SMOKE) {
  // Self-test runs keep everything inside the given folder and need no GPU.
  fs.mkdirSync(SMOKE, { recursive: true });
  process.env.CLIPSPIKE_STATE = process.env.CLIPSPIKE_STATE || path.join(SMOKE, "state");
  process.env.CLIPSPIKE_OUTPUT = process.env.CLIPSPIKE_OUTPUT || path.join(SMOKE, "clips");
  process.env.CLIPSPIKE_CONFIG = process.env.CLIPSPIKE_CONFIG || path.join(SMOKE, "config.json");
  process.env.CLIPSPIKE_NOTIFICATIONS = "0";
  process.env.CLIPSPIKE_KEYCHAIN = "0";
  app.disableHardwareAcceleration();
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  main();
}

function buildConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, "..", "build-config.json"), "utf8")); } catch { return {}; }
}

function createServices() {
  const configPath = resolveConfigPath(process.env);
  const dpapiStore = createCredentialStore({ env: process.env, onReadError: (_account, error) => record("credential.read_failed", error) });
  // safeStorage (no PowerShell) when the OS offers it; the DPAPI store remains the fallback and the migration source.
  // The self-test and CLIPSPIKE_KEYCHAIN=0 keep the plain store, which is disabled there.
  const useSafe = process.platform === "win32" && !SMOKE && process.env.CLIPSPIKE_KEYCHAIN !== "0";
  const store = useSafe
    ? createSecureStore({ safeStorage, dpapiStore, dir: platform.stateDir(), onReadError: (_account, error) => record("credential.read_failed", error) })
    : dpapiStore;
  const readCfg = () => readConfig({ filePath: configPath }).config;
  // A config file that cannot be parsed is never overwritten from a blank copy.
  const writeCfg = (config) => {
    const current = readConfig({ filePath: configPath });
    if (current.error) throw new Error(`The settings file could not be read (${current.error}). Fix or delete ${configPath}.`);
    writeConfig(config, { filePath: configPath });
  };
  const outputFolder = platform.outputRoot();
  const jobStore = createJobStore({ stateDir: platform.stateDir() });
  const feedbackDir = feedback.feedbackDir();

  const engine = new Engine({
    script: path.join(ROOT, "background.cjs"), runAsNode: true,
    // The recorder cannot use safeStorage (it is not Electron), so it receives its secrets in its environment.
    envProvider: () => (typeof store.engineEnv === "function" ? store.engineEnv() : {})
  });
  const license = createLicenseManager({
    readConfig: readCfg, writeConfig: writeCfg, store, request: licenseRequest, build: buildConfig(), deviceName: require("node:os").hostname()
  });
  const baseSettings = createSettings({ readConfig: readCfg, writeConfig: writeCfg, outputFolder });
  const settings = {
    ...baseSettings,
    get: () => ({ ...baseSettings.get(), exportLayout: reframeSettings(readCfg()).layout }),
    set(changes) {
      if (["blur", "split"].includes(changes.exportLayout)) {
        const config = readCfg();
        writeCfg({ ...config, reframe: { ...config.reframe, layout: changes.exportLayout } });
      }
      baseSettings.set(changes);
      if (typeof changes.launchAtLogin === "boolean" && !SMOKE) {
        try { app.setLoginItemSettings({ openAtLogin: changes.launchAtLogin }); } catch {}
      }
      return settings.get();
    }
  };
  const clips = createClips({
    jobStore, feedback, feedbackDir,
    openPath: (file) => shell.openPath(file),
    showItem: (file) => shell.showItemInFolder(file)
  });
  const core = createApp({
    engine, license, settings, clips,
    openExternal: (url) => shell.openExternal(url),
    openFolder: (folder) => { fs.mkdirSync(folder, { recursive: true }); return shell.openPath(folder); },
    version: app.getVersion(),
    outputFolder,
    versions: { electron: process.versions.electron, node: process.versions.node }
  });
  // The window's saved bounds live beside the other non-secret app settings.
  const windowStore = {
    read: () => { const c = readCfg() || {}; return c.app && typeof c.app === "object" ? c.app.window : undefined; },
    write: (window) => { const c = readCfg() || {}; writeCfg({ ...c, app: { ...(c.app && typeof c.app === "object" ? c.app : {}), window } }); }
  };
  const cloud = createCloud({
    readConfig: readCfg, writeConfig: writeCfg, store, build: buildConfig(),
    runBridge: spawnBridge({ spawnImpl: require("node:child_process").spawn, execPath: process.execPath, script: path.join(ROOT, "tools", "oauth-bridge.js") })
  });
  return { core, license, engine, store, windowStore, cloud };
}

function main() {
  record("startup.begin");
  // Without an AppUserModelID, Windows toasts and the taskbar group under the wrong name or not at all.
  if (process.platform === "win32") app.setAppUserModelId("com.clipspike.app");
  let services;
  let win = null;
  let updater = null;
  let firstCapturePending = true;

  function announceClip(event) {
    const text = clipSavedNotice(event);
    send("notice", { message: text.toast, kind: "info", clearAfterMs: 8000 });
    const disabled = process.env.CLIPSPIKE_NOTIFICATIONS === "0" || !Notification.isSupported() ||
      (services && services.core.settings.get().notifications === false);
    if (!shouldNotifyOs({ windowFocused: Boolean(win && !win.isDestroyed() && win.isFocused()), disabled })) return;
    const note = new Notification({ title: text.title, body: text.body });
    note.on("click", () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show(); win.focus();
      send("navigate", "clips");
    });
    note.show();
  }

  let tray = null;
  let power = null;
  const capturing = () => Boolean(services) && !["idle", "error"].includes(services.core.snapshot().capture.phase);
  function showWindow() {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show(); win.focus();
  }
  function hideToTray() {
    if (!tray) {
      const iconPath = [path.join(ROOT, "icon.png"), path.join(ROOT, "mac", "icon-512.png")].find((file) => fs.existsSync(file)) || "";
      tray = createTray({
        Tray, Menu, nativeImage, iconPath,
        handlers: {
          toggleWindow: () => (win && !win.isDestroyed() && win.isVisible() ? win.hide() : showWindow()),
          saveHighlight: () => { try { services.core.saveHighlight(); } catch (error) { send("notice", error.message); } },
          quit: () => app.quit()
        },
        getState: () => ({ capturing: capturing(), windowVisible: Boolean(win && !win.isDestroyed() && win.isVisible()) })
      });
    }
    tray.show();
    if (!tray.visible) { showWindow(); return; } // no usable icon: never leave a hidden window with nothing to click
    win.hide();
  }

  const send = (name, value) => { if (win && !win.isDestroyed()) win.webContents.send("hd:event", name, value); };

  function createWindow() {
    const saved = SMOKE ? null : services.windowStore.read();
    const bounds = restoreBounds(saved, screen.getAllDisplays().map((d) => d.workArea));
    win = new BrowserWindow({
      width: bounds.width, height: bounds.height, x: bounds.x, y: bounds.y, minWidth: 760, minHeight: 560,
      title: "ClipSpike",
      backgroundColor: nativeTheme.shouldUseDarkColors ? "#15131a" : "#f6f5fb",
      webPreferences: {
        preload: path.join(__dirname, "..", "preload.js"),
        contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true
      }
    });
    if (bounds.maximized) win.maximize();
    if (!SMOKE) createWindowState({ read: services.windowStore.read, write: services.windowStore.write }).track(win);
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https:\/\//i.test(url)) shell.openExternal(url);
      return { action: "deny" };
    });
    win.webContents.on("will-navigate", (event, url) => { if (url !== win.webContents.getURL()) event.preventDefault(); });
    win.webContents.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
      if (isMainFrame && code !== -3) record("renderer.load_failed");
    });
    win.webContents.on("render-process-gone", () => record("renderer.exited"));
    win.on("close", (event) => {
      if (!services || !confirmClose({ phase: services.core.snapshot().capture.phase, quitting: closing, skip: Boolean(SMOKE) })) return;
      const choice = closeChoice(dialog.showMessageBoxSync(win, CLOSE_DIALOG));
      if (choice === "quit") return;
      event.preventDefault();
      if (choice === "tray") hideToTray();
    });
    win.on("show", () => tray && tray.refresh());
    win.on("hide", () => tray && tray.refresh());
    win.loadFile(INDEX);
    return win;
  }

  const calls = () => {
    const c = services.core;
    const tracked = (event, handler) => async (...args) => {
      try {
        const result = await handler(...args);
        record(event);
        return result;
      } catch (error) {
        record(event, error);
        throw error;
      }
    };
    return {
      getState: () => c.snapshot(),
      start: tracked("capture.start", (input, options) => c.start(input, options)),
      stop: tracked("capture.stop", () => c.stop()),
      saveHighlight: tracked("capture.save_highlight", () => c.saveHighlight()),
      markMissed: () => c.markMissed(),
      "clips.list": () => c.clips.list(),
      "clips.open": (id) => c.clips.open(id),
      "clips.trim": async (id, start, end) => {
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end - start < 0.1) {
          throw new Error("Enter a start and end at least 0.1 seconds apart.");
        }
        const clip = c.clips.list().find((entry) => entry.id === id && entry.available);
        if (!clip) throw new Error("The local clip file is unavailable.");
        const runtime = path.join(ROOT, "runtime", "bin");
        const probe = path.join(runtime, "ffprobe.exe");
        const ffmpegPath = path.join(runtime, "ffmpeg.exe");
        const { stdout } = await promisify(execFile)(probe, [
          "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", clip.localPath
        ], { timeout: 15000, windowsHide: true });
        const duration = Number(stdout.trim());
        if (!Number.isFinite(duration)) throw new Error("Could not read the clip duration.");
        if (end > duration + 0.01) {
          throw new Error(`Choose an end within the clip's ${duration.toFixed(2)} seconds.`);
        }

        const result = await dialog.showSaveDialog(win, {
          title: "Save trimmed MP4", defaultPath: path.basename(clip.localPath, path.extname(clip.localPath)) + "-trimmed.mp4",
          filters: [{ name: "MP4 video", extensions: ["mp4"] }]
        });
        if (result.canceled) return false;
        if (path.extname(result.filePath).toLowerCase() !== ".mp4") throw new Error("Choose an .mp4 file.");
        if (fs.existsSync(result.filePath)) throw new Error("Choose a new filename to save the trimmed copy.");

        const working = await fs.promises.mkdtemp(path.join(path.dirname(result.filePath), ".clipspike-trim-"));
        try {
          const target = path.join(working, "clip.mp4");
          const encoder = resolveEncoder({ ffmpegPath });
          const output = await exportClip({ inputFile: clip.localPath, offset: start, duration: Math.min(end, duration) - start, target, ffmpegPath, encoder });
          if (!output.ok) throw new Error("ClipSpike could not trim this video.");
          await fs.promises.copyFile(target, result.filePath, fs.constants.COPYFILE_EXCL);
          return true;
        } finally {
          await fs.promises.rm(working, { recursive: true, force: true });
        }
      },
      "clips.reveal": (id) => c.clips.reveal(id),
      "sample.export": async () => {
        const result = await dialog.showSaveDialog(win, {
          title: "Save sample MP4", defaultPath: "ClipSpike-Sample.mp4",
          filters: [{ name: "MP4 video", extensions: ["mp4"] }]
        });
        if (result.canceled) return false;
        if (path.extname(result.filePath).toLowerCase() !== ".mp4") throw new Error("Choose an .mp4 file.");
        if (fs.existsSync(result.filePath)) throw new Error("Choose a new filename to save the sample.");
        await fs.promises.copyFile(SAMPLE_CLIP, result.filePath, fs.constants.COPYFILE_EXCL);
        record("onboarding.sample_export");
        return true;
      },
      "clips.rate": (id, rating) => c.clips.rate(id, rating),
      "license.activate": tracked("license.activate", (key) => c.license.activate(key)),
      "license.validate": tracked("license.validate", () => c.license.validate()),
      "license.deactivate": tracked("license.deactivate", () => c.license.deactivate()),
      "license.buy": () => c.license.buy(),
      "settings.set": (changes) => c.settings.set(changes),
      "cloud.state": () => services.cloud.state(),
      "cloud.connect": tracked("cloud.connect", async (provider) => {
        if (c.snapshot().capture.phase !== "idle") throw new Error("Stop the capture before changing where clips are saved.");
        return services.cloud.connect(provider);
      }),
      "cloud.disconnect": tracked("cloud.disconnect", (provider) => services.cloud.disconnect(provider)),
      "cloud.setMode": (mode) => {
        if (c.snapshot().capture.phase !== "idle") throw new Error("Stop the capture before changing where clips are saved.");
        return services.cloud.setMode(mode);
      },
      "update.state": () => (updater ? updater.getState() : { status: "disabled", version: null, percent: null, error: null }),
      "update.check": () => (updater ? updater.check() : null),
      "update.install": () => (updater ? updater.install() : false),
      openClipFolder: () => c.openClipFolder(),
      openLink: (url) => c.openLink(url)
    };
  };

  function buildMenu() {
    const notice = (text) => send("notice", text);
    const go = (page) => () => send("navigate", page);
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { label: "&File", submenu: [
        { label: "Save highlight now", accelerator: "CmdOrCtrl+S", click: () => { try { services.core.saveHighlight(); } catch (error) { notice(error.message); } } },
        { type: "separator" },
        { role: "quit" }
      ] },
      { label: "&View", submenu: [
        { label: "Capture", accelerator: "CmdOrCtrl+1", click: go("capture") },
        { label: "Clips", accelerator: "CmdOrCtrl+2", click: go("clips") },
        { label: "Settings", accelerator: "CmdOrCtrl+3", click: go("settings") },
        { label: "Settings (shortcut)", accelerator: "CmdOrCtrl+,", visible: false, click: go("settings") }
      ] }
    ]));
  }

  app.whenReady().then(() => {
    services = createServices();
    const handlers = calls();
    ipcMain.handle("hd:call", async (event, name, ...args) => {
      // Only our own window may call in.
      if (!win || event.sender !== win.webContents) throw new Error("Not allowed.");
      const handler = Object.prototype.hasOwnProperty.call(handlers, name) ? handlers[name] : null;
      if (!handler) throw new Error("Unknown request.");
      return handler(...args);
    });
    const engineErrors = new Map([
      ["clip-failed", "capture.clip_failed"], ["error", "capture.error"], ["fatal", "capture.fatal"], ["recorder-restarting", "capture.restarting"]
    ]);
    services.engine.on("event", (event) => {
      const name = engineErrors.get(event.type);
      if (name) record(name, event.error || event.message || "");
      if (event.type === "clip-saved") {
        announceClip(event);
        if (firstCapturePending) {
          const marker = path.join(userData, "first-capture");
          firstCapturePending = false;
          fs.promises.writeFile(marker, "", { flag: "wx" })
            .then(() => record("onboarding.first_capture"))
            .catch((error) => { firstCapturePending = error.code !== "EEXIST"; });
        }
      }
    });
    services.engine.on("exit", ({ unexpected, detail }) => {
      if (unexpected) record("capture.exited", detail);
    });
    power = createPowerGuard({
      blocker: powerSaveBlocker, monitor: powerMonitor, record,
      onResume: () => send("notice", { message: "The PC woke from sleep. Recording resumes automatically if it was interrupted.", kind: "info", clearAfterMs: 8000 })
    });
    services.core.on("capture", (state) => {
      send("capture", state);
      power.update(state && state.phase);
      if (tray) tray.refresh();
    });
    services.core.on("clips", () => send("clips"));
    buildMenu();
    createWindow();
    record("startup.ready");
    // Read the saved license key in the background so the first screen does not wait on PowerShell.
    if (!SMOKE && services.store && typeof services.store.warm === "function") services.store.warm("license.key").catch(() => {});
    // One-time move of credentials from the PowerShell DPAPI store into safeStorage (a no-op once done).
    if (services.store && typeof services.store.migrate === "function") {
      services.store.migrate().then((result) => {
        if (result.migrated.length) record("credential.migrated");
        if (result.failed.length) record("credential.migrate_failed", result.failed[0].error);
      }).catch((error) => record("credential.migrate_failed", error));
    }
    app.on("second-instance", () => showWindow());
    if (!SMOKE) {
      try {
        updater = require("./updater.js").startAutoUpdate({
          app, autoUpdater: require("electron-updater").autoUpdater, resourcesPath: process.resourcesPath, log: (m) => console.log(`[updater] ${m}`), record, isBusy: () => services.core.snapshot().capture.phase !== "idle"
        });
        updater.onChange((state) => send("update", state));
      } catch (error) { console.log(`[updater] disabled: ${error.message}`); }
    }
    if (SMOKE) require("./smoke.js").run({ win, services, dir: SMOKE, send });
  }).catch((error) => {
    record("startup.failed", error);
    throw error;
  });

  app.on("window-all-closed", () => app.quit());
  let closing = false;
  app.on("before-quit", (event) => {
    if (closing || !services) return;
    closing = true;
    if (power) power.dispose();
    if (tray) tray.destroy();
    event.preventDefault();
    Promise.resolve(services.core.shutdown()).catch(() => {}).finally(() => app.exit(0));
  });
}
