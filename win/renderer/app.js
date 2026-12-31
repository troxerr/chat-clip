"use strict";

// The window. Plain DOM, no framework. Everything it knows comes from window.hd
// (the bridge defined in preload.js); it never touches files or processes.
// Text from the recorder or from chat is only ever inserted with textContent.

(function () {
  const PAGES = ["capture", "clips", "settings"];
  let hd = null;
  let snap = null;
  let upd = { status: "disabled" };
  let announcedUpdate = null;
  let licenseRetry = null;
  let clipList = [];
  let clipQuery = "";
  let previewId = null;
  let vodState = { running: false };
  const clipRows = new WeakMap();
  const ui = {};
  const METER_SAMPLES = 32;
  const METER_HEIGHT = 64;
  // Chatter counts seen since this capture began, one per status sample.
  let meter = { channel: "", at: null, history: [] };

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === false || value === null || value === undefined) continue;
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? "" : String(value));
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return node;
  }
  const $ = (id) => document.getElementById(id);
  const svgEl = (tag, attrs) => {
    const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    return node;
  };
  const clock = (seconds) => { const s = Math.max(0, Math.floor(seconds || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };
  const PHASE_LABEL = { idle: "Not recording", starting: "Starting", buffering: "Buffering", watching: "Watching", exporting: "Saving a highlight", stopping: "Stopping", error: "Problem" };

  // kind "info" is calm news (an update is ready); the default is an error.
  let noticeTimer = null;
  function notify(message, kind, clearAfterMs) {
    const box = $("notice");
    clearTimeout(noticeTimer);
    box.textContent = message || "";
    box.hidden = !message;
    box.classList.toggle("info", kind === "info");
    // A passing note (a highlight was saved) removes itself.
    if (message && clearAfterMs) noticeTimer = setTimeout(() => { if (box.textContent === message) notify(""); }, clearAfterMs);
  }
  async function guarded(fn) {
    notify("");
    try { return await fn(); } catch (error) { notify(String((error && error.message) || error).replace(/^Error invoking remote method '[^']*': (Error: )?/, "")); return undefined; }
  }

  // ---- pages -------------------------------------------------------------

  function buildCapture() {
    const root = $("page-capture");
    ui.status = { badge: el("span", { class: "badge idle", id: "phase" }), msg: el("p", { id: "phase-msg", "aria-live": "polite" }), channel: el("dd"), buffered: el("dd", { id: "buffered-time" }), chat: el("dd", { id: "chat-connection" }), saved: el("dd"), activity: el("p", { class: "help capture-activity", id: "chat-activity", hidden: true }) };
    ui.meter = svgEl("svg", { class: "meter", viewBox: `0 0 ${METER_SAMPLES * 10} ${METER_HEIGHT}`, preserveAspectRatio: "none", "aria-hidden": "true" });
    ui.meterBox = el("div", { class: "console-meter", hidden: true }, ui.meter, ui.status.activity);

    ui.channel = el("input", { type: "text", id: "channel", placeholder: "username or twitch.tv/username", autocomplete: "off", spellcheck: "false", "aria-describedby": "capture-intro" });
    ui.ack = el("input", { type: "checkbox", id: "ack" });
    ui.ackRow = el("label", { class: "check", for: "ack" }, ui.ack, el("span", { text: "I have permission to record this channel, and I will follow Twitch's terms and the streamer's wishes." }));
    ui.startBtn = el("button", { class: "btn primary", type: "submit", text: "Start capture", "aria-describedby": "start-reason" });
    ui.startReason = el("p", { class: "help", id: "start-reason" });
    ui.intro = el("p", { class: "help", id: "capture-intro" });
    ui.bannerText = el("span");
    ui.bannerActions = el("span");
    ui.banner = el("div", { class: "license-line", id: "license-banner", hidden: true }, ui.bannerText, ui.bannerActions);
    ui.stopBtn = el("button", { class: "btn", type: "button", text: "Stop", onclick: () => guarded(async () => { snap = await hd.stop(); updateCapture(); }) });
    ui.saveBtn = el("button", { class: "btn primary", type: "button", text: "Save a test clip", title: "Ctrl+S", onclick: () => guarded(() => hd.saveHighlight()) });
    ui.openLatest = el("button", { class: "btn", type: "button", text: "Open clip", hidden: true });
    ui.clipProgress = el("p", { class: "help", role: "status", hidden: true });
    ui.missedBtn = el("button", { class: "btn", type: "button", text: "Mark missed moment", title: "Records this time for review. It does not save a clip.", onclick: () => guarded(() => hd.markMissed()) });
    const form = el("form", { class: "console-form", novalidate: true, onsubmit: (event) => { event.preventDefault(); onStart(); } },
      el("label", { for: "channel", text: "Twitch channel" }),
      ui.channel,
      ui.intro,
      ui.ackRow,
      el("div", { class: "row" }, ui.startBtn, ui.saveBtn, ui.stopBtn, ui.missedBtn, ui.openLatest),
      ui.clipProgress,
      ui.startReason);
    ui.channel.addEventListener("input", () => updateCapture());
    ui.ack.addEventListener("change", () => updateCapture());

    const console_ = el("div", { class: "card console" },
      el("div", { class: "console-head" }, el("h2", { class: "sr-only", text: "Status" }), ui.status.badge, ui.status.msg),
      form,
      ui.meterBox,
      el("dl", { class: "stats" },
        el("div", {}, el("dt", { text: "Channel" }), ui.status.channel),
        el("div", {}, el("dt", { text: "Video buffered" }), ui.status.buffered),
        el("div", {}, el("dt", { text: "Twitch chat" }), ui.status.chat),
        el("div", {}, el("dt", { text: "Highlights this session" }), ui.status.saved)));

    ui.recent = el("ul", { class: "clip-list", "aria-label": "Recent highlights" });
    ui.recentHead = el("h2", { id: "recent-head", text: "Recent highlights" });
    ui.side = el("aside", { class: "capture-side", "aria-labelledby": "recent-head" }, ui.recentHead, ui.recent);
    ui.sample = el("details", { class: "card sample-session" },
      el("summary", { text: "Try a sample session" }),
      el("p", { class: "help", text: "In this simulation, a burst of unique chatters triggers a vertical export." }),
      el("video", { controls: true, preload: "none", src: "../../site/media/sample-highlight.mp4", "aria-label": "Simulated vertical highlight" }),
      el("button", { class: "btn", type: "button", text: "Save sample MP4", onclick: () => guarded(async () => {
        if (await hd.exportSample()) notify("Sample MP4 saved.", "info", 6000);
      }) }),
      el("p", { class: "help", text: "When your channel goes live, start capture and choose Save a test clip once the video buffer is ready." }));

    const vod = buildVodExport();
    const head = el("div", { class: "page-head" }, el("h1", { id: "h-capture", text: "Capture" }));
    ui.monitorRows = el("ul", { "aria-label": "Missed moments" });
    ui.monitorEmpty = el("p", { class: "help", role: "status" });
    ui.monitorHealth = el("p", { class: "help" });
    ui.monitorSummary = el("summary", { text: "Capture monitor" });
    ui.monitor = hd.monitor && el("details", { class: "card", ontoggle: () => {
      if (ui.monitor.open) loadMissedMoments();
    } }, ui.monitorSummary, ui.monitorHealth, el("h2", { text: "Missed moments" }), ui.monitorEmpty, ui.monitorRows);
    const live = el("div", { id: "panel-live" }, console_, ui.monitor, ui.sample);
    const main = el("div", { class: "capture-main" }, live);
    if (vod) {
      ui.panels = { live, vod: el("div", { id: "panel-vod", role: "tabpanel", "aria-labelledby": "tab-vod", hidden: true }, vod) };
      live.setAttribute("role", "tabpanel");
      live.setAttribute("aria-labelledby", "tab-live");
      main.append(ui.panels.vod);
      ui.vodNote = el("span", { class: "tab-note", hidden: true });
      const tab = (name, label, note) => el("button", { class: "tab", type: "button", role: "tab", id: `tab-${name}`, "aria-controls": `panel-${name}`, "aria-selected": String(name === "live"), tabindex: name === "live" ? "0" : "-1", onclick: () => selectTab(name) }, label, note);
      ui.tabs = { live: tab("live", "Live stream"), vod: tab("vod", "VOD export", ui.vodNote) };
      head.append(el("div", { class: "tabs", role: "tablist", "aria-label": "Source", onkeydown: (event) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const name = event.key === "Home" ? "live" : event.key === "End" ? "vod" : ui.panels.vod.hidden ? "vod" : "live";
        selectTab(name);
        ui.tabs[name].focus();
      } }, ui.tabs.live, ui.tabs.vod));
    }
    root.replaceChildren(head, ui.banner, el("div", { class: "capture-grid" }, main, ui.side));
  }

  async function loadMissedMoments() {
    try {
      const events = await hd.monitor.missedMoments();
      ui.monitorRows.replaceChildren(...events.map(event => el("li", {
        text: [when(event.at), event.channel, Number.isFinite(event.mediaTime) ? `Stream time ${clock(event.mediaTime)}` : ""].filter(Boolean).join(" · ")
      })));
      ui.monitorEmpty.textContent = events.length ? "" : "No missed moments marked.";
    } catch {
      ui.monitorEmpty.textContent = "Could not load missed moments. Reopen Capture monitor to try again.";
    }
  }

  function showMissedMomentNotice(event) {
    notify(event.message, event.marked ? "info" : undefined);
    if (!event.marked || !ui.monitor) return;
    $("notice").append(" ", el("button", { class: "btn small", type: "button", text: "Review missed moments", onclick: () => {
      show("capture");
      if ($("page-capture").hidden || ui.vodDialog?.open) return;
      if (ui.tabs) selectTab("live");
      ui.monitor.open = true;
      ui.monitorSummary.focus();
    } }));
    if (ui.monitor.open) loadMissedMoments();
  }

  function selectTab(name) {
    for (const key of ["live", "vod"]) {
      const selected = key === name;
      ui.panels[key].hidden = !selected;
      ui.tabs[key].setAttribute("aria-selected", String(selected));
      ui.tabs[key].setAttribute("tabindex", selected ? "0" : "-1");
    }
  }

  function updateMeter(capture, sample) {
    const running = !["idle", "error"].includes(capture.phase);
    const channel = running ? capture.channel : "";
    if (!running || channel !== meter.channel) meter = { channel, at: null, history: [] };
    if (sample && capture.mediaTime !== meter.at) {
      meter.at = capture.mediaTime;
      meter.history = [...meter.history, sample.participants].slice(-METER_SAMPLES);
    }
    ui.meterBox.hidden = !sample;
    if (!sample) return;
    const threshold = sample.threshold > 0 ? sample.threshold : 0;
    const top = Math.max(1, threshold * 1.25, ...meter.history);
    const bars = meter.history.map((value, index) => {
      const height = Math.max(2, (value / top) * METER_HEIGHT);
      return svgEl("rect", { x: (METER_SAMPLES - meter.history.length + index) * 10 + 1, y: METER_HEIGHT - height, width: 7, height, class: threshold && value >= threshold ? "over" : "" });
    });
    if (threshold) {
      const y = METER_HEIGHT - (threshold / top) * METER_HEIGHT;
      bars.push(svgEl("line", { x1: 0, x2: METER_SAMPLES * 10, y1: y, y2: y }));
    }
    ui.meter.replaceChildren(...bars);
  }

  function buildVodExport() {
    if (!hd.vod) return null;
    const url = el("input", { id: "vod-url", type: "text", placeholder: "https://www.twitch.tv/videos/…", required: true });
    const start = el("input", { id: "vod-start", type: "text", placeholder: "0:24:37", required: true });
    const end = el("input", { id: "vod-end", type: "text", placeholder: "0:25:13", required: true });
    const mute = el("select", { id: "vod-mute" },
      ...[["off", "Off"], ["auto", "Automatic (English profanity)"], ["manual", "Select words from transcript"]]
        .map(([value, text]) => el("option", { value, text })));
    const captions = el("input", { type: "checkbox" });
    const mode = el("select", { id: "vod-mode", onchange: () => {
      const batch = mode.value === "moments";
      range.hidden = start.disabled = end.disabled = batch;
      countRow.hidden = !batch;
      top.disabled = !batch;
      ui.vodStart.textContent = batch ? "Find top moments" : "Export clip";
    } }, el("option", { value: "range", text: "Export time range" }), el("option", { value: "moments", text: "Find top moments" }));
    const top = el("input", { id: "vod-top", type: "number", min: "1", max: "10", step: "1", value: "3", required: true, disabled: true });
    const countRow = el("div", { hidden: true }, el("label", { for: "vod-top", text: "Number of clips" }), top);
    const range = el("div", { class: "vod-range" },
      el("div", {}, el("label", { for: "vod-start", text: "Start time" }), start),
      el("div", {}, el("label", { for: "vod-end", text: "End time" }), end));
    const cancel = () => guarded(() => hd.vod.stop());
    ui.vodStart = el("button", { class: "btn primary", type: "submit", text: "Export clip" });
    ui.vodFields = el("fieldset", { class: "vod-fields" },
      el("label", { for: "vod-url", text: "Twitch VOD link or ID" }), url,
      el("label", { for: "vod-mode", text: "Mode" }), mode, range, countRow,
      el("label", { for: "vod-mute", text: "Mute spoken words" }), mute,
      el("label", { class: "check" }, captions, "Burn in captions"),
      ui.vodStart);
    ui.vodStatus = el("p", { class: "help", role: "status", hidden: true });
    ui.vodError = el("p", { class: "help", role: "alert", hidden: true });
    ui.vodCancel = el("button", { class: "btn", type: "button", text: "Cancel export", hidden: true, onclick: cancel });
    ui.vodResults = el("ul", { "aria-label": "Earlier exports", hidden: true });
    ui.vodOpen = el("button", { class: "btn", type: "button", text: "Open exported clip", hidden: true,
      onclick: () => guarded(() => hd.clips.open(vodState.saved.id)) });
    ui.vodWords = el("div", { class: "vod-words", role: "group", "aria-label": "Transcript words" });
    const modalError = el("p", { class: "dialog-error", role: "alert" });
    const modalStatus = el("p", { class: "help dialog-status", role: "status" });
    const cancelSelection = () => runTranscriptAction("Cancelling export…", () => hd.vod.stop());
    const modalCancel = el("button", { class: "btn", type: "button", text: "Cancel export", onclick: cancelSelection });
    const modalExport = el("button", { class: "btn primary", type: "submit", text: "Export clip" });
    let activeAction = null;
    function setTranscriptBusy(message) {
      modalStatus.textContent = message;
      for (const button of [modalCancel, modalExport]) {
        button.setAttribute("aria-disabled", String(Boolean(message)));
        button.classList.toggle("is-disabled", Boolean(message));
      }
    }
    ui.resetVodDialog = () => {
      activeAction = null;
      setTranscriptBusy("");
      modalError.textContent = "";
    };
    async function runTranscriptAction(message, action) {
      if (activeAction || !vodState.pending || vodState.cancelling) return;
      const request = {};
      activeAction = request;
      modalError.textContent = "";
      setTranscriptBusy(message);
      try {
        await action();
      } catch (error) {
        if (activeAction === request) {
          modalError.textContent = String(error?.message || error).replace(/^Error invoking remote method '[^']*': (Error: )?/, "");
          modalError.scrollIntoView({ block: "nearest" });
        }
      } finally {
        if (activeAction === request) {
          activeAction = null;
          setTranscriptBusy("");
        }
      }
    }
    ui.vodDialog = el("dialog", { "aria-labelledby": "vod-words-title",
      oncancel: event => { event.preventDefault(); cancelSelection(); } },
      el("form", { onsubmit: event => {
        event.preventDefault();
        if (!vodState.pending) return;
        const indices = Array.from(ui.vodWords.querySelectorAll("input:checked"), input => Number(input.value));
        runTranscriptAction("Submitting word selection…", () => hd.vod.select(vodState.pending.requestId, indices));
      } },
      el("h2", { id: "vod-words-title", text: "Choose words to mute" }),
      ui.vodWords,
      modalError,
      modalStatus,
      el("div", { class: "row" }, modalCancel, modalExport)));
    ui.vodCard = el("div", { class: "card vod-export" }, el("h2", { text: "Export a Twitch VOD clip" }),
      el("form", { onsubmit: event => {
        event.preventDefault();
        guarded(() => hd.vod.start({ url: url.value, mode: mode.value, top: top.valueAsNumber, start: start.value, end: end.value, mute: mute.value, captions: captions.checked }));
      } }, ui.vodFields, ui.vodStatus, ui.vodError, el("div", { class: "row" }, ui.vodCancel, ui.vodOpen), ui.vodResults),
      ui.vodDialog);
    return ui.vodCard;
  }

  function updateVod(state) {
    if (!ui.vodDialog) return;
    const previousRequest = vodState.pending?.requestId;
    const focused = document.activeElement;
    vodState = state || { running: false };
    ui.vodFields.disabled = vodState.running;
    ui.vodCancel.hidden = !vodState.running;
    ui.vodCancel.disabled = Boolean(vodState.cancelling);
    ui.vodOpen.hidden = !vodState.saved;
    const earlier = (vodState.savedClips || []).slice(0, -1);
    ui.vodOpen.textContent = earlier.length ? "Open latest export" : "Open exported clip";
    while (ui.vodResults.childElementCount > earlier.length) ui.vodResults.lastElementChild.remove();
    for (const clip of earlier.slice(ui.vodResults.childElementCount)) {
      ui.vodResults.append(el("li", {}, el("button", { class: "btn small", type: "button",
        text: `Open ${clip.file}`, onclick: () => guarded(() => hd.clips.open(clip.id)) })));
    }
    ui.vodResults.hidden = !earlier.length;
    ui.vodStatus.textContent = vodState.status || "";
    ui.vodStatus.hidden = !vodState.status;
    ui.vodError.textContent = vodState.error || "";
    ui.vodError.hidden = !vodState.error;
    const pending = vodState.pending;
    // Shown on the tab so progress is not missed while the Live tab is open.
    ui.vodNote.textContent = pending ? "Choose words" : vodState.running ? "Exporting…" : vodState.error ? "Failed" : vodState.saved ? "Saved" : "";
    ui.vodNote.hidden = !ui.vodNote.textContent;
    if (pending && (!ui.vodDialog.open || pending.requestId !== previousRequest)) {
      if ($("page-capture").hidden) show("capture");
      selectTab("vod");
      ui.resetVodDialog();
      const words = document.createDocumentFragment();
      pending.words.forEach((word, index) => words.append(
        el("label", { class: "check" }, el("input", { type: "checkbox", value: index }),
          el("span", { text: `${word.start.toFixed(2)}s · ${word.text}` }))));
      ui.vodWords.replaceChildren(words);
      if (!ui.vodDialog.open) ui.vodDialog.showModal();
      else (ui.vodWords.querySelector("input") || ui.vodDialog.querySelector("button")).focus();
      return;
    }
    const closingDialog = !pending && ui.vodDialog.open;
    if (closingDialog) {
      ui.vodDialog.close();
      ui.resetVodDialog();
      ui.vodWords.replaceChildren();
    }
    const lostJobControl = focused === ui.vodCancel || focused === ui.vodOpen;
    if (closingDialog || (lostJobControl && (focused.hidden || focused.disabled))) {
      const focusTarget = [ui.vodOpen, ui.vodCancel, ui.vodStart].find(button => !button.hidden && !button.matches(":disabled"));
      (focusTarget || ui.tabs.vod).focus();
    }
  }

  async function onStart() {
    const input = ui.channel.value.trim();
    if (ui.startBtn.getAttribute("aria-disabled") === "true") {
      if (snap.license.valid && !StartGuide.channelProblem(input) && input && !snap.settings.permissionAcknowledged) ui.ack.focus();
      else ui.channel.focus();
      return;
    }
    await guarded(async () => {
      snap = await hd.start(input, { acknowledge: ui.ack.checked });
      updateCapture();
    });
  }

  function updateCapture() {
    const c = snap.capture;
    ui.status.badge.className = `badge ${c.phase}`;
    ui.status.badge.textContent = PHASE_LABEL[c.phase] || c.phase;
    const lastProblem = c.lastError && c.phase !== "error" ? ` Last problem: ${c.lastError}` : "";
    const message = c.message + lastProblem;
    if (ui.status.msg.textContent !== message) ui.status.msg.textContent = message;
    const health = [PHASE_LABEL[c.phase] || c.phase, message].filter(Boolean).join(" · ");
    if (ui.monitorHealth.textContent !== health) ui.monitorHealth.textContent = health;
    ui.status.channel.textContent = c.channel || "—";
    ui.status.buffered.textContent = c.phase === "idle" ? "—" : clock(c.mediaTime);
    ui.status.saved.textContent = String(c.clipsSaved);
    const running = !["idle", "error"].includes(c.phase);
    ui.status.chat.textContent = running ? (c.chatConnected ? "Connected" : "Connecting…") : "—";
    const sample = running && c.chatSample;
    ui.status.activity.hidden = !sample;
    updateMeter(c, sample);
    if (sample) {
      const threshold = sample.threshold > 0 ? ` · Spike threshold: ${Math.ceil(sample.threshold)} chatters` : " · Learning normal chat activity";
      ui.status.activity.textContent = `${sample.participants} unique chatters in the last ${sample.sampleMs / 1000} s${threshold}`;
    }
    ui.channel.disabled = running;
    ui.startBtn.hidden = running;
    ui.stopBtn.hidden = !running;
    ui.saveBtn.hidden = !running;
    ui.saveBtn.disabled = c.phase !== "watching" || c.clipPending;
    ui.sample.hidden = running;
    updateClipProgress();
    ui.missedBtn.hidden = !running;
    ui.missedBtn.disabled = c.phase !== "watching";
    ui.intro.textContent = StartGuide.captureIntro(c.phase);
    ui.intro.hidden = !ui.intro.textContent;
    ui.ackRow.hidden = snap.settings.permissionAcknowledged || running;
    const reason = running ? "" : StartGuide.startBlocker({ license: snap.license, channel: ui.channel.value, ackNeeded: !snap.settings.permissionAcknowledged, ack: ui.ack.checked });
    // aria-disabled keeps the button focusable, so the reason below it can be read.
    ui.startBtn.setAttribute("aria-disabled", reason ? "true" : "false");
    ui.startBtn.classList.toggle("is-disabled", Boolean(reason));
    ui.startReason.textContent = reason && ui.channel.value.trim() ? reason : (reason && !snap.license.valid ? reason : "");
    ui.startReason.hidden = !ui.startReason.textContent;
    const banner = StartGuide.licenseBanner(snap.license);
    ui.banner.hidden = !banner;
    if (banner) {
      ui.banner.className = `license-line ${banner.kind === "info" ? "info" : "error"}`;
      if (ui.bannerText.textContent !== banner.text) ui.bannerText.textContent = banner.text;
      const buttons = StartGuide.bannerButtons(snap.license);
      const actionsKey = JSON.stringify([buttons, snap.license.valid]);
      if (ui.bannerActions.dataset.actions !== actionsKey) {
        ui.bannerActions.replaceChildren(...buttons.flatMap(button => [" ", el("button", {
          class: button.action === "buy" && !snap.license.valid ? "btn small primary" : "btn small",
          type: "button",
          text: button.label,
          onclick: () => {
            if (button.action === "buy") return guarded(() => hd.license.buy());
            show("settings");
            $("license-key")?.focus();
          }
        })]));
        ui.bannerActions.dataset.actions = actionsKey;
      }
    }
  }

  function updateRecentClips() {
    renderClipRows(ui.recent, clipList.slice(0, 3), true, document.querySelector('.nav[data-page="capture"]'));
    ui.side.hidden = clipList.length === 0;
    updateClipProgress();
  }

  function updateClipProgress() {
    const capture = snap.capture;
    const latest = clipList.find((clip) => clip.available && clip.localPath === capture.lastClipPath);
    const message = StartGuide.clipProgress(capture, Boolean(latest));
    if (ui.clipProgress.textContent !== message) ui.clipProgress.textContent = message;
    ui.clipProgress.hidden = !message;
    ui.openLatest.hidden = !latest || capture.clipPending || capture.phase === "exporting";
    ui.openLatest.onclick = latest ? () => guarded(() => hd.clips.open(latest.id)) : null;
    ui.saveBtn.textContent = clipList.some((clip) => clip.reason === "Manual highlight")
      ? "Save highlight now" : "Save a test clip";
  }

  function thumbButton(clipId, direction) {
    const path = direction === "up"
      ? "M2 21h4V9H2v12zm20-11a2 2 0 0 0-2-2h-6.3l1-4.6v-.3c0-.4-.2-.8-.4-1.1L13.2 1 6.6 7.6C6.2 8 6 8.5 6 9v10a2 2 0 0 0 2 2h9a2 2 0 0 0 1.8-1.2l3-7c.1-.2.2-.5.2-.8v-2z"
      : "M22 3h-4v12h4V3zM2 14a2 2 0 0 0 2 2h6.3l-1 4.6v.3c0 .4.2.8.4 1.1l1.1 1L17.4 16c.4-.4.6-.9.6-1.4V5a2 2 0 0 0-2-2H7a2 2 0 0 0-1.8 1.2l-3 7c-.1.2-.2.5-.2.8v2z";
    const label = direction === "up" ? "Good highlight" : "Not a useful highlight";
    const button = el("button", { class: "thumb", type: "button", "aria-label": label, title: label, "aria-pressed": "false",
      onclick: () => guarded(async () => { await hd.clips.rate(clipId, direction); await loadClips(); }) });
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", path); svg.append(p); button.append(svg);
    return button;
  }

  function openTrim(clip, trigger) {
    const start = el("input", { type: "number", min: "0", step: "0.01", required: true, value: "0" });
    const end = el("input", { type: "number", min: "0.1", step: "0.01", required: true });
    const status = el("p", { role: "status" });
    const save = el("button", { class: "btn primary", type: "submit", text: "Save trimmed copy" });
    const modal = el("dialog", { "aria-labelledby": "trim-title" });
    const close = el("button", { class: "btn", type: "button", text: "Close", onclick: () => modal.close() });
    const form = el("form", { onsubmit: async (event) => {
      event.preventDefault();
      save.disabled = true;
      close.disabled = true;
      status.textContent = "Preparing MP4…";
      try {
        if (await hd.clips.trim(clip.id, start.valueAsNumber, end.valueAsNumber)) {
          modal.close();
          notify("Trimmed MP4 saved.", "info", 6000);
        } else status.textContent = "";
      } catch (error) {
        status.textContent = error.message.replace(/^Error invoking remote method '[^']*': (Error: )?/, "");
      } finally {
        save.disabled = false;
        close.disabled = false;
      }
    } }, el("h2", { id: "trim-title", text: "Trim highlight" }),
      el("label", {}, "Start (seconds)", start), el("label", {}, "End (seconds)", end),
      status, el("div", { class: "row" }, save, close));
    modal.append(form);
    modal.addEventListener("close", () => {
      modal.remove();
      if ((!trigger.isConnected || trigger.disabled) && document.activeElement === document.body && !$("page-clips").hidden) {
        ui.search.focus();
      }
    }, { once: true });
    modal.addEventListener("cancel", (event) => { if (save.disabled) event.preventDefault(); });
    document.body.append(modal);
    modal.showModal();
  }

  function createClipRow(id, compact) {
    const row = {
      title: el("div", { class: "clip-title" }),
      channel: el("span", { class: "clip-channel" }),
      date: el("span", { class: "clip-date" }),
      missing: el("span", { class: "badge clip-missing" }),
      cloud: el("button", { class: "btn small", type: "button", text: "Open cloud link", hidden: true, onclick: () => guarded(() => hd.clips.openCloud(id)) })
    };
    row.fileButtons = [
      el("button", { class: "btn small", type: "button", text: "Preview", "data-clip-preview": id, "aria-controls": "clip-preview", onclick: () => openPreview(row.clip) }),
      el("button", { class: "btn small", type: "button", text: "Open", onclick: () => guarded(() => hd.clips.open(id)) }),
      el("button", { class: "btn small", type: "button", text: "Show in folder", onclick: () => guarded(() => hd.clips.reveal(id)) })
    ];
    if (!compact) {
      row.fileButtons.push(el("button", { class: "btn small", type: "button", text: "Trim", onclick: (event) => openTrim(row.clip, event.currentTarget) }));
      row.up = thumbButton(id, "up");
      row.down = thumbButton(id, "down");
    }
    const node = el("li", { class: "clip", "data-clip-id": id },
      el("div", {}, row.title, el("div", { class: "clip-meta" }, row.channel, row.date, row.missing)),
      el("div", { class: "clip-actions" }, row.fileButtons, row.cloud, row.up, row.down));
    clipRows.set(node, row);
    return node;
  }

  function renderClipRows(list, items, compact, fallback) {
    const focused = document.activeElement;
    const focusedRow = list.contains(focused) ? focused.closest(".clip") : null;
    const existingRows = new Map(Array.from(list.children, node => [node.dataset.clipId, node]));
    let next = list.firstElementChild;

    for (const clip of items) {
      const id = String(clip.id);
      const node = existingRows.get(id) || createClipRow(id, compact);
      const row = clipRows.get(node);
      const previous = row.clip;
      row.clip = clip;
      if (!previous || previous.reason !== clip.reason) row.title.textContent = clip.reason || "Highlight";
      if (!previous || previous.channel !== clip.channel) {
        row.channel.textContent = clip.channel || "";
        row.channel.hidden = !clip.channel;
      }
      if (!previous || previous.createdAt !== clip.createdAt) row.date.textContent = when(clip.createdAt);
      if (!previous || previous.available !== clip.available) {
        for (const button of row.fileButtons) button.disabled = !clip.available;
      }
      if (!previous || previous.available !== clip.available || previous.status !== clip.status || previous.webLink !== clip.webLink) {
        const badge = clip.status === "queued" ? "Upload queued"
          : clip.status === "uploaded" || clip.webLink ? "Uploaded"
          : clip.available ? "" : "File missing";
        row.missing.textContent = badge;
        row.missing.hidden = !badge;
        row.missing.classList.toggle("error", badge === "File missing");
        row.cloud.hidden = !clip.webLink || !hd.clips.openCloud;
      }
      if (!compact && (!previous || previous.rating !== clip.rating)) {
        row.up.setAttribute("aria-pressed", String(clip.rating === "up"));
        row.down.setAttribute("aria-pressed", String(clip.rating === "down"));
      }
      existingRows.delete(id);
      if (node !== next) {
        // Keep a focused control in place even when its clip changes position.
        if (node.parentNode === list && list.moveBefore) list.moveBefore(node, next);
        else list.insertBefore(node, next);
      }
      next = node.nextElementSibling;
    }
    for (const node of existingRows.values()) node.remove();

    if (focusedRow && (document.activeElement !== focused || focused.disabled || focused.hidden)) {
      if (list.contains(focused) && !focused.disabled && !focused.hidden) focused.focus({ preventScroll: true });
      else {
        const available = list.contains(focusedRow) ? focusedRow.querySelector("button:enabled:not([hidden])") : null;
        (available || fallback).focus();
      }
    }
  }

  function closePreview({ restoreFocus = false } = {}) {
    if (previewId === null) return;
    const id = previewId;
    previewId = null;
    ui.preview.hidden = true;
    ui.previewVideo.removeAttribute("src");
    ui.previewVideo.load();
    if (restoreFocus) {
      const button = Array.from(ui.clipList.querySelectorAll("[data-clip-preview]")).find((item) => item.dataset.clipPreview === id);
      (button && !button.disabled ? button : ui.search).focus();
    }
  }

  async function openPreview(clip) {
    if ($("page-clips").hidden) show("clips");
    closePreview();
    previewId = String(clip.id);
    ui.preview.hidden = false;
    ui.previewTitle.textContent = clip.reason || "Highlight";
    ui.previewVideo.hidden = true;
    ui.previewStatus.textContent = "Loading preview…";
    ui.previewTitle.focus();
    const requestId = previewId;
    const video = ui.previewVideo;
    // Each request gets a new element so old media events cannot update a newer preview.
    const player = video.cloneNode();
    ui.previewVideo = player;
    video.replaceWith(player);
    player.addEventListener("loadedmetadata", () => {
      if (previewId !== requestId || ui.previewVideo !== player) return;
      player.hidden = false;
      ui.previewStatus.textContent = Number.isFinite(player.duration) ? `${clock(player.duration)}` : "";
    });
    player.addEventListener("error", () => {
      if (previewId === requestId && ui.previewVideo === player) previewFailed();
    });
    try {
      const src = await hd.clips.preview(clip.id);
      if (ui.previewVideo !== player || previewId !== requestId) return;
      player.src = src;
    } catch {
      if (ui.previewVideo === player && previewId === requestId) {
        ui.previewStatus.textContent = "This clip file is unavailable. It may have been moved or deleted.";
      }
    }
  }

  function previewFailed() {
    ui.previewVideo.hidden = true;
    ui.previewStatus.textContent = "Couldn’t play this clip here. Try Open to play it in your video player.";
  }

  function buildClips() {
    ui.search = el("input", { type: "search", id: "clip-search", placeholder: "Search by channel or reason", "aria-label": "Search clips", oninput: (e) => { clipQuery = e.target.value; updateClips(); } });
    ui.clipList = el("ul", { class: "clip-list", "aria-label": "Clips" });
    ui.clipEmpty = el("div", { class: "card empty" });
    ui.previewTitle = el("h2", { id: "clip-preview-title", tabindex: "-1" });
    ui.previewStatus = el("p", { class: "help", role: "status" });
    ui.previewVideo = el("video", { controls: true, playsinline: true, preload: "metadata", "aria-labelledby": "clip-preview-title" });
    ui.preview = el("section", { class: "card clip-preview", id: "clip-preview", "aria-labelledby": "clip-preview-title", hidden: true },
      el("div", { class: "row" }, ui.previewTitle,
        el("button", { class: "btn small", type: "button", text: "Close preview", onclick: () => closePreview({ restoreFocus: true }) })),
      ui.previewStatus, ui.previewVideo);
    $("page-clips").replaceChildren(el("h1", { id: "h-clips", text: "Clips" }),
      el("div", { class: "toolbar" }, ui.search, el("button", { class: "btn", type: "button", text: "Open clip folder", onclick: () => guarded(() => hd.openClipFolder()) })),
      ui.preview, ui.clipList, ui.clipEmpty);
  }

  function updateClips() {
    const q = clipQuery.trim().toLowerCase();
    const items = q ? clipList.filter((c) => `${c.channel} ${c.reason}`.toLowerCase().includes(q)) : clipList;
    renderClipRows(ui.clipList, items, false, ui.search);
    ui.clipList.hidden = items.length === 0;
    const emptyState = items.length ? "" : clipList.length ? "filtered" : "empty";
    if (ui.clipEmpty.dataset.state === emptyState) return;
    if (ui.clipEmpty.contains(document.activeElement)) ui.search.focus();
    ui.clipEmpty.dataset.state = emptyState;
    ui.clipEmpty.hidden = !emptyState;
    if (emptyState === "empty") {
      ui.clipEmpty.replaceChildren(el("h2", { text: "No clips yet" }), el("p", { class: "muted", text: "Start a capture. Highlights appear here as soon as they are saved." }),
        el("button", { class: "btn primary", type: "button", text: "Go to Capture", onclick: () => show("capture") }));
    } else if (emptyState === "filtered") {
      ui.clipEmpty.replaceChildren(el("h2", { text: "No clips match your search" }),
        el("button", { class: "btn", type: "button", text: "Clear search", onclick: () => { ui.search.value = ""; clipQuery = ""; updateClips(); } }));
    }
  }

  function buildSettings() {
    ui.licenseBadge = el("span");
    ui.licenseMessage = el("p");
    ui.licenseActions = el("div");
    ui.licenseCard = group("License", [ui.licenseBadge], ui.licenseMessage, ui.licenseActions);
    ui.licenseCard.id = "license-card";
    ui.launch = el("input", { type: "checkbox", id: "launch", onchange: () => guarded(async () => { await hd.settings.set({ launchAtLogin: ui.launch.checked }); await refresh(); }) });
    ui.layout = el("select", { id: "export-layout", onchange: () => guarded(async () => {
      try { await hd.settings.set({ exportLayout: ui.layout.value }); } finally { await refresh(); }
    }) },
      el("option", { value: "blur", text: "Full frame over blur" }),
      el("option", { value: "crop", text: "Fill vertical frame (center crop)" }),
      el("option", { value: "split", text: "Gameplay and facecam" }));
    ui.folder = el("dd");
    ui.resetFolder = el("button", { class: "btn", type: "button", text: "Reset to default", disabled: true, onclick: () => guarded(async () => {
      await hd.settings.resetOutput();
      if (document.activeElement === ui.resetFolder) chooseFolder.focus();
      await refresh();
    }) });
    const chooseFolder = hd.settings.chooseOutput && el("button", { class: "btn", type: "button", text: "Choose folder", onclick: () => guarded(async () => {
      await hd.settings.chooseOutput();
      await refresh();
    }) });
    ui.about = el("dl", { class: "kv" });
    ui.updText = el("p", { id: "update-status", role: "status" });
    ui.updBtn = el("button", { class: "btn", type: "button", id: "update-btn", onclick: () => guarded(async () => {
      if (upd.status === "ready") {
        const phase = snap && snap.capture && snap.capture.phase;
        if (phase && phase !== "idle" && !window.confirm("ClipSpike is capturing right now. Restarting will stop the capture. Restart and update anyway?")) return;
        await hd.update.install();
      } else await hd.update.check();
    }) });
    const updates = group("Updates", [], ui.updText, el("div", { class: "row" }, ui.updBtn));
    updates.id = "update-card";
    $("page-settings").replaceChildren(el("h1", { id: "h-settings", text: "Settings" }), ui.licenseCard,
      group("General", [],
        el("label", { class: "check", for: "launch" }, ui.launch, el("span", { text: "Start ClipSpike when I sign in to Windows" })),
        el("dl", { class: "kv" }, el("dt", { text: "Clip folder" }), ui.folder),
        el("div", { class: "row" }, el("button", { class: "btn", type: "button", text: "Open clip folder", onclick: () => guarded(() => hd.openClipFolder()) }), chooseFolder, chooseFolder && ui.resetFolder),
        chooseFolder && el("p", { class: "help", text: "Folder changes apply to new captures and VOD exports." })),
      group("Vertical export", [],
        el("label", { for: "export-layout", text: "Layout" }), ui.layout,
        el("p", { class: "help", text: "The gameplay and facecam preset uses your configured camera crop, or the lower-left corner by default. Layout changes apply to the next capture." })),
      updates,
      group("Feedback", [],
        el("p", { class: "help", text: "Found a problem or have an idea? This opens an email to us." }),
        el("div", { class: "row" }, el("button", { class: "btn", type: "button", id: "feedback-btn", text: "Send feedback…", onclick: () => guarded(() => hd.sendFeedback()) }))),
      group("About", [], ui.about));
  }

  // One settings group: its name on the left, its controls on the right.
  function group(title, extras, ...body) {
    return el("div", { class: "card group" },
      el("div", { class: "group-title" }, el("h2", { text: title }), extras),
      el("div", { class: "group-body" }, body));
  }

  // When an update finishes downloading, say so once and mark Settings, so people need not look for it.
  function announceUpdate() {
    const ready = upd.status === "ready";
    const updateLabel = $("settings-update");
    const settingsNav = updateLabel.closest("button");
    updateLabel.hidden = !ready;
    if (ready) settingsNav.setAttribute("title", `Version ${upd.version} is ready to install`); else settingsNav.removeAttribute("title");
    if (ready && announcedUpdate !== upd.version) {
      announcedUpdate = upd.version;
      if (!$("page-settings").hidden) return;
      notify(`Version ${upd.version} is ready. Open Settings to restart and update.`, "info");
    }
  }

  // Updates are checked at launch and download in the background; this card shows where that stands
  // and lets people check now or restart into a downloaded version.
  function updateUpdates() {
    const { status, version, percent, error } = upd;
    const label = {
      disabled: "Automatic updates are not available in this build.",
      idle: "ClipSpike checks for updates when it starts.",
      checking: "Checking for updates…",
      downloading: `Downloading version ${version}${Number.isFinite(percent) ? ` (${percent}%)` : ""}…`,
      ready: `Version ${version} is ready. Restart ClipSpike to finish updating.`,
      "up-to-date": `You have the latest version${snap && snap.version ? ` (${snap.version})` : ""}.`,
      error: `Could not check for updates${error ? `: ${error}` : "."}`
    }[status] || "";
    ui.updText.textContent = label;
    ui.updBtn.hidden = status === "disabled";
    ui.updBtn.disabled = status === "checking" || status === "downloading";
    ui.updBtn.classList.toggle("primary", status === "ready");
    announceUpdate();
    ui.updBtn.textContent = status === "ready" ? "Restart to update" : status === "error" ? "Try again" : "Check for updates";
  }

  function updateSettings() {
    const lic = snap.license;
    ui.licenseBadge.className = `badge ${lic.mode === "expired" ? "expired" : lic.valid && lic.mode !== "rejected" ? "ok" : "error"}`;
    ui.licenseBadge.textContent = { development: "Development build", trial: "Trial", licensed: "Licensed", "licensed-unverified": "License check needed", expired: "Expired", rejected: "License rejected" }[lic.mode] || lic.mode;
    ui.licenseMessage.textContent = lic.message;
    const canManage = lic.required && lic.hasKey;
    const canEnter = lic.required && (!lic.hasKey || (lic.mode === "rejected" && !lic.keyUnreadable));
    const buyLabel = canEnter && !lic.hasKey && lic.checkoutUrl ? StartGuide.buyLabel(lic) : "";
    const actionsKey = JSON.stringify([Boolean(canManage), Boolean(canEnter), buyLabel]);
    if (ui.licenseActions.dataset.actions !== actionsKey) {
      const rows = [];
      if (canManage) {
        rows.push(el("div", { class: "row" },
          el("button", { class: "btn", type: "button", text: "Check now", onclick: () => guarded(async () => { await hd.license.validate(); await refresh(); }) }),
          el("button", { class: "btn danger", type: "button", text: "Remove from this PC", onclick: () => { if (!window.confirm("Remove the license from this PC? You can activate it again later with your key.")) return; guarded(async () => { await hd.license.deactivate(); await refresh(); }); } })));
      }
      if (canEnter) {
        const keyInput = $("license-key") || el("input", { type: "text", id: "license-key", placeholder: "Paste your license key", autocomplete: "off", spellcheck: "false" });
        rows.push(el("label", { for: "license-key", text: lic.hasKey ? "Replacement license key" : "License key" }), keyInput,
          el("p", { class: "muted", text: "The license key arrives by email. Paste it here." }),
          el("div", { class: "row", style: false },
            el("button", { class: "btn primary", type: "button", text: lic.hasKey ? "Activate replacement" : "Activate", onclick: () => guarded(async () => { await hd.license.activate(keyInput.value); keyInput.value = ""; await refresh(); }) }),
            buyLabel && el("button", { class: "btn", type: "button", text: buyLabel, onclick: () => guarded(() => hd.license.buy()) })));
      }
      const focused = document.activeElement;
      ui.licenseActions.replaceChildren(...rows);
      if (focused?.id === "license-key" && focused.isConnected) focused.focus();
      ui.licenseActions.dataset.actions = actionsKey;
    }
    // The key is saved but could not be read just now: look again shortly instead of showing a trial.
    if (lic.keyUnreadable && !licenseRetry) licenseRetry = setTimeout(() => { licenseRetry = null; refresh().catch(() => {}); }, 20000);
    ui.layout.value = snap.settings.exportLayout || "blur";
    ui.launch.checked = snap.settings.launchAtLogin;
    ui.folder.textContent = snap.settings.outputFolder || "";
    ui.resetFolder.disabled = !snap.settings.customOutputFolder;
    const v = snap.versions || {};
    ui.about.replaceChildren(
      ...[["Version", snap.version], ["Electron", v.electron], ["Node", v.node]].filter(([, x]) => x).flatMap(([k, x]) => [el("dt", { text: k }), el("dd", { text: x })]));
    const licenseShort = { trial: `Trial · ${lic.daysLeft}d`, licensed: "Licensed", "licensed-unverified": "License check needed", expired: lic.hasKey ? "License check needed" : "Trial ended", rejected: lic.valid ? `Trial · ${lic.daysLeft}d` : "License rejected", development: "Development" }[lic.mode];
    $("sidebar-foot").textContent = [snap.version ? `v${snap.version}` : "", lic.required ? licenseShort : ""].filter(Boolean).join(" · ");
  }

  // ---- shell -------------------------------------------------------------

  function show(page) {
    if (ui.vodDialog?.open && page !== "capture") return;
    if (page !== "clips") closePreview();
    for (const name of PAGES) {
      $(`page-${name}`).hidden = name !== page;
      const button = document.querySelector(`.nav[data-page="${name}"]`);
      if (name === page) button.setAttribute("aria-current", "page"); else button.removeAttribute("aria-current");
    }
    if (page === "clips") loadClips();
    document.title = `${page[0].toUpperCase()}${page.slice(1)} — ClipSpike`;
  }

  async function refresh() {
    snap = await hd.getState();
    updateVod(snap.vod);
    upd = (await hd.update.state()) || upd;
    updateCapture();
    updateSettings();
    updateUpdates();
  }

  async function loadClips() {
    clipList = await hd.clips.list();
    updateRecentClips();
    updateClips();
  }

  async function boot() {
    if (!window.hd && new URLSearchParams(location.search).has("stub")) {
      await new Promise((resolve, reject) => { const s = document.createElement("script"); s.src = "../dev/stub-bridge.js"; s.onload = resolve; s.onerror = reject; document.head.append(s); });
    }
    hd = window.hd;
    if (!hd) { document.body.textContent = "The app bridge is missing. Please reinstall ClipSpike."; return; }
    buildCapture(); buildClips(); buildSettings();
    for (const button of document.querySelectorAll(".nav")) button.addEventListener("click", () => show(button.dataset.page));
    hd.on("capture", (capture) => { if (snap) { snap = { ...snap, capture }; updateCapture(); } });
    hd.on("clips", () => loadClips());
    hd.on("vod", updateVod);
    hd.on("missed-moment", showMissedMomentNotice);
    hd.on("navigate", (page) => { if (PAGES.includes(page)) show(page); });
    hd.on("notice", (message) => (message && typeof message === "object" ? notify(message.message, message.kind, message.clearAfterMs) : notify(message)));
    hd.on("update", (state) => { upd = state; updateUpdates(); });
    await refresh();
    await loadClips();
    show(new URLSearchParams(location.search).get("page") || "capture");
    window.__hdReady = true;
  }
  boot().catch((error) => { document.body.textContent = `ClipSpike could not start: ${error.message}`; });
})();
