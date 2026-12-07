const assert = require('node:assert/strict');
const test = require('node:test');
const { addReviewNote } = require('../server/vod-checker/ai-review');

const env = { VERCEL_OIDC_TOKEN: 'test-token', VOD_AI_MODEL: 'gpt-4.1-nano' };
const makeResult = () => ({
  title: 'Private fixture title',
  vodId: '12345',
  spikes: Array.from({ length: 5 }, () => ({
    seconds: 60, start: 50, end: 80, chattersPerMinute: 120, score: 3, keywords: ['PRIVATE']
  }))
});

test('AI sends only aggregate data for visible spikes and adds a completed note', async () => {
  const result = makeResult();
  await addReviewNote(result, {
    env,
    request: async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(url, 'https://ai-gateway.vercel.sh/v1/responses');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      assert.equal(body.model, 'openai/gpt-4.1-nano');
      assert.equal(body.store, false);
      assert.deepEqual(JSON.parse(body.input).spikes, [1, 2, 3].map(rank => ({
        rank, seconds: 60, clipLength: 30, chattersPerMinute: 120, score: 3
      })));
      return Response.json({
        status: 'completed',
        output: [{ type: 'message', content: [{ type: 'output_text', text: 'Preview spike 1 first.' }] }]
      });
    }
  });
  assert.equal(result.aiReviewNote, 'Preview spike 1 first.');
});

test('provider failure, invalid output and disabled configuration preserve the scan', async () => {
  const result = makeResult();
  await addReviewNote(result, { env, request: async () => { throw new Error('offline'); } });
  await addReviewNote(result, { env, request: async () => Response.json({
    status: 'completed',
    output: [{ type: 'message', content: [{ type: 'output_text', text: 'x'.repeat(241) }] }]
  }) });
  let calls = 0;
  await addReviewNote(result, { env: {}, request: async () => { calls += 1; } });
  assert.equal(calls, 0);
  assert.deepEqual(result, makeResult());
});
