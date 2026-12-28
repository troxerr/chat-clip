import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { useClipStore } from './store/useClipStore'

const initial = { ...useClipStore.getState(), refreshData: async () => {} }

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

describe('routing', () => {
  beforeEach(() => useClipStore.setState(initial, true))

  it('uses the Twitch source for Asmongold clips and attribution', () => {
    useClipStore.setState({
      clips: [{ ...initial.clips[0], streamer: 'zackrawrr', title: 'Channel highlight', game: 'Chess' }],
    })
    renderAt('/streamer/asmongold/')
    expect(screen.getByRole('heading', { name: 'Asmongold clips & highlights' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Channel highlight' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Watch @zackrawrr on Twitch' }))
      .toHaveAttribute('href', 'https://www.twitch.tv/zackrawrr')
    expect(document.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'noindex,follow')
  })

  it('renders Home at /', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Live Twitch channels and recent highlights' })).toBeInTheDocument()
    expect(screen.getByText('Top Twitch highlights')).toBeInTheDocument()
  })

  it('filters clips by streamer and sort on /clips', async () => {
    const user = userEvent.setup()
    renderAt('/clips')
    expect(screen.getByRole('heading', { name: 'Best Twitch Clips by Streamer and Game' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
    await user.selectOptions(screen.getByLabelText('Streamer'), 'jynxzi')
    expect(screen.getByRole('status')).toHaveTextContent('4 of 10 highlights')
    await user.type(screen.getByLabelText('Search clips'), 'zzz')
    expect(screen.getByText('No highlights match “zzz”.')).toBeInTheDocument()
  })

  it('restores and updates a quick time range', async () => {
    const user = userEvent.setup()
    renderAt('/clips?range=week')
    expect(screen.getByRole('button', { name: 'Past 7 days' })).toHaveAttribute('aria-pressed', 'true')
    await user.click(screen.getByRole('button', { name: 'Any time' }))
    expect(screen.getByRole('button', { name: 'Any time' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
  })

  it('offers a macOS waitlist with an email fallback', async () => {
    const user = userEvent.setup()
    renderAt('/pro?platform=mac')
    expect(screen.getByRole('heading', { name: 'ClipSpike for macOS waitlist' })).toBeInTheDocument()
    await user.type(screen.getByLabelText('Email address'), 'viewer@example.com')
    await user.click(screen.getByRole('button', { name: 'Continue by email' }))
    expect(screen.getByRole('link', { name: 'send your request by email' })).toHaveAttribute(
      'href', expect.stringContaining('mailto:support@clipspike.com?subject=ClipSpike%20for%20macOS%20waitlist'),
    )
  })

  it('restores filters from URL params on /clips', () => {
    renderAt('/clips?streamer=pixelmoth&game=Celeste&sort=views&q=cat')
    expect(screen.getByRole('status')).toHaveTextContent('1 of 10 highlights')
    expect(screen.getByLabelText('Streamer')).toHaveValue('pixelmoth')
    expect(screen.getByLabelText('Game')).toHaveValue('Celeste')
    expect(screen.getByLabelText('Sort by')).toHaveValue('views')
    expect(screen.getByLabelText('Search clips')).toHaveValue('cat')
  })

  it('shows an empty state with a working clear button', async () => {
    const user = userEvent.setup()
    renderAt('/clips?q=zzz')
    expect(screen.getByText('No highlights match “zzz”.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
    expect(screen.getByLabelText('Search clips')).toHaveValue('')
  })

  it('clears filters with matching results and preserves the sort order', async () => {
    const user = userEvent.setup()
    renderAt('/clips?streamer=jynxzi&sort=views')
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
    expect(screen.getByLabelText('Streamer')).toHaveValue('all')
    expect(screen.getByLabelText('Sort by')).toHaveValue('views')
    expect(screen.queryByRole('button', { name: 'Clear filters' })).not.toBeInTheDocument()
  })

  it('shows shared filter values even when they are missing from the current data', () => {
    renderAt('/clips?streamer=unlisted&game=Unlisted&min=77')
    expect(screen.getByLabelText('Streamer')).toHaveValue('unlisted')
    expect(screen.getByLabelText('Game')).toHaveValue('Unlisted')
    expect(screen.getByLabelText('Minimum score')).toHaveValue('77')
  })

  it('shows a Trending now section on Home', () => {
    renderAt('/')
    expect(screen.getByRole('heading', { name: 'Trending now' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'See all trending' })).toHaveAttribute(
      'href',
      '/clips?sort=trending&range=week',
    )
  })

  it('keeps the footer disclosure truthful when nothing is sponsored', () => {
    renderAt('/')
    expect(screen.getByText(/Not affiliated with or endorsed by Twitch/)).toBeInTheDocument()
    expect(screen.queryByText(/sponsored or affiliate links/)).toBeNull()
  })

  it('opens a clip detail and dismisses it', async () => {
    const user = userEvent.setup()
    renderAt('/clips')
    await user.click(screen.getByRole('link', { name: /Chat explodes after the 1v4 ace/ }))
    expect(screen.getByRole('heading', { name: /1v4 ace/ })).toBeInTheDocument()
    expect(screen.getByText('2:05:22')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Dismiss' }))
    expect(screen.getByRole('status')).toHaveTextContent('9 highlights')
  })

  it('shows not found for an unknown clip', async () => {
    useClipStore.setState({ loadState: 'ready' })
    renderAt('/clips/999')
    expect(await screen.findByRole('heading', { name: 'Clip not found' })).toBeInTheDocument()
  })

  it('renders About at /about', () => {
    renderAt('/about')
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument()
  })

  it('renders the 404 page for unknown routes', () => {
    renderAt('/nope/nothing')
    expect(screen.getByRole('heading', { name: /404/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back home' })).toHaveAttribute('href', '/')
  })

  it('navigates via the nav links', async () => {
    const user = userEvent.setup()
    renderAt('/')
    await user.click(screen.getByRole('link', { name: 'About' }))
    expect(screen.getByRole('heading', { name: 'About' })).toBeInTheDocument()
    await user.click(screen.getByRole('link', { name: 'Home' }))
    expect(screen.getByRole('heading', { name: 'Live Twitch channels and recent highlights' })).toBeInTheDocument()
  })
})

describe('branding', () => {
  it('shows the ClipSpike name in the header', () => {
    renderAt('/')
    expect(screen.getByText('Clip', { selector: '.brand' })).toBeInTheDocument()
    expect(document.querySelector('.brand')).toHaveTextContent('ClipSpike')
  })
})

describe('backup streamer', () => {
  beforeEach(() => useClipStore.setState(initial, true))

  it('switches to a backup when the featured streamer goes offline and back', () => {
    useClipStore.setState({
      dataSource: 'live',
      loadState: 'ready',
      generatedAt: new Date().toISOString(),
      streamStatus: { jynxzi: 'live', xqc: 'live' },
    })
    renderAt('/')
    expect(screen.getByLabelText('Current streamer')).toHaveTextContent('jynxzi')
    act(() => useClipStore.getState().setStreamStatus({ jynxzi: 'offline', xqc: 'live' }))
    expect(screen.getByLabelText('Current streamer')).toHaveTextContent('xqc')
    expect(screen.getByText(/Switched to backup/)).toBeInTheDocument()
    act(() => useClipStore.getState().setStreamStatus({ jynxzi: 'live' }))
    expect(screen.queryByText(/Switched to backup/)).not.toBeInTheDocument()
  })
})

describe('data states', () => {
  beforeEach(() => useClipStore.setState(initial, true))

  it('shows skeletons while loading', () => {
    useClipStore.setState({ loadState: 'loading' })
    renderAt('/clips')
    expect(screen.getByTestId('skeleton-grid')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /1v4 ace/ })).not.toBeInTheDocument()
  })

  it('shows an error with a working retry', async () => {
    const user = userEvent.setup()
    const refreshData = vi.fn(async () => {})
    useClipStore.setState({ loadState: 'error', refreshData })
    renderAt('/clips')
    expect(screen.getByRole('alert')).toHaveTextContent(/Couldn’t load live Twitch data/)
    const before = refreshData.mock.calls.length
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(refreshData).toHaveBeenCalledTimes(before + 1)
  })

  it('shows an empty state with clear filters', async () => {
    const user = userEvent.setup()
    renderAt('/clips')
    await user.type(screen.getByLabelText('Search clips'), 'zzz')
    expect(screen.getByText('No highlights match “zzz”.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
  })

  it('shows an updated-ago indicator from generatedAt and hides it when missing', () => {
    useClipStore.setState({ generatedAt: new Date(Date.now() - 5 * 60_000).toISOString() })
    const { unmount } = renderAt('/')
    expect(screen.getByText(/Last updated/)).toBeInTheDocument()
    expect(screen.getByText('5 min ago')).toBeInTheDocument()
    unmount()
    useClipStore.setState({ generatedAt: null })
    renderAt('/')
    expect(document.querySelector('.updated')).toBeNull()
  })

  it('hides stale live badges while keeping the last clip catalog browsable', () => {
    useClipStore.setState({
      dataSource: 'live',
      loadState: 'ready',
      generatedAt: new Date(Date.now() - 76 * 60_000).toISOString(),
    })
    renderAt('/clips')
    expect(screen.getByText('Twitch status unavailable')).toBeInTheDocument()
    expect(screen.queryByText('● Live')).toBeNull()
    expect(screen.getByRole('alert')).toHaveTextContent('Twitch status is out of date.')
    expect(screen.getByRole('status')).toHaveTextContent('10 highlights')
  })

  it('links the clip browser, VOD checker and capture page', () => {
    renderAt('/')
    expect(screen.getByRole('link', { name: 'Browse highlights' })).toHaveAttribute('href', '/clips')
    expect(screen.getByRole('link', { name: 'Capture your stream' })).toHaveAttribute('href', '/capture.html')
    expect(screen.getByRole('link', { name: 'VOD checker' })).toHaveAttribute('href', '/vod-checker/')
  })

  it('exposes landmarks', () => {
    renderAt('/')
    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByRole('main')).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument()
  })
})

describe('legal and pro routes', () => {
  it('renders privacy, terms and pro, with footer links', () => {
    const { unmount } = renderAt('/privacy')
    expect(screen.getByRole('heading', { name: 'Privacy Policy' })).toBeInTheDocument()
    expect(screen.getByText(/Twitch embeds and content/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms')
    unmount()
    renderAt('/terms')
    expect(screen.getByRole('heading', { name: 'Terms of Service' })).toBeInTheDocument()
  })
})
