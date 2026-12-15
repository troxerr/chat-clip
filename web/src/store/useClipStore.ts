import { create } from 'zustand'
import { mockClips, MOCK_STATUS_TIMELINE, type Clip } from '../data/clips'
import type { StatusMap } from '../lib/streamers'
import { allStreamers } from '../lib/streamerConfig'
import { useFollowStore } from './useFollowStore'
import { useStreamerStore } from './useStreamerStore'
import { parseClips, parseStatus, parseStreamDetails, type StreamDetails } from '../lib/twitchData'
import { visibleClips } from '../lib/matureFilter'
import { monetization } from '../monetization'
import { hasSponsoredContent } from '../monetization/config'

export type { Clip }
export type DataSource = 'live' | 'demo'
export type LoadState = 'idle' | 'loading' | 'ready' | 'error'

type Id = Clip['id']

interface ClipState {
  clips: Clip[]
  dismissed: Id[]
  toggleFavorite: (id: Id) => void
  removeClip: (id: Id) => void
  /** The clip order and query string last shown on /clips, so a clip page can step through it and link back. */
  browse: { ids: Id[]; search: string }
  setBrowse: (ids: Id[], search: string) => void
  /** How many cards /clips has revealed for one query string, so coming back from a clip keeps them. */
  page: { search: string; count: number }
  setPage: (search: string, count: number) => void
  streamStatus: StatusMap
  streamDetails: Record<string, StreamDetails>
  timelineIndex: number
  dataSource: DataSource
  generatedAt: string | null
  /** Logins present in the generated status.json (what the data pipeline covers); null until live data loads. */
  pipelineLogins: string[] | null
  loadState: LoadState
  refreshFailed: boolean
  setStreamStatus: (status: StatusMap) => void
  advanceMockStatus: () => void
  refreshData: () => Promise<void>
}

const currentNames = () => allStreamers(useStreamerStore.getState())
/** Status names also cover followed streamers so alerts work for streamers outside the monitored list. */
const statusNames = () => [...new Set([...currentNames(), ...useFollowStore.getState().follows])]

async function fetchJson(file: string): Promise<unknown> {
  const res = await fetch(`${import.meta.env.BASE_URL}data/${file}`, { cache: 'no-store', signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

export const useClipStore = create<ClipState>((set, get) => ({
  clips: mockClips,
  dismissed: [],
  toggleFavorite: (id) =>
    set((s) => ({ clips: s.clips.map((c) => (c.id === id ? { ...c, favorite: !c.favorite } : c)) })),
  removeClip: (id) => set((s) => ({ clips: s.clips.filter((c) => c.id !== id), dismissed: [...s.dismissed, id] })),
  browse: { ids: [], search: '' },
  setBrowse: (ids, search) => set((s) => {
    const same = s.browse.search === search && s.browse.ids.length === ids.length && s.browse.ids.every((v, i) => v === ids[i])
    return same ? s : { browse: { ids, search } }
  }),
  page: { search: '', count: 0 },
  setPage: (search, count) => set({ page: { search, count } }),
  streamStatus: MOCK_STATUS_TIMELINE[0],
  streamDetails: {},
  timelineIndex: 0,
  dataSource: 'demo',
  generatedAt: null,
  pipelineLogins: null,
  loadState: 'idle',
  refreshFailed: false,
  setStreamStatus: (status) => set({ streamStatus: status }),
  advanceMockStatus: () =>
    set((s) => {
      if (s.dataSource === 'live') return s
      const i = (s.timelineIndex + 1) % MOCK_STATUS_TIMELINE.length
      return { timelineIndex: i, streamStatus: MOCK_STATUS_TIMELINE[i] }
    }),
  /** Loads generated Twitch JSON; keeps demo data (or the last live data) if the fetch or parse fails. */
  refreshData: async () => {
    // Background polls stay quiet; only the first load (or a retry after an error) shows skeletons.
    if (get().loadState !== 'ready') set({ loadState: 'loading' })
    try {
      const [statusJson, clipsJson] = await Promise.all([fetchJson('status.json'), fetchJson('clips.json')])
      const status = parseStatus(statusJson, statusNames())
      const fresh = parseClips(clipsJson, currentNames())
      if (!status || !fresh) throw new Error('Invalid data')
      const { clips, dismissed } = get()
      const favorites = new Set(clips.filter((c) => c.favorite).map((c) => c.id))
      set({
        streamStatus: status,
        streamDetails: parseStreamDetails(statusJson, statusNames()),
        // With ads, sponsors or affiliates on, flagged clips are hidden outright (blurred otherwise).
        clips: visibleClips(fresh, hasSponsoredContent(monetization)).filter((c) => !dismissed.includes(c.id)).map((c) => ({ ...c, favorite: favorites.has(c.id) })),
        pipelineLogins: Object.keys((statusJson as { streamers: object }).streamers).map((k) => k.toLowerCase()),
        dataSource: 'live',
        loadState: 'ready',
        generatedAt: typeof (statusJson as { generatedAt?: unknown }).generatedAt === 'string'
          ? (statusJson as { generatedAt: string }).generatedAt : null,
        refreshFailed: false,
      })
    } catch {
      // Never loaded live data: stay on (or return to) bundled demo data.
      // After a successful load, keep the catalog visible and surface the refresh failure.
      if (get().dataSource !== 'live') set({ dataSource: 'demo', loadState: 'error' })
      else set({ refreshFailed: true })
    }
  },
}))
