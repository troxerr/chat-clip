// Fetches live status + recent clips from the Twitch Helix API and writes static JSON
// to public/data/. Needs TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET in the environment.
// Never logs credentials or tokens. Run from web/: `node scripts/fetch-twitch-data.mjs`.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { labelsByBroadcaster } from './channel-labels.mjs'

// The shared default list (config/streamers.json) drives which streamers get live data.
const config = JSON.parse(await readFile(new URL('../../config/streamers.json', import.meta.url), 'utf8'))
const STREAMERS = [...new Set([config.primary, ...config.backups].map((l) => String(l).toLowerCase()))]
const CLIPS_PER_STREAMER = 12
const CLIP_WINDOW_DAYS = 7
const HELIX = 'https://api.twitch.tv/helix'
// Get Streams, Get Users, Get Channels and Get Games each accept at most 100 ids.
const HELIX_BATCH = 100
const CLIP_CONCURRENCY = 5
const outDir = fileURLToPath(new URL('../public/data/', import.meta.url))
const publishedData = 'https://clipspike.com/app/data'

export async function requestTwitch(url, options, { fetchImpl = fetch, wait = sleep, now = Date.now, random = Math.random } = {}) {
  for (let attempt = 0; ; attempt++) {
    let response
    try {
      response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(15_000) })
    } catch (error) {
      if (attempt === 2) throw error
    }
    if (response?.ok) return response.json()
    const status = response?.status
    await response?.body?.cancel().catch(() => {})
    if (response && (attempt === 2 || (status !== 429 && status < 500))) {
      throw new Error(`Twitch request failed: HTTP ${status}`)
    }
    const reset = status === 429 ? Number(response.headers.get('Ratelimit-Reset')) * 1000 - now() : 0
    // If the reset is beyond the retry budget, leave the previously published data in place.
    if (reset > 60_000) throw new Error('Twitch rate limit resets outside the retry window')
    await wait(Math.max(reset, 500 * 2 ** attempt) + Math.floor(random() * 250))
  }
}

async function getToken(clientId, clientSecret, request) {
  const data = await request('https://id.twitch.tv/oauth2/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, grant_type: 'client_credentials' }),
  })
  if (typeof data.access_token !== 'string' || !data.access_token) throw new Error('Twitch returned no access token')
  return data.access_token
}

async function readPublishedSnapshot() {
  const [status, clips] = await Promise.all(['status', 'clips'].map(async (name) => {
    const response = await fetch(`${publishedData}/${name}.json`, { signal: AbortSignal.timeout(15_000) })
    if (!response.ok) throw new Error(`Published Twitch ${name} returned HTTP ${response.status}`)
    return response.json()
  }))
  if (!status?.streamers || !Array.isArray(clips?.clips) || !Number.isFinite(Date.parse(status.generatedAt)) || status.generatedAt !== clips.generatedAt) {
    throw new Error('Published Twitch snapshot is incomplete or out of sync')
  }
  return { status, clips }
}

async function writeSnapshot({ status, clips }) {
  await mkdir(outDir, { recursive: true })
  await writeFile(`${outDir}status.json`, JSON.stringify(status, null, 2))
  await writeFile(`${outDir}clips.json`, JSON.stringify(clips, null, 2))
}

function chunks(items, size) {
  const out = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

/** Runs `fn` over `items` with a small pool so a long streamer list cannot stampede Helix. */
async function mapPool(items, limit, fn) {
  const results = new Array(items.length)
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  })
  await Promise.all(workers)
  return results
}

