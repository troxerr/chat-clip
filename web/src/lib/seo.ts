// Route metadata shared by the build-time prerenderer (scripts/prerender.ts) and the runtime
// head updater (components/RouteHead.tsx), so crawlers and in-app navigation agree.
import { publicOffer } from '../monetization/offer'
import { allStreamers, DEFAULT_CONFIG, profileChannel, publicSlug } from './streamerConfig'

export const SITE_ORIGIN = 'https://clipspike.com'
export const CLIPS_HEADING = 'Best Twitch Clips by Streamer and Game'
export const CLIPS_DESCRIPTION = 'Find Twitch.tv clips by streamer or game. Choose the past 24 hours or 7 days, then sort by Most viewed to see the most popular moments.'
const SITE_NAME = 'ClipSpike'
const OG_IMAGE = 'og-image.png'

/** Marketing pages outside the app, linked from every app page. */
export const SITE_LINKS = [
  ['/', 'ClipSpike home'],
  ['/vod-checker/', 'Free Twitch VOD checker, no login'],
  ['/twitch-to-tiktok-auto-clipper/', 'Auto-clip live Twitch streams to 9:16'],
] as const

export interface SeoClip {
  id: string | number
  title: string
  streamer: string
  game?: string
  createdAt: string
  duration?: number
  views?: number
  url?: string
  thumbnailUrl?: string
  slug?: string
  mature?: boolean
}

export interface SeoContext {
  /** Logins that get their own landing page. */
  streamers: string[]
  clips: SeoClip[]
}

export interface PageMeta {
  title: string
  description: string
  /** Route path relative to the app base, e.g. "/clips" or "/streamer/jynxzi". */
  path: string
  indexable: boolean
  ogType: 'website' | 'profile' | 'video.other'
  image?: string
  jsonLd: object[]
}

export interface HeadTag {
  tag: 'meta' | 'link'
  attrs: Record<string, string>
}

export const defaultContext = (): SeoContext => ({ streamers: allStreamers(DEFAULT_CONFIG), clips: [] })

export const streamerPath = (login: string) => `/streamer/${publicSlug(login)}`

/**
 * Streamer pages that search engines may index. The rest stay live for visitors but are noindex and
 * left out of the sitemap, because pages that differ only by a clip list read as thin and dilute a
 * young domain. Widen this list as Search Console shows which names actually get impressions.
 */
// Keep Asmongold noindex pending explicit review of production clips.
export const INDEXED_STREAMERS = ['jynxzi', 'kaicenat', 'xqc', 'ishowspeed', 'pokimane', 'shroud', 'ninja', 'ludwig', 'summit1g', 'ironmouse']

interface StaticPage {
  path: string
  title: string
  description: string
}

const STATIC_PAGES: StaticPage[] = [
  {
    path: '/',
    title: `Live Twitch Channels & Recent Highlights | ${SITE_NAME}`,
    description: "See who's live on Twitch right now and watch recent highlights from the streamers ClipSpike tracks. Free to browse, no login.",
  },
  {
    path: '/clips',
    title: `${CLIPS_HEADING} | ${SITE_NAME}`,
    description: CLIPS_DESCRIPTION,
  },
  {
    path: '/streamers',
    title: `Tracked Streamers | ${SITE_NAME}`,
    description: 'See which Twitch streamers ClipSpike tracks, who is live right now, and build your own list with a primary and backups.',
  },
  {
    path: '/pro',
    title: `${publicOffer.priceLabel} Twitch Clipping Software for Windows | ${SITE_NAME}`,
    description: `${publicOffer.priceLabel} ${publicOffer.billing}, no subscription, ${publicOffer.trialDays}-day free trial. ClipSpike watches live Twitch chat and saves local 9:16 clips to your Windows PC when it spikes.`,
  },
  {
    path: '/about',
    title: `About ${SITE_NAME}`,
    description: 'ClipSpike browses Twitch clips. The Windows app watches chat and saves a vertical clip from a spike, a raid, !clip, or Save highlight.',
  },
  {
    path: '/privacy',
    title: `Web App Privacy Policy | ${SITE_NAME}`,
    description: 'How the ClipSpike web app handles data, cookies, embeds and optional analytics and advertising.',
  },
  {
    path: '/terms',
    title: `Web App Terms of Service | ${SITE_NAME}`,
    description: 'The terms that apply to using the ClipSpike web app.',
  },
]

const trimSlashes = (p: string) => p.replace(/^\/+|\/+$/g, '')

