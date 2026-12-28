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
const shortScan = select('short-scan');
const fiveHours = 5 * 3600;
const api = new URL('/api/vod', ['localhost', '127.0.0.1'].includes(location.hostname)
  ? location.origin : 'https://api.clipspike.com');
let betaPass;
try {
  const pass = localStorage.getItem('clipspike.pro.beta');
  if (Number(pass?.split('.')[0]) * 1000 > Date.now()) {
    betaPass = pass;
    document.getElementById('limits').textContent = 'ClipSpike Web Pro · 5 new scans per day per IP · Resets at midnight UTC';
  }
} catch {}
const qa = new URLSearchParams(location.search).get('qa') === '1';
const track = (event, props) => !qa && window.clipSpikeTrack?.(event, props);
let active;
let pending;
let windowChoice;

function showStatus(message, error = false) {
  select('status').textContent = message;
  select('status').toggleAttribute('data-error', error);
  select('scan-recovery').hidden = !error;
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
  url.search = new URLSearchParams([...url.searchParams].filter(([name]) => name.startsWith('utm_')));
  if (qa) url.searchParams.set('qa','1');
  if (value) url.searchParams.set(key, value);
  if (key === 'v' && shortScan.checked) url.searchParams.set('minutes', '15');
  if (start !== undefined) url.searchParams.set('start', start);
  if (url.href !== location.href) history.pushState(null, '', url);
}

