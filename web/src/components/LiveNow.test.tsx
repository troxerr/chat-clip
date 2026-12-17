import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { useClipStore } from '../store/useClipStore'
import LiveNow from './LiveNow'

const view = () => render(<MemoryRouter><LiveNow /></MemoryRouter>)

describe('LiveNow', () => {
  it('lists live streamers by audience and links to their pages', () => {
    useClipStore.setState({
      generatedAt: new Date().toISOString(),
      streamStatus: { small: 'live', away: 'offline', big: 'live' },
      streamDetails: { small: { viewers: 12 }, big: { viewers: 25_000, game: 'Chess' } },
    })
    view()
    const links = within(screen.getByRole('list')).getAllByRole('link')
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/streamer/big', '/streamer/small'])
    expect(links[0]).toHaveTextContent('25K watching · Chess')
  })

  it('stays hidden when the status is stale or nobody is live', () => {
    useClipStore.setState({ generatedAt: '2020-01-01T00:00:00Z', streamStatus: { big: 'live' } })
    expect(view().container).toBeEmptyDOMElement()
    useClipStore.setState({ generatedAt: new Date().toISOString(), streamStatus: { big: 'offline' } })
    expect(view().container).toBeEmptyDOMElement()
  })
})