/** "/clips/" and "/clips" are the same route; the root is always "/". */
export function normalizePath(path: string): string {
  const t = trimSlashes(path.split(/[?#]/)[0])
  return t ? `/${t}` : '/'
}

/** Absolute, trailing-slash URL: GitHub Pages serves directory index files from the slash form. */
export function pageUrl(base: string, path: string): string {
  const b = trimSlashes(base)
  const p = trimSlashes(path)
  return `${SITE_ORIGIN}/${[b, p].filter(Boolean).join('/')}${b || p ? '/' : ''}`
}

const displayName = (login: string, clips: SeoClip[]) =>
  clips.find((c) => c.streamer.toLowerCase() === login.toLowerCase())?.streamer ?? login

const isoDuration = (s: number) => `PT${Math.max(1, Math.round(s))}S`

function videoObject(c: SeoClip): object | null {
  if (!c.thumbnailUrl || !c.title || Number.isNaN(Date.parse(c.createdAt))) return null
  return {
    '@type': 'VideoObject',
    name: c.title,
    description: `${c.title}${c.game ? ` (${c.game})` : ''} — a Twitch clip from ${c.streamer}.`,
    thumbnailUrl: [c.thumbnailUrl],
    uploadDate: new Date(c.createdAt).toISOString(),
    ...(c.duration ? { duration: isoDuration(c.duration) } : {}),
    ...(c.url ? { url: c.url } : {}),
    ...(c.views != null
      ? { interactionStatistic: { '@type': 'InteractionCounter', interactionType: 'https://schema.org/WatchAction', userInteractionCount: c.views } }
      : {}),
  }
}

export function clipItemList(clips: SeoClip[], limit = 10): object | null {
  const items = clips.map(videoObject).filter((v): v is object => v !== null).slice(0, limit)
  if (!items.length) return null
  return {
    '@type': 'ItemList',
    itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, item })),
  }
}

function breadcrumbs(base: string, trail: { name: string; path: string }[]): object {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [{ name: SITE_NAME, path: '/' }, ...trail].map((t, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name: t.name,
      item: pageUrl(base, t.path),
    })),
  }
}

/** Same @id as the SoftwareApplication in site/index.html, so both pages describe one product. */
const windowsApp = (url: string): object => ({
  '@type': 'SoftwareApplication',
  '@id': `${SITE_ORIGIN}/#windows-app`,
  name: SITE_NAME,
  description: 'ClipSpike for Windows watches live Twitch chat and saves a vertical 9:16 clip when it spikes.',
  image: `${SITE_ORIGIN}/clipspike-x-card.jpg`,
  applicationCategory: 'MultimediaApplication',
  operatingSystem: 'Windows 10, Windows 11 (64-bit)',
  offers: {
    '@type': 'Offer',
    price: `${publicOffer.priceLabel.slice(1)}.00`,
    priceCurrency: 'USD',
    description: `${publicOffer.billing} license for ${publicOffer.computers} computers after a ${publicOffer.trialDays}-day free trial`,
    url,
  },
})

const byViews = (a: SeoClip, b: SeoClip) => (b.views ?? 0) - (a.views ?? 0)

export function pageMeta(rawPath: string, base: string, ctx: SeoContext = defaultContext()): PageMeta {
  const path = normalizePath(rawPath)
  const known = STATIC_PAGES.find((p) => p.path === path)
  if (known) {
    const jsonLd: object[] = []
    // WebSite and Organization belong to the site root: see site/index.html.
    if (path !== '/') {
      jsonLd.push(breadcrumbs(base, [{ name: known.title.split(/ [|—] /)[0], path }]))
      if (path === '/clips') {
        const list = clipItemList(watchClips(ctx))
        if (list) jsonLd.push(list)
      }
      if (path === '/pro') jsonLd.push(windowsApp(pageUrl(base, path)))
    }
    return { title: known.title, description: known.description, path, indexable: true, ogType: 'website', jsonLd }
  }

  const m = /^\/streamer\/([^/]+)$/.exec(path)
  if (m && ctx.streamers.some((s) => publicSlug(s) === m[1].toLowerCase())) {
    const slug = m[1].toLowerCase()
    const channel = profileChannel(slug)
    const login = channel.login
    const name = channel.name ?? displayName(login, ctx.clips)
    const mine = ctx.clips.filter((c) => c.streamer.toLowerCase() === login).sort(byViews)
    const jsonLd: object[] = [breadcrumbs(base, [{ name: 'Streamers', path: '/streamers' }, { name, path }])]
    const list = clipItemList(mine)
    if (list) jsonLd.push(list)
    return {
      title: login === 'ironmouse' ? 'Ironmouse Clips | Recent Twitch Highlights on ClipSpike' : `${name} Twitch Clips & Highlights | ${SITE_NAME}`,
      description: login === 'ironmouse'
        ? 'Watch Ironmouse clips from Twitch. Start with the most viewed clip in the current collection or browse recent highlights ranked by views and chat activity.'
        : `Watch the best recent ${name} Twitch clips and highlights, ranked by views and chat activity on ${SITE_NAME}.`,
      path,
      indexable: INDEXED_STREAMERS.includes(slug),
      ogType: 'profile',
      jsonLd,
    }
  }

  // Non-prerendered permalinks and unknown paths are excluded from the index.
  const isClip = /^\/clips\/[^/]+$/.test(path)
  return {
    title: isClip ? `Twitch Clip | ${SITE_NAME}` : `Page not found | ${SITE_NAME}`,
    description: isClip ? 'Watch this Twitch highlight on ClipSpike.' : 'This page could not be found.',
    path,
    indexable: false,
    ogType: 'website',
    jsonLd: [],
  }
}