function resultLink(data) {
  const url = new URL('/vod-checker/', location.origin);
  if (data.vodId) {
    url.searchParams.set('v', data.vodId);
    if (data.minutes === 15) url.searchParams.set('minutes', '15');
    if ((data.minutes === 15 || data.duration > fiveHours) && data.scanStart !== undefined) url.searchParams.set('start', data.replayFallback?.requestedStart ?? data.scanStart);
  } else url.searchParams.set('sample', new URLSearchParams(location.search).get('sample'));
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

function trimControls(data, spike, index) {
  const controls = element('fieldset', '', 'checker-trim');
  controls.dataset.peak = String(spike.seconds);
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
  if (spike.followUp) {
    const { start, end } = spike.followUp;
    const later = element('button', 'Use later reaction · ' + timestamp(start) + '–' + timestamp(end));
    const original = element('button', 'Restore first range');
    for (const [button, range] of [[later, [start, end]], [original, endpoints.map(pair => pair[1])]]) {
      button.type = 'button';
      button.addEventListener('click', () => {
        inputs.forEach((field, i) => { field.value = range[i]; });
        inputs[0].dispatchEvent(new Event('input', { bubbles: true }));
      });
      controls.append(button);
    }
  }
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

const fourthBeta = select('fourth-beta');
const fourthPreference = 'clipspike.fourth-beta';
try { fourthBeta.checked = localStorage.getItem(fourthPreference) === '1'; } catch {}
fourthBeta.addEventListener('change', () => {
  try { localStorage.setItem(fourthPreference, fourthBeta.checked ? '1' : '0'); } catch {}
});
const viewerBeta = select('viewer-beta');
const viewerPreference = 'clipspike.viewer-beta';
const ratingKey = slug => 'clipspike.viewer-rating.' + slug;
const sessionRatings = new Map();
const shareRating = select('share-rating');
shareRating.checked = false;
function updateSharingOption() {
  select('share-rating-option').hidden = !window.clipSpikeAnalyticsAllowed?.() || !active?.viewerSuggestion;
}
window.addEventListener('clipspike-analytics-ready', updateSharingOption);
updateSharingOption();
try { viewerBeta.checked = localStorage.getItem(viewerPreference) === '1'; } catch {}
viewerBeta.addEventListener('change', () => {
  if (!viewerBeta.checked) shareRating.checked = false;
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
  renderRating('viewer', ratingKey(clip.slug));
}

function fourthKey(data) {
  const { start, end } = data.fourthSpike;
  return (qa ? 'qa.' : '') + `clipspike.fourth-rating.${data.vodId}.${start}.${end}`;
}

const scanStarts = new WeakMap();
let bonus;
function funnel(state, stage) {
  if (!state.eligible || state.events.has(stage) || !window.clipSpikeAnalyticsAllowed?.()) return;
  state.events.add(stage);
  if (['seen','opened','rated','shared'].includes(stage)) {
    try {
      const day = new Date().toISOString().slice(0,10);
      const key = qa ? 'clipspike.qa-day' : 'clipspike.analytics-day';
      let [date, token] = (localStorage.getItem(key) || '').split(':');
      if (date !== day || !token || token.startsWith("qa-") !== qa) {
        token = (qa ? 'qa-' : '') + crypto.randomUUID();
        localStorage.setItem(key, day + ':' + token);
      }
      fetch(new URL('/api/fourth-funnel', api), {
        method:'POST', credentials:'omit', referrerPolicy:'no-referrer', keepalive:true,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({consent:true, stage, token})
      }).catch(() => {});
    } catch { /* Analytics must never interrupt review or sharing. */ }
  }
  track('fourth_spike_' + stage, { scan: state.data.minutes === 15 ? '15m' : 'standard' });
}

let exposure;
function countVisible() {
  if (bonus?.visible && !document.hidden && active === bonus.data && !results.hidden) funnel(bonus, 'seen');
}
document.addEventListener('visibilitychange', countVisible);
window.addEventListener('clipspike-analytics-ready', countVisible);

function renderFourth(data) {
  exposure?.disconnect();
  const eligible = scanStarts.has(data) && data.incomplete === false && !data.throttled &&
    !data.replayFallback && data.totalSpikes >= 4 && data.spikes.length === 3;
  const state = bonus = { data, eligible, events: new Set() };
  select('bonus-offer').hidden = !eligible || Boolean(data.fourthSpike);
  select('bonus-reveal').disabled = false;
  select('fourth-status').hidden = data.fourthSpike !== null;
  select('fourth-status').textContent = data.fourthSpike === null ? 'This scan found fewer than four spikes.' : '';
  select('fourth-suggestion').hidden = true;
  if (data.fourthSpike) showFourth(state);
  // Record exposure after the results have been rendered.
  if (!eligible) return;
  setTimeout(() => {
    if (active !== data || bonus !== state || results.hidden) return;
    funnel(state, 'eligible');
    if (data.fourthSpike) funnel(state, 'revealed');
  }, 0);
}

function showFourth(state) {
  const { data } = state;
  const clip = data.fourthSpike;
  select('bonus-offer').hidden = true;
  select('fourth-status').hidden = true;
  select('fourth-suggestion').hidden = false;
  select('fourth-link').href = twitchLink(data.vodId, clip.start);
  select('fourth-range').textContent = timestamp(clip.start) + '–' + timestamp(clip.end) + ' in the VOD';
  if ('IntersectionObserver' in window) {
    exposure = new IntersectionObserver(entries => {
      if (state !== bonus) return;
      state.visible = entries.at(-1).intersectionRatio >= 0.5;
      countVisible();
    }, {threshold:0.5});
    exposure.observe(select('fourth-link'));
  }
  renderRating('fourth', fourthKey(data));
  state.rating = ['keep', 'skip'].find(x => select('fourth-' + x).getAttribute('aria-pressed') === 'true');
  showDecision(state);
}

select('bonus-reveal').addEventListener('click', async () => {
  const state = bonus;
  if (!state?.eligible || state.data !== active || active.fourthSpike) return;
  const { data } = state;
  const url = new URL(api);
  url.searchParams.set('v', data.vodId);
  url.searchParams.set('fourth', '1');
  const start = scanStarts.get(data);
  if (start !== null) url.searchParams.set('start', start);
  if (data.minutes === 15) url.searchParams.set('minutes', '15');
  select('bonus-reveal').disabled = true;
  const status = select('fourth-status');
  status.hidden = false;
  status.textContent = 'Opening the saved highlight…';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw Error();
    const saved = await response.json();
    if (active !== data || bonus !== state) return;
    if (!saved.fourthSpike || saved.incomplete !== false || saved.vodId !== data.vodId ||
        saved.scanStart !== data.scanStart || saved.scanEnd !== data.scanEnd ||
        data.spikes.some((clip,i) => clip.start !== saved.spikes[i]?.start || clip.end !== saved.spikes[i]?.end)) throw Error();
    data.fourthSpike = saved.fourthSpike;
    showFourth(state);
    select('fourth-link').focus();
    funnel(state, 'revealed');
  } catch {
    if (active !== data || bonus !== state) return;
    status.textContent = 'The saved bonus clip is unavailable. Your top three are unchanged.';
    select('bonus-reveal').disabled = false;
  }
});

select('fourth-link').addEventListener('click', () => {
  bonus.awaitingReturn = !bonus.rating && !bonus.prompted;
  funnel(bonus, 'opened');
});
function returned() {
  if (document.hidden || !bonus?.awaitingReturn || bonus.data !== active || results.hidden || bonus.rating) return;
  bonus.awaitingReturn = false;
  bonus.prompted = true;
  select('bonus-question').textContent = 'How was that clip?';
  select('bonus-review').classList.add('returned');
}
window.addEventListener('focus', returned);
document.addEventListener('visibilitychange', returned);

function showDecision(state) {
  const { rating, reason, eligible, sending, shared } = state;
  select('bonus-review').classList.remove('returned');
  select('bonus-question').textContent = 'Was this worth clipping?';
  select('skip-reasons').hidden = rating !== 'skip' || !eligible;
  for (const button of select('skip-reasons').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', button.value === reason);
    button.disabled = Boolean(sending);
  }
  for (const choice of ['keep', 'skip']) select('fourth-' + choice).disabled = Boolean(sending);
  select('bonus-sharing').hidden = !eligible || !rating || Boolean(shared);
  const share = select('bonus-share');
  share.disabled = Boolean(sending);
  const choice = rating === 'keep' ? 'Keep' : 'Skip';
  share.textContent = sending ? 'Sharing…' : state.failed ? 'Try sharing again' :
    rating ? 'Share ' + choice + (reason ? ' and reason' : '') : 'Share this rating';
  select('fourth-rating').textContent = sending ? 'Sharing…' : shared ? 'Thanks! Rating shared with ClipSpike.' :
    state.failed ? 'Could not share. Your choice is still local. Try again.' :
    rating ? 'Saved on this device. Share to help improve future picks.' : 'Keep and Skip are private by default.';
}

select('skip-reasons').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || bonus.rating !== 'skip' || bonus.sending) return;
  bonus.reason = button.value === bonus.reason ? undefined : button.value;
  bonus.shared = bonus.failed = false;
  showDecision(bonus);
});

