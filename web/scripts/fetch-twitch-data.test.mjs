// @vitest-environment node
import assert from 'node:assert/strict'
import { test } from 'vitest'
import { readPublishedArchive, refreshArchive, refreshTwitchSnapshot, requestTwitch } from './fetch-twitch-data.mjs'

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
    readArchive: async () => [],
    archiveSeeds: [],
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

test('the archive starts empty only when it was never published', async () => {
  const read = (response) => readPublishedArchive({ fetchImpl: async () => response })
  assert.deepEqual(await read(new Response(null, { status: 404 })), [])
  assert.deepEqual(await read(Response.json({ clips: [{ id: 'old' }] })), [{ id: 'old' }])
  await assert.rejects(read(new Response(null, { status: 503 })), /HTTP 503/)
  await assert.rejects(read(Response.json({})), /invalid/)
})

test('archived clips update, survive a short absence, and retire after the grace period', async () => {
  const now = Date.parse('2026-12-28T00:00:00Z')
  const old = { streamer: 'xqc', game: 'Chess', matureLabels: [] }
  const row = (id, broadcaster = '1') => ({ id, broadcaster_id: broadcaster, game_id: '9', title: id, created_at: '2026-12-01T00:00:00Z', duration: 20, view_count: 50 })
  const options = {
    now,
    seeds: ['seed', 'unlabelled', 'deleted'],
    loginById: new Map([['1', 'xqc'], ['2', 'ninja']]),
    labelsFor: (login) => (login === 'xqc' ? ['Gambling'] : undefined),
    helixMany: async (path) => path === 'games' ? [{ id: '9', name: 'Go' }] : [row('live'), row('seed'), row('unlabelled', '2')],
  }
  const archive = [
    { ...old, id: 'live', views: 1 },
    { ...old, id: 'missing' },
    { ...old, id: 'gone', missingSince: '2026-12-20T00:00:00Z' },
  ]
  const result = await refreshArchive(archive, options)
  assert.deepEqual(result.map((clip) => clip.id), ['live', 'missing', 'seed'])
  assert.equal(result[0].views, 50)
  assert.deepEqual(result[0].matureLabels, ['Gambling'])
  assert.equal(result[1].missingSince, '2026-12-28T00:00:00.000Z')
  assert.equal(result[2].game, 'Go')

  const failed = await refreshArchive(archive, { ...options, helixMany: async () => { throw new Error('down') } })
  assert.deepEqual(failed, archive)
})

test('fetches the active Asmongold broadcaster while retaining its Twitch login', async () => {
  const { clips } = await refreshTwitchSnapshot({
    clientId: 'test',
    clientSecret: 'test',
    readArchive: async () => [],
    archiveSeeds: [],
    request: async (address) => {
      const url = new URL(address)
      switch (url.pathname.split('/').at(-1)) {
        case 'token': return { access_token: 'test' }
        case 'streams': return { data: [] }
        case 'users': {
          const logins = url.searchParams.getAll('login')
          assert.ok(logins.includes('zackrawrr'))
          assert.ok(!logins.includes('asmongold'))
          return { data: [{ id: '42', login: 'zackrawrr' }] }
        }
        case 'channels': return { data: [{ broadcaster_id: '42', content_classification_labels: [] }] }
        case 'clips':
          assert.equal(url.searchParams.get('broadcaster_id'), '42')
          return { data: [{ id: 'Highlight', created_at: new Date().toISOString(), duration: 30, view_count: 1 }] }
        default: throw new Error(`Unexpected fixture request ${url.pathname}`)
      }
    },
  })
  assert.equal(clips.clipFetchedAt.zackrawrr, clips.generatedAt)
  assert.equal(clips.clips[0].streamer, 'zackrawrr')
})
