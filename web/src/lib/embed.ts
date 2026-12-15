export const EMBED_PARENTS = ['clipspike.com', 'www.clipspike.com', 'troxerr.github.io', 'localhost']

export function clipEmbedUrl(slug: string, autoplay = true): string {
  const params = new URLSearchParams({ clip: slug })
  for (const p of EMBED_PARENTS) params.append('parent', p)
  params.set('autoplay', String(autoplay))
  return `https://clips.twitch.tv/embed?${params}`
}

/** Returns the link only if it is an https Twitch URL; anything else (javascript:, data:, other hosts) is dropped. */
export function safeTwitchUrl(value: string | undefined): string | undefined {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && /(^|\.)twitch\.tv$/i.test(url.hostname) ? url.href : undefined
  } catch {
    return undefined
  }
}
