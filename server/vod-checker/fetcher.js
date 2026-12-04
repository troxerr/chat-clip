// The desktop and web scanners share Twitch's anonymous Client-ID and persisted
// replay query in lib/twitch-vod.js. Replace this adapter if Twitch changes it.
const { fetchVodInfo, fetchChat } = require('../../lib/twitch-vod');
const { detect } = require('./detect');

class ScanError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function scan(id, { signal, onProgress } = {}) {
  const deadline = AbortSignal.timeout(50_000);
  const options = {
    retries: 2,
    timeoutMs: 8_000,
    signal: signal ? AbortSignal.any([deadline, signal]) : deadline
  };
  try {
    onProgress?.({ stage: 'metadata' });
    const vod = await fetchVodInfo(id, options);
    if (vod.lengthSeconds > 5 * 3600) throw new ScanError(422, 'The free finder supports VODs up to 5 hours long.');
    if (!vod.lengthSeconds) throw new ScanError(422, 'This VOD is still processing. Try again once the replay is ready.');
    let incomplete = false;
    onProgress?.({ stage: 'chat', fraction: 0 });
    const messages = await fetchChat(id, {
      ...options, end: vod.lengthSeconds, workers: 4, maxComments: 250_000,
      onProgress: ({ fraction }) => onProgress?.({ stage: 'chat', fraction }),
      onDensePage: () => { incomplete = true; }
    });
    if (!messages.length) throw new ScanError(422, 'No public chat replay is available. Chat may be empty, disabled, or subscriber-only.');
    options.signal.throwIfAborted();
    onProgress?.({ stage: 'scoring' });
    return { ...detect(vod, messages), incomplete };
  } catch (error) {
    if (signal?.aborted || error instanceof ScanError) throw error;
    if (error.code === 'CHAT_LIMIT') throw new ScanError(422, 'This replay has too much chat to scan on the web. Try the desktop VOD scanner.');
    if (error.status === 429) throw new ScanError(503, 'Twitch is limiting chat replay requests. Try again later.');
    if (error.code === 'REPLAY_UNAVAILABLE') throw new ScanError(422, 'Twitch did not provide chat replay. Try a VOD with public chat.');
    if (deadline.aborted || ['TimeoutError', 'AbortError'].includes(error.name)) {
      throw new ScanError(504, 'The chat scan timed out. Try a shorter VOD or check back later.');
    }
    if (error.message.startsWith('That VOD was not found')) throw new ScanError(404, error.message);
    if (/subscriber|forbidden|unauthorized|returned 403/i.test(error.message)) {
      throw new ScanError(422, 'Twitch restricted access to this chat replay. Try a public VOD.');
    }
    throw new ScanError(502, 'Twitch chat replay is temporarily unavailable. Try again later.');
  }
}

module.exports = { scan, ScanError };
