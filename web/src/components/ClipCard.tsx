import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { Clip } from '../data/clips'
import FollowButton from './FollowButton'
import { formatOffset, formatViews, scoreTier } from '../lib/clips'

/** `compact` is the thumbnail-beside-text row used in ranked lists. */
export default function ClipCard({ clip, compact = false }: { clip: Clip; compact?: boolean }) {
  return (
    <motion.div
      className={compact ? 'card-wrap card-compact' : 'card-wrap'}
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -40px 0px' }}
      transition={{ duration: 0.35, ease: [0.2, 0.8, 0.2, 1] }}
    >
    <Link to={`/clips/${clip.id}`} className="card">
      <div
        className={clip.mature ? 'thumb thumb-mature' : 'thumb'}
        // Mature clips draw the image on a blurred ::before layer so the score/duration badges stay sharp.
        style={clip.mature && clip.thumbnailUrl ? { ['--thumb-img' as string]: `url(${clip.thumbnailUrl})` } : undefined}
      >
        {!clip.mature && clip.thumbnailUrl && (
          <img className="thumb-img" src={clip.thumbnailUrl} alt="" width={480} height={272} loading="lazy" decoding="async" />
        )}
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
    </motion.div>
  )
}
