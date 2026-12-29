import { describe, expect, it } from 'vitest'
import { defaultContext, pageMeta, prerenderPaths, watchClips, watchPageMeta, type SeoContext } from '../src/lib/seo'
import { buildArchive, renderPage, renderSitemap } from './prerender'

const template = `<!doctype html><html><head><title>Old</title>
<meta name="description" content="old" />
<link rel="canonical" href="https://clipspike.com/app/" />
<meta property="og:title" content="old" />
<meta name="twitter:title" content="old" />
</head><body><div id="root"></div></body></html>`
const ctx: SeoContext = { streamers: ['xqc'], clips: [] }

describe('prerender', () => {
  it('tracks zackrawrr under the existing unindexed Asmongold URL even with playable clips', () => {
    const profile = '/streamer/asmongold'
    const data = defaultContext()
    expect(data.streamers).toContain('zackrawrr')
    expect(data.streamers).not.toContain('asmongold')
    expect(prerenderPaths(data)).toContain(profile)
    expect(prerenderPaths(data)).not.toContain('/streamer/zackrawrr')
    const render = () => renderPage(template, pageMeta(profile, '/app/', data), '/app/', data)
    expect(render()).toContain('https://www.twitch.tv/zackrawrr')
    expect(render()).toContain('noindex,follow')
    data.clips.push({
      id: 'ExampleSlug', slug: 'ExampleSlug', title: 'New highlight', streamer: 'Zackrawrr',
      thumbnailUrl: 'https://example.com/clip.jpg', createdAt: '2026-01-01T12:00:00Z',
    })
    const html = render()
    expect(html).toContain('Asmongold Twitch Clips')
    expect(html).toContain('href="https://clipspike.com/app/streamer/asmongold/"')
    expect(html).toContain('href="https://clipspike.com/app/clips/ExampleSlug/"')
    expect(html).toContain('@zackrawrr')
    expect(html).toContain('noindex,follow')
    const indexed = prerenderPaths(data).filter(path => pageMeta(path, '/app/', data).indexable)
    expect(renderSitemap('/app/', indexed, '2026-01-01')).not.toMatch(/asmongold|zackrawrr/)
  })

  it('replaces template head tags and fills the root with crawlable content', () => {
    const html = renderPage(template, pageMeta('/streamer/xqc', '/app/', ctx), '/app/', ctx)
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/rel="canonical"/g)).toHaveLength(1)
    expect(html).toContain('href="https://clipspike.com/app/streamer/xqc/"')
    expect(html).not.toContain('content="old"')
    expect(html).toContain('<div id="root"><main class="prerendered"><h1>xqc Twitch Clips')
    expect(html).toContain('data-seo-jsonld="/streamer/xqc"')
  })

  it('builds a noindex watch page with a clip-specific preview while excluding flagged clips', () => {
    const clip = {
      id: 'ExampleSlug', slug: 'ExampleSlug', title: 'A great play', streamer: 'xqc', url: 'https://clips.twitch.tv/ExampleSlug',
      thumbnailUrl: 'https://example.com/clip.jpg', createdAt: '2026-01-01T12:00:00Z',
    }
    const clips = [clip, { ...clip, id: 'MatureClip', mature: true }]
    expect(watchClips({ ...ctx, clips })).toEqual([clip])
    const context = { ...ctx, clips }
    const collection = renderPage(template, pageMeta('/clips', '/app/', context), '/app/', context)
    expect(collection).toContain('<h1>Best Twitch Clips by Streamer and Game</h1>')
    expect(collection).toContain('<a href="https://clipspike.com/app/clips/ExampleSlug/">A great play</a>')
    expect(collection).not.toContain('MatureClip')
    const html = renderPage(template, watchPageMeta(clip), '/app/', { ...ctx, clips })
    expect(html).toContain('content="https://example.com/clip.jpg"')
    expect(html).toContain('>Open on Twitch</a>')
    expect(html).toContain('content="noindex,follow"')
  })

  it('prerenders the Pro offer and links every app page to the marketing site', () => {
    const html = renderPage(template, pageMeta('/pro', '/app/', ctx), '/app/', ctx)
    expect(html).toContain('<caption>Free vs. ClipSpike Pro</caption>')
    expect(html).toContain('"@type":"SoftwareApplication"')
    expect(html).toContain('"price":"39.00","priceCurrency":"USD"')
    expect(html).toContain('<a href="/">ClipSpike home</a>')
    expect(html).toContain('<a href="/vod-checker/">Free Twitch VOD checker, no login</a>')
  })

  it('keeps clips that left the feed and adds the new top clips', () => {
    const row = (id: string, title = id) => ({ id, title, streamer: 'xqc', createdAt: '2026-01-01T12:00:00Z', views: 5 })
    const archived = [row('old'), row('flagged', 'nsfw')]
    const { rows, clips } = buildArchive(archived, [row('new'), row('other')], new Set(['new']), ['xqc'])
    expect(rows.map((r) => r.id)).toEqual(['old', 'flagged', 'new'])
    expect(clips.map((c) => c.id).sort()).toEqual(['new', 'old'])
  })

  it('lists every generated page in the sitemap', () => {
    const xml = renderSitemap('/app/', prerenderPaths(ctx), '2026-01-01')
    expect(xml.match(/<loc>/g)).toHaveLength(prerenderPaths(ctx).length)
    expect(xml).toContain('<loc>https://clipspike.com/app/streamer/xqc/</loc>')
  })
})
