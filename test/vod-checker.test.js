const test = require('node:test');
const assert = require('node:assert/strict');
const { detect, publicResult } = require('../server/vod-checker/detect');
const { prepareScan } = require('../server/vod-checker/fetcher');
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
  for (const [normal, extra] of [[2, 7], [450, 250]]) {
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
  const messages = [...baseline(2), ...windowAt(170, 9, 'LULW', 'fan'), ...windowAt(175, 16, 'NO WAY clip this', 'viewer')];
  const result = detect(vod, messages);
  assert.equal(result.spikes.length, 1);
  const [spike] = result.spikes;
  assert.equal(spike.chatSeconds, 175);
  assert.equal(spike.chattersPerMinute, 216);
  assert.equal(spike.start, 155);
  assert.equal(spike.end, 192.5);
  assert.ok(spike.keywords.includes('LULW'));
  assert.ok(spike.keywords.includes('NO WAY'));
  assert.equal(detect(vod, [...messages, ...windowAt(185, 16, 'NO WAY', 'other')]).spikes.length, 2);
  assert.equal(publicResult({ ...result, spikes: Array(5).fill(spike) }).spikes.length, 3);
});

test('clip selection favors independent requests over one viewer repeating across windows', () => {
  const chatter = [...baseline(2)];
  for (const offset of [75, 80, 255, 260]) {
    chatter.push(...windowAt(offset, 8, 'NO WAY LULW', 'fan'));
    chatter.push({ offset, text: 'clip this', user: offset === 260 ? 'another-viewer' : 'viewer', emotes: [] });
  }
  const { spikes } = detect(vod, chatter);
  assert.deepEqual(spikes.map(spike => [spike.chatSeconds, spike.clipRequests]), [[255, 2], [75, 1]]);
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
    prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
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
    prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
    getStore: () => ({ get: async () => null, claim: async () => 'claimed', finish: async () => {} }),
    scanVod: async (_, { onProgress }) => {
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

test('a partial scan is returned with its warning but not cached', async () => {
  const { EventEmitter } = require('node:events');
  const { createHandler } = require('../api/vod');
  for (const throttled of [true, false]) {
    let cached;
    const handler = createHandler({
      prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
      getStore: () => ({
        get: async () => null,
        claim: async () => 'claimed',
        finish: async (id, lease, result) => { cached = result; }
      }),
      scanVod: async () => ({ vodId: '12345', spikes: [], incomplete: throttled, throttled }),
      review: async () => {}
    });
    const req = Object.assign(new EventEmitter(), {
      method: 'POST', url: '/api/vod', body: { vod: '12345' },
      headers: { 'x-vercel-forwarded-for': '127.0.0.1' }, socket: { remoteAddress: '127.0.0.1' }
    });
    let body;
    const res = Object.assign(new EventEmitter(), { setHeader() {}, end(chunk) { body = JSON.parse(chunk); } });
    await handler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(body.throttled, throttled);
    assert.equal(cached === undefined, throttled);
  }
});

test('metadata offers a five-hour window only for longer VODs and validates both ends', async () => {
  const metadata = lengthSeconds => ({
    fetchImpl: async () => Response.json({ data: { video: { id: '12345', lengthSeconds } } })
  });
  const short = { ...metadata(2700), short: true };
  assert.equal((await prepareScan('12345', undefined, short)).end, 900);
  assert.equal((await prepareScan('12345', 1800, short)).end, 2700);
  await assert.rejects(prepareScan('12345', 1801, short), { status: 422 });
  await assert.rejects(prepareScan('12345', 0, { ...metadata(899), short: true }), { status: 422 });
  const cap = 18_000;
  for (const length of [cap - 1, cap]) {
    const window = await prepareScan('12345', undefined, metadata(length));
    assert.equal(window.start, 0);
    assert.equal(window.end, length);
  }
  const long = metadata(cap + 700);
  assert.deepEqual(await prepareScan('12345', undefined, long), {
    vodId: '12345', duration: cap + 700, maxStart: 700, windowRequired: true
  });
  assert.equal((await prepareScan('12345', 0, long)).end, cap);
  assert.equal((await prepareScan('12345', 700, long)).end, cap + 700);
  await assert.rejects(prepareScan('12345', 701, long), { status: 422 });
});

test('a window uses relative buckets and absolute spike and clip timestamps', () => {
  const start = 901;
  const end = start + vod.lengthSeconds;
  const messages = [
    ...baseline(2).map(message => ({ ...message, offset: message.offset + start })),
    ...windowAt(start + 160, 12, 'NO WAY', 'fan'),
    ...windowAt(start - 1, 12, 'NO WAY', 'early'),
    ...windowAt(end, 12, 'NO WAY', 'late')
  ];
  const result = detect({ ...vod, lengthSeconds: end + 500 }, messages, { start, end });
  assert.equal(result.buckets.length, 72);
  assert.equal(result.buckets[0], 2);
  assert.equal(result.buckets[32], 14);
  assert.equal(result.spikes.length, 1);
  assert.equal(result.spikes[0].chatSeconds, start + 160);
  assert.ok(result.spikes[0].start >= start && result.spikes[0].end <= end);
});

test('window discovery skips the quota and distinct starts read their own saved scans', async () => {
  const { EventEmitter } = require('node:events');
  const { createHandler } = require('../api/vod');
  const cache = new Map();
  const claims = [];
  const reviewed = [];
  const handler = createHandler({
    prepare: async (_, start) => start === undefined
      ? { vodId: vod.id, duration: 19_000, maxStart: 1000, windowRequired: true }
      : { vod, start, end: start + 18_000 },
    getStore: () => ({
      get: async key => cache.get(key),
      claim: async key => { claims.push(key); return 'claimed'; },
      finish: async (key, _, result) => { cache.set(key, result); }
    }),
    scanVod: async (_, { window }) => ({ vodId: vod.id, scanStart: window.start, spikes: [{ seconds: window.start }] }),
    review: async result => {
      reviewed.push(result.scanStart);
      result.aiReviewNote = `Review the spike at ${result.scanStart} seconds.`;
    }
  });
  async function request(method, start, minutes) {
    const req = Object.assign(new EventEmitter(), {
      method, url: '/api/vod?v=12345' + (start === undefined ? '' : '&start=' + start) + (minutes ? '&minutes=' + minutes : ''),
      body: { vod: vod.id, start, minutes }, headers: { 'x-vercel-forwarded-for': '127.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' }
    });
    let value;
    const res = Object.assign(new EventEmitter(), {
      setHeader() {},
      end(body) { value = JSON.parse(body); }
    });
    await handler(req, res);
    return { status: res.statusCode, value };
  }
  assert.equal((await request('POST')).value.windowRequired, true);
  assert.deepEqual(claims, []);
  assert.equal((await request('POST', 0.5)).status, 400);
  const initial = await request('POST', 0);
  assert.equal(initial.value.scanStart, 0);
  assert.equal(initial.value.aiReviewNote, 'Review the spike at 0 seconds.');
  assert.equal((await request('POST', 3)).value.scanStart, 3);
  assert.deepEqual(await request('GET', 0), initial);
  assert.equal((await request('GET', 3)).value.scanStart, 3);
  assert.equal((await request('GET')).status, 404);
  assert.deepEqual(claims, ['12345:0', '12345:3']);
  assert.deepEqual(reviewed, [0, 3]);
  assert.equal((await request('GET', 0, 15)).status, 404);
  assert.equal((await request('POST', 0, 30)).status, 400);
  assert.equal((await request('POST', 0, 15)).value.minutes, 15);
  assert.equal((await request('GET', 0, 15)).value.minutes, 15);
  assert.equal((await request('GET', 0)).value.minutes, undefined);
});

test('QA requires a valid credential and has a separate five-scan daily allowance', async t => {
  const { EventEmitter } = require('node:events');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createHandler } = require('../api/vod');
  const { createStore } = require('../server/vod-checker/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipspike-qa-test-'));
  const token = 'a'.repeat(64);
  const secondary = 'c'.repeat(64);
  const saved = { VOD_QA_TOKEN: process.env.VOD_QA_TOKEN, VOD_QA_SECONDARY_TOKEN: process.env.VOD_QA_SECONDARY_TOKEN };
  process.env.VOD_QA_TOKEN = token;
  process.env.VOD_QA_SECONDARY_TOKEN = secondary;
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true });
  });
  const store = createStore({ VOD_CACHE_FILE: path.join(dir, 'quota.json') });
  const handler = createHandler({
    getStore: () => store,
    prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
    scanVod: async id => ({ vodId: id, spikes: [] })
  });
  async function request(id, authorization, ip = '127.0.0.1') {
    const req = Object.assign(new EventEmitter(), {
      method: 'POST', url: '/api/vod', body: { vod: String(id) },
      headers: authorization === undefined ? {} : { authorization },
      socket: { remoteAddress: ip }
    });
    const res = Object.assign(new EventEmitter(), { setHeader() {}, end() {} });
    await handler(req, res);
    return res.statusCode;
  }
  assert.equal(await request(10000, 'Bearer ' + 'b'.repeat(64)), 401);
  for (const id of [10000, 10001]) assert.equal(await request(id), 200);
  assert.equal(await request(10002), 429);
  for (const id of [10002, 10003, 10004, 10005, 10006]) {
    assert.equal(await request(id, 'Bearer ' + (id % 2 ? secondary : token)), 200);
  }
  for (const credential of [token, secondary]) {
    assert.equal(await request(10007, 'Bearer ' + credential, '127.0.0.2'), 429);
  }
  assert.equal(await request(10007), 429);
  assert.equal(await request(10007, undefined, '127.0.0.2'), 200);
});

