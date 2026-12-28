// The desktop and web scanners share Twitch's anonymous Client-ID and persisted
// replay query in lib/twitch-vod.js. Replace this adapter if Twitch changes it.
const { fetchVodInfo, fetchChat } = require('../../lib/twitch-vod');
const { fetchEmoteNames } = require('../../lib/emotes');
const { detect } = require('./detect');

class ScanError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const maxScanSeconds = 5 * 3600;

async function prepareScan(id, start, options = {}) {
  let vod;
  try {
    vod = await fetchVodInfo(id, { retries: 1, timeoutMs: 5_000, ...options });
  } catch (error) {
    if (options.signal?.aborted) throw error;
    if (error.message.startsWith('That VOD was not found')) throw new ScanError(404, error.message);
    throw new ScanError(502, 'Could not check the Twitch VOD. Try again later.');
  }
  if (!vod.lengthSeconds) throw new ScanError(422, 'This VOD is still processing. Try again once the replay is ready.');
  if (options.short) {
    const from = start ?? 0;
    if (from + 900 > vod.lengthSeconds) {
      throw new ScanError(422, vod.lengthSeconds < 900
        ? 'This VOD is shorter than 15 minutes. Use the standard scan.'
        : 'Choose an earlier start with at least 15 minutes left in the VOD.');
    }
    return { vod, start: from, end: from + 900 };
  }
  const maxStart = Math.max(0, vod.lengthSeconds - maxScanSeconds);
  if (maxStart && start === undefined) return { vodId: id, duration: vod.lengthSeconds, maxStart, windowRequired: true };
  if (start !== undefined && (!maxStart || start > maxStart)) {
    throw new ScanError(422, 'Choose a five-hour window inside this VOD.');
  }
  return { vod, start: start ?? 0, end: Math.min(vod.lengthSeconds, (start ?? 0) + maxScanSeconds) };
}

// Rank one contiguous covered window. Combining slices on either side of a
// gap would treat the missing chat as silence and distort the spike baseline.
function coveredWindow(slices) {
  let best;
  let current;
  for (const slice of [...slices].sort((a, b) => a.start - b.start)) {
    if (current?.end === slice.start) {
      current.end = slice.end;
      current.slices.push(slice);
    } else {
      current = { start: slice.start, end: slice.end, slices: [slice] };
    }
    current.hasChat ||= slice.messages.some(row => row.offset >= slice.start && row.offset < slice.end);
    if (current.hasChat &&
        (!best || current.end - current.start > best.end - best.start)) best = current;
  }
  return best;
}

async function scan(id, { signal, onProgress, window } = {}) {
  const deadline = AbortSignal.timeout(50_000);
  const options = {
    retries: 1,
    timeoutMs: 5_000,
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline
  };
  try {
    const { vod, start, end } = window;
    let incomplete = false;
    let throttled = false;
    onProgress?.({ stage: 'chat', fraction: 0 });
    // Fetched alongside chat. A failed lookup only means fewer emotes count as reactions.
    const emoteNames = fetchEmoteNames(vod.channelId, { timeoutMs: 4_000, signal: options.signal }).catch(() => []);
    const covered = new Map();
    async function fallback() {
      const range = coveredWindow(covered.values());
      if (!range || (range.start === start && range.end >= end)) return null;
      signal?.throwIfAborted();
      // Checkpoints share a worker's growing message array. Exclude
      // uncertain boundary seconds and rows beyond the selected range.
      const messages = [...new Set(range.slices.map(slice => slice.messages))]
        .flat().filter(row => row.offset >= range.start && row.offset < range.end)
        .sort((a, b) => a.offset - b.offset);
      if (!messages.length) return null;
      onProgress?.({ stage: 'scoring' });
      const emotes = new Set(await emoteNames);
      signal?.throwIfAborted();
      return {
        ...detect(vod, messages, { start: range.start, end: Math.min(end, range.end), emotes }),
        incomplete: true,
        replayFallback: { requestedStart: start, requestedEnd: end }
      };
    }
    let messages;
    try {
      messages = await fetchChat(id, {
        ...options, start, end, workers: 8, sliceSeconds: 900, maxComments: 250_000,
        emptyRetryDelaysMs: [500, 1_250, 2_500],
        onProgress: ({ fraction }) => onProgress?.({ stage: 'chat', fraction }),
        onDensePage: () => { incomplete = true; },
        onMissingChat: () => { throttled = true; },
        recoverChat: true,
        onCoveredRange: range => covered.set(range.start, range)
      });
    } catch (error) {
      if (!signal?.aborted && (deadline.aborted || error.name === 'TimeoutError')) {
        const partial = await fallback();
        if (partial) return partial;
      }
      throw error;
    }
    if (throttled) {
      const partial = await fallback();
      if (partial) return partial;
    }
    if (!messages.length && throttled) throw new ScanError(503, 'Twitch returned no chat. It may be limiting requests, so try again in a few minutes. A replay with chat turned off looks the same.');
    if (!messages.length) throw new ScanError(422, 'No public chat replay is available. Chat may be empty, disabled, or subscriber-only.');
    options.signal.throwIfAborted();
    onProgress?.({ stage: 'scoring' });
    const emotes = new Set(await emoteNames);
    signal?.throwIfAborted();
    return { ...detect(vod, messages, { start, end, emotes }), incomplete: incomplete || throttled, throttled };
  } catch (error) {
    if (signal?.aborted || error instanceof ScanError) throw error;
    if (error.code === 'CHAT_LIMIT') throw new ScanError(422, 'This replay has too much chat to scan on the web. Try the desktop VOD scanner.');
    if (error.status === 429) throw new ScanError(503, 'Twitch is limiting chat replay requests. Try again later.');
    if (error.code === 'REPLAY_UNAVAILABLE') throw new ScanError(422, 'Twitch did not provide chat replay. Try a VOD with public chat.');
    if (deadline.aborted || ['TimeoutError', 'AbortError'].includes(error.name)) {
      throw new ScanError(504, 'The chat scan timed out. Try another window or VOD, or check back later.');
    }
    if (/subscriber|forbidden|unauthorized|returned 403/i.test(error.message)) {
      throw new ScanError(422, 'Twitch restricted access to this chat replay. Try a public VOD.');
    }
    throw new ScanError(502, 'Twitch chat replay is temporarily unavailable. Try again later.');
  }
}

module.exports = { prepareScan, scan, ScanError };
