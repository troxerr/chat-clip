const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve, extname, sep } = require('node:path');
const handleVod = require('../../api/vod');
const { scan } = require('./fetcher');
const { createStore } = require('./store');
const { publicResult } = require('./detect');

const preview = process.env.CLIPSPIKE_VOD_RANK_PREVIEW === '1';
const previewCache = process.env.VOD_RANK_PREVIEW_CACHE_FILE || join(tmpdir(), 'clipspike-vod-rank-preview.json');

function previewHandler(started) {
  const { benchmark } = require('../../tools/benchmark-vod-community.cjs');
  return handleVod.createHandler({
    getStore: () => createStore({ VOD_CACHE_FILE: previewCache }),
    async scanVod(id, options) {
      const result = await scan(id, options);
      if (options.viewerBeta || result.incomplete || result.spikes.length < 4 || options.signal.aborted) return result;
      options.onProgress?.({ stage: 'ranking', preview: publicResult(result) });
      const ranking = await benchmark({ id, startAt: options.window.start }, {
        prepared: { ...options.window, result },
        requestSignal: options.signal,
        started,
        postScanMs: 25_000,
        parallelMedia: true,
        earlyExit: true
      });
      if (ranking.swap && /^[a-zA-Z0-9_-]+$/.test(ranking.nominee?.slug ?? '')) {
        const { slug, start, end } = ranking.nominee;
        result.aiSuggestion = { slug, start, end };
      }
      return result;
    }
  });
}

const site = resolve(__dirname, '../../site');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/vod') {
      const started = performance.now();
      if (req.method === 'POST') {
        let body = '';
        for await (const chunk of req) {
          body += chunk;
          if (body.length > 1024) {
            res.writeHead(413).end();
            return;
          }
        }
        try { req.body = JSON.parse(body); } catch { req.body = {}; }
      }
      await (preview ? previewHandler(started) : handleVod)(req, res);
      return;
    }
    const file = resolve(site, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + sep)) {
      res.writeHead(404).end();
      return;
    }
    if (!url.pathname.endsWith('/') && !extname(file)) {
      await readFile(join(file, 'index.html'));
      res.writeHead(308, { Location: url.pathname + '/' + url.search }).end();
      return;
    }
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8080, 'localhost', () => console.log('http://localhost:8080/vod-checker/'));