test('viewer beta enriches the same three picks without AI and keeps the cached scan reusable', async () => {
  const { EventEmitter } = require('node:events');
  const { createHandler } = require('../api/vod');
  const spikes = [30, 70, 110, 150].map(seconds => ({ seconds, start: seconds - 10, end: seconds + 10 }));
  const base = { vodId: '12345', duration: 360, scanStart: 0, scanEnd: 360, spikes };
  let cache;
  let lookups = 0;
  const handler = createHandler({
    prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
    getStore: () => ({
      get: async () => cache,
      claim: async () => 'claimed',
      finish: async (_, __, result) => { cache = result; }
    }),
    scanVod: async () => ({ ...base }),
    nominate: async (id, { start, end, fixed, signal }) => {
      lookups++;
      assert.equal(id, '12345');
      assert.equal(start, 0);
      assert.equal(end, 360);
      assert.deepEqual(fixed, spikes.slice(0, 3).map(({ start, end }) => ({ start, end })));
      assert.equal(signal.aborted, false);
      if (lookups === 2) throw Error('Twitch unavailable');
      return { slug: 'Test-ViewerClip', title: 'The comeback', start: 200, end: 225, nominators: 2 };
    },
    review: async () => assert.fail('Viewer beta should skip the AI pass')
  });
  async function invoke(method, query, body) {
    const req = Object.assign(new EventEmitter(), {
      method, url: '/api/vod' + query, body,
      headers: {}, socket: { remoteAddress: '127.0.0.1' }
    });
    let data;
    const res = Object.assign(new EventEmitter(), { setHeader() {}, end(chunk) { data = JSON.parse(chunk); } });
    await handler(req, res);
    assert.equal(res.statusCode, 200);
    return data;
  }
  const opted = await invoke('POST', '', { vod: '12345', viewer: true, fourth: true });
  assert.deepEqual(opted.fourthSpike, spikes[3]);
  assert.deepEqual(opted.spikes, spikes.slice(0, 3));
  assert.deepEqual(opted.viewerSuggestion, { slug: 'Test-ViewerClip', title: 'The comeback', start: 200, end: 225 });
  assert.deepEqual(cache, base);
  const standard = await invoke('GET', '?v=12345');
  assert.deepEqual(standard.spikes, opted.spikes);
  assert.equal(standard.viewerSuggestion, undefined);
  assert.equal(standard.fourthSpike, undefined);
  const extra = await invoke('GET', '?v=12345&fourth=1');
  assert.deepEqual(extra.spikes, standard.spikes);
  assert.deepEqual(extra.fourthSpike, spikes[3]);
  assert.equal(extra.viewerSuggestion, undefined);
  assert.equal(lookups, 1);
  const fallback = await invoke('GET', '?v=12345&viewer=1');
  assert.equal(fallback.viewerStatus, 'unavailable');
  cache = { ...base, spikes: spikes.slice(0, 3) };
  assert.equal((await invoke('GET', '?v=12345&fourth=1')).fourthSpike, null);
  assert.deepEqual(fallback.spikes, opted.spikes);
});

