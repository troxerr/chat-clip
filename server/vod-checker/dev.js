const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { join, resolve, extname, sep } = require('node:path');
const handleVod = require('../../api/vod');

const site = resolve(__dirname, '../../site');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg' };

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/vod') {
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
      await handleVod(req, res);
      return;
    }
    if (url.pathname === '/vod-checker') {
      res.writeHead(308, { Location: '/vod-checker/' + url.search }).end();
      return;
    }
    const file = resolve(site, '.' + url.pathname + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!file.startsWith(site + sep)) {
      res.writeHead(404).end();
      return;
    }
    const body = await readFile(join(file));
    res.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(8080, 'localhost', () => console.log('http://localhost:8080/vod-checker/'));
