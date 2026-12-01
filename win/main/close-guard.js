"use strict";

// Closing the window ends the app, and with it the capture. When a capture is
// running (or winding down) the user is asked first.

const confirmClose = ({ phase, quitting = false, skip = false } = {}) => !skip && !quitting && Boolean(phase) && phase !== "idle" && phase !== "error";

const CLOSE_DIALOG = {
  type: "question",
  buttons: ["Keep recording", "Hide to tray", "Stop and close"],
  defaultId: 0,
  cancelId: 0,
  title: "ClipSpike is recording",
  message: "Closing ClipSpike stops the recording.",
  detail: "Hide to tray keeps recording in the background. Stopping finishes a highlight that is being saved first; anything not yet saved is lost."
};

// Maps the dialog's button index to what the window should do.
const closeChoice = (index) => (index === 1 ? "tray" : index === 2 ? "quit" : "keep");

module.exports = { confirmClose, closeChoice, CLOSE_DIALOG };