select('bonus-share').addEventListener('click', async () => {
  const state = bonus;
  if (!state?.eligible || state.data !== active || !state.rating || state.shared || state.sending) return;
  const { data, rating: decision, reason } = state;
  const { start: from, end: to } = data.fourthSpike;
  const receipt = fourthKey(data) + '.receipt';
  state.sending = true;
  showDecision(state);
  try {
    const previous = JSON.parse(localStorage.getItem(receipt) || 'null');
    const token = previous?.token ?? ((qa ? 'qa-' : '') + crypto.randomUUID());
    if (token.startsWith('qa-') !== qa) throw Error();
    const revision = Math.max(Date.now(), (previous?.revision ?? 0) + 1);
    localStorage.setItem(receipt, JSON.stringify({ token, revision }));
    const response = await fetch(new URL('/api/fourth-feedback', api), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ share: true, vod: String(data.vodId), start: scanStarts.get(data),
        short: data.minutes === 15, from, to, token, revision, decision, reason })
    });
    if (response.status !== 204) throw Error();
    state.shared = true;
    funnel(state, 'shared');
  } catch { state.failed = true; }
  finally {
    state.sending = false;
    if (bonus === state && active === data) showDecision(state);
  }
});


function renderRating(source, key) {
  let rating = sessionRatings.get(key);
  try { rating ??= localStorage.getItem(key); } catch {}
  select(source + '-keep').setAttribute('aria-pressed', rating === 'keep');
  select(source + '-skip').setAttribute('aria-pressed', rating === 'skip');
  select(source + '-rating').textContent = rating === 'keep' ? 'Marked Keep' : rating === 'skip' ? 'Marked Skip' : 'Your choice is saved in this browser.';
}

