import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import { profileChannel } from '../lib/streamerConfig'
import ClipCard from '../components/ClipCard'
import { SkeletonGrid } from '../components/DataStatus'
import { useClipStore } from '../store/useClipStore'

export default function Streamer() {
  const { login: slug = '' } = useParams()
  const { login, name: brand } = profileChannel(slug)
  const clips = useClipStore((s) => s.clips)
  const loading = useClipStore((s) => s.loadState === 'loading')
  const mine = useMemo(
    () => clips.filter((c) => c.streamer.toLowerCase() === login).sort((a, b) => b.score - a.score),
    [clips, login],
  )
  const ironmouse = login === 'ironmouse'
  const name = ironmouse ? 'Ironmouse' : brand ?? mine[0]?.streamer ?? login
  const popular = ironmouse && mine.length
    ? mine.reduce((best, clip) => clip.views > best.views ? clip : best)
    : null
  return (
    <>
      <h1>{name} clips &amp; highlights</h1>
      <p className="meta">
        The best recent Twitch clips from {name}, ranked by views and chat activity.{' '}
        <a href={`https://www.twitch.tv/${encodeURIComponent(login)}`} target="_blank" rel="noopener noreferrer">
          Watch {brand ? `@${login}` : name} on Twitch
        </a>
      </p>
      {!loading && popular && (
        <p>
          Most viewed in this collection: <Link to={`/clips/${popular.id}`}>{popular.title}</Link>
          {' '}({popular.views.toLocaleString()} views). Open the clip to watch it, then use Share to send the moment to a friend.
        </p>
      )}
      {loading ? (
        <SkeletonGrid />
      ) : mine.length ? (
        <div className="grid">
          {mine.map((c) => (
            <ClipCard key={c.id} clip={c} />
          ))}
        </div>
      ) : (
        <div className="empty">
          {ironmouse ? <a href="https://www.twitch.tv/ironmouse/clips">Browse Ironmouse clips on Twitch</a> : <p>No highlights from {name} yet. Check back once they go live.</p>}
        </div>
      )}
      <p>
        <Link to="/clips">All highlights</Link> · <Link to="/streamers">All streamers</Link>
      </p>
    </>
  )
}
