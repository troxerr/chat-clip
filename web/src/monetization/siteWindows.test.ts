/// <reference types="node" />
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { publicOffer } from './offer'

// vitest runs with cwd = web/
const html = readFileSync('../site/windows.html', 'utf8')
const capture = readFileSync('../site/capture.html', 'utf8')
const home = readFileSync('../site/index.html', 'utf8')
const setup = 'https://github.com/troxerr/chat-clip/releases/download/win-v0.1.19/ClipSpike-0.1.19-x64.exe'
const portable = 'https://github.com/troxerr/chat-clip/releases/download/win-v0.1.19/ClipSpike-0.1.19-x64-portable.exe'

describe('site/windows.html', () => {
  it('links the published 0.1.19 trial and the Polar checkout, and identifies the signed installer', () => {
    expect(html).toContain(setup)
    expect(html).toContain(portable)
    expect(html).toContain(publicOffer.checkoutUrl)
    expect(html.indexOf(setup)).toBeLessThan(html.indexOf(publicOffer.checkoutUrl))
    expect(html).toContain(publicOffer.priceLabel)
    expect(html).toContain("Signed with Azure Artifact Signing.")
    expect(html).toMatch(/SmartScreen/)
    expect(html).not.toContain('releases/latest')
    expect(html).not.toContain('coming soon')
    expect(html).not.toMatch(/href="(?!https:)[^"]*\.exe"/)
    const win = JSON.parse(readFileSync('../win/build-config.json', 'utf8')) as { checkoutUrl: string; priceLabel: string }
    expect(win.checkoutUrl).toBe(publicOffer.checkoutUrl)
    expect(win.priceLabel).toBe(publicOffer.priceLabel)
  })

  it('uses only relative asset paths so it works under any base path', () => {
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1])
    for (const r of refs.filter((r) => !/^https?:/.test(r) && !r.startsWith('/app/'))) expect(r.startsWith('/')).toBe(false)
  })
})

const jsonLd = (page: string) =>
  [...page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]))

describe('structured data', () => {
  it.each([
    'index.html', 'capture.html', 'vod-checker/index.html', 'opusclip-streamladder-alternatives/index.html',
    'twitch-to-tiktok-auto-clipper/index.html', 'twitch-vod-highlight-finder/index.html',
  ])('keeps the FAQ schema on %s in step with the visible answers', (path) => {
    const page = readFileSync(`../site/${path}`, 'utf8')
    const text = (el: Element) => el.textContent!.replace(/\s+/g, ' ').trim()
    const doc = new DOMParser().parseFromString(page, 'text/html')
    const visible = [...doc.querySelectorAll('summary, h3')].map((q) => [text(q), q.nextElementSibling && text(q.nextElementSibling)])
    const faq = jsonLd(page).find((d) => d['@type'] === 'FAQPage')
    expect(faq.mainEntity.length).toBeGreaterThan(0)
    for (const q of faq.mainEntity) expect(visible).toContainEqual([q.name, q.acceptedAnswer.text])
  })

  it('names the site on the root page and marks the checker as a free web app', () => {
    expect(jsonLd(home)[0]['@graph'][0]).toMatchObject({ '@type': 'WebSite', url: 'https://clipspike.com/' })
    expect(jsonLd(readFileSync('../site/vod-checker/index.html', 'utf8'))[0]).toMatchObject({ '@type': 'WebApplication', offers: { price: '0' } })
  })
})

describe('ClipSpike landing pages', () => {
  it('keeps the homepage structured data on the same release as the download page', () => {
    expect(home).toContain('"softwareVersion": "0.1.19"')
    expect(home).toContain(`"downloadUrl": "${setup}"`)
  })

  it('leads with the VOD checker and keeps the Windows trial before checkout', () => {
    expect(home).toContain('href="/app/clips/"')
    expect(home).toContain('href="/capture.html"')
    expect(home).toContain('class="btn primary" href="/vod-checker/"')
    expect(home).toContain('href="windows.html" data-funnel="homepage_download"')
    expect(home).toContain(`href="${publicOffer.checkoutUrl}" data-checkout="homepage"`)
    expect(home.indexOf('href="windows.html" data-funnel="homepage_download"'))
      .toBeLessThan(home.indexOf(`href="${publicOffer.checkoutUrl}"`))
  })

  it('shows Windows pricing, the trial link, and a downloadable sample on the capture page', () => {
    expect(capture).toContain(publicOffer.checkoutUrl)
    expect(capture).toContain(publicOffer.priceLabel)
    expect(capture).toContain('href="windows.html"')
    expect(capture).toContain('href="media/sample-highlight.mp4" download')
    expect(capture).not.toContain(setup)
    expect(capture).not.toContain(portable)
    expect(capture).toContain("The Windows installer is signed.")
    expect(capture).not.toContain('Mac release coming soon')
  })

  it('includes SEO metadata and a skip link on site/windows.html', () => {
    expect(html).toContain('<meta name="description"')
    expect(html).toContain('<meta property="og:title" content="Download for Windows — ClipSpike">')
    expect(html).toContain('<a class="skip-link" href="#windows-download">Skip to content</a>')
  })

  it('reopens privacy settings and withdraws analytics without changing ad consent', async () => {
    const script = readFileSync('../site/analytics.js', 'utf8')
    const sandboxWindow: { plausible?: { init?: () => void; o?: Record<string, unknown> }; dispatchEvent?: () => boolean } = { dispatchEvent: () => true }
    const page = document.implementation.createHTMLDocument()
    page.body.append(page.createElement('footer'))
    let reloaded = false
    const locationStub = { pathname: '/', hostname: 'localhost', reload: () => { reloaded = true } }
    localStorage.setItem('clipspike:consent', JSON.stringify({ v: 1, ads: true, analytics: true }))
    const mockFetch = async () => new Response(JSON.stringify({
      provider: 'plausible',
      domain: 'clipspike.com',
      src: '/js/pa-test.js',
    }), { status: 200 })

    try {
      runInNewContext(script, { window: sandboxWindow, document: page, localStorage, location: locationStub, fetch: mockFetch, Event })
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(typeof sandboxWindow.plausible?.init).toBe('function')
      const transform = sandboxWindow.plausible?.o?.transformRequest as (event: object) => object | null
      const event = { n: 'pageview' }
      expect(transform(event)).toBe(event)
      const tag = page.head.querySelector<HTMLScriptElement>('script[src="/js/pa-test.js"]')
      expect(tag?.dataset.domain).toBe('clipspike.com')
      const banner = page.querySelector<HTMLElement>('#analytics-preferences')!
      expect(banner.hidden).toBe(true)
      page.querySelector<HTMLButtonElement>('footer button')!.click()
      expect(banner.hidden).toBe(false)
      Array.from(banner.querySelectorAll('button')).find((button) => button.textContent === 'Decline')!.click()
      expect(JSON.parse(localStorage.getItem('clipspike:consent')!)).toEqual({ v: 1, ads: true, analytics: false })
      expect(transform(event)).toBeNull()
      expect(reloaded).toBe(true)
    } finally {
      localStorage.removeItem('clipspike:consent')
    }
  })
})