for (const source of ['viewer', 'fourth']) {
  for (const rating of ['keep', 'skip']) {
    const button = select(source + '-' + rating);
    button.addEventListener('click', () => {
      const viewer = source === 'viewer';
      const clip = viewer ? active?.viewerSuggestion : active?.fourthSpike;
      if (!clip || button.getAttribute('aria-pressed') === 'true') return;
      const key = viewer ? ratingKey(clip.slug) : fourthKey(active);
      sessionRatings.set(key, rating);
      try { localStorage.setItem(key, rating); } catch {}
      renderRating(source, key);
      if (!viewer) {
        bonus.rating = rating;
        bonus.reason = undefined;
        bonus.failed = bonus.shared = bonus.awaitingReturn = false;
        showDecision(bonus);
        funnel(bonus, 'rated');
      } else if (viewerBeta.checked && shareRating.checked && window.clipSpikeAnalyticsAllowed?.()) {
        track('viewer_nomination_rating', {
          decision: rating,
          scan: active.minutes === 15 ? '15m' : 'standard',
          coverage: active.incomplete ? 'partial' : 'complete'
        });
      }
    });
  }
}

// A throttled scan still spans the whole range, so count the minutes that have chat.
function throttledNote(data) {
  const per = 60 / data.bucketSeconds;
  const total = Math.ceil(data.buckets.length / per);
  let covered = 0;
  for (let minute = 0; minute < total; minute++) {
    if (data.buckets.slice(minute * per, (minute + 1) * per).some(count => count > 0)) covered++;
  }
  const gap = covered < total
    ? `Only ${covered} of ${total} minutes had chat available, so spikes outside them are missing.`
    : 'Some spikes may be missing.';
  return `Twitch stopped returning chat during this scan. ${gap} Scan again in a few minutes.`;
}

