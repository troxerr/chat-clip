// Build-time static generation for GitHub Pages. Pages answers unknown paths with HTTP 404 (via
// the root 404.html fallback), so every indexable route gets a real <path>/index.html with its own
// head tags and JSON-LD, plus a sitemap listing them. The SPA still boots over the static body.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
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
  const ironmouse = meta.path === '/streamer/ironmouse'
  const matches = ironmouse ? watchClips(ctx).filter(c => c.streamer.toLowerCase() === 'ironmouse') : collection ? watchClips(ctx) : ctx.clips.filter((c) => meta.path.endsWith(`/${c.streamer.toLowerCase()}`))
  const clips = matches.slice(0, 10).map((c) => {
    const title = escapeHtml(c.title)
    const label = collection || ironmouse ? `<a href="${pageUrl(base, `/clips/${c.id}`)}">${title}</a>` : title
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
  const body = `<main class="prerendered"><h1>${escapeHtml(heading)}</h1>${twitchLink}<p>${escapeHtml(meta.description)}</p>${replay}${offer}${clips ? `<ul>${clips}</ul>` : ''}<nav aria-label="Site"><ul>${siteLinks}${nav}</ul></nav></main>`

  return stripManagedHead(template)
    .replace('</head>', `${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root">${body}</div>`)
}

export function renderSitemap(base: string, paths: string[], lastmod: string): string {
  const urls = paths.map((p) => `  <url><loc>${pageUrl(base, p)}</loc><lastmod>${lastmod}</lastmod></url>`).join('\n')
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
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
      const pages = [...paths.map((path) => pageMeta(path, base, ctx)), ...playable.map(watchPageMeta)]
      for (const meta of pages) {
        const { path } = meta
        const dir = path === '/' ? outDir : join(outDir, ...path.split('/').filter(Boolean))
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, 'index.html'), renderPage(template, meta, base, ctx))
      }
      writeFileSync(join(outDir, 'sitemap.xml'), renderSitemap(base, pages.filter((meta) => meta.indexable).map((meta) => meta.path), new Date().toISOString().slice(0, 10)))
    },
  }
}