/** Clips that get a prerendered page for social previews. */
export function watchClips(ctx: SeoContext): SeoClip[] {
  return ctx.clips.filter((clip) =>
    !clip.mature && /^[a-z0-9_-]+$/i.test(String(clip.id)) && /^[a-z0-9_-]+$/i.test(clip.slug ?? '') &&
    /^https:\/\/[^\s]+$/i.test(clip.thumbnailUrl ?? '') && Boolean(videoObject(clip)),
  ).sort(byViews)
}

/** Always noindex: clip pages are thin and disappear when the clip leaves the feed. */
export function watchPageMeta(clip: SeoClip): PageMeta {
  return {
    title: `${clip.title} | ${SITE_NAME}`,
    description: `Watch ${clip.title}, a Twitch clip from ${clip.streamer}.`,
    path: `/clips/${clip.id}`,
    indexable: false,
    ogType: 'video.other',
    image: clip.thumbnailUrl,
    jsonLd: [],
  }
}

/** Paths that get a prerendered page, in sitemap order. */
export function prerenderPaths(ctx: SeoContext = defaultContext()): string[] {
  return [...STATIC_PAGES.map((p) => p.path), ...ctx.streamers.map(streamerPath)]
}

/** Single list of head tags (everything except <title> and JSON-LD) for a page. */
export function headTags(meta: PageMeta, base: string): HeadTag[] {
  const url = pageUrl(base, meta.path)
  const image = meta.image ?? pageUrl(base, OG_IMAGE).replace(/\/$/, '')
  const m = (key: 'name' | 'property', k: string, content: string): HeadTag => ({ tag: 'meta', attrs: { [key]: k, content } })
  return [
    m('name', 'description', meta.description),
    m('name', 'robots', meta.indexable ? 'index,follow' : 'noindex,follow'),
    { tag: 'link', attrs: { rel: 'canonical', href: url } },
    m('property', 'og:type', meta.ogType),
    m('property', 'og:site_name', SITE_NAME),
    m('property', 'og:title', meta.title),
    m('property', 'og:description', meta.description),
    m('property', 'og:url', url),
    m('property', 'og:image', image),
    m('property', 'og:image:width', '1200'),
    m('property', 'og:image:height', '630'),
    m('property', 'og:image:alt', `${SITE_NAME} — live Twitch highlights`),
    m('name', 'twitter:card', 'summary_large_image'),
    m('name', 'twitter:title', meta.title),
    m('name', 'twitter:description', meta.description),
    m('name', 'twitter:image', image),
  ]
}

/** Escapes "<" so JSON-LD can never close its own <script> element. */
export function jsonLdScript(meta: PageMeta): string {
  if (!meta.jsonLd.length) return ''
  const graph = { '@context': 'https://schema.org', '@graph': meta.jsonLd }
  return JSON.stringify(graph).replace(/</g, '\\u003c')
}

/** Selector that finds the existing element a head tag would replace. */
export function tagSelector(t: HeadTag): string {
  if (t.tag === 'link') return `link[rel="${t.attrs.rel}"]`
  return t.attrs.name ? `meta[name="${t.attrs.name}"]` : `meta[property="${t.attrs.property}"]`
}
