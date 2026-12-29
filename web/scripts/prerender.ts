// Build-time static generation for GitHub Pages. Pages answers unknown paths with HTTP 404 (via
// the root 404.html fallback), so every indexable route gets a real <path>/index.html with its own
// head tags and JSON-LD, plus a sitemap listing them. The SPA still boots over the static body.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { profileChannel } from '../src/lib/streamerConfig'
import { loadEnv, type Plugin } from 'vite'
import { buildConfig } from '../src/monetization/config'
import {
  defaultContext,
  headTags,
  jsonLdScript,
  pageMeta,
  pageUrl,
  prerenderPaths,
  SITE_LINKS,
  watchClips,
  watchPageMeta,
  type HeadTag,
  type PageMeta,
  type SeoClip,
  type SeoContext,
} from '../src/lib/seo'
import { proComparison, publicOffer } from '../src/monetization/offer'
import { parseClips } from '../src/lib/twitchData'

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const renderTag = (t: HeadTag) =>
  `<${t.tag} ${Object.entries(t.attrs).map(([k, v]) => `${k}="${escapeHtml(v)}"`).join(' ')} />`

/** Removes the head tags the generator owns so the template's defaults are not duplicated. */
function stripManagedHead(html: string): string {
  return html
    .replace(/\s*<title>[\s\S]*?<\/title>/, '')
    .replace(/\s*<meta (?:name|property)="(?:description|robots|og:[^"]*|twitter:[^"]*)"[^>]*>/g, '')
    .replace(/\s*<link rel="canonical"[^>]*>/g, '')
}

export function renderPage(template: string, meta: PageMeta, base: string, ctx: SeoContext): string {
  const head = [
    `<title>${escapeHtml(meta.title)}</title>`,
    ...headTags(meta, base).map(renderTag),
    ...(jsonLdScript(meta) ? [`<script type="application/ld+json" data-seo-jsonld="${escapeHtml(meta.path)}">${jsonLdScript(meta)}</script>`] : []),
  ]
    .map((l) => `    ${l}`)
    .join('\n')

  const nav = prerenderPaths(ctx)
    .map((p) => `<li><a href="${pageUrl(base, p)}">${escapeHtml(pageMeta(p, base, ctx).title.split(/ [|—] /)[0])}</a></li>`)
    .join('')
  const collection = meta.path === '/clips'
  const profile = meta.ogType === 'profile' ? profileChannel(meta.path.slice('/streamer/'.length)) : undefined
  const linked = profile?.login === 'ironmouse' || Boolean(profile?.name)
  const matches = collection ? watchClips(ctx) : (linked ? watchClips(ctx) : ctx.clips)
    .filter(c => c.streamer.toLowerCase() === profile?.login)
  const source = profile?.name
    ? `<p><a href="https://www.twitch.tv/${encodeURIComponent(profile.login)}">Watch @${escapeHtml(profile.login)} on Twitch</a></p>`
    : ''
  const clips = matches.slice(0, 10).map((c) => {
    const title = escapeHtml(c.title)
    const label = collection || linked ? `<a href="${pageUrl(base, `/clips/${c.id}`)}">${title}</a>` : title
    return `<li>${label} — ${escapeHtml(c.streamer)}</li>`
  }).join('')
  const watch = meta.ogType === 'video.other'
    ? ctx.clips.find((clip) => `/clips/${clip.id}` === meta.path)
    : undefined
  const twitchLink = watch?.url && /^https:\/\/(?:clips\.|www\.)?twitch\.tv\//i.test(watch.url)
    ? `<p><a href="${escapeHtml(watch.url)}">Open on Twitch</a></p>`
    : ''
  const heading = watch?.title ?? meta.title.split(/ [|—] /)[0]
  // React replaces #root's contents on boot; this is the no-JS / crawler-first view.
  const replay = meta.path === '/'
    ? `<p><a href="${pageUrl(base, '/clips')}">Browse recent Twitch clips</a> or <a href="/vod-checker/?sample=ranked">try a sample replay</a> and review the chat spike at 40:40.</p>`
    : ''
  const offer = meta.path === '/pro'
    ? `<p>${publicOffer.priceLabel} ${publicOffer.billing} for ${publicOffer.computers} computers. <a href="/windows.html">Download the free ${publicOffer.trialDays}-day Windows trial</a>.</p>` +
      '<table><caption>Free vs. ClipSpike Pro</caption><thead><tr><th scope="col">Feature</th><th scope="col">Free</th><th scope="col">Pro</th></tr></thead><tbody>' +
      proComparison.map(([feature, free, pro]) => `<tr><th scope="row">${escapeHtml(feature)}</th><td>${escapeHtml(free)}</td><td>${escapeHtml(pro)}</td></tr>`).join('') +
      '</tbody></table>'
    : ''
  const siteLinks = SITE_LINKS.map(([href, label]) => `<li><a href="${href}">${escapeHtml(label)}</a></li>`).join('')
  const body = `<main class="prerendered"><h1>${escapeHtml(heading)}</h1>${twitchLink}<p>${escapeHtml(meta.description)}</p>${source}${replay}${offer}${clips ? `<ul>${clips}</ul>` : ''}<nav aria-label="Site"><ul>${siteLinks}${nav}</ul></nav></main>`

  return stripManagedHead(template)
    .replace('</head>', `${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`)
}

