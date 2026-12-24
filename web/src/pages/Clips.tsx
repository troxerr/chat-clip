import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CLIPS_HEADING, CLIPS_DESCRIPTION } from '../lib/seo'
import SponsorSlot from '../monetization/SponsorSlot'
import ClipCard from '../components/ClipCard'
import { SkeletonGrid } from '../components/DataStatus'
import {
  defaultFilters,
  filterClips,
  filtersFromParams,
  filtersToParams,
  hiddenFilterCount,
  type ClipFilters,
  type SortKey,
} from '../lib/clips'
import { useClipStore } from '../store/useClipStore'

const PAGE_SIZE = 24

const quickRanges = [['all', 'Any time'], ['today', 'Past 24 hours'], ['week', 'Past 7 days']] as const

export default function Clips() {
  const clips = useClipStore((s) => s.clips)
  const loading = useClipStore((s) => s.loadState === 'loading')
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => filtersFromParams(params), [params])
  const streamers = useMemo(() => [...new Set(clips.map((c) => c.streamer))].sort(), [clips])
  const games = useMemo(() => [...new Set(clips.map((c) => c.game))].sort(), [clips])
  const shown = useMemo(() => filterClips(clips, filters), [clips, filters])
  const setBrowse = useClipStore((s) => s.setBrowse)
  const search = params.toString()
  useEffect(() => setBrowse(shown.map((c) => c.id), search), [shown, search, setBrowse])
  const page = useClipStore((s) => s.page)
  const setPage = useClipStore((s) => s.setPage)
  const count = page.search === search && page.count ? page.count : PAGE_SIZE
  const visible = shown.slice(0, count)
  const [sheetOpen, setSheetOpen] = useState(false)
  const hidden = hiddenFilterCount(filters)
  const update = (next: ClipFilters) => setParams(filtersToParams(next), { replace: true })
  const set = <K extends keyof ClipFilters>(k: K, v: ClipFilters[K]) => update({ ...filters, [k]: v })
  const active = Boolean(filters.query.trim() || filters.streamer !== 'all' ||
    filters.game !== 'all' || filters.range !== 'all' || filters.minScore > 0)
  const clearFilters = () => update({ ...defaultFilters, sort: filters.sort })

  return (
    <section className="clip-discovery" aria-labelledby="clips-title">
      <h1 id="clips-title">{CLIPS_HEADING}</h1>
      <p className="meta">{CLIPS_DESCRIPTION}</p>
      <div id="clip-filters" className={`toolbar clip-filters${sheetOpen ? ' open' : ''}`} role="search" aria-label="Filter highlights">
        <label className="field field-grow">
          <span>Search clips</span>
          <input
            type="search"
            placeholder="Search clips, streamers, games"
            value={filters.query}
            onChange={(e) => set('query', e.target.value)}
          />
        </label>
        <label className="field">
          <span>Streamer</span>
          <select value={filters.streamer} onChange={(e) => set('streamer', e.target.value)}>
            <option value="all">All streamers</option>
            {filters.streamer !== 'all' && !streamers.includes(filters.streamer) && (
              <option value={filters.streamer}>{filters.streamer}</option>
            )}
            {streamers.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Game</span>
          <select value={filters.game} onChange={(e) => set('game', e.target.value)}>
            <option value="all">All games</option>
            {filters.game !== 'all' && !games.includes(filters.game) && (
              <option value={filters.game}>{filters.game}</option>
            )}
            {games.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Minimum score</span>
        <select
          value={filters.minScore}
          onChange={(e) => set('minScore', Number(e.target.value))}
        >
          <option value={0}>Any score</option>
          <option value={70}>70+</option>
          <option value={85}>85+</option>
          {filters.minScore > 0 && filters.minScore !== 70 && filters.minScore !== 85 && (
            <option value={filters.minScore}>{filters.minScore}+</option>
          )}
        </select>
        </label>
        <label className="field">
          <span>Sort by</span>
        <select value={filters.sort} onChange={(e) => set('sort', e.target.value as SortKey)}>
          <option value="trending">Trending</option>
          <option value="score">Highest score</option>
          <option value="recent">Newest</option>
          <option value="views">Most viewed</option>
        </select>
        </label>
      </div>
      <div className="results-bar">
        <div className="quick-filters" role="group" aria-label="Time range">
          <div className="segmented">
            {quickRanges.map(([range, label]) => (
              <button key={range} type="button" aria-pressed={filters.range === range}
                onClick={() => set('range', range)}>{label}</button>
            ))}
          </div>
          <button type="button" className="btn btn-ghost btn-small filters-toggle" aria-expanded={sheetOpen}
            aria-controls="clip-filters" onClick={() => setSheetOpen((o) => !o)}>
            {sheetOpen ? 'Hide filters' : hidden ? `Filters (${hidden})` : 'Filters'}
          </button>
          {active && <button type="button" className="linklike" onClick={clearFilters}>Clear filters</button>}
        </div>
        <p className="meta clip-results" role="status" aria-live="polite">
          {loading
            ? 'Loading highlights…'
            : active
              ? `${shown.length} of ${clips.length} highlights`
              : `${shown.length} highlight${shown.length === 1 ? '' : 's'}`}
        </p>
      </div>
      {loading ? (
        <SkeletonGrid />
      ) : shown.length ? (
        <>
          <h2 className="sr-only">Clips</h2>
          <div className="grid">{visible.map((clip) => <ClipCard key={clip.id} clip={clip} />)}</div>
          {shown.length > visible.length && (
            <div className="load-more">
              <button type="button" className="btn btn-ghost" onClick={() => setPage(search, count + PAGE_SIZE)}>
                Load more
              </button>
              <p className="meta">Showing {visible.length} of {shown.length}</p>
            </div>
          )}
          <div className="browse-sponsor"><SponsorSlot placement="grid" /></div>
        </>
      ) : (
        <div className="empty">
          <p>
            {!clips.length
              ? 'No highlights yet. Check back once a stream gets going.'
              : filters.query.trim()
                ? `No highlights match “${filters.query.trim()}”.`
                : 'No highlights match your filters.'}
          </p>
          {clips.length > 0 && active && <p className="meta">Try a broader search or a wider time range.</p>}
        </div>
      )}
    </section>
  )
}