export async function refreshTwitchSnapshot({
  clientId = process.env.TWITCH_CLIENT_ID,
  clientSecret = process.env.TWITCH_CLIENT_SECRET,
  request = requestTwitch,
  readPrevious = readPublishedSnapshot,
} = {}) {
  if (!clientId || !clientSecret) throw new Error('TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET must be set')
  const token = await getToken(clientId, clientSecret, request)
  const helix = async (path, params) => {
    const result = await request(`${HELIX}/${path}?${params}`, {
      headers: { 'Client-Id': clientId, Authorization: `Bearer ${token}` },
    })
    if (!Array.isArray(result?.data)) throw new Error(`Invalid Twitch ${path} response`)
    return result.data
  }
  const helixMany = async (path, key, values) => {
    const rows = []
    for (const batch of chunks(values, HELIX_BATCH)) {
      if (!batch.length) continue
      rows.push(...(await helix(path, new URLSearchParams(batch.map((v) => [key, v])))))
    }
    return rows
  }
  const generatedAt = new Date().toISOString()
  // Get Streams filters by `user_login`; Get Users filters by `login`. Both cap at 100.
  const [streams, users] = await Promise.all([
    helixMany('streams', 'user_login', STREAMERS),
    helixMany('users', 'login', STREAMERS),
  ])
  const known = new Map(users.map((u) => [u.login.toLowerCase(), u]))
  const tracked = []
  for (const login of STREAMERS) {
    if (known.has(login)) tracked.push(login)
    else console.warn(`Skipping unknown login: ${login}`)
  }

  if (!tracked.length) throw new Error("No configured Twitch channels resolved")

  const startedAt = new Date(Date.now() - CLIP_WINDOW_DAYS * 864e5).toISOString()
  const perStreamer = await mapPool(tracked, CLIP_CONCURRENCY, (login) =>
    helix(
      'clips',
      new URLSearchParams({
        broadcaster_id: known.get(login).id,
        started_at: startedAt,
        first: String(CLIPS_PER_STREAMER),
      }),
    ).catch((error) => {
      console.warn(`Could not refresh clips for ${login}: ${error.message}`)
      return null
    }),
  )
  if (perStreamer.every((rows) => rows === null)) throw new Error('Twitch clips could not be refreshed for any channel')
  const rawClips = perStreamer.flatMap((rows) => rows ?? [])
  // Channel labels and game names are id lookups; batch them so a long catalog still resolves.
  const broadcasterIds = tracked.map((login) => known.get(login).id)
  const channels = broadcasterIds.length
    ? await helixMany('channels', 'broadcaster_id', broadcasterIds).catch((err) => {
        console.warn(`Skipping channel labels: ${err.message}`)
        return []
      })
    : []
  // Channel content-classification labels (channel-level) feed the site's mature-content filter.
  const channelLabels = labelsByBroadcaster(channels)
  const needsPrevious = perStreamer.includes(null) || tracked.some((login) => !channelLabels.has(known.get(login).id))
  const previous = needsPrevious ? await readPrevious().catch((error) => {
    console.warn(`Could not load previous Twitch snapshot: ${error.message}`)
    return null
  }) : null
  const clipFetchedAt = {}
  const partialChannels = []
  const liveByLogin = new Map(streams.filter((s) => s.type === 'live').map((s) => [s.user_login.toLowerCase(), s]))
  const status = {
    generatedAt,
    streamers: Object.fromEntries(
      tracked.map((login) => {
        const s = liveByLogin.get(login)
        const entry = s
          ? { status: 'live', viewers: s.viewer_count, title: s.title, game: s.game_name }
          : { status: 'offline' }
        const labels = channelLabels.get(known.get(login).id) ?? previous?.status.streamers[login]?.matureLabels
        if (Array.isArray(labels)) entry.matureLabels = labels
        return [login, entry]
      }),
    ),
  }
  const gameIds = [...new Set(rawClips.map((c) => c.game_id).filter(Boolean))]
  const games = gameIds.length
    ? await helixMany('games', 'id', gameIds).catch((err) => {
        console.warn(err.message)
        return []
      })
    : []
  const gameName = new Map(games.map((g) => [g.id, g.name]))

  const merged = tracked.flatMap((login, index) => {
    const rows = perStreamer[index]
    const labels = status.streamers[login].matureLabels
    if (rows === null || !channelLabels.has(known.get(login).id)) partialChannels.push(login)
    if (!Array.isArray(labels)) {
      // An unknown channel classification must not become an unclassified featured clip.
      return []
    }
    if (rows === null) {
      const previousClips = previous?.clips
      const cachedAt = previousClips?.clipFetchedAt ? previousClips.clipFetchedAt[login] : previousClips?.generatedAt
      if (cachedAt) clipFetchedAt[login] = cachedAt
      return (previousClips?.clips ?? [])
        .filter((clip) => clip.streamer?.toLowerCase() === login && Date.parse(clip.createdAt) >= Date.parse(startedAt))
        .map((clip) => ({ ...clip, matureLabels: labels }))
    }
    clipFetchedAt[login] = generatedAt
    return rows.map((c) => ({
      id: c.id,
      slug: c.id, // Helix clip ids are the clips.twitch.tv slugs
      title: c.title,
      streamer: login,
      game: gameName.get(c.game_id) ?? 'Unknown',
      createdAt: c.created_at,
      vodOffset: c.vod_offset ?? 0,
      duration: Math.round(c.duration),
      views: c.view_count,
      url: c.url,
      thumbnailUrl: c.thumbnail_url,
      matureLabels: labels,
    }))
  })
  if (!Object.values(clipFetchedAt).includes(generatedAt)) throw new Error('No classified Twitch clip results could be refreshed')
  return { status, clips: { generatedAt, clipFetchedAt, partialChannels, clips: merged } }
}

async function main() {
  const restore = process.argv.includes('--restore-published')
  const snapshot = await (restore ? readPublishedSnapshot() : refreshTwitchSnapshot())
  await writeSnapshot(snapshot)
  const { status, clips } = snapshot
  const partial = clips.partialChannels ?? []
  if (partial.length) console.warn(`Incomplete clip refresh for: ${partial.join(', ')}`)
  console.log(`${restore ? 'Restored' : 'Wrote'} Twitch snapshot from ${status.generatedAt} with ${clips.clips.length} clips`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((err) => {
  console.error(err instanceof Error ? err.message : 'Unknown error')
  process.exit(1)
})
