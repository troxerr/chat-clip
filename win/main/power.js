"use strict";

// Keeps the PC awake while capturing and notes sleep/resume so a long stream is not silently dropped.
// `blocker` is Electron's powerSaveBlocker; `monitor` is powerMonitor (an event emitter).

function createPowerGuard({ blocker, monitor, record = () => {}, onResume = () => {} }) {
  let id = null;
  const isBusy = (phase) => Boolean(phase) && phase !== "idle" && phase !== "error";

  function update(phase) {
    if (isBusy(phase) && id === null) {
      id = blocker.start("prevent-app-suspension");
      record("power.keep_awake");
    } else if (!isBusy(phase) && id !== null) {
      if (blocker.isStarted(id)) blocker.stop(id);
      id = null;
    }
  }

  const onSuspend = () => record("power.suspend");
  const onWake = () => { record("power.resume"); onResume(); };
  if (monitor) {
    monitor.on("suspend", onSuspend);
    monitor.on("resume", onWake);
  }

  function dispose() {
    if (id !== null && blocker.isStarted(id)) blocker.stop(id);
    id = null;
    if (monitor) {
      monitor.removeListener("suspend", onSuspend);
      monitor.removeListener("resume", onWake);
    }
  }
  return { update, dispose, get active() { return id !== null; } };
}

module.exports = { createPowerGuard };
