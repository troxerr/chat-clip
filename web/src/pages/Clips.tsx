import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import SponsorSlot from '../monetization/SponsorSlot'
import ClipCard from '../components/ClipCard'
import { SkeletonGrid } from '../components/DataStatus'
import {
  defaultFilters,
  filterClips,
  filtersFromParams,
  filtersToParams,
  PAGE_SIZE,
  type ClipFilters,
  type SortKey,
} from '../lib/clips'
import { useClipStore } from '../store/useClipStore'

const quickRanges = [['all', 'Any time'], ['today', 'Past 24 hours'], ['week', 'Past 7 days']] as const

export default function Clips() {
  const clips = useClipStore((s) => s.clips)
  const loading = useClipStore((s) => s.loadState === 'loading')
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => filtersFromParams(params), [params])
  const streamers = useMemo(() => [...new Set(clips.map((c) => c.streamer))].sort(), [clips])
  const games = useMemo(() => [...new Set(clips.map((c) => c.game))].sort(), [clips])
  const shown = useMemo(() => filterClips(clips, filters), [clips, filters])
  const view = params.get('view') === 'tall' ? 'tall' : 'wide'
  const filterKey = filtersToParams(filters).toString()
  // Paging resets whenever the filters change: the count is only valid for the key it was set under.
  const [paging, setPaging] = useState({ key: filterKey, pages: 1 })
  const pages = paging.key === filterKey ? paging.pages : 1
  const visible = shown.slice(0, pages * PAGE_SIZE)
  const update = (next: ClipFilters) => {
    const nextParams = filtersToParams(next)
    if (view === 'tall') nextParams.set('view', 'tall')
    setParams(nextParams, { replace: true })
  }
  const setView = (mode: 'wide' | 'tall') => {
    const nextParams = new URLSearchParams(params)
    if (mode === 'tall') nextParams.set('view', 'tall')
    else nextParams.delete('view')
    setParams(nextParams, { replace: true })
  }
  const set = <K extends keyof ClipFilters>(k: K, v: ClipFilters[K]) => update({ ...filters, [k]: v })
  const active = Boolean(filters.query.trim() || filters.streamer !== 'all' ||
    filters.game !== 'all' || filters.range !== 'all' || filters.minScore > 0)
  const clearFilters = () => update({ ...defaultFilters, sort: filters.sort })

  return (
    <section className="clip-discovery" aria-labelledby="clips-title">
      <h1 id="clips-title">Browse recent clips</h1>
      <div className="toolbar clip-filters" role="search" aria-label="Filter highlights">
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
      <div className="quick-filters" role="group" aria-label="Time range">
        {quickRanges.map(([range, label]) => (
          <button key={range} type="button" className="btn btn-ghost" aria-pressed={filters.range === range}
            onClick={() => set('range', range)}>{label}</button>
        ))}
        {active && <button type="button" className="linklike" onClick={clearFilters}>Clear filters</button>}
        <div className="view-toggle" role="group" aria-label="Card shape">
          <button type="button" className="btn btn-ghost" aria-pressed={view === 'wide'} onClick={() => setView('wide')}>16:9</button>
          <button type="button" className="btn btn-ghost" aria-pressed={view === 'tall'} onClick={() => setView('tall')}>9:16</button>
        </div>
      </div>
      <p className="meta clip-results" role="status" aria-live="polite">
        {loading
          ? 'Loading highlights…'
          : active
            ? `${shown.length} of ${clips.length} highlights`
            : `${shown.length} highlight${shown.length === 1 ? '' : 's'}`}
      </p>
      {loading ? (
        <SkeletonGrid />
      ) : shown.length ? (
        <>
          <h2 className="sr-only">Clips</h2>
          <div className={view === 'tall' ? 'grid grid-tall' : 'grid'}>{visible.map((clip) => <ClipCard key={clip.id} clip={clip} />)}</div>
          {visible.length < shown.length && (
            <div className="load-more">
              <button type="button" className="btn" onClick={() => setPaging({ key: filterKey, pages: pages + 1 })}>
                Show more ({shown.length - visible.length} left)
              </button>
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
