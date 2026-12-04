import { isClipDataStale, timeAgo } from '../lib/time'
import { useClipStore } from '../store/useClipStore'
import { useTwitchStatus } from '../store/useTwitchStatus'

export function UpdatedAt() {
  const { generatedAt, now } = useTwitchStatus()
  const ago = timeAgo(generatedAt, now)
  if (!ago) return null
  return (
    <span className="meta updated">
      Last updated <time dateTime={generatedAt!}>{ago}</time>
    </span>
  )
}

export function StaleDataWarning() {
  const { generatedAt, now } = useTwitchStatus()
  if (!isClipDataStale(generatedAt, now)) return null
  return (
    <div className="stale-banner" role="status">
      Clip data is stale. The last refresh was more than 2 hours ago.
    </div>
  )
}

export function ErrorBanner() {
  const loadState = useClipStore((s) => s.loadState)
  const refreshFailed = useClipStore((s) => s.refreshFailed)
  const source = useClipStore((s) => s.dataSource)
  const { fresh } = useTwitchStatus()
  const retry = useClipStore((s) => s.refreshData)
  const demo = loadState === 'error'
  if (!demo && (source !== 'live' || (fresh && !refreshFailed))) return null
  return (
    <div className="error-banner" role="alert">
      <span>{demo
        ? 'Couldn’t load live Twitch data. Showing demo highlights.'
        : fresh
          ? 'Couldn’t refresh Twitch data. Showing the last successful update.'
          : 'Twitch status is out of date. You can still browse the last available clips.'}</span>
      <button type="button" className="btn btn-ghost" onClick={() => void retry()}>
        Retry
      </button>
    </div>
  )
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid" role="status" aria-label="Loading highlights" data-testid="skeleton-grid">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="card skeleton" aria-hidden="true">
          <div className="thumb sk" />
          <div className="sk sk-line" />
          <div className="sk sk-line short" />
        </div>
      ))}
    </div>
  )
}