// A burst where the reaction is carried only by the given message.
const reactionBurst = (text) => [...baseline(2), ...windowAt(160, 12, text, 'fan')];

test('a 7TV emote counts as a reaction when its name is known', () => {
  assert.equal(detect(vod, reactionBurst('xdd')).spikes.length, 0);
  assert.equal(detect(vod, reactionBurst('xdd'), { emotes: new Set(['xdd']) }).spikes.length, 1);
});

test('hype phrases count as reactions in the web checker', () => {
  for (const text of ['LETS GOOO', 'let’s go', 'holy belt']) {
    assert.equal(detect(vod, reactionBurst(text)).spikes.length, 1, text);
  }
  assert.equal(detect(vod, reactionBurst('lets gossip about holidays')).spikes.length, 0);
});

test('a failed emote lookup does not fail the scan', async (t) => {
  const { scan } = require('../server/vod-checker/fetcher');
  const edges = reactionBurst('NO WAY LULW').map((message, index) => ({ node: {
    id: `m${index}`, contentOffsetSeconds: message.offset,
    commenter: { login: message.user }, message: { fragments: [{ text: message.text }] }
  } })).sort((a, b) => a.node.contentOffsetSeconds - b.node.contentOffsetSeconds);
  let emoteLookups = 0;
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).startsWith('https://7tv.io/')) {
      emoteLookups += 1;
      throw new Error('7TV is down');
    }
    return Response.json({ data: { video: { comments: { edges, pageInfo: { hasNextPage: true } } } } });
  });
  const result = await scan('12345', { window: { vod: { ...vod, channelId: '42' }, start: 0, end: vod.lengthSeconds } });
  assert.equal(emoteLookups, 2);
  assert.equal(result.spikes.length, 1);
});

