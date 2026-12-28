const { createHash, randomUUID, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const { parseVodUrl, fetchViewerNomination } = require('../lib/twitch-vod');
const { createStore } = require('../server/vod-checker/store');
const { publicResult } = require('../server/vod-checker/detect');
const { prepareScan, scan, ScanError } = require('../server/vod-checker/fetcher');
const { addReviewNote } = require('../server/vod-checker/ai-review');

function createHandler({ getStore = createStore, scanVod = scan, prepare = prepareScan, review = addReviewNote, nominate = fetchViewerNomination } = {}) {
  return async function handler(req, res) {
    const started = performance.now();
    const origin = req.headers.origin;
    let streaming = false;
    const allowed = ['https://clipspike.com', 'https://www.clipspike.com'];
    if (!process.env.VERCEL) allowed.push('http://localhost:8080', 'http://127.0.0.1:8080');
    res.setHeader('X-ClipSpike-Replay', '2');
    res.setHeader('Vary', 'Origin');
    res.setHeader('Cache-Control', 'no-store');
    const send = (status, value) => {
      if (streaming) {
        res.end(JSON.stringify({ status, ...value }) + '\n');
        return;
      }
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify(value));
    };
    if (origin && !allowed.includes(origin)) return send(403, { error: 'Origin is not allowed.' });
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.statusCode = 204;
      return res.end();
    }
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST, OPTIONS');
      return send(405, { error: 'Use GET or POST.' });
    }
    let betaDeadline;
    try {
      const url = new URL(req.url, 'http://localhost');
      const value = req.method === 'GET' ? url.searchParams.get('v') : req.body?.vod;
      const id = typeof value === 'string' && value.length <= 256 ? parseVodUrl(value)?.id.replace(/^0+/, '') : null;
      if (!id || id.length < 5 || id.length > 18) return send(400, { error: 'Enter a Twitch VOD URL or numeric VOD ID.' });

      const rawStart = req.method === 'GET' ? url.searchParams.get('start') ?? undefined : req.body?.start;
      const start = req.method === 'GET' && /^\d+$/.test(rawStart ?? '') ? Number(rawStart) : rawStart;
      if (start !== undefined && (!Number.isSafeInteger(start) || start < 0)) {
        return send(400, { error: 'Enter a valid window start in whole seconds.' });
      }
      const minutes = req.method === 'GET' ? url.searchParams.get('minutes') ?? undefined : req.body?.minutes;
      const short = minutes === (req.method === 'GET' ? '15' : 15);
      if (minutes !== undefined && !short) return send(400, { error: 'Invalid scan length.' });
      const authorization = req.headers.authorization;
      const presented = typeof authorization === 'string' && /^Bearer ([a-f0-9]{64})$/.exec(authorization)?.[1];
      const qaTokens = [process.env.VOD_QA_TOKEN, process.env.VOD_QA_SECONDARY_TOKEN];
      const qa = req.method === 'POST' && presented && qaTokens.some(token =>
        /^[a-f0-9]{64}$/.test(token ?? '') && timingSafeEqual(Buffer.from(presented), Buffer.from(token)));
      if (req.method === 'POST' && authorization !== undefined && !qa) {
        return send(401, { error: 'Invalid QA credential.' });
      }
      const fourth = req.method === 'GET' ? url.searchParams.get('fourth') === '1' : req.body?.fourth === true;
      const viewerBeta = req.method === 'GET' ? url.searchParams.get('viewer') === '1' : req.body?.viewer === true;
      if (viewerBeta) betaDeadline = AbortSignal.timeout(61_000);
      async function present(result, requestSignal) {
        const data = publicResult(result);
        if (short) data.minutes = 15;
        if (fourth) data.fourthSpike = result.spikes[3] ?? null;
        if (!viewerBeta) return data;
        delete data.aiReviewNote;
        delete data.aiSuggestion;
        if (data.spikes.length < 3) return { ...data, viewerStatus: 'insufficient-spikes' };
        const remaining = Math.floor(63_000 - (performance.now() - started));
        if (remaining <= 0 || requestSignal?.aborted || res.destroyed) return { ...data, viewerStatus: 'unavailable' };
        const timeout = AbortSignal.timeout(Math.min(4_000, remaining));
        const signal = requestSignal ? AbortSignal.any([timeout, requestSignal]) : timeout;
        try {
          const start = data.scanStart ?? 0;
          const end = data.scanEnd ?? data.duration;
          const fixed = data.spikes.map(spike => ({
            start: spike.start ?? Math.max(start, spike.seconds - 20),
            end: spike.end ?? Math.min(end, spike.seconds + 15)
          }));
          const candidate = await nominate(id, { start, end, fixed, signal });
          if (!candidate) return { ...data, viewerStatus: 'not-found' };
          const { slug, title, start: clipStart, end: clipEnd } = candidate;
          return { ...data, viewerSuggestion: { slug, title, start: clipStart, end: clipEnd } };
        } catch {
          return { ...data, viewerStatus: 'unavailable' };
        }
      }
      const scanKey = short ? `${id}:${start ?? 0}:15` : start === undefined ? id : `${id}:${start}`;
      const store = getStore();
      const cached = await store.get(scanKey, req.method === 'GET');
      if (cached) {
        if (req.method === 'GET') res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60');
        return send(200, await present(cached));
      }
      if (req.method === 'GET') return send(404, { error: 'There is no cached scan for this VOD. Select Find chat spikes to scan it.' });

      const ip = process.env.VERCEL ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() : req.socket?.remoteAddress;
      if (!ip || !isIP(ip)) return send(503, { error: 'Could not start this scan. Try again later.' });
      const now = Date.now();
      const day = Math.floor(now / 86_400_000);
      const remaining = Math.ceil(((day + 1) * 86_400_000 - now) / 1000);
      const visitor = qa ? `qa:${day}` : createHash('sha256').update(`${day}:${ip}`).digest('hex');
      const pro = !qa && require('../server/vod-checker/beta').valid(req.body?.betaPass);
      const lease = randomUUID();
      const work = (async () => {
        const cancel = new AbortController();
        const scanSignal = betaDeadline ? AbortSignal.any([cancel.signal, betaDeadline]) : cancel.signal;
        const streamRequested = req.headers.accept === 'application/x-ndjson';
        let lastUpdate = 0;
        const onProgress = streamRequested ? progress => {
          if (cancel.signal.aborted) return;
          const now = Date.now();
          if (progress.stage === 'chat' && streaming && now - lastUpdate < 400) return;
          if (!streaming) {
            res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
            streaming = true;
          }
          lastUpdate = now;
          res.write(JSON.stringify({ progress }) + '\n');
        } : undefined;
        const onClose = () => cancel.abort();
        res.once('close', onClose);
        req.once('error', onClose);
        if (req.aborted || res.destroyed) onClose();
        let result;
        let claimed = false;
        try {
          cancel.signal.throwIfAborted();
          const window = await prepare(id, start, { short, signal: AbortSignal.any([scanSignal, AbortSignal.timeout(10_000)]) });
          cancel.signal.throwIfAborted();
          if (window.windowRequired) return send(200, window);
          const claim = await store.claim(scanKey, visitor, lease, remaining, qa || pro ? 5 : 2);
          if (claim === 'limited') {
            res.setHeader('Retry-After', remaining);
            return send(429, { error: qa ? 'The QA allowance of 5 new scans resets at midnight UTC.' : pro ? 'Your 5 Pro scans reset at midnight UTC.' : 'You’ve used your 2 new scans for today. Cached results and samples are still available. Scans reset at midnight UTC.' });
          }
          if (claim === 'cached') {
            const result = await store.get(scanKey);
            if (result) return send(200, await present(result, cancel.signal));
          }
          if (claim !== 'claimed') return send(409, { error: 'This window is already being scanned. Try again in a minute.' });
          claimed = true;
          onProgress?.({ stage: 'metadata' });
          cancel.signal.throwIfAborted();
          result = await scanVod(id, { signal: scanSignal, onProgress, window });
          if (!viewerBeta) await review(result, { signal: cancel.signal });
        } finally {
          res.off('close', onClose);
          req.off('error', onClose);
          // A partial replay must not be served from the cache as if it were the whole one.
          // A scan that failed gives its daily slot back; one the visitor cancelled does not.
          if (claimed) await store.finish(scanKey, lease, result?.throttled ? undefined : result,
            result || cancel.signal.aborted ? undefined : visitor);
        }
        if (!res.destroyed) {
          const data = await present(result, cancel.signal);
          if (!res.destroyed) return send(200, data);
        }
      })();
      // Enqueue before awaiting the Redis claim so a disconnect cannot cut off
      // the asynchronous lease release, including a disconnect during claim.
      if (process.env.VERCEL) require('@vercel/functions').waitUntil(work.catch(() => {}));
      return await work;
    } catch (error) {
      if (res.destroyed) return;
      if (betaDeadline?.aborted) return send(504, { error: 'The chat scan timed out. Try another window or VOD.' });
      if (error instanceof ScanError) return send(error.status, { error: error.message });
      return send(503, { error: 'The spike finder is temporarily unavailable. Try again later.' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
