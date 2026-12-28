import { describe, expect, it } from 'vitest'
import { pageMeta, prerenderPaths, watchClips, watchPageMeta, type SeoContext } from '../src/lib/seo'
import { buildArchive, renderPage, renderSitemap } from './prerender'

const template = `<!doctype html><html><head><title>Old</title>
<meta name="description" content="old" />
<link rel="canonical" href="https://clipspike.com/app/" />
<meta property="og:title" content="old" />
<meta name="twitter:title" content="old" />
</head><body><div id="root"></div></body></html>`
const ctx: SeoContext = { streamers: ['xqc'], clips: [] }

describe('prerender', () => {
  it('replaces template head tags and fills the root with crawlable content', () => {
    const html = renderPage(template, pageMeta('/streamer/xqc', '/app/', ctx), '/app/', ctx)
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/rel="canonical"/g)).toHaveLength(1)
    expect(html).toContain('href="https://clipspike.com/app/streamer/xqc/"')
    expect(html).not.toContain('content="old"')
    expect(html).toContain('<div id="root"><main class="prerendered"><h1>xqc Twitch Clips')
    expect(html).toContain('data-seo-jsonld="/streamer/xqc"')
  })

  it('builds a watch page with an embed and clip-specific preview while excluding flagged clips', () => {
    const clip = {
      id: 'ExampleSlug', slug: 'ExampleSlug', title: 'A great play', streamer: 'xqc',
      thumbnailUrl: 'https://example.com/clip.jpg', createdAt: '2026-01-01T12:00:00Z',
    }
    const clips = [clip, { ...clip, id: 'MatureClip', mature: true }]
    expect(watchClips({ ...ctx, clips })).toEqual([clip])
    const context = { ...ctx, clips }
    const collection = renderPage(template, pageMeta('/clips', '/app/', context), '/app/', context)
    expect(collection).toContain('<h1>Best Twitch Clips by Streamer and Game</h1>')
    expect(collection).toContain('<a href="https://clipspike.com/app/clips/ExampleSlug/">A great play</a>')
    expect(collection).not.toContain('MatureClip')
    const html = renderPage(template, watchPageMeta(clip, '/app/', true), '/app/', { ...ctx, clips })
    expect(html).toContain('content="https://example.com/clip.jpg"')
    expect(html).toContain('src="https://clips.twitch.tv/embed?clip=ExampleSlug')
    expect(html).toContain('autoplay=false')
    expect(html).toContain('"@type":"VideoObject"')
    expect(watchPageMeta(clip, '/app/', false).indexable).toBe(false)
  })

  it('keeps clips that left the feed and adds newly indexed ones', () => {
    const row = (id: string, title = id) => ({ id, title, streamer: 'xqc', createdAt: '2026-01-01T12:00:00Z', views: 5 })
    const archived = [row('old'), row('flagged', 'nsfw')]
    const { rows, clips } = buildArchive(archived, [row('new'), row('unindexed')], new Set(['new']), ['xqc'])
    expect(rows.map((r) => r.id)).toEqual(['old', 'flagged', 'new'])
    expect(clips.map((c) => c.id).sort()).toEqual(['new', 'old'])
  })

  it('lists every generated page in the sitemap', () => {
    const xml = renderSitemap('/app/', prerenderPaths(ctx), '2026-01-01')
    expect(xml.match(/<loc>/g)).toHaveLength(prerenderPaths(ctx).length)
    expect(xml).toContain('<loc>https://clipspike.com/app/streamer/xqc/</loc>')
  })
})
