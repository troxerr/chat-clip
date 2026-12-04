import { useEffect, useState } from 'react'
import { isFreshTwitchStatus } from '../lib/time'
import { useClipStore } from './useClipStore'

export function useTwitchStatus() {
  const generatedAt = useClipStore((s) => s.generatedAt)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(id)
  }, [])
  return { generatedAt, now, fresh: isFreshTwitchStatus(generatedAt, now) }
}