test('bounded replay slices cover the same window without duplicate chat or extra workers', async () => {
  const comments = Array.from({ length: 31 }, (_, index) => ({
    id: 'row-' + index, contentOffsetSeconds: index * 60
  }));
  let inFlight = 0;
  let peak = 0;
  const requested = [];
  const fetchImpl = async (_, { body }) => {
    const offset = JSON.parse(body).variables.contentOffsetSeconds;
    requested.push(offset);
    peak = Math.max(peak, ++inFlight);
    await new Promise(resolve => setImmediate(resolve));
    inFlight--;
    const remaining = comments.filter(row => row.contentOffsetSeconds >= offset);
    return Response.json({ data: { video: { comments: {
      edges: remaining.slice(0, 6).map(node => ({ node })),
      pageInfo: { hasNextPage: remaining.length > 6 }
    } } } });
  };
  const rows = await fetchChat('12345', { end: 1800, workers: 2, sliceSeconds: 300, fetchImpl });
  assert.deepEqual(rows.map(row => row.id), comments.slice(0, -1).map(row => row.id));
  assert.equal(peak, 2);
  assert.deepEqual(requested.sort((a, b) => a - b), [0, 300, 600, 900, 1200, 1500]);
});

test('a missing replay slice ranks only the longest contiguous covered range', async t => {
  const { scan } = require('../server/vod-checker/fetcher');
  const edges = offset => [{ node: {
    id: 'row' + offset, contentOffsetSeconds: offset, commenter: { login: 'chat' },
    message: { fragments: [{ text: 'nice' }] }
  } }];
  const page = ({ variables }) => {
    const start = variables.contentOffsetSeconds;
    const boundary = start === 300 ? 301 : start + 300;
    return { data: { video: { comments: {
      edges: [...edges(start), ...edges(boundary)], pageInfo: { hasNextPage: start !== 300 }
    } } } };
  };
  t.mock.method(globalThis, 'fetch', async (url, { body } = {}) => {
    if (String(url).startsWith('https://7tv.io/')) return Response.json({ emotes: [] });
    const query = JSON.parse(body);
    return Response.json(Array.isArray(query) ? query.map(page) : page(query));
  });
  const result = await scan('12345', { window: { vod: { ...vod, lengthSeconds: 1200 }, start: 0, end: 1200 } });
  assert.equal(result.scanStart, 600);
  assert.equal(result.scanEnd, 1200);
  assert.equal(result.incomplete, true);
  assert.deepEqual(result.replayFallback, { requestedStart: 0, requestedEnd: 1200 });
});

