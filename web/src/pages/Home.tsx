import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import ClipCard from '../components/ClipCard'
import LiveNow from '../components/LiveNow'
import VodCheckerCta from '../components/VodCheckerCta'
import { SkeletonGrid } from '../components/DataStatus'
import { trendingClips } from '../lib/clips'
import { useClipStore } from '../store/useClipStore'
import { useFollowStore } from '../store/useFollowStore'
import { useStreamerStore } from '../store/useStreamerStore'

export default function Home() {
  const clips = useClipStore((s) => s.clips)
  const primary = useStreamerStore((s) => s.primary)
  const loading = useClipStore((s) => s.loadState === 'loading')
  const follows = useFollowStore((s) => s.follows)
  const followed = useMemo(() => {
    const names = new Set(follows.map((login) => login.toLowerCase()))
    return clips.filter((clip) => names.has(clip.streamer.toLowerCase()))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 6)
  }, [clips, follows])
  const [lead, ...ranked] = [...clips].sort((a, b) => b.score - a.score).slice(0, 5)
  const trending = useMemo(() => trendingClips(clips, 3), [clips])
  const featured = clips.filter((c) => c.streamer === primary).length
  const avg = clips.length ? Math.round(clips.reduce((n, c) => n + c.score, 0) / clips.length) : 0
  return (
    <>
      <div className="home-head">
        <div>
          <h1>Live Twitch channels and recent highlights</h1>
          <p className="lede">
            See who’s live on Twitch and open a channel to watch the stream on Twitch.
            ClipSpike scores recent highlights by comparing each clip’s views with the most viewed clip in the collection.
          </p>
        </div>
        <dl className="tally">
          <div><dt>highlights</dt><dd>{clips.length}</dd></div>
          <div><dt>avg score</dt><dd>{avg}</dd></div>
          <div><dt>from {primary}</dt><dd>{featured}</dd></div>
        </dl>
      </div>
      <VodCheckerCta
        placement="home"
        heading="Free VOD checker, no login"
        body="Paste a public Twitch VOD and get chat-spike timestamps in about 30 seconds. No signup."
      />
      <LiveNow />
      <p>
        Nobody live? <Link to="/clips">Browse recent Twitch clips</Link> or{' '}
        <a href="/vod-checker/?sample=ranked">try a sample replay</a> to see why chat peaked at 40:40.
      </p>
      <section aria-labelledby="top-heading">
        <div className="section-head">
          <h2 id="top-heading">Top recent Twitch highlights</h2>
          <Link to="/clips">Browse highlights</Link>
        </div>
        {loading ? (
          <SkeletonGrid count={3} />
        ) : lead ? (
          <div className="spotlight">
            <ClipCard clip={lead} />
            <ol className="ranked">
              {ranked.map((c) => (
                <li key={c.id}><ClipCard clip={c} compact /></li>
              ))}
            </ol>
          </div>
        ) : (
          <p className="empty">No highlights yet. Check back once a stream gets going.</p>
        )}
      </section>
      {follows.length > 0 && (
        <section aria-labelledby="following-heading">
          <div className="section-head">
            <h2 id="following-heading">From streamers you follow</h2>
            <Link to="/streamers">Manage streamers</Link>
          </div>
          {loading ? <SkeletonGrid count={3} /> : followed.length > 0 ? (
            <div className="grid">{followed.map((clip) => <ClipCard key={clip.id} clip={clip} />)}</div>
          ) : (
            <p className="empty">No recent highlights from your followed streamers.</p>
          )}
        </section>
      )}
      <section aria-labelledby="trending-heading">
        <div className="section-head">
          <h2 id="trending-heading">Trending now</h2>
          <Link to="/clips?sort=trending&range=week">See all trending</Link>
        </div>
        {loading ? (
          <SkeletonGrid count={3} />
        ) : trending.length ? (
          <div className="grid">
            {trending.map((c) => (
              <ClipCard key={c.id} clip={c} />
            ))}
          </div>
        ) : (
          <p className="empty">Nothing trending this week. Browse all highlights instead.</p>
        )}
      </section>
    </>
  )
}