export function renderSitemap(base: string, paths: string[], lastmod: string): string {
  const urls = paths.map((p) => `  <url><loc>${pageUrl(base, p)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
}

/** Each build archives this many of the most viewed clips, so their shared links keep working. */
const ARCHIVE_TOP_CLIPS = 12

interface RawRow { id: string }

function readRows(outDir: string, name: string): RawRow[] {
  const file = join(outDir, 'data', name)
  if (!existsSync(file)) return []
  const rows = (JSON.parse(readFileSync(file, 'utf8')) as { clips?: unknown }).clips
  // Publishing over an unreadable archive would lose every old clip page, so fail the build.
  if (!Array.isArray(rows)) throw new Error(`${name} has no clips array`)
  return rows as RawRow[]
}

/**
 * An archived clip keeps its page after it leaves the feed. `rows` is the archive to publish for the
 * next build: everything already archived plus this build's top clips. `clips` is what to render now;
 * flagged clips lose their page but stay in `rows`, so a label that is later removed restores them.
 */
export function buildArchive(archived: RawRow[], feed: RawRow[], topIds: Set<string>, streamers: string[]) {
  const known = new Set(archived.map((row) => row.id))
  const rows = [...archived, ...feed.filter((row) => topIds.has(row.id) && !known.has(row.id))]
  const ids = new Set(rows.map((row) => row.id))
  const inFeed = new Set(feed.map((row) => row.id))
  // Parse with the feed so scores stay relative to the current clips.
  const parsed = parseClips({ clips: [...feed, ...rows.filter((row) => !inFeed.has(row.id))] }, streamers) ?? []
  return { rows, clips: parsed.filter((clip) => ids.has(String(clip.id)) && !clip.mature) }
}

export function loadClips(outDir: string, streamers: string[]): SeoClip[] {
  const file = join(outDir, 'data', 'clips.json')
  if (!existsSync(file)) return []
  try {
    return (parseClips(JSON.parse(readFileSync(file, 'utf8')), streamers) ?? []).filter((c) => !c.mature)
  } catch {
    return []
  }
}

export function prerender(): Plugin {
  let base = '/'
  let outDir = 'dist'
  let analytics = buildConfig({}, []).analytics
  return {
    name: 'clipspike-prerender',
    apply: 'build',
    configResolved(config) {
      base = config.base
      outDir = config.build.outDir
      analytics = buildConfig(loadEnv(config.mode, config.envDir || config.root), []).analytics
    },
    writeBundle() {
      const defaults = defaultContext()
      const ctx = { ...defaults, clips: loadClips(outDir, defaults.streamers) }
      const template = readFileSync(join(outDir, 'index.html'), 'utf8')
      const paths = prerenderPaths(ctx)
      const playable = watchClips(ctx)
      mkdirSync(join(outDir, 'data'), { recursive: true })
      writeFileSync(join(outDir, 'data', 'site-analytics.json'), JSON.stringify(analytics))
      writeFileSync(join(outDir, 'data', 'featured.json'), JSON.stringify(playable[0] ?? null))
      const topIds = new Set(playable.slice(0, ARCHIVE_TOP_CLIPS).map((clip) => String(clip.id)))
      const archive = buildArchive(readRows(outDir, 'clip-archive.json'), readRows(outDir, 'clips.json'), topIds, defaults.streamers)
      writeFileSync(join(outDir, 'data', 'clip-archive.json'), JSON.stringify({ clips: archive.rows }))
      const kept = watchClips({ ...defaults, clips: archive.clips })
      const keptIds = new Set(kept.map((clip) => clip.id))
      const watchPages = [...kept, ...playable.filter((clip) => !keptIds.has(clip.id))].map(watchPageMeta)
      const pages = paths.map((path) => pageMeta(path, base, ctx))
      const watchCtx = { ...ctx, clips: [...kept, ...playable] }
      for (const meta of [...pages, ...watchPages]) {
        const { path } = meta
        const dir = path === '/' ? outDir : join(outDir, ...path.split('/').filter(Boolean))
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.html'), renderPage(template, meta, base, meta.ogType === 'video.other' ? watchCtx : ctx))
      }
      // The app loads this when the clip is no longer in clips.json.
      for (const clip of kept) writeFileSync(join(outDir, 'clips', String(clip.id), 'clip.json'), JSON.stringify(clip))
      writeFileSync(join(outDir, 'sitemap.xml'), renderSitemap(base, [...pages, ...watchPages].filter((meta) => meta.indexable).map((meta) => meta.path), new Date().toISOString().slice(0, 10)))
    },
  }
}
