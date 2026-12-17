import { selectStreamer } from '../lib/streamers'
import { useClipStore } from '../store/useClipStore'
import { useStreamerStore } from '../store/useStreamerStore'
import { useTwitchStatus } from '../store/useTwitchStatus'

export default function StreamerStatus() {
  const status = useClipStore((s) => s.streamStatus)
  const loadState = useClipStore((s) => s.loadState)
  const { fresh } = useTwitchStatus()
  const primary = useStreamerStore((s) => s.primary)
  const backups = useStreamerStore((s) => s.backups)
  if (!fresh) {
    return (
      <div className="following" role="group" aria-label="Current streamer" aria-live="polite">
        {loadState === 'idle' || loadState === 'loading' ? 'Loading Twitch status…' : 'Twitch status unavailable'}
      </div>
    )
  }
  const sel = selectStreamer(primary, backups, status)
  const live = !sel.allOffline
  return (
    <div className="following" role="group" aria-label="Current streamer" aria-live="polite">
      <span className="meta">Now monitoring</span>
      <span className="streamer">{sel.streamer}</span>
      <span className={`status-pill ${live ? 'on' : 'off'}`}>{live ? '● Live' : '○ Offline'}</span>
      {sel.usingBackup && (
        <span className="backup-note">
          Switched to backup — {primary} is offline
        </span>
      )}
      {sel.allOffline && <span className="backup-note">No backup streamers are live</span>}
    </div>
  )
}
