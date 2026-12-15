import { samples } from './samples.js';

const select = id => document.getElementById(id);
const form = select('scan');
const input = select('vod');
const results = select('results');
const canvas = select('timeline');
const submit = form.querySelector('[type=submit]');
const cancel = select('cancel');
const windowPicker = select('scan-window');
const windowInput = select('scan-start');
const windowNote = select('scan-window-note');
const fiveHours = 5 * 3600;
const api = new URL('/api/vod', ['localhost', '127.0.0.1'].includes(location.hostname)
  ? location.origin : 'https://api.clipspike.com');
const track = (event, props) => window.clipSpikeTrack?.(event, props);
let active;
let pending;
let windowChoice;

function showStatus(message, error = false) {
  const status = select('status');
  delete status.dataset.ranking;
  status.textContent = message;
  status.toggleAttribute('data-error', error);
}

function timestamp(seconds, twitch = false, forceHours = false) {
  seconds = Math.floor(seconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const pad = value => String(value).padStart(2, '0');
  if (twitch) return `${hours}h${minutes}m${remainder}s`;
  return hours || forceHours ? `${hours}:${pad(minutes)}:${pad(remainder)}` : `${minutes}:${pad(remainder)}`;
}

function twitchLink(id, seconds) {
  return `https://www.twitch.tv/videos/${id}?t=${timestamp(seconds, true)}`;
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function draw() {
  if (!active || results.hidden) return;
  const { buckets, spikes, bucketSeconds } = active;
  const start = active.scanStart ?? 0;
  const duration = (active.scanEnd ?? active.duration) - start;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const theme = getComputedStyle(canvas);
  const color = name => theme.getPropertyValue(name).trim();
  const max = Math.max(1, ...buckets);
  const y = count => height - 10 - count / max * (height - 20);
  const x = index => Math.min(1, (index + .5) * bucketSeconds / duration) * width;
  ctx.scale(ratio, ratio);
  ctx.strokeStyle = color('--line');
  for (const fraction of [.25, .5, .75, 1]) {
    ctx.beginPath();
    ctx.moveTo(0, y(max * fraction));
    ctx.lineTo(width, y(max * fraction));
    ctx.stroke();
  }
  const fill = ctx.createLinearGradient(0, 0, 0, height);
  fill.addColorStop(0, color('--accent-fill') + '88');
  fill.addColorStop(1, color('--accent-fill') + '12');
  function plot() {
    ctx.beginPath();
    ctx.moveTo(0, y(buckets[0]));
    buckets.forEach((count, index) => ctx.lineTo(x(index), y(count)));
    ctx.lineTo(width, y(buckets.at(-1)));
  }
  plot();
  ctx.lineTo(width, height);
  ctx.lineTo(0, height);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  plot();
  ctx.strokeStyle = color('--accent');
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.fillStyle = color('--cyan');
  for (const spike of spikes) {
    const index = Math.floor(((spike.chatSeconds ?? spike.seconds) - start) / bucketSeconds);
    ctx.beginPath();
    ctx.arc(x(index), y(buckets[index]), 4.5, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function updateUrl(key, value, start) {
  const url = new URL(location.href);
  url.search = '';
  if (value) url.searchParams.set(key, value);
  if (start !== undefined) url.searchParams.set('start', start);
  if (url.href !== location.href) history.pushState(null, '', url);
}

function paceLabel(spike) {
  return spike.chattersPerMinute === undefined
    ? `${spike.messagesPerMinute} msgs/min`
    : `${spike.chattersPerMinute} chatters/min · ${spike.score}σ above baseline`;
}

async function copyText(data, text, success) {
  const status = select('copy-status');
  try {
    await navigator.clipboard.writeText(text);
    if (active === data) status.textContent = success;
  } catch {
    if (active !== data) return;
    const fallback = element('textarea', '');
    fallback.value = text;
    fallback.readOnly = true;
    fallback.setAttribute('aria-label', 'Text to copy');
    status.textContent = 'Select and copy this text.';
    status.append(fallback);
    fallback.select();
  }
}

function trimControls(data, spike, index) {
  const controls = element('fieldset', '', 'checker-trim');
  controls.append(element('legend', 'Clip range in seconds'));
  const lower = data.scanStart ?? 0;
  const upper = data.scanEnd ?? data.duration;
  const endpoints = [
    ['Start', Math.floor(spike.start ?? Math.max(lower, spike.seconds - 20))],
    ['End', Math.ceil(spike.end ?? Math.min(upper, spike.seconds + 15))]
  ];
  const inputs = endpoints.map(([name, value]) => {
    const label = element('label', name);
    const field = document.createElement('input');
    field.type = 'number';
    field.min = String(lower);
    field.max = String(upper);
    field.step = '1';
    field.required = true;
    field.value = value;
    label.append(field);
    controls.append(label);
    return field;
  });
  const muteLabel = element('label', 'Mute spoken words');
  const mute = element('select');
  for (const [value, label] of [['off', 'Off'], ['auto', 'Automatic (English profanity)'], ['manual', 'Manual (choose in terminal)']]) {
    const option = element('option', label);
    option.value = value;
    mute.append(option);
  }
  muteLabel.append(mute);
  controls.append(muteLabel);
  const copy = element('button', 'Copy export command');
  copy.type = 'button';
  copy.setAttribute('aria-label', `Copy export command for spike ${index + 1}`);
  const note = element('small', '');
  function updateRange() {
    const [start, end] = inputs.map(field => field.valueAsNumber);
    const valid = inputs.every(field => field.validity.valid) && end > start;
    copy.disabled = !valid;
    note.textContent = valid ? `${timestamp(start)}–${timestamp(end)} · ${end - start}s` : 'Enter a valid start and end inside the replay.';
  }
  inputs.forEach(field => field.addEventListener('input', updateRange));
  updateRange();
  copy.addEventListener('click', () => {
    const [start, end] = inputs.map(field => field.valueAsNumber);
    track('vod_clip_command_copy');
    copyText(data, `npm run vod -- https://www.twitch.tv/videos/${data.vodId} --clip-range --start ${start} --end ${end}${mute.value === 'off' ? '' : ` --mute ${mute.value}`}`,
      `Export command for spike ${index + 1} copied.`);
  });
  controls.append(note, copy);
  return controls;
}

function renderReview(data) {
  const reviewNote = select('ai-review-note');
  reviewNote.hidden = !data.aiReviewNote;
  reviewNote.textContent = data.aiReviewNote ? `AI review note (based on chat activity) · ${data.aiReviewNote}` : '';
  const { slug, start, end } = data.aiSuggestion ?? {};
  const hasSuggestion = Boolean(data.vodId && typeof slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(slug) &&
    Number.isFinite(start) && start >= 0 && Number.isFinite(end) && end > start);
  select('ai-suggestion').hidden = !hasSuggestion;
  select('ai-suggestion-range').textContent = hasSuggestion ? `${timestamp(start)}–${timestamp(end)} in the VOD` : '';
  const suggestionLink = select('ai-suggestion-link');
  if (hasSuggestion) suggestionLink.href = `https://clips.twitch.tv/${slug}`;
  else suggestionLink.removeAttribute('href');
}

const viewerBeta = select('viewer-beta');
const viewerPreference = 'clipspike.viewer-beta';
const ratingKey = slug => 'clipspike.viewer-rating.' + slug;
const sessionRatings = new Map();
try { viewerBeta.checked = localStorage.getItem(viewerPreference) === '1'; } catch {}
viewerBeta.addEventListener('change', () => {
  try { localStorage.setItem(viewerPreference, viewerBeta.checked ? '1' : '0'); } catch {}
});

function renderViewer(data) {
  const clip = data.viewerSuggestion;
  const valid = Boolean(data.vodId && typeof clip?.slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(clip.slug) &&
    Number.isFinite(clip.start) && Number.isFinite(clip.end) && clip.start >= 0 && clip.end > clip.start);
  const message = {
    'not-found': 'No extra viewer clip was found in this replay range.',
    'unavailable': 'Viewer nominations are temporarily unavailable.',
    'insufficient-spikes': 'The viewer beta needs three chat spikes before it suggests an extra clip.'
  }[data.viewerStatus];
  const status = select('viewer-status');
  status.hidden = !message;
  status.textContent = message ?? '';
  select('viewer-suggestion').hidden = !valid;
  const link = select('viewer-link');
  if (!valid) {
    link.removeAttribute('href');
    return;
  }
  link.href = 'https://clips.twitch.tv/' + clip.slug;
  select('viewer-title').textContent = clip.title ?? '';
  select('viewer-range').textContent = timestamp(clip.start) + '–' + timestamp(clip.end) + ' in the VOD';
  let rating = sessionRatings.get(clip.slug);
  try { rating ??= localStorage.getItem(ratingKey(clip.slug)); } catch {}
  select('viewer-keep').setAttribute('aria-pressed', rating === 'keep');
  select('viewer-skip').setAttribute('aria-pressed', rating === 'skip');
  select('viewer-rating').textContent = rating === 'keep' ? 'Marked Keep' : rating === 'skip' ? 'Marked Skip' : 'Ratings stay in this browser.';
}

for (const rating of ['keep', 'skip']) {
  select('viewer-' + rating).addEventListener('click', () => {
    const clip = active?.viewerSuggestion;
    if (!clip) return;
    sessionRatings.set(clip.slug, rating);
    try { localStorage.setItem(ratingKey(clip.slug), rating); } catch {}
    renderViewer(active);
  });
}

function render(data, moveFocus) {
  active = data;
  renderViewer(data);
  select('vod-title').textContent = data.title || `Twitch VOD ${data.vodId}`;
  const metric = data.metric === 'chatters' ? 'Unique chatters' : 'Messages';
  select('chart-description').textContent = `${data.vodId ? '' : 'Simulated chat replay · '}${metric} per ${data.bucketSeconds} seconds`;
  select('coverage').hidden = !data.incomplete;
  select('coverage').textContent = data.incomplete ? 'Twitch capped some dense chat pages. Spike counts may be incomplete.' : '';
  renderReview(data);
  select('axis-start').textContent = timestamp(data.scanStart ?? 0);
  select('duration').textContent = timestamp(data.scanEnd ?? data.duration);
  select('copy-status').textContent = '';
  select('copy').hidden = !data.spikes.length;
  select('share-card').hidden = !data.spikes.length || !data.vodId;
  select('spikes').replaceChildren(...data.spikes.map((spike, index) => {
    const card = element('article', '', 'checker-card');
    const time = element('h3', '');
    if (data.vodId) {
      const link = element('a', timestamp(spike.seconds));
      link.href = twitchLink(data.vodId, spike.seconds);
      time.append(link);
    } else {
      time.textContent = timestamp(spike.seconds);
    }
    const words = element('p', '', 'checker-keywords');
    words.append(...spike.keywords.map(word => element('span', word)));
    if (!spike.keywords.length) words.textContent = 'No repeated terms';
    card.append(element('p', `Spike #${index + 1}`), time,
      element('p', paceLabel(spike), 'checker-badge'), words);
    if (data.vodId) card.append(trimControls(data, spike, index));
    return card;
  }));
  if (!data.spikes.length) select('spikes').append(element('p', 'No distinct chat surges stood out in this replay.'));
  select('upgrade').hidden = data.totalSpikes <= 3;
  select('upgrade-title').textContent = `Found ${data.totalSpikes} total spikes in this scan.`;
  select('locked').replaceChildren(...Array.from({ length: Math.max(0, Math.min(10, data.totalSpikes) - 3) }, (_, index) =>
    element('div', `Spike #${index + 4} · Locked`, 'checker-card')));
  results.hidden = false;
  draw();
  if (moveFocus) select('vod-title').focus();
}

function setPending(controller) {
  pending = controller;
  submit.disabled = Boolean(controller);
  viewerBeta.disabled = Boolean(controller);
  cancel.hidden = !controller;
}

function clearWindow() {
  windowChoice = undefined;
  windowPicker.hidden = true;
  windowPicker.disabled = true;
  windowInput.setCustomValidity('');
}

function readWindowStart() {
  const match = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(windowInput.value.trim());
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : NaN;
}

function updateWindow() {
  if (!windowChoice) return;
  const start = readWindowStart();
  const valid = Number.isSafeInteger(start) && start <= windowChoice.maxStart;
  const limit = 'Latest start is ' + timestamp(windowChoice.maxStart, false, true) + '.';
  windowInput.setCustomValidity(valid ? '' : 'Enter a start time in H:MM:SS. ' + limit);
  windowNote.textContent = valid
    ? `Scanning ${timestamp(start)}–${timestamp(start + fiveHours)} of ${timestamp(windowChoice.duration)}. ${limit}`
    : limit;
}

function showWindow(duration, start) {
  windowChoice = { duration, maxStart: duration - fiveHours };
  windowPicker.hidden = false;
  windowPicker.disabled = false;
  windowInput.value = timestamp(start, false, true);
  updateWindow();
}

windowInput.addEventListener('input', updateWindow);
input.addEventListener('input', () => {
  if (pending) reset();
  else clearWindow();
});

function reset() {
  clearWindow();
  pending?.abort();
  setPending(undefined);
  results.hidden = true;
  active = undefined;
  showStatus('');
}

cancel.addEventListener('click', () => {
  const ranking = select('status').dataset.ranking === 'true';
  pending?.abort();
  setPending(undefined);
  showStatus(ranking ? 'AI review cancelled. Chat spikes are available.' : 'Scan cancelled.');
  submit.focus();
});

async function readScan(response, controller, onRanking) {
  if (!response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    return { ok: response.ok, data: await response.json() };
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pendingLine = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) throw new Error('The scan ended before returning a result.');
      pendingLine += value;
      const lines = pendingLine.split('\n');
      pendingLine = lines.pop();
      for (const line of lines) {
        const { progress, status, ...data } = JSON.parse(line);
        if (!progress) return { ok: status === 200, data };
        if (pending !== controller) return { ok: false, data: {} };
        if (progress.stage === 'metadata') showStatus('Checking Twitch replay availability…');
        if (progress.stage === 'chat') showStatus(`Reading chat replay… ${Math.round(progress.fraction * 100)}%`);
        if (progress.stage === 'scoring') showStatus('Scoring chat spikes…');
        if (progress.stage === 'ranking' && progress.preview) onRanking(progress.preview);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function load(value, fresh, start) {
  pending?.abort();
  const controller = new AbortController();
  setPending(controller);
  let showedSpikes = false;
  showStatus(fresh ? 'Checking chat replay… A new scan may take up to a minute.' : 'Loading the saved scan…');
  const url = new URL(api);
  const viewer = viewerBeta.checked;
  if (!fresh) {
    url.searchParams.set('v', value);
    if (viewer) url.searchParams.set('viewer', '1');
    if (start !== undefined) url.searchParams.set('start', start);
  }
  try {
    const response = await fetch(url, {
      method: fresh ? 'POST' : 'GET',
      ...(fresh && { headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify({ vod: value, start, ...(viewer && { viewer }) }) }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)])
    });
    const { ok, data } = await readScan(response, controller, preview => {
      showedSpikes = true;
      render(preview, true);
      showStatus('Checking one AI clip suggestion…');
      select('status').dataset.ranking = 'true';
    });
    if (pending !== controller) return;
    if (!ok) {
      showStatus(data.error || 'The scan could not be loaded. Try again later.', true);
      return;
    }
    input.value = data.vodId;
    if (data.windowRequired) {
      showWindow(data.duration, 0);
      results.hidden = true;
      showStatus('Choose a start time, then select Find chat spikes.');
      windowInput.focus();
      return;
    }
    if (data.duration > fiveHours && data.scanStart !== undefined) showWindow(data.duration, data.scanStart);
    if (fresh) updateUrl('v', data.vodId, start);
    if (fresh) track('vod_scan_completed', { spikes: data.spikes.length });
    showStatus('');
    if (showedSpikes) {
      Object.assign(active, data);
      renderReview(active);
    } else {
      render(data, fresh);
    }
  } catch (error) {
    if (pending === controller) showStatus(error.name === 'TimeoutError'
      ? showedSpikes ? 'AI review timed out. Chat spikes are available.' : 'The scan timed out. Try again later.'
      : 'Could not reach the spike finder. Try again later.', true);
  } finally {
    if (pending === controller) {
      setPending(undefined);
    }
  }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  const value = input.value.trim();
  if (!/^[0-9]{5,18}$/.test(value) && !/^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/videos\/[0-9]{5,18}\/?(?:[?#].*)?$/i.test(value)) {
    showStatus('Enter a Twitch VOD URL or numeric VOD ID.', true);
    input.focus();
    return;
  }
  track('vod_scan_click');
  load(value, true, windowChoice ? readWindowStart() : undefined);
});

document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () => {
  reset();
  input.value = '';
  track('vod_sample_click', { sample: button.dataset.sample });
  updateUrl('sample', button.dataset.sample);
  render(samples[button.dataset.sample], true);
}));

select('share-card').addEventListener('click', () => {
  if (!active?.vodId || !active.spikes.length) return;
  draw();
  const card = document.createElement('canvas');
  card.width = 1200;
  card.height = 630;
  const ctx = card.getContext('2d');
  ctx.fillStyle = '#101620';
  ctx.fillRect(0, 0, card.width, card.height);
  ctx.fillStyle = '#78ffd4';
  ctx.font = 'bold 32px system-ui';
  ctx.fillText('ClipSpike   /   Twitch chat highlights', 56, 70);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 44px system-ui';
  ctx.fillText(active.title || 'Twitch VOD ' + active.vodId, 56, 145, 1088);
  ctx.fillStyle = '#253447';
  ctx.fillRect(56, 180, 1088, 220);
  ctx.drawImage(canvas, 56, 180, 1088, 220);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(active.spikes.slice(0, 3).map((s, i) => '#' + (i + 1) + '   ' + timestamp(s.seconds)).join('      '), 56, 480, 1088);
  ctx.fillStyle = '#78ffd4';
  ctx.font = '30px system-ui';
  ctx.fillText('Check your replay free at clipspike.com/vod-checker/chart/', 56, 570);
  const link = element('a', '');
  link.download = 'clipspike-' + active.vodId + '.png';
  link.href = card.toDataURL('image/png');
  link.click();
  track('vod_chart_download');
});

select('copy').addEventListener('click', () => {
  const data = active;
  if (!data) return;
  track('vod_copy_timestamps_click', { source: data.vodId ? 'scan' : 'sample' });
  const lines = data.spikes.map((spike, index) =>
    `${index + 1}. ${timestamp(spike.seconds)} · ${paceLabel(spike)}${data.vodId ? ` · ${twitchLink(data.vodId, spike.seconds)}` : ''}`);
  const text = [data.title, ...lines, data.vodId ? location.href : 'Illustrative sample', '', 'Check your own replay free at https://clipspike.com/vod-checker/?utm_source=share&utm_medium=organic&utm_campaign=highlights'].join('\n');
  copyText(data, text, 'Timestamps copied.');
});

function restore() {
  reset();
  const params = new URLSearchParams(location.search);
  const id = params.get('v');
  const sample = params.get('sample');
  input.value = id || '';
  if (id) load(id, false, params.get('start') ?? undefined);
  else if (Object.hasOwn(samples, sample)) render(samples[sample], false);
}

new ResizeObserver(draw).observe(canvas);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
window.addEventListener('popstate', restore);
restore();