function render(data, moveFocus, source = 'sample', onOpen) {
  active = data;
  renderViewer(data);
  renderFourth(data);
  updateSharingOption();
  select('vod-title').textContent = data.title || `Twitch VOD ${data.vodId}`;
  const metric = data.metric === 'chatters' ? 'Unique chatters' : 'Messages';
  select('chart-description').textContent = `${data.vodId ? '' : 'Simulated chat replay · '}${metric} per ${data.bucketSeconds} seconds`;
  const peak = data.spikes[0];
  const moment = select('top-moment');
  moment.hidden = !peak;
  moment.textContent = peak ? (data.vodId ? 'Top chat spike' : 'Sample spike') + ' · ' + timestamp(peak.seconds) + ' · ' + paceLabel(peak) + ' · See chat context ↓' : '';
  select('coverage').hidden = !data.incomplete;
  select('coverage').textContent = data.replayFallback
    ? `Chat replay stalled. Results cover ${timestamp(data.scanStart)}–${timestamp(data.scanEnd)} (${Math.round((data.scanEnd - data.scanStart) / 60)} of ${Math.round((data.replayFallback.requestedEnd - data.replayFallback.requestedStart) / 60)} requested minutes). For a faster, more complete result, tick “Scan 15 minutes” or pick a start time.`
    : !data.incomplete ? '' : data.throttled
    ? throttledNote(data)
    : 'Twitch capped some dense chat pages. Spike counts may be incomplete.';
  const reviewNote = select('ai-review-note');
  reviewNote.hidden = !data.aiReviewNote;
  select('ai-review-disclosure').hidden = reviewNote.hidden;
  reviewNote.textContent = data.aiReviewNote ? `AI review note (based on chat activity) · ${data.aiReviewNote}` : '';
  select('axis-start').textContent = timestamp(data.scanStart ?? 0);
  select('duration').textContent = timestamp(data.scanEnd ?? data.duration);
  select('copy-status').textContent = '';
  select('copy').hidden = !data.spikes.length;
  select('share-prompt').hidden = !data.vodId || !data.spikes.length
  select('share-card').hidden = !data.vodId || !data.spikes.length;
  select('share-x').hidden = !data.vodId || !data.spikes.length;
  select('next-step').hidden = !data.vodId || !data.spikes.length;
  select('spikes').replaceChildren(...data.spikes.map((spike, index) => {
    const card = element('article', '', 'checker-card');
    if (index === 0) {
      card.id = 'first-spike';
      card.tabIndex = -1;
    }
    const time = element('h3', timestamp(spike.seconds));
    const words = element('p', '', 'checker-keywords');
    words.append(...spike.keywords.map(word => element('span', word)));
    if (!spike.keywords.length) words.textContent = 'No repeated terms';
    card.append(element('p', `Spike #${index + 1}`), time,
      element('p', paceLabel(spike), 'checker-badge'), words);
    if (data.vodId) {
      if (spike.clipRequests >= 2) card.append(element('p', `${spike.clipRequests} viewers asked for a clip`));
      const watch = element('a', 'Watch on Twitch', 'checker-cut');
      const preview = (from = spike.start ?? spike.seconds) => {
        watch.href = twitchLink(data.vodId, from);
        watch.textContent = 'Watch on Twitch · ' + timestamp(from);
        watch.setAttribute('aria-label', `Watch spike ${index + 1} on Twitch from ${timestamp(from)}`);
      };
      preview();
      watch.addEventListener('click', () => {
        onOpen?.();
        track('vod_timestamp_opened', { source });
      });
      const trim = trimControls(data, spike, index);
      const first = trim.querySelector('input');
      trim.addEventListener('input', () => {
        if (first.validity.valid) preview(first.valueAsNumber);
      });
      card.append(watch, trim);
    } else {
      const cut = element('a', 'Auto-Cut 9:16', 'checker-cut');
      cut.href = '/windows.html';
      cut.dataset.funnel = 'vod_spike_auto_cut';
      card.append(cut);
    }
    return card;
  }));
  if (!data.spikes.length) select('spikes').append(element('p', 'No distinct chat surges stood out in this replay.'));
  const shown = (data.fourthSpike || bonus.eligible) ? 4 : 3;
  select('upgrade').hidden = data.totalSpikes <= shown;
  select('upgrade-title').textContent = `Found ${data.totalSpikes} total spikes in this scan.`;
  select('locked').replaceChildren(...Array.from({ length: Math.max(0, Math.min(10, data.totalSpikes) - shown) }, (_, index) =>
    element('div', `Spike #${index + shown + 1} · Locked`, 'checker-card')));
  results.hidden = false;
  draw();
  if (moveFocus) {
    const heading = select('vod-title');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: 'start', behavior: 'instant' });
  }
}

function setPending(controller) {
  pending = controller;
  submit.disabled = Boolean(controller);
  shortScan.disabled = Boolean(controller);
  windowInput.disabled = Boolean(controller);
  fourthBeta.disabled = Boolean(controller);
  viewerBeta.disabled = Boolean(controller);
  cancel.hidden = !controller;
}

function clearWindow() {
  windowChoice = undefined;
  select('window-label').textContent = shortScan.checked ? 'Choose a 15-minute scan window' : 'Choose a five-hour scan window';
  windowPicker.hidden = !shortScan.checked;
  windowPicker.disabled = !shortScan.checked;
  windowNote.textContent = '';
  if (shortScan.checked) updateWindow();
  windowInput.setCustomValidity('');
}

function readWindowStart() {
  const match = /^(\d+):([0-5]\d):([0-5]\d)$/.exec(windowInput.value.trim());
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : NaN;
}

