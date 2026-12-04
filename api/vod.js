const { createHash, randomUUID } = require('node:crypto');
const { isIP } = require('node:net');
const { parseVodUrl } = require('../lib/twitch-vod');
const { createStore } = require('../server/vod-checker/store');
const { publicResult } = require('../server/vod-checker/detect');
const { scan, ScanError } = require('../server/vod-checker/fetcher');

function createHandler({ getStore = createStore, scanVod = scan } = {}) {
  return async function handler(req, res) {
    const origin = req.headers.origin;
    let streaming = false;
    const allowed = ['https://clipspike.com', 'https://www.clipspike.com'];
    if (!process.env.VERCEL) allowed.push('http://localhost:8080', 'http://127.0.0.1:8080');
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
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.statusCode = 204;
      return res.end();
    }
    if (!['GET', 'POST'].includes(req.method)) {
      res.setHeader('Allow', 'GET, POST, OPTIONS');
      return send(405, { error: 'Use GET or POST.' });
    }
    try {
      const url = new URL(req.url, 'http://localhost');
      const value = req.method === 'GET' ? url.searchParams.get('v') : req.body?.vod;
      const id = typeof value === 'string' && value.length <= 256 ? parseVodUrl(value)?.id.replace(/^0+/, '') : null;
      if (!id || id.length < 5 || id.length > 18) return send(400, { error: 'Enter a Twitch VOD URL or numeric VOD ID.' });

      const store = getStore();
      const cached = await store.get(id);
      if (cached) {
        if (req.method === 'GET') res.setHeader('Vercel-CDN-Cache-Control', 'public, s-maxage=60');
        return send(200, publicResult(cached));
      }
      if (req.method === 'GET') return send(404, { error: 'There is no cached scan for this VOD. Select Find chat spikes to scan it.' });

      const ip = process.env.VERCEL ? req.headers['x-vercel-forwarded-for']?.split(',')[0].trim() : req.socket?.remoteAddress;
      if (!ip || !isIP(ip)) return send(503, { error: 'Could not start this scan. Try again later.' });
      const now = Date.now();
      const day = Math.floor(now / 86_400_000);
      const remaining = Math.ceil(((day + 1) * 86_400_000 - now) / 1000);
      const visitor = createHash('sha256').update(`${day}:${ip}`).digest('hex');
      const lease = randomUUID();
      const work = (async () => {
        const claim = await store.claim(id, visitor, lease, remaining);
        if (claim === 'limited') {
          res.setHeader('Retry-After', remaining);
          return send(429, { error: 'You’ve used your 2 new scans for today. Cached results and samples are still available. Scans reset at midnight UTC.' });
        }
        if (claim === 'cached') {
          const result = await store.get(id);
          if (result) return send(200, publicResult(result));
        }
        if (claim !== 'claimed') return send(409, { error: 'This VOD is already being scanned. Try again in a minute.' });

        const cancel = new AbortController();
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
        try {
          cancel.signal.throwIfAborted();
          result = await scanVod(id, { signal: cancel.signal, onProgress });
        } finally {
          res.off('close', onClose);
          req.off('error', onClose);
          await store.finish(id, lease, result);
        }
        if (!res.destroyed) return send(200, publicResult(result));
      })();
      // Enqueue before awaiting the Redis claim so a disconnect cannot cut off
      // the asynchronous lease release, including a disconnect during claim.
      if (process.env.VERCEL) require('@vercel/functions').waitUntil(work.catch(() => {}));
      return await work;
    } catch (error) {
      if (res.destroyed) return;
      if (error instanceof ScanError) return send(error.status, { error: error.message });
      return send(503, { error: 'The spike finder is temporarily unavailable. Try again later.' });
    }
  };
}

module.exports = createHandler();
module.exports.createHandler = createHandler;
