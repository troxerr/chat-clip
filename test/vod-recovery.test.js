const test = require('node:test');
const assert = require('node:assert/strict');
const { fetchChat } = require('../lib/twitch-vod');
const { scan } = require('../server/vod-checker/fetcher');

function replay(reply) {
  const calls = [];
  async function fetchImpl(url, { body }) {
    if (url.startsWith('https://7tv.io/')) return Response.json({ emotes: [] });
    const { variables } = JSON.parse(body);
    const offset = variables.contentOffsetSeconds;
    assert.deepEqual(variables, { videoID: '12345', contentOffsetSeconds: offset });
    calls.push(offset);
    const [rows, hasNextPage = true] = reply(offset, calls.length);
    const edges = rows.map(([id, contentOffsetSeconds]) => ({ node: {
      id, contentOffsetSeconds, commenter: { login: id }, message: { fragments: [{ text: 'hello' }] }
    } }));
    return Response.json({ data: { video: { comments: { edges, pageInfo: { hasNextPage } } } } });
  }
  const run = options => fetchChat('12345', {
    end: 300, workers: 1, retries: 0, recoverChat: true, emptyRetryDelaysMs: [0], fetchImpl, ...options
  });
  return { calls, fetchImpl, run };
}

test('a transient empty, dense or premature terminal page recovers at the same offset', async () => {
  for (const first of [[[]], [[['a', 0]]], [[['a', 0]], false]]) {
    const { calls, run } = replay((offset, n) => n === 1 ? first : [[['a', 0], ['b', 1], ['end', 300]]]);
    const rows = await run({ onMissingChat: assert.fail, onDensePage: assert.fail });
    assert.deepEqual(calls, [0, 0]);
    assert.deepEqual(rows.map(row => row.id), ['a', 'b']);
  }
});

test('persistent dense seconds retain distinct rows and exclude the uncertain second from coverage', async () => {
  const { run, calls } = replay((offset, n) => offset ? [[['b', 1], ['end', 300]]] : [[['a' + n, 0]]]);
  let dense = 0;
  const ranges = [];
  const rows = await run({ onDensePage: () => dense++, onCoveredRange: r => ranges.push([r.start, r.end]) });
  assert.deepEqual(calls, [0, 0, 1]);
  assert.equal(dense, 1);
  assert.deepEqual(ranges, [[1, 300]]);
  assert.equal(rows.length, 3);
  await assert.rejects(run({ maxComments: 1 }), { code: 'CHAT_LIMIT' });
});

test('repeated stale pages stop after bounded forward probes and report the gap once', async () => {
  const { run, calls } = replay(() => [[['a', 0], ['b', 10]]]);
  let missing = 0;
  await run({ onMissingChat: () => missing++ });
  assert.deepEqual(calls, [0, 10, 10, 11, 11, 41, 41, 71, 71]);
  assert.equal(missing, 1);
});

test('web fallback ranks the continuous suffix after a stall inside a single slice', async t => {
  const { fetchImpl } = replay(offset => {
    if (!offset) return [[['a', 0], ['b', 50]]];
    if (offset === 50) return [[['a', 0]]];
    return [[['c', 85], ['end', 300]]];
  });
  t.mock.method(globalThis, 'fetch', fetchImpl);
  const result = await scan('12345', { window: { vod: { id: '12345', lengthSeconds: 300 }, start: 0, end: 300 } });
  assert.deepEqual([result.scanStart, result.scanEnd, result.incomplete], [80, 300, true]);
  assert.deepEqual(result.replayFallback, { requestedStart: 0, requestedEnd: 300 });
});

test('abort interrupts recovery without another request', async () => {
  const controller = new AbortController();
  const { run, calls } = replay(() => [[]]);
  const pending = run({ signal: controller.signal, emptyRetryDelaysMs: [60000] });
  setImmediate(() => controller.abort());
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(calls, [0]);
});

test('empty replay workers share a single recovery budget', async () => {
  const { run, calls } = replay(() => [[], false]);
  let missing = 0;
  await run({ workers: 8, end: 18000, sliceSeconds: 900, onMissingChat: () => missing++ });
  assert.equal(missing, 1);
  assert.ok(calls.length <= 20 + 48);
});

test('a terminal probe must confirm the known last chat without revealing missing rows', async () => {
  for (const extra of [[], [['new', 42]]]) {
    const { run } = replay(offset => [[['a', 41], ...(offset ? extra : [])], false]);
    let missing = 0;
    await run({ onMissingChat: () => missing++ });
    assert.equal(missing, extra.length);
  }
});

test('overlapping identifiers bridge a dense boundary without double counting', async () => {
  const { run } = replay(offset => offset ? [[['a', 0], ['b', 1], ['end', 300]]] : [[['a', 0]]]);
  const ranges = [];
  const rows = await run({ onDensePage: assert.fail, onCoveredRange: r => ranges.push([r.start, r.end]) });
  assert.deepEqual(ranges, [[0, 300]]);
  assert.deepEqual(rows.map(row => row.id), ['a', 'b']);
});