function updateWindow() {
  if (!windowChoice && !shortScan.checked) return;
  const start = readWindowStart();
  if (shortScan.checked) {
    const valid = Number.isSafeInteger(start) && Number.isSafeInteger(start + 900);
    windowInput.setCustomValidity(valid ? '' : 'Enter a start time in H:MM:SS.');
    windowNote.textContent = valid ? `Scanning ${timestamp(start)}–${timestamp(start + 900)}.` : 'Use H:MM:SS.';
    return;
  }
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

shortScan.addEventListener('change', () => {
  windowInput.value = '0:00:00';
  reset();
});
windowInput.addEventListener('input', updateWindow);
function clearVodError() {
  input.removeAttribute('aria-invalid');
  select('vod-error').textContent = '';
}

input.addEventListener('input', () => {
  clearVodError();
  if (pending) reset();
  else clearWindow();
});

function reset() {
  clearVodError();
  clearWindow();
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

async function readScan(response, controller) {
  if (!response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
    return { ok: response.ok, status: response.status, data: await response.json() };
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
        if (!progress) return { ok: status === 200, status, streamed: true, data };
        if (pending !== controller) return { ok: false, data: {} };
        if (progress.stage === 'metadata') showStatus('Checking Twitch replay availability…');
        if (progress.stage === 'chat') showStatus(`Reading chat replay… ${Math.round(progress.fraction * 100)}%`);
        if (progress.stage === 'scoring') showStatus('Scoring chat spikes…');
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
  showStatus(fresh ? 'Checking chat replay… A new scan may take up to a minute.' : 'Loading the saved scan…');
  const url = new URL(api);
  const fourth = fourthBeta.checked;
  const viewer = viewerBeta.checked;
  if (!fresh) {
    url.searchParams.set('v', value);
    if (shortScan.checked) url.searchParams.set('minutes', '15');
    if (fourth) url.searchParams.set('fourth', '1');
    if (viewer) url.searchParams.set('viewer', '1');
    if (start !== undefined) url.searchParams.set('start', start);
  }
  try {
    const response = await fetch(url, {
      method: fresh ? 'POST' : 'GET',
      ...(fresh && { headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' }, body: JSON.stringify({ vod: value, start, betaPass, ...(shortScan.checked && { minutes: 15 }), ...(fourth && { fourth }), ...(viewer && { viewer }) }) }),
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(65_000)])
    });
    const { ok, status, streamed, data } = await readScan(response, controller);
    if (pending !== controller) return;
    if (!ok) {
      const reasons = { 400: 'invalid_input', 404: fresh ? 'replay_unavailable' : 'cache_miss', 409: 'scan_in_progress', 422: 'replay_unavailable', 429: 'daily_limit', 504: 'timeout' };
      track('vod_scan_failed', { reason: reasons[status] ?? 'service_unavailable', source: fresh ? 'live' : 'cached' });
      showStatus(data.error || 'The scan could not be loaded. Try again later.', true);
      return;
    }
    input.value = data.vodId;
    if (data.windowRequired) {
      showWindow(data.duration, 0);
      results.hidden = true;
      showStatus('This VOD is over 5 hours. Choose a start time, or tick “Scan 15 minutes” for a faster scan, then select Scan VOD for free.');
      windowInput.focus();
      return;
    }
    if (!shortScan.checked && data.duration > fiveHours && data.scanStart !== undefined) showWindow(data.duration, data.replayFallback?.requestedStart ?? data.scanStart);
    if (fresh) updateUrl('v', data.vodId, start);
    showStatus('');
    const source = streamed ? 'live' : 'cached';
    scanStarts.set(data, start == null ? null : Number(start));
    // POST can return cached results. A passive GET of a share never qualifies.
    let qualify;
    render(data, fresh, source, () => qualify?.());
    if (fresh && !qa && data.vodId) qualify = window.clipSpikeScanFinished?.();
    track('vod_scan_complete', { source, highlights: data.spikes.length ? 'found' : 'none' });
  } catch (error) {
    if (pending === controller) {
      const timedOut = error.name === 'TimeoutError';
      track('vod_scan_failed', { reason: timedOut ? 'timeout' : 'network', source: fresh ? 'live' : 'cached' });
      showStatus(timedOut ? 'The scan timed out. Try again later.' : 'Could not reach the spike finder. Try again later.', true);
    }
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
    track('vod_scan_failed', { reason: 'invalid_input', source: 'live' });
    showStatus('');
    const channel = /^(?:https?:\/\/)?(?:(?:www|m)\.)?twitch\.tv\/[a-z0-9_]+\/?(?:[?#].*)?$/i.test(value);
    select('vod-error').textContent = channel
      ? 'That’s a channel link. Open a past broadcast and paste its video link or numeric ID.'
      : 'Enter a Twitch video link or numeric VOD ID.';
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    input.scrollIntoView({ block: 'center', behavior: 'instant' });
    return;
  }
  clearVodError();
  track('vod_scan_click');
  load(value, true, shortScan.checked || windowChoice ? readWindowStart() : undefined);
});

select('own-replay').addEventListener('click', () => {
  reset();
  shortScan.checked = false;
  windowInput.value = '0:00:00';
  updateUrl('v', '');
  input.value = '';
  input.focus();
  input.scrollIntoView({block:'center'});
});

select('another-vod').addEventListener('click', () => {
  reset();
  input.value = '';
  input.focus();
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
  ctx.fillStyle = '#bf94ff';
  ctx.font = 'bold 32px system-ui';
  const creator = active.channelName || active.channel;
  const credit = typeof creator === 'string' && creator.trim() ? '   /   ' + creator : '';
  ctx.fillText('ClipSpike   /   Top chat spike at ' + timestamp(active.spikes[0].seconds) + credit, 56, 70, 1088);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 44px system-ui';
  ctx.fillText(active.title || 'Twitch VOD ' + active.vodId, 56, 145, 1088);
  ctx.fillStyle = '#352b45';
  ctx.fillRect(56, 180, 1088, 220);
  ctx.drawImage(canvas, 56, 180, 1088, 220);
  ctx.fillStyle = 'white';
  ctx.font = 'bold 34px system-ui';
  ctx.fillText(active.spikes.slice(0, 3).map((s, i) => '#' + (i + 1) + '   ' + timestamp(s.seconds)).join('      '), 56, 480, 1088);
  ctx.fillStyle = '#bf94ff';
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
  const text = [data.vodId ? data.title : `${data.title} (illustrative sample)`, ...lines, resultLink(data), '', 'Found with clipspike.com/vod-checker'].join('\n');
  copyText(data, text, 'Timestamps copied.');
});

select('share-x').addEventListener('click', () => {
  const data = active;
  if (!data?.vodId || !data.spikes.length) return;
  const times = data.spikes.slice(0, 3).map(spike => timestamp(spike.seconds)).join(', ');
  const intent = new URL('https://x.com/intent/post');
  intent.searchParams.set('text', `Chat spiked at ${times} in this Twitch replay. Analyze your own stream free:`);
  intent.searchParams.set('url', resultLink(data));
  window.open(intent.href, '_blank', 'noopener');
  track('vod_result_shared_x');
});

select('copy-result').addEventListener('click', async () => {
  const data = active;
  if (!data) return;
  if (await copyText(data, resultLink(data), 'Result link copied.')) {
    track('vod_result_link_copied', { source: data.vodId ? 'scan' : 'sample' });
  }
});

// Keep the submitted result and its activation callback on in-page jumps.
select('top-moment').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const first = select('first-spike');
  if (!first) return;
  event.preventDefault();
  first.focus({ preventScroll: true });
  first.scrollIntoView({ block: 'start', behavior: 'instant' });
});

function restore() {
  reset();
  const params = new URLSearchParams(location.search);
  const id = params.get('v');
  const sample = params.get('sample');
  input.value = id || '';
  shortScan.checked = Boolean(id) && params.get('minutes') === '15';
  if (shortScan.checked) windowInput.value = timestamp(Number(params.get('start')) || 0, false, true);
  clearWindow();
  if (id) load(id, false, params.get('start') ?? undefined);
  else if (Object.hasOwn(samples, sample)) render(samples[sample], true);
}

new ResizeObserver(draw).observe(canvas);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', draw);
window.addEventListener('popstate', restore);
restore();
