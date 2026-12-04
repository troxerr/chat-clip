import { samples } from './samples.js?v=2';

const select = id => document.getElementById(id);
const form = select('scan');
const input = select('vod');
const results = select('results');
const canvas = select('timeline');
const submit = form.querySelector('[type=submit]');
const cancel = select('cancel');
const api = new URL('/api/vod', ['localhost', '127.0.0.1'].includes(location.hostname)
  ? location.origin : 'https://api.clipspike.com');
const track = (event, props) => window.clipSpikeTrack?.(event, props);
let active;
let pending;

function showStatus(message, error = false) {
  select('status').textContent = message;
  select('status').toggleAttribute('data-error', error);
}

function timestamp(seconds, twitch = false) {
  seconds = Math.floor(seconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const remainder = seconds % 60;
  const pad = value => String(value).padStart(2, '0');
  if (twitch) return `${hours}h${minutes}m${remainder}s`;
  return hours ? `${hours}:${pad(minutes)}:${pad(remainder)}` : `${minutes}:${pad(remainder)}`;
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
  const { buckets, spikes, bucketSeconds, duration } = active;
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
    const index = Math.floor((spike.chatSeconds ?? spike.seconds) / bucketSeconds);
    ctx.beginPath();
    ctx.arc(x(index), y(buckets[index]), 4.5, 0, 2 * Math.PI);
    ctx.fill();
  }
}

function updateUrl(key, value) {
  const url = new URL(location.href);
  const campaign = [...url.searchParams].filter(([name]) => name.startsWith('utm_'));
  url.search = new URLSearchParams(campaign);
  if (value) url.searchParams.set(key, value);
  if (url.href !== location.href) history.pushState(null, '', url);
}

function resultLink(data) {
  const url = new URL('/vod-checker/', location.origin);
  if (data.vodId) url.searchParams.set('v', data.vodId);
  else url.searchParams.set('sample', new URLSearchParams(location.search).get('sample'));
  url.searchParams.set('utm_source', 'clipspike_share');
  url.searchParams.set('utm_medium', 'referral');
  url.searchParams.set('utm_campaign', 'vod_checker');
  return url.href;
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
    return true;
  } catch {
    if (active !== data) return false;
    const fallback = element('textarea', '');
    fallback.value = text;
    fallback.readOnly = true;
    fallback.setAttribute('aria-label', 'Text to copy');
    status.textContent = 'Select and copy this text.';
    status.append(fallback);
    fallback.select();
    return false;
  }
}

function render(data, moveFocus) {
  active = data;
  select('vod-title').textContent = data.title || `Twitch VOD ${data.vodId}`;
  const metric = data.metric === 'chatters' ? 'Unique chatters' : 'Messages';
  select('chart-description').textContent = `${data.vodId ? '' : 'Simulated chat replay · '}${metric} per ${data.bucketSeconds} seconds`;
  select('duration').textContent = timestamp(data.duration);
  select('copy-status').textContent = '';
  select('copy').hidden = !data.spikes.length;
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
    const cut = element('a', 'Auto-Cut 9:16', 'checker-cut');
    cut.href = '/windows.html';
    cut.dataset.funnel = 'vod_spike_auto_cut';
    card.append(cut);
    return card;
  }));
  if (!data.spikes.length) select('spikes').append(element('p', 'No distinct chat surges stood out in this replay.'));
  select('upgrade').hidden = data.totalSpikes <= 3;
  select('upgrade-title').textContent = `Found ${data.totalSpikes} total spikes in this VOD.`;
  select('locked').replaceChildren(...Array.from({ length: Math.max(0, Math.min(10, data.totalSpikes) - 3) }, (_, index) =>
    element('div', `Spike #${index + 4} · Locked`, 'checker-card')));
  results.hidden = false;
  draw();
  if (moveFocus) select('vod-title').focus();
}

function setPending(controller) {
  pending = controller;
  submit.disabled = Boolean(controller);
  cancel.hidden = !controller;
}

function reset() {
  pending?.abort();
  setPending(undefined);
  results.hidden = true;
  active = undefined;
  showStatus('');
}

cancel.addEventListener('click', () => {
  pending?.abort();
  setPending(undefined);
  showStatus('Scan cancelled.');
  submit.focus();
});

async function load(value, fresh) {
  pending?.abort();
  const controller = new AbortController();
  setPending(controller);
  showStatus(fresh ? 'Checking chat replay… A new scan may take up to a minute.' : 'Loading the saved scan…');
  const url = new URL(api);
  if (!fresh) url.searchParams.set('v', value);
  try {
    const response = await fetch(url, {
      method: fresh ? 'POST' : 'GET',
      ...(fresh && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ vod: value }) }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)])
    });
    const data = await response.json();
    if (pending !== controller) return;
    if (!response.ok) {
      showStatus(data.error || 'The scan could not be loaded. Try again later.', true);
      return;
    }
    input.value = data.vodId;
    if (fresh) updateUrl('v', data.vodId);
    showStatus('');
    render(data, fresh);
    if (fresh) track('vod_scan_success');
  } catch (error) {
    if (pending === controller) showStatus(error.name === 'TimeoutError'
      ? 'The scan timed out. Try again later.' : 'Could not reach the spike finder. Try again later.', true);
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
  load(value, true);
});

document.querySelectorAll('[data-sample]').forEach(button => button.addEventListener('click', () => {
  reset();
  input.value = '';
  track('vod_sample_click', { sample: button.dataset.sample });
  updateUrl('sample', button.dataset.sample);
  render(samples[button.dataset.sample], true);
}));

select('copy').addEventListener('click', () => {
  const data = active;
  if (!data) return;
  track('vod_copy_timestamps_click', { source: data.vodId ? 'scan' : 'sample' });
  const lines = data.spikes.map((spike, index) =>
    `${index + 1}. ${timestamp(spike.seconds)} · ${paceLabel(spike)}${data.vodId ? ` · ${twitchLink(data.vodId, spike.seconds)}` : ''}`);
  const text = [data.vodId ? data.title : `${data.title} (illustrative sample)`, ...lines, resultLink(data), '', 'Found with clipspike.com/vod-checker'].join('\n');
  copyText(data, text, 'Timestamps copied.');
});

select('copy-result').addEventListener('click', async () => {
  const data = active;
  if (!data) return;
  if (await copyText(data, resultLink(data), 'Result link copied.')) {
    track('vod_result_link_copied', { source: data.vodId ? 'scan' : 'sample' });
  }
});

function restore() {
  reset();
  const params = new URLSearchParams(location.search);
  const id = params.get('v');
  const sample = params.get('sample');
  input.value = id || '';
  if (id) load(id, false);
  else if (Object.hasOwn(samples, sample)) render(samples[sample], false);
}

new ResizeObserver(draw).observe(canvas);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
window.addEventListener('popstate', restore);
restore();
