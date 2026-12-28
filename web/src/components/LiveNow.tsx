import { Link } from 'react-router-dom'
import { streamerPath } from '../lib/seo'
import { formatViews } from '../lib/clips'
import { useClipStore } from '../store/useClipStore'
import { useTwitchStatus } from '../store/useTwitchStatus'

/** Tracked and followed streamers who are live, biggest audience first. Hidden unless the status is current. */
export default function LiveNow() {
  const status = useClipStore((s) => s.streamStatus)
  const details = useClipStore((s) => s.streamDetails)
  const { fresh } = useTwitchStatus()
  if (!fresh) return null
  const live = Object.keys(status)
    .filter((login) => status[login] === 'live')
    .sort((a, b) => (details[b]?.viewers ?? 0) - (details[a]?.viewers ?? 0))
  if (!live.length) return null
  return (
    <section aria-labelledby="live-heading">
      <div className="section-head">
        <h2 id="live-heading">Twitch channels live now</h2>
        <Link to="/streamers">Manage streamers</Link>
      </div>
      <ul className="live-strip">
        {live.map((login) => {
          const { viewers, game } = details[login] ?? {}
          return (
            <li key={login}>
              <Link to={streamerPath(login)}>
                <span className="streamer"><span className="live-dot" aria-hidden="true">●</span> {login}</span>
                <span className="meta">
                  {[viewers === undefined ? '' : `${formatViews(viewers)} watching`, game].filter(Boolean).join(' · ') || 'Live'}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
