import { normalizeLogin } from '../lib/streamerConfig'
import { useFollowStore } from '../store/useFollowStore'

/** Bell toggle that remembers a streamer in this browser for live alerts. */
export default function FollowButton({ login, className = '' }: { login: string; className?: string }) {
  const name = normalizeLogin(login)
  const following = useFollowStore((s) => s.follows.includes(name))
  const toggle = useFollowStore((s) => s.toggle)
  return (
    <button
      type="button"
      className={`follow-btn${following ? ' on' : ''} ${className}`.trim()}
      aria-pressed={following}
      aria-label={`${following ? 'Following' : 'Follow'} ${name} for live alerts`}
      title={following ? `Stop live alerts for ${name}` : `Alert me when ${name} goes live`}
      onClick={() => toggle(name)}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 11V7a4 4 0 0 1 8 0v4l1.5 1.5h-11zM6.5 14h3" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      {following ? 'Following' : 'Follow'}
    </button>
  )
}