test('a failed scan does not use up a daily slot, up to three times, but a cancelled one does', async t => {
  const { EventEmitter } = require('node:events');
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createHandler } = require('../api/vod');
  const { createStore } = require('../server/vod-checker/store');
  const { ScanError } = require('../server/vod-checker/fetcher');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipspike-refund-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const store = createStore({ VOD_CACHE_FILE: path.join(dir, 'quota.json') });
  let outcome;
  const handler = createHandler({
    getStore: () => store,
    prepare: async () => ({ vod, start: 0, end: vod.lengthSeconds }),
    review: async () => {},
    scanVod: async (id, { signal }) => {
      if (outcome === 'fail') throw new ScanError(504, 'The chat scan timed out.');
      if (outcome === 'cancel') {
        signal.throwIfAborted();
        return new Promise((resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          res.destroyed = true;
          res.emit('close');
        });
      }
      return { vodId: id, spikes: [] };
    }
  });
  let res;
  async function request(id, next, ip = '127.0.0.1') {
    outcome = next;
    const req = Object.assign(new EventEmitter(), {
      method: 'POST', url: '/api/vod', body: { vod: String(id) }, headers: {}, socket: { remoteAddress: ip }
    });
    res = Object.assign(new EventEmitter(), { setHeader() {}, end() {} });
    await handler(req, res);
    return res.statusCode;
  }
  for (const id of [20000, 20001, 20002]) assert.equal(await request(id, 'fail'), 504);
  assert.equal(await request(20003, 'ok'), 200);
  assert.equal(await request(20004, 'fail'), 504);
  assert.equal(await request(20005, 'ok'), 429);

  await request(20006, 'cancel', '127.0.0.2');
  assert.equal(await request(20007, 'ok', '127.0.0.2'), 200);
  assert.equal(await request(20008, 'ok', '127.0.0.2'), 429);
});

test('saved scans last 90 days and partial scans last five minutes', async t => {
  const fs = require('node:fs');
  const os = require('node:os');
  const path = require('node:path');
  const { createStore } = require('../server/vod-checker/store');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipspike-retention-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1) });
  const day = 86_400_000;
  const store = createStore({ VOD_CACHE_FILE: path.join(dir, 'cache.json') });
  for (const [id, result] of [['1', { vodId: '1' }], ['2', { vodId: '2', replayFallback: {} }]]) {
    assert.equal(store.claim(id, 'visitor', id, 60), 'claimed');
    store.finish(id, id, result);
    assert.deepEqual(store.get(id), result);
  }
  t.mock.timers.tick(300_001);
  assert.equal(store.get('2'), null);
  t.mock.timers.setTime(Date.UTC(2026, 0, 1) + 89 * day);
  assert.deepEqual(store.get('1'), { vodId: '1' });
  t.mock.timers.setTime(Date.UTC(2026, 0, 1) + 90 * day + 1);
  assert.equal(store.get('1'), null);

  const commands = [];
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    commands.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ result: 1 }) };
  });
  const redis = createStore({ UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'test' });
  await redis.finish('1', 'lease', { vodId: '1' });
  await redis.finish('2', 'lease', { vodId: '2', replayFallback: {} });
  // EVAL, script, key count, result key, lock key, lease, result, seconds, refund limit
  assert.deepEqual(commands.map(command => command[7]), [90 * 86400, 300]);
});
