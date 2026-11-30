import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Clip } from '../data/clips'
import { useClipStore } from '../store/useClipStore'
import Clips from './Clips'

const make = (i: number): Clip => ({
  id: `c${i}`, title: `Clip ${i}`, streamer: 's', game: 'g', score: 80, signal: 'Twitch clip',
  createdAt: '2026-01-01T00:00:00Z', vodOffset: 0, duration: 10, views: 100 - i, chatRate: 0, hue: 10,
  favorite: false, thumbnailUrl: 'https://img/x.jpg',
})

const renderPage = (url = '/clips') =>
  render(<MemoryRouter initialEntries={[url]}><Clips /></MemoryRouter>)

describe('Clips page', () => {
  beforeEach(() => {
    useClipStore.setState({ clips: Array.from({ length: 30 }, (_, i) => make(i)), loadState: 'ready' } as never)
  })

  it('pages results and reveals the rest on request', () => {
    const { container } = renderPage()
    expect(container.querySelectorAll('.card')).toHaveLength(24)
    fireEvent.click(screen.getByRole('button', { name: /show more \(6 left\)/i }))
    expect(container.querySelectorAll('.card')).toHaveLength(30)
    expect(screen.queryByRole('button', { name: /show more/i })).toBeNull()
  })

  it('switches to 9:16 cards from the toggle and the URL', () => {
    const { container } = renderPage()
    expect(container.querySelector('.grid-tall')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '9:16' }))
    expect(container.querySelector('.grid-tall')).not.toBeNull()
    expect(renderPage('/clips?view=tall').container.querySelector('.grid-tall')).not.toBeNull()
  })

  it('lazy-loads thumbnails', () => {
    const { container } = renderPage()
    expect(container.querySelector('img.thumb-img')).toHaveAttribute('loading', 'lazy')
  })
})
