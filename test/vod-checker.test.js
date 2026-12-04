const test = require('node:test');
const assert = require('node:assert/strict');
const { detect, publicResult } = require('../server/vod-checker/detect');
const { fetchChat, fetchVodInfo } = require('../lib/twitch-vod');

const vod = { id: '12345', title: 'Simulated replay', lengthSeconds: 360 };
function windowAt(offset, count, text = 'hello', prefix = 'user') {
  return Array.from({ length: count }, (_, index) => ({
    offset, text, user: prefix + index, emotes: []
  }));
}

function baseline(count) {
  return Array.from({ length: 72 }, (_, index) => windowAt(index * 5, count)).flat();
}

test('steady chatter is quiet and adaptive scoring catches sparse and busy stream spikes', () => {
  assert.equal(detect(vod, baseline(2)).spikes.length, 0);
  for (const [normal, extra] of [[2, 7], [450, 65]]) {
    const result = detect(vod, [...baseline(normal), ...windowAt(160, extra, 'NO WAY LULW', 'fan')]);
    assert.equal(result.spikes.length, 1);
    const [spike] = result.spikes;
    assert.equal(spike.chatSeconds, 160);
    assert.equal(spike.chattersPerMinute, (normal + extra) * 12);
    assert.ok(spike.start < spike.seconds && spike.seconds < spike.end);
    assert.ok(spike.keywords.includes('NO WAY'));
  }
});

test('known bots, commands, and a single account repeating emotes cannot create a spike', () => {
  const spam = Array.from({ length: 400 }, (_, index) => [
    { offset: 155, user: 'NightBot', text: 'CLIP IT', emotes: [] },
    { offset: 155, user: `command${index}`, text: ' !clip', emotes: [] },
    { offset: 155, user: index % 2 ? 'Spammer' : 'spammer', text: 'LULW LULW', emotes: ['LULW'] }
  ]).flat();
  const result = detect(vod, [...baseline(2), ...spam]);
  assert.equal(result.spikes.length, 0);
  assert.equal(result.buckets[31], 3);
});

test('nearby bursts merge and retain peak velocity, both keywords and the tail', () => {
  const messages = [...baseline(2), ...windowAt(140, 9, 'LULW', 'fan'), ...windowAt(175, 16, 'NO WAY', 'viewer')];
  const result = detect(vod, messages);
  assert.equal(result.spikes.length, 1);
  const [spike] = result.spikes;
  assert.equal(spike.chatSeconds, 175);
  assert.equal(spike.chattersPerMinute, 216);
  assert.equal(spike.start, 117);
  assert.equal(spike.end, 192);
  assert.ok(spike.keywords.includes('LULW'));
  assert.ok(spike.keywords.includes('NO WAY'));
  assert.equal(detect(vod, messages, { mergeSeconds: 30 }).spikes.length, 2);
  assert.equal(publicResult({ ...result, spikes: Array(5).fill(spike) }).spikes.length, 3);
});

test('a failing Twitch replay slice cancels its in-flight siblings', async () => {
  let cancelled = false;
  const fetchImpl = async (_, { body, signal }) => {
    const { variables } = JSON.parse(body);
    if (variables.contentOffsetSeconds === 0) {
      return new Response(JSON.stringify({ errors: [{ message: 'Unavailable' }] }));
    }
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => {
      cancelled = true;
      reject(signal.reason);
    }, { once: true }));
  };
  await assert.rejects(fetchChat('12345', { end: 600, workers: 2, fetchImpl }), /Unavailable/);
  assert.equal(cancelled, true);
});

test('cancellation interrupts Twitch rate-limit backoff', async () => {
  const controller = new AbortController();
  let attempts = 0;
  const pending = fetchVodInfo('12345', {
    signal: controller.signal,
    fetchImpl: async () => {
      attempts++;
      return new Response(null, { status: 429, headers: { 'Retry-After': '120' } });
    }
  });
  setImmediate(() => controller.abort());
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(attempts, 1);
});

test('disconnecting a scan aborts the work and releases its lease', async () => {
  const { EventEmitter } = require('node:events');
  const { createHandler } = require('../api/vod');
  const req = Object.assign(new EventEmitter(), {
    method: 'POST', url: '/api/vod', body: { vod: '12345' },
    headers: { 'x-vercel-forwarded-for': '127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' }
  });
  const res = Object.assign(new EventEmitter(), {
    setHeader() {},
    end() { assert.fail('The client already disconnected'); }
  });
  let finished = false;
  const handler = createHandler({
    getStore: () => ({
      get: async () => null,
      claim: async () => 'claimed',
      finish: async (id, lease, result) => {
        assert.equal(id, '12345');
        assert.ok(lease);
        assert.equal(result, undefined);
        finished = true;
      }
    }),
    scanVod: (_, { signal }) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      res.destroyed = true;
      res.emit('close');
    })
  });
  await handler(req, res);
  assert.equal(finished, true);
  assert.equal(res.listenerCount('close'), 0);
});

test('opt-in scan progress streams before the result while legacy clients still receive JSON', async () => {
  const { EventEmitter } = require('node:events');
  const { createHandler } = require('../api/vod');
  const handler = createHandler({
    getStore: () => ({ get: async () => null, claim: async () => 'claimed', finish: async () => {} }),
    scanVod: async (_, { onProgress }) => {
      onProgress?.({ stage: 'metadata' });
      onProgress?.({ stage: 'scoring' });
      return { vodId: '12345', spikes: [] };
    }
  });
  for (const accept of ['application/x-ndjson', 'application/json']) {
    const req = Object.assign(new EventEmitter(), {
      method: 'POST', url: '/api/vod', body: { vod: '12345' },
      headers: { accept, 'x-vercel-forwarded-for': '127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' }
    });
    const headers = new Map();
    const chunks = [];
    const res = Object.assign(new EventEmitter(), {
      setHeader(name, value) { headers.set(name, value); },
      write(chunk) { chunks.push(chunk); },
      end(chunk) { chunks.push(chunk); }
    });
    await handler(req, res);
    if (accept === 'application/x-ndjson') {
      assert.match(headers.get('Content-Type'), /ndjson/);
      const [metadata, scoring, result] = chunks.map(JSON.parse);
      assert.equal(metadata.progress.stage, 'metadata');
      assert.equal(scoring.progress.stage, 'scoring');
      assert.equal(result.status, 200);
      assert.equal(result.vodId, '12345');
    } else {
      assert.equal(chunks.length, 1);
      assert.equal(res.statusCode, 200);
      assert.equal(JSON.parse(chunks[0]).vodId, '12345');
    }
  }
});
