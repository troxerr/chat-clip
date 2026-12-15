import { describe, expect, it } from 'vitest'
import { safeTwitchUrl } from './embed'

describe('safeTwitchUrl', () => {
  it('keeps https Twitch URLs', () => {
    expect(safeTwitchUrl('https://clips.twitch.tv/abc')).toBe('https://clips.twitch.tv/abc')
    expect(safeTwitchUrl('https://www.twitch.tv/videos/123')).toBe('https://www.twitch.tv/videos/123')
  })
  it.each([undefined, '', 'javascript:alert(1)', 'data:text/html,x', 'http://clips.twitch.tv/a', 'https://evil.example/twitch.tv', 'https://twitch.tv.evil.example/', 'not a url'])(
    'drops %s',
    (value) => expect(safeTwitchUrl(value)).toBeUndefined(),
  )
})
