import FollowButton from '../components/FollowButton'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { formatOffset, formatViews, neighbors } from '../lib/clips'
import ClipCard from '../components/ClipCard'
import ClipPlayer from '../components/ClipPlayer'
import VodCheckerCta from '../components/VodCheckerCta'
import { useArchivedClip } from '../lib/useArchivedClip'
import { useClipStore } from '../store/useClipStore'
import SupportCard from '../monetization/SupportCard'
import AffiliateCards from '../monetization/AffiliateCards'
import { track } from '../monetization/analytics'
import { canonicalClipUrl, shareClip } from '../lib/share'
import { safeTwitchUrl } from '../lib/embed'

export default function ClipDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const clips = useClipStore((s) => s.clips)
  const loadState = useClipStore((s) => s.loadState)
  const current = clips.find((c) => String(c.id) === id)
  const dismissed = useClipStore((s) => s.dismissed.some((d) => String(d) === id))
  const feedLoading = loadState === 'idle' || loadState === 'loading'
  // Older clips leave the feed but keep their page.
  const archived = useArchivedClip(!current && !feedLoading && !dismissed ? id : undefined)
  const clip = current ?? archived.clip
  const { toggleFavorite, removeClip } = useClipStore()
  const browse = useClipStore((s) => s.browse)
  const [toast, setToast] = useState('')

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3000)
    return () => clearTimeout(t)
  }, [toast])

  async function onShare() {
    if (!clip) return
    const result = await shareClip(clip)
    if (result === 'copied') {
      setToast('Link copied')
      track('clip_share')
    }
    else if (result === 'failed') setToast('Could not share — copy the link manually')
  }

  if (!clip && (feedLoading || archived.loading)) {
    return <p role="status">Loading highlight…</p>
  }

  if (!clip) {
    return (
      <>
        <h1>Clip not found</h1>
        <p>This highlight may have expired or been removed.</p>
        <Link to="/clips">Back to highlights</Link>
      </>
    )
  }

  // An archived clip is in neither list, so it gets no previous/next links.
  const order = browse.ids.includes(clip.id) ? browse.ids : [...clips].sort((a, b) => b.score - a.score).map((c) => c.id)
  const { prev, next } = neighbors(order, clip.id)
  const backTo = browse.ids.includes(clip.id) && browse.search ? `/clips?${browse.search}` : '/clips'
  const related = clips.filter((item) => item.id !== clip.id && item.streamer === clip.streamer)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 3)

  return (
    <>
      <Link to={backTo} className="back">← All highlights</Link>
      <div className="clip-layout">
        <div className="clip-stage">
          <ClipPlayer
            key={clip.id}
            clip={clip}
            preloadEmbed={!clip.mature &&
              document.head.querySelector('meta[property="og:type"]')?.getAttribute('content') === 'video.other' &&
              document.head.querySelector('meta[name="robots"]')?.getAttribute('content') === 'index,follow' &&
              document.head.querySelector('link[rel="canonical"]')?.getAttribute('href') === canonicalClipUrl(clip.id)}
          />
          {(prev !== undefined || next !== undefined) && (
            <nav className="clip-pager" aria-label="Browse highlights">
              {prev !== undefined ? <Link to={`/clips/${prev}`} rel="prev">← Previous</Link> : <span />}
              {next !== undefined ? <Link to={`/clips/${next}`} rel="next">Next →</Link> : <span />}
            </nav>
          )}
          {safeTwitchUrl(clip.url) && (
            <a className="back" href={safeTwitchUrl(clip.url)} target="_blank" rel="noopener noreferrer">
              Open on Twitch
            </a>
          )}
        </div>
        <div className="clip-side">
          <h1>{clip.title}</h1>
          <p className="meta">
            <span className="streamer">{clip.streamer}</span> · {clip.game} ·{' '}
            {new Date(clip.createdAt).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' })}
          </p>
          <FollowButton login={clip.streamer} />
          <dl className="facts">
            <div>
              <dt>Highlight score</dt>
              <dd>{clip.score}/100</dd>
              <meter min={0} max={100} value={clip.score} aria-hidden="true" />
            </div>
            <div><dt>Detected signal</dt><dd>{clip.signal}</dd></div>
            <div><dt>VOD timestamp</dt><dd>{formatOffset(clip.vodOffset)}</dd></div>
            <div><dt>Length</dt><dd>{clip.duration}s</dd></div>
            {clip.chatRate > 0 && <div><dt>Chat rate</dt><dd>{clip.chatRate} msg/min</dd></div>}
            <div><dt>Views</dt><dd>{formatViews(clip.views)}</dd></div>
          </dl>
          <div className="row">
            <button className="btn" onClick={onShare}>
              Share
            </button>
            {current && (
              <>
                <button className="btn btn-ghost" onClick={() => toggleFavorite(clip.id)} aria-pressed={clip.favorite}>
                  {clip.favorite ? '★ Saved' : '☆ Save'}
                </button>
                <button
                  className="btn btn-ghost"
                  onClick={() => {
                    removeClip(clip.id)
                    navigate('/clips')
                  }}
                >
                  Dismiss
                </button>
              </>
            )}
          </div>
          <p className="toast" role="status" aria-live="polite">{toast}</p>
        </div>
      </div>
      {related.length > 0 && (
        <section aria-labelledby="related-heading">
          <h2 id="related-heading">More from {clip.streamer}</h2>
          <div className="grid">{related.map((item) => <ClipCard key={item.id} clip={item} />)}</div>
        </section>
      )}
      <VodCheckerCta
        placement="clip"
        heading="Want moments like this from your own stream?"
        body="ClipSpike finds where chat spiked in a Twitch replay. Try the free VOD checker."
      />
      <SupportCard />
      <AffiliateCards />
    </>
  )
}
