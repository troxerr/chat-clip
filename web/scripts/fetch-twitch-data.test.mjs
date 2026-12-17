// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { refreshTwitchSnapshot, requestTwitch } from './fetch-twitch-data.mjs'

test('Twitch requests honor the 429 reset and retry temporary server failures', async () => {
  const responses = [
    new Response(null, { status: 429, headers: { 'Ratelimit-Reset': '107' } }),
    new Response(null, { status: 503 }),
    Response.json({ data: [] }),
  ]
  const waits = []
  const result = await requestTwitch('https://api.twitch.tv/helix/clips', {}, {
    fetchImpl: async () => responses.shift(),
    now: () => 100_000,
    random: () => 0,
    wait: async (ms) => { waits.push(ms) },
  })
  assert.deepEqual(result, { data: [] })
  assert.deepEqual(waits, [7000, 1000])
})

test('a partial refresh keeps cached rows and classifications without marking those rows fresh', async () => {
  const fetchedAt = new Date(Date.now() - 3600_000).toISOString()
  const previous = {
    status: { streamers: { xqc: { matureLabels: ['SexualThemes'] } } },
    clips: {
      generatedAt: fetchedAt,
      clips: [{ id: 'cached', streamer: 'xQc', createdAt: fetchedAt }],
    },
  }
  const { status, clips } = await refreshTwitchSnapshot({
    clientId: 'test',
    clientSecret: 'test',
    readPrevious: async () => previous,
    request: async (address) => {
      const url = new URL(address)
      switch (url.pathname.split('/').at(-1)) {
        case 'token': return { access_token: 'test' }
        case 'streams': return { data: [] }
        case 'users': return { data: [{ id: '1', login: 'jynxzi' }, { id: '2', login: 'xqc' }] }
        case 'channels': return { data: [{ broadcaster_id: '1', content_classification_labels: [] }] }
        case 'clips':
          if (url.searchParams.get('broadcaster_id') === '2') throw new Error('temporary failure')
          return { data: [{ id: 'fresh', created_at: fetchedAt, duration: 30, view_count: 1 }] }
        default: throw new Error(`Unexpected fixture request ${url.pathname}`)
      }
    },
  })
  assert.deepEqual(status.streamers.xqc.matureLabels, ['SexualThemes'])
  assert.deepEqual(clips.partialChannels, ['xqc'])
  assert.equal(clips.clipFetchedAt.xqc, fetchedAt)
  assert.equal(clips.clipFetchedAt.jynxzi, clips.generatedAt)
  assert.deepEqual(clips.clips.map(({ id, matureLabels }) => ({ id, matureLabels })), [
    { id: 'fresh', matureLabels: [] },
    { id: 'cached', matureLabels: ['SexualThemes'] },
  ])
})
