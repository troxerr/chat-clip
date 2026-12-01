import { describe, expect, it } from 'vitest'
import { renderReview, topClips } from './top-clips.mjs'

const clip = (id, views, extra = {}) => ({ id, title: `t-${id}`, streamer: 's', game: 'g', views, duration: 10, url: `https://twitch.tv/${id}`, thumbnailUrl: `https://cdn/${id}.jpg`, ...extra })

describe('topClips', () => {
  it('sorts by views, caps the count and accepts a bare array', () => {
    const data = { clips: [clip('a', 5), clip('b', 50), clip('c', 20)] }
    expect(topClips(data, 2).map((c) => c.id)).toEqual(['b', 'c'])
    expect(topClips([clip('a', 1)], 5)).toHaveLength(1)
  })

  it('ignores junk rows and bad payloads', () => {
    expect(topClips({ clips: [null, { id: 3 }, clip('ok', 1)] }).map((c) => c.id)).toEqual(['ok'])
    expect(topClips(null)).toEqual([])
  })
})

describe('renderReview', () => {
  it('escapes titles, shows labels and ids, and drops non-https urls', () => {
    const html = renderReview([clip('x1', 9, { title: '<script>alert(1)</script>', matureLabels: ['MatureGame'], url: 'javascript:alert(1)' })])
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('MatureGame')
    expect(html).toContain('<code>x1</code>')
    expect(html).not.toContain('javascript:')
  })
})
