import { useEffect, useState } from 'react'
import type { Clip } from '../data/clips'

/** Loads the clip.json the prerenderer writes beside an archived clip's page. Pass undefined to skip. */
export function useArchivedClip(id: string | undefined): { clip?: Clip; loading: boolean } {
  const [result, setResult] = useState<{ id: string; clip?: Clip }>()
  useEffect(() => {
    if (!id) return
    let active = true
    fetch(`${import.meta.env.BASE_URL}clips/${encodeURIComponent(id)}/clip.json`, { signal: AbortSignal.timeout(15_000) })
      .then((res) => (res.ok ? (res.json() as Promise<Clip>) : undefined))
      .catch(() => undefined)
      .then((clip) => {
        if (active) setResult({ id, clip: clip?.id === id ? clip : undefined })
      })
    return () => { active = false }
  }, [id])
  if (!id) return { loading: false }
  return result?.id === id ? { clip: result.clip, loading: false } : { loading: true }
}
