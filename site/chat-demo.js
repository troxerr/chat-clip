document.querySelectorAll("[data-chat-demo]").forEach((demo) => {
  const bars = demo.querySelector("[data-bars]");
  const status = demo.querySelector("[data-demo-status]");
  const progress = demo.querySelector("progress");
  const preview = demo.querySelector("video");
  const placeholder = demo.querySelector("[data-preview-placeholder]");
  const controls = demo.querySelector("[data-demo-controls]");
  const buttons = controls.querySelectorAll("button");
  const threshold = 24;
  const chartMax = 40;
  const history = [8, 11, 9, 13, 7, 11, 15, 10, 12, 8, 10, 9];
  const tails = { spike: [30, 21, 14], raid: [18, 14, 10] };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const slots = history.length + 1 + 3;
  let timer;
  let frame;

  demo.querySelector(".thr").style.bottom = `${threshold / chartMax * 100}%`;

  // Fixed bar elements: only height/class change, so the chart animates through CSS transitions and never reflows.
  const cells = Array.from({ length: slots }, () => bars.appendChild(document.createElement("span")));

  function paint(values, trigger = -1) {
    cells.forEach((cell, index) => {
      const value = values[index] ?? 0;
      cell.style.height = `${Math.min(100, value / chartMax * 100)}%`;
      cell.className = index === trigger ? "trig" : trigger >= 0 && index > trigger ? "clip" : "";
      cell.classList.toggle("over", value >= threshold);
    });
  }

  function setBusy(busy) {
    for (const button of buttons) button.setAttribute("aria-disabled", String(busy));
  }

  function finish(failed) {
    clearInterval(timer);
    timer = undefined;
    setBusy(false);
    preview.hidden = failed;
    placeholder.hidden = !failed;
    if (failed) placeholder.textContent = "Sample preview unavailable";
    status.textContent = failed
      ? "The capture simulation finished, but the sample video could not load."
      : "30-second capture complete. Play the 9:16 sample preview.";
  }

  function scrubPreview(seconds) {
    if (!Number.isFinite(preview.duration) || preview.duration <= 0) return;
    preview.currentTime = Math.min(preview.duration - 0.05, seconds / 30 * preview.duration);
  }

  function run(kind) {
    if (timer !== undefined) return;
    const isRaid = kind === "raid";
    const count = isRaid ? 16 : 36;
    const trigger = history.length;
    const values = [...history, count];
    const tail = tails[kind];
    const startedAt = performance.now();
    const total = reduceMotion.matches ? 0.6 : 15;

    setBusy(true);
    preview.pause();
    preview.hidden = false;
    placeholder.hidden = true;
    status.textContent = isRaid
      ? `Raid incoming: it triggers a clip on its own, even at ${count} chatters. Capturing 15 more seconds.`
      : `${count} unique chatters crossed the ${threshold}-chatter threshold. Capturing 15 more seconds.`;
    progress.value = 15;
    scrubPreview(15);
    paint(values, trigger);

    timer = setInterval(() => {
      const elapsed = Math.min(total, (performance.now() - startedAt) / 1000);
      const fraction = elapsed / total;
      progress.value = 15 + fraction * 15;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => scrubPreview(15 + fraction * 15));
      const windows = Math.min(3, Math.floor(fraction * 3));
      if (values.length !== trigger + 1 + windows) {
        values.push(...tail.slice(values.length - trigger - 1, windows));
        paint(values, trigger);
      }
      if (fraction >= 1) finish(false);
    }, 100);
  }

  preview.addEventListener("error", () => { if (timer !== undefined || !preview.hidden) finish(true); });
  preview.addEventListener("loadedmetadata", () => scrubPreview(0));
  preview.src = "/media/sample-highlight.mp4";
  preview.hidden = true;
  for (const button of buttons) {
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") !== "true") run(button.dataset.trigger);
    });
  }
  paint(history);
});
