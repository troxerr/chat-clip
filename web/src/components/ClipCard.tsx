import { Link } from 'react-router-dom'
import type { Clip } from '../data/clips'
import FollowButton from './FollowButton'
import { formatOffset, formatViews, scoreTier } from '../lib/clips'

/** `compact` is the thumbnail-beside-text row used in ranked lists. */
export default function ClipCard({ clip, compact = false }: { clip: Clip; compact?: boolean }) {
  return (
    <div className={compact ? 'card-wrap card-compact' : 'card-wrap'}>
    <Link to={`/clips/${clip.id}`} className="card">
      <div
        className={clip.mature ? 'thumb thumb-mature' : 'thumb'}
        style={{
          // Mature clips draw the image on a blurred ::before layer so the score/duration badges stay sharp.
          ...(clip.thumbnailUrl &&
            (clip.mature
              ? { ['--thumb-img' as string]: `url(${clip.thumbnailUrl})` }
              : { backgroundImage: `url(${clip.thumbnailUrl})`, backgroundSize: 'cover', backgroundPosition: 'center' })),
        }}
      >
        {clip.mature && <span className="mature-tag">Mature · blurred</span>}
        <span className={`score score-${scoreTier(clip.score)}`} title="Highlight score">
          {clip.score}
        </span>
        <span className="dur">{clip.duration}s</span>
      </div>
      <h3 className="card-title">{clip.title}</h3>
      <p className="meta card-byline">
        <span className="streamer">{clip.streamer}</span>
        <span className="card-game">{clip.game}</span>
      </p>
      <p className="meta card-facts">
        {clip.signal} · {formatViews(clip.views)} views · at {formatOffset(clip.vodOffset)}
      </p>
    </Link>
    {!compact && <FollowButton login={clip.streamer} className="card-follow" />}
    </div>
  )
}
